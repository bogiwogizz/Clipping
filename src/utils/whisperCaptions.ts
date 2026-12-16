import type { CaptionEngineId, SubtitleWord, WhisperModelSize } from '../types';

export interface WhisperModelSpec {
  id: WhisperModelSize;
  label: string;
  shortLabel: string;
  hfModelId: string;
  approxDownloadMb: number;
  summary: string;
}

export const DEFAULT_CAPTION_ENGINE: CaptionEngineId = 'whisper-local';
export const DEFAULT_WHISPER_MODEL: WhisperModelSize = 'base';

export const WHISPER_MODEL_SPECS: readonly WhisperModelSpec[] = [
  {
    id: 'tiny',
    label: 'Whisper Tiny',
    shortLabel: 'Tiny · Fast (~40 MB)',
    hfModelId: 'onnx-community/whisper-tiny',
    approxDownloadMb: 40,
    summary: 'Fastest download & transcription',
  },
  {
    id: 'base',
    label: 'Whisper Base',
    shortLabel: 'Base · Balanced (~75 MB)',
    hfModelId: 'onnx-community/whisper-base',
    approxDownloadMb: 75,
    summary: 'Balanced speed and word accuracy',
  },
  {
    id: 'small',
    label: 'Whisper Small',
    shortLabel: 'Small · Accurate (~240 MB)',
    hfModelId: 'onnx-community/whisper-small',
    approxDownloadMb: 240,
    summary: 'Higher accuracy for accents & fast speech',
  },
] as const;

export const CAPTION_ENGINE_PREF_KEY = 'cutline_preferred_caption_engine_v1';
export const WHISPER_MODEL_PREF_KEY = 'cutline_preferred_whisper_model_v1';
export const CAPTION_PREF_SYNC_EVENT = 'cutline:caption-engine-pref-changed';

export function getWhisperModelSpec(size?: WhisperModelSize | string): WhisperModelSpec {
  return (
    WHISPER_MODEL_SPECS.find((m) => m.id === size) ??
    WHISPER_MODEL_SPECS.find((m) => m.id === DEFAULT_WHISPER_MODEL)!
  );
}

export function formatWhisperModelLabel(size?: WhisperModelSize): string {
  return getWhisperModelSpec(size).label;
}

export function loadPreferredCaptionEngine(): CaptionEngineId {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return DEFAULT_CAPTION_ENGINE;
    }
    const raw = window.localStorage.getItem(CAPTION_ENGINE_PREF_KEY);
    if (raw === 'whisper-local' || raw === 'gemini') {
      return raw;
    }
  } catch {
    // Ignore storage read errors
  }
  return DEFAULT_CAPTION_ENGINE;
}

export function savePreferredCaptionEngine(engine: CaptionEngineId): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(CAPTION_ENGINE_PREF_KEY, engine);
    window.dispatchEvent(
      new CustomEvent(CAPTION_PREF_SYNC_EVENT, { detail: { engine } })
    );
  } catch {
    // Ignore storage write errors
  }
}

export function loadPreferredWhisperModel(): WhisperModelSize {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return DEFAULT_WHISPER_MODEL;
    }
    const raw = window.localStorage.getItem(WHISPER_MODEL_PREF_KEY);
    if (raw === 'tiny' || raw === 'base' || raw === 'small') {
      return raw;
    }
  } catch {
    // Ignore storage read errors
  }
  return DEFAULT_WHISPER_MODEL;
}

export function savePreferredWhisperModel(size: WhisperModelSize): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(WHISPER_MODEL_PREF_KEY, size);
    window.dispatchEvent(
      new CustomEvent(CAPTION_PREF_SYNC_EVENT, { detail: { modelSize: size } })
    );
  } catch {
    // Ignore storage write errors
  }
}

const LANGUAGE_NAME_TO_WHISPER_CODE: Record<string, string> = {
  english: 'en',
  en: 'en',
  spanish: 'es',
  es: 'es',
  french: 'fr',
  fr: 'fr',
  portuguese: 'pt',
  pt: 'pt',
  german: 'de',
  de: 'de',
  japanese: 'ja',
  ja: 'ja',
  hindi: 'hi',
  hi: 'hi',
  italian: 'it',
  it: 'it',
  korean: 'ko',
  ko: 'ko',
  chinese: 'zh',
  zh: 'zh',
};

export function mapLanguageNameToWhisperCode(language?: string): string | undefined {
  if (!language) return 'en';
  const normalized = language.trim().toLowerCase();
  if (!normalized || normalized === 'auto' || normalized === 'auto-detect') {
    return undefined;
  }
  return LANGUAGE_NAME_TO_WHISPER_CODE[normalized] ?? undefined;
}

export interface RawWhisperWordChunk {
  text: string;
  timestamp: [number | null, number | null];
}

const PUNCTUATION_OR_CONTRACTION_RE =
  /^(?:[.,!?;:…]+|['’](?:s|t|re|ve|ll|m|d)|n['’]t|-+[a-z0-9]+)$/i;

const CJK_RE = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]/;

function roundToHundredths(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Converts raw Transformers.js Whisper word chunks (`return_timestamps: 'word'`)
 * into clean, monotonic, bounded Cutline `SubtitleWord[]` items.
 */
export function normalizeWhisperChunksToWords(
  chunks: RawWhisperWordChunk[],
  idPrefix: string,
  clipDurationSec: number
): SubtitleWord[] {
  if (!Array.isArray(chunks) || chunks.length === 0) {
    return [];
  }

  const safeDuration = Math.max(
    0.5,
    Number.isFinite(clipDurationSec) && clipDurationSec > 0 ? clipDurationSec : 30
  );

  // Merge punctuation / contraction / continuation subwords cleanly into prior words
  const merged: Array<{ text: string; start: number; end: number }> = [];

  for (let i = 0; i < chunks.length; i += 1) {
    const chunk = chunks[i];
    if (!chunk || typeof chunk.text !== 'string') continue;

    const rawText = chunk.text;
    const trimmed = rawText.trim();
    if (!trimmed) continue;

    // Skip Whisper bracketed non-speech tags like [BLANK_AUDIO], (music), [Silence]
    if (/^[\[(].*[\])]$/.test(trimmed)) continue;

    const rawStart = Array.isArray(chunk.timestamp) ? chunk.timestamp[0] : null;
    const rawEnd = Array.isArray(chunk.timestamp) ? chunk.timestamp[1] : null;

    const nextStart = (() => {
      for (let j = i + 1; j < chunks.length; j += 1) {
        const candidate = chunks[j]?.timestamp?.[0];
        if (typeof candidate === 'number' && Number.isFinite(candidate)) {
          return candidate;
        }
      }
      return null;
    })();

    const prev = merged[merged.length - 1];
    const start =
      typeof rawStart === 'number' && Number.isFinite(rawStart)
        ? Math.max(0, Math.min(safeDuration, rawStart))
        : prev
          ? prev.end
          : 0;

    let end: number;
    if (typeof rawEnd === 'number' && Number.isFinite(rawEnd) && rawEnd > start) {
      end = Math.min(safeDuration, rawEnd);
    } else if (nextStart !== null && nextStart > start) {
      end = Math.min(safeDuration, nextStart);
    } else {
      end = Math.min(safeDuration, start + 0.36);
    }

    const hasLeadingSpace = /^\s/.test(rawText);
    const isCjk = CJK_RE.test(trimmed);
    const shouldAttachToPrev =
      Boolean(prev) &&
      (PUNCTUATION_OR_CONTRACTION_RE.test(trimmed) ||
        (!hasLeadingSpace && !isCjk && merged.length > 0 && !/[.!?]$/.test(prev.text)));

    if (shouldAttachToPrev && prev) {
      prev.text = `${prev.text}${trimmed}`;
      prev.end = Math.max(prev.end, end);
      continue;
    }

    // If Whisper returned multiple space-separated words inside one chunk, split proportionally
    const subWords = trimmed.split(/\s+/).filter(Boolean);
    if (subWords.length > 1) {
      const span = Math.max(0.08 * subWords.length, end - start);
      const step = span / subWords.length;
      for (let sIdx = 0; sIdx < subWords.length; sIdx += 1) {
        const wStart = Math.min(safeDuration, start + sIdx * step);
        const wEnd = Math.min(safeDuration, start + (sIdx + 1) * step);
        merged.push({
          text: subWords[sIdx],
          start: wStart,
          end: Math.max(wStart + 0.06, wEnd),
        });
      }
    } else {
      merged.push({
        text: trimmed,
        start,
        end: Math.max(start + 0.08, end),
      });
    }
  }

  // Enforce strict monotonic, bounded, non-overlapping timestamps
  const result: SubtitleWord[] = [];
  for (let i = 0; i < merged.length; i += 1) {
    const item = merged[i];
    const prev = result[result.length - 1];
    let start = Math.max(0, Math.min(safeDuration - 0.05, item.start));
    if (prev && start < prev.end) {
      start = Math.min(safeDuration - 0.05, prev.end);
    }
    const minEnd = Math.min(safeDuration, start + 0.08);
    const end = Math.max(minEnd, Math.min(safeDuration, item.end));

    result.push({
      id: `${idPrefix}-w-${i + 1}`,
      text: item.text,
      start: roundToHundredths(start),
      end: roundToHundredths(end),
    });
  }

  return result;
}

/**
 * Slices a full-video normalized Whisper transcript into clip-relative `[0..durationSec]`
 * words for a specific `[clipStartSec, clipEndSec]` clip window.
 */
export function sliceNormalizedWordsForClip(
  allWords: SubtitleWord[],
  clipStartSec: number,
  clipEndSec: number,
  idPrefix: string
): SubtitleWord[] {
  const durationSec = Math.max(0.5, clipEndSec - clipStartSec);
  const sliced: SubtitleWord[] = [];

  for (const word of allWords) {
    const overlapStart = Math.max(clipStartSec, word.start);
    const overlapEnd = Math.min(clipEndSec, word.end);
    const wordMid = (word.start + word.end) / 2;
    if (overlapEnd <= overlapStart && (wordMid < clipStartSec || wordMid > clipEndSec)) {
      continue;
    }
    if (word.end <= clipStartSec + 0.02 || word.start >= clipEndSec - 0.02) {
      continue;
    }

    const relStart = Math.max(0, Math.min(durationSec - 0.05, word.start - clipStartSec));
    const relEnd = Math.max(
      Math.min(durationSec, relStart + 0.08),
      Math.min(durationSec, word.end - clipStartSec)
    );
    const prev = sliced[sliced.length - 1];
    const safeStart = prev && relStart < prev.end ? Math.min(durationSec - 0.05, prev.end) : relStart;
    const safeEnd = Math.max(Math.min(durationSec, safeStart + 0.08), relEnd);

    sliced.push({
      id: `${idPrefix}-w-${sliced.length + 1}`,
      text: word.text,
      start: roundToHundredths(safeStart),
      end: roundToHundredths(safeEnd),
    });
  }

  return sliced;
}

/**
 * Computes a smooth 0..100 overall download progress percentage from per-file
 * Transformers.js progress events.
 */
export function computeDownloadProgressPercent(
  files: Record<string, { loaded: number; total: number; progress: number }>
): number {
  const entries = Object.values(files);
  if (entries.length === 0) return 0;

  let totalBytes = 0;
  let loadedBytes = 0;
  let hasByteTotals = false;

  for (const entry of entries) {
    if (entry.total > 0) {
      hasByteTotals = true;
      totalBytes += entry.total;
      loadedBytes += Math.min(entry.total, Math.max(0, entry.loaded));
    }
  }

  if (hasByteTotals && totalBytes > 0) {
    return Math.max(0, Math.min(100, Math.round((loadedBytes / totalBytes) * 100)));
  }

  const avg =
    entries.reduce((sum, entry) => sum + Math.max(0, Math.min(100, entry.progress)), 0) /
    entries.length;
  return Math.max(0, Math.min(100, Math.round(avg)));
}

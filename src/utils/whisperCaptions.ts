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

function sanitizeTimestampBound(value: number | null | undefined, maxDuration: number): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return null;
  }
  return Math.max(0, Math.min(maxDuration, value));
}

function interpolateMissingChunkTimings(
  entries: Array<{ rawText: string; trimmed: string; start: number | null; end: number | null }>,
  safeDuration: number
): Array<{ rawText: string; trimmed: string; start: number; end: number }> {
  const resolved: Array<{ rawText: string; trimmed: string; start: number; end: number }> = [];
  let idx = 0;

  while (idx < entries.length) {
    const entry = entries[idx];
    const prevEnd = resolved.length > 0 ? resolved[resolved.length - 1].end : 0;

    if (entry.start !== null && entry.end !== null && entry.end > entry.start) {
      const start = Math.max(prevEnd, Math.min(safeDuration - 0.04, entry.start));
      const end = Math.max(
        Math.min(safeDuration, start + 0.06),
        Math.min(safeDuration, entry.end)
      );
      resolved.push({
        rawText: entry.rawText,
        trimmed: entry.trimmed,
        start,
        end,
      });
      idx += 1;
      continue;
    }

    // Found an entry with a missing start or missing/invalid end — gather contiguous un-anchored run
    const runStartSec =
      entry.start !== null
        ? Math.max(prevEnd, Math.min(safeDuration - 0.04, entry.start))
        : prevEnd;

    let runEndIdx = idx;
    let anchorEndSec: number | null =
      entry.end !== null && entry.end > runStartSec ? Math.min(safeDuration, entry.end) : null;

    if (anchorEndSec === null) {
      while (runEndIdx + 1 < entries.length) {
        const nextEntry = entries[runEndIdx + 1];
        if (nextEntry.start !== null && nextEntry.start > runStartSec) {
          anchorEndSec = Math.min(safeDuration, nextEntry.start);
          break;
        }
        runEndIdx += 1;
        if (nextEntry.end !== null && nextEntry.end > runStartSec) {
          anchorEndSec = Math.min(safeDuration, nextEntry.end);
          break;
        }
      }
    }

    const count = runEndIdx - idx + 1;
    const fallbackEndSec = Math.min(safeDuration, runStartSec + 0.36 * count);
    const effectiveEndSec =
      anchorEndSec !== null
        ? Math.max(Math.min(safeDuration, runStartSec + 0.06 * count), anchorEndSec)
        : Math.max(Math.min(safeDuration, runStartSec + 0.06 * count), fallbackEndSec);

    const runSlice = entries.slice(idx, runEndIdx + 1);
    const weights = runSlice.map((item) => Math.max(1, item.trimmed.length));
    const totalWeight = weights.reduce((acc, w) => acc + w, 0) || count;
    const totalSpan = Math.max(0.06 * count, effectiveEndSec - runStartSec);

    let cursor = runStartSec;
    for (let r = 0; r < runSlice.length; r += 1) {
      const share = (weights[r] / totalWeight) * totalSpan;
      const wStart = Math.min(safeDuration - 0.04, cursor);
      const wEnd =
        r === runSlice.length - 1
          ? Math.min(safeDuration, Math.max(wStart + 0.06, effectiveEndSec))
          : Math.min(safeDuration, Math.max(wStart + 0.06, wStart + share));
      resolved.push({
        rawText: runSlice[r].rawText,
        trimmed: runSlice[r].trimmed,
        start: wStart,
        end: wEnd,
      });
      cursor = wEnd;
    }

    idx = runEndIdx + 1;
  }

  return resolved;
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

  const sanitizedEntries: Array<{
    rawText: string;
    trimmed: string;
    start: number | null;
    end: number | null;
  }> = [];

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

    const start = sanitizeTimestampBound(rawStart, safeDuration);
    let end = sanitizeTimestampBound(rawEnd, safeDuration);
    if (start !== null && end !== null && end <= start) {
      end = null;
    }

    sanitizedEntries.push({ rawText, trimmed, start, end });
  }

  if (sanitizedEntries.length === 0) {
    return [];
  }

  const timedEntries = interpolateMissingChunkTimings(sanitizedEntries, safeDuration);

  // Merge punctuation / contraction / continuation subwords cleanly into prior words
  const merged: Array<{ text: string; start: number; end: number }> = [];

  for (let i = 0; i < timedEntries.length; i += 1) {
    const entry = timedEntries[i];
    const prev = merged[merged.length - 1];
    const hasLeadingSpace = /^\s/.test(entry.rawText);
    const isCjk = CJK_RE.test(entry.trimmed);
    const shouldAttachToPrev =
      Boolean(prev) &&
      (PUNCTUATION_OR_CONTRACTION_RE.test(entry.trimmed) ||
        (!hasLeadingSpace &&
          !isCjk &&
          merged.length > 0 &&
          !/[,.;:!?—–-]$/.test(prev.text)));

    if (shouldAttachToPrev && prev) {
      prev.text = `${prev.text}${entry.trimmed}`;
      prev.end = Math.max(prev.end, entry.end);
      continue;
    }

    // If Whisper returned multiple space-separated words inside one chunk, split proportionally
    const subWords = entry.trimmed.split(/\s+/).filter(Boolean);
    if (subWords.length > 1) {
      const span = Math.max(0.08 * subWords.length, entry.end - entry.start);
      const step = span / subWords.length;
      for (let sIdx = 0; sIdx < subWords.length; sIdx += 1) {
        const wStart = Math.min(safeDuration, entry.start + sIdx * step);
        const wEnd = Math.min(safeDuration, entry.start + (sIdx + 1) * step);
        merged.push({
          text: subWords[sIdx],
          start: wStart,
          end: Math.max(wStart + 0.06, wEnd),
        });
      }
    } else {
      merged.push({
        text: entry.trimmed,
        start: entry.start,
        end: Math.max(entry.start + 0.08, entry.end),
      });
    }
  }

  // Enforce strict monotonic, bounded, non-overlapping timestamps
  const maxEnd = roundToHundredths(safeDuration);
  const result: SubtitleWord[] = [];
  for (let i = 0; i < merged.length; i += 1) {
    const item = merged[i];
    const prev = result[result.length - 1];
    const minStart = prev ? prev.end : 0;
    const rawStart = Math.max(minStart, Math.min(Math.max(0, maxEnd - 0.02), item.start));
    const start = roundToHundredths(rawStart);

    if (start >= maxEnd - 0.01 || start < minStart) {
      if (prev) {
        prev.text = `${prev.text} ${item.text}`.trim();
        prev.end = roundToHundredths(Math.max(prev.end, maxEnd));
      }
      continue;
    }

    const minEnd = Math.min(maxEnd, start + 0.08);
    let end = roundToHundredths(Math.max(minEnd, Math.min(maxEnd, item.end)));
    if (end <= start) {
      end = roundToHundredths(Math.min(maxEnd, start + 0.02));
    }
    if (end <= start) {
      if (prev) {
        prev.text = `${prev.text} ${item.text}`.trim();
      }
      continue;
    }

    result.push({
      id: `${idPrefix}-w-${result.length + 1}`,
      text: item.text,
      start,
      end,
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
  const maxEnd = roundToHundredths(durationSec);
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

    const prev = sliced[sliced.length - 1];
    const minStart = prev ? prev.end : 0;
    const rawRelStart = Math.max(minStart, word.start - clipStartSec);
    const safeStart = roundToHundredths(Math.min(Math.max(0, maxEnd - 0.02), rawRelStart));

    if (safeStart >= maxEnd - 0.01 || safeStart < minStart) {
      if (prev) {
        prev.text = `${prev.text} ${word.text}`.trim();
        prev.end = roundToHundredths(Math.max(prev.end, maxEnd));
      }
      continue;
    }

    const minWordEnd = Math.min(maxEnd, safeStart + 0.08);
    const rawRelEnd = Math.min(maxEnd, word.end - clipStartSec);
    let safeEnd = roundToHundredths(Math.max(minWordEnd, rawRelEnd));
    if (safeEnd <= safeStart) {
      safeEnd = roundToHundredths(Math.min(maxEnd, safeStart + 0.02));
    }
    if (safeEnd <= safeStart) {
      if (prev) {
        prev.text = `${prev.text} ${word.text}`.trim();
      }
      continue;
    }

    sliced.push({
      id: `${idPrefix}-w-${sliced.length + 1}`,
      text: word.text,
      start: safeStart,
      end: safeEnd,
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

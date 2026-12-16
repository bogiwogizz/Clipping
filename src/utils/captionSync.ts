import type { SubtitleWord } from '../types';

export interface RawTimedCue {
  text: string;
  start: number | string;
  end: number | string;
}

export interface RawTimedWord {
  text: string;
  start: number | string;
  end: number | string;
}

export interface CueNormalizationOptions {
  clipDurationSec: number;
  sourceStartSec?: number;
  sourceEndSec?: number;
}

/**
 * Parses numeric seconds or timecode strings ("00:12.4", "1:05.25", "12.4s") into seconds.
 */
export function parseTimestampToSec(input: number | string | null | undefined): number | null {
  if (typeof input === 'number') {
    return Number.isFinite(input) ? input : null;
  }
  if (typeof input !== 'string') return null;

  const trimmed = input.trim().replace(/^\[|\]$/g, '');
  if (!trimmed) return null;

  // Plain numeric string with optional trailing "s"
  const plainMatch = /^(-?\d+(?:\.\d+)?)\s*s?$/i.exec(trimmed);
  if (plainMatch) {
    const val = Number(plainMatch[1]);
    return Number.isFinite(val) ? val : null;
  }

  // MM:SS(.ms) or HH:MM:SS(.ms) with "." or "," decimals
  const colonParts = trimmed.replace(',', '.').split(':');
  if (colonParts.length === 2 || colonParts.length === 3) {
    const nums = colonParts.map((part) => Number(part));
    if (nums.every((n) => Number.isFinite(n) && n >= 0)) {
      if (nums.length === 2) {
        return nums[0] * 60 + nums[1];
      }
      return nums[0] * 3600 + nums[1] * 60 + nums[2];
    }
  }

  return null;
}

/**
 * Parses timestamped transcript lines such as "[00:02.4 - 00:05.8] Hello world"
 * or "[00:02.4] Hello world" into RawTimedCue[] for fallback or alignment.
 */
export function parseBracketedTranscriptToCues(
  transcript: string,
  clipDurationSec = 35
): RawTimedCue[] {
  const lines = transcript
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const rangeRegex =
    /^\[?(\d{1,2}:\d{2}(?:[.,]\d+)?|\d+(?:\.\d+)?s?)\s*(?:-|–|—|-->|to)\s*(\d{1,2}:\d{2}(?:[.,]\d+)?|\d+(?:\.\d+)?s?)\]?\s*[:-]?\s*(.+)$/i;
  const singleRegex =
    /^\[?(\d{1,2}:\d{2}(?:[.,]\d+)?)\]?\s*[:-]?\s*(.+)$/;

  const parsed: Array<{ start: number; end: number | null; text: string }> = [];

  for (const line of lines) {
    const rangeMatch = rangeRegex.exec(line);
    if (rangeMatch) {
      const start = parseTimestampToSec(rangeMatch[1]);
      const end = parseTimestampToSec(rangeMatch[2]);
      const text = rangeMatch[3].trim();
      if (start !== null && text) {
        parsed.push({
          start,
          end: end !== null && end > start ? end : null,
          text,
        });
        continue;
      }
    }

    const singleMatch = singleRegex.exec(line);
    if (singleMatch) {
      const start = parseTimestampToSec(singleMatch[1]);
      const text = singleMatch[2].trim();
      if (start !== null && text) {
        parsed.push({ start, end: null, text });
      }
    }
  }

  if (parsed.length === 0) return [];

  return parsed.map((item, idx) => {
    const nextStart = idx < parsed.length - 1 ? parsed[idx + 1].start : null;
    const wordCount = item.text.split(/\s+/).filter(Boolean).length;
    const estimatedEnd = item.start + Math.max(0.8, wordCount * 0.36);
    const end =
      item.end !== null
        ? item.end
        : nextStart !== null && nextStart > item.start + 0.15
          ? Math.min(nextStart, estimatedEnd + 1.2)
          : Math.min(clipDurationSec, estimatedEnd);
    return {
      start: item.start,
      end: Math.max(item.start + 0.25, end),
      text: item.text,
    };
  });
}

/**
 * Distributes plain un-timestamped spoken transcript prose into natural 4-7 word
 * timed phrase cues smoothly spanning [0.15s .. clipDurationSec - 0.15s].
 */
export function distributePlainTranscriptToCues(
  transcript: string,
  clipDurationSec = 35
): RawTimedCue[] {
  const cleaned = transcript
    .replace(/\[?\d{1,2}:\d{2}(?:[.,]\d+)?(?:\s*(?:-|–|—|-->|to)\s*\d{1,2}:\d{2}(?:[.,]\d+)?)?\]?/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return [];

  const tokens = cleaned.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return [];

  const safeDur = Math.max(2, Number(clipDurationSec) || 30);
  const startPad = Math.min(0.2, safeDur * 0.03);
  const endPad = Math.min(0.2, safeDur * 0.03);
  const usableSpan = Math.max(1.2, safeDur - startPad - endPad);

  // Group into natural 4-7 word phrases, breaking cleanly on sentence/clause punctuation
  const phrases: string[][] = [];
  let bucket: string[] = [];
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    bucket.push(token);
    const endsSentence = /[.!?]$/.test(token);
    const endsClause = /[,;:]$/.test(token);
    const shouldBreak =
      bucket.length >= 6 ||
      (endsSentence && bucket.length >= 2) ||
      (endsClause && bucket.length >= 4);
    if (shouldBreak) {
      phrases.push(bucket);
      bucket = [];
    }
  }
  if (bucket.length > 0) {
    if (bucket.length === 1 && phrases.length > 0) {
      phrases[phrases.length - 1].push(bucket[0]);
    } else {
      phrases.push(bucket);
    }
  }

  const phraseWeights = phrases.map((words) =>
    words.reduce((sum, w) => sum + estimateWordWeight(w), 0)
  );
  const totalWeight = phraseWeights.reduce((sum, w) => sum + w, 0) || phrases.length;

  const cues: RawTimedCue[] = [];
  let cursor = startPad;
  for (let i = 0; i < phrases.length; i += 1) {
    const share = (phraseWeights[i] / totalWeight) * usableSpan;
    const cueStart = Math.round(cursor * 100) / 100;
    const rawEnd = i === phrases.length - 1 ? safeDur - endPad : cursor + Math.max(0.35, share - 0.04);
    const cueEnd = Math.round(Math.min(safeDur - 0.05, Math.max(cueStart + 0.25, rawEnd)) * 100) / 100;
    cues.push({
      start: cueStart,
      end: cueEnd,
      text: phrases[i].join(' '),
    });
    cursor += share;
  }

  return cues;
}

function estimateWordWeight(word: string): number {
  const letters = word.replace(/[^A-Za-z0-9\u00C0-\u024F\u0900-\u097F\u3040-\u30FF\u4E00-\u9FFF]/g, '').length;
  const hasStopPunctuation = /[.!?]$/.test(word);
  const hasCommaPause = /[,;:]$/.test(word);
  return Math.max(2, letters) + (hasStopPunctuation ? 2.2 : hasCommaPause ? 1.0 : 0);
}

/**
 * Normalizes cue/word timestamps so they are strictly clip-relative (0..clipDurationSec),
 * automatically correcting millisecond outputs and absolute video-offset timestamps.
 */
export function normalizeTimedItems(
  items: Array<{ text: string; start: number | string; end: number | string }>,
  options: CueNormalizationOptions
): Array<{ text: string; start: number; end: number }> {
  const clipDurationSec = Math.max(2, Number(options.clipDurationSec) || 30);
  const sourceStartSec = Math.max(0, Number(options.sourceStartSec) || 0);
  const sourceEndSec =
    options.sourceEndSec !== undefined && Number.isFinite(options.sourceEndSec)
      ? Math.max(sourceStartSec + 1, options.sourceEndSec)
      : sourceStartSec + clipDurationSec;

  const rawParsed: Array<{ text: string; start: number; end: number }> = [];
  for (const item of items) {
    const text = typeof item.text === 'string' ? item.text.trim() : '';
    if (!text) continue;
    const startVal = parseTimestampToSec(item.start);
    const endVal = parseTimestampToSec(item.end);
    if (startVal === null && endVal === null) continue;
    const start = startVal ?? Math.max(0, (endVal ?? 0.3) - 0.3);
    const end = endVal !== null && endVal > start ? endVal : start + 0.35;
    rawParsed.push({ text, start, end });
  }

  if (rawParsed.length === 0) return [];

  // 1. Detect accidental milliseconds (e.g., 1400..28000 for a 35s clip)
  const maxTs = Math.max(...rawParsed.map((r) => r.end));
  const referenceUpper = Math.max(clipDurationSec, sourceEndSec);
  const isMilliseconds = referenceUpper <= 600 && maxTs > referenceUpper * 8;
  let scaled = isMilliseconds
    ? rawParsed.map((r) => ({
        text: r.text,
        start: r.start / 1000,
        end: r.end / 1000,
      }))
    : rawParsed.map((r) => ({ ...r }));

  // Sort chronologically before inspecting window bounds
  scaled.sort((a, b) => a.start - b.start);

  // 2. Detect absolute video timestamps (e.g. 32.1..64.5 for clip sourceStartSec=32, duration=33).
  // Require timestamps to actually exceed clipDurationSec so a clip-relative transcript with
  // leading silence (e.g. first word at 6s on a clip whose sourceStartSec=5s) is NEVER falsely rebased.
  if (sourceStartSec >= 1.5) {
    const firstStart = scaled[0].start;
    const lastEnd = scaled[scaled.length - 1].end;
    const exceedsRelativeWindow = lastEnd > clipDurationSec + 1.5;
    const startsNearOrAfterSourceStart = firstStart >= sourceStartSec - 3.0;
    const clearlyInsideAbsoluteWindow =
      firstStart >= sourceStartSec - 1.5 &&
      lastEnd <= sourceEndSec + 6.0 &&
      sourceStartSec > clipDurationSec * 0.55;

    if (
      (exceedsRelativeWindow && startsNearOrAfterSourceStart) ||
      (exceedsRelativeWindow && clearlyInsideAbsoluteWindow) ||
      (clearlyInsideAbsoluteWindow && firstStart > clipDurationSec * 0.65)
    ) {
      const rebaseOrigin = Math.min(sourceStartSec, firstStart);
      scaled = scaled.map((r) => ({
        text: r.text,
        start: Math.max(0, r.start - rebaseOrigin),
        end: Math.max(0.12, r.end - rebaseOrigin),
      }));
    }
  }

  // 3. If all cues still start beyond clipDurationSec (shifted offset), rebase to 0
  if (scaled[0].start >= clipDurationSec - 0.5) {
    const baseOffset = scaled[0].start;
    scaled = scaled.map((r) => ({
      text: r.text,
      start: Math.max(0, r.start - baseOffset),
      end: Math.max(0.12, r.end - baseOffset),
    }));
  }

  // If the rebased span still massively overflows clipDurationSec (e.g. 1.5x+ longer),
  // proportionally compress timestamps to fit cleanly inside [0..clipDurationSec]
  const totalSpanEnd = scaled[scaled.length - 1].end;
  if (totalSpanEnd > clipDurationSec * 1.25 && scaled[0].start < clipDurationSec) {
    const ratio = (clipDurationSec - 0.15) / totalSpanEnd;
    scaled = scaled.map((r) => ({
      text: r.text,
      start: r.start * ratio,
      end: Math.max(r.start * ratio + 0.1, r.end * ratio),
    }));
  }

  const normalized: Array<{ text: string; start: number; end: number }> = [];
  let prevEnd = 0;

  for (let i = 0; i < scaled.length; i += 1) {
    const curr = scaled[i];
    if (curr.start >= clipDurationSec) {
      break;
    }

    const start = Math.max(prevEnd, Math.min(curr.start, clipDurationSec - 0.1));
    const nextRawStart = i < scaled.length - 1 ? scaled[i + 1].start : clipDurationSec;
    const desiredEnd = Math.max(start + 0.12, curr.end);
    const maxAllowedEnd =
      nextRawStart > start + 0.15
        ? Math.min(clipDurationSec, Math.max(desiredEnd, start + 0.12), nextRawStart)
        : Math.min(clipDurationSec, desiredEnd);
    const end = Math.max(start + 0.08, Math.min(clipDurationSec, maxAllowedEnd));

    normalized.push({
      text: curr.text,
      start: Math.round(start * 100) / 100,
      end: Math.round(end * 100) / 100,
    });
    prevEnd = end;
  }

  return normalized;
}

/**
 * Converts phrase-level timed cues (or word-level timed items) into strictly monotonic,
 * speech-weighted word-level SubtitleWord[] tightly anchored to each cue's [start, end].
 */
export function expandTimedCuesToWords(
  cues: RawTimedCue[],
  clipId: string,
  options: CueNormalizationOptions
): SubtitleWord[] {
  const normalizedCues = normalizeTimedItems(cues, options);
  if (normalizedCues.length === 0) return [];

  const result: SubtitleWord[] = [];
  let wordCounter = 0;

  for (let cueIdx = 0; cueIdx < normalizedCues.length; cueIdx += 1) {
    const cue = normalizedCues[cueIdx];
    const nextCueStart =
      cueIdx < normalizedCues.length - 1
        ? normalizedCues[cueIdx + 1].start
        : options.clipDurationSec;

    const tokens = cue.text
      .split(/\s+/)
      .map((t) => t.trim())
      .filter(Boolean);

    if (tokens.length === 0) continue;

    // Never allow word expansion to spill into the next cue's spoken onset
    const upperBound = Math.min(options.clipDurationSec, Math.max(cue.end, cue.start + 0.08));
    const safeCueEnd =
      nextCueStart > cue.start + 0.08 ? Math.min(upperBound, nextCueStart) : upperBound;

    if (tokens.length === 1) {
      wordCounter += 1;
      result.push({
        id: `${clipId}-w-${wordCounter}`,
        text: tokens[0],
        start: cue.start,
        end: Math.round(Math.max(cue.start + 0.06, safeCueEnd) * 100) / 100,
      });
      continue;
    }

    // Honor the exact spoken duration of the cue without artificially stretching fast speech
    const effectiveSpan = Math.max(0.05 * tokens.length, safeCueEnd - cue.start);
    const finalEnd = Math.min(options.clipDurationSec, cue.start + effectiveSpan);

    const weights = tokens.map(estimateWordWeight);
    const totalWeight = weights.reduce((acc, w) => acc + w, 0) || tokens.length;

    let cursor = cue.start;
    for (let i = 0; i < tokens.length; i += 1) {
      wordCounter += 1;
      const portion = (weights[i] / totalWeight) * (finalEnd - cue.start);
      const wordStart = Math.round(cursor * 100) / 100;
      const rawEnd = i === tokens.length - 1 ? finalEnd : cursor + portion;
      const wordEnd = Math.round(Math.max(wordStart + 0.04, rawEnd) * 100) / 100;
      const clampedWordEnd = Math.min(finalEnd, wordEnd);

      result.push({
        id: `${clipId}-w-${wordCounter}`,
        text: tokens[i],
        start: wordStart,
        end: Math.max(wordStart + 0.03, Math.round(clampedWordEnd * 100) / 100),
      });
      cursor = clampedWordEnd;
    }
  }

  return result;
}

/**
 * Applies a manual sync offset in seconds to subtitle words (used for SRT export or baking offset).
 */
export function applyCaptionSyncOffset(
  words: SubtitleWord[],
  offsetSec: number,
  clipDurationSec?: number
): SubtitleWord[] {
  if (!Number.isFinite(offsetSec) || Math.abs(offsetSec) < 0.001) {
    return words;
  }
  const maxDur =
    clipDurationSec !== undefined && Number.isFinite(clipDurationSec)
      ? Math.max(1, clipDurationSec)
      : Infinity;
  let prevEnd = 0;

  return words.map((w) => {
    const safeStart = Number.isFinite(w.start) ? w.start : prevEnd;
    const safeEnd = Number.isFinite(w.end) && w.end > safeStart ? w.end : safeStart + 0.25;
    const duration = Math.max(0.08, safeEnd - safeStart);
    const shiftedStart = Math.max(0, safeStart + offsetSec);
    const maxStartBound = Number.isFinite(maxDur) ? Math.max(0, maxDur - 0.08) : Infinity;
    const nextStart = Math.max(prevEnd, Math.min(maxStartBound, shiftedStart));
    const nextEnd = Math.min(maxDur, Math.max(nextStart + 0.08, nextStart + duration));
    const roundedStart = Math.round(nextStart * 100) / 100;
    const roundedEnd = Math.round(nextEnd * 100) / 100;
    prevEnd = roundedEnd;
    return {
      ...w,
      start: roundedStart,
      end: roundedEnd,
    };
  });
}

export interface SyncedSubtitleWindow {
  words: SubtitleWord[];
  activeWordId: string | null;
}

/**
 * Returns the active subtitle window for playback with proper silence handling and sync offset.
 * - While playing: hides captions before speech starts, during silences > 1.2s, and after speech ends.
 * - While paused at t=0: previews the opening cue so creators can style captions before pressing Play.
 */
export function getSyncedSubtitleWindow(
  words: SubtitleWord[],
  currentTimeSec: number,
  options?: {
    windowSize?: number;
    syncOffsetSec?: number;
    isPlaying?: boolean;
  }
): SyncedSubtitleWindow {
  if (!words.length) {
    return { words: [], activeWordId: null };
  }

  const windowSize = options?.windowSize ?? 4;
  const syncOffsetSec = options?.syncOffsetSec ?? 0;
  const isPlaying = options?.isPlaying ?? false;

  // Positive syncOffsetSec delays captions (captions appear later -> evaluate words at earlier time)
  const effectiveTime = currentTimeSec - syncOffsetSec;
  const firstWord = words[0];
  const lastWord = words[words.length - 1];

  // Before speech begins
  if (effectiveTime < firstWord.start - 0.15) {
    if (!isPlaying && currentTimeSec <= 0.15) {
      return {
        words: words.slice(0, windowSize),
        activeWordId: null,
      };
    }
    return { words: [], activeWordId: null };
  }

  // After all speech ends
  if (effectiveTime > lastWord.end + 0.65) {
    return { words: [], activeWordId: null };
  }

  // Exact word hit
  let activeIndex = words.findIndex(
    (w) => effectiveTime >= w.start && effectiveTime <= w.end
  );
  let isExactHit = activeIndex !== -1;

  if (activeIndex === -1) {
    // Check if we're in a brief inter-word pause or a long silence
    let prevIdx = -1;
    for (let i = words.length - 1; i >= 0; i -= 1) {
      if (effectiveTime >= words[i].start) {
        prevIdx = i;
        break;
      }
    }
    if (prevIdx === -1) {
      return { words: [], activeWordId: null };
    }

    const prevWord = words[prevIdx];
    const nextWord = words[prevIdx + 1];
    const gapSincePrev = effectiveTime - prevWord.end;
    const gapToNext = nextWord ? nextWord.start - effectiveTime : Infinity;

    // Hide captions cleanly during long pauses (> 1.1s after previous word and > 0.25s before next word)
    if (gapSincePrev > 1.1 && gapToNext > 0.25) {
      return { words: [], activeWordId: null };
    }

    // If very close to next word onset (< 0.15s), snap forward to show upcoming chunk promptly
    if (nextWord && gapToNext <= 0.15) {
      activeIndex = prevIdx + 1;
      isExactHit = true;
    } else {
      activeIndex = prevIdx;
    }
  }

  const chunkIndex = Math.floor(activeIndex / windowSize);
  const startIdx = chunkIndex * windowSize;
  const chunkWords = words.slice(startIdx, startIdx + windowSize);
  const activeWord = words[activeIndex];
  const highlightActive =
    isExactHit || (effectiveTime >= activeWord.start - 0.08 && effectiveTime <= activeWord.end + 0.25);

  return {
    words: chunkWords,
    activeWordId: highlightActive ? activeWord.id : null,
  };
}

/**
 * Computes a normalized [0..1] RMS speech energy envelope from mono PCM audio samples
 * at fixed frame intervals (default 50ms = 20fps) for audio-locked caption sync.
 */
export function computeAudioEnergyEnvelope(
  monoSamples: Float32Array,
  sampleRate: number,
  frameDurationSec = 0.05
): number[] {
  if (monoSamples.length === 0 || sampleRate <= 0 || frameDurationSec <= 0) {
    return [];
  }
  const samplesPerFrame = Math.max(1, Math.round(sampleRate * frameDurationSec));
  const frameCount = Math.ceil(monoSamples.length / samplesPerFrame);
  const rawRms = new Array<number>(frameCount);
  let maxRms = 0;

  for (let f = 0; f < frameCount; f += 1) {
    const start = f * samplesPerFrame;
    const end = Math.min(monoSamples.length, start + samplesPerFrame);
    let sumSq = 0;
    for (let i = start; i < end; i += 1) {
      const s = monoSamples[i];
      sumSq += s * s;
    }
    const rms = Math.sqrt(sumSq / Math.max(1, end - start));
    rawRms[f] = rms;
    if (rms > maxRms) maxRms = rms;
  }

  if (maxRms < 1e-5) {
    return rawRms.fill(0);
  }

  // Normalize relative to 95th percentile so a single loud pop doesn't crush normal speech
  const sorted = [...rawRms].sort((a, b) => a - b);
  const p95 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] || maxRms;
  const scale = Math.max(p95, maxRms * 0.35);

  return rawRms.map((val) => Math.min(1, Math.round((val / scale) * 1000) / 1000));
}

export interface AudioAlignmentResult {
  words: SubtitleWord[];
  appliedOffsetSec: number;
  confidence: number;
}

/**
 * Cross-correlates subtitle word speech intervals against the real decoded PCM audio
 * energy envelope to detect and remove global AI timestamp shift (e.g. ±0.2s..±2.5s).
 */
export function estimateSpeechSyncOffsetSec(
  words: SubtitleWord[],
  envelope: number[],
  frameDurationSec = 0.05,
  maxShiftSec = 2.5
): { offsetSec: number; confidence: number } {
  if (words.length === 0 || envelope.length < 10) {
    return { offsetSec: 0, confidence: 0 };
  }

  const frameCount = envelope.length;
  // Adaptive voice-activity threshold (midpoint between noise floor and speech median)
  const sorted = [...envelope].sort((a, b) => a - b);
  const noiseFloor = sorted[Math.floor(frameCount * 0.15)] ?? 0;
  const speechCeiling = sorted[Math.floor(frameCount * 0.85)] ?? 0;
  const dynamicRange = speechCeiling - noiseFloor;

  if (dynamicRange < 0.08) {
    return { offsetSec: 0, confidence: 0 };
  }

  const vadThreshold = noiseFloor + dynamicRange * 0.28;
  // Binarize audio into smooth voice-activity energy weights [-1 for clear silence, +1 for speech]
  const audioActivity = envelope.map((v) =>
    v >= vadThreshold ? Math.min(1, (v - vadThreshold) / Math.max(0.15, speechCeiling - vadThreshold)) : -0.65
  );

  // Build binary word-active mask at same frame rate
  const wordMask = new Float32Array(frameCount);
  let activeFrames = 0;
  for (const w of words) {
    const fStart = Math.max(0, Math.floor(w.start / frameDurationSec));
    const fEnd = Math.min(frameCount - 1, Math.ceil(w.end / frameDurationSec));
    for (let f = fStart; f <= fEnd; f += 1) {
      if (wordMask[f] === 0) {
        wordMask[f] = 1;
        activeFrames += 1;
      }
    }
  }

  if (activeFrames === 0 || activeFrames >= frameCount * 0.96) {
    // If words cover nearly 100% of frames, still check opening speech onset alignment
    const firstAudioSpeechIdx = envelope.findIndex((v) => v >= vadThreshold);
    if (firstAudioSpeechIdx === -1) return { offsetSec: 0, confidence: 0 };
    const audioOnsetSec = firstAudioSpeechIdx * frameDurationSec;
    const delta = audioOnsetSec - words[0].start;
    if (Math.abs(delta) >= 0.15 && Math.abs(delta) <= maxShiftSec) {
      return {
        offsetSec: Math.round(delta * 20) / 20,
        confidence: 0.65,
      };
    }
    return { offsetSec: 0, confidence: 0 };
  }

  const maxShiftFrames = Math.min(Math.floor(frameCount * 0.45), Math.round(maxShiftSec / frameDurationSec));
  const firstAudioSpeechIdx = envelope.findIndex((v) => v >= vadThreshold);
  const firstWordFrame = Math.floor(words[0].start / frameDurationSec);

  let bestShiftFrames = 0;
  let bestScore = -Infinity;
  let zeroScore = -Infinity;

  for (let shift = -maxShiftFrames; shift <= maxShiftFrames; shift += 1) {
    let score = 0;
    let overlapCount = 0;

    for (let f = 0; f < frameCount; f += 1) {
      const shiftedIdx = f + shift;
      if (shiftedIdx < 0 || shiftedIdx >= frameCount) continue;
      const wVal = wordMask[f];
      if (wVal > 0) {
        score += audioActivity[shiftedIdx];
        overlapCount += 1;
      } else if (audioActivity[shiftedIdx] < 0) {
        // Modest reward for silence aligning with caption gaps
        score += 0.12;
      }
    }

    if (overlapCount === 0) continue;
    let normalized = score / overlapCount;

    // Gentle onset anchor bonus when first word lines up closely with first speech frame
    if (firstAudioSpeechIdx >= 0) {
      const onsetDiffFrames = Math.abs(firstWordFrame + shift - firstAudioSpeechIdx);
      if (onsetDiffFrames <= 3) {
        normalized += (4 - onsetDiffFrames) * 0.045;
      }
    }

    // Tiny regularization favoring smaller shifts when scores tie
    normalized -= Math.abs(shift) * 0.0006;

    if (shift === 0) {
      zeroScore = normalized;
    }
    if (normalized > bestScore) {
      bestScore = normalized;
      bestShiftFrames = shift;
    }
  }

  const improvement = bestScore - zeroScore;
  const offsetSec = Math.round(bestShiftFrames * frameDurationSec * 100) / 100;

  // Only apply a shift when it meaningfully improves correlation over zero shift
  if (Math.abs(offsetSec) < 0.08 || improvement < 0.06) {
    return { offsetSec: 0, confidence: 0 };
  }

  const confidence = Math.min(1, Math.round(Math.max(0.2, improvement * 2.2) * 100) / 100);
  return { offsetSec, confidence };
}

/**
 * Automatically snaps subtitle words onto the real spoken audio envelope if a
 * confident global timestamp shift is detected.
 */
export function autoAlignWordsToAudioEnvelope(
  words: SubtitleWord[],
  envelope: number[],
  clipDurationSec: number,
  frameDurationSec = 0.05
): AudioAlignmentResult {
  const { offsetSec, confidence } = estimateSpeechSyncOffsetSec(
    words,
    envelope,
    frameDurationSec
  );
  if (Math.abs(offsetSec) < 0.08 || confidence < 0.15) {
    return { words, appliedOffsetSec: 0, confidence: 0 };
  }
  return {
    words: applyCaptionSyncOffset(words, offsetSec, clipDurationSec),
    appliedOffsetSec: offsetSec,
    confidence,
  };
}

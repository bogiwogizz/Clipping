import type { SubtitleWord } from '../types';

export const MIN_WORD_DURATION_SEC = 0.06;
export const WORD_SYNC_SNAP_STEP_SEC = 0.05;

export interface WordMoveOptions {
  rippleFollowing?: boolean;
  snapStepSec?: number;
}

export interface WordResizeOptions {
  snapStepSec?: number;
}

export interface WordPlayheadSnapOptions {
  rippleFollowing?: boolean;
}

export function roundWordTime(sec: number): number {
  if (!Number.isFinite(sec)) return 0;
  return Math.round(sec * 1000) / 1000;
}

export function snapWordTime(sec: number, snapStepSec?: number): number {
  if (!snapStepSec || snapStepSec <= 0) return roundWordTime(sec);
  return roundWordTime(Math.round(sec / snapStepSec) * snapStepSec);
}

function clamp(value: number, min: number, max: number): number {
  if (max < min) return min;
  return Math.min(max, Math.max(min, value));
}

function resolveClipMaxSec(_words: SubtitleWord[], clipDurationSec: number): number {
  const safeDuration =
    Number.isFinite(clipDurationSec) && clipDurationSec > 0 ? clipDurationSec : 30;
  return Math.max(MIN_WORD_DURATION_SEC, safeDuration);
}

/**
 * Normalizes any SubtitleWord[] array into strictly finite, monotonic, non-overlapping
 * word bounds clamped to `[0, clipDurationSec]`.
 */
export function normalizeClipWords(
  words: SubtitleWord[],
  clipDurationSec: number,
  options?: { dropBeyondDuration?: boolean }
): SubtitleWord[] {
  if (!Array.isArray(words) || words.length === 0) return [];

  const maxSec = resolveClipMaxSec(words, clipDurationSec);
  const dropBeyond = Boolean(options?.dropBeyondDuration);
  const normalized: SubtitleWord[] = [];
  let prevEnd = 0;

  for (let i = 0; i < words.length; i += 1) {
    const word = words[i];
    if (!word || typeof word.text !== 'string') continue;
    const text = word.text.trim();
    if (!text) continue;

    const rawStart = Number.isFinite(word.start) ? word.start : prevEnd;
    if (dropBeyond && rawStart >= maxSec - 0.02) {
      continue;
    }

    const maxStart = Math.max(0, maxSec - MIN_WORD_DURATION_SEC);
    const start = roundWordTime(clamp(rawStart, prevEnd, maxStart));
    const rawDuration =
      Number.isFinite(word.end) && word.end > rawStart
        ? Math.max(MIN_WORD_DURATION_SEC, word.end - rawStart)
        : 0.28;
    const minEnd = Math.min(maxSec, start + MIN_WORD_DURATION_SEC);
    const end = roundWordTime(clamp(start + rawDuration, minEnd, maxSec));

    if (end <= start) continue;

    normalized.push({
      id: word.id || `w-${normalized.length + 1}`,
      text,
      start,
      end,
    });
    prevEnd = end;
  }

  return normalized;
}

/**
 * Shift a word and all following words by `deltaSec` without crossing the preceding
 * word or overflowing `clipDurationSec`.
 */
export function shiftWordsFromIndex(
  words: SubtitleWord[],
  fromWordId: string,
  deltaSec: number,
  clipDurationSec: number
): SubtitleWord[] {
  const idx = words.findIndex((w) => w.id === fromWordId);
  if (idx === -1 || !Number.isFinite(deltaSec) || Math.abs(deltaSec) < 0.0005) {
    return words;
  }

  const maxSec = resolveClipMaxSec(words, clipDurationSec);
  const prevEnd = idx > 0 ? words[idx - 1].end : 0;
  const target = words[idx];
  const lastWord = words[words.length - 1];

  const minDelta = prevEnd - target.start;
  const maxDelta = maxSec - lastWord.end;
  const appliedDelta = clamp(deltaSec, minDelta, Math.max(minDelta, maxDelta));

  if (Math.abs(appliedDelta) < 0.0005) {
    return words;
  }

  return words.map((word, i) => {
    if (i < idx) return word;
    const duration = Math.max(MIN_WORD_DURATION_SEC, word.end - word.start);
    const nextStart = roundWordTime(clamp(word.start + appliedDelta, prevEnd, Math.max(prevEnd, maxSec - MIN_WORD_DURATION_SEC)));
    const nextEnd = roundWordTime(clamp(nextStart + duration, nextStart + MIN_WORD_DURATION_SEC, maxSec));
    return {
      ...word,
      start: nextStart,
      end: nextEnd,
    };
  });
}

/**
 * Move a single word block horizontally to `nextStartSec`.
 * - When `rippleFollowing` is false (default), the word stays strictly bounded between
 *   its previous and next neighbors.
 * - When `rippleFollowing` is true, all following words shift by the same delta.
 */
export function moveWordBlock(
  words: SubtitleWord[],
  wordId: string,
  nextStartSec: number,
  clipDurationSec: number,
  options: WordMoveOptions = {}
): SubtitleWord[] {
  const idx = words.findIndex((w) => w.id === wordId);
  if (idx === -1 || !Number.isFinite(nextStartSec)) return words;

  const target = words[idx];
  const snappedTargetStart = snapWordTime(nextStartSec, options.snapStepSec);

  if (options.rippleFollowing) {
    const delta = snappedTargetStart - target.start;
    return shiftWordsFromIndex(words, wordId, delta, clipDurationSec);
  }

  const maxSec = resolveClipMaxSec(words, clipDurationSec);
  const prevEnd = idx > 0 ? words[idx - 1].end : 0;
  const nextStart = idx < words.length - 1 ? words[idx + 1].start : maxSec;
  const availableSpace = Math.max(0, nextStart - prevEnd);
  const origDuration = Math.max(MIN_WORD_DURATION_SEC, target.end - target.start);
  const effectiveDuration = Math.min(origDuration, Math.max(MIN_WORD_DURATION_SEC, availableSpace));

  const maxAllowedStart = Math.max(prevEnd, nextStart - effectiveDuration);
  const clampedStart = roundWordTime(clamp(snappedTargetStart, prevEnd, maxAllowedStart));
  const clampedEnd = roundWordTime(
    clamp(clampedStart + effectiveDuration, clampedStart + MIN_WORD_DURATION_SEC, Math.max(clampedStart + MIN_WORD_DURATION_SEC, nextStart))
  );

  if (clampedStart === target.start && clampedEnd === target.end) {
    return words;
  }

  return words.map((word, i) =>
    i === idx
      ? {
          ...word,
          start: clampedStart,
          end: clampedEnd,
        }
      : word
  );
}

/**
 * Trim the start or end handle of a single word block while preserving
 * `MIN_WORD_DURATION_SEC` and preventing overlap with neighboring words.
 */
export function resizeWordEdge(
  words: SubtitleWord[],
  wordId: string,
  edge: 'start' | 'end',
  nextTimeSec: number,
  clipDurationSec: number,
  options: WordResizeOptions = {}
): SubtitleWord[] {
  const idx = words.findIndex((w) => w.id === wordId);
  if (idx === -1 || !Number.isFinite(nextTimeSec)) return words;

  const target = words[idx];
  const maxSec = resolveClipMaxSec(words, clipDurationSec);
  const snapped = snapWordTime(nextTimeSec, options.snapStepSec);

  if (edge === 'start') {
    const prevEnd = idx > 0 ? words[idx - 1].end : 0;
    const maxStart = Math.max(prevEnd, target.end - MIN_WORD_DURATION_SEC);
    const clampedStart = roundWordTime(clamp(snapped, prevEnd, maxStart));
    if (clampedStart === target.start) return words;
    return words.map((word, i) =>
      i === idx ? { ...word, start: clampedStart } : word
    );
  }

  const nextStart = idx < words.length - 1 ? words[idx + 1].start : maxSec;
  const minEnd = Math.min(nextStart, target.start + MIN_WORD_DURATION_SEC);
  const clampedEnd = roundWordTime(clamp(snapped, minEnd, Math.max(minEnd, nextStart)));
  if (clampedEnd === target.end) return words;
  return words.map((word, i) =>
    i === idx ? { ...word, end: clampedEnd } : word
  );
}

/**
 * Nudge a word block earlier or later by `deltaSec` (e.g. -0.1, -0.05, +0.05, +0.1).
 */
export function nudgeWordTiming(
  words: SubtitleWord[],
  wordId: string,
  deltaSec: number,
  clipDurationSec: number,
  options: Pick<WordMoveOptions, 'rippleFollowing'> = {}
): SubtitleWord[] {
  const target = words.find((w) => w.id === wordId);
  if (!target || !Number.isFinite(deltaSec)) return words;
  return moveWordBlock(words, wordId, target.start + deltaSec, clipDurationSec, {
    rippleFollowing: options.rippleFollowing,
  });
}

/**
 * Lock the selected word's `start` or `end` boundary directly to the current video playhead.
 * If the playhead is past the opposite boundary, shifts the whole word smoothly so the
 * action always lands intuitively at the playhead without violating neighbor bounds.
 */
export function snapWordEdgeToPlayhead(
  words: SubtitleWord[],
  wordId: string,
  edge: 'start' | 'end',
  playheadSec: number,
  clipDurationSec: number,
  options: WordPlayheadSnapOptions = {}
): SubtitleWord[] {
  const idx = words.findIndex((w) => w.id === wordId);
  if (idx === -1 || !Number.isFinite(playheadSec)) return words;

  const target = words[idx];
  const maxSec = resolveClipMaxSec(words, clipDurationSec);
  const clampedPlayhead = roundWordTime(clamp(playheadSec, 0, maxSec));

  if (edge === 'start') {
    if (clampedPlayhead <= target.end - MIN_WORD_DURATION_SEC) {
      return resizeWordEdge(words, wordId, 'start', clampedPlayhead, clipDurationSec);
    }
    return moveWordBlock(words, wordId, clampedPlayhead, clipDurationSec, {
      rippleFollowing: options.rippleFollowing,
    });
  }

  if (clampedPlayhead >= target.start + MIN_WORD_DURATION_SEC) {
    return resizeWordEdge(words, wordId, 'end', clampedPlayhead, clipDurationSec);
  }

  const origDuration = Math.max(MIN_WORD_DURATION_SEC, target.end - target.start);
  const desiredStart = Math.max(0, clampedPlayhead - origDuration);
  const moved = moveWordBlock(words, wordId, desiredStart, clipDurationSec, {
    rippleFollowing: false,
  });
  return resizeWordEdge(moved, wordId, 'end', clampedPlayhead, clipDurationSec);
}

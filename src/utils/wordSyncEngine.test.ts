import test from 'node:test';
import assert from 'node:assert/strict';
import type { SubtitleWord } from '../types';
import {
  MIN_WORD_DURATION_SEC,
  moveWordBlock,
  normalizeClipWords,
  nudgeWordTiming,
  resizeWordEdge,
  shiftWordsFromIndex,
  snapWordEdgeToPlayhead,
} from './wordSyncEngine';

const BASE_WORDS: SubtitleWord[] = [
  { id: 'w1', text: 'Give', start: 0.4, end: 0.8 },
  { id: 'w2', text: 'this', start: 1.0, end: 1.4 },
  { id: 'w3', text: 'away', start: 1.8, end: 2.3 },
  { id: 'w4', text: 'now', start: 2.5, end: 3.0 },
];

test('moveWordBlock moves a word horizontally and clamps against neighbor boundaries', () => {
  const moved = moveWordBlock(BASE_WORDS, 'w2', 1.2, 10);
  assert.equal(moved[1].start, 1.2);
  assert.equal(moved[1].end, 1.6);

  // Attempting to drag past w3.start (1.8) clamps end cleanly at 1.8
  const clampedRight = moveWordBlock(BASE_WORDS, 'w2', 2.4, 10);
  assert.equal(clampedRight[1].end, 1.8);
  assert.equal(clampedRight[1].start, 1.4);

  // Attempting to drag before w1.end (0.8) clamps start cleanly at 0.8
  const clampedLeft = moveWordBlock(BASE_WORDS, 'w2', 0.2, 10);
  assert.equal(clampedLeft[1].start, 0.8);
  assert.equal(clampedLeft[1].end, 1.2);
});

test('moveWordBlock with rippleFollowing shifts all subsequent words together', () => {
  const rippled = moveWordBlock(BASE_WORDS, 'w2', 1.5, 10, {
    rippleFollowing: true,
  });
  // w1 untouched
  assert.equal(rippled[0].start, 0.4);
  assert.equal(rippled[0].end, 0.8);
  // w2..w4 all shifted +0.5s
  assert.equal(rippled[1].start, 1.5);
  assert.equal(rippled[1].end, 1.9);
  assert.equal(rippled[2].start, 2.3);
  assert.equal(rippled[2].end, 2.8);
  assert.equal(rippled[3].start, 3.0);
  assert.equal(rippled[3].end, 3.5);
});

test('moveWordBlock supports 0.05s snap increments', () => {
  const snapped = moveWordBlock(BASE_WORDS, 'w2', 1.13, 10, {
    snapStepSec: 0.05,
  });
  assert.equal(snapped[1].start, 1.15);
  assert.equal(snapped[1].end, 1.55);
});

test('resizeWordEdge trims start and end handles without overlapping neighbors or violating min duration', () => {
  const extendedEnd = resizeWordEdge(BASE_WORDS, 'w2', 'end', 1.75, 10);
  assert.equal(extendedEnd[1].start, 1.0);
  assert.equal(extendedEnd[1].end, 1.75);

  // Clamps against w3.start (1.8)
  const clampedEnd = resizeWordEdge(BASE_WORDS, 'w2', 'end', 2.2, 10);
  assert.equal(clampedEnd[1].end, 1.8);

  // Cannot shrink below MIN_WORD_DURATION_SEC
  const minEnd = resizeWordEdge(BASE_WORDS, 'w2', 'end', 1.01, 10);
  assert.ok(minEnd[1].end - minEnd[1].start >= MIN_WORD_DURATION_SEC - 0.0001);

  const minStart = resizeWordEdge(BASE_WORDS, 'w2', 'start', 1.39, 10);
  assert.ok(minStart[1].end - minStart[1].start >= MIN_WORD_DURATION_SEC - 0.0001);
});

test('nudgeWordTiming applies quick delta nudges with optional ripple', () => {
  const nudged = nudgeWordTiming(BASE_WORDS, 'w2', 0.1, 10);
  assert.equal(nudged[1].start, 1.1);
  assert.equal(nudged[1].end, 1.5);
  assert.equal(nudged[2].start, 1.8);

  const nudgedRipple = nudgeWordTiming(BASE_WORDS, 'w2', -0.1, 10, {
    rippleFollowing: true,
  });
  assert.equal(nudgedRipple[1].start, 0.9);
  assert.equal(nudgedRipple[2].start, 1.7);
  assert.equal(nudgedRipple[3].start, 2.4);
});

test('snapWordEdgeToPlayhead locks start or end to current playhead smoothly', () => {
  // Playhead inside gap before w2 -> trims w2.start to playhead
  const snapStartEarlier = snapWordEdgeToPlayhead(BASE_WORDS, 'w2', 'start', 0.9, 10);
  assert.equal(snapStartEarlier[1].start, 0.9);
  assert.equal(snapStartEarlier[1].end, 1.4);

  // Playhead after w2.end with rippleFollowing -> moves w2 and following words so w2 starts at playhead
  const snapStartLater = snapWordEdgeToPlayhead(BASE_WORDS, 'w2', 'start', 1.6, 10, {
    rippleFollowing: true,
  });
  assert.equal(snapStartLater[1].start, 1.6);
  assert.equal(snapStartLater[1].end, 2.0);
  assert.equal(snapStartLater[2].start, 2.4);

  // Playhead after w2.end -> extends w2.end up to playhead
  const snapEndLater = snapWordEdgeToPlayhead(BASE_WORDS, 'w2', 'end', 1.7, 10);
  assert.equal(snapEndLater[1].start, 1.0);
  assert.equal(snapEndLater[1].end, 1.7);
});

test('shiftWordsFromIndex respects clipDurationSec upper bound', () => {
  const shifted = shiftWordsFromIndex(BASE_WORDS, 'w3', 5.0, 4.0);
  assert.equal(shifted[3].end, 4.0);
  assert.equal(shifted[2].start, 2.8);
});

test('normalizeClipWords repairs NaN/inverted/overlapping words and drops trimmed words when requested', () => {
  const dirty: SubtitleWord[] = [
    { id: 'x1', text: 'Hello', start: -0.5, end: Number.NaN },
    { id: 'x2', text: 'broken', start: Number.NaN, end: 0.1 },
    { id: 'x3', text: 'world', start: 0.2, end: 9.5 },
    { id: 'x4', text: 'after', start: 4.5, end: 5.0 },
  ];

  const repaired = normalizeClipWords(dirty, 3.0, { dropBeyondDuration: true });
  assert.equal(repaired.length, 3);
  assert.equal(repaired[0].start, 0);
  for (let i = 1; i < repaired.length; i += 1) {
    assert.ok(repaired[i].start >= repaired[i - 1].end);
    assert.ok(repaired[i].end > repaired[i].start);
    assert.ok(repaired[i].end <= 3.0);
  }
});

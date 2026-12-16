import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeDownloadProgressPercent,
  DEFAULT_CAPTION_ENGINE,
  DEFAULT_WHISPER_MODEL,
  formatWhisperModelLabel,
  getWhisperModelSpec,
  mapLanguageNameToWhisperCode,
  normalizeWhisperChunksToWords,
  sliceNormalizedWordsForClip,
  WHISPER_MODEL_SPECS,
} from './whisperCaptions.ts';

describe('whisperCaptions config & language mapping', () => {
  it('defaults to free local Browser Whisper with Whisper Base model', () => {
    assert.equal(DEFAULT_CAPTION_ENGINE, 'whisper-local');
    assert.equal(DEFAULT_WHISPER_MODEL, 'base');
    assert.equal(getWhisperModelSpec().id, 'base');
    assert.equal(getWhisperModelSpec('base').hfModelId, 'onnx-community/whisper-base');
    assert.equal(formatWhisperModelLabel('base'), 'Whisper Base');
    assert.equal(WHISPER_MODEL_SPECS.length, 3);
  });

  it('maps UI language names to Whisper ISO codes', () => {
    assert.equal(mapLanguageNameToWhisperCode('English'), 'en');
    assert.equal(mapLanguageNameToWhisperCode('Spanish'), 'es');
    assert.equal(mapLanguageNameToWhisperCode('French'), 'fr');
    assert.equal(mapLanguageNameToWhisperCode('Portuguese'), 'pt');
    assert.equal(mapLanguageNameToWhisperCode('German'), 'de');
    assert.equal(mapLanguageNameToWhisperCode('Japanese'), 'ja');
    assert.equal(mapLanguageNameToWhisperCode('Hindi'), 'hi');
    assert.equal(mapLanguageNameToWhisperCode('Auto'), undefined);
  });
});

describe('normalizeWhisperChunksToWords', () => {
  it('merges contractions, punctuation, and continuation subwords cleanly', () => {
    const words = normalizeWhisperChunksToWords(
      [
        { text: ' Don', timestamp: [0.1, 0.35] },
        { text: "'t", timestamp: [0.35, 0.48] },
        { text: ' stop', timestamp: [0.5, 0.85] },
        { text: '!', timestamp: [0.85, 0.92] },
        { text: ' incred', timestamp: [1.0, 1.3] },
        { text: 'ible', timestamp: [1.3, 1.65] },
      ],
      'clip-1',
      10
    );

    assert.equal(words.length, 3);
    assert.equal(words[0].text, "Don't");
    assert.equal(words[0].start, 0.1);
    assert.equal(words[0].end, 0.48);

    assert.equal(words[1].text, 'stop!');
    assert.equal(words[1].start, 0.5);
    assert.equal(words[1].end, 0.92);

    assert.equal(words[2].text, 'incredible');
    assert.equal(words[2].start, 1.0);
    assert.equal(words[2].end, 1.65);
  });

  it('filters Whisper non-speech bracket tags and resolves null trailing timestamps', () => {
    const words = normalizeWhisperChunksToWords(
      [
        { text: '[BLANK_AUDIO]', timestamp: [0, 0.4] },
        { text: ' Hello', timestamp: [0.5, 0.9] },
        { text: ' world', timestamp: [0.9, null] },
      ],
      'clip-2',
      3.0
    );

    assert.equal(words.length, 2);
    assert.equal(words[0].text, 'Hello');
    assert.equal(words[1].text, 'world');
    assert.ok(words[1].end > words[1].start);
    assert.ok(words[1].end <= 3.0);
  });

  it('enforces strictly monotonic non-overlapping word bounds within clip duration', () => {
    const words = normalizeWhisperChunksToWords(
      [
        { text: ' First', timestamp: [0.4, 1.2] },
        { text: ' second', timestamp: [0.9, 1.5] },
        { text: ' third', timestamp: [4.8, 7.5] },
      ],
      'clip-3',
      5.0
    );

    assert.equal(words.length, 3);
    assert.ok(words[1].start >= words[0].end);
    assert.ok(words[2].end <= 5.0);
    assert.ok(words[2].end > words[2].start);
  });

  it('interpolates consecutive null/NaN word timestamps proportionally and keeps comma-ended words separated', () => {
    const words = normalizeWhisperChunksToWords(
      [
        { text: ' One,', timestamp: [0.2, 0.5] },
        { text: 'two', timestamp: [null, null] },
        { text: ' three', timestamp: [Number.NaN, Number.NaN] },
        { text: ' four', timestamp: [1.4, 1.8] },
      ],
      'clip-4',
      4.0
    );

    assert.equal(words.length, 4);
    assert.deepEqual(
      words.map((w) => w.text),
      ['One,', 'two', 'three', 'four']
    );
    assert.ok(words[1].start >= 0.5 && words[1].end > words[1].start);
    assert.ok(words[2].start >= words[1].end && words[2].end <= 1.4);
    assert.equal(words[3].start, 1.4);
  });

  it('never pulls start backward or emits zero-duration words when tail-packed near clip end', () => {
    const words = normalizeWhisperChunksToWords(
      [
        { text: ' One', timestamp: [0.85, 0.98] },
        { text: ' two', timestamp: [0.97, 1.02] },
        { text: ' three', timestamp: [1.01, 1.05] },
      ],
      'clip-tail',
      1.0
    );

    assert.ok(words.length >= 2);
    for (let i = 0; i < words.length; i += 1) {
      assert.ok(words[i].end > words[i].start, `word ${i} should have positive duration`);
      assert.ok(words[i].end <= 1.0, `word ${i} end should stay within clip duration`);
      if (i > 0) {
        assert.ok(
          words[i].start >= words[i - 1].end,
          `word ${i} start (${words[i].start}) must not overlap prev end (${words[i - 1].end})`
        );
      }
    }
  });
});

describe('sliceNormalizedWordsForClip', () => {
  it('extracts clip-relative timestamps from a full-file Whisper transcript', () => {
    const allWords = normalizeWhisperChunksToWords(
      [
        { text: ' Intro', timestamp: [1.0, 2.0] },
        { text: ' Move', timestamp: [10.2, 10.7] },
        { text: ' fast', timestamp: [10.8, 11.4] },
        { text: ' now', timestamp: [12.0, 12.6] },
        { text: ' Outro', timestamp: [25.0, 26.0] },
      ],
      'full',
      30
    );

    const clipWords = sliceNormalizedWordsForClip(allWords, 10, 15, 'clip-a');
    assert.equal(clipWords.length, 3);
    assert.deepEqual(
      clipWords.map((w) => w.text),
      ['Move', 'fast', 'now']
    );
    assert.equal(clipWords[0].start, 0.2);
    assert.equal(clipWords[0].end, 0.7);
    assert.equal(clipWords[2].start, 2.0);
    assert.equal(clipWords[2].end, 2.6);
  });
});

describe('computeDownloadProgressPercent', () => {
  it('computes byte-weighted download percentage across model shards', () => {
    const pct = computeDownloadProgressPercent({
      'encoder.onnx': { loaded: 50, total: 100, progress: 50 },
      'decoder.onnx': { loaded: 150, total: 300, progress: 50 },
    });
    assert.equal(pct, 50);

    const done = computeDownloadProgressPercent({
      'encoder.onnx': { loaded: 100, total: 100, progress: 100 },
      'decoder.onnx': { loaded: 300, total: 300, progress: 100 },
    });
    assert.equal(done, 100);
  });
});

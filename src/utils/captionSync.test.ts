import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyCaptionSyncOffset,
  autoAlignWordsToAudioEnvelope,
  computeAudioEnergyEnvelope,
  distributePlainTranscriptToCues,
  estimateSpeechSyncOffsetSec,
  expandTimedCuesToWords,
  getSyncedSubtitleWindow,
  normalizeTimedItems,
  parseBracketedTranscriptToCues,
  parseTimestampToSec,
} from './captionSync';

test('parseTimestampToSec parses numbers, MM:SS.ms, HH:MM:SS, and trailing s strings', () => {
  assert.equal(parseTimestampToSec(14.5), 14.5);
  assert.equal(parseTimestampToSec('14.5s'), 14.5);
  assert.equal(parseTimestampToSec('01:05.25'), 65.25);
  assert.equal(parseTimestampToSec('[00:12,5]'), 12.5);
  assert.equal(parseTimestampToSec('1:02:03.5'), 3723.5);
  assert.equal(parseTimestampToSec('invalid'), null);
});

test('normalizeTimedItems auto-rebases absolute video timestamps to clip-relative 0..duration', () => {
  const absoluteCues = [
    { start: 32.4, end: 35.0, text: 'First spoken phrase' },
    { start: 35.2, end: 38.6, text: 'Second spoken phrase here' },
    { start: 60.0, end: 64.5, text: 'Final line of clip' },
  ];

  const normalized = normalizeTimedItems(absoluteCues, {
    clipDurationSec: 33,
    sourceStartSec: 32,
    sourceEndSec: 65,
  });

  assert.equal(normalized.length, 3);
  assert.equal(normalized[0].start, 0.4);
  assert.equal(normalized[0].end, 3.0);
  assert.equal(normalized[2].start, 28.0);
  assert.equal(normalized[2].end, 32.5);
});

test('normalizeTimedItems auto-converts accidental millisecond timestamps to seconds', () => {
  const msCues = [
    { start: 500, end: 2500, text: 'Hello world' },
    { start: 2600, end: 5200, text: 'Timing now fixed' },
  ];

  const normalized = normalizeTimedItems(msCues, {
    clipDurationSec: 30,
    sourceStartSec: 0,
  });

  assert.equal(normalized[0].start, 0.5);
  assert.equal(normalized[0].end, 2.5);
  assert.equal(normalized[1].start, 2.6);
  assert.equal(normalized[1].end, 5.2);
});

test('expandTimedCuesToWords distributes words proportionally and monotonically inside each cue', () => {
  const words = expandTimedCuesToWords(
    [
      { start: 1.0, end: 3.0, text: 'I built extraordinary systems' },
      { start: 3.5, end: 5.0, text: 'every day.' },
    ],
    'clip-1',
    { clipDurationSec: 20 }
  );

  assert.equal(words.length, 6);
  assert.equal(words[0].start, 1.0);
  assert.equal(words[3].end, 3.0);
  assert.equal(words[4].start, 3.5);
  assert.equal(words[5].end, 5.0);

  // Longer word ("extraordinary") receives more duration than short word ("I")
  const shortWordDur = words[0].end - words[0].start;
  const longWordDur = words[2].end - words[2].start;
  assert.ok(longWordDur > shortWordDur, 'longer spoken word should get longer duration');

  // Strictly monotonic
  for (let i = 1; i < words.length; i += 1) {
    assert.ok(words[i].start >= words[i - 1].end - 0.001);
    assert.ok(words[i].end > words[i].start);
  }
});

test('parseBracketedTranscriptToCues parses timestamped transcribe output cleanly', () => {
  const transcript = [
    '[00:00.5 - 00:02.8] Welcome back to the show',
    '[00:03.1 - 00:06.0] Today we fix caption timing.',
  ].join('\n');

  const cues = parseBracketedTranscriptToCues(transcript, 30);
  assert.equal(cues.length, 2);
  assert.equal(cues[0].start, 0.5);
  assert.equal(cues[0].end, 2.8);
  assert.equal(cues[1].text, 'Today we fix caption timing.');
});

test('distributePlainTranscriptToCues creates monotonic timed cues across clip duration', () => {
  const cues = distributePlainTranscriptToCues(
    'You do not need to learn technical code anymore. You can launch a real website in minutes.',
    18
  );

  assert.ok(cues.length >= 2);
  const words = expandTimedCuesToWords(cues, 'plain-1', { clipDurationSec: 18 });
  assert.equal(words.length, 17);
  assert.ok(words[0].start >= 0);
  assert.ok(words[words.length - 1].end <= 18);
  for (let i = 1; i < words.length; i += 1) {
    assert.ok(words[i].start >= words[i - 1].end - 0.01);
  }
});

test('normalizeTimedItems handles shifted YouTube offsets and short 6s clips without dropping cues', () => {
  const shiftedCues = [
    { start: 56.2, end: 59.0, text: 'Started slightly before sourceStartSec' },
    { start: 59.5, end: 64.0, text: 'Continues cleanly through clip' },
  ];
  const normalized = normalizeTimedItems(shiftedCues, {
    clipDurationSec: 10,
    sourceStartSec: 60,
    sourceEndSec: 70,
  });
  assert.equal(normalized.length, 2);
  assert.equal(normalized[0].start, 0);
  assert.ok(normalized[1].end <= 10);

  const shortWords = expandTimedCuesToWords(
    [{ start: 0.2, end: 5.5, text: 'Short six second viral hook' }],
    'short-6',
    { clipDurationSec: 6 }
  );
  assert.equal(shortWords.length, 5);
  assert.ok(shortWords[shortWords.length - 1].end <= 6);
});

test('getSyncedSubtitleWindow respects sync offset and hides captions during silence', () => {
  const words = expandTimedCuesToWords(
    [
      { start: 2.0, end: 4.0, text: 'First two spoken words' },
      { start: 8.0, end: 10.0, text: 'After a long pause' },
    ],
    'clip-sync',
    { clipDurationSec: 15 }
  );

  // While playing at t=0.5 (before speech starts at 2.0s), captions should be hidden
  const introPlaying = getSyncedSubtitleWindow(words, 0.5, { isPlaying: true });
  assert.equal(introPlaying.words.length, 0);

  // While paused at t=0, preview first cue so creator can style it
  const pausedPreview = getSyncedSubtitleWindow(words, 0, { isPlaying: false });
  assert.equal(pausedPreview.words.length, 4);

  // During 4-second silence gap (t=6.0), captions should hide
  const silenceGap = getSyncedSubtitleWindow(words, 6.0, { isPlaying: true });
  assert.equal(silenceGap.words.length, 0);

  // With +0.5s delay offset, t=2.6 maps to effectiveTime=2.1 (hits first word)
  const delayedHit = getSyncedSubtitleWindow(words, 2.6, {
    isPlaying: true,
    syncOffsetSec: 0.5,
  });
  assert.equal(delayedHit.activeWordId, words[0].id);

  // applyCaptionSyncOffset shifts timestamps cleanly
  const shifted = applyCaptionSyncOffset(words, -0.5, 15);
  assert.equal(shifted[0].start, 1.5);
});

test('normalizeTimedItems does NOT falsely rebase clip-relative cues that have leading silence', () => {
  // Clip starts at sourceStartSec=10s, duration=40s, and has 11s of leading music/silence
  const relativeWithIntroSilence = [
    { start: 11.0, end: 13.5, text: 'I gotta give this away' },
    { start: 14.0, end: 17.0, text: 'this stream right now' },
  ];
  const normalized = normalizeTimedItems(relativeWithIntroSilence, {
    clipDurationSec: 40,
    sourceStartSec: 10,
    sourceEndSec: 50,
  });
  // Must stay at 11.0s (NOT wrongly subtracted down to 1.0s)
  assert.equal(normalized[0].start, 11);
  assert.equal(normalized[1].start, 14);
});

test('expandTimedCuesToWords never stretches fast speech past cue end into the next cue', () => {
  const words = expandTimedCuesToWords(
    [
      { start: 1.0, end: 1.6, text: 'I gotta give this away' },
      { start: 1.65, end: 2.3, text: 'to the right person' },
    ],
    'fast-irl',
    { clipDurationSec: 10 }
  );
  assert.equal(words.length, 9);
  // First 5 words must stay strictly <= 1.6s and never spill into cue 2 starting at 1.65s
  assert.ok(words[4].end <= 1.65, `Expected word 5 end <= 1.65, got ${words[4].end}`);
  assert.equal(words[5].start, 1.65);
  for (let i = 1; i < words.length; i += 1) {
    assert.ok(words[i].start >= words[i - 1].end - 0.01);
  }
});

test('computeAudioEnergyEnvelope and autoAlignWordsToAudioEnvelope snap shifted captions to real speech', () => {
  const sampleRate = 16000;
  const durationSec = 8;
  const pcm = new Float32Array(sampleRate * durationSec);

  // Real spoken bursts at [1.6s..3.2s] and [4.6s..6.2s], silence elsewhere
  const writeTone = (startSec: number, endSec: number) => {
    const s = Math.floor(startSec * sampleRate);
    const e = Math.floor(endSec * sampleRate);
    for (let i = s; i < e; i += 1) {
      pcm[i] = 0.65 * Math.sin((2 * Math.PI * 240 * i) / sampleRate);
    }
  };
  writeTone(1.6, 3.2);
  writeTone(4.6, 6.2);

  const envelope = computeAudioEnergyEnvelope(pcm, sampleRate, 0.05);
  assert.equal(envelope.length, 160);
  assert.ok(envelope[4] < 0.05); // silence at 0.2s
  assert.ok(envelope[40] > 0.7); // speech at 2.0s

  // AI returned captions shifted 0.6s TOO EARLY ([1.0..2.6] and [4.0..5.6])
  const earlyWords = expandTimedCuesToWords(
    [
      { start: 1.0, end: 2.6, text: 'Give this away right now' },
      { start: 4.0, end: 5.6, text: 'To the right person today' },
    ],
    'align-test',
    { clipDurationSec: durationSec }
  );

  const est = estimateSpeechSyncOffsetSec(earlyWords, envelope, 0.05);
  assert.ok(est.offsetSec >= 0.45 && est.offsetSec <= 0.75, `Expected ~+0.6s shift, got ${est.offsetSec}`);

  const aligned = autoAlignWordsToAudioEnvelope(earlyWords, envelope, durationSec, 0.05);
  assert.ok(
    Math.abs(aligned.words[0].start - 1.6) <= 0.15,
    `Expected aligned start ~1.6s, got ${aligned.words[0].start}`
  );
});

test('applyCaptionSyncOffset stays monotonic and non-overlapping when clamped near 0 or duration', () => {
  const words = [
    { id: 'a', text: 'First', start: 0.1, end: 0.35 },
    { id: 'b', text: 'second', start: 0.4, end: 0.7 },
    { id: 'c', text: 'third', start: 0.75, end: 1.0 },
  ];
  const clampedStart = applyCaptionSyncOffset(words, -0.8, 2.0);
  for (let i = 1; i < clampedStart.length; i += 1) {
    assert.ok(clampedStart[i].start >= clampedStart[i - 1].end);
    assert.ok(clampedStart[i].end > clampedStart[i].start);
  }
  assert.ok(clampedStart[clampedStart.length - 1].end <= 2.0);
});

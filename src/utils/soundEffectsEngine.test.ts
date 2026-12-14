import test from 'node:test';
import assert from 'node:assert/strict';
import type { SubtitleWord } from '../types';
import {
  autoGenerateKeyMomentSfx,
  buildAutomatedSoundEffects,
  detectKeyCaptionMoments,
  getAutoSfxMaxCuesForIntensity,
  getTriggeredSoundEffectCues,
  insertSoundEffectCue,
  removeSoundEffectCue,
  SOUND_EFFECT_PRESETS,
  syncSoundEffectsToWords,
  updateSoundEffectCue,
} from './soundEffectsEngine';

const SAMPLE_WORDS: SubtitleWord[] = [
  { id: 'w1', text: 'Publishing', start: 0.0, end: 0.45 },
  { id: 'w2', text: 'every', start: 0.45, end: 0.8 },
  { id: 'w3', text: 'Monday', start: 0.8, end: 1.3 },
  { id: 'w4', text: 'grew', start: 1.3, end: 1.6 },
  { id: 'w5', text: 'listeners', start: 1.6, end: 2.1 },
  { id: 'w6', text: '10x', start: 2.1, end: 2.55 },
  { id: 'w7', text: 'faster', start: 2.55, end: 3.1 },
  { id: 'w8', text: 'because', start: 3.5, end: 3.9 },
  { id: 'w9', text: 'stop', start: 4.8, end: 5.2 },
  { id: 'w10', text: 'chasing', start: 5.2, end: 5.7 },
  { id: 'w11', text: 'viral', start: 6.4, end: 6.9 },
];

test('SOUND_EFFECT_PRESETS includes punch, whoosh, and ding with unique IDs', () => {
  const ids = SOUND_EFFECT_PRESETS.map((p) => p.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ids.includes('punch'));
  assert.ok(ids.includes('whoosh'));
  assert.ok(ids.includes('ding'));
});

test('detectKeyCaptionMoments identifies opening hook, stats, and impact words with suggested effects', () => {
  const moments = detectKeyCaptionMoments(SAMPLE_WORDS, 5);
  assert.ok(moments.length >= 3);
  assert.equal(moments[0].wordId, 'w1');
  assert.equal(moments[0].suggestedEffectId, 'whoosh');

  const statMoment = moments.find((m) => m.wordId === 'w6');
  assert.ok(statMoment, 'Expected numeric stat "10x" to be detected');
  assert.equal(statMoment.suggestedEffectId, 'ding');

  const stopMoment = moments.find((m) => m.wordId === 'w9');
  assert.ok(stopMoment, 'Expected impact word "stop" to be detected');
  assert.equal(stopMoment.suggestedEffectId, 'punch');
});

test('insertSoundEffectCue, updateSoundEffectCue, and removeSoundEffectCue maintain sorted clamped cues', () => {
  let cues = insertSoundEffectCue(
    [],
    { effectId: 'ding', timestampSec: 4.2, wordId: 'w9', wordText: 'stop' },
    20
  );
  cues = insertSoundEffectCue(
    cues,
    { effectId: 'punch', timestampSec: 1.5, wordId: 'w4', wordText: 'grew' },
    20
  );
  assert.equal(cues.length, 2);
  assert.equal(cues[0].effectId, 'punch');
  assert.equal(cues[1].effectId, 'ding');

  // Updating timestamp resorts cleanly and clamps to clip duration
  cues = updateSoundEffectCue(
    cues,
    cues[0].id,
    { effectId: 'whoosh', timestampSec: 25, volume: 90 },
    20
  );
  assert.equal(cues[1].effectId, 'whoosh');
  assert.equal(cues[1].timestampSec, 20);
  assert.equal(cues[1].volume, 90);

  cues = removeSoundEffectCue(cues, cues[0].id);
  assert.equal(cues.length, 1);
});

test('autoGenerateKeyMomentSfx builds synced cues and getTriggeredSoundEffectCues fires cleanly during playback', () => {
  const cues = autoGenerateKeyMomentSfx(SAMPLE_WORDS, 12, 4);
  assert.ok(cues.length >= 3);

  // Trigger at start (0.0s cue fires when advancing from 0 -> 0.1)
  const atStart = getTriggeredSoundEffectCues(cues, 0, 0.1);
  assert.equal(atStart.length, 1);
  assert.equal(atStart[0].timestampSec, 0);

  // Trigger mid-clip stat cue (2.1s)
  const midHit = getTriggeredSoundEffectCues(cues, 2.0, 2.15);
  assert.equal(midHit.length, 1);
  assert.equal(midHit[0].wordText, '10x');

  // Large forward jump (scrub) or backward seek should not trigger cues
  assert.equal(getTriggeredSoundEffectCues(cues, 0.5, 5.0).length, 0);
  assert.equal(getTriggeredSoundEffectCues(cues, 3.0, 2.0).length, 0);
});

test('buildAutomatedSoundEffects scales cue density with editIntensity and respects enabled flag', () => {
  assert.equal(getAutoSfxMaxCuesForIntensity('Subtle'), 2);
  assert.equal(getAutoSfxMaxCuesForIntensity('Bold'), 4);
  assert.equal(getAutoSfxMaxCuesForIntensity('Max'), 6);

  const disabled = buildAutomatedSoundEffects(SAMPLE_WORDS, 12, {
    intensity: 'Max',
    enabled: false,
  });
  assert.equal(disabled.length, 0);

  const subtle = buildAutomatedSoundEffects(SAMPLE_WORDS, 12, {
    intensity: 'Subtle',
    enabled: true,
  });
  assert.ok(subtle.length <= 2 && subtle.length > 0);

  const maxCues = buildAutomatedSoundEffects(SAMPLE_WORDS, 12, {
    intensity: 'Max',
    enabled: true,
    syncOffsetSec: 0.25,
  });
  assert.ok(maxCues.length >= subtle.length);
  assert.equal(maxCues[0].timestampSec, 0.25);
});

test('syncSoundEffectsToWords keeps word-linked sound effects locked when word timings move', () => {
  const cues = buildAutomatedSoundEffects(SAMPLE_WORDS, 12, {
    intensity: 'Bold',
    enabled: true,
  });
  const statCueBefore = cues.find((c) => c.wordId === 'w6');
  assert.ok(statCueBefore);
  assert.equal(statCueBefore.timestampSec, 2.1);

  const shiftedWords = SAMPLE_WORDS.map((w) =>
    w.id === 'w6' ? { ...w, start: 2.65, end: 3.05 } : w
  );
  const synced = syncSoundEffectsToWords(cues, shiftedWords, 12);
  const statCueAfter = synced.find((c) => c.wordId === 'w6');
  assert.ok(statCueAfter);
  assert.equal(statCueAfter.timestampSec, 2.65);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CAPTION_ANIMATION_PRESETS,
  DEFAULT_CAPTION_ANIMATION_ID,
  filterWordsForAnimation,
  getCaptionAnimationLabel,
  getCaptionAnimationPreset,
  resolveCaptionAnimationId,
} from './captionAnimations';

const SAMPLE_WORDS = [
  { id: 'w1', text: 'Publishing' },
  { id: 'w2', text: 'every' },
  { id: 'w3', text: 'single' },
  { id: 'w4', text: 'Monday' },
];

test('CAPTION_ANIMATION_PRESETS exposes unique IDs including typewriter, bouncy-pop, word-glow, and slide-up', () => {
  const ids = CAPTION_ANIMATION_PRESETS.map((p) => p.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const required of ['none', 'bouncy-pop', 'typewriter', 'word-glow', 'slide-up'] as const) {
    assert.ok(ids.includes(required), `Missing required animation preset: ${required}`);
  }
});

test('resolveCaptionAnimationId falls back safely to default static preset for unknown values', () => {
  assert.equal(resolveCaptionAnimationId(undefined), DEFAULT_CAPTION_ANIMATION_ID);
  assert.equal(resolveCaptionAnimationId('nonexistent'), DEFAULT_CAPTION_ANIMATION_ID);
  assert.equal(resolveCaptionAnimationId('bouncy-pop'), 'bouncy-pop');
  assert.equal(getCaptionAnimationLabel('word-glow'), 'Word Glow');
  assert.equal(getCaptionAnimationPreset('typewriter').progressiveReveal, true);
});

test('filterWordsForAnimation reveals words progressively for typewriter and keeps full window for non-progressive presets', () => {
  const tw = filterWordsForAnimation(SAMPLE_WORDS, 'w2', 'typewriter');
  assert.equal(tw.activeIndex, 1);
  assert.deepEqual(
    tw.visibleWords.map((w) => w.id),
    ['w1', 'w2']
  );

  const pop = filterWordsForAnimation(SAMPLE_WORDS, 'w2', 'bouncy-pop');
  assert.equal(pop.activeIndex, 1);
  assert.equal(pop.visibleWords.length, 4);

  // Fallback to first word when activeWordId is null
  const twNull = filterWordsForAnimation(SAMPLE_WORDS, null, 'typewriter');
  assert.equal(twNull.activeIndex, 0);
  assert.deepEqual(
    twNull.visibleWords.map((w) => w.id),
    ['w1']
  );
});

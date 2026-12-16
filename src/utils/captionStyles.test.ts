import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CAPTION_FONT_OPTIONS,
  CAPTION_STYLE_PRESETS,
  filterCaptionStyles,
  getCaptionFontStack,
  getCaptionStylePreset,
  groupCaptionStylesByCategory,
  resolveCaptionRenderStyles,
} from './captionStyles';

test('caption style catalog contains all 98 presets and 40 unique fonts with zero duplicate IDs', () => {
  assert.equal(CAPTION_STYLE_PRESETS.length, 98);
  assert.equal(CAPTION_FONT_OPTIONS.length, 40);

  const presetIds = new Set(CAPTION_STYLE_PRESETS.map((p) => p.id));
  assert.equal(presetIds.size, CAPTION_STYLE_PRESETS.length);

  const fontIds = new Set(CAPTION_FONT_OPTIONS.map((f) => f.id.toLowerCase()));
  assert.equal(fontIds.size, CAPTION_FONT_OPTIONS.length);

  // Legacy & featured presets preserved
  for (const presetId of ['viral-sprint', 'streamer-seam-pop', 'bold-pop', 'clean', 'podcast', 'editorial']) {
    assert.equal(getCaptionStylePreset(presetId).id, presetId);
  }

  // Representative presets from aicaptioncut.com/styles/ present
  for (const id of [
    'cinematic',
    'luxe',
    'beast',
    'impactful',
    'neon-pulse',
    'hot-take',
    'hindi-bold',
    'sunset',
    'love-notes',
    'stop-scroll',
  ]) {
    assert.equal(getCaptionStylePreset(id).id, id);
  }
});

test('filterCaptionStyles matches style name, category, and font family names', () => {
  const viralOnly = filterCaptionStyles('', 'Viral');
  assert.ok(viralOnly.length >= 8);
  assert.ok(viralOnly.every((p) => p.category === 'Viral'));

  const playfairMatches = filterCaptionStyles('Playfair', 'All');
  assert.ok(playfairMatches.length >= 4);

  const beastMatch = filterCaptionStyles('Beast', 'Trending');
  assert.ok(beastMatch.some((p) => p.id === 'beast'));

  const groups = groupCaptionStylesByCategory();
  assert.ok(groups.length >= 10);
});

test('resolveCaptionRenderStyles applies preset typography, active gradient/box styles, and custom font overrides', () => {
  const luxe = resolveCaptionRenderStyles('luxe', undefined, 'preview');
  assert.equal(luxe.preset.id, 'luxe');
  assert.ok(String(luxe.activeWordStyle.fontFamily).includes('Playfair Display'));
  assert.ok(String(luxe.activeWordStyle.backgroundImage).includes('linear-gradient'));

  const beastFullscreen = resolveCaptionRenderStyles('beast', undefined, 'fullscreen');
  assert.equal(beastFullscreen.paragraphStyle.fontSize, '28px');
  assert.equal(beastFullscreen.activeWordStyle.backgroundColor, '#ffd60a');

  const overridden = resolveCaptionRenderStyles('cinematic', 'Bungee', 'preview');
  assert.equal(overridden.paragraphStyle.fontFamily, getCaptionFontStack('Bungee'));
  assert.equal(overridden.activeWordStyle.fontFamily, getCaptionFontStack('Bungee'));
});

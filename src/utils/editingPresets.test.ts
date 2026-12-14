import test from 'node:test';
import assert from 'node:assert/strict';
import type { HighlightClip } from '../types';
import {
  applyEditingPresetToClip,
  DEFAULT_EDITING_PRESET_ID,
  EDITING_STYLE_PRESETS,
  getEditingStylePreset,
  getViralSprintWordAccent,
} from './editingPresets';
import { getCaptionStylePreset } from './captionStyles';

const SAMPLE_CLIP: HighlightClip = {
  id: 'clip-1',
  projectId: 'proj-1',
  sourceTitle: 'Sample Video',
  title: 'Sample Clip',
  hookTitle: 'Hook Title',
  sceneNotes: 'Close up',
  thumbnailUrl: '/thumb.jpg',
  sourceStartSec: 0,
  sourceEndSec: 30,
  durationSec: 30,
  scores: { hook: 23, engagement: 22, value: 21, shareability: 22 },
  totalScore: 88,
  words: [
    { id: 'w1', text: 'Give', start: 0.2, end: 0.5 },
    { id: 'w2', text: 'this', start: 0.5, end: 0.8 },
    { id: 'w3', text: 'away', start: 0.8, end: 1.2 },
  ],
  segments: [{ id: 'seg-1', label: 'Segment 1', startSec: 0, endSec: 30, enabled: true }],
  captionStyle: 'bold-pop',
  captionPositionY: 72,
  showHookBanner: true,
  aspectRatio: '9:16',
  framingLayout: 'speaker-track',
  cropOffsetX: 0,
  zoomLevel: 1.05,
  editIntensity: 'Bold',
  musicVolume: 20,
  voiceBoost: true,
  tags: ['#shorts'],
  createdAt: '2026-01-01T00:00:00Z',
};

test('Viral Sprint IRL is the default editing preset and pairs with viral-sprint caption style', () => {
  assert.equal(DEFAULT_EDITING_PRESET_ID, 'viral-sprint');
  const preset = getEditingStylePreset('viral-sprint');
  assert.equal(preset.captionStyle, 'viral-sprint');
  assert.equal(preset.captionPositionY, 50);
  assert.equal(preset.captionWindowSize, 3);
  assert.equal(preset.editIntensity, 'Max');
  assert.equal(preset.showHookBanner, false);

  const captionPreset = getCaptionStylePreset('viral-sprint');
  assert.equal(captionPreset.id, 'viral-sprint');
  assert.equal(captionPreset.base.fontFamily, 'Montserrat');
  assert.equal(captionPreset.base.textTransform, 'uppercase');
});

test('applyEditingPresetToClip configures center neon captions and Viral IRL grade with no watermark', () => {
  const updated = applyEditingPresetToClip(SAMPLE_CLIP, 'viral-sprint');
  assert.equal(updated.editingPresetId, 'viral-sprint');
  assert.equal(updated.captionStyle, 'viral-sprint');
  assert.equal(updated.captionPositionY, 50);
  assert.equal(updated.captionWindowSize, 3);
  assert.equal(updated.showHookBanner, false);
  assert.equal(updated.editIntensity, 'Max');
  assert.equal(updated.zoomLevel, 1.12);
  assert.equal(updated.colorGrade?.preset, 'Viral IRL');
  assert.ok((updated.colorGrade?.contrast ?? 0) > 10);
});

test('getViralSprintWordAccent highlights dramatic words in crimson and action words in neon green or mint', () => {
  const intense = getViralSprintWordAccent('CONGENITAL', 0);
  assert.equal(intense.color, '#FF3B30');

  const green = getViralSprintWordAccent('GIVE', 0);
  assert.equal(green.color, '#39FF14');

  const mint = getViralSprintWordAccent('SOMEONE', 2);
  assert.equal(mint.color, '#5EEAD4');
});

test('all editing presets have distinct IDs and valid settings', () => {
  const ids = new Set(EDITING_STYLE_PRESETS.map((p) => p.id));
  assert.equal(ids.size, EDITING_STYLE_PRESETS.length);
  for (const preset of EDITING_STYLE_PRESETS) {
    assert.ok(preset.captionPositionY >= 42 && preset.captionPositionY <= 84);
    assert.ok(preset.captionWindowSize >= 2 && preset.captionWindowSize <= 5);
  }
});

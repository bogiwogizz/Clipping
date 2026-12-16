import test from 'node:test';
import assert from 'node:assert/strict';
import type { HighlightClip } from '../types';
import {
  buildCanvasExportPlan,
  resolveExportDimensions,
} from './videoExporter';
import { DEFAULT_SPLIT_SCREEN_CONFIG } from './splitScreenEngine';

const BASE_CLIP: HighlightClip = {
  id: 'clip-test-1',
  projectId: 'proj-1',
  sourceTitle: 'Gaming VOD',
  title: 'Clutch 1v3',
  hookTitle: 'WAIT FOR THE END',
  sceneNotes: 'Facecam + Gameplay',
  thumbnailUrl: 'https://example.com/thumb.jpg',
  sourceStartSec: 10,
  sourceEndSec: 40,
  durationSec: 30,
  scores: { hook: 24, engagement: 24, value: 22, shareability: 24 },
  totalScore: 94,
  words: [],
  segments: [{ id: 'seg-1', label: 'Segment 1', startSec: 0, endSec: 30, enabled: true }],
  captionStyle: 'streamer-seam-pop',
  captionPositionY: 50,
  showHookBanner: false,
  aspectRatio: '9:16',
  framingLayout: 'split-screen',
  cropOffsetX: 0,
  zoomLevel: 1.0,
  editIntensity: 'Bold',
  musicVolume: 20,
  voiceBoost: true,
  tags: ['gaming'],
  createdAt: '2026-01-01T00:00:00.000Z',
};

test('resolveExportDimensions returns exact HD dimensions per aspect ratio', () => {
  assert.deepEqual(resolveExportDimensions('9:16'), { width: 1080, height: 1920 });
  assert.deepEqual(resolveExportDimensions('1:1'), { width: 1080, height: 1080 });
  assert.deepEqual(resolveExportDimensions('16:9'), { width: 1920, height: 1080 });
});

test('buildCanvasExportPlan computes exact 9:16 top/bottom canvas rects matching splitScreenEngine', () => {
  const clip: HighlightClip = {
    ...BASE_CLIP,
    splitScreen: {
      ...DEFAULT_SPLIT_SCREEN_CONFIG,
      enabled: true,
      splitRatio: 0.5,
      dividerStyle: 'glow',
      facecamBox: { x: 0.7, y: 0.03, width: 0.28, height: 0.34 },
      gameplayBox: { x: 0.2, y: 0.05, width: 0.6, height: 0.9 },
      facecamZoom: 1.25,
      gameplayZoom: 1.1,
    },
  };

  const plan = buildCanvasExportPlan({
    clip,
    sourceWidth: 1920,
    sourceHeight: 1080,
  });

  assert.equal(plan.mode, 'split-screen');
  assert.equal(plan.width, 1080);
  assert.equal(plan.height, 1920);
  assert.equal(plan.dividerStyle, 'glow');
  assert.ok(plan.splitPlan);
  assert.equal(plan.splitPlan.top.dx, 0);
  assert.equal(plan.splitPlan.top.dy, 0);
  assert.equal(plan.splitPlan.top.dw, 1080);
  assert.equal(plan.splitPlan.top.dh, 960);
  assert.equal(plan.splitPlan.bottom.dx, 0);
  assert.equal(plan.splitPlan.bottom.dy, 960);
  assert.equal(plan.splitPlan.bottom.dw, 1080);
  assert.equal(plan.splitPlan.bottom.dh, 960);

  // Sample aspect ratio matches pane aspect ratio (1080 / 960 = 1.125) -> zero stretch
  assert.ok(Math.abs(plan.splitPlan.top.sw / plan.splitPlan.top.sh - 1.125) < 0.01);
  assert.ok(Math.abs(plan.splitPlan.bottom.sw / plan.splitPlan.bottom.sh - 1.125) < 0.01);
});

test('buildCanvasExportPlan falls back to standard aspect-locked frame when split-screen is off', () => {
  const clip: HighlightClip = {
    ...BASE_CLIP,
    framingLayout: 'speaker-track',
    splitScreen: { ...DEFAULT_SPLIT_SCREEN_CONFIG, enabled: false },
  };
  const plan = buildCanvasExportPlan({
    clip,
    sourceWidth: 1920,
    sourceHeight: 1080,
  });
  assert.equal(plan.mode, 'standard');
  assert.ok(plan.standardFrame);
  assert.equal(plan.standardFrame.dw, 1080);
  assert.equal(plan.standardFrame.dh, 1920);
  assert.ok(Math.abs(plan.standardFrame.sw / plan.standardFrame.sh - 9 / 16) < 0.01);
});

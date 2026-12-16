import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyFacecamCornerPreset,
  applyNormalizedBoxDrag,
  clampNormalizedBox,
  computePaneCoverFrame,
  computeSplitScreenFramePlan,
  DEFAULT_SPLIT_SCREEN_CONFIG,
  getSplitScreenSeamPercent,
  isSplitScreenActive,
  MAX_PANE_ZOOM,
  MAX_SPLIT_RATIO,
  MIN_CROP_BOX_SIZE,
  MIN_PANE_ZOOM,
  MIN_SPLIT_RATIO,
  normalizeSplitScreenConfig,
  SPLIT_SCREEN_FACECAM_PRESETS,
  swapSplitScreenBoxes,
} from './splitScreenEngine';

test('clampNormalizedBox clamps width, height, and keeps box inside [0, 1]', () => {
  const clamped = clampNormalizedBox({ x: 0.9, y: -0.2, width: 0.4, height: 0.02 });
  assert.ok(clamped.width >= MIN_CROP_BOX_SIZE);
  assert.ok(clamped.height >= MIN_CROP_BOX_SIZE);
  assert.ok(clamped.x >= 0 && clamped.x + clamped.width <= 1.0001);
  assert.ok(clamped.y >= 0 && clamped.y + clamped.height <= 1.0001);
  assert.equal(clamped.x, 0.6);
  assert.equal(clamped.y, 0);
  assert.equal(clamped.height, MIN_CROP_BOX_SIZE);
});

test('normalizeSplitScreenConfig enforces splitRatio and zoom bounds', () => {
  const low = normalizeSplitScreenConfig({
    enabled: true,
    splitRatio: 0.1,
    facecamZoom: 0.2,
    gameplayZoom: 9.0,
    dividerStyle: 'glow',
  });
  assert.equal(low.enabled, true);
  assert.equal(low.splitRatio, MIN_SPLIT_RATIO);
  assert.equal(low.facecamZoom, MIN_PANE_ZOOM);
  assert.equal(low.gameplayZoom, MAX_PANE_ZOOM);
  assert.equal(low.dividerStyle, 'glow');

  const high = normalizeSplitScreenConfig({
    splitRatio: 0.95,
    facecamZoom: Number.NaN,
    dividerStyle: 'thin-dark',
  });
  assert.equal(high.splitRatio, MAX_SPLIT_RATIO);
  assert.equal(high.facecamZoom, 1.0);
  assert.equal(high.dividerStyle, 'thin-dark');
});

test('all facecam corner presets keep boxes strictly within [0, 1]', () => {
  assert.equal(SPLIT_SCREEN_FACECAM_PRESETS.length, 5);
  for (const preset of SPLIT_SCREEN_FACECAM_PRESETS) {
    const updated = applyFacecamCornerPreset(DEFAULT_SPLIT_SCREEN_CONFIG, preset.id);
    assert.equal(updated.enabled, true);
    for (const box of [updated.facecamBox, updated.gameplayBox]) {
      assert.ok(box.x >= 0);
      assert.ok(box.y >= 0);
      assert.ok(box.x + box.width <= 1.0001);
      assert.ok(box.y + box.height <= 1.0001);
    }
  }
});

test('swapSplitScreenBoxes swaps both boxes and zoom factors cleanly', () => {
  const initial = normalizeSplitScreenConfig({
    enabled: true,
    facecamBox: { x: 0.02, y: 0.03, width: 0.25, height: 0.3 },
    gameplayBox: { x: 0.2, y: 0.1, width: 0.6, height: 0.8 },
    facecamZoom: 1.4,
    gameplayZoom: 1.1,
  });
  const swapped = swapSplitScreenBoxes(initial);
  assert.deepEqual(swapped.facecamBox, initial.gameplayBox);
  assert.deepEqual(swapped.gameplayBox, initial.facecamBox);
  assert.equal(swapped.facecamZoom, 1.1);
  assert.equal(swapped.gameplayZoom, 1.4);
});

test('applyNormalizedBoxDrag moves and resizes without exceeding bounds or min size', () => {
  const start = { x: 0.1, y: 0.1, width: 0.3, height: 0.3 };
  const movedOut = applyNormalizedBoxDrag(start, 'move', 2.0, -0.5);
  assert.equal(movedOut.x, 0.7);
  assert.equal(movedOut.y, 0);
  assert.equal(movedOut.width, 0.3);

  const shrunk = applyNormalizedBoxDrag(start, 'se', -0.9, -0.9);
  assert.equal(shrunk.width, MIN_CROP_BOX_SIZE);
  assert.equal(shrunk.height, MIN_CROP_BOX_SIZE);
});

test('computePaneCoverFrame preserves exact aspect ratio with zero stretching or out-of-bounds sampling', () => {
  const frame = computePaneCoverFrame({
    sourceWidth: 1920,
    sourceHeight: 1080,
    box: { x: 0.02, y: 0.03, width: 0.28, height: 0.34 },
    destX: 0,
    destY: 0,
    destWidth: 1080,
    destHeight: 960,
    zoom: 1.0,
  });

  // Source sample aspect must match destination pane aspect (1080 / 960 = 1.125)
  const sampleAspect = frame.sw / frame.sh;
  const destAspect = frame.dw / frame.dh;
  assert.ok(Math.abs(sampleAspect - destAspect) < 0.01);

  // Sample rect must remain completely inside 1920x1080
  assert.ok(frame.sx >= 0);
  assert.ok(frame.sy >= 0);
  assert.ok(frame.sx + frame.sw <= 1920.01);
  assert.ok(frame.sy + frame.sh <= 1080.01);

  // CSS percentage dimensions must preserve natural 16:9 video aspect ratio inside 1080x960 pane
  const renderedCssW = (frame.css.widthPct / 100) * 1080;
  const renderedCssH = (frame.css.heightPct / 100) * 960;
  assert.ok(Math.abs(renderedCssW / renderedCssH - 1920 / 1080) < 0.02);
});

test('computePaneCoverFrame zooms inward around center while keeping source bounds valid', () => {
  const z1 = computePaneCoverFrame({
    sourceWidth: 1920,
    sourceHeight: 1080,
    box: { x: 0.7, y: 0.03, width: 0.28, height: 0.34 },
    destX: 0,
    destY: 0,
    destWidth: 1080,
    destHeight: 960,
    zoom: 1.0,
  });
  const z2 = computePaneCoverFrame({
    sourceWidth: 1920,
    sourceHeight: 1080,
    box: { x: 0.7, y: 0.03, width: 0.28, height: 0.34 },
    destX: 0,
    destY: 0,
    destWidth: 1080,
    destHeight: 960,
    zoom: 2.0,
  });

  assert.ok(Math.abs(z2.sw * 2 - z1.sw) < 1);
  assert.ok(Math.abs(z2.sh * 2 - z1.sh) < 1);
  assert.ok(z2.sx + z2.sw <= 1920.01);
});

test('computeSplitScreenFramePlan partitions 1080x1920 cleanly with zero gap', () => {
  const plan = computeSplitScreenFramePlan({
    sourceWidth: 1920,
    sourceHeight: 1080,
    outputWidth: 1080,
    outputHeight: 1920,
    config: normalizeSplitScreenConfig({ enabled: true, splitRatio: 0.45 }),
  });
  assert.equal(plan.topPaneHeight, 864);
  assert.equal(plan.bottomPaneHeight, 1056);
  assert.equal(plan.topPaneHeight + plan.bottomPaneHeight, 1920);
  assert.equal(plan.top.dy, 0);
  assert.equal(plan.bottom.dy, 864);
  assert.equal(getSplitScreenSeamPercent({ splitRatio: 0.45 }), 45);
});

test('isSplitScreenActive respects splitScreen.enabled and legacy framingLayout', () => {
  assert.equal(isSplitScreenActive(null), false);
  assert.equal(
    isSplitScreenActive({ framingLayout: 'speaker-track', splitScreen: undefined }),
    false
  );
  assert.equal(
    isSplitScreenActive({ framingLayout: 'split-screen', splitScreen: undefined }),
    true
  );
  assert.equal(
    isSplitScreenActive({
      framingLayout: 'split-screen',
      splitScreen: { ...DEFAULT_SPLIT_SCREEN_CONFIG, enabled: false },
    }),
    false
  );
  assert.equal(
    isSplitScreenActive({
      framingLayout: 'speaker-track',
      splitScreen: { ...DEFAULT_SPLIT_SCREEN_CONFIG, enabled: true },
    }),
    true
  );
});

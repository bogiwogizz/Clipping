import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyCropHandleDrag,
  computeCropRender,
  DEFAULT_CROP_RECT,
  formatCropSummary,
  isCropActive,
  normalizeCropRect,
} from './cropEngine';

test('normalizeCropRect clamps oversized edges while preserving minimum visible area', () => {
  const normalized = normalizeCropRect({ top: 60, bottom: 60, left: 50, right: 50 }, 20);
  assert.equal(normalized.top + normalized.bottom <= 80, true);
  assert.equal(normalized.left + normalized.right <= 80, true);
  assert.equal(normalized.top, 40);
  assert.equal(normalized.bottom, 40);
});

test('computeCropRender outputs CSS inset clip-path in mask mode and zoom transform in zoomToFill mode', () => {
  const mask = computeCropRender({ top: 10, right: 5, bottom: 15, left: 5, zoomToFill: false });
  assert.equal(mask.clipPath, 'inset(10% 5% 15% 5%)');
  assert.equal(mask.zoomScale, 1);
  assert.equal(mask.visibleWidthPct, 90);
  assert.equal(mask.visibleHeightPct, 75);

  const fill = computeCropRender({ top: 10, right: 10, bottom: 10, left: 10, zoomToFill: true });
  assert.equal(fill.clipPath, 'none');
  assert.equal(fill.zoomScale, 1.25);
  assert.equal(fill.translateXPct, 0);
  assert.equal(fill.translateYPct, 0);

  // While editing, overlay shows full uncropped frame so handles remain visible
  const editing = computeCropRender(
    { top: 12, right: 12, bottom: 12, left: 12, zoomToFill: false },
    { editing: true }
  );
  assert.equal(editing.clipPath, 'none');
  assert.equal(editing.zoomScale, 1);
});

test('applyCropHandleDrag resizes edges and pans crop box cleanly within frame bounds', () => {
  const resized = applyCropHandleDrag(DEFAULT_CROP_RECT, 'nw', 15, 20, 20);
  assert.equal(resized.left, 15);
  assert.equal(resized.top, 20);
  assert.equal(resized.right, 0);
  assert.equal(resized.bottom, 0);

  // Attempting to drag north handle past bottom boundary respects 20% min visible height
  const clamped = applyCropHandleDrag({ top: 10, right: 10, bottom: 50, left: 10 }, 'n', 0, 50, 20);
  assert.equal(clamped.top, 30);
  assert.equal(clamped.bottom, 50);

  // Moving the crop box preserves width/height while clamping to frame edges
  const moved = applyCropHandleDrag({ top: 10, right: 20, bottom: 20, left: 10 }, 'move', 25, -20, 20);
  assert.equal(moved.left, 30);
  assert.equal(moved.right, 0);
  assert.equal(moved.top, 0);
  assert.equal(moved.bottom, 30);
});

test('isCropActive and formatCropSummary describe active and reset crops clearly', () => {
  assert.equal(isCropActive(DEFAULT_CROP_RECT), false);
  assert.equal(formatCropSummary(DEFAULT_CROP_RECT), 'Full frame');

  const active = { top: 12, right: 0, bottom: 12, left: 0, zoomToFill: false };
  assert.equal(isCropActive(active), true);
  assert.equal(formatCropSummary(active), 'T 12% · B 12%');
});

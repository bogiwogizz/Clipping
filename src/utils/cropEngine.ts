import type { CropRect } from '../types';
import { clamp } from './clipEngine';

export type CropHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'move';

export const DEFAULT_CROP_RECT: CropRect = {
  top: 0,
  right: 0,
  bottom: 0,
  left: 0,
  zoomToFill: false,
};

export const CROP_PRESETS: Array<{ id: string; label: string; crop: CropRect }> = [
  {
    id: 'full',
    label: 'Full frame',
    crop: { top: 0, right: 0, bottom: 0, left: 0, zoomToFill: false },
  },
  {
    id: 'tight',
    label: 'Tight focus',
    crop: { top: 8, right: 8, bottom: 8, left: 8, zoomToFill: true },
  },
  {
    id: 'cinema',
    label: 'Cinema bars',
    crop: { top: 12, right: 0, bottom: 12, left: 0, zoomToFill: false },
  },
  {
    id: 'sides',
    label: 'Trim sides',
    crop: { top: 0, right: 14, bottom: 0, left: 14, zoomToFill: true },
  },
];

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

export function normalizeCropRect(
  input?: Partial<CropRect> | null,
  minVisiblePct = 20
): CropRect {
  const safeMin = clamp(minVisiblePct, 10, 60);
  const maxSum = 100 - safeMin;

  let top = clamp(Number(input?.top) || 0, 0, maxSum);
  let bottom = clamp(Number(input?.bottom) || 0, 0, maxSum);
  let left = clamp(Number(input?.left) || 0, 0, maxSum);
  let right = clamp(Number(input?.right) || 0, 0, maxSum);

  if (top + bottom > maxSum) {
    const scale = maxSum / (top + bottom);
    top *= scale;
    bottom *= scale;
  }

  if (left + right > maxSum) {
    const scale = maxSum / (left + right);
    left *= scale;
    right *= scale;
  }

  return {
    top: round1(top),
    right: round1(right),
    bottom: round1(bottom),
    left: round1(left),
    zoomToFill: Boolean(input?.zoomToFill),
  };
}

export function isCropActive(crop?: CropRect | null): boolean {
  if (!crop) return false;
  return crop.top > 0 || crop.right > 0 || crop.bottom > 0 || crop.left > 0;
}

export interface ComputedCropRender {
  clipPath: string;
  zoomScale: number;
  translateXPct: number;
  translateYPct: number;
  visibleWidthPct: number;
  visibleHeightPct: number;
}

export function computeCropRender(
  cropInput?: CropRect | null,
  options?: { editing?: boolean }
): ComputedCropRender {
  const crop = normalizeCropRect(cropInput);
  const visibleWidthPct = round1(100 - crop.left - crop.right);
  const visibleHeightPct = round1(100 - crop.top - crop.bottom);

  if (!isCropActive(crop) || options?.editing) {
    // While actively dragging crop handles, show the full underlying frame under the interactive overlay
    return {
      clipPath: 'none',
      zoomScale: 1,
      translateXPct: 0,
      translateYPct: 0,
      visibleWidthPct,
      visibleHeightPct,
    };
  }

  if (crop.zoomToFill) {
    const scaleX = 100 / Math.max(20, visibleWidthPct);
    const scaleY = 100 / Math.max(20, visibleHeightPct);
    const zoomScale = Math.round(Math.max(scaleX, scaleY) * 1000) / 1000;
    const centerXPct = crop.left + visibleWidthPct / 2;
    const centerYPct = crop.top + visibleHeightPct / 2;
    const translateXPct = round1((50 - centerXPct) * zoomScale);
    const translateYPct = round1((50 - centerYPct) * zoomScale);
    return {
      clipPath: 'none',
      zoomScale,
      translateXPct,
      translateYPct,
      visibleWidthPct,
      visibleHeightPct,
    };
  }

  return {
    clipPath: `inset(${crop.top}% ${crop.right}% ${crop.bottom}% ${crop.left}%)`,
    zoomScale: 1,
    translateXPct: 0,
    translateYPct: 0,
    visibleWidthPct,
    visibleHeightPct,
  };
}

export function applyCropHandleDrag(
  startCropInput: CropRect,
  handle: CropHandle,
  deltaXPct: number,
  deltaYPct: number,
  minVisiblePct = 20
): CropRect {
  const start = normalizeCropRect(startCropInput, minVisiblePct);
  const maxSum = 100 - clamp(minVisiblePct, 10, 60);

  if (handle === 'move') {
    const widthPct = 100 - start.left - start.right;
    const heightPct = 100 - start.top - start.bottom;
    const nextLeft = clamp(start.left + deltaXPct, 0, Math.max(0, 100 - widthPct));
    const nextTop = clamp(start.top + deltaYPct, 0, Math.max(0, 100 - heightPct));
    return {
      ...start,
      left: round1(nextLeft),
      right: round1(Math.max(0, 100 - widthPct - nextLeft)),
      top: round1(nextTop),
      bottom: round1(Math.max(0, 100 - heightPct - nextTop)),
    };
  }

  let { top, right, bottom, left } = start;

  if (handle.includes('n')) {
    top = clamp(start.top + deltaYPct, 0, Math.max(0, maxSum - start.bottom));
  }
  if (handle.includes('s')) {
    bottom = clamp(start.bottom - deltaYPct, 0, Math.max(0, maxSum - start.top));
  }
  if (handle.includes('w')) {
    left = clamp(start.left + deltaXPct, 0, Math.max(0, maxSum - start.right));
  }
  if (handle.includes('e')) {
    right = clamp(start.right - deltaXPct, 0, Math.max(0, maxSum - start.left));
  }

  return {
    ...start,
    top: round1(top),
    right: round1(right),
    bottom: round1(bottom),
    left: round1(left),
  };
}

export function formatCropSummary(cropInput?: CropRect | null): string {
  const crop = normalizeCropRect(cropInput);
  if (!isCropActive(crop)) return 'Full frame';
  const parts: string[] = [];
  if (crop.top > 0) parts.push(`T ${Math.round(crop.top)}%`);
  if (crop.bottom > 0) parts.push(`B ${Math.round(crop.bottom)}%`);
  if (crop.left > 0) parts.push(`L ${Math.round(crop.left)}%`);
  if (crop.right > 0) parts.push(`R ${Math.round(crop.right)}%`);
  const suffix = crop.zoomToFill ? ' · Fill' : '';
  return `${parts.join(' · ')}${suffix}`;
}

import type {
  HighlightClip,
  NormalizedCropBox,
  SplitScreenConfig,
  SplitScreenDividerStyle,
} from '../types';
import { clamp } from './clipEngine';

export const MIN_SPLIT_RATIO = 0.30;
export const MAX_SPLIT_RATIO = 0.65;
export const DEFAULT_SPLIT_RATIO = 0.50;

export const MIN_PANE_ZOOM = 1.0;
export const MAX_PANE_ZOOM = 2.5;
export const MIN_CROP_BOX_SIZE = 0.08;

export const DEFAULT_FACECAM_BOX: NormalizedCropBox = {
  x: 0.02,
  y: 0.03,
  width: 0.28,
  height: 0.34,
};

export const DEFAULT_GAMEPLAY_BOX: NormalizedCropBox = {
  x: 0.20,
  y: 0.05,
  width: 0.60,
  height: 0.90,
};

export const DEFAULT_SPLIT_SCREEN_CONFIG: SplitScreenConfig = {
  enabled: false,
  layout: 'top-facecam-bottom-gameplay',
  splitRatio: DEFAULT_SPLIT_RATIO,
  dividerStyle: 'none',
  facecamBox: { ...DEFAULT_FACECAM_BOX },
  gameplayBox: { ...DEFAULT_GAMEPLAY_BOX },
  facecamZoom: 1.0,
  gameplayZoom: 1.0,
};

export type FacecamCornerPresetId =
  | 'top-left'
  | 'top-right'
  | 'bottom-left'
  | 'bottom-right'
  | 'center-reaction';

export interface FacecamCornerPreset {
  id: FacecamCornerPresetId;
  label: string;
  shortLabel: string;
  facecamBox: NormalizedCropBox;
  gameplayBox: NormalizedCropBox;
}

export const SPLIT_SCREEN_FACECAM_PRESETS: ReadonlyArray<FacecamCornerPreset> = [
  {
    id: 'top-left',
    label: 'Facecam Top-Left',
    shortLabel: 'Top-Left',
    facecamBox: { x: 0.02, y: 0.03, width: 0.28, height: 0.34 },
    gameplayBox: { x: 0.20, y: 0.05, width: 0.60, height: 0.90 },
  },
  {
    id: 'top-right',
    label: 'Facecam Top-Right',
    shortLabel: 'Top-Right',
    facecamBox: { x: 0.70, y: 0.03, width: 0.28, height: 0.34 },
    gameplayBox: { x: 0.20, y: 0.05, width: 0.60, height: 0.90 },
  },
  {
    id: 'bottom-left',
    label: 'Facecam Bottom-Left',
    shortLabel: 'Bottom-Left',
    facecamBox: { x: 0.02, y: 0.63, width: 0.28, height: 0.34 },
    gameplayBox: { x: 0.20, y: 0.05, width: 0.60, height: 0.90 },
  },
  {
    id: 'bottom-right',
    label: 'Facecam Bottom-Right',
    shortLabel: 'Bottom-Right',
    facecamBox: { x: 0.70, y: 0.63, width: 0.28, height: 0.34 },
    gameplayBox: { x: 0.20, y: 0.05, width: 0.60, height: 0.90 },
  },
  {
    id: 'center-reaction',
    label: 'Center Reaction',
    shortLabel: 'Center',
    facecamBox: { x: 0.32, y: 0.14, width: 0.36, height: 0.46 },
    gameplayBox: { x: 0.18, y: 0.08, width: 0.64, height: 0.84 },
  },
];

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

export function clampNormalizedBox(
  input?: Partial<NormalizedCropBox> | null,
  fallback: NormalizedCropBox = DEFAULT_GAMEPLAY_BOX
): NormalizedCropBox {
  const rawW = Number(input?.width);
  const rawH = Number(input?.height);
  const rawX = Number(input?.x);
  const rawY = Number(input?.y);

  const width = clamp(
    Number.isFinite(rawW) ? rawW : fallback.width,
    MIN_CROP_BOX_SIZE,
    1
  );
  const height = clamp(
    Number.isFinite(rawH) ? rawH : fallback.height,
    MIN_CROP_BOX_SIZE,
    1
  );
  const x = clamp(
    Number.isFinite(rawX) ? rawX : fallback.x,
    0,
    Math.max(0, 1 - width)
  );
  const y = clamp(
    Number.isFinite(rawY) ? rawY : fallback.y,
    0,
    Math.max(0, 1 - height)
  );

  return {
    x: round4(x),
    y: round4(y),
    width: round4(width),
    height: round4(height),
  };
}

export function normalizeSplitScreenConfig(
  input?: Partial<SplitScreenConfig> | null
): SplitScreenConfig {
  const rawRatio = Number(input?.splitRatio);
  const rawFacecamZoom = Number(input?.facecamZoom);
  const rawGameplayZoom = Number(input?.gameplayZoom);
  const dividerStyle: SplitScreenDividerStyle =
    input?.dividerStyle === 'thin-dark' || input?.dividerStyle === 'glow'
      ? input.dividerStyle
      : 'none';

  return {
    enabled: Boolean(input?.enabled),
    layout: 'top-facecam-bottom-gameplay',
    splitRatio: round4(
      clamp(
        Number.isFinite(rawRatio) ? rawRatio : DEFAULT_SPLIT_RATIO,
        MIN_SPLIT_RATIO,
        MAX_SPLIT_RATIO
      )
    ),
    dividerStyle,
    facecamBox: clampNormalizedBox(input?.facecamBox, DEFAULT_FACECAM_BOX),
    gameplayBox: clampNormalizedBox(input?.gameplayBox, DEFAULT_GAMEPLAY_BOX),
    facecamZoom: round4(
      clamp(
        Number.isFinite(rawFacecamZoom) ? rawFacecamZoom : 1.0,
        MIN_PANE_ZOOM,
        MAX_PANE_ZOOM
      )
    ),
    gameplayZoom: round4(
      clamp(
        Number.isFinite(rawGameplayZoom) ? rawGameplayZoom : 1.0,
        MIN_PANE_ZOOM,
        MAX_PANE_ZOOM
      )
    ),
  };
}

export function createEnabledSplitScreenConfig(
  existing?: Partial<SplitScreenConfig> | null
): SplitScreenConfig {
  return normalizeSplitScreenConfig({
    ...DEFAULT_SPLIT_SCREEN_CONFIG,
    ...existing,
    enabled: true,
  });
}

export function isSplitScreenActive(
  clip?: Pick<HighlightClip, 'framingLayout' | 'splitScreen'> | null
): boolean {
  if (!clip) return false;
  if (clip.splitScreen) {
    return Boolean(clip.splitScreen.enabled);
  }
  return clip.framingLayout === 'split-screen';
}

export function resolveClipSplitScreenConfig(
  clip?: Pick<HighlightClip, 'framingLayout' | 'splitScreen'> | null
): SplitScreenConfig {
  if (!clip) return normalizeSplitScreenConfig(DEFAULT_SPLIT_SCREEN_CONFIG);
  if (clip.splitScreen) {
    return normalizeSplitScreenConfig(clip.splitScreen);
  }
  return normalizeSplitScreenConfig({
    ...DEFAULT_SPLIT_SCREEN_CONFIG,
    enabled: clip.framingLayout === 'split-screen',
  });
}

export function applyFacecamCornerPreset(
  config: SplitScreenConfig,
  presetId: FacecamCornerPresetId
): SplitScreenConfig {
  const preset =
    SPLIT_SCREEN_FACECAM_PRESETS.find((p) => p.id === presetId) ??
    SPLIT_SCREEN_FACECAM_PRESETS[0];
  return normalizeSplitScreenConfig({
    ...config,
    enabled: true,
    facecamBox: { ...preset.facecamBox },
    gameplayBox: { ...preset.gameplayBox },
  });
}

export function swapSplitScreenBoxes(config: SplitScreenConfig): SplitScreenConfig {
  const normalized = normalizeSplitScreenConfig(config);
  return {
    ...normalized,
    facecamBox: { ...normalized.gameplayBox },
    gameplayBox: { ...normalized.facecamBox },
    facecamZoom: normalized.gameplayZoom,
    gameplayZoom: normalized.facecamZoom,
  };
}

export type BoxDragHandle = 'move' | 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

export function applyNormalizedBoxDrag(
  startBoxInput: NormalizedCropBox,
  handle: BoxDragHandle,
  deltaXNorm: number,
  deltaYNorm: number
): NormalizedCropBox {
  const start = clampNormalizedBox(startBoxInput);

  if (handle === 'move') {
    const nextX = clamp(start.x + deltaXNorm, 0, Math.max(0, 1 - start.width));
    const nextY = clamp(start.y + deltaYNorm, 0, Math.max(0, 1 - start.height));
    return {
      x: round4(nextX),
      y: round4(nextY),
      width: start.width,
      height: start.height,
    };
  }

  let left = start.x;
  let top = start.y;
  let right = start.x + start.width;
  let bottom = start.y + start.height;

  if (handle.includes('w')) {
    left = clamp(start.x + deltaXNorm, 0, right - MIN_CROP_BOX_SIZE);
  }
  if (handle.includes('e')) {
    right = clamp(start.x + start.width + deltaXNorm, left + MIN_CROP_BOX_SIZE, 1);
  }
  if (handle.includes('n')) {
    top = clamp(start.y + deltaYNorm, 0, bottom - MIN_CROP_BOX_SIZE);
  }
  if (handle.includes('s')) {
    bottom = clamp(start.y + start.height + deltaYNorm, top + MIN_CROP_BOX_SIZE, 1);
  }

  return clampNormalizedBox({
    x: left,
    y: top,
    width: right - left,
    height: bottom - top,
  });
}

export interface PaneCoverFrame {
  /** Source rectangle in pixel coordinates for canvas drawImage(src, sx, sy, sw, sh, dx, dy, dw, dh) */
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  /** Destination rectangle in output canvas pixel coordinates */
  dx: number;
  dy: number;
  dw: number;
  dh: number;
  /** Equivalent CSS percentage coordinates for an overflow-hidden pane container */
  css: {
    widthPct: number;
    heightPct: number;
    leftPct: number;
    topPct: number;
  };
}

/**
 * Computes aspect-locked "cover" framing for a normalized crop box on a source video
 * rendered into a target pane (destWidth x destHeight) at `zoom` >= 1.0.
 * Zero stretching, zero black bars; guarantees [sx, sx+sw] x [sy, sy+sh] stays within source bounds.
 */
export function computePaneCoverFrame(params: {
  sourceWidth: number;
  sourceHeight: number;
  box: NormalizedCropBox;
  destX: number;
  destY: number;
  destWidth: number;
  destHeight: number;
  zoom?: number;
}): PaneCoverFrame {
  const sourceW = Math.max(1, Number.isFinite(params.sourceWidth) ? params.sourceWidth : 1920);
  const sourceH = Math.max(1, Number.isFinite(params.sourceHeight) ? params.sourceHeight : 1080);
  const destW = Math.max(1, Number.isFinite(params.destWidth) ? params.destWidth : 1080);
  const destH = Math.max(1, Number.isFinite(params.destHeight) ? params.destHeight : 960);
  const zoom = clamp(Number.isFinite(params.zoom) ? Number(params.zoom) : 1.0, MIN_PANE_ZOOM, MAX_PANE_ZOOM);
  const box = clampNormalizedBox(params.box);

  const boxPxW = box.width * sourceW;
  const boxPxH = box.height * sourceH;
  const centerX = (box.x + box.width / 2) * sourceW;
  const centerY = (box.y + box.height / 2) * sourceH;

  const destAspect = destW / destH;
  const boxAspect = boxPxW / boxPxH;

  // Pick the largest rectangle centered inside the crop box whose aspect equals destAspect
  let coverW: number;
  let coverH: number;
  if (boxAspect > destAspect) {
    coverH = boxPxH;
    coverW = coverH * destAspect;
  } else {
    coverW = boxPxW;
    coverH = coverW / destAspect;
  }

  let sw = coverW / zoom;
  let sh = coverH / zoom;

  // Guard against edge-case extreme ratios exceeding source dimensions
  if (sw > sourceW) {
    sw = sourceW;
    sh = sw / destAspect;
  }
  if (sh > sourceH) {
    sh = sourceH;
    sw = sh * destAspect;
  }

  const sx = clamp(centerX - sw / 2, 0, Math.max(0, sourceW - sw));
  const sy = clamp(centerY - sh / 2, 0, Math.max(0, sourceH - sh));

  const normSw = sw / sourceW;
  const normSh = sh / sourceH;
  const normSx = sx / sourceW;
  const normSy = sy / sourceH;

  return {
    sx: round4(sx),
    sy: round4(sy),
    sw: round4(sw),
    sh: round4(sh),
    dx: round4(params.destX),
    dy: round4(params.destY),
    dw: round4(destW),
    dh: round4(destH),
    css: {
      widthPct: round4((1 / Math.max(0.0001, normSw)) * 100),
      heightPct: round4((1 / Math.max(0.0001, normSh)) * 100),
      leftPct: round4(-(normSx / Math.max(0.0001, normSw)) * 100),
      topPct: round4(-(normSy / Math.max(0.0001, normSh)) * 100),
    },
  };
}

export interface SplitScreenFramePlan {
  splitRatio: number;
  topPaneHeight: number;
  bottomPaneHeight: number;
  top: PaneCoverFrame;
  bottom: PaneCoverFrame;
}

export function computeSplitScreenFramePlan(params: {
  sourceWidth: number;
  sourceHeight: number;
  outputWidth: number;
  outputHeight: number;
  config: SplitScreenConfig;
}): SplitScreenFramePlan {
  const normalized = normalizeSplitScreenConfig(params.config);
  const outW = Math.max(2, Number.isFinite(params.outputWidth) ? params.outputWidth : 1080);
  const outH = Math.max(2, Number.isFinite(params.outputHeight) ? params.outputHeight : 1920);
  const topPaneHeight = Math.round(outH * normalized.splitRatio);
  const bottomPaneHeight = Math.max(1, outH - topPaneHeight);

  const top = computePaneCoverFrame({
    sourceWidth: params.sourceWidth,
    sourceHeight: params.sourceHeight,
    box: normalized.facecamBox,
    destX: 0,
    destY: 0,
    destWidth: outW,
    destHeight: topPaneHeight,
    zoom: normalized.facecamZoom,
  });

  const bottom = computePaneCoverFrame({
    sourceWidth: params.sourceWidth,
    sourceHeight: params.sourceHeight,
    box: normalized.gameplayBox,
    destX: 0,
    destY: topPaneHeight,
    destWidth: outW,
    destHeight: bottomPaneHeight,
    zoom: normalized.gameplayZoom,
  });

  return {
    splitRatio: normalized.splitRatio,
    topPaneHeight,
    bottomPaneHeight,
    top,
    bottom,
  };
}

/**
 * Returns the vertical caption anchor percentage (0-100) for the split-screen seam.
 */
export function getSplitScreenSeamPercent(config?: Partial<SplitScreenConfig> | null): number {
  const normalized = normalizeSplitScreenConfig(config);
  return Math.round(normalized.splitRatio * 100);
}

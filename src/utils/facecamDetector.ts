import type { NormalizedCropBox, SplitScreenConfig } from '../types';
import { clamp } from './clipEngine';
import {
  clampNormalizedBox,
  createEnabledSplitScreenConfig,
  DEFAULT_FACECAM_BOX,
  DEFAULT_GAMEPLAY_BOX,
} from './splitScreenEngine';

export type FacecamStyle = 'boxed' | 'greenscreen' | 'fullscreen' | 'none';
export type FacecamCorner =
  | 'top-left'
  | 'top-right'
  | 'bottom-left'
  | 'bottom-right'
  | 'center'
  | 'none';

export interface RawFacecamDetectionResponse {
  hasFacecam?: boolean;
  confidence?: number;
  facecamStyle?: string;
  corner?: string;
  facecamBox?: Partial<NormalizedCropBox> | null;
  gameplayBox?: Partial<NormalizedCropBox> | null;
  reason?: string;
}

export type FacecamDetectionStatus =
  | 'detected'
  | 'no-facecam'
  | 'low-confidence'
  | 'fullscreen-reaction';

export interface ValidatedFacecamDetection {
  applicable: boolean;
  status: FacecamDetectionStatus;
  hasFacecam: boolean;
  confidence: number;
  facecamStyle: FacecamStyle;
  corner: FacecamCorner;
  facecamBox: NormalizedCropBox;
  gameplayBox: NormalizedCropBox;
  reason: string;
  statusMessage: string;
  badgeLabel: string;
  fromCache?: boolean;
}

export const MIN_FACECAM_WIDTH = 0.08;
export const MIN_FACECAM_HEIGHT = 0.08;
export const MIN_GAMEPLAY_WIDTH = 0.30;
export const MIN_GAMEPLAY_HEIGHT = 0.25;
export const MIN_FACECAM_CONFIDENCE = 0.45;
export const MAX_FACECAM_GAMEPLAY_OVERLAP = 0.25;

const VALID_STYLES = new Set<FacecamStyle>(['boxed', 'greenscreen', 'fullscreen', 'none']);
const VALID_CORNERS = new Set<FacecamCorner>([
  'top-left',
  'top-right',
  'bottom-left',
  'bottom-right',
  'center',
  'none',
]);

export const MAX_FACECAM_AREA_RATIO = 0.65;

function round4(val: number): number {
  return Math.round(val * 10000) / 10000;
}

type RawBoxInput =
  | Partial<NormalizedCropBox>
  | [number, number, number, number]
  | null
  | undefined;

export function normalizeRawBoxScale(
  input: RawBoxInput
): Partial<NormalizedCropBox> | null | undefined {
  if (!input) return input;

  let candidate: Partial<NormalizedCropBox>;
  if (Array.isArray(input) && input.length >= 4) {
    // Gemini native box_2d tuple: [ymin, xmin, ymax, xmax]
    const ymin = Number(input[0]);
    const xmin = Number(input[1]);
    const ymax = Number(input[2]);
    const xmax = Number(input[3]);
    candidate = {
      x: xmin,
      y: ymin,
      width: xmax - xmin,
      height: ymax - ymin,
    };
  } else if (typeof input === 'object' && !Array.isArray(input)) {
    candidate = input;
  } else {
    return undefined;
  }

  const nums = [candidate.x, candidate.y, candidate.width, candidate.height].filter(
    (v): v is number => typeof v === 'number' && Number.isFinite(v)
  );
  if (nums.length === 0) return candidate;

  const maxAbs = Math.max(...nums.map((n) => Math.abs(n)));
  let divisor = 1;
  if (maxAbs > 1.05 && maxAbs <= 100) {
    divisor = 100;
  } else if (maxAbs > 100 && maxAbs <= 1000) {
    divisor = 1000;
  } else if (maxAbs > 1000) {
    divisor = 1000;
  }

  if (divisor === 1) return candidate;

  return {
    x: candidate.x !== undefined ? candidate.x / divisor : undefined,
    y: candidate.y !== undefined ? candidate.y / divisor : undefined,
    width: candidate.width !== undefined ? candidate.width / divisor : undefined,
    height: candidate.height !== undefined ? candidate.height / divisor : undefined,
  };
}

function clampBoxWithMins(
  input: RawBoxInput,
  fallback: NormalizedCropBox,
  minW: number,
  minH: number
): NormalizedCropBox {
  const scaled = normalizeRawBoxScale(input);
  const base = clampNormalizedBox(scaled, fallback);
  const width = clamp(base.width, minW, 1);
  const height = clamp(base.height, minH, 1);
  const x = clamp(base.x, 0, Math.max(0, 1 - width));
  const y = clamp(base.y, 0, Math.max(0, 1 - height));
  return {
    x: round4(x),
    y: round4(y),
    width: round4(width),
    height: round4(height),
  };
}

/**
 * Adds slight headroom & side padding (~5-8%) around detected facecam crops
 * (especially greenscreen cutouts) so the streamer's head/shoulders aren't clipped.
 */
export function applyHeadroomPadding(
  box: NormalizedCropBox,
  style: FacecamStyle
): NormalizedCropBox {
  if (style === 'none' || style === 'fullscreen') {
    return box;
  }

  const topPadFactor = style === 'greenscreen' ? 0.08 : 0.06;
  const sidePadFactor = style === 'greenscreen' ? 0.06 : 0.04;
  const bottomPadFactor = style === 'greenscreen' ? 0.05 : 0.03;

  const padTop = box.height * topPadFactor;
  const padBottom = box.height * bottomPadFactor;
  const padSide = box.width * sidePadFactor;

  const left = Math.max(0, box.x - padSide);
  const top = Math.max(0, box.y - padTop);
  const right = Math.min(1, box.x + box.width + padSide);
  const bottom = Math.min(1, box.y + box.height + padBottom);

  return clampBoxWithMins(
    {
      x: left,
      y: top,
      width: right - left,
      height: bottom - top,
    },
    box,
    MIN_FACECAM_WIDTH,
    MIN_FACECAM_HEIGHT
  );
}

/**
 * Computes intersection area normalized by the smaller box's area (0..1).
 */
export function computeBoxOverlapRatio(
  a: NormalizedCropBox,
  b: NormalizedCropBox
): number {
  const interLeft = Math.max(a.x, b.x);
  const interTop = Math.max(a.y, b.y);
  const interRight = Math.min(a.x + a.width, b.x + b.width);
  const interBottom = Math.min(a.y + a.height, b.y + b.height);

  if (interRight <= interLeft || interBottom <= interTop) {
    return 0;
  }
  const interArea = (interRight - interLeft) * (interBottom - interTop);
  const areaA = Math.max(0.0001, a.width * a.height);
  const areaB = Math.max(0.0001, b.width * b.height);
  return round4(interArea / Math.min(areaA, areaB));
}

/**
 * Ensures the bottom gameplay box does not overlap more than 25% of the facecam box
 * so the streamer isn't duplicated inside the gameplay pane.
 */
export function shiftGameplayBoxAwayFromFacecam(
  gameplayInput: NormalizedCropBox,
  facecam: NormalizedCropBox
): NormalizedCropBox {
  const gameplay = clampBoxWithMins(
    gameplayInput,
    DEFAULT_GAMEPLAY_BOX,
    MIN_GAMEPLAY_WIDTH,
    MIN_GAMEPLAY_HEIGHT
  );

  if (computeBoxOverlapRatio(gameplay, facecam) <= MAX_FACECAM_GAMEPLAY_OVERLAP) {
    return gameplay;
  }

  const faceCenterX = facecam.x + facecam.width / 2;
  const faceCenterY = facecam.y + facecam.height / 2;

  const candidates: NormalizedCropBox[] = [];

  // Candidate 1: Push gameplay horizontally right of facecam
  const rightStart = clamp(facecam.x + facecam.width + 0.015, 0, 1 - MIN_GAMEPLAY_WIDTH);
  if (1 - rightStart >= MIN_GAMEPLAY_WIDTH) {
    const w = clamp(Math.min(gameplay.width, 1 - rightStart), MIN_GAMEPLAY_WIDTH, 1);
    candidates.push(
      clampBoxWithMins(
        { x: rightStart, y: gameplay.y, width: w, height: gameplay.height },
        gameplay,
        MIN_GAMEPLAY_WIDTH,
        MIN_GAMEPLAY_HEIGHT
      )
    );
  }

  // Candidate 2: Push gameplay horizontally left of facecam
  const leftEnd = clamp(facecam.x - 0.015, MIN_GAMEPLAY_WIDTH, 1);
  if (leftEnd >= MIN_GAMEPLAY_WIDTH) {
    const w = clamp(Math.min(gameplay.width, leftEnd), MIN_GAMEPLAY_WIDTH, 1);
    candidates.push(
      clampBoxWithMins(
        { x: leftEnd - w, y: gameplay.y, width: w, height: gameplay.height },
        gameplay,
        MIN_GAMEPLAY_WIDTH,
        MIN_GAMEPLAY_HEIGHT
      )
    );
  }

  // Candidate 3: Push gameplay below facecam
  const belowStart = clamp(facecam.y + facecam.height + 0.015, 0, 1 - MIN_GAMEPLAY_HEIGHT);
  if (1 - belowStart >= MIN_GAMEPLAY_HEIGHT) {
    const h = clamp(Math.min(gameplay.height, 1 - belowStart), MIN_GAMEPLAY_HEIGHT, 1);
    candidates.push(
      clampBoxWithMins(
        { x: gameplay.x, y: belowStart, width: gameplay.width, height: h },
        gameplay,
        MIN_GAMEPLAY_WIDTH,
        MIN_GAMEPLAY_HEIGHT
      )
    );
  }

  // Candidate 4: Push gameplay above facecam
  const aboveEnd = clamp(facecam.y - 0.015, MIN_GAMEPLAY_HEIGHT, 1);
  if (aboveEnd >= MIN_GAMEPLAY_HEIGHT) {
    const h = clamp(Math.min(gameplay.height, aboveEnd), MIN_GAMEPLAY_HEIGHT, 1);
    candidates.push(
      clampBoxWithMins(
        { x: gameplay.x, y: aboveEnd - h, width: gameplay.width, height: h },
        gameplay,
        MIN_GAMEPLAY_WIDTH,
        MIN_GAMEPLAY_HEIGHT
      )
    );
  }

  if (candidates.length === 0) {
    return gameplay;
  }

  // Prefer the candidate with lowest overlap and largest visible gameplay area, biased away from facecam center
  let best = candidates[0];
  let bestScore = -Infinity;

  for (const cand of candidates) {
    const overlap = computeBoxOverlapRatio(cand, facecam);
    const area = cand.width * cand.height;
    const candCenterX = cand.x + cand.width / 2;
    const candCenterY = cand.y + cand.height / 2;
    const dist = Math.hypot(candCenterX - faceCenterX, candCenterY - faceCenterY);
    const score = (1 - overlap) * 10 + area * 2 + dist;
    if (score > bestScore) {
      bestScore = score;
      best = cand;
    }
  }

  return best;
}

export function inferCornerFromBox(box: NormalizedCropBox): FacecamCorner {
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  if (cx >= 0.36 && cx <= 0.64 && cy >= 0.32 && cy <= 0.68) {
    return 'center';
  }
  if (cy < 0.5) {
    return cx < 0.5 ? 'top-left' : 'top-right';
  }
  return cx < 0.5 ? 'bottom-left' : 'bottom-right';
}

export function formatCornerLabel(corner: FacecamCorner): string {
  switch (corner) {
    case 'top-left':
      return 'Top-Left';
    case 'top-right':
      return 'Top-Right';
    case 'bottom-left':
      return 'Bottom-Left';
    case 'bottom-right':
      return 'Bottom-Right';
    case 'center':
      return 'Center';
    default:
      return 'None';
  }
}

export function sanitizeFacecamDetection(
  raw: RawFacecamDetectionResponse | null | undefined
): ValidatedFacecamDetection {
  const rawStyle = String(raw?.facecamStyle || 'none').toLowerCase().trim() as FacecamStyle;
  const facecamStyle: FacecamStyle = VALID_STYLES.has(rawStyle) ? rawStyle : 'none';

  const rawConfidence = Number(raw?.confidence);
  const confidence = Number.isFinite(rawConfidence)
    ? round4(clamp(rawConfidence, 0, 1))
    : 0;

  const hasFacecam = Boolean(raw?.hasFacecam);
  const reason =
    typeof raw?.reason === 'string' && raw.reason.trim()
      ? raw.reason.trim()
      : 'Analyzed video frame for streamer facecam and gameplay layout.';

  if (facecamStyle === 'fullscreen') {
    const facecamBox = clampBoxWithMins(
      raw?.facecamBox,
      { x: 0.1, y: 0.05, width: 0.8, height: 0.9 },
      MIN_FACECAM_WIDTH,
      MIN_FACECAM_HEIGHT
    );
    const gameplayBox = clampBoxWithMins(
      raw?.gameplayBox,
      DEFAULT_GAMEPLAY_BOX,
      MIN_GAMEPLAY_WIDTH,
      MIN_GAMEPLAY_HEIGHT
    );
    return {
      applicable: false,
      status: 'fullscreen-reaction',
      hasFacecam,
      confidence,
      facecamStyle,
      corner: 'center',
      facecamBox,
      gameplayBox,
      reason,
      statusMessage:
        'This clip looks like a full-screen reaction without separate gameplay. Pick a corner preset or drag Box 1 & Box 2 manually if gameplay appears later.',
      badgeLabel: `Full-screen camera · ${Math.round(confidence * 100)}%`,
    };
  }

  if (!hasFacecam || facecamStyle === 'none') {
    return {
      applicable: false,
      status: 'no-facecam',
      hasFacecam: false,
      confidence,
      facecamStyle: 'none',
      corner: 'none',
      facecamBox: { ...DEFAULT_FACECAM_BOX },
      gameplayBox: { ...DEFAULT_GAMEPLAY_BOX },
      reason,
      statusMessage:
        'No webcam overlay detected in this frame. Choose a corner preset or drag Box 1 manually.',
      badgeLabel: 'No webcam detected',
    };
  }

  if (confidence < MIN_FACECAM_CONFIDENCE) {
    return {
      applicable: false,
      status: 'low-confidence',
      hasFacecam,
      confidence,
      facecamStyle,
      corner: 'none',
      facecamBox: { ...DEFAULT_FACECAM_BOX },
      gameplayBox: { ...DEFAULT_GAMEPLAY_BOX },
      reason,
      statusMessage: `Webcam confidence was too low (${Math.round(confidence * 100)}%). Pick a corner preset or drag Box 1 manually.`,
      badgeLabel: `Low confidence · ${Math.round(confidence * 100)}%`,
    };
  }

  const clampedFacecam = clampBoxWithMins(
    raw?.facecamBox,
    DEFAULT_FACECAM_BOX,
    MIN_FACECAM_WIDTH,
    MIN_FACECAM_HEIGHT
  );

  // Reject oversized webcam detections (>65% frame area) so full-screen scenes never pass as PIP corners
  if (clampedFacecam.width * clampedFacecam.height > MAX_FACECAM_AREA_RATIO) {
    return {
      applicable: false,
      status: 'fullscreen-reaction',
      hasFacecam,
      confidence,
      facecamStyle: 'fullscreen',
      corner: 'center',
      facecamBox: { ...DEFAULT_FACECAM_BOX },
      gameplayBox: { ...DEFAULT_GAMEPLAY_BOX },
      reason,
      statusMessage:
        'Detected facecam covered over 65% of the frame. Pick a corner preset or drag Box 1 manually if a corner webcam is present.',
      badgeLabel: 'Full-frame camera · Select corner',
    };
  }

  const paddedFacecam = applyHeadroomPadding(clampedFacecam, facecamStyle);
  const clampedGameplay = clampBoxWithMins(
    raw?.gameplayBox,
    DEFAULT_GAMEPLAY_BOX,
    MIN_GAMEPLAY_WIDTH,
    MIN_GAMEPLAY_HEIGHT
  );
  const resolvedGameplay = shiftGameplayBoxAwayFromFacecam(clampedGameplay, paddedFacecam);

  const rawCorner = String(raw?.corner || '').toLowerCase().trim() as FacecamCorner;
  const corner: FacecamCorner =
    VALID_CORNERS.has(rawCorner) && rawCorner !== 'none'
      ? rawCorner
      : inferCornerFromBox(paddedFacecam);

  const pct = Math.round(confidence * 100);
  const cornerText = formatCornerLabel(corner);

  return {
    applicable: true,
    status: 'detected',
    hasFacecam: true,
    confidence,
    facecamStyle,
    corner,
    facecamBox: paddedFacecam,
    gameplayBox: resolvedGameplay,
    reason,
    statusMessage: `Detected ${facecamStyle === 'greenscreen' ? 'green-screen' : 'boxed'} webcam (${cornerText}, ${pct}% confidence). Drag either box to fine-tune.`,
    badgeLabel: `Detected: ${cornerText} · ${pct}%`,
  };
}

export function applyDetectedFacecamToConfig(
  currentConfig: SplitScreenConfig,
  detection: ValidatedFacecamDetection
): SplitScreenConfig {
  return createEnabledSplitScreenConfig({
    ...currentConfig,
    enabled: true,
    facecamBox: { ...detection.facecamBox },
    gameplayBox: { ...detection.gameplayBox },
  });
}

// ---------------------------------------------------------------------------
// In-memory detection cache keyed by sourceVideoId / media fingerprint
// ---------------------------------------------------------------------------

const MAX_CACHE_ENTRIES = 60;
const facecamDetectionCache = new Map<string, ValidatedFacecamDetection>();

export function buildFacecamCacheKey(params: {
  sourceVideoId?: string;
  projectId?: string;
  youtubeVideoId?: string;
  sourceUrl?: string;
  fileName?: string;
  fileSize?: number;
  videoObjectUrl?: string;
  thumbnailUrl?: string;
}): string | null {
  const candidates = [
    params.sourceVideoId?.trim(),
    params.youtubeVideoId ? `yt:${params.youtubeVideoId.trim()}` : '',
    params.fileName && params.fileSize
      ? `file:${params.fileName.trim()}:${params.fileSize}`
      : '',
    params.projectId ? `proj:${params.projectId.trim()}` : '',
    params.sourceUrl ? `url:${params.sourceUrl.trim()}` : '',
    params.videoObjectUrl ? `blob:${params.videoObjectUrl.trim()}` : '',
    params.thumbnailUrl && !params.thumbnailUrl.startsWith('data:')
      ? `thumb:${params.thumbnailUrl.trim()}`
      : '',
  ];
  const hit = candidates.find((v) => Boolean(v && v.length > 0));
  return hit ?? null;
}

export function getCachedFacecamDetection(key: string | null): ValidatedFacecamDetection | null {
  if (!key) return null;
  const hit = facecamDetectionCache.get(key);
  if (!hit) return null;
  // Refresh insertion order for LRU behavior
  facecamDetectionCache.delete(key);
  facecamDetectionCache.set(key, hit);
  return { ...hit, fromCache: true };
}

export function setCachedFacecamDetection(
  key: string | null,
  detection: ValidatedFacecamDetection
): void {
  if (!key) return;
  if (facecamDetectionCache.has(key)) {
    facecamDetectionCache.delete(key);
  } else if (facecamDetectionCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = facecamDetectionCache.keys().next().value;
    if (oldest !== undefined) {
      facecamDetectionCache.delete(oldest);
    }
  }
  facecamDetectionCache.set(key, { ...detection, fromCache: false });
}

export function clearFacecamDetectionCache(): void {
  facecamDetectionCache.clear();
}

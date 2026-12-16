import type {
  AspectRatioMode,
  CaptionSource,
  CaptionStyleId,
  EditIntensity,
  FramingLayout,
  HighlightClip,
  SourceProject,
  SplitScreenConfig,
  SubtitleWord,
  WhisperModelSize,
} from '../types';
import { STUDIO_IMAGES } from '../data/seedData';
import { formatTimecode } from './clipEngine';
import { buildAutomatedSoundEffects } from './soundEffectsEngine';
import {
  createEnabledSplitScreenConfig,
  getSplitScreenSeamPercent,
} from './splitScreenEngine';
import { buildDefaultClipDescription, mergeViralTags } from './viralMetadata';

export interface ManualTimingDraft {
  id: string;
  startInput: string;
  endInput: string;
  title: string;
}

export interface ValidatedManualTiming {
  id: string;
  startSec: number;
  endSec: number;
  durationSec: number;
  title: string;
}

export function createEmptyManualTimingDraft(
  index: number,
  defaultStartSec = 0,
  defaultEndSec = 30
): ManualTimingDraft {
  return {
    id: `mt-${Date.now().toString(36)}-${index}-${Math.random().toString(36).slice(2, 6)}`,
    startInput: formatTimingInput(defaultStartSec),
    endInput: formatTimingInput(defaultEndSec),
    title: '',
  };
}

export function formatTimingInput(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const whole = Math.floor(safe);
  const frac = Math.round((safe - whole) * 10);
  const hrs = Math.floor(whole / 3600);
  const mins = Math.floor((whole % 3600) / 60);
  const secs = whole % 60;

  const base =
    hrs > 0
      ? `${hrs}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`
      : `${mins}:${secs.toString().padStart(2, '0')}`;

  return frac > 0 ? `${base}.${frac}` : base;
}

/**
 * Parses flexible human-entered timestamps:
 * - "45" / "45.5" / "45s"
 * - "1m20s" / "1m 20s"
 * - "0:15" / "01:25" / "01:25.5"
 * - "1:02:30" / "01:02:30.5"
 */
export function parseFlexibleTimestamp(raw: string): number | null {
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return null;

  // Handle "1m20s" / "2m" / "1h2m3s"
  const hmsMatch = trimmed.match(/^(?:(\d+)h)?\s*(?:(\d+)m)?\s*(?:(\d+(?:\.\d+)?)s?)?$/);
  if (
    hmsMatch &&
    (trimmed.includes('h') || trimmed.includes('m') || trimmed.endsWith('s'))
  ) {
    const h = hmsMatch[1] ? Number(hmsMatch[1]) : 0;
    const m = hmsMatch[2] ? Number(hmsMatch[2]) : 0;
    const s = hmsMatch[3] ? Number(hmsMatch[3]) : 0;
    if (Number.isFinite(h) && Number.isFinite(m) && Number.isFinite(s)) {
      return Math.round((h * 3600 + m * 60 + s) * 10) / 10;
    }
  }

  // Pure numeric seconds
  if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
    const val = Number(trimmed);
    return Number.isFinite(val) ? Math.round(val * 10) / 10 : null;
  }

  // Colon notation: M:SS, MM:SS.s, H:MM:SS, H:MM:SS.s
  const parts = trimmed.split(':');
  if (parts.length === 2 || parts.length === 3) {
    const nums = parts.map((p) => Number(p));
    if (nums.some((n) => !Number.isFinite(n) || n < 0)) return null;
    if (parts.length === 2) {
      const [m, s] = nums;
      if (!Number.isInteger(m) || s >= 60) return null;
      return Math.round((m * 60 + s) * 10) / 10;
    }
    const [h, m, s] = nums;
    if (!Number.isInteger(h) || !Number.isInteger(m) || m >= 60 || s >= 60) return null;
    return Math.round((h * 3600 + m * 60 + s) * 10) / 10;
  }

  return null;
}

export interface RowValidationResult {
  valid: boolean;
  timing?: ValidatedManualTiming;
  error?: string;
}

export function validateManualTimingRow(
  row: ManualTimingDraft,
  index: number,
  options?: {
    maxDurationSec?: number;
    minClipSec?: number;
    maxClipSec?: number;
  }
): RowValidationResult {
  const minClipSec = options?.minClipSec ?? 2;
  const maxClipSec = options?.maxClipSec ?? 300;
  const maxDurationSec = options?.maxDurationSec;

  const startSec = parseFlexibleTimestamp(row.startInput);
  const endSec = parseFlexibleTimestamp(row.endInput);

  if (startSec === null) {
    return { valid: false, error: 'Enter a valid start time (e.g. 0:15 or 1:05).' };
  }
  if (endSec === null) {
    return { valid: false, error: 'Enter a valid end time (e.g. 0:45 or 1:45).' };
  }
  if (endSec <= startSec) {
    return { valid: false, error: 'End time must be after start time.' };
  }

  const durationSec = Math.round((endSec - startSec) * 10) / 10;
  if (durationSec < minClipSec) {
    return { valid: false, error: `Clip must be at least ${minClipSec} seconds long.` };
  }
  if (durationSec > maxClipSec) {
    return {
      valid: false,
      error: `Clip exceeds max length of ${Math.floor(maxClipSec / 60)} minutes.`,
    };
  }

  if (maxDurationSec && maxDurationSec > 0) {
    if (startSec >= maxDurationSec) {
      return {
        valid: false,
        error: `Start time is past the video length (${formatTimingInput(maxDurationSec)}).`,
      };
    }
    if (endSec > maxDurationSec + 0.5) {
      return {
        valid: false,
        error: `End time exceeds video length (${formatTimingInput(maxDurationSec)}).`,
      };
    }
  }

  const cleanTitle =
    row.title.trim() ||
    `Clip ${index + 1} (${formatTimingInput(startSec)}–${formatTimingInput(endSec)})`;

  return {
    valid: true,
    timing: {
      id: row.id,
      startSec,
      endSec: maxDurationSec ? Math.min(endSec, Math.round(maxDurationSec * 10) / 10) : endSec,
      durationSec: maxDurationSec
        ? Math.max(
            minClipSec,
            Math.round((Math.min(endSec, maxDurationSec) - startSec) * 10) / 10
          )
        : durationSec,
      title: cleanTitle,
    },
  };
}

/**
 * Parses multi-line manual timing notes, e.g.:
 *   0:15 - 0:45 Opening hook
 *   1:10-1:55 | Main breakdown
 *   00:02:10 to 00:02:45 Closing takeaway
 */
export function parseBulkTimingLines(rawText: string): ManualTimingDraft[] {
  const lines = rawText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const drafts: ManualTimingDraft[] = [];
  const timeToken = '(\\d+(?::\\d{1,2}){1,2}(?:\\.\\d+)?|\\d+(?:\\.\\d+)?s?)';
  const pattern = new RegExp(
    `^\\s*\\[?${timeToken}\\]?\\s*(?:-|–|—|to|,)\\s*\\[?${timeToken}\\]?(?:\\s*[|\\-–—:]?\\s*(.*))?$`,
    'i'
  );

  lines.forEach((line, idx) => {
    const match = line.match(pattern);
    if (!match) return;
    const startSec = parseFlexibleTimestamp(match[1]);
    const endSec = parseFlexibleTimestamp(match[2]);
    if (startSec === null || endSec === null) return;
    drafts.push({
      id: `mt-bulk-${Date.now().toString(36)}-${idx}`,
      startInput: formatTimingInput(startSec),
      endInput: formatTimingInput(endSec),
      title: (match[3] ?? '').trim(),
    });
  });

  return drafts;
}

export interface BuildManualClipsParams {
  project: SourceProject;
  timings: ValidatedManualTiming[];
  aspectRatio: AspectRatioMode;
  framingLayout?: FramingLayout;
  splitScreen?: SplitScreenConfig;
  captionStyle: CaptionStyleId;
  editIntensity: EditIntensity;
  autoCaptionsEnabled: boolean;
  autoSfxEnabled?: boolean;
  captionLanguage: string;
  captionsByTimingId?: Record<
    string,
    {
      words: SubtitleWord[];
      captionSource: CaptionSource;
      whisperModelUsed?: WhisperModelSize;
    }
  >;
  thumbnailsByTimingId?: Record<string, string>;
}

export function buildManualClipsFromRanges(params: BuildManualClipsParams): HighlightClip[] {
  const nowIso = new Date().toISOString();
  const baseStamp = Date.now();

  return params.timings.map((timing, idx) => {
    const clipId = `clip-manual-${baseStamp}-${idx + 1}`;
    const captionData = params.captionsByTimingId?.[timing.id];
    const words = captionData?.words ?? [];
    const thumbnailUrl =
      params.thumbnailsByTimingId?.[timing.id] ||
      params.project.thumbnailUrl ||
      STUDIO_IMAGES.podcastHost;

    return {
      id: clipId,
      projectId: params.project.id,
      sourceTitle: params.project.title,
      youtubeVideoId: params.project.youtubeVideoId,
      title: timing.title,
      hookTitle: timing.title,
      sceneNotes: `Manual timing clip (${formatTimecode(timing.startSec)}–${formatTimecode(
        timing.endSec
      )}). Ready for timeline cuts, cropping, and caption review.`,
      thumbnailUrl,
      videoObjectUrl: params.project.videoObjectUrl,
      sourceStartSec: timing.startSec,
      sourceEndSec: timing.endSec,
      durationSec: timing.durationSec,
      scores: {
        hook: 22,
        engagement: 22,
        value: 23,
        shareability: 22,
      },
      totalScore: 89,
      words,
      segments: [
        {
          id: `${clipId}-seg-1`,
          label: 'Segment 1',
          startSec: 0,
          endSec: timing.durationSec,
          enabled: true,
        },
      ],
      captionStyle: params.captionStyle,
      captionPositionY:
        params.captionStyle === 'streamer-seam-pop'
          ? getSplitScreenSeamPercent(params.splitScreen)
          : 72,
      captionWindowSize: params.captionStyle === 'streamer-seam-pop' ? 1 : undefined,
      captionSyncOffsetSec: 0,
      autoCaptionsEnabled: params.autoCaptionsEnabled,
      captionLanguage: params.captionLanguage,
      captionSource: captionData?.captionSource,
      whisperModelUsed: captionData?.whisperModelUsed,
      showHookBanner: false,
      aspectRatio: params.aspectRatio,
      framingLayout:
        params.splitScreen?.enabled || params.framingLayout === 'split-screen'
          ? 'split-screen'
          : params.framingLayout ?? 'speaker-track',
      splitScreen:
        params.splitScreen?.enabled || params.framingLayout === 'split-screen'
          ? createEnabledSplitScreenConfig(params.splitScreen)
          : undefined,
      cropOffsetX: 0,
      zoomLevel: 1.04,
      editIntensity: params.editIntensity,
      musicVolume: params.editIntensity === 'Off' ? 0 : 18,
      voiceBoost: true,
      autoSfxEnabled: params.autoSfxEnabled ?? true,
      soundEffects: buildAutomatedSoundEffects(words, timing.durationSec, {
        intensity: params.editIntensity,
        enabled: params.autoSfxEnabled ?? true,
      }),
      description: buildDefaultClipDescription({
        title: timing.title,
        hookTitle: timing.title,
        words,
      }),
      tags: mergeViralTags(['shorts', 'viral', 'fyp', 'reels', 'trending', 'youtubeshorts', 'tiktok', 'clips'], undefined, 10),
      createdAt: nowIso,
    };
  });
}

import type {
  ColorGrade,
  MotionTransform,
  TimelineMarker,
  TimelineSegment,
} from '../types';
import { clamp } from './clipEngine';

export const DEFAULT_COLOR_GRADE: ColorGrade = {
  preset: 'Natural',
  exposure: 0,
  contrast: 0,
  saturation: 0,
  temperature: 0,
  vignette: 0,
};

export const DEFAULT_MOTION_TRANSFORM: MotionTransform = {
  positionY: 0,
  rotation: 0,
  opacity: 100,
  flipHorizontal: false,
};

export const LUMETRI_PRESETS: Array<{ name: string; grade: ColorGrade }> = [
  { name: 'Natural', grade: { ...DEFAULT_COLOR_GRADE } },
  {
    name: 'Cinematic',
    grade: {
      preset: 'Cinematic',
      exposure: -4,
      contrast: 18,
      saturation: -10,
      temperature: 10,
      vignette: 34,
    },
  },
  {
    name: 'Warm Studio',
    grade: {
      preset: 'Warm Studio',
      exposure: 6,
      contrast: 8,
      saturation: 12,
      temperature: 18,
      vignette: 14,
    },
  },
  {
    name: 'Crisp Social',
    grade: {
      preset: 'Crisp Social',
      exposure: 8,
      contrast: 16,
      saturation: 18,
      temperature: -4,
      vignette: 8,
    },
  },
  {
    name: 'Noir B&W',
    grade: {
      preset: 'Noir B&W',
      exposure: 2,
      contrast: 28,
      saturation: -100,
      temperature: 0,
      vignette: 42,
    },
  },
  {
    name: 'High Punch',
    grade: {
      preset: 'High Punch',
      exposure: 4,
      contrast: 30,
      saturation: 24,
      temperature: 6,
      vignette: 20,
    },
  },
  {
    name: 'Viral IRL',
    grade: {
      preset: 'Viral IRL',
      exposure: 4,
      contrast: 18,
      saturation: 16,
      temperature: 8,
      vignette: 24,
    },
  },
];

export function buildLumetriCssFilter(grade?: ColorGrade): string {
  if (!grade) return 'none';
  const brightness = Math.max(0.4, 1 + grade.exposure / 100);
  const contrast = Math.max(0.4, 1 + grade.contrast / 100);
  const saturate = Math.max(0, 1 + grade.saturation / 100);
  const warmSepia = grade.temperature > 0 ? (grade.temperature / 50) * 0.28 : 0;
  const coolHue = grade.temperature < 0 ? (grade.temperature / 50) * 18 : 0;

  const parts: string[] = [];
  if (Math.abs(brightness - 1) > 0.005) parts.push(`brightness(${brightness.toFixed(2)})`);
  if (Math.abs(contrast - 1) > 0.005) parts.push(`contrast(${contrast.toFixed(2)})`);
  if (Math.abs(saturate - 1) > 0.005) parts.push(`saturate(${saturate.toFixed(2)})`);
  if (warmSepia > 0.005) parts.push(`sepia(${warmSepia.toFixed(2)})`);
  if (Math.abs(coolHue) > 0.1) parts.push(`hue-rotate(${coolHue.toFixed(1)}deg)`);

  return parts.length > 0 ? parts.join(' ') : 'none';
}

export function snapTime(
  timeSec: number,
  snapEnabled: boolean,
  markers: TimelineMarker[] = [],
  gridStepSec = 0.5,
  markerSnapThresholdSec = 0.35
): number {
  const safe = Math.max(0, timeSec);
  if (!snapEnabled) return Math.round(safe * 100) / 100;

  for (const m of markers) {
    if (Math.abs(safe - m.timeSec) <= markerSnapThresholdSec) {
      return Math.round(m.timeSec * 100) / 100;
    }
  }
  return Math.round(Math.round(safe / gridStepSec) * gridStepSec * 100) / 100;
}

export function relabelSegments(segments: TimelineSegment[]): TimelineSegment[] {
  return segments.map((seg, i) => ({
    ...seg,
    label: `Clip ${i + 1}`,
  }));
}

function makeUniqueSegmentId(segments: TimelineSegment[], baseId: string): string {
  const existing = new Set(segments.map((s) => s.id));
  if (!existing.has(baseId)) return baseId;
  let counter = 2;
  while (existing.has(`${baseId}-${counter}`)) {
    counter += 1;
  }
  return `${baseId}-${counter}`;
}

export function razorCutSegments(
  segments: TimelineSegment[],
  cutTimeSec: number,
  minSegmentSec = 1.2
): TimelineSegment[] {
  const idx = segments.findIndex(
    (s) => cutTimeSec > s.startSec + minSegmentSec && cutTimeSec < s.endSec - minSegmentSec
  );
  if (idx === -1) return segments;

  const target = segments[idx];
  const cut = Math.round(cutTimeSec * 100) / 100;
  const first: TimelineSegment = {
    ...target,
    endSec: cut,
  };
  const second: TimelineSegment = {
    ...target,
    id: makeUniqueSegmentId(segments, `${target.id}-cut-${Math.round(cut * 100)}`),
    startSec: cut,
    endSec: target.endSec,
  };

  return relabelSegments([
    ...segments.slice(0, idx),
    first,
    second,
    ...segments.slice(idx + 1),
  ]);
}

export function rippleDeleteSegment(
  segments: TimelineSegment[],
  segmentId: string
): { segments: TimelineSegment[]; totalDurationSec: number } {
  if (segments.length <= 1) {
    const total = segments[0]?.endSec ?? 10;
    return { segments, totalDurationSec: total };
  }

  const idx = segments.findIndex((s) => s.id === segmentId);
  if (idx === -1) {
    const total = segments[segments.length - 1]?.endSec ?? 10;
    return { segments, totalDurationSec: total };
  }

  const removed = segments[idx];
  const removedDur = Math.max(0, removed.endSec - removed.startSec);

  const next = segments
    .filter((s) => s.id !== segmentId)
    .map((seg, i) => {
      if (i < idx) return seg;
      return {
        ...seg,
        startSec: Math.max(0, Math.round((seg.startSec - removedDur) * 100) / 100),
        endSec: Math.max(0.5, Math.round((seg.endSec - removedDur) * 100) / 100),
      };
    });

  const relabeled = relabelSegments(next);
  const totalDurationSec = Math.max(
    5,
    Math.round((relabeled[relabeled.length - 1]?.endSec ?? 10) * 100) / 100
  );
  return { segments: relabeled, totalDurationSec };
}

export function duplicateSegment(
  segments: TimelineSegment[],
  segmentId: string
): { segments: TimelineSegment[]; totalDurationSec: number; duplicatedId: string | null } {
  const idx = segments.findIndex((s) => s.id === segmentId);
  if (idx === -1) {
    const total = segments[segments.length - 1]?.endSec ?? 10;
    return { segments, totalDurationSec: total, duplicatedId: null };
  }

  const target = segments[idx];
  const dur = Math.max(1, Math.round((target.endSec - target.startSec) * 100) / 100);
  const duplicatedId = makeUniqueSegmentId(
    segments,
    `${target.id}-dup-${Date.now().toString(36).slice(-4)}`
  );
  const copy: TimelineSegment = {
    ...target,
    id: duplicatedId,
    startSec: target.endSec,
    endSec: Math.round((target.endSec + dur) * 100) / 100,
  };

  const shiftedAfter = segments.slice(idx + 1).map((seg) => ({
    ...seg,
    startSec: Math.round((seg.startSec + dur) * 100) / 100,
    endSec: Math.round((seg.endSec + dur) * 100) / 100,
  }));

  const combined = relabelSegments([
    ...segments.slice(0, idx + 1),
    copy,
    ...shiftedAfter,
  ]);
  const totalDurationSec = Math.round((combined[combined.length - 1]?.endSec ?? 10) * 100) / 100;
  return { segments: combined, totalDurationSec, duplicatedId };
}

export function trimSegmentEdge(
  segments: TimelineSegment[],
  segmentId: string,
  edge: 'start' | 'end',
  nextTimeSec: number,
  ripple: boolean,
  minSegmentSec = 1.5
): { segments: TimelineSegment[]; totalDurationSec: number } {
  const idx = segments.findIndex((s) => s.id === segmentId);
  if (idx === -1) {
    const total = segments[segments.length - 1]?.endSec ?? 10;
    return { segments, totalDurationSec: total };
  }

  const current = segments[idx];
  const prevSeg = idx > 0 ? segments[idx - 1] : null;
  const nextSeg = idx < segments.length - 1 ? segments[idx + 1] : null;

  const updated = segments.map((s) => ({ ...s }));

  if (edge === 'start') {
    const minAllowed = prevSeg ? prevSeg.startSec + minSegmentSec : 0;
    const maxAllowed = current.endSec - minSegmentSec;
    const clamped = Math.round(clamp(nextTimeSec, minAllowed, maxAllowed) * 100) / 100;
    const delta = clamped - current.startSec;

    if (ripple) {
      // Ripple-trim start: shorten/lengthen current and shift all segments from idx onward
      updated[idx].startSec = current.startSec;
      updated[idx].endSec = Math.round((current.endSec - delta) * 100) / 100;
      for (let i = idx + 1; i < updated.length; i += 1) {
        updated[i].startSec = Math.round((updated[i].startSec - delta) * 100) / 100;
        updated[i].endSec = Math.round((updated[i].endSec - delta) * 100) / 100;
      }
    } else {
      updated[idx].startSec = clamped;
      if (prevSeg) {
        updated[idx - 1].endSec = clamped;
      }
    }
  } else {
    const minAllowed = current.startSec + minSegmentSec;
    const maxAllowed = ripple
      ? current.endSec + 30
      : nextSeg
        ? nextSeg.endSec - minSegmentSec
        : current.endSec + 30;
    const clamped = Math.round(clamp(nextTimeSec, minAllowed, maxAllowed) * 100) / 100;
    const delta = clamped - current.endSec;

    updated[idx].endSec = clamped;
    if (ripple) {
      for (let i = idx + 1; i < updated.length; i += 1) {
        updated[i].startSec = Math.round((updated[i].startSec + delta) * 100) / 100;
        updated[i].endSec = Math.round((updated[i].endSec + delta) * 100) / 100;
      }
    } else if (nextSeg) {
      updated[idx + 1].startSec = clamped;
    }
  }

  const totalDurationSec = Math.max(
    minSegmentSec,
    Math.round((updated[updated.length - 1]?.endSec ?? 10) * 100) / 100
  );
  return { segments: updated, totalDurationSec };
}

export function trimSegmentsToInOut(
  segments: TimelineSegment[],
  inSec: number,
  outSec: number
): { segments: TimelineSegment[]; totalDurationSec: number } {
  const start = Math.max(0, Math.min(inSec, outSec));
  const end = Math.max(start + 2, outSec);

  const cropped: TimelineSegment[] = [];
  for (const seg of segments) {
    const segStart = Math.max(seg.startSec, start);
    const segEnd = Math.min(seg.endSec, end);
    if (segEnd - segStart >= 0.4) {
      cropped.push({
        ...seg,
        startSec: Math.round((segStart - start) * 100) / 100,
        endSec: Math.round((segEnd - start) * 100) / 100,
      });
    }
  }

  if (cropped.length === 0) {
    const dur = Math.round((end - start) * 100) / 100;
    return {
      segments: [
        {
          id: `seg-trimmed-${Date.now().toString(36).slice(-4)}`,
          label: 'Clip 1',
          startSec: 0,
          endSec: dur,
          enabled: true,
        },
      ],
      totalDurationSec: dur,
    };
  }

  const relabeled = relabelSegments(cropped);
  const totalDurationSec = Math.max(
    2,
    Math.round((relabeled[relabeled.length - 1]?.endSec ?? end - start) * 100) / 100
  );
  return { segments: relabeled, totalDurationSec };
}

const SEGMENT_SPEEDS = [0.75, 1, 1.25, 1.5, 2];

export function cycleSegmentSpeed(
  segments: TimelineSegment[],
  segmentId: string
): TimelineSegment[] {
  return segments.map((seg) => {
    if (seg.id !== segmentId) return seg;
    const current = seg.speed ?? 1;
    const idx = SEGMENT_SPEEDS.indexOf(current);
    const nextSpeed = SEGMENT_SPEEDS[(idx + 1) % SEGMENT_SPEEDS.length];
    return { ...seg, speed: nextSpeed };
  });
}

export function formatPremiereTimecode(seconds: number, fps = 30): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  const frames = Math.floor((safe - Math.floor(safe)) * fps);
  return `00:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}:${frames
    .toString()
    .padStart(2, '0')}`;
}

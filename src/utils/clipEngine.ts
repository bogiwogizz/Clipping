import type {
  ScheduledPost,
  SocialPlatform,
  SourcePlatform,
  StudioAppState,
  SubtitleWord,
  TimelineSegment,
  ViralityBreakdown,
} from '../types';

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function computeViralityTotal(scores: ViralityBreakdown): number {
  const hook = clamp(Math.round(scores.hook), 0, 25);
  const engagement = clamp(Math.round(scores.engagement), 0, 25);
  const value = clamp(Math.round(scores.value), 0, 25);
  const shareability = clamp(Math.round(scores.shareability), 0, 25);
  return hook + engagement + value + shareability;
}

export function formatTimecode(seconds: number, includeDecimals = false): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  const base = `${mins}:${secs.toString().padStart(2, '0')}`;
  if (!includeDecimals) return base;
  const hundredths = Math.floor((safe - Math.floor(safe)) * 100);
  return `${base}.${hundredths.toString().padStart(2, '0')}`;
}

export function formatDurationLabel(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${hrs}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  }
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function formatFileSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return 'Stream URL';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function formatSrtTimestamp(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = Math.floor(safe % 60);
  const ms = Math.round((safe - Math.floor(safe)) * 1000);
  const normalizedMs = ms === 1000 ? 999 : ms;
  return `${hrs.toString().padStart(2, '0')}:${mins
    .toString()
    .padStart(2, '0')}:${secs.toString().padStart(2, '0')},${normalizedMs
    .toString()
    .padStart(3, '0')}`;
}

export interface ActiveSubtitleWindow {
  words: SubtitleWord[];
  activeWordId: string | null;
}

export function getActiveSubtitleWindow(
  words: SubtitleWord[],
  currentTimeSec: number,
  windowSize = 4
): ActiveSubtitleWindow {
  if (!words.length) {
    return { words: [], activeWordId: null };
  }

  let activeIndex = words.findIndex(
    (w) => currentTimeSec >= w.start && currentTimeSec <= w.end
  );

  if (activeIndex === -1) {
    // Find nearest previous word if inside a tiny speech pause
    for (let i = words.length - 1; i >= 0; i -= 1) {
      if (currentTimeSec >= words[i].start) {
        activeIndex = i;
        break;
      }
    }
  }

  if (activeIndex === -1) {
    return {
      words: words.slice(0, windowSize),
      activeWordId: null,
    };
  }

  const chunkIndex = Math.floor(activeIndex / windowSize);
  const startIdx = chunkIndex * windowSize;
  const chunkWords = words.slice(startIdx, startIdx + windowSize);
  const activeWord = words[activeIndex];
  const isSpokenNow =
    currentTimeSec >= activeWord.start - 0.05 && currentTimeSec <= activeWord.end + 0.25;

  return {
    words: chunkWords,
    activeWordId: isSpokenNow ? activeWord.id : null,
  };
}

export function updateClipWordText(
  words: SubtitleWord[],
  wordId: string,
  nextText: string
): SubtitleWord[] {
  const cleaned = nextText.trim();
  if (!cleaned) return words;
  return words.map((w) => (w.id === wordId ? { ...w, text: cleaned } : w));
}

export function generateSrtContent(words: SubtitleWord[], wordsPerCue = 5): string {
  if (!words.length) return '';
  const blocks: string[] = [];
  for (let i = 0; i < words.length; i += wordsPerCue) {
    const slice = words.slice(i, i + wordsPerCue);
    const start = slice[0].start;
    const end = Math.max(slice[slice.length - 1].end, start + 0.3);
    const line = slice.map((w) => w.text).join(' ');
    const index = Math.floor(i / wordsPerCue) + 1;
    blocks.push(
      `${index}\n${formatSrtTimestamp(start)} --> ${formatSrtTimestamp(end)}\n${line}`
    );
  }
  return `${blocks.join('\n\n')}\n`;
}

export function splitSegmentAtPlayhead(
  segments: TimelineSegment[],
  playheadSec: number,
  minSegmentSec = 2
): TimelineSegment[] {
  const idx = segments.findIndex(
    (seg) =>
      playheadSec > seg.startSec + minSegmentSec &&
      playheadSec < seg.endSec - minSegmentSec
  );
  if (idx === -1) return segments;

  const target = segments[idx];
  const roundedSplit = Math.round(playheadSec * 10) / 10;

  const first: TimelineSegment = {
    ...target,
    endSec: roundedSplit,
  };
  const second: TimelineSegment = {
    id: `${target.id}-s-${Math.round(roundedSplit * 10)}`,
    label: `Segment ${segments.length + 1}`,
    startSec: roundedSplit,
    endSec: target.endSec,
    enabled: target.enabled,
  };

  const next = [
    ...segments.slice(0, idx),
    first,
    second,
    ...segments.slice(idx + 1),
  ];

  return next.map((seg, i) => ({
    ...seg,
    label: `Segment ${i + 1}`,
  }));
}

export function clampTrimRange(
  startSec: number,
  endSec: number,
  maxDurationSec: number,
  minGapSec = 5
): { startSec: number; endSec: number } {
  const safeMax = Math.max(minGapSec, maxDurationSec);
  const clampedStart = clamp(startSec, 0, safeMax - minGapSec);
  const clampedEnd = clamp(endSec, clampedStart + minGapSec, safeMax);
  return {
    startSec: Math.round(clampedStart * 10) / 10,
    endSec: Math.round(clampedEnd * 10) / 10,
  };
}

export function normalizeVideoUrl(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (/^(?:www\.|m\.)?(?:youtube\.com|youtu\.be|twitch\.tv|kick\.com)\//i.test(trimmed)) {
    return `https://${trimmed}`;
  }
  return trimmed;
}

export function extractYouTubeVideoId(rawInput: string): string | null {
  const normalized = normalizeVideoUrl(rawInput);
  if (!normalized) return null;
  try {
    const url = new URL(normalized);
    const host = url.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '');
    if (host === 'youtu.be') {
      const id = url.pathname.split('/').filter(Boolean)[0] ?? '';
      return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
    }
    if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
      const vParam = url.searchParams.get('v');
      if (vParam && /^[A-Za-z0-9_-]{11}$/.test(vParam)) return vParam;
      const parts = url.pathname.split('/').filter(Boolean);
      if (
        parts.length >= 2 &&
        (parts[0] === 'shorts' || parts[0] === 'live' || parts[0] === 'embed' || parts[0] === 'v')
      ) {
        const candidate = parts[1];
        return /^[A-Za-z0-9_-]{11}$/.test(candidate) ? candidate : null;
      }
    }
  } catch {
    return null;
  }
  return null;
}

export function getCanonicalYouTubeUrl(videoId: string): string {
  return `https://www.youtube.com/watch?v=${videoId}`;
}

export function detectSourcePlatform(input: string): SourcePlatform {
  const lower = input.toLowerCase();
  if (lower.includes('youtube.com') || lower.includes('youtu.be')) return 'youtube';
  if (lower.includes('twitch.tv')) return 'twitch';
  if (lower.includes('kick.com')) return 'kick';
  return 'upload';
}

export function isValidVideoUrl(input: string): boolean {
  const normalized = normalizeVideoUrl(input);
  if (!normalized) return false;
  try {
    const parsed = new URL(normalized);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export interface ParsedBulkUrlEntry {
  url: string;
  platform: SourcePlatform;
  inferredTitle: string;
}

export function parseBulkUrls(rawInput: string): {
  valid: ParsedBulkUrlEntry[];
  invalidLines: string[];
} {
  const lines = rawInput
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const valid: ParsedBulkUrlEntry[] = [];
  const invalidLines: string[] = [];
  const seen = new Set<string>();

  for (const line of lines) {
    const normalized = normalizeVideoUrl(line);
    if (!isValidVideoUrl(normalized)) {
      invalidLines.push(line);
      continue;
    }
    if (seen.has(normalized)) continue;
    seen.add(normalized);

    const platform = detectSourcePlatform(normalized);
    let inferredTitle = 'Imported Video Link';
    try {
      const ytId = extractYouTubeVideoId(normalized);
      const urlObj = new URL(normalized);
      if (platform === 'youtube' && ytId) {
        inferredTitle = `YouTube Video (${ytId})`;
      } else {
        const slug = urlObj.pathname.split('/').filter(Boolean).pop();
        if (slug) {
          if (platform === 'twitch' && /^\d+$/.test(slug)) {
            inferredTitle = `Twitch VOD (#${slug})`;
          } else if (platform === 'kick' && /^\d+$/.test(slug)) {
            inferredTitle = `Kick VOD (#${slug})`;
          } else {
            inferredTitle = slug
              .replace(/[-_]+/g, ' ')
              .replace(/\b\w/g, (c) => c.toUpperCase())
              .slice(0, 56);
          }
        }
      }
    } catch {
      inferredTitle = 'Imported Video Link';
    }

    valid.push({
      url: normalized,
      platform,
      inferredTitle,
    });
  }

  return { valid, invalidLines };
}

export function filterScheduledPosts(
  posts: ScheduledPost[],
  platformFilter: SocialPlatform | 'all',
  statusFilter: ScheduledPost['status'] | 'all'
): ScheduledPost[] {
  return posts
    .filter((post) => {
      const matchesPlatform =
        platformFilter === 'all' || post.platforms.includes(platformFilter);
      const matchesStatus =
        statusFilter === 'all' || post.status === statusFilter;
      return matchesPlatform && matchesStatus;
    })
    .sort((a, b) =>
      `${a.scheduledDate}T${a.scheduledTime}`.localeCompare(
        `${b.scheduledDate}T${b.scheduledTime}`
      )
    );
}

export function groupPostsByDate(
  posts: ScheduledPost[]
): Record<string, ScheduledPost[]> {
  const grouped: Record<string, ScheduledPost[]> = {};
  for (const post of posts) {
    if (!grouped[post.scheduledDate]) {
      grouped[post.scheduledDate] = [];
    }
    grouped[post.scheduledDate].push(post);
  }
  for (const date of Object.keys(grouped)) {
    grouped[date].sort((a, b) => a.scheduledTime.localeCompare(b.scheduledTime));
  }
  return grouped;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_24_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export function isValidIsoDate(isoDate: string): boolean {
  if (typeof isoDate !== 'string' || !ISO_DATE_RE.test(isoDate)) return false;
  const [y, m, d] = isoDate.split('-').map((n) => Number(n));
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return false;
  if (y < 1970 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return false;
  const parsed = new Date(Date.UTC(y, m - 1, d));
  return (
    parsed.getUTCFullYear() === y &&
    parsed.getUTCMonth() === m - 1 &&
    parsed.getUTCDate() === d
  );
}

export function isValidTime24(timeStr: string): boolean {
  return typeof timeStr === 'string' && TIME_24_RE.test(timeStr.trim());
}

export function getWeekDates(anchorIsoDate: string): Array<{
  isoDate: string;
  dayShort: string;
  dayNumber: number;
  monthShort: string;
}> {
  const safeAnchor = isValidIsoDate(anchorIsoDate) ? anchorIsoDate : '2026-12-03';
  const base = new Date(`${safeAnchor}T12:00:00`);
  const day = base.getDay(); // 0=Sun..6=Sat
  const diffToMonday = day === 0 ? -6 : 1 - day;
  const monday = new Date(base);
  monday.setDate(base.getDate() + diffToMonday);

  const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const monthNames = [
    'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
    'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
  ];

  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return {
      isoDate: `${yyyy}-${mm}-${dd}`,
      dayShort: dayNames[d.getDay()],
      dayNumber: d.getDate(),
      monthShort: monthNames[d.getMonth()],
    };
  });
}

export function deleteClipsFromState(
  state: StudioAppState,
  clipIdsToDelete: string[],
  currentActiveClipId: string
): { nextState: StudioAppState; nextActiveClipId: string } {
  const deleteSet = new Set(clipIdsToDelete);
  if (deleteSet.size === 0) {
    return { nextState: state, nextActiveClipId: currentActiveClipId };
  }

  const deletedIndex = state.clips.findIndex((c) => c.id === currentActiveClipId);
  const remainingClips = state.clips.filter((c) => !deleteSet.has(c.id));

  const remainingByProject = new Map<string, number>();
  for (const clip of remainingClips) {
    remainingByProject.set(clip.projectId, (remainingByProject.get(clip.projectId) ?? 0) + 1);
  }

  const nextProjects = state.projects.map((project) => ({
    ...project,
    clipCount: remainingByProject.get(project.id) ?? 0,
  }));

  const nextScheduledPosts = state.scheduledPosts.filter(
    (post) => !deleteSet.has(post.clipId)
  );

  const nextBulkQueue = state.bulkQueue.map((item) => ({
    ...item,
    generatedClipIds: item.generatedClipIds.filter((id) => !deleteSet.has(id)),
  }));

  let nextActiveClipId = currentActiveClipId;
  if (deleteSet.has(currentActiveClipId) || !remainingClips.some((c) => c.id === currentActiveClipId)) {
    if (remainingClips.length === 0) {
      nextActiveClipId = '';
    } else if (deletedIndex >= 0 && deletedIndex < remainingClips.length) {
      nextActiveClipId = remainingClips[deletedIndex].id;
    } else {
      nextActiveClipId = remainingClips[remainingClips.length - 1].id;
    }
  }

  return {
    nextState: {
      projects: nextProjects,
      clips: remainingClips,
      bulkQueue: nextBulkQueue,
      scheduledPosts: nextScheduledPosts,
    },
    nextActiveClipId,
  };
}

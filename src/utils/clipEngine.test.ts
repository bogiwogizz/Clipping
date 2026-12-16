import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampTrimRange,
  computeViralityTotal,
  deleteClipsFromState,
  detectSourcePlatform,
  extractYouTubeVideoId,
  filterScheduledPosts,
  formatDurationLabel,
  formatSrtTimestamp,
  formatTimecode,
  generateSrtContent,
  getActiveSubtitleWindow,
  getWeekDates,
  groupPostsByDate,
  isValidIsoDate,
  isValidTime24,
  isValidVideoUrl,
  normalizeVideoUrl,
  parseBulkUrls,
  splitSegmentAtPlayhead,
  updateClipWordText,
} from './clipEngine';
import type { ScheduledPost, StudioAppState, SubtitleWord, TimelineSegment } from '../types';

const sampleWords: SubtitleWord[] = [
  { id: 'w1', text: 'Publishing', start: 0.2, end: 0.8 },
  { id: 'w2', text: 'every', start: 0.8, end: 1.2 },
  { id: 'w3', text: 'Monday', start: 1.2, end: 1.8 },
  { id: 'w4', text: 'grew', start: 1.8, end: 2.3 },
  { id: 'w5', text: 'our', start: 2.3, end: 2.6 },
  { id: 'w6', text: 'audience', start: 2.6, end: 3.3 },
];

test('computeViralityTotal clamps subscores and sums to 0-100', () => {
  assert.equal(
    computeViralityTotal({ hook: 24, engagement: 22, value: 23, shareability: 23 }),
    92
  );
  assert.equal(
    computeViralityTotal({ hook: 30, engagement: -5, value: 25, shareability: 25 }),
    75
  );
});

test('formatTimecode and formatDurationLabel format seconds deterministically', () => {
  assert.equal(formatTimecode(65.42, true), '1:05.42');
  assert.equal(formatTimecode(9.2, false), '0:09');
  assert.equal(formatDurationLabel(3665), '1:01:05');
  assert.equal(formatDurationLabel(55), '0:55');
});

test('getActiveSubtitleWindow highlights the active word and slices by window size', () => {
  const firstWindow = getActiveSubtitleWindow(sampleWords, 1.4, 4);
  assert.equal(firstWindow.words.length, 4);
  assert.equal(firstWindow.activeWordId, 'w3');

  const secondWindow = getActiveSubtitleWindow(sampleWords, 2.9, 4);
  assert.equal(secondWindow.words.length, 2);
  assert.equal(secondWindow.activeWordId, 'w6');
});

test('updateClipWordText updates only the target word while preserving timing', () => {
  const updated = updateClipWordText(sampleWords, 'w3', 'Tuesday');
  assert.equal(updated[2].text, 'Tuesday');
  assert.equal(updated[2].start, 1.2);
  assert.equal(updated[2].end, 1.8);
});

test('generateSrtContent outputs valid SRT blocks with comma milliseconds', () => {
  assert.equal(formatSrtTimestamp(62.5), '00:01:02,500');
  const srt = generateSrtContent(sampleWords, 3);
  assert.match(srt, /^1\n00:00:00,200 --> 00:00:01,800\nPublishing every Monday/);
  assert.match(srt, /2\n00:00:01,800 --> 00:00:03,300\ngrew our audience/);
});

test('splitSegmentAtPlayhead splits valid segment and ignores boundary splits', () => {
  const segments: TimelineSegment[] = [
    { id: 'seg-1', label: 'Segment 1', startSec: 0, endSec: 30, enabled: true },
  ];
  const split = splitSegmentAtPlayhead(segments, 12.4, 2);
  assert.equal(split.length, 2);
  assert.equal(split[0].endSec, 12.4);
  assert.equal(split[1].startSec, 12.4);
  assert.equal(split[1].label, 'Segment 2');

  const tooClose = splitSegmentAtPlayhead(segments, 0.8, 2);
  assert.equal(tooClose.length, 1);
});

test('clampTrimRange enforces minimum gap and max duration', () => {
  const clamped = clampTrimRange(48, 50, 50, 5);
  assert.deepEqual(clamped, { startSec: 45, endSec: 50 });
});

test('parseBulkUrls separates valid URLs, deduplicates, and flags invalid lines', () => {
  const raw = [
    'https://www.youtube.com/watch?v=OpANpfEjNw8',
    'https://www.youtube.com/watch?v=OpANpfEjNw8',
    'https://www.twitch.tv/videos/224109823',
    'not-a-valid-url',
    'https://kick.com/creator/videos/launch-stream',
  ].join('\n');

  const result = parseBulkUrls(raw);
  assert.equal(result.valid.length, 3);
  assert.equal(result.valid[0].platform, 'youtube');
  assert.equal(result.valid[1].platform, 'twitch');
  assert.equal(result.valid[1].inferredTitle, 'Twitch VOD (#224109823)');
  assert.equal(result.valid[2].platform, 'kick');
  assert.deepEqual(result.invalidLines, ['not-a-valid-url']);
  assert.equal(detectSourcePlatform('https://youtu.be/abc123'), 'youtube');
});

test('filterScheduledPosts and groupPostsByDate sort and filter multi-platform posts', () => {
  const posts: ScheduledPost[] = [
    {
      id: 'p1',
      clipId: 'c1',
      clipTitle: 'Clip A',
      clipThumbnail: '',
      clipDurationSec: 42,
      platforms: ['youtube', 'tiktok'],
      scheduledDate: '2026-12-04',
      scheduledTime: '18:00',
      caption: 'Test A',
      hashtags: ['podcast'],
      status: 'scheduled',
      createdAt: '2026-12-03T10:00:00Z',
    },
    {
      id: 'p2',
      clipId: 'c2',
      clipTitle: 'Clip B',
      clipThumbnail: '',
      clipDurationSec: 36,
      platforms: ['instagram'],
      scheduledDate: '2026-12-04',
      scheduledTime: '09:30',
      caption: 'Test B',
      hashtags: ['reels'],
      status: 'published',
      createdAt: '2026-12-03T10:05:00Z',
    },
  ];

  const tiktokOnly = filterScheduledPosts(posts, 'tiktok', 'all');
  assert.equal(tiktokOnly.length, 1);
  assert.equal(tiktokOnly[0].id, 'p1');

  const grouped = groupPostsByDate(posts);
  assert.equal(grouped['2026-12-04'][0].id, 'p2');
  assert.equal(grouped['2026-12-04'][1].id, 'p1');

  const week = getWeekDates('2026-12-03');
  assert.equal(week.length, 7);
  assert.equal(week[0].dayShort, 'Mon');
  assert.equal(week[6].dayShort, 'Sun');
});

test('normalizeVideoUrl and extractYouTubeVideoId handle watch, shorts, live, youtu.be, and schemeless links', () => {
  assert.equal(
    normalizeVideoUrl('youtube.com/watch?v=OpANpfEjNw8'),
    'https://youtube.com/watch?v=OpANpfEjNw8'
  );
  assert.equal(isValidVideoUrl('youtu.be/OpANpfEjNw8?si=abc123'), true);
  assert.equal(extractYouTubeVideoId('https://www.youtube.com/watch?v=OpANpfEjNw8&t=42s'), 'OpANpfEjNw8');
  assert.equal(extractYouTubeVideoId('youtu.be/OpANpfEjNw8?si=xyz'), 'OpANpfEjNw8');
  assert.equal(extractYouTubeVideoId('https://www.youtube.com/shorts/OpANpfEjNw8'), 'OpANpfEjNw8');
  assert.equal(extractYouTubeVideoId('https://www.youtube.com/live/OpANpfEjNw8?feature=share'), 'OpANpfEjNw8');
  assert.equal(extractYouTubeVideoId('https://www.twitch.tv/videos/224109823'), null);
});

test('deleteClipsFromState removes clips, syncs project clipCount, cleans scheduled posts, and advances activeClipId', () => {
  const baseClip = {
    projectId: 'proj-1',
    sourceTitle: 'Episode 1',
    hookTitle: 'Hook',
    sceneNotes: 'Notes',
    thumbnailUrl: '',
    sourceStartSec: 0,
    sourceEndSec: 30,
    durationSec: 30,
    scores: { hook: 20, engagement: 20, value: 20, shareability: 20 },
    totalScore: 80,
    words: sampleWords,
    segments: [{ id: 's1', label: 'Segment 1', startSec: 0, endSec: 30, enabled: true }],
    captionStyle: 'bold-pop' as const,
    captionPositionY: 72,
    autoCaptionsEnabled: true,
    showHookBanner: true,
    aspectRatio: '9:16' as const,
    framingLayout: 'speaker-track' as const,
    cropOffsetX: 0,
    zoomLevel: 1.05,
    editIntensity: 'Bold' as const,
    musicVolume: 20,
    voiceBoost: true,
    tags: ['shorts'],
    createdAt: '2026-12-03T10:00:00Z',
  };

  const mockState: StudioAppState = {
    projects: [
      {
        id: 'proj-1',
        title: 'Episode 1',
        sourcePlatform: 'youtube',
        thumbnailUrl: '',
        durationSec: 600,
        createdAt: '2026-12-03T10:00:00Z',
        summary: 'Summary',
        detectedScenes: [],
        clipCount: 2,
      },
    ],
    clips: [
      { ...baseClip, id: 'clip-a', title: 'Clip A' },
      { ...baseClip, id: 'clip-b', title: 'Clip B' },
    ],
    bulkQueue: [
      {
        id: 'bq-1',
        title: 'Episode 1',
        sourcePlatform: 'youtube',
        durationSec: 600,
        targetClips: 2,
        minLengthSec: 20,
        maxLengthSec: 45,
        editIntensity: 'Bold',
        captionStyle: 'bold-pop',
        status: 'completed',
        progress: 100,
        generatedClipIds: ['clip-a', 'clip-b'],
        addedAt: '2026-12-03T10:00:00Z',
      },
    ],
    scheduledPosts: [
      {
        id: 'post-1',
        clipId: 'clip-a',
        clipTitle: 'Clip A',
        clipThumbnail: '',
        clipDurationSec: 30,
        platforms: ['youtube'],
        scheduledDate: '2026-12-04',
        scheduledTime: '12:00',
        caption: 'Post A',
        hashtags: ['shorts'],
        status: 'scheduled',
        createdAt: '2026-12-03T10:00:00Z',
      },
      {
        id: 'post-2',
        clipId: 'clip-b',
        clipTitle: 'Clip B',
        clipThumbnail: '',
        clipDurationSec: 30,
        platforms: ['tiktok'],
        scheduledDate: '2026-12-04',
        scheduledTime: '15:00',
        caption: 'Post B',
        hashtags: ['reels'],
        status: 'scheduled',
        createdAt: '2026-12-03T10:05:00Z',
      },
    ],
  };

  const firstDelete = deleteClipsFromState(mockState, ['clip-a'], 'clip-a');
  assert.equal(firstDelete.nextState.clips.length, 1);
  assert.equal(firstDelete.nextActiveClipId, 'clip-b');
  assert.equal(firstDelete.nextState.projects[0].clipCount, 1);
  assert.equal(firstDelete.nextState.scheduledPosts.length, 1);
  assert.equal(firstDelete.nextState.scheduledPosts[0].clipId, 'clip-b');
  assert.deepEqual(firstDelete.nextState.bulkQueue[0].generatedClipIds, ['clip-b']);

  const deleteAll = deleteClipsFromState(firstDelete.nextState, ['clip-b'], 'clip-b');
  assert.equal(deleteAll.nextState.clips.length, 0);
  assert.equal(deleteAll.nextActiveClipId, '');
  assert.equal(deleteAll.nextState.projects[0].clipCount, 0);
  assert.equal(deleteAll.nextState.scheduledPosts.length, 0);
});

test('isValidIsoDate, isValidTime24, and getWeekDates reject or safely recover from invalid calendar dates', () => {
  assert.equal(isValidIsoDate('2026-12-03'), true);
  assert.equal(isValidIsoDate('2024-02-29'), true);
  assert.equal(isValidIsoDate('2026-02-29'), false);
  assert.equal(isValidIsoDate('2026-02-31'), false);
  assert.equal(isValidIsoDate('2026-13-01'), false);
  assert.equal(isValidIsoDate('invalid'), false);

  assert.equal(isValidTime24('00:00'), true);
  assert.equal(isValidTime24('23:59'), true);
  assert.equal(isValidTime24('24:00'), false);
  assert.equal(isValidTime24('18:60'), false);

  const fallbackWeek = getWeekDates('2026-02-31');
  assert.equal(fallbackWeek.length, 7);
  assert.equal(fallbackWeek[0].isoDate, '2026-11-30');
});


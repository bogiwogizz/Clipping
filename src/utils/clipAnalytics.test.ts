import test from 'node:test';
import assert from 'node:assert/strict';
import type { HighlightClip, ScheduledPost } from '../types';
import {
  buildPublishedClipAnalytics,
  formatCompactMetric,
  summarizeClipAnalytics,
} from './clipAnalytics';

const makeClip = (id: string, title: string, score: number): HighlightClip => ({
  id,
  projectId: 'proj-1',
  sourceTitle: 'Podcast Episode',
  title,
  hookTitle: 'Hook',
  sceneNotes: 'Notes',
  thumbnailUrl: '/thumb.jpg',
  sourceStartSec: 0,
  sourceEndSec: 32,
  durationSec: 32,
  scores: {
    hook: Math.min(25, Math.round(score * 0.25)),
    engagement: Math.min(25, Math.round(score * 0.25)),
    value: Math.min(25, Math.round(score * 0.25)),
    shareability: Math.min(25, Math.round(score * 0.25)),
  },
  totalScore: score,
  words: [],
  segments: [],
  captionStyle: 'bold-pop',
  captionPositionY: 72,
  showHookBanner: true,
  aspectRatio: '9:16',
  framingLayout: 'speaker-track',
  cropOffsetX: 0,
  zoomLevel: 1,
  editIntensity: 'Bold',
  musicVolume: 20,
  voiceBoost: true,
  tags: ['shorts'],
  createdAt: '2026-12-01T12:00:00Z',
});

const posts: ScheduledPost[] = [
  {
    id: 'p-pub-1',
    clipId: 'c-1',
    clipTitle: 'High Score Published Clip',
    clipThumbnail: '/t1.jpg',
    clipDurationSec: 32,
    platforms: ['youtube', 'tiktok'],
    scheduledDate: '2026-12-01',
    scheduledTime: '14:00',
    caption: 'Caption 1',
    hashtags: ['shorts'],
    status: 'published',
    createdAt: '2026-12-01T10:00:00Z',
  },
  {
    id: 'p-pub-2',
    clipId: 'c-2',
    clipTitle: 'Instagram Published Clip',
    clipThumbnail: '/t2.jpg',
    clipDurationSec: 36,
    platforms: ['instagram'],
    scheduledDate: '2026-12-02',
    scheduledTime: '16:00',
    caption: 'Caption 2',
    hashtags: ['reels'],
    status: 'published',
    createdAt: '2026-12-02T10:00:00Z',
  },
  {
    id: 'p-sched',
    clipId: 'c-3',
    clipTitle: 'Scheduled Only Clip',
    clipThumbnail: '/t3.jpg',
    clipDurationSec: 30,
    platforms: ['youtube'],
    scheduledDate: '2026-12-09',
    scheduledTime: '09:00',
    caption: 'Caption 3',
    hashtags: ['shorts'],
    status: 'scheduled',
    createdAt: '2026-12-03T10:00:00Z',
  },
];

const clips = [
  makeClip('c-1', 'High Score Published Clip', 95),
  makeClip('c-2', 'Instagram Published Clip', 84),
  makeClip('c-3', 'Scheduled Only Clip', 90),
];

test('buildPublishedClipAnalytics includes only published clips and is deterministic', () => {
  const firstRun = buildPublishedClipAnalytics(posts, clips, { timeframe: '7d' });
  const secondRun = buildPublishedClipAnalytics(posts, clips, { timeframe: '7d' });

  assert.equal(firstRun.length, 2);
  assert.deepEqual(firstRun, secondRun);
  assert.equal(firstRun[0].clipId, 'c-1');
  assert.ok(firstRun[0].estimatedReach > firstRun[1].estimatedReach);
  assert.ok(firstRun[0].completionRatePct >= 38 && firstRun[0].completionRatePct <= 91);
  assert.ok(firstRun[0].shareCount > 0);
  assert.equal(firstRun[0].dailyCurve.length, 7);
});

test('buildPublishedClipAnalytics respects platform filter and timeframe scaling', () => {
  const igOnly = buildPublishedClipAnalytics(posts, clips, {
    platformFilter: 'instagram',
    timeframe: '7d',
  });
  assert.equal(igOnly.length, 1);
  assert.equal(igOnly[0].clipId, 'c-2');

  const d7 = buildPublishedClipAnalytics(posts, clips, { timeframe: '7d' });
  const d30 = buildPublishedClipAnalytics(posts, clips, { timeframe: '30d' });
  assert.ok(d30[0].estimatedReach > d7[0].estimatedReach);
  assert.ok(d30[0].shareCount > d7[0].shareCount);
});

test('summarizeClipAnalytics and formatCompactMetric aggregate and format cleanly', () => {
  const rows = buildPublishedClipAnalytics(posts, clips);
  const summary = summarizeClipAnalytics(rows);
  assert.equal(summary.publishedCount, 2);
  assert.equal(
    summary.totalEstimatedReach,
    rows[0].estimatedReach + rows[1].estimatedReach
  );
  assert.equal(summary.totalShareCount, rows[0].shareCount + rows[1].shareCount);
  assert.equal(summary.topClipTitle, 'High Score Published Clip');

  const empty = summarizeClipAnalytics([]);
  assert.equal(empty.publishedCount, 0);
  assert.equal(empty.topClipTitle, null);

  assert.equal(formatCompactMetric(4820), '4,820');
  assert.equal(formatCompactMetric(184200), '184.2K');
  assert.equal(formatCompactMetric(1250000), '1.25M');
});

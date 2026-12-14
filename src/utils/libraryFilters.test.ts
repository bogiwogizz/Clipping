import test from 'node:test';
import assert from 'node:assert/strict';
import type { HighlightClip } from '../types';
import {
  filterAndSortLibraryClips,
  hasActiveLibraryFilters,
  matchesScoreOrEngagementFilter,
} from './libraryFilters';

const makeClip = (
  id: string,
  projectId: string,
  totalScore: number,
  engagement: number,
  durationSec: number,
  createdAt: string
): HighlightClip => ({
  id,
  projectId,
  sourceTitle: `Project ${projectId}`,
  title: `Clip ${id}`,
  hookTitle: `Hook ${id}`,
  sceneNotes: 'Notes',
  thumbnailUrl: '/thumb.jpg',
  sourceStartSec: 0,
  sourceEndSec: durationSec,
  durationSec,
  scores: {
    hook: 22,
    engagement,
    value: 21,
    shareability: 22,
  },
  totalScore,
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
  tags: ['viral', 'shorts'],
  createdAt,
});

const clips = [
  makeClip('c-peak', 'p1', 96, 25, 40, '2026-12-03T10:00:00Z'),
  makeClip('c-high', 'p1', 91, 22, 28, '2026-12-02T10:00:00Z'),
  makeClip('c-mid', 'p2', 84, 24, 34, '2026-12-04T10:00:00Z'),
  makeClip('c-low', 'p2', 74, 18, 20, '2026-12-01T10:00:00Z'),
];

test('matchesScoreOrEngagementFilter filters by minimum viral score and minimum engagement', () => {
  assert.equal(matchesScoreOrEngagementFilter(clips[0], 'all'), true);
  assert.equal(matchesScoreOrEngagementFilter(clips[0], 'score:95'), true);
  assert.equal(matchesScoreOrEngagementFilter(clips[1], 'score:95'), false);
  assert.equal(matchesScoreOrEngagementFilter(clips[1], 'score:90'), true);
  assert.equal(matchesScoreOrEngagementFilter(clips[2], 'engagement:24'), true);
  assert.equal(matchesScoreOrEngagementFilter(clips[1], 'engagement:24'), false);
  assert.equal(matchesScoreOrEngagementFilter(clips[3], 'engagement:18'), true);
});

test('filterAndSortLibraryClips combines score/engagement thresholds with project, search, and sorting', () => {
  const score90 = filterAndSortLibraryClips(clips, {
    searchQuery: '',
    projectFilter: 'all',
    scoreEngagementFilter: 'score:90',
    sortBy: 'score',
  });
  assert.deepEqual(
    score90.map((c) => c.id),
    ['c-peak', 'c-high']
  );

  const eng24 = filterAndSortLibraryClips(clips, {
    searchQuery: '',
    projectFilter: 'all',
    scoreEngagementFilter: 'engagement:24',
    sortBy: 'engagement',
  });
  assert.deepEqual(
    eng24.map((c) => c.id),
    ['c-peak', 'c-mid']
  );

  const eng22Project2 = filterAndSortLibraryClips(clips, {
    searchQuery: '',
    projectFilter: 'p2',
    scoreEngagementFilter: 'engagement:22',
    sortBy: 'newest',
  });
  assert.deepEqual(
    eng22Project2.map((c) => c.id),
    ['c-mid']
  );
});

test('hasActiveLibraryFilters detects active search, project, or score/engagement filters', () => {
  assert.equal(
    hasActiveLibraryFilters({
      searchQuery: '  ',
      projectFilter: 'all',
      scoreEngagementFilter: 'all',
    }),
    false
  );
  assert.equal(
    hasActiveLibraryFilters({
      searchQuery: '',
      projectFilter: 'all',
      scoreEngagementFilter: 'score:90',
    }),
    true
  );
  assert.equal(
    hasActiveLibraryFilters({
      searchQuery: '',
      projectFilter: 'p1',
      scoreEngagementFilter: 'all',
    }),
    true
  );
});

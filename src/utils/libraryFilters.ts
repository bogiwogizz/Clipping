import type { HighlightClip } from '../types';

export type LibrarySortOption = 'score' | 'engagement' | 'newest' | 'duration';

export type ScoreEngagementFilter =
  | 'all'
  | 'score:95'
  | 'score:90'
  | 'score:85'
  | 'score:80'
  | 'score:70'
  | 'engagement:24'
  | 'engagement:22'
  | 'engagement:20'
  | 'engagement:18';

export interface LibraryFilterState {
  searchQuery: string;
  projectFilter: string;
  scoreEngagementFilter: ScoreEngagementFilter;
  sortBy: LibrarySortOption;
}

export const SCORE_FILTER_OPTIONS: ReadonlyArray<{
  value: ScoreEngagementFilter;
  label: string;
}> = [
  { value: 'score:95', label: 'Viral score 95+' },
  { value: 'score:90', label: 'Viral score 90+' },
  { value: 'score:85', label: 'Viral score 85+' },
  { value: 'score:80', label: 'Viral score 80+' },
  { value: 'score:70', label: 'Viral score 70+' },
];

export const ENGAGEMENT_FILTER_OPTIONS: ReadonlyArray<{
  value: ScoreEngagementFilter;
  label: string;
}> = [
  { value: 'engagement:24', label: 'Engagement 24+/25 (Peak)' },
  { value: 'engagement:22', label: 'Engagement 22+/25 (High)' },
  { value: 'engagement:20', label: 'Engagement 20+/25 (Strong)' },
  { value: 'engagement:18', label: 'Engagement 18+/25 (Solid)' },
];

export function matchesScoreOrEngagementFilter(
  clip: HighlightClip,
  filter: ScoreEngagementFilter
): boolean {
  if (filter === 'all') return true;

  const [kind, thresholdRaw] = filter.split(':');
  const threshold = Number(thresholdRaw);
  if (!Number.isFinite(threshold)) return true;

  if (kind === 'score') {
    return clip.totalScore >= threshold;
  }

  if (kind === 'engagement') {
    const engagement = clip.scores?.engagement ?? 0;
    return engagement >= threshold;
  }

  return true;
}

export function hasActiveLibraryFilters(state: {
  searchQuery: string;
  projectFilter: string;
  scoreEngagementFilter: ScoreEngagementFilter;
}): boolean {
  return (
    state.searchQuery.trim().length > 0 ||
    state.projectFilter !== 'all' ||
    state.scoreEngagementFilter !== 'all'
  );
}

export function filterAndSortLibraryClips(
  clips: readonly HighlightClip[],
  state: LibraryFilterState
): HighlightClip[] {
  const q = state.searchQuery.trim().toLowerCase();
  const normalizedTagQuery = q.replace(/^#/, '');

  const filtered = clips.filter((clip) => {
    const matchesProject =
      state.projectFilter === 'all' || clip.projectId === state.projectFilter;
    if (!matchesProject) return false;

    if (!matchesScoreOrEngagementFilter(clip, state.scoreEngagementFilter)) {
      return false;
    }

    if (!q) return true;
    return (
      clip.title.toLowerCase().includes(q) ||
      clip.hookTitle.toLowerCase().includes(q) ||
      clip.sourceTitle.toLowerCase().includes(q) ||
      (clip.description ?? '').toLowerCase().includes(q) ||
      clip.tags.some((t) => t.toLowerCase().includes(normalizedTagQuery))
    );
  });

  if (state.sortBy === 'score') {
    filtered.sort((a, b) => b.totalScore - a.totalScore);
  } else if (state.sortBy === 'engagement') {
    filtered.sort(
      (a, b) =>
        (b.scores?.engagement ?? 0) - (a.scores?.engagement ?? 0) ||
        b.totalScore - a.totalScore
    );
  } else if (state.sortBy === 'duration') {
    filtered.sort((a, b) => a.durationSec - b.durationSec);
  } else {
    filtered.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  return filtered;
}

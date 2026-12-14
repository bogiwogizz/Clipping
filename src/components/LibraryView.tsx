import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  BarChart3,
  CalendarPlus,
  Check,
  Download,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import type { HighlightClip, ScheduledPost, SourceProject } from '../types';
import { formatTimecode } from '../utils/clipEngine';
import { buildClipsCsv, buildClipsCsvFilename, downloadCsvFile } from '../utils/csvExport';
import {
  ENGAGEMENT_FILTER_OPTIONS,
  filterAndSortLibraryClips,
  hasActiveLibraryFilters,
  SCORE_FILTER_OPTIONS,
  type LibrarySortOption,
  type ScoreEngagementFilter,
} from '../utils/libraryFilters';
import { LibraryAnalyticsPanel } from './LibraryAnalyticsPanel';

interface LibraryViewProps {
  clips: HighlightClip[];
  projects: SourceProject[];
  scheduledPosts?: ScheduledPost[];
  onOpenInStudio: (clipId: string) => void;
  onScheduleClips: (clipIds: string[]) => void;
  onDeleteClips: (clipIds: string[]) => void;
  onGoToScheduler?: () => void;
}

export function LibraryView({
  clips,
  projects,
  scheduledPosts = [],
  onOpenInStudio,
  onScheduleClips,
  onDeleteClips,
  onGoToScheduler,
}: LibraryViewProps) {
  const prefersReducedMotion = useReducedMotion();
  const [searchQuery, setSearchQuery] = useState('');
  const [projectFilter, setProjectFilter] = useState<string>('all');
  const [scoreEngagementFilter, setScoreEngagementFilter] =
    useState<ScoreEngagementFilter>('all');
  const [sortBy, setSortBy] = useState<LibrarySortOption>('score');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [analyticsOpen, setAnalyticsOpen] = useState(false);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const noticeTimerRef = useRef<number | null>(null);

  const publishedClipIds = useMemo(() => {
    const ids = new Set<string>();
    for (const post of scheduledPosts) {
      if (post.status === 'published') {
        ids.add(post.clipId);
      }
    }
    return ids;
  }, [scheduledPosts]);

  const publishedPostCount = useMemo(
    () => scheduledPosts.filter((p) => p.status === 'published').length,
    [scheduledPosts]
  );

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current !== null) {
        window.clearTimeout(noticeTimerRef.current);
      }
    };
  }, []);

  const validSelectedIds = useMemo(() => {
    if (selectedIds.length === 0) return [];
    const existing = new Set(clips.map((c) => c.id));
    return selectedIds.filter((id) => existing.has(id));
  }, [clips, selectedIds]);

  const filteredClips = useMemo(
    () =>
      filterAndSortLibraryClips(clips, {
        searchQuery,
        projectFilter,
        scoreEngagementFilter,
        sortBy,
      }),
    [clips, searchQuery, projectFilter, scoreEngagementFilter, sortBy]
  );

  const filtersActive = hasActiveLibraryFilters({
    searchQuery,
    projectFilter,
    scoreEngagementFilter,
  });

  const handleResetFilters = () => {
    setSearchQuery('');
    setProjectFilter('all');
    setScoreEngagementFilter('all');
  };

  const clipsToExport = useMemo(() => {
    if (validSelectedIds.length > 0) {
      const selectedSet = new Set(validSelectedIds);
      return clips.filter((clip) => selectedSet.has(clip.id));
    }
    return filteredClips;
  }, [clips, filteredClips, validSelectedIds]);

  const activeProjectTitle = useMemo(() => {
    if (projectFilter === 'all') return undefined;
    return projects.find((p) => p.id === projectFilter)?.title;
  }, [projectFilter, projects]);

  const handleExportCsv = () => {
    if (clipsToExport.length === 0) return;
    const csv = buildClipsCsv(clipsToExport, projects);
    const filename = buildClipsCsvFilename({
      selectedCount: validSelectedIds.length > 0 ? clipsToExport.length : undefined,
      projectTitle: validSelectedIds.length > 0 ? undefined : activeProjectTitle,
    });
    downloadCsvFile(csv, filename);

    setExportNotice(
      `Exported ${clipsToExport.length} ${clipsToExport.length === 1 ? 'clip' : 'clips'} to ${filename}`
    );
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
    }
    noticeTimerRef.current = window.setTimeout(() => {
      setExportNotice(null);
    }, 4500);
  };

  const toggleSelect = (clipId: string) => {
    setSelectedIds((prev) =>
      prev.includes(clipId) ? prev.filter((id) => id !== clipId) : [...prev, clipId]
    );
  };

  return (
    <div className="mx-auto max-w-[1240px] px-6 py-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#E6E3DD] pb-5">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-[#141413]">
            Clip library
          </h1>
          <p className="text-sm text-[#6B6862]">
            Browse all generated highlights across your recordings, compare hook scores, export to
            CSV, or select multiple clips to batch schedule.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {validSelectedIds.length > 0 && (
            <>
              <button
                type="button"
                onClick={() => setSelectedIds([])}
                className="text-xs font-medium text-[#6B6862] hover:text-[#141413]"
              >
                Clear ({validSelectedIds.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  onDeleteClips(validSelectedIds);
                  setSelectedIds([]);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#DC2626]/30 bg-white px-3.5 py-2 text-xs font-medium text-[#B91C1C] hover:bg-[#FEF2F2] transition-colors whitespace-nowrap"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Delete {validSelectedIds.length} selected</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onScheduleClips(validSelectedIds);
                  setSelectedIds([]);
                }}
                className="inline-flex items-center gap-2 rounded-lg bg-[#EA580C] px-4 py-2 text-xs font-medium text-white hover:bg-[#D24B08] whitespace-nowrap"
              >
                <CalendarPlus className="h-4 w-4" aria-hidden="true" />
                <span>Schedule {validSelectedIds.length} selected</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => setAnalyticsOpen((prev) => !prev)}
            aria-expanded={analyticsOpen}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
              analyticsOpen
                ? 'border-[#141413] bg-[#141413] text-white'
                : 'border-[#E6E3DD] bg-white text-[#141413] hover:bg-[#F4F2EE]'
            }`}
          >
            <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              View Analytics{publishedPostCount > 0 ? ` (${publishedPostCount})` : ''}
            </span>
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={clipsToExport.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E6E3DD] bg-white px-3.5 py-2 text-xs font-medium text-[#141413] hover:bg-[#F4F2EE] disabled:cursor-not-allowed disabled:opacity-50 transition-colors whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              {validSelectedIds.length > 0
                ? `Export CSV (${clipsToExport.length} selected)`
                : `Export CSV (${clipsToExport.length})`}
            </span>
          </button>
        </div>
      </div>

      <AnimatePresence initial={false}>
        {analyticsOpen && (
          <motion.div
            key="analytics-panel"
            initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -8 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
          >
            <LibraryAnalyticsPanel
              posts={scheduledPosts}
              clips={clips}
              onOpenInStudio={onOpenInStudio}
              onGoToScheduler={onGoToScheduler}
              onClose={() => setAnalyticsOpen(false)}
            />
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence initial={false}>
        {exportNotice && (
          <motion.div
            key="export-notice"
            role="status"
            aria-live="polite"
            initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -6 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            className="flex items-center justify-between gap-3 rounded-lg border border-[#16A34A]/25 bg-[#F0FDF4] px-4 py-2.5 text-xs font-medium text-[#166534]"
          >
            <span>{exportNotice}</span>
            <button
              type="button"
              onClick={() => setExportNotice(null)}
              className="text-[#166534]/70 hover:text-[#166534] transition-colors"
              aria-label="Dismiss export confirmation"
            >
              Dismiss
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Filter & Sort Controls */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8C877F]"
              aria-hidden="true"
            />
            <input
              type="search"
              aria-label="Search clip library"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search clips, descriptions, or #tags..."
              className="w-full rounded-lg border border-[#E6E3DD] bg-white pl-9 pr-3 py-2 text-xs text-[#141413] placeholder:text-[#9E9A92] focus:border-[#141413] focus:outline-none transition-colors"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <select
              aria-label="Filter clips by minimum viral score or engagement"
              value={scoreEngagementFilter}
              onChange={(e) =>
                setScoreEngagementFilter(e.target.value as ScoreEngagementFilter)
              }
              className="rounded-lg border border-[#E6E3DD] bg-white px-3 py-2 text-xs font-medium text-[#141413] focus:border-[#141413] focus:outline-none transition-colors"
            >
              <option value="all">All scores &amp; engagement</option>
              <optgroup label="Minimum viral score">
                {SCORE_FILTER_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Minimum engagement">
                {ENGAGEMENT_FILTER_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </optgroup>
            </select>

            <select
              aria-label="Filter clips by source video"
              value={projectFilter}
              onChange={(e) => setProjectFilter(e.target.value)}
              className="rounded-lg border border-[#E6E3DD] bg-white px-3 py-2 text-xs font-medium text-[#141413] focus:border-[#141413] focus:outline-none max-w-[220px] transition-colors"
            >
              <option value="all">All source videos ({projects.length})</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
            </select>

            <select
              aria-label="Sort clip library"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as LibrarySortOption)}
              className="rounded-lg border border-[#E6E3DD] bg-white px-3 py-2 text-xs font-medium text-[#141413] focus:border-[#141413] focus:outline-none transition-colors"
            >
              <option value="score">Highest score first</option>
              <option value="engagement">Highest engagement first</option>
              <option value="newest">Newest first</option>
              <option value="duration">Shortest first</option>
            </select>
          </div>
        </div>

        {filtersActive && (
          <div className="flex items-center justify-between text-xs text-[#6B6862]">
            <span className="tabular-nums">
              Showing <strong className="font-semibold text-[#141413]">{filteredClips.length}</strong> of{' '}
              <span className="font-mono">{clips.length}</span> clips
            </span>
            <button
              type="button"
              onClick={handleResetFilters}
              className="inline-flex items-center gap-1.5 font-medium text-[#141413] hover:text-[#EA580C] transition-colors"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              <span>Reset filters</span>
            </button>
          </div>
        )}
      </div>

      {/* Grid of 9:16 Clip Cards */}
      {filteredClips.length === 0 ? (
        <motion.div
          initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
          className="rounded-xl border border-[#E6E3DD] bg-white px-6 py-16 text-center space-y-3"
        >
          <p className="text-sm font-medium text-[#141413]">No clips match your current filters</p>
          <p className="text-xs text-[#6B6862]">
            Lower the minimum viral score or engagement threshold, or reset your filters to view all
            generated highlights.
          </p>
          {filtersActive && (
            <div className="pt-1">
              <button
                type="button"
                onClick={handleResetFilters}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#E6E3DD] bg-[#FAF9F7] px-3.5 py-2 text-xs font-medium text-[#141413] hover:bg-[#F4F2EE] transition-colors"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Reset filters</span>
              </button>
            </div>
          )}
        </motion.div>
      ) : (
        <motion.div
          layout={!prefersReducedMotion}
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5"
        >
          <AnimatePresence mode="popLayout" initial={false}>
            {filteredClips.map((clip) => {
              const isSelected = validSelectedIds.includes(clip.id);
              const engagementScore = clip.scores?.engagement ?? 0;
              return (
                <motion.article
                  key={clip.id}
                  layout={!prefersReducedMotion}
                  initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, scale: 0.97 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.96 }}
                  transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                  className={`flex flex-col overflow-hidden rounded-xl border bg-white transition-all duration-200 hover:-translate-y-0.5 hover:shadow-[0_10px_24px_rgba(20,20,19,0.06)] ${
                    isSelected ? 'border-[#EA580C] ring-1 ring-[#EA580C]/25' : 'border-[#E6E3DD]'
                  }`}
                >
                  <div className="relative aspect-[4/5] w-full overflow-hidden bg-[#141413]">
                    <img
                      src={clip.thumbnailUrl}
                      alt={clip.title}
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover transition-transform duration-300 ease-out hover:scale-[1.02]"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/15 to-black/25 pointer-events-none" />

                    <button
                      type="button"
                      onClick={() => toggleSelect(clip.id)}
                      aria-pressed={isSelected}
                      aria-label={`Select ${clip.title} for batch scheduling`}
                      className={`absolute top-3 left-3 flex h-6 w-6 items-center justify-center rounded-md border transition-colors ${
                        isSelected
                          ? 'border-[#EA580C] bg-[#EA580C] text-white'
                          : 'border-white/70 bg-black/35 text-transparent hover:bg-black/55'
                      }`}
                    >
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>

                    <div className="absolute top-3 right-3 rounded-md bg-black/70 px-2 py-1 font-mono text-xs font-semibold tabular-nums text-white">
                      {clip.totalScore}/100
                    </div>

                    <div className="absolute inset-x-3.5 bottom-3 flex items-end justify-between text-xs text-white">
                      <span className="font-mono tabular-nums">{clip.aspectRatio}</span>
                      <span className="font-mono tabular-nums">
                        {formatTimecode(clip.durationSec)}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-1 flex-col justify-between p-4 gap-3">
                    <div className="space-y-1.5">
                      <h2 className="text-sm font-semibold leading-snug text-[#141413] line-clamp-2">
                        {clip.title}
                      </h2>
                      {clip.description && (
                        <p className="text-[11px] leading-relaxed text-[#6B6862] line-clamp-2">
                          {clip.description}
                        </p>
                      )}
                      {clip.tags.length > 0 && (
                        <p className="font-mono text-[10px] text-[#8C877F] truncate">
                          {clip.tags
                            .slice(0, 4)
                            .map((t) => `#${t}`)
                            .join(' ')}
                          {clip.tags.length > 4 ? ` +${clip.tags.length - 4}` : ''}
                        </p>
                      )}
                      <p className="text-[11px] text-[#8C877F] tabular-nums">
                        {clip.editIntensity} edit · Eng {engagementScore}/25 · {clip.words.length}{' '}
                        words
                        {publishedClipIds.has(clip.id) ? (
                          <>
                            {' · '}
                            <span className="font-medium text-[#16A34A]">Published</span>
                          </>
                        ) : null}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 border-t border-[#EFECE7] pt-3">
                      <button
                        type="button"
                        onClick={() => onOpenInStudio(clip.id)}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#E6E3DD] bg-[#FAF9F7] px-3 py-2 text-xs font-medium text-[#141413] hover:bg-[#F4F2EE] transition-colors whitespace-nowrap"
                      >
                        <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Studio</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onScheduleClips([clip.id])}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#141413] px-3 py-2 text-xs font-medium text-white hover:bg-[#2B2A28] transition-colors whitespace-nowrap"
                      >
                        <CalendarPlus className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Schedule</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedIds((prev) => prev.filter((id) => id !== clip.id));
                          onDeleteClips([clip.id]);
                        }}
                        aria-label={`Delete clip ${clip.title}`}
                        title="Delete clip"
                        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#E6E3DD] bg-white text-[#6B6862] hover:border-[#DC2626]/40 hover:bg-[#FEF2F2] hover:text-[#B91C1C] transition-colors"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                </motion.article>
              );
            })}
          </AnimatePresence>
        </motion.div>
      )}
    </div>
  );
}

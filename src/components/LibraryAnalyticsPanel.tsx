import { useMemo, useState } from 'react';
import { BarChart3, CalendarClock, SlidersHorizontal, TrendingUp, X } from 'lucide-react';
import type { HighlightClip, ScheduledPost, SocialPlatform } from '../types';
import {
  buildPublishedClipAnalytics,
  formatCompactMetric,
  PLATFORM_DISPLAY_LABEL,
  summarizeClipAnalytics,
  type AnalyticsTimeframe,
} from '../utils/clipAnalytics';
import { formatTimecode } from '../utils/clipEngine';

interface LibraryAnalyticsPanelProps {
  posts: ScheduledPost[];
  clips: HighlightClip[];
  onOpenInStudio: (clipId: string) => void;
  onGoToScheduler?: () => void;
  onClose: () => void;
}

const TIMEFRAMES: Array<{ id: AnalyticsTimeframe; label: string }> = [
  { id: '7d', label: '7D' },
  { id: '14d', label: '14D' },
  { id: '30d', label: '30D' },
];

function MiniSparkline({ points }: { points: number[] }) {
  if (points.length < 2) return null;
  const max = Math.max(...points, 1);
  const min = Math.min(...points, 0);
  const span = Math.max(1, max - min);
  const width = 56;
  const height = 18;
  const coords = points
    .map((val, idx) => {
      const x = (idx / (points.length - 1)) * width;
      const y = height - ((val - min) / span) * (height - 4) - 2;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className="shrink-0 overflow-visible"
      aria-hidden="true"
    >
      <polyline
        fill="none"
        stroke="#EA580C"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={coords}
      />
    </svg>
  );
}

export function LibraryAnalyticsPanel({
  posts,
  clips,
  onOpenInStudio,
  onGoToScheduler,
  onClose,
}: LibraryAnalyticsPanelProps) {
  const [timeframe, setTimeframe] = useState<AnalyticsTimeframe>('7d');
  const [platformFilter, setPlatformFilter] = useState<SocialPlatform | 'all'>('all');

  const rows = useMemo(
    () =>
      buildPublishedClipAnalytics(posts, clips, {
        platformFilter,
        timeframe,
      }),
    [posts, clips, platformFilter, timeframe]
  );

  const summary = useMemo(() => summarizeClipAnalytics(rows), [rows]);
  const totalPublishedAllPlatforms = useMemo(
    () => posts.filter((p) => p.status === 'published').length,
    [posts]
  );

  return (
    <section
      aria-label="Published clip analytics"
      className="rounded-xl border border-[#E6E3DD] bg-white overflow-hidden"
    >
      {/* Panel Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#E6E3DD] px-5 py-4">
        <div className="space-y-0.5 min-w-0">
          <div className="flex items-center gap-2">
            <BarChart3 className="h-4 w-4 text-[#EA580C] shrink-0" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-[#141413]">
              Published clip analytics
            </h2>
          </div>
          <p className="text-xs text-[#6B6862]">
            Simulated engagement preview for published clips · Modeled from hook & retention scores
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <div
            role="group"
            aria-label="Analytics timeframe"
            className="inline-flex items-center rounded-lg border border-[#E6E3DD] bg-[#FAF9F7] p-0.5"
          >
            {TIMEFRAMES.map((tf) => {
              const active = timeframe === tf.id;
              return (
                <button
                  key={tf.id}
                  type="button"
                  onClick={() => setTimeframe(tf.id)}
                  aria-pressed={active}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    active
                      ? 'bg-[#141413] text-white'
                      : 'text-[#6B6862] hover:text-[#141413]'
                  }`}
                >
                  {tf.label}
                </button>
              );
            })}
          </div>

          <select
            aria-label="Filter analytics by platform"
            value={platformFilter}
            onChange={(e) => setPlatformFilter(e.target.value as SocialPlatform | 'all')}
            className="rounded-lg border border-[#E6E3DD] bg-white px-2.5 py-1.5 text-xs font-medium text-[#141413] focus:border-[#141413] focus:outline-none"
          >
            <option value="all">All platforms</option>
            <option value="youtube">YouTube Shorts</option>
            <option value="tiktok">TikTok</option>
            <option value="instagram">Instagram Reels</option>
            <option value="x">X</option>
          </select>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close analytics panel"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#E6E3DD] bg-white text-[#6B6862] hover:bg-[#FAF9F7] hover:text-[#141413] transition-colors"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Hairline-divided KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 divide-x divide-[#EFECE7] border-b border-[#E6E3DD] bg-[#FAF9F7]/65">
        <div className="px-5 py-3.5 space-y-1">
          <p className="text-[11px] font-medium text-[#6B6862]">Published clips</p>
          <p className="font-mono text-xl font-semibold tabular-nums text-[#141413]">
            {summary.publishedCount}
          </p>
        </div>
        <div className="px-5 py-3.5 space-y-1">
          <p className="text-[11px] font-medium text-[#6B6862]">Estimated reach</p>
          <p className="font-mono text-xl font-semibold tabular-nums text-[#141413]">
            {formatCompactMetric(summary.totalEstimatedReach)}
          </p>
        </div>
        <div className="px-5 py-3.5 space-y-1">
          <p className="text-[11px] font-medium text-[#6B6862]">Avg. completion rate</p>
          <p className="font-mono text-xl font-semibold tabular-nums text-[#141413]">
            {summary.publishedCount > 0 ? `${summary.avgCompletionRatePct.toFixed(1)}%` : '—'}
          </p>
        </div>
        <div className="px-5 py-3.5 space-y-1">
          <p className="text-[11px] font-medium text-[#6B6862]">Total share count</p>
          <p className="font-mono text-xl font-semibold tabular-nums text-[#141413]">
            {formatCompactMetric(summary.totalShareCount)}
          </p>
        </div>
      </div>

      {/* Per-Clip Performance Table or Empty State */}
      {rows.length === 0 ? (
        <div className="px-6 py-12 text-center space-y-3">
          <p className="text-sm font-medium text-[#141413]">
            {totalPublishedAllPlatforms === 0
              ? 'No published clips to track yet'
              : `No published clips on ${PLATFORM_DISPLAY_LABEL[platformFilter as SocialPlatform]}`}
          </p>
          <p className="text-xs text-[#6B6862] max-w-md mx-auto">
            {totalPublishedAllPlatforms === 0
              ? 'Publish a scheduled clip from the Scheduler to see simulated Estimated Reach, Completion Rate, and Share Count here.'
              : 'Switch back to All platforms to compare engagement metrics across every published clip.'}
          </p>
          <div className="pt-1">
            {totalPublishedAllPlatforms === 0 && onGoToScheduler ? (
              <button
                type="button"
                onClick={onGoToScheduler}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#141413] px-4 py-2 text-xs font-medium text-white hover:bg-[#2B2A28] transition-colors"
              >
                <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Open Scheduler</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setPlatformFilter('all')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#E6E3DD] bg-white px-3.5 py-2 text-xs font-medium text-[#141413] hover:bg-[#F4F2EE] transition-colors"
              >
                <span>Show all platforms</span>
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-[#EFECE7] text-[11px] font-medium text-[#6B6862]">
                <th scope="col" className="px-5 py-2.5">
                  Published Clip
                </th>
                <th scope="col" className="px-4 py-2.5 text-right">
                  Estimated Reach
                </th>
                <th scope="col" className="px-4 py-2.5 text-right">
                  Completion Rate
                </th>
                <th scope="col" className="px-4 py-2.5 text-right">
                  Share Count
                </th>
                <th scope="col" className="px-5 py-2.5 text-right">
                  Action
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFECE7] text-xs">
              {rows.map((row) => (
                <tr
                  key={row.postId}
                  className="hover:bg-[#FAF9F7] transition-colors"
                >
                  <td className="px-5 py-3">
                    <div className="flex items-center gap-3 min-w-[240px]">
                      <img
                        src={row.clipThumbnail}
                        alt={row.clipTitle}
                        className="h-11 w-9 shrink-0 rounded-md object-cover bg-[#141413]"
                        referrerPolicy="no-referrer"
                      />
                      <div className="min-w-0 space-y-0.5">
                        <p className="font-medium text-[#141413] truncate max-w-[320px]">
                          {row.clipTitle}
                        </p>
                        <p className="text-[11px] text-[#6B6862] truncate">
                          {row.platforms.map((p) => PLATFORM_DISPLAY_LABEL[p]).join(' · ')}
                          <span aria-hidden="true"> · </span>
                          <span className="font-mono tabular-nums">{row.publishedDate}</span>
                          <span aria-hidden="true"> · </span>
                          <span className="font-mono tabular-nums">
                            {formatTimecode(row.clipDurationSec)}
                          </span>
                        </p>
                      </div>
                    </div>
                  </td>

                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex items-center justify-end gap-3">
                      <MiniSparkline points={row.dailyCurve} />
                      <div className="text-right">
                        <p className="font-mono font-semibold tabular-nums text-[#141413]">
                          {formatCompactMetric(row.estimatedReach)}
                        </p>
                        <p className="inline-flex items-center justify-end gap-0.5 font-mono text-[10px] tabular-nums text-[#16A34A]">
                          <TrendingUp className="h-2.5 w-2.5" aria-hidden="true" />
                          <span>+{row.reachTrendPct}%</span>
                        </p>
                      </div>
                    </div>
                  </td>

                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex flex-col items-end gap-1 min-w-[116px]">
                      <div className="flex items-baseline gap-1.5">
                        <span className="font-mono font-semibold tabular-nums text-[#141413]">
                          {row.completionRatePct.toFixed(1)}%
                        </span>
                        <span className="font-mono text-[10px] tabular-nums text-[#8C877F]">
                          {row.avgWatchSec.toFixed(1)}s avg
                        </span>
                      </div>
                      <div className="h-1.5 w-24 overflow-hidden rounded-full bg-[#EFECE7]">
                        <div
                          className="h-full rounded-full bg-[#141413]"
                          style={{ width: `${Math.min(100, row.completionRatePct)}%` }}
                        />
                      </div>
                    </div>
                  </td>

                  <td className="px-4 py-3 text-right">
                    <p className="font-mono font-semibold tabular-nums text-[#141413]">
                      {formatCompactMetric(row.shareCount)}
                    </p>
                    <p className="font-mono text-[10px] tabular-nums text-[#8C877F]">
                      {((row.shareCount / Math.max(1, row.estimatedReach)) * 100).toFixed(1)}% share rate
                    </p>
                  </td>

                  <td className="px-5 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => onOpenInStudio(row.clipId)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#E6E3DD] bg-white px-2.5 py-1.5 text-[11px] font-medium text-[#141413] hover:bg-[#F4F2EE] transition-colors whitespace-nowrap"
                    >
                      <SlidersHorizontal className="h-3 w-3" aria-hidden="true" />
                      <span>Studio</span>
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

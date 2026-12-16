import { useMemo, useState } from 'react';
import {
  Calendar,
  CalendarPlus,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  FileEdit,
  List,
  Plus,
  Send,
  Trash2,
} from 'lucide-react';
import type { ScheduledPost, ScheduleStatus, SocialPlatform } from '../types';
import {
  filterScheduledPosts,
  formatTimecode,
  getWeekDates,
  groupPostsByDate,
  isValidIsoDate,
} from '../utils/clipEngine';

interface SchedulerViewProps {
  posts: ScheduledPost[];
  onOpenScheduleModal: (clipId?: string, presetDate?: string, editPost?: ScheduledPost) => void;
  onPublishNow: (postId: string) => void;
  onDeletePost: (postId: string) => void;
}

const PLATFORM_LABELS: Record<SocialPlatform, string> = {
  youtube: 'YouTube Shorts',
  tiktok: 'TikTok',
  instagram: 'Instagram Reels',
  x: 'X',
};

const PLATFORM_SHORT: Record<SocialPlatform, string> = {
  youtube: 'YT',
  tiktok: 'TT',
  instagram: 'IG',
  x: 'X',
};

export function SchedulerView({
  posts,
  onOpenScheduleModal,
  onPublishNow,
  onDeletePost,
}: SchedulerViewProps) {
  const [viewMode, setViewMode] = useState<'calendar' | 'queue'>('calendar');
  const [platformFilter, setPlatformFilter] = useState<SocialPlatform | 'all'>('all');
  const [statusFilter, setStatusFilter] = useState<ScheduleStatus | 'all'>('all');
  const [anchorDate, setAnchorDate] = useState<string>('2026-12-03');
  const [connectedChannels, setConnectedChannels] = useState<Record<SocialPlatform, boolean>>({
    youtube: true,
    tiktok: true,
    instagram: true,
    x: true,
  });

  const weekDays = useMemo(() => getWeekDates(anchorDate), [anchorDate]);
  const weekYearLabel = useMemo(() => {
    const startYear = weekDays[0]?.isoDate.slice(0, 4) ?? '2026';
    const endYear = weekDays[weekDays.length - 1]?.isoDate.slice(0, 4) ?? startYear;
    return startYear === endYear ? startYear : `${startYear} / ${endYear}`;
  }, [weekDays]);

  const filteredPosts = useMemo(
    () => filterScheduledPosts(posts, platformFilter, statusFilter),
    [posts, platformFilter, statusFilter]
  );

  const groupedByDate = useMemo(() => groupPostsByDate(filteredPosts), [filteredPosts]);

  const stats = useMemo(
    () => ({
      scheduled: posts.filter((p) => p.status === 'scheduled').length,
      published: posts.filter((p) => p.status === 'published').length,
      drafts: posts.filter((p) => p.status === 'draft').length,
      connected: Object.values(connectedChannels).filter(Boolean).length,
    }),
    [posts, connectedChannels]
  );

  const shiftWeek = (deltaDays: number) => {
    const safeAnchor = isValidIsoDate(anchorDate) ? anchorDate : '2026-12-03';
    const d = new Date(`${safeAnchor}T12:00:00`);
    d.setDate(d.getDate() + deltaDays);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    setAnchorDate(`${yyyy}-${mm}-${dd}`);
  };

  const toggleChannel = (platform: SocialPlatform) => {
    setConnectedChannels((prev) => ({ ...prev, [platform]: !prev[platform] }));
  };

  return (
    <div className="mx-auto max-w-[1240px] px-6 py-8 space-y-7">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#E6E3DD] pb-5">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-[#141413]">
            Multi-platform scheduler
          </h1>
          <p className="text-sm text-[#6B6862]">
            Plan and publish vertical highlights across YouTube Shorts, TikTok, Instagram Reels, and
            X from one calendar.
          </p>
        </div>

        <button
          type="button"
          onClick={() => onOpenScheduleModal(undefined, anchorDate)}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#141413] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#2B2A28] transition-colors whitespace-nowrap shrink-0"
        >
          <CalendarPlus className="h-4 w-4" aria-hidden="true" />
          <span>Schedule clip</span>
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 rounded-xl border border-[#E6E3DD] bg-white divide-y lg:divide-y-0 lg:divide-x divide-[#EFECE7]">
        <div className="px-5 py-4">
          <p className="text-xs text-[#6B6862]">Scheduled posts</p>
          <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#141413]">
            {stats.scheduled}
          </p>
        </div>
        <div className="px-5 py-4">
          <p className="text-xs text-[#6B6862]">Published</p>
          <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#16A34A]">
            {stats.published}
          </p>
        </div>
        <div className="px-5 py-4">
          <p className="text-xs text-[#6B6862]">Drafts</p>
          <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#D97706]">
            {stats.drafts}
          </p>
        </div>
        <div className="px-5 py-4">
          <p className="text-xs text-[#6B6862]">Active channels</p>
          <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#141413]">
            {stats.connected}
            <span className="text-sm font-normal text-[#8C877F]">/4</span>
          </p>
        </div>
      </div>

      {/* Controls Bar: Platform Filter, Status Filter, View Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div
            role="group"
            aria-label="Filter by platform"
            className="flex flex-wrap items-center gap-1 rounded-lg bg-[#EFECE7] p-1"
          >
            {(['all', 'youtube', 'tiktok', 'instagram', 'x'] as const).map((plat) => (
              <button
                key={plat}
                type="button"
                aria-pressed={platformFilter === plat}
                onClick={() => setPlatformFilter(plat)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  platformFilter === plat
                    ? 'bg-white text-[#141413] shadow-xs'
                    : 'text-[#6B6862] hover:text-[#141413]'
                }`}
              >
                {plat === 'all' ? 'All platforms' : PLATFORM_LABELS[plat]}
              </button>
            ))}
          </div>

          <select
            aria-label="Filter by post status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as ScheduleStatus | 'all')}
            className="rounded-lg border border-[#E6E3DD] bg-white px-3 py-2 text-xs font-medium text-[#141413] focus:border-[#141413] focus:outline-none"
          >
            <option value="all">All statuses</option>
            <option value="scheduled">Scheduled</option>
            <option value="published">Published</option>
            <option value="draft">Draft</option>
          </select>
        </div>

        <div
          role="group"
          aria-label="Schedule display mode"
          className="inline-flex items-center rounded-lg bg-[#EFECE7] p-1"
        >
          <button
            type="button"
            aria-pressed={viewMode === 'calendar'}
            onClick={() => setViewMode('calendar')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              viewMode === 'calendar'
                ? 'bg-white text-[#141413] shadow-xs'
                : 'text-[#6B6862] hover:text-[#141413]'
            }`}
          >
            <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Week calendar</span>
          </button>
          <button
            type="button"
            aria-pressed={viewMode === 'queue'}
            onClick={() => setViewMode('queue')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              viewMode === 'queue'
                ? 'bg-white text-[#141413] shadow-xs'
                : 'text-[#6B6862] hover:text-[#141413]'
            }`}
          >
            <List className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Queue list</span>
          </button>
        </div>
      </div>

      {/* Week Calendar View */}
      {viewMode === 'calendar' && (
        <section
          aria-label="Weekly publishing calendar"
          className="rounded-xl border border-[#E6E3DD] bg-white overflow-hidden"
        >
          <div className="flex items-center justify-between border-b border-[#EFECE7] px-5 py-3.5">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold text-[#141413]">
                {weekDays[0].monthShort} {weekDays[0].dayNumber} – {weekDays[6].monthShort}{' '}
                {weekDays[6].dayNumber}, {weekYearLabel}
              </h2>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => shiftWeek(-7)}
                aria-label="Previous week"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#E6E3DD] bg-white text-[#141413] hover:bg-[#FAF9F7]"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => setAnchorDate('2026-12-03')}
                className="rounded-lg border border-[#E6E3DD] bg-white px-3 py-1.5 text-xs font-medium text-[#141413] hover:bg-[#FAF9F7] whitespace-nowrap"
              >
                This week
              </button>
              <button
                type="button"
                onClick={() => shiftWeek(7)}
                aria-label="Next week"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#E6E3DD] bg-white text-[#141413] hover:bg-[#FAF9F7]"
              >
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-7 divide-y md:divide-y-0 md:divide-x divide-[#EFECE7]">
            {weekDays.map((day) => {
              const dayPosts = groupedByDate[day.isoDate] ?? [];
              const isToday = day.isoDate === '2026-12-03';
              return (
                <div key={day.isoDate} className="min-h-[220px] flex flex-col p-3 bg-white">
                  <div className="flex items-center justify-between pb-2.5 mb-2 border-b border-[#F4F2EE]">
                    <div className="flex items-baseline gap-1.5">
                      <span className="text-xs font-medium text-[#6B6862]">{day.dayShort}</span>
                      <span
                        className={`font-mono text-sm font-bold tabular-nums ${
                          isToday ? 'text-[#EA580C]' : 'text-[#141413]'
                        }`}
                      >
                        {day.dayNumber}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onOpenScheduleModal(undefined, day.isoDate)}
                      aria-label={`Schedule clip on ${day.dayShort} ${day.monthShort} ${day.dayNumber}`}
                      className="inline-flex h-6 w-6 items-center justify-center rounded text-[#8C877F] hover:bg-[#F4F2EE] hover:text-[#141413]"
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>

                  <div className="flex-1 space-y-2">
                    {dayPosts.map((post) => (
                      <article
                        key={post.id}
                        className="rounded-lg border border-[#E6E3DD] bg-[#FAF9F7] p-2.5 space-y-2 hover:border-[#141413] transition-colors"
                      >
                        <div className="flex items-center justify-between gap-1 text-[11px]">
                          <span className="font-mono font-semibold tabular-nums text-[#141413]">
                            {post.scheduledTime}
                          </span>
                          <span
                            className={`text-[10px] font-medium capitalize ${
                              post.status === 'published'
                                ? 'text-[#16A34A]'
                                : post.status === 'draft'
                                  ? 'text-[#D97706]'
                                  : 'text-[#6B6862]'
                            }`}
                          >
                            {post.status}
                          </span>
                        </div>

                        <button
                          type="button"
                          onClick={() => onOpenScheduleModal(post.clipId, post.scheduledDate, post)}
                          className="block w-full text-left space-y-1.5"
                        >
                          <div className="flex items-start gap-2">
                            <img
                              src={post.clipThumbnail}
                              alt={post.clipTitle}
                              loading="lazy"
                              decoding="async"
                              referrerPolicy="no-referrer"
                              className="h-10 w-7 shrink-0 rounded object-cover bg-[#141413]"
                            />
                            <p className="text-[11px] font-medium leading-snug text-[#141413] line-clamp-2">
                              {post.clipTitle}
                            </p>
                          </div>
                        </button>

                        <div className="flex items-center justify-between border-t border-[#EFECE7] pt-1.5 text-[10px] text-[#6B6862]">
                          <span className="font-mono font-medium">
                            {post.platforms.map((p) => PLATFORM_SHORT[p]).join(' · ')}
                          </span>
                          {post.status !== 'published' && (
                            <button
                              type="button"
                              onClick={() => onPublishNow(post.id)}
                              className="font-medium text-[#141413] hover:text-[#EA580C]"
                            >
                              Post now
                            </button>
                          )}
                        </div>
                      </article>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Queue List View */}
      {viewMode === 'queue' && (
        <section
          aria-label="Scheduled publishing queue"
          className="rounded-xl border border-[#E6E3DD] bg-white overflow-hidden"
        >
          {filteredPosts.length === 0 ? (
            <div className="px-6 py-14 text-center space-y-3">
              <p className="text-sm font-medium text-[#141413]">
                No scheduled posts match your filters
              </p>
              <button
                type="button"
                onClick={() => onOpenScheduleModal(undefined, anchorDate)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#141413] px-4 py-2 text-xs font-medium text-white hover:bg-[#2B2A28]"
              >
                <CalendarPlus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Schedule a clip</span>
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#EFECE7] bg-[#FAF9F7] text-[11px] font-medium text-[#6B6862]">
                    <th className="py-2.5 pl-5 pr-3">Clip & caption</th>
                    <th className="py-2.5 px-3">Platforms</th>
                    <th className="py-2.5 px-3">Scheduled for</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 pl-3 pr-5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFECE7] text-xs">
                  {filteredPosts.map((post) => (
                    <tr key={post.id} className="hover:bg-[#FAF9F7]/70 transition-colors">
                      <td className="py-3.5 pl-5 pr-3 max-w-[380px]">
                        <div className="flex items-start gap-3">
                          <img
                            src={post.clipThumbnail}
                            alt={post.clipTitle}
                            loading="lazy"
                            decoding="async"
                            referrerPolicy="no-referrer"
                            className="h-12 w-8 shrink-0 rounded object-cover bg-[#141413]"
                          />
                          <div className="min-w-0">
                            <p className="font-medium text-[#141413] truncate">
                              {post.clipTitle}
                            </p>
                            <p className="mt-0.5 text-[11px] text-[#6B6862] line-clamp-1">
                              {post.caption}
                            </p>
                            <p className="mt-0.5 font-mono text-[10px] text-[#8C877F] tabular-nums">
                              {formatTimecode(post.clipDurationSec)} ·{' '}
                              {post.hashtags.map((h) => `#${h}`).join(' ')}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="py-3.5 px-3 text-[#141413] whitespace-nowrap">
                        {post.platforms.map((p) => PLATFORM_LABELS[p]).join(' · ')}
                      </td>
                      <td className="py-3.5 px-3 font-mono tabular-nums text-[#141413] whitespace-nowrap">
                        {post.scheduledDate} · {post.scheduledTime}
                      </td>
                      <td className="py-3.5 px-3 whitespace-nowrap">
                        {post.status === 'published' && (
                          <span className="inline-flex items-center gap-1.5 font-medium text-[#16A34A]">
                            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Published</span>
                          </span>
                        )}
                        {post.status === 'scheduled' && (
                          <span className="inline-flex items-center gap-1.5 font-medium text-[#141413]">
                            <Clock className="h-3.5 w-3.5 text-[#EA580C]" aria-hidden="true" />
                            <span>Scheduled</span>
                          </span>
                        )}
                        {post.status === 'draft' && (
                          <span className="inline-flex items-center gap-1.5 font-medium text-[#D97706]">
                            <FileEdit className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Draft</span>
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 pl-3 pr-5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2.5">
                          {post.status !== 'published' && (
                            <button
                              type="button"
                              onClick={() => onPublishNow(post.id)}
                              className="inline-flex items-center gap-1 font-medium text-[#141413] hover:text-[#EA580C]"
                            >
                              <Send className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Publish now</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              onOpenScheduleModal(post.clipId, post.scheduledDate, post)
                            }
                            className="font-medium text-[#6B6862] hover:text-[#141413]"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeletePost(post.id)}
                            aria-label={`Delete scheduled post ${post.clipTitle}`}
                            className="inline-flex h-7 w-7 items-center justify-center rounded text-[#8C877F] hover:bg-[#F4F2EE] hover:text-[#DC2626]"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Connected Publishing Channels */}
      <section aria-labelledby="channels-heading" className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 id="channels-heading" className="text-sm font-semibold text-[#141413]">
            Publishing destinations
          </h2>
          <span className="text-xs text-[#6B6862]">
            Toggle active destinations included in default cross-posting
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {(
            [
              ['youtube', 'YouTube Shorts', '@CutlineStudio · 9:16 H.264'],
              ['tiktok', 'TikTok', '@cutline.clips · Direct draft & post'],
              ['instagram', 'Instagram Reels', '@cutline.studio · 1080p vertical'],
              ['x', 'X (Twitter)', '@cutline_hq · Native video'],
            ] as Array<[SocialPlatform, string, string]>
          ).map(([id, name, handle]) => {
            const active = connectedChannels[id];
            return (
              <div
                key={id}
                className="flex items-center justify-between rounded-xl border border-[#E6E3DD] bg-white px-4 py-3.5"
              >
                <div className="min-w-0 pr-3">
                  <p className="text-xs font-semibold text-[#141413] truncate">{name}</p>
                  <p className="mt-0.5 text-[11px] text-[#6B6862] truncate">{handle}</p>
                </div>
                <button
                  type="button"
                  aria-pressed={active}
                  onClick={() => toggleChannel(id)}
                  className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'border-[#16A34A]/30 bg-[#F0FDF4] text-[#15803D]'
                      : 'border-[#E6E3DD] bg-[#FAF9F7] text-[#6B6862] hover:text-[#141413]'
                  }`}
                >
                  {active ? 'Enabled' : 'Paused'}
                </button>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}

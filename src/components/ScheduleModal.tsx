import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Loader2, Sparkles, X } from 'lucide-react';
import type { HighlightClip, ScheduledPost, ScheduleStatus, SocialPlatform } from '../types';
import { generateSocialCopyWithAI } from '../services/aiClient';
import { isValidIsoDate, isValidTime24 } from '../utils/clipEngine';
import { normalizeHashtags } from '../utils/viralMetadata';

interface ScheduleModalProps {
  open: boolean;
  clips: HighlightClip[];
  initialClipIds: string[];
  initialDate?: string;
  editingPost?: ScheduledPost | null;
  onClose: () => void;
  onSavePosts: (posts: ScheduledPost[], replacePostId?: string) => void;
}

const ALL_PLATFORMS: Array<{ id: SocialPlatform; label: string }> = [
  { id: 'youtube', label: 'YouTube Shorts' },
  { id: 'tiktok', label: 'TikTok' },
  { id: 'instagram', label: 'Instagram Reels' },
  { id: 'x', label: 'X' },
];

const QUICK_TIMES = ['09:00', '12:30', '18:00', '20:30'];

export function ScheduleModal({
  open,
  clips,
  initialClipIds,
  initialDate,
  editingPost,
  onClose,
  onSavePosts,
}: ScheduleModalProps) {
  const [selectedClipId, setSelectedClipId] = useState<string>('');
  const [selectedPlatforms, setSelectedPlatforms] = useState<SocialPlatform[]>([
    'youtube',
    'tiktok',
  ]);
  const [scheduledDate, setScheduledDate] = useState<string>('2026-12-04');
  const [scheduledTime, setScheduledTime] = useState<string>('18:00');
  const [caption, setCaption] = useState<string>('');
  const [hashtagsText, setHashtagsText] = useState<string>('');
  const [status, setStatus] = useState<ScheduleStatus>('scheduled');

  const [isGeneratingCopy, setIsGeneratingCopy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const isBulkMode = !editingPost && initialClipIds.length > 1;
  const latestClipsRef = useRef(clips);
  latestClipsRef.current = clips;
  const initialClipIdsKey = initialClipIds.join('|');

  useEffect(() => {
    if (!open) return;
    setFormError(null);

    if (editingPost) {
      setSelectedClipId(editingPost.clipId);
      setSelectedPlatforms(editingPost.platforms);
      setScheduledDate(
        isValidIsoDate(editingPost.scheduledDate) ? editingPost.scheduledDate : '2026-12-04'
      );
      setScheduledTime(isValidTime24(editingPost.scheduledTime) ? editingPost.scheduledTime : '18:00');
      setCaption(editingPost.caption);
      setHashtagsText(editingPost.hashtags.join(', '));
      setStatus(editingPost.status);
      return;
    }

    const availableClips = latestClipsRef.current;
    const firstClipId = initialClipIds[0] || availableClips[0]?.id || '';
    const found = availableClips.find((c) => c.id === firstClipId) ?? availableClips[0];
    setSelectedClipId(found?.id ?? '');
    setSelectedPlatforms(['youtube', 'tiktok']);
    setScheduledDate(initialDate && isValidIsoDate(initialDate) ? initialDate : '2026-12-04');
    setScheduledTime('18:00');
    setCaption(found ? found.description || `${found.hookTitle} — ${found.title}` : '');
    setHashtagsText(found ? found.tags.join(', ') : 'shorts, viral, fyp, reels, tiktok');
    setStatus('scheduled');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, editingPost?.id, initialClipIdsKey, initialDate]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const activeClip = useMemo(
    () => clips.find((c) => c.id === selectedClipId) ?? clips[0] ?? null,
    [clips, selectedClipId]
  );

  if (!open) return null;

  const togglePlatform = (plat: SocialPlatform) => {
    setFormError(null);
    setSelectedPlatforms((prev) =>
      prev.includes(plat) ? prev.filter((p) => p !== plat) : [...prev, plat]
    );
  };

  const handleGenerateCopy = async () => {
    if (!activeClip) return;
    setFormError(null);
    setIsGeneratingCopy(true);
    try {
      const transcriptText = activeClip.words.map((w) => w.text).join(' ');
      const result = await generateSocialCopyWithAI({
        clipTitle: activeClip.title,
        sourceTitle: activeClip.sourceTitle,
        hookTitle: activeClip.hookTitle,
        transcriptText,
        platforms: selectedPlatforms.length > 0 ? selectedPlatforms : ['youtube', 'tiktok'],
      });
      setCaption(result.caption);
      setHashtagsText(result.hashtags.join(', '));
    } catch (err: unknown) {
      setFormError(
        err instanceof Error ? err.message : 'Unable to generate platform copy.'
      );
    } finally {
      setIsGeneratingCopy(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (selectedPlatforms.length === 0) {
      setFormError('Select at least one destination platform.');
      return;
    }
    if (!isValidIsoDate(scheduledDate) || !isValidTime24(scheduledTime)) {
      setFormError('Enter a valid publish date (YYYY-MM-DD) and time (HH:MM).');
      return;
    }
    if (!caption.trim()) {
      setFormError('Add a post caption before scheduling.');
      return;
    }

    const hashtags = normalizeHashtags(hashtagsText, 12);

    if (isBulkMode) {
      const targetClips = clips.filter((c) => initialClipIds.includes(c.id));
      if (targetClips.length === 0) {
        setFormError('None of the selected clips are available to schedule.');
        return;
      }
      const baseDate = new Date(`${scheduledDate}T12:00:00`);
      const batchPosts: ScheduledPost[] = targetClips.map((clip, idx) => {
        const d = new Date(baseDate);
        d.setDate(baseDate.getDate() + idx);
        const yyyy = d.getFullYear();
        const mm = String(d.getMonth() + 1).padStart(2, '0');
        const dd = String(d.getDate()).padStart(2, '0');
        return {
          id: `post-${Date.now()}-${idx}`,
          clipId: clip.id,
          clipTitle: clip.title,
          clipThumbnail: clip.thumbnailUrl,
          clipDurationSec: clip.durationSec,
          platforms: [...selectedPlatforms],
          scheduledDate: `${yyyy}-${mm}-${dd}`,
          scheduledTime,
          caption:
            idx === 0
              ? caption.trim()
              : clip.description || `${clip.hookTitle} — ${clip.title}`,
          hashtags: hashtags.length > 0 ? hashtags : clip.tags.slice(0, 12),
          status,
          createdAt: new Date().toISOString(),
        };
      });
      onSavePosts(batchPosts);
      onClose();
      return;
    }

    if (!activeClip) {
      setFormError('Select a clip to schedule.');
      return;
    }

    const post: ScheduledPost = {
      id: editingPost ? editingPost.id : `post-${Date.now()}`,
      clipId: activeClip.id,
      clipTitle: activeClip.title,
      clipThumbnail: activeClip.thumbnailUrl,
      clipDurationSec: activeClip.durationSec,
      platforms: [...selectedPlatforms],
      scheduledDate,
      scheduledTime,
      caption: caption.trim(),
      hashtags,
      status,
      createdAt: editingPost ? editingPost.createdAt : new Date().toISOString(),
    };

    onSavePosts([post], editingPost?.id);
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="schedule-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#141413]/45 p-4 backdrop-blur-[1px]"
    >
      <div className="w-full max-w-[540px] max-h-[90vh] overflow-y-auto rounded-2xl border border-[#E6E3DD] bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-[#EFECE7] px-6 py-4">
          <h2
            id="schedule-modal-title"
            className="text-base font-semibold text-[#141413]"
          >
            {editingPost
              ? 'Edit scheduled post'
              : isBulkMode
                ? `Schedule ${initialClipIds.length} selected clips`
                : 'Schedule clip to social platforms'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close schedule modal"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#6B6862] hover:bg-[#F4F2EE] hover:text-[#141413]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="p-6 space-y-5">
          {/* Clip Picker (single mode) or Bulk Summary */}
          {isBulkMode ? (
            <div className="rounded-lg border border-[#E6E3DD] bg-[#FAF9F7] px-4 py-3 text-xs text-[#6B6862]">
              <strong className="font-semibold text-[#141413]">
                {initialClipIds.length} clips selected.
              </strong>{' '}
              Posts will be staggered automatically one day apart starting on the chosen date.
            </div>
          ) : (
            <div>
              <label
                htmlFor="schedule-clip-select"
                className="block text-xs font-medium text-[#141413] mb-1.5"
              >
                Highlight clip
              </label>
              <select
                id="schedule-clip-select"
                value={selectedClipId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setSelectedClipId(nextId);
                  const found = clips.find((c) => c.id === nextId);
                  if (found && !editingPost) {
                    setCaption(found.description || `${found.hookTitle} — ${found.title}`);
                    setHashtagsText(found.tags.join(', '));
                  }
                }}
                className="w-full rounded-lg border border-[#E6E3DD] bg-[#FAF9F7] px-3 py-2 text-sm text-[#141413] focus:border-[#141413] focus:bg-white focus:outline-none"
              >
                {clips.map((clip) => (
                  <option key={clip.id} value={clip.id}>
                    {clip.title} ({clip.totalScore}/100)
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Platforms Multi-Select */}
          <fieldset className="space-y-2">
            <legend className="text-xs font-medium text-[#141413]">
              Destination platforms
            </legend>
            <div className="grid grid-cols-2 gap-2">
              {ALL_PLATFORMS.map((plat) => {
                const checked = selectedPlatforms.includes(plat.id);
                return (
                  <button
                    key={plat.id}
                    type="button"
                    aria-pressed={checked}
                    onClick={() => togglePlatform(plat.id)}
                    className={`flex items-center justify-between rounded-lg border px-3.5 py-2.5 text-xs font-medium transition-colors ${
                      checked
                        ? 'border-[#141413] bg-[#141413] text-white'
                        : 'border-[#E6E3DD] bg-white text-[#141413] hover:bg-[#FAF9F7]'
                    }`}
                  >
                    <span>{plat.label}</span>
                    <span className="font-mono text-[10px]">
                      {checked ? 'Selected' : 'Add'}
                    </span>
                  </button>
                );
              })}
            </div>
          </fieldset>

          {/* Date & Time */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="schedule-date-input"
                className="block text-xs font-medium text-[#141413] mb-1.5"
              >
                Publish date
              </label>
              <input
                id="schedule-date-input"
                type="date"
                value={scheduledDate}
                onChange={(e) => setScheduledDate(e.target.value)}
                className="w-full rounded-lg border border-[#E6E3DD] bg-[#FAF9F7] px-3 py-2 font-mono text-xs text-[#141413] focus:border-[#141413] focus:bg-white focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="schedule-time-input"
                className="block text-xs font-medium text-[#141413] mb-1.5"
              >
                Publish time
              </label>
              <input
                id="schedule-time-input"
                type="time"
                value={scheduledTime}
                onChange={(e) => setScheduledTime(e.target.value)}
                className="w-full rounded-lg border border-[#E6E3DD] bg-[#FAF9F7] px-3 py-2 font-mono text-xs text-[#141413] focus:border-[#141413] focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-[#6B6862] mr-1">Peak slots:</span>
            {QUICK_TIMES.map((slot) => (
              <button
                key={slot}
                type="button"
                onClick={() => setScheduledTime(slot)}
                className={`rounded-md border px-2 py-1 font-mono text-[11px] tabular-nums transition-colors ${
                  scheduledTime === slot
                    ? 'border-[#141413] bg-[#F4F2EE] text-[#141413] font-medium'
                    : 'border-[#E6E3DD] text-[#6B6862] hover:text-[#141413]'
                }`}
              >
                {slot}
              </button>
            ))}
          </div>

          {/* Caption + AI Copy Generator */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label
                htmlFor="schedule-caption-textarea"
                className="text-xs font-medium text-[#141413]"
              >
                Post caption
              </label>
              <button
                type="button"
                disabled={isGeneratingCopy || !activeClip}
                onClick={handleGenerateCopy}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#EA580C] hover:text-[#C2410C] disabled:opacity-50"
              >
                {isGeneratingCopy ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>Write viral copy &amp; tags</span>
              </button>
            </div>
            <textarea
              id="schedule-caption-textarea"
              rows={3}
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              placeholder="Write a hook-driven caption for Shorts, TikTok, and Reels..."
              className="w-full rounded-lg border border-[#E6E3DD] bg-[#FAF9F7] px-3.5 py-2.5 text-xs text-[#141413] focus:border-[#141413] focus:bg-white focus:outline-none resize-y"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="schedule-hashtags-input"
                className="block text-xs font-medium text-[#141413] mb-1.5"
              >
                Hashtags (comma separated)
              </label>
              <input
                id="schedule-hashtags-input"
                type="text"
                value={hashtagsText}
                onChange={(e) => setHashtagsText(e.target.value)}
                placeholder="podcasting, shorts, creators"
                className="w-full rounded-lg border border-[#E6E3DD] bg-[#FAF9F7] px-3 py-2 text-xs text-[#141413] focus:border-[#141413] focus:bg-white focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="schedule-status-select"
                className="block text-xs font-medium text-[#141413] mb-1.5"
              >
                Queue status
              </label>
              <select
                id="schedule-status-select"
                value={status}
                onChange={(e) => setStatus(e.target.value as ScheduleStatus)}
                className="w-full rounded-lg border border-[#E6E3DD] bg-[#FAF9F7] px-3 py-2 text-xs font-medium text-[#141413] focus:border-[#141413] focus:bg-white focus:outline-none"
              >
                <option value="scheduled">Scheduled (auto-publish)</option>
                <option value="draft">Save as draft</option>
              </select>
            </div>
          </div>

          {formError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-[#DC2626]/25 bg-[#FEF2F2] px-3.5 py-2.5 text-xs text-[#991B1B]"
            >
              <AlertCircle className="h-4 w-4 shrink-0 text-[#DC2626]" aria-hidden="true" />
              <span>{formError}</span>
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 border-t border-[#EFECE7] pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-[#E6E3DD] bg-white px-4 py-2 text-xs font-medium text-[#141413] hover:bg-[#FAF9F7]"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-lg bg-[#141413] px-5 py-2 text-xs font-medium text-white hover:bg-[#2B2A28]"
            >
              {editingPost
                ? 'Save changes'
                : isBulkMode
                  ? `Schedule ${initialClipIds.length} clips`
                  : 'Confirm schedule'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

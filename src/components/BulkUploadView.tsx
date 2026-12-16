import { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  FolderUp,
  Link2,
  Loader2,
  Play,
  RotateCw,
  Search,
  Trash2,
} from 'lucide-react';
import type {
  BulkItemStatus,
  BulkQueueItem,
  CaptionStyleId,
  EditIntensity,
  HighlightClip,
  SourceProject,
} from '../types';
import { analyzeVideoWithAI } from '../services/aiClient';
import { formatDurationLabel, formatFileSize, parseBulkUrls } from '../utils/clipEngine';
import { extractVideoKeyframes } from '../utils/videoFrameExtractor';
import { loadPreferredAutoSfxEnabled } from '../utils/soundEffectsEngine';
import { mapWithConcurrency } from '../utils/perfUtils';
import {
  getCaptionStyleLabel,
  groupCaptionStylesByCategory,
} from '../utils/captionStyles';

const CAPTION_STYLE_GROUPS = groupCaptionStylesByCategory();

interface BulkUploadViewProps {
  queue: BulkQueueItem[];
  onAddItems: (items: BulkQueueItem[]) => void;
  onUpdateItem: (id: string, updater: (item: BulkQueueItem) => BulkQueueItem) => void;
  onRemoveItem: (id: string) => void;
  onBatchItemCompleted: (
    queueItemId: string,
    project: SourceProject,
    clips: HighlightClip[]
  ) => void;
  onOpenClipInStudio: (clipId: string) => void;
}

export function BulkUploadView({
  queue,
  onAddItems,
  onUpdateItem,
  onRemoveItem,
  onBatchItemCompleted,
  onOpenClipInStudio,
}: BulkUploadViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [bulkUrlText, setBulkUrlText] = useState('');
  const [urlError, setUrlError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  // Shared batch defaults for newly queued videos
  const [targetClips, setTargetClips] = useState<number>(10);
  const [editIntensity, setEditIntensity] = useState<EditIntensity>('Bold');
  const [captionStyle, setCaptionStyle] = useState<CaptionStyleId>('bold-pop');

  // Table filter & search
  const [statusFilter, setStatusFilter] = useState<BulkItemStatus | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [isProcessingBatch, setIsProcessingBatch] = useState(false);
  const [batchFeedback, setBatchFeedback] = useState<string | null>(null);

  const handleFilesSelected = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    const newItems: BulkQueueItem[] = [];
    const failedNames: string[] = [];

    for (let i = 0; i < files.length; i += 1) {
      const file = files[i];
      const videoObjectUrl = URL.createObjectURL(file);
      try {
        const extracted = await extractVideoKeyframes(file, 3);
        newItems.push({
          id: `bulk-file-${Date.now()}-${i}`,
          title: file.name.replace(/\.[^/.]+$/, '').replace(/[-_]+/g, ' '),
          sourcePlatform: 'upload',
          fileName: file.name,
          fileSizeBytes: file.size,
          videoObjectUrl,
          durationSec: extracted.durationSec,
          targetClips,
          minLengthSec: 25,
          maxLengthSec: 55,
          editIntensity,
          captionStyle,
          status: 'queued',
          progress: 0,
          generatedClipIds: [],
          addedAt: new Date().toISOString(),
          keyframes: extracted.keyframes,
        });
      } catch {
        URL.revokeObjectURL(videoObjectUrl);
        failedNames.push(file.name);
      }
    }

    if (newItems.length > 0) {
      onAddItems(newItems);
      setBatchFeedback(
        `Added ${newItems.length} video ${newItems.length === 1 ? 'file' : 'files'} to the batch queue.`
      );
    }
    if (failedNames.length > 0) {
      setUrlError(
        `Unable to read video metadata from ${failedNames.join(', ')}. Make sure the file is a valid MP4, MOV, or WebM video.`
      );
    }
  };

  const handleAddBulkUrls = (e: React.FormEvent) => {
    e.preventDefault();
    setUrlError(null);
    setBatchFeedback(null);

    if (!bulkUrlText.trim()) {
      setUrlError('Paste one or more YouTube, Twitch, or Kick links (one per line).');
      return;
    }

    const parsed = parseBulkUrls(bulkUrlText);
    if (parsed.valid.length === 0) {
      setUrlError(
        `No valid http(s) video links found (${parsed.invalidLines.length} invalid ${
          parsed.invalidLines.length === 1 ? 'line' : 'lines'
        }).`
      );
      return;
    }

    const newItems: BulkQueueItem[] = parsed.valid.map((entry, idx) => ({
      id: `bulk-url-${Date.now()}-${idx}`,
      title: entry.inferredTitle,
      sourcePlatform: entry.platform,
      sourceUrl: entry.url,
      durationSec: 1800,
      targetClips,
      minLengthSec: 25,
      maxLengthSec: 55,
      editIntensity,
      captionStyle,
      status: 'queued',
      progress: 0,
      generatedClipIds: [],
      addedAt: new Date().toISOString(),
    }));

    onAddItems(newItems);
    setBulkUrlText('');
    if (parsed.invalidLines.length > 0) {
      setUrlError(
        `Added ${newItems.length} valid links. Skipped ${parsed.invalidLines.length} invalid line(s).`
      );
    } else {
      setBatchFeedback(
        `Queued ${newItems.length} video ${newItems.length === 1 ? 'link' : 'links'} for AI scene detection.`
      );
    }
  };

  const processSingleItem = async (item: BulkQueueItem) => {
    onUpdateItem(item.id, (prev) => ({
      ...prev,
      status: 'analyzing',
      progress: 35,
      errorMessage: undefined,
    }));

    try {
      const { project, clips } = await analyzeVideoWithAI({
        sourceTitle: item.title,
        sourcePlatform: item.sourcePlatform,
        sourceUrl: item.sourceUrl,
        fileName: item.fileName,
        videoObjectUrl: item.videoObjectUrl,
        durationSec: item.durationSec,
        transcript: item.transcriptHint,
        clipCount: item.targetClips,
        minDurationSec: item.minLengthSec,
        maxDurationSec: item.maxLengthSec,
        editIntensity: item.editIntensity,
        captionStyle: item.captionStyle,
        aspectRatio: '9:16',
        autoSfxEnabled: loadPreferredAutoSfxEnabled(),
        keyframes: item.keyframes,
      });

      onBatchItemCompleted(item.id, project, clips);
      return true;
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Batch analysis failed.';
      onUpdateItem(item.id, (prev) => ({
        ...prev,
        status: 'failed',
        progress: 0,
        errorMessage: message,
      }));
      return false;
    }
  };

  const handleProcessQueue = async () => {
    const pendingItems = queue.filter((i) => i.status === 'queued' || i.status === 'failed');
    if (pendingItems.length === 0) return;

    setIsProcessingBatch(true);
    setBatchFeedback(null);
    let succeeded = 0;
    let failed = 0;

    await mapWithConcurrency(pendingItems, 2, async (item) => {
      const ok = await processSingleItem(item);
      if (ok) succeeded += 1;
      else failed += 1;
    });

    setIsProcessingBatch(false);
    if (failed === 0) {
      setBatchFeedback(`Completed AI clipping for ${succeeded} queued ${succeeded === 1 ? 'video' : 'videos'}.`);
    } else {
      setBatchFeedback(
        `Batch finished: ${succeeded} completed, ${failed} failed. Inspect row error details to retry.`
      );
    }
  };

  const filteredQueue = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return queue.filter((item) => {
      const matchesStatus = statusFilter === 'all' || item.status === statusFilter;
      const matchesQuery =
        !q ||
        item.title.toLowerCase().includes(q) ||
        (item.sourceUrl ?? '').toLowerCase().includes(q) ||
        (item.fileName ?? '').toLowerCase().includes(q);
      return matchesStatus && matchesQuery;
    });
  }, [queue, statusFilter, searchQuery]);

  const counts = useMemo(() => {
    return {
      total: queue.length,
      queued: queue.filter((i) => i.status === 'queued').length,
      completed: queue.filter((i) => i.status === 'completed').length,
      failed: queue.filter((i) => i.status === 'failed').length,
      generatedClips: queue.reduce((acc, i) => acc + i.generatedClipIds.length, 0),
    };
  }, [queue]);

  return (
    <div className="mx-auto max-w-[1200px] px-6 py-8 space-y-8">
      {/* Header & Summary Strip */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#E6E3DD] pb-5">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-[#141413]">
            Bulk upload queue
          </h1>
          <p className="text-sm text-[#6B6862]">
            Drop multiple recordings or paste a list of video links to run automated scene
            detection and subtitle generation in one batch.
          </p>
        </div>

        <button
          type="button"
          onClick={handleProcessQueue}
          disabled={isProcessingBatch || counts.queued + counts.failed === 0}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#141413] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#2B2A28] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
        >
          {isProcessingBatch ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              <span>Processing batch...</span>
            </>
          ) : (
            <>
              <Play className="h-4 w-4" aria-hidden="true" />
              <span>
                Process queued ({counts.queued + counts.failed})
              </span>
            </>
          )}
        </button>
      </div>

      {/* KPI Metric Strip — clean hairline dividers, tabular-nums */}
      <div className="grid grid-cols-2 lg:grid-cols-4 rounded-xl border border-[#E6E3DD] bg-white divide-y lg:divide-y-0 lg:divide-x divide-[#EFECE7]">
        <div className="px-5 py-4">
          <p className="text-xs text-[#6B6862]">Videos in batch</p>
          <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#141413]">
            {counts.total}
          </p>
        </div>
        <div className="px-5 py-4">
          <p className="text-xs text-[#6B6862]">Awaiting AI detection</p>
          <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#EA580C]">
            {counts.queued}
          </p>
        </div>
        <div className="px-5 py-4">
          <p className="text-xs text-[#6B6862]">Completed sources</p>
          <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#16A34A]">
            {counts.completed}
          </p>
        </div>
        <div className="px-5 py-4">
          <p className="text-xs text-[#6B6862]">Highlights generated</p>
          <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#141413]">
            {counts.generatedClips}
          </p>
        </div>
      </div>

      {/* Dual Ingestion Grid: Multi-File Dropzone + Multi-URL Paste */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-stretch">
        {/* Multi-File Dropzone */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            handleFilesSelected(e.dataTransfer.files);
          }}
          className={`flex flex-col justify-between rounded-xl border p-6 transition-colors ${
            isDragging
              ? 'border-[#EA580C] bg-[#FFF7ED]'
              : 'border-dashed border-[#CFCBC3] bg-white hover:border-[#141413]'
          }`}
        >
          <div className="space-y-2">
            <div className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-[#F4F2EE] text-[#141413]">
              <FolderUp className="h-5 w-5" aria-hidden="true" />
            </div>
            <h2 className="text-base font-semibold text-[#141413]">
              Drop local video files
            </h2>
            <p className="text-xs leading-relaxed text-[#6B6862]">
              Select multiple MP4, MOV, or WebM files at once. Cutline samples video frames
              locally for scene detection and attaches each file directly to Studio playback.
            </p>
          </div>

          <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-[#EFECE7] pt-4">
            <span className="text-xs text-[#8C877F]">MP4 · MOV · WebM · Multi-select</span>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept="video/mp4,video/webm,video/quicktime,video/*"
              onChange={(e) => {
                void handleFilesSelected(e.target.files);
                e.target.value = '';
              }}
              className="hidden"
              aria-label="Choose multiple video files for bulk upload"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="rounded-lg border border-[#E6E3DD] bg-[#FAF9F7] px-4 py-2 text-xs font-medium text-[#141413] hover:bg-[#F4F2EE] transition-colors whitespace-nowrap"
            >
              Browse video files
            </button>
          </div>
        </div>

        {/* Multi-URL Batch Importer */}
        <form
          onSubmit={handleAddBulkUrls}
          noValidate
          className="flex flex-col justify-between rounded-xl border border-[#E6E3DD] bg-white p-6 space-y-4"
        >
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label
                htmlFor="bulk-urls-textarea"
                className="flex items-center gap-2 text-base font-semibold text-[#141413]"
              >
                <Link2 className="h-4 w-4 text-[#6B6862]" aria-hidden="true" />
                <span>Paste multiple links</span>
              </label>
              <span className="text-xs text-[#8C877F]">One URL per line</span>
            </div>
            <textarea
              id="bulk-urls-textarea"
              rows={4}
              value={bulkUrlText}
              onChange={(e) => {
                setBulkUrlText(e.target.value);
                setUrlError(null);
              }}
              placeholder={
                'https://www.youtube.com/watch?v=episode-51\nhttps://www.twitch.tv/videos/230194821\nhttps://kick.com/creator/videos/stream-recap'
              }
              className="w-full rounded-lg border border-[#E6E3DD] bg-[#FAF9F7] px-3.5 py-2.5 font-mono text-xs text-[#141413] placeholder:text-[#9E9A92] focus:border-[#141413] focus:bg-white focus:outline-none resize-none"
            />
          </div>

          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label
                  htmlFor="batch-clip-count"
                  className="block text-[11px] font-medium text-[#6B6862] mb-1"
                >
                  Clips / video
                </label>
                <select
                  id="batch-clip-count"
                  value={targetClips}
                  onChange={(e) => setTargetClips(Number(e.target.value))}
                  className="w-full rounded-lg border border-[#E6E3DD] bg-[#FAF9F7] px-2.5 py-1.5 text-xs font-medium text-[#141413] tabular-nums"
                >
                  <option value={2}>2 clips</option>
                  <option value={3}>3 clips</option>
                  <option value={5}>5 clips</option>
                  <option value={10}>10 clips</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="batch-intensity"
                  className="block text-[11px] font-medium text-[#6B6862] mb-1"
                >
                  Edit intensity
                </label>
                <select
                  id="batch-intensity"
                  value={editIntensity}
                  onChange={(e) => setEditIntensity(e.target.value as EditIntensity)}
                  className="w-full rounded-lg border border-[#E6E3DD] bg-[#FAF9F7] px-2.5 py-1.5 text-xs font-medium text-[#141413]"
                >
                  <option value="Off">Off</option>
                  <option value="Subtle">Subtle</option>
                  <option value="Bold">Bold</option>
                  <option value="Max">Max</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="batch-caption"
                  className="block text-[11px] font-medium text-[#6B6862] mb-1"
                >
                  Captions
                </label>
                <select
                  id="batch-caption"
                  value={captionStyle}
                  onChange={(e) => setCaptionStyle(e.target.value as CaptionStyleId)}
                  className="w-full rounded-lg border border-[#E6E3DD] bg-[#FAF9F7] px-2.5 py-1.5 text-xs font-medium text-[#141413]"
                >
                  {CAPTION_STYLE_GROUPS.map((group) => (
                    <optgroup key={group.category} label={group.category}>
                      {group.presets.map((preset) => (
                        <option key={preset.id} value={preset.id}>
                          {preset.label}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </div>
            </div>

            {urlError && (
              <p role="alert" className="text-xs font-medium text-[#DC2626]">
                {urlError}
              </p>
            )}

            <div className="flex justify-end">
              <button
                type="submit"
                className="rounded-lg bg-[#141413] px-4 py-2 text-xs font-medium text-white hover:bg-[#2B2A28] transition-colors whitespace-nowrap"
              >
                Add links to queue
              </button>
            </div>
          </div>
        </form>
      </div>

      {batchFeedback && (
        <div
          role="status"
          className="rounded-lg border border-[#E6E3DD] bg-white px-4 py-3 text-sm text-[#141413]"
        >
          {batchFeedback}
        </div>
      )}

      {/* High-Density Batch Queue Table */}
      <section aria-labelledby="queue-table-heading" className="rounded-xl border border-[#E6E3DD] bg-white overflow-hidden">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#EFECE7] px-5 py-4">
          <div className="flex items-center gap-3">
            <h2 id="queue-table-heading" className="text-sm font-semibold text-[#141413]">
              Upload & detection queue
            </h2>
            <div
              role="group"
              aria-label="Filter queue by status"
              className="flex items-center gap-1 rounded-lg bg-[#F4F2EE] p-0.5"
            >
              {(['all', 'queued', 'completed', 'failed'] as const).map((status) => (
                <button
                  key={status}
                  type="button"
                  aria-pressed={statusFilter === status}
                  onClick={() => setStatusFilter(status)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium capitalize transition-colors whitespace-nowrap ${
                    statusFilter === status
                      ? 'bg-white text-[#141413] shadow-xs'
                      : 'text-[#6B6862] hover:text-[#141413]'
                  }`}
                >
                  {status}
                </button>
              ))}
            </div>
          </div>

          <div className="relative w-full sm:w-64">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#8C877F]"
              aria-hidden="true"
            />
            <input
              type="search"
              aria-label="Search bulk queue"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter queue..."
              className="w-full rounded-lg border border-[#E6E3DD] bg-[#FAF9F7] pl-8 pr-3 py-1.5 text-xs text-[#141413] placeholder:text-[#9E9A92] focus:border-[#141413] focus:bg-white focus:outline-none"
            />
          </div>
        </div>

        {filteredQueue.length === 0 ? (
          <div className="px-6 py-14 text-center space-y-2">
            <p className="text-sm font-medium text-[#141413]">No videos match this filter</p>
            <p className="text-xs text-[#6B6862]">
              Drop video files above or paste links to populate your batch processing queue.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#EFECE7] bg-[#FAF9F7] text-[11px] font-medium text-[#6B6862]">
                  <th className="py-2.5 pl-5 pr-3">Source video</th>
                  <th className="py-2.5 px-3">Preset</th>
                  <th className="py-2.5 px-3 text-right">Duration</th>
                  <th className="py-2.5 px-3 text-right">Size</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 pl-3 pr-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFECE7] text-xs">
                {filteredQueue.map((item) => (
                  <tr key={item.id} className="hover:bg-[#FAF9F7]/80 transition-colors">
                    <td className="py-3.5 pl-5 pr-3 max-w-[340px]">
                      <p className="font-medium text-[#141413] truncate">{item.title}</p>
                      <p className="mt-0.5 text-[11px] text-[#6B6862] truncate">
                        <span className="capitalize">
                          {item.sourcePlatform === 'upload' ? 'File upload' : item.sourcePlatform}
                        </span>
                        {item.sourceUrl ? ` · ${item.sourceUrl}` : item.fileName ? ` · ${item.fileName}` : ''}
                      </p>
                      {item.errorMessage && (
                        <p className="mt-1 text-[11px] text-[#DC2626]">{item.errorMessage}</p>
                      )}
                    </td>
                    <td className="py-3.5 px-3 whitespace-nowrap text-[#6B6862] tabular-nums">
                      {item.targetClips} clips · {item.editIntensity} ·{' '}
                      <span>{getCaptionStyleLabel(item.captionStyle)}</span>
                    </td>
                    <td className="py-3.5 px-3 text-right font-mono tabular-nums text-[#141413] whitespace-nowrap">
                      {formatDurationLabel(item.durationSec)}
                    </td>
                    <td className="py-3.5 px-3 text-right font-mono tabular-nums text-[#6B6862] whitespace-nowrap">
                      {formatFileSize(item.fileSizeBytes)}
                    </td>
                    <td className="py-3.5 px-3 whitespace-nowrap">
                      {item.status === 'completed' && (
                        <span className="inline-flex items-center gap-1.5 font-medium text-[#16A34A]">
                          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Completed ({item.generatedClipIds.length} clips)</span>
                        </span>
                      )}
                      {item.status === 'queued' && (
                        <span className="inline-flex items-center gap-1.5 font-medium text-[#6B6862]">
                          <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Queued</span>
                        </span>
                      )}
                      {item.status === 'analyzing' && (
                        <span className="inline-flex items-center gap-1.5 font-medium text-[#EA580C]">
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                          <span>Detecting scenes</span>
                        </span>
                      )}
                      {item.status === 'failed' && (
                        <span className="inline-flex items-center gap-1.5 font-medium text-[#DC2626]">
                          <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Failed</span>
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 pl-3 pr-5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        {item.status === 'completed' && item.generatedClipIds[0] && (
                          <button
                            type="button"
                            onClick={() => onOpenClipInStudio(item.generatedClipIds[0])}
                            className="inline-flex items-center gap-1 font-medium text-[#141413] hover:text-[#EA580C]"
                          >
                            <span>Open clips</span>
                            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        )}
                        {(item.status === 'queued' || item.status === 'failed') && (
                          <button
                            type="button"
                            disabled={isProcessingBatch}
                            onClick={() => processSingleItem(item)}
                            className="inline-flex items-center gap-1 font-medium text-[#141413] hover:text-[#EA580C] disabled:opacity-40"
                          >
                            <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{item.status === 'failed' ? 'Retry' : 'Run'}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onRemoveItem(item.id)}
                          aria-label={`Remove ${item.title} from queue`}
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
    </div>
  );
}

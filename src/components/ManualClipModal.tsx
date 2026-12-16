import { useEffect, useState } from 'react';
import { AlertCircle, Clock, Loader2, Scissors, X } from 'lucide-react';
import type {
  AspectRatioMode,
  CaptionStyleId,
  EditIntensity,
  HighlightClip,
  SourceProject,
  SubtitleWord,
} from '../types';
import {
  buildManualClipsFromRanges,
  createEmptyManualTimingDraft,
  validateManualTimingRow,
  type ManualTimingDraft,
  type ValidatedManualTiming,
} from '../utils/manualTimingEngine';
import { extractAudioFromObjectUrl } from '../utils/audioExtractor';
import { mapWithConcurrency } from '../utils/perfUtils';
import { generateAutoCaptionsWithAI } from '../services/aiClient';
import { ManualTimingList } from './ManualTimingList';

interface ManualClipModalProps {
  open: boolean;
  project: SourceProject;
  defaultAspectRatio: AspectRatioMode;
  defaultCaptionStyle: CaptionStyleId;
  defaultEditIntensity: EditIntensity;
  defaultLanguage: string;
  onClose: () => void;
  onClipsAdded: (newClips: HighlightClip[]) => void;
}

export function ManualClipModal({
  open,
  project,
  defaultAspectRatio,
  defaultCaptionStyle,
  defaultEditIntensity,
  defaultLanguage,
  onClose,
  onClipsAdded,
}: ManualClipModalProps) {
  const [rows, setRows] = useState<ManualTimingDraft[]>(() => [
    createEmptyManualTimingDraft(0, 0, Math.min(30, Math.max(10, Math.floor(project.durationSec || 30)))),
  ]);
  const [autoCaptions, setAutoCaptions] = useState<boolean>(
    Boolean(project.videoObjectUrl || project.youtubeVideoId)
  );
  const [language, setLanguage] = useState<string>(defaultLanguage || 'English');
  const [showErrors, setShowErrors] = useState(false);
  const [isExtracting, setIsExtracting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isExtracting) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, isExtracting, onClose]);

  if (!open) return null;

  const maxDurationSec =
    project.sourcePlatform === 'upload' && project.durationSec > 0
      ? project.durationSec
      : undefined;

  const handleExtract = async () => {
    setShowErrors(true);
    setErrorMessage(null);

    const validated: ValidatedManualTiming[] = [];
    for (let i = 0; i < rows.length; i += 1) {
      const check = validateManualTimingRow(rows[i], i, { maxDurationSec });
      if (!check.valid || !check.timing) {
        setErrorMessage(`Fix timing #${i + 1}: ${check.error}`);
        return;
      }
      validated.push(check.timing);
    }

    setIsExtracting(true);
    const captionsByTimingId: Record<
      string,
      {
        words: SubtitleWord[];
        captionSource: 'audio-transcribed' | 'youtube-audio-scanned' | 'video-context';
      }
    > = {};

    try {
      const canListenAudio = Boolean(project.videoObjectUrl || project.youtubeVideoId);
      if (autoCaptions && canListenAudio) {
        let completed = 0;
        const captionErrors: string[] = [];
        setStatusMessage(
          `Listening & syncing captions for 0/${validated.length} timing clips...`
        );
        await mapWithConcurrency(validated, 3, async (item) => {
          try {
            let audioBase64: string | undefined;
            let audioMimeType: string | undefined;
            if (project.videoObjectUrl) {
              const slice = await extractAudioFromObjectUrl(project.videoObjectUrl, {
                startSec: item.startSec,
                endSec: item.endSec,
                maxDurationSec: 90,
              });
              audioBase64 = slice.audioBase64;
              audioMimeType = slice.audioMimeType;
            }

            if (audioBase64 || project.youtubeVideoId) {
              const res = await generateAutoCaptionsWithAI({
                clipId: `manual-${item.id}`,
                clipTitle: item.title,
                sourceTitle: project.title,
                durationSec: item.durationSec,
                language,
                youtubeVideoId: audioBase64 ? undefined : project.youtubeVideoId,
                sourceStartSec: item.startSec,
                sourceEndSec: item.endSec,
                audioBase64,
                audioMimeType,
              });
              captionsByTimingId[item.id] = {
                words: res.words,
                captionSource: res.captionSource,
              };
            }
          } catch (sliceErr: unknown) {
            const msg =
              sliceErr instanceof Error
                ? sliceErr.message
                : 'Unable to transcribe audio for this timing.';
            captionErrors.push(`${item.title}: ${msg}`);
          } finally {
            completed += 1;
            setStatusMessage(
              `Listening & syncing captions (${completed}/${validated.length} clips ready)...`
            );
          }
        });

        if (captionErrors.length > 0) {
          throw new Error(
            captionErrors.length === 1
              ? captionErrors[0]
              : `Auto-captioning failed on ${captionErrors.length}/${validated.length} clips: ${captionErrors[0]}`
          );
        }
      }

      const newClips = buildManualClipsFromRanges({
        project,
        timings: validated,
        aspectRatio: defaultAspectRatio,
        captionStyle: defaultCaptionStyle,
        editIntensity: defaultEditIntensity,
        autoCaptionsEnabled: autoCaptions,
        captionLanguage: language,
        captionsByTimingId,
      });

      onClipsAdded(newClips);
      onClose();
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to extract manual timing clips.'
      );
    } finally {
      setIsExtracting(false);
      setStatusMessage(null);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Add manual clip timings"
      data-testid="manual-clip-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[1px]"
    >
      <div className="w-full max-w-2xl rounded-2xl border border-[#E6E3DD] bg-white shadow-[0_24px_60px_rgba(20,20,19,0.25)] overflow-hidden">
        {/* Modal Header */}
        <div className="flex items-center justify-between gap-3 border-b border-[#EFECE7] px-5 py-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#FFF7ED] text-[#EA580C]">
              <Clock className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-[#141413]">Add manual timing clips</h2>
              <p className="text-xs text-[#6B6862] truncate">{project.title}</p>
            </div>
          </div>

          <button
            type="button"
            disabled={isExtracting}
            onClick={onClose}
            aria-label="Close manual timing dialog"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#6B6862] hover:bg-[#F4F2EE] hover:text-[#141413]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="max-h-[70vh] overflow-y-auto p-5 space-y-4">
          <ManualTimingList
            rows={rows}
            onChange={(next) => {
              setRows(next);
              setErrorMessage(null);
            }}
            maxDurationSec={maxDurationSec}
            disabled={isExtracting}
            showValidationErrors={showErrors}
          />

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#EFECE7] bg-[#FAF9F7] px-3.5 py-2.5">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={autoCaptions}
                disabled={isExtracting}
                onChange={(e) => setAutoCaptions(e.target.checked)}
                className="h-4 w-4 accent-[#EA580C] rounded"
              />
              <span className="text-xs font-medium text-[#141413]">
                Auto-listen &amp; generate captions for each timing
              </span>
            </label>

            <select
              aria-label="Manual clip caption language"
              value={language}
              disabled={!autoCaptions || isExtracting}
              onChange={(e) => setLanguage(e.target.value)}
              className="rounded-md border border-[#E6E3DD] bg-white px-2.5 py-1 text-xs font-medium text-[#141413] focus:border-[#141413] focus:outline-none disabled:opacity-50"
            >
              <option value="English">English</option>
              <option value="Spanish">Spanish</option>
              <option value="French">French</option>
              <option value="Portuguese">Portuguese</option>
              <option value="German">German</option>
              <option value="Japanese">Japanese</option>
              <option value="Hindi">Hindi</option>
            </select>
          </div>

          {statusMessage && (
            <div
              role="status"
              className="flex items-center gap-2 rounded-lg border border-[#E6E3DD] bg-[#FAF9F7] px-3.5 py-2.5 text-xs font-medium text-[#141413]"
            >
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#EA580C] shrink-0" aria-hidden="true" />
              <span>{statusMessage}</span>
            </div>
          )}

          {errorMessage && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-[#DC2626]/25 bg-[#FEF2F2] px-3.5 py-2.5 text-xs text-[#991B1B]"
            >
              <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5 text-[#DC2626]" aria-hidden="true" />
              <span>{errorMessage}</span>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-[#EFECE7] bg-[#FAF9F7] px-5 py-3.5">
          <button
            type="button"
            disabled={isExtracting}
            onClick={onClose}
            className="rounded-lg border border-[#E6E3DD] bg-white px-3.5 py-2 text-xs font-medium text-[#141413] hover:bg-[#F4F2EE] disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={isExtracting}
            onClick={() => void handleExtract()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#EA580C] px-4 py-2 text-xs font-medium text-white hover:bg-[#D24B08] disabled:opacity-60 transition-colors"
          >
            {isExtracting ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                <span>Extracting...</span>
              </>
            ) : (
              <>
                <Scissors className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  Extract {rows.length} {rows.length === 1 ? 'clip' : 'clips'}
                </span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}

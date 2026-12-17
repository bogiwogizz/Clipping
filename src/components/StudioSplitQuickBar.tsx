import { useState } from 'react';
import { AlertCircle, Columns2, Info, Loader2, ScanFace, Sliders } from 'lucide-react';
import type { HighlightClip, SourceProject, SplitScreenConfig } from '../types';
import { detectFacecamLayoutWithAI } from '../services/aiClient';
import { applyDetectedFacecamToConfig } from '../utils/facecamDetector';
import {
  applyFacecamCornerPreset,
  type FacecamCornerPresetId,
} from '../utils/splitScreenEngine';

interface StudioSplitQuickBarProps {
  clip: HighlightClip;
  project: SourceProject | null;
  config: SplitScreenConfig;
  onApplySplitConfig: (
    nextConfig: SplitScreenConfig,
    options?: { clearFallback?: boolean; snapSeamCaptions?: boolean }
  ) => void;
  onOpenCropSetup: () => void;
}

const CORNER_QUICK_BUTTONS: Array<{
  id: FacecamCornerPresetId;
  label: string;
}> = [
  { id: 'top-left', label: 'Top-Left' },
  { id: 'top-right', label: 'Top-Right' },
  { id: 'bottom-left', label: 'Bottom-Left' },
  { id: 'bottom-right', label: 'Bottom-Right' },
];

export function StudioSplitQuickBar({
  clip,
  project,
  config,
  onApplySplitConfig,
  onOpenCropSetup,
}: StudioSplitQuickBarProps) {
  const [isDetecting, setIsDetecting] = useState(false);
  const [detectStatus, setDetectStatus] = useState<{
    kind: 'success' | 'warning' | 'error';
    message: string;
  } | null>(null);

  const isYouTubeSource = Boolean(clip.youtubeVideoId && !clip.videoObjectUrl);

  const handleQuickAutoDetect = async () => {
    if (isDetecting) return;
    setIsDetecting(true);
    setDetectStatus(null);
    console.info('[Cutline Studio QuickBar] Triggering Auto-Detect Facecam', {
      clipId: clip.id,
      youtubeVideoId: clip.youtubeVideoId ?? null,
      startSec: clip.sourceStartSec,
      endSec: clip.sourceEndSec,
    });

    try {
      const result = await detectFacecamLayoutWithAI({
        sourceVideoId: project?.id,
        projectId: clip.projectId,
        youtubeVideoId: clip.youtubeVideoId,
        sourceUrl: project?.sourceUrl,
        fileName: project?.fileName,
        videoObjectUrl: clip.videoObjectUrl,
        thumbnailUrl: clip.thumbnailUrl,
        startSec: clip.sourceStartSec,
        endSec: clip.sourceEndSec,
        forceRefresh: true,
      });

      if (result.applicable) {
        const nextConfig = applyDetectedFacecamToConfig(config, result);
        onApplySplitConfig(nextConfig, { clearFallback: true, snapSeamCaptions: true });
        setDetectStatus({ kind: 'success', message: result.statusMessage });
      } else {
        setDetectStatus({ kind: 'warning', message: result.statusMessage });
      }
    } catch (err: unknown) {
      setDetectStatus({
        kind: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Auto-Detect Facecam could not locate a webcam. Pick a corner preset or drag Box 1.',
      });
    } finally {
      setIsDetecting(false);
    }
  };

  const fallbackText =
    detectStatus?.kind !== 'success'
      ? detectStatus?.message || clip.splitScreenFallbackReason
      : null;

  return (
    <div
      data-testid="studio-split-quick-bar"
      className="mt-2.5 w-full max-w-[660px] space-y-2"
    >
      <div className="flex flex-wrap items-center justify-center gap-1.5 rounded-xl border border-[#E6E3DD] bg-white px-2.5 py-2 shadow-xs">
        <span className="inline-flex items-center gap-1 pr-1 text-[11px] font-semibold text-[#141413]">
          <Columns2 className="h-3.5 w-3.5 text-[#EA580C]" aria-hidden="true" />
          <span>Split Crop</span>
        </span>

        <button
          type="button"
          data-testid="studio-quick-auto-detect-btn"
          disabled={isDetecting}
          onClick={() => void handleQuickAutoDetect()}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#141413] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[#2B2A28] disabled:opacity-65 transition-colors whitespace-nowrap"
        >
          {isDetecting ? (
            <>
              <Loader2 className="h-3 w-3 animate-spin text-[#22D3EE]" aria-hidden="true" />
              <span>Scanning...</span>
            </>
          ) : (
            <>
              <ScanFace className="h-3 w-3 text-[#22D3EE]" aria-hidden="true" />
              <span>Auto-Detect Facecam</span>
            </>
          )}
        </button>

        <div className="h-4 w-px bg-[#E6E3DD] mx-0.5 hidden sm:block" aria-hidden="true" />

        {CORNER_QUICK_BUTTONS.map((corner) => (
          <button
            key={corner.id}
            type="button"
            data-testid={`studio-quick-corner-${corner.id}`}
            onClick={() => {
              setDetectStatus(null);
              onApplySplitConfig(applyFacecamCornerPreset(config, corner.id), {
                clearFallback: true,
              });
            }}
            className="rounded-md border border-[#E6E3DD] bg-[#FAF9F7] px-2 py-1 text-[11px] font-medium text-[#141413] hover:border-[#141413] hover:bg-white transition-colors whitespace-nowrap"
          >
            {corner.label}
          </button>
        ))}

        <button
          type="button"
          data-testid="studio-quick-edit-boxes-btn"
          onClick={onOpenCropSetup}
          className="inline-flex items-center gap-1 rounded-md border border-[#EA580C]/40 bg-[#FFF7ED] px-2 py-1 text-[11px] font-semibold text-[#9A3412] hover:bg-[#FFEDD5] transition-colors whitespace-nowrap"
        >
          <Sliders className="h-3 w-3 text-[#EA580C]" aria-hidden="true" />
          <span>Edit Crop Boxes</span>
        </button>
      </div>

      {detectStatus?.kind === 'success' && (
        <p
          role="status"
          data-testid="studio-quick-detect-status"
          className="text-center text-[11px] font-medium text-[#0E7490]"
        >
          {detectStatus.message}
        </p>
      )}

      {fallbackText && (
        <div
          role="status"
          data-testid="studio-split-fallback-banner"
          className="flex items-start gap-2 rounded-lg border border-[#F59E0B]/40 bg-[#FFFBEB] px-3 py-1.5 text-[11px] text-[#92400E]"
        >
          <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5 text-[#D97706]" aria-hidden="true" />
          <span>{fallbackText}</span>
        </div>
      )}

      {isYouTubeSource && (
        <div
          data-testid="youtube-split-helper-banner"
          className="flex items-start gap-2 rounded-lg border border-[#E6E3DD] bg-[#FAF9F7] px-3 py-1.5 text-[11px] text-[#4B4945]"
        >
          <Info className="h-3.5 w-3.5 shrink-0 mt-0.5 text-[#EA580C]" aria-hidden="true" />
          <span>
            YouTube link active (live split-screen preview). To export a rendered MP4 file or use
            free local Browser Whisper, attach the downloaded MP4 file.
          </span>
        </div>
      )}
    </div>
  );
}

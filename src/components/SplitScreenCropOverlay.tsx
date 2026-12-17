import { useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import {
  AlertCircle,
  ArrowUpDown,
  Check,
  Columns2,
  CopyCheck,
  Loader2,
  RotateCcw,
  ScanFace,
  Sliders,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  AspectRatioMode,
  CaptionAnimationId,
  NormalizedCropBox,
  SplitScreenConfig,
  SplitScreenDividerStyle,
  SubtitleWord,
} from '../types';
import {
  applyFacecamCornerPreset,
  applyNormalizedBoxDrag,
  DEFAULT_SPLIT_SCREEN_CONFIG,
  getSplitScreenSeamPercent,
  MAX_PANE_ZOOM,
  MAX_SPLIT_RATIO,
  MIN_PANE_ZOOM,
  MIN_SPLIT_RATIO,
  normalizeSplitScreenConfig,
  SPLIT_SCREEN_FACECAM_PRESETS,
  swapSplitScreenBoxes,
  type BoxDragHandle,
} from '../utils/splitScreenEngine';
import {
  applyDetectedFacecamToConfig,
  buildFacecamCacheKey,
  getCachedFacecamDetection,
  type ValidatedFacecamDetection,
} from '../utils/facecamDetector';
import { detectFacecamLayoutWithAI } from '../services/aiClient';
import { SplitScreenPreview } from './SplitScreenPreview';
import { CaptionPreviewOverlay } from './CaptionPreviewOverlay';

interface SplitScreenCropOverlayProps {
  config: SplitScreenConfig;
  aspectRatio: AspectRatioMode;
  sourceVideoId?: string;
  projectId?: string;
  youtubeVideoId?: string;
  sourceUrl?: string;
  videoObjectUrl?: string;
  thumbnailUrl: string;
  title: string;
  currentTime: number;
  sourceStartSec: number;
  sourceEndSec?: number;
  siblingClipCount?: number;
  captionWords: SubtitleWord[];
  activeWordId: string | null;
  captionStyle: string;
  captionAnimation?: CaptionAnimationId;
  captionFontFamily?: string;
  captionPositionY: number;
  onChange: (nextConfig: SplitScreenConfig) => void;
  onSnapCaptionsToSeam: (seamPercent: number) => void;
  onApplyToAllProjectClips?: (nextConfig: SplitScreenConfig) => void;
  onClose: () => void;
}

type BoxRole = 'facecam' | 'gameplay';

const BOX_HANDLES: Array<{
  handle: BoxDragHandle;
  label: string;
  posClass: string;
  cursor: string;
}> = [
  { handle: 'nw', label: 'top-left corner', posClass: '-top-1.5 -left-1.5 h-3.5 w-3.5 rounded-sm', cursor: 'nwse-resize' },
  { handle: 'ne', label: 'top-right corner', posClass: '-top-1.5 -right-1.5 h-3.5 w-3.5 rounded-sm', cursor: 'nesw-resize' },
  { handle: 'sw', label: 'bottom-left corner', posClass: '-bottom-1.5 -left-1.5 h-3.5 w-3.5 rounded-sm', cursor: 'nesw-resize' },
  { handle: 'se', label: 'bottom-right corner', posClass: '-bottom-1.5 -right-1.5 h-3.5 w-3.5 rounded-sm', cursor: 'nwse-resize' },
  { handle: 'n', label: 'top edge', posClass: '-top-1 left-1/2 -translate-x-1/2 h-2 w-7 rounded-full', cursor: 'ns-resize' },
  { handle: 's', label: 'bottom edge', posClass: '-bottom-1 left-1/2 -translate-x-1/2 h-2 w-7 rounded-full', cursor: 'ns-resize' },
  { handle: 'w', label: 'left edge', posClass: 'top-1/2 -left-1 -translate-y-1/2 h-7 w-2 rounded-full', cursor: 'ew-resize' },
  { handle: 'e', label: 'right edge', posClass: 'top-1/2 -right-1 -translate-y-1/2 h-7 w-2 rounded-full', cursor: 'ew-resize' },
];

export function SplitScreenCropOverlay({
  config: rawConfig,
  aspectRatio,
  sourceVideoId,
  projectId,
  youtubeVideoId,
  sourceUrl,
  videoObjectUrl,
  thumbnailUrl,
  title,
  currentTime,
  sourceStartSec,
  sourceEndSec,
  siblingClipCount = 1,
  captionWords,
  activeWordId,
  captionStyle,
  captionAnimation,
  captionFontFamily,
  captionPositionY,
  onChange,
  onSnapCaptionsToSeam,
  onApplyToAllProjectClips,
  onClose,
}: SplitScreenCropOverlayProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const sourceVideoRef = useRef<HTMLVideoElement | null>(null);
  const activeCleanupRef = useRef<(() => void) | null>(null);
  const detectAbortRef = useRef<AbortController | null>(null);
  const latestConfigRef = useRef<SplitScreenConfig | null>(null);
  const [activeBox, setActiveBox] = useState<BoxRole>('facecam');
  const [isDetecting, setIsDetecting] = useState(false);
  const [detectionResult, setDetectionResult] = useState<ValidatedFacecamDetection | null>(() => {
    const key = buildFacecamCacheKey({
      sourceVideoId,
      projectId,
      youtubeVideoId,
      sourceUrl,
      videoObjectUrl,
      thumbnailUrl,
    });
    return getCachedFacecamDetection(key);
  });
  const [detectError, setDetectError] = useState<string | null>(null);
  const [appliedAllMessage, setAppliedAllMessage] = useState<string | null>(null);
  const [ytSourceMode, setYtSourceMode] = useState<'live' | 'thumbnail'>(() =>
    youtubeVideoId && !videoObjectUrl ? 'live' : 'thumbnail'
  );
  const ytCropStartSec = Math.max(0, Math.floor(sourceStartSec + Math.max(0, currentTime)));

  const config = normalizeSplitScreenConfig({ ...rawConfig, enabled: true });
  latestConfigRef.current = config;

  useEffect(() => {
    return () => {
      activeCleanupRef.current?.();
      activeCleanupRef.current = null;
      detectAbortRef.current?.abort();
      detectAbortRef.current = null;
    };
  }, []);

  // Seek source preview frame to active clip timestamp (muted)
  useEffect(() => {
    const vid = sourceVideoRef.current;
    if (!vid || !videoObjectUrl) return;
    vid.muted = true;
    vid.volume = 0;
    const target =
      (Number.isFinite(sourceStartSec) ? sourceStartSec : 0) +
      (Number.isFinite(currentTime) ? currentTime : 0);
    const applySeek = () => {
      if (Number.isFinite(target) && Math.abs(vid.currentTime - target) > 0.08) {
        try {
          vid.currentTime = target;
        } catch {
          // Ignore seek errors
        }
      }
    };
    if (vid.readyState >= 1) {
      applySeek();
      return;
    }
    vid.addEventListener('loadedmetadata', applySeek, { once: true });
    return () => {
      vid.removeEventListener('loadedmetadata', applySeek);
    };
  }, [videoObjectUrl, sourceStartSec, currentTime]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const startBoxDrag = (
    role: BoxRole,
    handle: BoxDragHandle,
    e: ReactPointerEvent<HTMLElement>
  ) => {
    e.preventDefault();
    e.stopPropagation();
    setActiveBox(role);

    const container = stageRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    activeCleanupRef.current?.();

    const startX = e.clientX;
    const startY = e.clientY;
    const startBox: NormalizedCropBox =
      role === 'facecam' ? config.facecamBox : config.gameplayBox;
    const snapshotConfig = config;

    const onPointerMove = (moveEvent: PointerEvent) => {
      const dxNorm = (moveEvent.clientX - startX) / rect.width;
      const dyNorm = (moveEvent.clientY - startY) / rect.height;
      const nextBox = applyNormalizedBoxDrag(startBox, handle, dxNorm, dyNorm);
      onChange({
        ...snapshotConfig,
        enabled: true,
        ...(role === 'facecam' ? { facecamBox: nextBox } : { gameplayBox: nextBox }),
      });
    };

    const cleanup = () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
      if (activeCleanupRef.current === cleanup) {
        activeCleanupRef.current = null;
      }
    };

    const onPointerUp = () => {
      cleanup();
    };

    activeCleanupRef.current = cleanup;
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
  };

  const handleAutoDetectFacecam = async () => {
    if (isDetecting) return;
    detectAbortRef.current?.abort();
    const ctrl = new AbortController();
    detectAbortRef.current = ctrl;

    setIsDetecting(true);
    setDetectError(null);
    setAppliedAllMessage(null);
    console.info('[Cutline Split-Screen] Starting Auto-Detect Facecam scan...', {
      projectId,
      youtubeVideoId,
      hasVideoObjectUrl: Boolean(videoObjectUrl),
    });

    try {
      const result = await detectFacecamLayoutWithAI({
        sourceVideoId,
        projectId,
        youtubeVideoId,
        sourceUrl,
        videoObjectUrl,
        thumbnailUrl,
        startSec: sourceStartSec,
        endSec: sourceEndSec ?? sourceStartSec + 30,
        forceRefresh: true,
        signal: ctrl.signal,
      });
      if (ctrl.signal.aborted) return;

      console.info('[Cutline Split-Screen] Auto-Detect Facecam response:', {
        applicable: result.applicable,
        hasFacecam: result.hasFacecam,
        facecamStyle: result.facecamStyle,
        corner: result.corner,
        confidence: result.confidence,
        facecamBox: result.facecamBox,
        gameplayBox: result.gameplayBox,
      });

      setDetectionResult(result);
      if (result.applicable) {
        const baseConfig = latestConfigRef.current ?? config;
        onChange(applyDetectedFacecamToConfig(baseConfig, result));
      }
    } catch (err: unknown) {
      if (ctrl.signal.aborted) return;
      const msg =
        err instanceof Error
          ? err.message
          : 'Unable to scan this frame for a webcam. Pick a corner preset or drag Box 1 manually.';
      console.error('[Cutline Split-Screen] Auto-Detect Facecam failed:', msg);
      setDetectError(msg);
    } finally {
      if (detectAbortRef.current === ctrl) {
        detectAbortRef.current = null;
      }
      setIsDetecting(false);
    }
  };

  const handleApplyToAll = () => {
    if (!onApplyToAllProjectClips) return;
    onApplyToAllProjectClips(config);
    setAppliedAllMessage(`Applied layout to all ${siblingClipCount} clips from this video`);
  };

  const seamPercent = getSplitScreenSeamPercent(config);
  const splitTopPct = Math.round(config.splitRatio * 100);
  const splitBottomPct = 100 - splitTopPct;

  const renderDraggableBox = (role: BoxRole) => {
    const isFacecam = role === 'facecam';
    const box = isFacecam ? config.facecamBox : config.gameplayBox;
    const isFocused = activeBox === role;
    const borderColor = isFacecam ? 'border-[#22D3EE]' : 'border-[#10B981]';
    const fillColor = isFacecam ? 'bg-[#06B6D4]/15' : 'bg-[#10B981]/12';
    const badgeBg = isFacecam
      ? 'bg-[#0891B2] text-white'
      : 'bg-[#059669] text-white';
    const handleBg = isFacecam ? 'bg-[#22D3EE]' : 'bg-[#10B981]';

    return (
      <div
        key={role}
        role="region"
        aria-label={isFacecam ? 'Top facecam crop box' : 'Bottom gameplay crop box'}
        data-testid={isFacecam ? 'split-box-facecam' : 'split-box-gameplay'}
        onPointerDown={(e) => startBoxDrag(role, 'move', e)}
        className={`absolute border-2 cursor-move select-none transition-shadow ${borderColor} ${fillColor} ${
          isFocused
            ? 'z-20 shadow-[0_0_0_2px_rgba(255,255,255,0.85)]'
            : 'z-10 shadow-[0_0_0_1px_rgba(255,255,255,0.4)]'
        }`}
        style={{
          left: `${box.x * 100}%`,
          top: `${box.y * 100}%`,
          width: `${box.width * 100}%`,
          height: `${box.height * 100}%`,
        }}
      >
        <div
          className={`pointer-events-none absolute top-1.5 left-1.5 inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold tracking-tight shadow-sm ${badgeBg}`}
        >
          <span>{isFacecam ? 'Box 1 · Top: Facecam' : 'Box 2 · Bottom: Gameplay'}</span>
        </div>

        <div
          aria-hidden="true"
          className="pointer-events-none absolute bottom-1.5 right-1.5 rounded bg-black/75 px-1.5 py-0.5 font-mono text-[9px] tabular-nums text-white"
        >
          {Math.round(box.width * 100)}% × {Math.round(box.height * 100)}%
        </div>

        {BOX_HANDLES.map(({ handle, label, posClass, cursor }) => (
          <button
            key={handle}
            type="button"
            aria-label={`${isFacecam ? 'Facecam' : 'Gameplay'} ${label}`}
            onPointerDown={(e) => startBoxDrag(role, handle, e)}
            style={{ cursor }}
            className={`absolute z-10 border border-white shadow-sm focus:outline-none focus:ring-2 focus:ring-white ${handleBg} ${posClass}`}
          />
        ))}
      </div>
    );
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Gaming Split-Screen Dual Crop Setup"
      data-testid="split-screen-crop-overlay"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 sm:p-5 backdrop-blur-xs"
    >
      <div className="flex max-h-[94vh] w-full max-w-[1120px] flex-col overflow-hidden rounded-2xl border border-[#E6E3DD] bg-white shadow-2xl">
        {/* Header */}
        <header className="flex items-center justify-between gap-4 border-b border-[#EFECE7] px-5 py-3.5 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#141413] text-white">
              <Columns2 className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-[#141413] truncate">
                Gaming Split-Screen Setup · Facecam Top + Gameplay Bottom
              </h2>
              <p className="text-[11px] text-[#6B6862] truncate">
                Drag and resize Box 1 (Facecam) and Box 2 (Gameplay) on the 16:9 frame — live 9:16
                preview updates immediately.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() =>
                onChange({ ...DEFAULT_SPLIT_SCREEN_CONFIG, enabled: true })
              }
              className="inline-flex items-center gap-1 rounded-lg border border-[#E6E3DD] bg-white px-2.5 py-1.5 text-xs font-medium text-[#6B6862] hover:bg-[#FAF9F7] hover:text-[#141413]"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Reset</span>
            </button>
            <button
              type="button"
              data-testid="split-setup-done-btn"
              onClick={onClose}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#EA580C] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#D24B08]"
            >
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Done</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close split-screen setup"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#E6E3DD] text-[#6B6862] hover:bg-[#F4F2EE] hover:text-[#141413]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </header>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_270px] gap-6 items-start">
          {/* Left: Full 16:9 Dual-Box Interactive Source Frame + Controls */}
          <div className="space-y-4 min-w-0">
            {youtubeVideoId && !videoObjectUrl && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-[#6B6862]">
                  Source crop backdrop
                </span>
                <div
                  role="group"
                  aria-label="YouTube crop backdrop mode"
                  className="inline-flex rounded-lg bg-[#F4F2EE] p-0.5"
                >
                  <button
                    type="button"
                    data-testid="split-crop-source-mode-live"
                    aria-pressed={ytSourceMode === 'live'}
                    onClick={() => setYtSourceMode('live')}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                      ytSourceMode === 'live'
                        ? 'bg-white text-[#141413] shadow-xs'
                        : 'text-[#6B6862] hover:text-[#141413]'
                    }`}
                  >
                    Live Video Frame
                  </button>
                  <button
                    type="button"
                    data-testid="split-crop-source-mode-thumb"
                    aria-pressed={ytSourceMode === 'thumbnail'}
                    onClick={() => setYtSourceMode('thumbnail')}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                      ytSourceMode === 'thumbnail'
                        ? 'bg-white text-[#141413] shadow-xs'
                        : 'text-[#6B6862] hover:text-[#141413]'
                    }`}
                  >
                    Thumbnail
                  </button>
                </div>
              </div>
            )}

            <div
              ref={stageRef}
              data-testid="split-screen-source-canvas"
              className="relative aspect-video w-full overflow-hidden rounded-xl bg-[#09090B] ring-1 ring-black/15 select-none touch-none"
            >
              {videoObjectUrl ? (
                <video
                  ref={sourceVideoRef}
                  src={videoObjectUrl}
                  muted
                  playsInline
                  className="pointer-events-none h-full w-full object-contain"
                />
              ) : youtubeVideoId && ytSourceMode === 'live' ? (
                <>
                  <img
                    src={thumbnailUrl}
                    alt={title}
                    referrerPolicy="no-referrer"
                    className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-50"
                  />
                  <iframe
                    data-testid="split-crop-yt-live-iframe"
                    title={`${title} live crop frame`}
                    src={`https://www.youtube.com/embed/${youtubeVideoId}?start=${ytCropStartSec}&autoplay=1&controls=0&modestbranding=1&rel=0&playsinline=1&mute=1`}
                    allow="autoplay; encrypted-media; picture-in-picture"
                    className="pointer-events-none absolute inset-0 h-full w-full border-0"
                  />
                </>
              ) : (
                <img
                  src={thumbnailUrl}
                  alt={title}
                  referrerPolicy="no-referrer"
                  className="pointer-events-none h-full w-full object-cover"
                />
              )}

              {/* Subtle dim mask so crop boxes pop */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 bg-black/25"
              />

              {renderDraggableBox('gameplay')}
              {renderDraggableBox('facecam')}
            </div>

            {/* AI Auto-Detect Facecam + Status Bar */}
            <div className="rounded-xl border border-[#E6E3DD] bg-[#FAF9F7] p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    data-testid="auto-detect-facecam-btn"
                    disabled={isDetecting}
                    onClick={() => void handleAutoDetectFacecam()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#141413] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#2B2A28] disabled:opacity-70 transition-colors"
                  >
                    {isDetecting ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-[#22D3EE]" aria-hidden="true" />
                        <span>Scanning frame for webcam...</span>
                      </>
                    ) : (
                      <>
                        <ScanFace className="h-3.5 w-3.5 text-[#22D3EE]" aria-hidden="true" />
                        <span>Auto-Detect Facecam</span>
                      </>
                    )}
                  </button>

                  {detectionResult && (
                    <span
                      data-testid="facecam-detection-badge"
                      className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium ${
                        detectionResult.applicable
                          ? 'border-[#0891B2]/30 bg-[#ECFEFF] text-[#0E7490]'
                          : 'border-[#F59E0B]/40 bg-[#FFFBEB] text-[#92400E]'
                      }`}
                    >
                      {detectionResult.badgeLabel}
                    </span>
                  )}
                </div>

                {siblingClipCount > 1 && onApplyToAllProjectClips && (
                  <button
                    type="button"
                    data-testid="apply-facecam-all-clips-btn"
                    onClick={handleApplyToAll}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#E6E3DD] bg-white px-2.5 py-1.5 text-[11px] font-medium text-[#141413] hover:border-[#141413] transition-colors"
                  >
                    <CopyCheck className="h-3.5 w-3.5 text-[#059669]" aria-hidden="true" />
                    <span>Apply to All Clips from This Video ({siblingClipCount})</span>
                  </button>
                )}
              </div>

              {(detectError || (detectionResult && !detectionResult.applicable)) && (
                <div
                  role="status"
                  data-testid="facecam-detection-notice"
                  className="flex items-start gap-2 rounded-lg border border-[#F59E0B]/35 bg-[#FFFBEB] px-2.5 py-2 text-[11px] text-[#92400E]"
                >
                  <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5 text-[#D97706]" aria-hidden="true" />
                  <span>{detectError || detectionResult?.statusMessage}</span>
                </div>
              )}

              {!detectError && detectionResult?.applicable && (
                <p
                  data-testid="facecam-detection-notice"
                  className="text-[11px] text-[#0E7490]"
                >
                  {detectionResult.statusMessage}
                </p>
              )}

              {appliedAllMessage && (
                <p
                  role="status"
                  data-testid="apply-all-clips-confirmation"
                  className="text-[11px] font-medium text-[#059669]"
                >
                  {appliedAllMessage}
                </p>
              )}
            </div>

            {/* Quick Corner Presets */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#141413]">
                  Facecam corner presets
                </span>
                <button
                  type="button"
                  data-testid="split-swap-boxes-btn"
                  onClick={() => onChange(swapSplitScreenBoxes(config))}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#E6E3DD] bg-white px-2.5 py-1 text-[11px] font-medium text-[#141413] hover:bg-[#FAF9F7]"
                >
                  <ArrowUpDown className="h-3 w-3 text-[#EA580C]" aria-hidden="true" />
                  <span>Swap Top/Bottom</span>
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {SPLIT_SCREEN_FACECAM_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    data-testid={`split-preset-${preset.id}`}
                    onClick={() => onChange(applyFacecamCornerPreset(config, preset.id))}
                    className="rounded-lg border border-[#E6E3DD] bg-[#FAF9F7] px-2.5 py-1.5 text-[11px] font-medium text-[#141413] hover:border-[#141413] hover:bg-white transition-colors"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Split Ratio, Zoom & Divider Controls */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 rounded-xl border border-[#EFECE7] bg-[#FAF9F7] p-3.5">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label
                    htmlFor="modal-split-ratio"
                    className="text-xs font-medium text-[#141413]"
                  >
                    Split ratio
                  </label>
                  <span className="font-mono text-[11px] tabular-nums text-[#6B6862]">
                    {splitTopPct}/{splitBottomPct}
                  </span>
                </div>
                <input
                  id="modal-split-ratio"
                  data-testid="split-ratio-slider"
                  type="range"
                  min={MIN_SPLIT_RATIO}
                  max={MAX_SPLIT_RATIO}
                  step={0.01}
                  value={config.splitRatio}
                  onChange={(e) =>
                    onChange({
                      ...config,
                      splitRatio: Number(e.target.value),
                    })
                  }
                  className="w-full accent-[#141413]"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label
                    htmlFor="modal-facecam-zoom"
                    className="text-xs font-medium text-[#0891B2]"
                  >
                    Facecam zoom
                  </label>
                  <span className="font-mono text-[11px] tabular-nums text-[#6B6862]">
                    {config.facecamZoom.toFixed(2)}×
                  </span>
                </div>
                <input
                  id="modal-facecam-zoom"
                  data-testid="split-facecam-zoom-slider"
                  type="range"
                  min={MIN_PANE_ZOOM}
                  max={MAX_PANE_ZOOM}
                  step={0.05}
                  value={config.facecamZoom}
                  onChange={(e) =>
                    onChange({
                      ...config,
                      facecamZoom: Number(e.target.value),
                    })
                  }
                  className="w-full accent-[#0891B2]"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label
                    htmlFor="modal-gameplay-zoom"
                    className="text-xs font-medium text-[#059669]"
                  >
                    Gameplay zoom
                  </label>
                  <span className="font-mono text-[11px] tabular-nums text-[#6B6862]">
                    {config.gameplayZoom.toFixed(2)}×
                  </span>
                </div>
                <input
                  id="modal-gameplay-zoom"
                  data-testid="split-gameplay-zoom-slider"
                  type="range"
                  min={MIN_PANE_ZOOM}
                  max={MAX_PANE_ZOOM}
                  step={0.05}
                  value={config.gameplayZoom}
                  onChange={(e) =>
                    onChange({
                      ...config,
                      gameplayZoom: Number(e.target.value),
                    })
                  }
                  className="w-full accent-[#059669]"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <span className="text-xs font-medium text-[#6B6862]">Seam divider</span>
                <div
                  role="group"
                  aria-label="Seam divider style"
                  className="inline-flex rounded-lg bg-[#F4F2EE] p-0.5"
                >
                  {(
                    [
                      ['none', 'Seamless'],
                      ['thin-dark', 'Thin Dark'],
                      ['glow', 'Neon Glow'],
                    ] as Array<[SplitScreenDividerStyle, string]>
                  ).map(([styleId, label]) => (
                    <button
                      key={styleId}
                      type="button"
                      aria-pressed={config.dividerStyle === styleId}
                      onClick={() => onChange({ ...config, dividerStyle: styleId })}
                      className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                        config.dividerStyle === styleId
                          ? 'bg-white text-[#141413] shadow-xs'
                          : 'text-[#6B6862] hover:text-[#141413]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="button"
                data-testid="split-snap-captions-seam-btn"
                onClick={() => onSnapCaptionsToSeam(seamPercent)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#EA580C]/40 bg-[#FFF7ED] px-3 py-1.5 text-xs font-semibold text-[#9A3412] hover:bg-[#FFEDD5] transition-colors"
              >
                <Sparkles className="h-3.5 w-3.5 text-[#EA580C]" aria-hidden="true" />
                <span>Snap captions to {seamPercent}% seam (Streamer Seam Pop)</span>
              </button>
            </div>
          </div>

          {/* Right: Live 9:16 Split-Screen Preview */}
          <div className="flex flex-col items-center gap-2.5">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#6B6862]">
              Live 9:16 Split Preview
            </span>
            <div
              data-testid="split-screen-live-preview"
              className="relative aspect-[9/16] w-[240px] overflow-hidden rounded-2xl bg-black shadow-lg ring-1 ring-black/15"
            >
              <SplitScreenPreview
                config={config}
                aspectRatio="9:16"
                videoObjectUrl={videoObjectUrl}
                youtubeVideoId={youtubeVideoId}
                thumbnailUrl={thumbnailUrl}
                title={title}
                isPlaying={false}
                currentTime={currentTime}
                sourceStartSec={sourceStartSec}
                sourceEndSec={sourceEndSec ?? sourceStartSec + 30}
                forceMuted={true}
              />
              {captionWords.length > 0 && (
                <CaptionPreviewOverlay
                  words={captionWords}
                  activeWordId={activeWordId}
                  styleId={captionStyle}
                  animationId={captionAnimation}
                  customFontFamily={captionFontFamily}
                  positionY={captionPositionY}
                  mode="preview"
                  splitScreen={config}
                  isSplitScreen={true}
                />
              )}
            </div>
            <p className="text-center text-[11px] text-[#6B6862]">
              Top {splitTopPct}% Facecam · Bottom {splitBottomPct}% Gameplay
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

interface SplitScreenInspectorCardProps {
  config: SplitScreenConfig;
  isSplitEnabled: boolean;
  onToggleSplit: (enabled: boolean) => void;
  onChange: (nextConfig: SplitScreenConfig) => void;
  onOpenSetup: () => void;
  onSnapCaptionsToSeam: (seamPercent: number) => void;
}

export function SplitScreenInspectorCard({
  config: rawConfig,
  isSplitEnabled,
  onToggleSplit,
  onChange,
  onOpenSetup,
  onSnapCaptionsToSeam,
}: SplitScreenInspectorCardProps) {
  const config = normalizeSplitScreenConfig({ ...rawConfig, enabled: isSplitEnabled });
  const seamPercent = getSplitScreenSeamPercent(config);
  const topPct = Math.round(config.splitRatio * 100);

  return (
    <div
      data-testid="split-screen-inspector-card"
      className="space-y-3 rounded-xl border border-[#E6E3DD] bg-[#FAF9F7] p-3.5"
    >
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="text-xs font-semibold text-[#141413]">
            Gaming Split-Screen (9:16)
          </h3>
          <p className="text-[11px] text-[#6B6862]">
            Facecam top · Gameplay bottom
          </p>
        </div>
        <label className="inline-flex items-center gap-1.5 cursor-pointer text-xs font-medium text-[#141413]">
          <input
            type="checkbox"
            data-testid="gaming-split-toggle"
            checked={isSplitEnabled}
            onChange={(e) => onToggleSplit(e.target.checked)}
            className="h-4 w-4 accent-[#EA580C] rounded"
          />
          <span>{isSplitEnabled ? 'On' : 'Off'}</span>
        </label>
      </div>

      {isSplitEnabled && (
        <div className="space-y-3 border-t border-[#EAE6DE] pt-3">
          <button
            type="button"
            data-testid="open-split-screen-setup-btn"
            onClick={onOpenSetup}
            className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#141413] px-3 py-2 text-xs font-medium text-white hover:bg-[#2B2A28] transition-colors"
          >
            <Sliders className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Split-Screen Setup (Dual 16:9 Crop)</span>
          </button>

          <div className="grid grid-cols-2 gap-1.5">
            {SPLIT_SCREEN_FACECAM_PRESETS.slice(0, 4).map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => onChange(applyFacecamCornerPreset(config, preset.id))}
                className="rounded-md border border-[#E6E3DD] bg-white px-2 py-1 text-[11px] font-medium text-[#141413] hover:border-[#141413] transition-colors"
              >
                {preset.label}
              </button>
            ))}
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label
                htmlFor="inspector-split-ratio"
                className="text-[11px] font-medium text-[#141413]"
              >
                Split ratio
              </label>
              <span className="font-mono text-[10px] tabular-nums text-[#6B6862]">
                {topPct}/{100 - topPct}
              </span>
            </div>
            <input
              id="inspector-split-ratio"
              type="range"
              min={MIN_SPLIT_RATIO}
              max={MAX_SPLIT_RATIO}
              step={0.01}
              value={config.splitRatio}
              onChange={(e) =>
                onChange({ ...config, enabled: true, splitRatio: Number(e.target.value) })
              }
              className="w-full accent-[#141413]"
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <div className="flex items-center justify-between mb-0.5">
                <label
                  htmlFor="inspector-facecam-zoom"
                  className="text-[10px] font-medium text-[#0891B2]"
                >
                  Facecam
                </label>
                <span className="font-mono text-[10px] tabular-nums text-[#6B6862]">
                  {config.facecamZoom.toFixed(1)}×
                </span>
              </div>
              <input
                id="inspector-facecam-zoom"
                type="range"
                min={MIN_PANE_ZOOM}
                max={MAX_PANE_ZOOM}
                step={0.05}
                value={config.facecamZoom}
                onChange={(e) =>
                  onChange({
                    ...config,
                    enabled: true,
                    facecamZoom: Number(e.target.value),
                  })
                }
                className="w-full accent-[#0891B2]"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-0.5">
                <label
                  htmlFor="inspector-gameplay-zoom"
                  className="text-[10px] font-medium text-[#059669]"
                >
                  Gameplay
                </label>
                <span className="font-mono text-[10px] tabular-nums text-[#6B6862]">
                  {config.gameplayZoom.toFixed(1)}×
                </span>
              </div>
              <input
                id="inspector-gameplay-zoom"
                type="range"
                min={MIN_PANE_ZOOM}
                max={MAX_PANE_ZOOM}
                step={0.05}
                value={config.gameplayZoom}
                onChange={(e) =>
                  onChange({
                    ...config,
                    enabled: true,
                    gameplayZoom: Number(e.target.value),
                  })
                }
                className="w-full accent-[#059669]"
              />
            </div>
          </div>

          <div className="flex items-center justify-between gap-2">
            <div
              role="group"
              aria-label="Split divider"
              className="inline-flex rounded-md bg-[#EAE6DE] p-0.5"
            >
              {(
                [
                  ['none', 'None'],
                  ['thin-dark', 'Dark'],
                  ['glow', 'Glow'],
                ] as Array<[SplitScreenDividerStyle, string]>
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={config.dividerStyle === id}
                  onClick={() => onChange({ ...config, enabled: true, dividerStyle: id })}
                  className={`rounded px-2 py-0.5 text-[10px] font-medium ${
                    config.dividerStyle === id
                      ? 'bg-white text-[#141413] shadow-xs'
                      : 'text-[#6B6862] hover:text-[#141413]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => onChange(swapSplitScreenBoxes(config))}
              className="inline-flex items-center gap-1 rounded-md border border-[#E6E3DD] bg-white px-2 py-1 text-[10px] font-medium text-[#141413] hover:bg-[#F4F2EE]"
            >
              <ArrowUpDown className="h-3 w-3" aria-hidden="true" />
              <span>Swap</span>
            </button>
          </div>

          <button
            type="button"
            data-testid="inspector-snap-seam-captions-btn"
            onClick={() => onSnapCaptionsToSeam(seamPercent)}
            className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#EA580C]/40 bg-[#FFF7ED] px-2.5 py-1.5 text-[11px] font-semibold text-[#9A3412] hover:bg-[#FFEDD5] transition-colors"
          >
            <Sparkles className="h-3 w-3 text-[#EA580C]" aria-hidden="true" />
            <span>Position captions on {seamPercent}% seam</span>
          </button>
        </div>
      )}
    </div>
  );
}

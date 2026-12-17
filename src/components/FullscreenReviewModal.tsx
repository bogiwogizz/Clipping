import { useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import {
  Check,
  Crop,
  Eye,
  EyeOff,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {
  ColorGrade,
  CropRect,
  HighlightClip,
  MotionTransform,
  SourceProject,
  SubtitleWord,
  TextOverlay,
} from '../types';
import { formatTimecode } from '../utils/clipEngine';
import { formatPremiereTimecode } from '../utils/nleEngine';
import {
  computeCropRender,
  DEFAULT_CROP_RECT,
  formatCropSummary,
  isCropActive,
  normalizeCropRect,
} from '../utils/cropEngine';
import { CropOverlay } from './CropOverlay';
import { CaptionPreviewOverlay } from './CaptionPreviewOverlay';
import { SplitScreenPreview } from './SplitScreenPreview';
import {
  isSplitScreenActive,
  resolveClipSplitScreenConfig,
} from '../utils/splitScreenEngine';

interface FullscreenReviewModalProps {
  clip: HighlightClip;
  project: SourceProject | null;
  currentTime: number;
  isPlaying: boolean;
  playbackRate: number;
  showSafeArea: boolean;
  isCropMode: boolean;
  ytPlayStartSec: number;
  captionSyncOffsetSec: number;
  animationPreviewNonce?: number;
  activeWindow: { words: SubtitleWord[]; activeWordId: string | null };
  colorGrade: ColorGrade;
  motion: MotionTransform;
  lumetriFilter: string;
  mediaTransform: string;
  activeTextOverlays: TextOverlay[];
  videoRef: RefObject<HTMLVideoElement | null>;
  ytIframeRef: RefObject<HTMLIFrameElement | null>;
  onClose: () => void;
  onTogglePlay: () => void;
  onSeek: (timeSec: number) => void;
  onCycleSpeed: () => void;
  onToggleSafeArea: () => void;
  onToggleCropMode: () => void;
  onToggleMute: () => void;
  onNudgeCaptionOffset: (deltaSec: number) => void;
  onResetCaptionOffset: () => void;
  onChangeCrop: (nextCrop: CropRect) => void;
  onCommitCrop: (nextCrop: CropRect) => void;
  onResetCrop: () => void;
}

export function FullscreenReviewModal({
  clip,
  project,
  currentTime,
  isPlaying,
  playbackRate,
  showSafeArea,
  isCropMode,
  ytPlayStartSec,
  captionSyncOffsetSec,
  animationPreviewNonce = 0,
  activeWindow,
  colorGrade,
  motion,
  lumetriFilter,
  mediaTransform,
  activeTextOverlays,
  videoRef,
  ytIframeRef,
  onClose,
  onTogglePlay,
  onSeek,
  onCycleSpeed,
  onToggleSafeArea,
  onToggleCropMode,
  onToggleMute,
  onNudgeCaptionOffset,
  onResetCaptionOffset,
  onChangeCrop,
  onCommitCrop,
  onResetCrop,
}: FullscreenReviewModalProps) {
  const modalRootRef = useRef<HTMLDivElement | null>(null);
  const scrubRef = useRef<HTMLDivElement | null>(null);
  const scrubCleanupRef = useRef<(() => void) | null>(null);
  const ytHandshakeTimerRef = useRef<number | null>(null);
  const [isNativeFullscreen, setIsNativeFullscreen] = useState(false);

  const splitActive = isSplitScreenActive(clip);
  const splitConfig = resolveClipSplitScreenConfig(clip);

  const normalizedCrop = normalizeCropRect(clip.crop ?? DEFAULT_CROP_RECT);
  const cropRender = computeCropRender(normalizedCrop, { editing: isCropMode });
  const cropTransformPrefix =
    cropRender.zoomScale !== 1 ||
    cropRender.translateXPct !== 0 ||
    cropRender.translateYPct !== 0
      ? `translate(${cropRender.translateXPct}%, ${cropRender.translateYPct}%) scale(${cropRender.zoomScale}) `
      : '';
  const combinedTransform = `${cropTransformPrefix}${mediaTransform}`;

  useEffect(() => {
    const onFullscreenChange = () => {
      setIsNativeFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      scrubCleanupRef.current?.();
      scrubCleanupRef.current = null;
      if (ytHandshakeTimerRef.current !== null) {
        window.clearTimeout(ytHandshakeTimerRef.current);
        ytHandshakeTimerRef.current = null;
      }
      if (document.fullscreenElement && document.exitFullscreen) {
        document.exitFullscreen().catch(() => {});
      }
    };
  }, []);

  // Ensure uploaded <video> syncs immediately when handed off to fullscreen view
  useEffect(() => {
    const vid = videoRef.current;
    if (!vid || !clip.videoObjectUrl) return;
    vid.muted = Boolean(clip.audioMuted);
    const gainDb = clip.audioGainDb ?? 0;
    vid.volume = Math.max(0, Math.min(1, Math.pow(10, gainDb / 20) * 0.8));
    vid.playbackRate = Math.max(0.25, Math.min(4, playbackRate));
    const target = clip.sourceStartSec + currentTime;

    const applySeekAndPlay = () => {
      if (Number.isFinite(target) && Math.abs(vid.currentTime - target) > 0.06) {
        try {
          vid.currentTime = target;
        } catch {
          // Ignore seek errors before media is ready
        }
      }
      if (isPlaying && vid.paused) {
        vid.play().catch(() => {});
      }
    };

    if (vid.readyState >= 1) {
      applySeekAndPlay();
      return;
    }

    vid.addEventListener('loadedmetadata', applySeekAndPlay, { once: true });
    return () => {
      vid.removeEventListener('loadedmetadata', applySeekAndPlay);
    };
  }, [clip.id, clip.videoObjectUrl, clip.audioMuted, clip.audioGainDb, playbackRate]);

  const handleToggleNativeFullscreen = async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (modalRootRef.current?.requestFullscreen) {
        await modalRootRef.current.requestFullscreen();
      }
    } catch {
      // Sandboxed iframe environments may disallow native Fullscreen API; full-viewport theater remains active
    }
  };

  const handleScrubPointer = (clientX: number) => {
    const track = scrubRef.current;
    if (!track) return;
    const rect = track.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    onSeek(ratio * clip.durationSec);
  };

  const progressPct = clip.durationSec > 0 ? Math.min(100, (currentTime / clip.durationSec) * 100) : 0;

  // Maximize stage size while faithfully preserving output aspect ratio
  const stageAspectStyle =
    clip.aspectRatio === '9:16'
      ? 'aspect-[9/16] h-[min(70vh,640px)] max-w-[90vw]'
      : clip.aspectRatio === '1:1'
        ? 'aspect-square h-[min(68vh,600px)] max-w-[90vw]'
        : 'aspect-video w-[min(86vw,1040px)] max-h-[68vh]';

  return (
    <div
      ref={modalRootRef}
      role="dialog"
      aria-modal="true"
      aria-label={`Fullscreen clip review: ${clip.title}`}
      data-testid="fullscreen-review-modal"
      className="fixed inset-0 z-50 flex flex-col bg-[#0B0B0A] text-[#FAF9F7] select-none"
    >
      {/* Top Review Header */}
      <header className="flex items-center justify-between gap-4 border-b border-white/10 px-5 py-3 shrink-0">
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold text-white truncate">{clip.title}</h2>
          <p className="mt-0.5 text-[11px] text-white/60 tabular-nums truncate">
            <span>{clip.aspectRatio}</span>
            <span aria-hidden="true"> · </span>
            <span>{formatCropSummary(normalizedCrop)}</span>
            <span aria-hidden="true"> · </span>
            <span>{colorGrade.preset}</span>
            <span aria-hidden="true"> · </span>
            <span>
              {clip.segments.length} {clip.segments.length === 1 ? 'segment' : 'segments'}
            </span>
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onToggleCropMode}
            aria-pressed={isCropMode}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              isCropMode
                ? 'border-[#EA580C] bg-[#EA580C] text-white'
                : isCropActive(normalizedCrop)
                  ? 'border-white/30 bg-white/10 text-white hover:bg-white/15'
                  : 'border-white/15 bg-white/5 text-white/85 hover:bg-white/10'
            }`}
          >
            {isCropMode ? (
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Crop className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>{isCropMode ? 'Done cropping' : 'Crop'}</span>
          </button>

          {isCropMode && (
            <>
              <button
                type="button"
                aria-pressed={Boolean(normalizedCrop.zoomToFill)}
                onClick={() =>
                  onCommitCrop({
                    ...normalizedCrop,
                    zoomToFill: !normalizedCrop.zoomToFill,
                  })
                }
                className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  normalizedCrop.zoomToFill
                    ? 'border-white bg-white text-[#141413]'
                    : 'border-white/15 bg-white/5 text-white/85 hover:bg-white/10'
                }`}
              >
                Zoom to fill
              </button>
              <button
                type="button"
                onClick={onResetCrop}
                className="rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-xs font-medium text-white/80 hover:bg-white/10 whitespace-nowrap"
              >
                Reset crop
              </button>
            </>
          )}

          <button
            type="button"
            onClick={onToggleSafeArea}
            aria-pressed={showSafeArea}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              showSafeArea
                ? 'border-white bg-white text-[#141413]'
                : 'border-white/15 bg-white/5 text-white/85 hover:bg-white/10'
            }`}
          >
            {showSafeArea ? (
              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>Safe area</span>
          </button>

          <button
            type="button"
            onClick={() => void handleToggleNativeFullscreen()}
            aria-label={isNativeFullscreen ? 'Exit browser fullscreen' : 'Expand to monitor fullscreen'}
            title={isNativeFullscreen ? 'Exit browser fullscreen' : 'Expand to monitor fullscreen'}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/15 bg-white/5 text-white/85 hover:bg-white/15 transition-colors"
          >
            {isNativeFullscreen ? (
              <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Exit fullscreen review"
            className="inline-flex items-center gap-1.5 rounded-lg bg-white/12 px-3 py-1.5 text-xs font-medium text-white hover:bg-white/20 transition-colors whitespace-nowrap"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Close</span>
          </button>
        </div>
      </header>

      {/* Center High-Clarity Preview Stage */}
      <div className="flex-1 min-h-0 flex items-center justify-center p-4 sm:p-6">
        <div
          data-testid="fullscreen-preview-stage"
          className={`relative overflow-hidden rounded-2xl bg-black shadow-[0_24px_72px_rgba(0,0,0,0.65)] ring-1 ring-white/15 ${stageAspectStyle}`}
        >
          {/* Media Layer with Live Crop, Lumetri Grade & Motion */}
          <div
            data-testid="fullscreen-preview-media"
            className="absolute inset-0 h-full w-full"
            style={{
              filter: lumetriFilter,
              opacity: motion.opacity / 100,
              clipPath: cropRender.clipPath,
            }}
          >
            {clip.videoHidden ? (
              <div className="flex h-full w-full flex-col items-center justify-center bg-[#141413] text-center px-4">
                <EyeOff className="h-6 w-6 text-white/40 mb-2" aria-hidden="true" />
                <span className="font-mono text-xs text-white/60">Video track V1 hidden</span>
              </div>
            ) : splitActive ? (
              <SplitScreenPreview
                config={splitConfig}
                aspectRatio={clip.aspectRatio}
                videoObjectUrl={clip.videoObjectUrl}
                youtubeVideoId={clip.youtubeVideoId}
                thumbnailUrl={clip.thumbnailUrl}
                title={clip.title}
                isPlaying={isPlaying}
                currentTime={currentTime}
                sourceStartSec={clip.sourceStartSec}
                sourceEndSec={clip.sourceEndSec}
                playbackRate={playbackRate}
                audioMuted={Boolean(clip.audioMuted)}
                audioGainDb={clip.audioGainDb ?? 0}
                flipHorizontal={motion.flipHorizontal}
                ytPlayStartSec={ytPlayStartSec}
                primaryVideoRef={videoRef}
                primaryYtIframeRef={ytIframeRef}
                onPrimaryYtLoad={() => {
                  const sendHandshake = () => {
                    const win = ytIframeRef.current?.contentWindow;
                    if (!win) return;
                    win.postMessage(
                      JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }),
                      'https://www.youtube.com'
                    );
                    win.postMessage(
                      JSON.stringify({
                        event: 'command',
                        func: 'addEventListener',
                        args: ['onStateChange'],
                      }),
                      'https://www.youtube.com'
                    );
                  };
                  sendHandshake();
                  if (ytHandshakeTimerRef.current !== null) {
                    window.clearTimeout(ytHandshakeTimerRef.current);
                  }
                  ytHandshakeTimerRef.current = window.setTimeout(sendHandshake, 450);
                }}
                testId="fullscreen-split-screen-preview"
              />
            ) : clip.videoObjectUrl ? (
              <video
                ref={videoRef}
                src={clip.videoObjectUrl}
                playsInline
                muted={Boolean(clip.audioMuted)}
                className="h-full w-full object-cover"
                style={{
                  transform: combinedTransform,
                  transition: 'transform 180ms cubic-bezier(0.16, 1, 0.3, 1)',
                }}
              />
            ) : clip.youtubeVideoId && isPlaying ? (
              <div className="relative h-full w-full overflow-hidden bg-black">
                <img
                  src={clip.thumbnailUrl}
                  alt={clip.title}
                  referrerPolicy="no-referrer"
                  className="absolute inset-0 h-full w-full object-cover"
                  style={{ transform: combinedTransform }}
                />
                <iframe
                  ref={ytIframeRef}
                  key={`fs-${clip.id}-${ytPlayStartSec}`}
                  title={clip.title}
                  onLoad={() => {
                    const sendHandshake = () => {
                      const win = ytIframeRef.current?.contentWindow;
                      if (!win) return;
                      win.postMessage(
                        JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }),
                        'https://www.youtube.com'
                      );
                      win.postMessage(
                        JSON.stringify({
                          event: 'command',
                          func: 'addEventListener',
                          args: ['onStateChange'],
                        }),
                        'https://www.youtube.com'
                      );
                    };
                    sendHandshake();
                    if (ytHandshakeTimerRef.current !== null) {
                      window.clearTimeout(ytHandshakeTimerRef.current);
                    }
                    ytHandshakeTimerRef.current = window.setTimeout(sendHandshake, 450);
                  }}
                  src={`https://www.youtube.com/embed/${clip.youtubeVideoId}?start=${ytPlayStartSec}&end=${Math.ceil(
                    clip.sourceEndSec
                  )}&autoplay=1&controls=0&modestbranding=1&rel=0&playsinline=1&enablejsapi=1&origin=${encodeURIComponent(
                    window.location.origin
                  )}&mute=${clip.audioMuted ? 1 : 0}`}
                  allow="autoplay; encrypted-media; picture-in-picture"
                  className={`pointer-events-none absolute top-1/2 left-1/2 max-w-none border-0 ${
                    clip.aspectRatio === '16:9' ? 'h-full w-full' : 'h-full aspect-video'
                  }`}
                  style={{
                    transform: `translate(-50%, -50%) ${combinedTransform}`,
                  }}
                />
              </div>
            ) : (
              <img
                src={clip.thumbnailUrl}
                alt={clip.title}
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
                style={{
                  transform: combinedTransform,
                  transition: 'transform 200ms cubic-bezier(0.16, 1, 0.3, 1)',
                }}
              />
            )}
          </div>

          {/* Live Lumetri Vignette */}
          {colorGrade.vignette > 0 && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0"
              style={{
                background: `radial-gradient(circle, transparent 42%, rgba(0,0,0,${(
                  (colorGrade.vignette / 100) *
                  0.85
                ).toFixed(2)}) 100%)`,
              }}
            />
          )}

          {/* Contrast Scrim */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-black/35"
          />

          {/* Opening Hook Banner */}
          {clip.showHookBanner && currentTime <= 4.5 && (
            <div className="pointer-events-none absolute inset-x-6 top-8 flex justify-center">
              <div className="max-w-[90%] rounded-xl bg-white/95 px-4 py-2 text-center shadow-md">
                <p className="font-[var(--font-display)] text-base sm:text-lg font-bold leading-tight text-[#141413]">
                  {clip.hookTitle}
                </p>
              </div>
            </div>
          )}

          {/* Custom Text Overlays */}
          {activeTextOverlays.map((ov) => (
            <div
              key={ov.id}
              className="pointer-events-none absolute inset-x-4 flex justify-center text-center"
              style={{ top: `${ov.positionY}%`, transform: 'translateY(-50%)' }}
            >
              <span
                className="rounded-lg bg-black/60 px-3 py-1.5 font-[var(--font-display)] font-bold leading-tight shadow-sm"
                style={{
                  color: ov.color,
                  fontSize: `${Math.round(ov.fontSize * 1.35)}px`,
                }}
              >
                {ov.text}
              </span>
            </div>
          ))}

          {/* Word-by-Word Live Captions (scaled for full-screen legibility) */}
          {clip.autoCaptionsEnabled !== false && activeWindow.words.length > 0 && (
            <CaptionPreviewOverlay
              words={activeWindow.words}
              activeWordId={activeWindow.activeWordId}
              styleId={clip.captionStyle}
              animationId={clip.captionAnimation}
              animationPreviewNonce={animationPreviewNonce}
              customFontFamily={clip.captionFontFamily}
              positionY={clip.captionPositionY}
              mode="fullscreen"
              splitScreen={splitConfig}
              isSplitScreen={splitActive}
              testId="fullscreen-caption-overlay"
            />
          )}

          {/* Platform Safe-Area Guide */}
          {showSafeArea && clip.aspectRatio === '9:16' && !isCropMode && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 border border-dashed border-white/25"
            >
              <div className="absolute right-4 bottom-28 flex flex-col gap-3.5 opacity-45">
                <div className="h-9 w-9 rounded-full border border-white/70" />
                <div className="h-9 w-9 rounded-full border border-white/70" />
                <div className="h-9 w-9 rounded-full border border-white/70" />
              </div>
              <div className="absolute inset-x-4 bottom-4 h-14 rounded-lg border border-dashed border-white/40 flex items-center justify-center">
                <span className="font-mono text-[11px] text-white/70">Platform UI safe zone</span>
              </div>
            </div>
          )}

          {/* Interactive Crop Handles inside Fullscreen */}
          {isCropMode && (
            <CropOverlay
              crop={normalizedCrop}
              onChange={onChangeCrop}
              onCommit={onCommitCrop}
            />
          )}
        </div>
      </div>

      {/* Bottom Transport & Scrub Bar */}
      <footer className="border-t border-white/10 bg-[#121210] px-5 py-3.5 shrink-0 space-y-3">
        {/* Interactive Timeline Scrubber with Segment Cut Ticks */}
        <div className="mx-auto max-w-4xl">
          <div
            ref={scrubRef}
            role="slider"
            tabIndex={0}
            aria-label="Fullscreen timeline scrubber"
            aria-valuemin={0}
            aria-valuemax={Math.round(clip.durationSec * 10) / 10}
            aria-valuenow={Math.round(currentTime * 10) / 10}
            onPointerDown={(e) => {
              scrubCleanupRef.current?.();
              handleScrubPointer(e.clientX);
              const onMove = (ev: PointerEvent) => handleScrubPointer(ev.clientX);
              const cleanup = () => {
                window.removeEventListener('pointermove', onMove);
                window.removeEventListener('pointerup', cleanup);
                window.removeEventListener('pointercancel', cleanup);
                if (scrubCleanupRef.current === cleanup) {
                  scrubCleanupRef.current = null;
                }
              };
              scrubCleanupRef.current = cleanup;
              window.addEventListener('pointermove', onMove);
              window.addEventListener('pointerup', cleanup);
              window.addEventListener('pointercancel', cleanup);
            }}
            className="relative h-6 flex items-center cursor-pointer group"
          >
            <div className="relative h-2 w-full rounded-full bg-white/15 overflow-hidden">
              {/* Disabled segment gaps */}
              {clip.segments
                .filter((s) => !s.enabled)
                .map((seg) => (
                  <div
                    key={seg.id}
                    className="absolute inset-y-0 bg-red-500/45"
                    style={{
                      left: `${(seg.startSec / Math.max(1, clip.durationSec)) * 100}%`,
                      width: `${((seg.endSec - seg.startSec) / Math.max(1, clip.durationSec)) * 100}%`,
                    }}
                  />
                ))}
              {/* Active playback progress */}
              <div
                className="h-full bg-[#EA580C]"
                style={{ width: `${progressPct}%` }}
              />
              {/* Segment cut dividers */}
              {clip.segments.slice(1).map((seg) => (
                <div
                  key={seg.id}
                  aria-hidden="true"
                  className="absolute inset-y-0 w-0.5 bg-black/80"
                  style={{ left: `${(seg.startSec / Math.max(1, clip.durationSec)) * 100}%` }}
                />
              ))}
            </div>
            {/* Playhead thumb */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 -translate-y-1/2 -translate-x-1/2 h-3.5 w-3.5 rounded-full bg-white shadow ring-2 ring-[#EA580C]"
              style={{ left: `${progressPct}%` }}
            />
          </div>
        </div>

        {/* Transport Controls Row */}
        <div className="mx-auto max-w-4xl flex flex-wrap items-center justify-between gap-3">
          {/* Left: Timecode */}
          <div className="flex items-center gap-2.5 font-mono text-xs tabular-nums text-white/85 min-w-[170px]">
            <span>{formatPremiereTimecode(currentTime)}</span>
            <span className="text-white/40">/ {formatTimecode(clip.durationSec, true)}</span>
          </div>

          {/* Center: Core Transport Buttons */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onCycleSpeed}
              aria-label={`Fullscreen playback speed ${playbackRate}x`}
              className="rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 font-mono text-xs text-white/85 hover:bg-white/10 tabular-nums"
            >
              {playbackRate}×
            </button>

            <button
              type="button"
              onClick={() => onSeek(0)}
              aria-label="Restart clip from start"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-white/75 hover:bg-white/10 hover:text-white"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => onSeek(Math.max(0, currentTime - 1))}
              aria-label="Step back 1 second"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-white/75 hover:bg-white/10 hover:text-white"
            >
              <SkipBack className="h-4 w-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={onTogglePlay}
              aria-label={isPlaying ? 'Pause fullscreen preview' : 'Play fullscreen preview'}
              className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-[#EA580C] text-white hover:bg-[#D24B08] transition-colors"
            >
              {isPlaying ? (
                <Pause className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Play className="h-4 w-4 translate-x-[1px]" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              onClick={() => onSeek(Math.min(clip.durationSec, currentTime + 1))}
              aria-label="Step forward 1 second"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-white/75 hover:bg-white/10 hover:text-white"
            >
              <SkipForward className="h-4 w-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={onToggleMute}
              aria-label={clip.audioMuted ? 'Unmute audio' : 'Mute audio'}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-white/75 hover:bg-white/10 hover:text-white"
            >
              {clip.audioMuted ? (
                <VolumeX className="h-4 w-4 text-[#FB923C]" aria-hidden="true" />
              ) : (
                <Volume2 className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          </div>

          {/* Right: Quick Caption Sync Nudge */}
          <div className="flex items-center gap-1.5 text-[11px]">
            <span className="text-white/50">Sync</span>
            <button
              type="button"
              onClick={() => onNudgeCaptionOffset(-0.2)}
              aria-label="Shift captions 0.2s earlier"
              className="rounded border border-white/15 bg-white/5 px-2 py-1 font-mono text-white/85 hover:bg-white/10"
            >
              -0.2s
            </button>
            <button
              type="button"
              onClick={onResetCaptionOffset}
              title="Reset caption sync offset"
              className="min-w-[42px] text-center font-mono tabular-nums text-white/80 hover:text-white"
            >
              {captionSyncOffsetSec > 0
                ? `+${captionSyncOffsetSec.toFixed(1)}s`
                : `${captionSyncOffsetSec.toFixed(1)}s`}
            </button>
            <button
              type="button"
              onClick={() => onNudgeCaptionOffset(0.2)}
              aria-label="Shift captions 0.2s later"
              className="rounded border border-white/15 bg-white/5 px-2 py-1 font-mono text-white/85 hover:bg-white/10"
            >
              +0.2s
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}

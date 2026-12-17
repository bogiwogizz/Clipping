import { useEffect, useMemo, useRef, useState } from 'react';
import type { RefObject } from 'react';
import type { AspectRatioMode, SplitScreenConfig } from '../types';
import {
  computeSplitScreenFramePlan,
  normalizeSplitScreenConfig,
  type PaneCoverFrame,
} from '../utils/splitScreenEngine';

interface SplitScreenPreviewProps {
  config: SplitScreenConfig;
  aspectRatio: AspectRatioMode;
  videoObjectUrl?: string;
  youtubeVideoId?: string;
  thumbnailUrl: string;
  secondaryThumbnailUrl?: string;
  title: string;
  isPlaying: boolean;
  currentTime: number;
  sourceStartSec: number;
  sourceEndSec: number;
  playbackRate?: number;
  audioMuted?: boolean;
  audioGainDb?: number;
  forceMuted?: boolean;
  flipHorizontal?: boolean;
  ytPlayStartSec?: number;
  /** Primary video ref managed by parent Studio / Fullscreen clock; ONLY this element plays audio when unmuted */
  primaryVideoRef?: RefObject<HTMLVideoElement | null>;
  primaryYtIframeRef?: RefObject<HTMLIFrameElement | null>;
  onPrimaryYtLoad?: () => void;
  testId?: string;
}

function getOutputDimensionsForAspect(aspectRatio: AspectRatioMode): {
  width: number;
  height: number;
} {
  if (aspectRatio === '1:1') return { width: 1080, height: 1080 };
  if (aspectRatio === '16:9') return { width: 1920, height: 1080 };
  return { width: 1080, height: 1920 };
}

function paneMediaStyle(
  frame: PaneCoverFrame,
  flipHorizontal?: boolean
): React.CSSProperties {
  return {
    position: 'absolute',
    width: `${frame.css.widthPct}%`,
    height: `${frame.css.heightPct}%`,
    left: `${frame.css.leftPct}%`,
    top: `${frame.css.topPct}%`,
    maxWidth: 'none',
    maxHeight: 'none',
    objectFit: 'fill',
    transform: flipHorizontal ? 'scaleX(-1)' : undefined,
    transformOrigin: 'center center',
  };
}

export function SplitScreenPreview({
  config: rawConfig,
  aspectRatio,
  videoObjectUrl,
  youtubeVideoId,
  thumbnailUrl,
  secondaryThumbnailUrl,
  title,
  isPlaying,
  currentTime,
  sourceStartSec,
  sourceEndSec,
  playbackRate = 1,
  audioMuted = false,
  audioGainDb = 0,
  forceMuted = false,
  flipHorizontal = false,
  ytPlayStartSec = 0,
  primaryVideoRef,
  primaryYtIframeRef,
  onPrimaryYtLoad,
  testId = 'split-screen-preview',
}: SplitScreenPreviewProps) {
  const internalPrimaryRef = useRef<HTMLVideoElement | null>(null);
  const resolvedPrimaryRef = primaryVideoRef ?? internalPrimaryRef;
  const secondaryVideoRef = useRef<HTMLVideoElement | null>(null);
  const internalPrimaryYtRef = useRef<HTMLIFrameElement | null>(null);
  const resolvedPrimaryYtRef = primaryYtIframeRef ?? internalPrimaryYtRef;
  const secondaryYtIframeRef = useRef<HTMLIFrameElement | null>(null);
  const topYtLoadedRef = useRef<boolean>(false);
  const bottomYtLoadedRef = useRef<boolean>(false);

  const isYouTubeSplit = Boolean(youtubeVideoId && !videoObjectUrl);

  const [topSourceDims, setTopSourceDims] = useState<{ width: number; height: number }>({
    width: 1920,
    height: 1080,
  });
  const [bottomSourceDims, setBottomSourceDims] = useState<{ width: number; height: number }>({
    width: 1920,
    height: 1080,
  });

  // Always lock source aspect to 16:9 for YouTube so 4:3 thumbnails (480x360) never distort iframe geometry
  useEffect(() => {
    if (isYouTubeSplit) {
      setTopSourceDims({ width: 1920, height: 1080 });
      setBottomSourceDims({ width: 1920, height: 1080 });
    }
  }, [isYouTubeSplit, youtubeVideoId]);

  useEffect(() => {
    topYtLoadedRef.current = false;
    bottomYtLoadedRef.current = false;
  }, [youtubeVideoId, isPlaying, ytPlayStartSec]);

  const config = useMemo(() => normalizeSplitScreenConfig(rawConfig), [rawConfig]);
  const outputDims = useMemo(() => getOutputDimensionsForAspect(aspectRatio), [aspectRatio]);

  const topPlan = useMemo(
    () =>
      computeSplitScreenFramePlan({
        sourceWidth: topSourceDims.width,
        sourceHeight: topSourceDims.height,
        outputWidth: outputDims.width,
        outputHeight: outputDims.height,
        config,
      }),
    [topSourceDims.width, topSourceDims.height, outputDims.width, outputDims.height, config]
  );

  const bottomPlan = useMemo(
    () =>
      computeSplitScreenFramePlan({
        sourceWidth: bottomSourceDims.width,
        sourceHeight: bottomSourceDims.height,
        outputWidth: outputDims.width,
        outputHeight: outputDims.height,
        config,
      }),
    [bottomSourceDims.width, bottomSourceDims.height, outputDims.width, outputDims.height, config]
  );

  // Enforce strictly muted audio on the secondary (bottom) video element at all times
  useEffect(() => {
    const sec = secondaryVideoRef.current;
    if (!sec) return;
    sec.muted = true;
    sec.volume = 0;
  }, [videoObjectUrl, config.enabled]);

  // Apply mute & gain on primary video when self-managed (e.g. inside interactive setup preview)
  useEffect(() => {
    const prim = resolvedPrimaryRef.current;
    if (!prim || !videoObjectUrl) return;
    prim.muted = Boolean(audioMuted || forceMuted);
    prim.volume = Math.max(0, Math.min(1, Math.pow(10, audioGainDb / 20) * 0.8));
    prim.playbackRate = Math.max(0.25, Math.min(4, playbackRate));
  }, [resolvedPrimaryRef, videoObjectUrl, audioMuted, forceMuted, audioGainDb, playbackRate]);

  // Keep secondary video frame-locked to the primary video (or playhead when paused / forceMuted)
  useEffect(() => {
    if (!videoObjectUrl) return;
    const prim = resolvedPrimaryRef.current;
    const sec = secondaryVideoRef.current;
    if (!sec) return;

    sec.muted = true;
    sec.volume = 0;
    sec.playbackRate = Math.max(0.25, Math.min(4, playbackRate));

    const targetAbsSec =
      (Number.isFinite(sourceStartSec) ? sourceStartSec : 0) +
      (Number.isFinite(currentTime) ? currentTime : 0);

    const alignSecondaryToPrimary = () => {
      const masterTime =
        prim && prim.readyState >= 1 && Number.isFinite(prim.currentTime)
          ? prim.currentTime
          : targetAbsSec;
      if (sec.readyState >= 1 && Number.isFinite(masterTime)) {
        if (Math.abs(sec.currentTime - masterTime) > 0.035) {
          try {
            sec.currentTime = masterTime;
          } catch {
            // Ignore seek before ready
          }
        }
      }
    };

    alignSecondaryToPrimary();

    if (!prim) return;

    const handleSeek = () => alignSecondaryToPrimary();
    const handlePlay = () => {
      sec.muted = true;
      alignSecondaryToPrimary();
      if (sec.paused) {
        sec.play().catch(() => {});
      }
    };
    const handlePause = () => {
      if (!sec.paused) sec.pause();
      alignSecondaryToPrimary();
    };
    const handleRateChange = () => {
      sec.playbackRate = prim.playbackRate;
    };

    prim.addEventListener('seeking', handleSeek);
    prim.addEventListener('seeked', handleSeek);
    prim.addEventListener('play', handlePlay);
    prim.addEventListener('pause', handlePause);
    prim.addEventListener('ratechange', handleRateChange);

    if (isPlaying && !prim.paused && sec.paused) {
      sec.play().catch(() => {});
    } else if ((!isPlaying || prim.paused) && !sec.paused) {
      sec.pause();
    }

    let rafId = 0;
    const syncLoop = () => {
      if (prim && sec && !prim.paused) {
        if (sec.paused) {
          sec.play().catch(() => {});
        }
        if (Math.abs(sec.currentTime - prim.currentTime) > 0.04) {
          try {
            sec.currentTime = prim.currentTime;
          } catch {
            // Ignore
          }
        }
        if (Math.abs(sec.playbackRate - prim.playbackRate) > 0.02) {
          sec.playbackRate = prim.playbackRate;
        }
      }
      rafId = requestAnimationFrame(syncLoop);
    };

    if (isPlaying) {
      rafId = requestAnimationFrame(syncLoop);
    }

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      prim.removeEventListener('seeking', handleSeek);
      prim.removeEventListener('seeked', handleSeek);
      prim.removeEventListener('play', handlePlay);
      prim.removeEventListener('pause', handlePause);
      prim.removeEventListener('ratechange', handleRateChange);
    };
  }, [
    resolvedPrimaryRef,
    videoObjectUrl,
    isPlaying,
    currentTime,
    sourceStartSec,
    playbackRate,
  ]);

  // Also sync external currentTime when primaryVideoRef is self-managed & paused (e.g. Crop Setup preview)
  useEffect(() => {
    if (!videoObjectUrl || primaryVideoRef) return;
    const prim = resolvedPrimaryRef.current;
    if (!prim || prim.readyState < 1) return;
    const target =
      (Number.isFinite(sourceStartSec) ? sourceStartSec : 0) +
      (Number.isFinite(currentTime) ? currentTime : 0);
    if (!isPlaying && Math.abs(prim.currentTime - target) > 0.06) {
      try {
        prim.currentTime = target;
      } catch {
        // Ignore seek error
      }
    }
  }, [resolvedPrimaryRef, primaryVideoRef, videoObjectUrl, currentTime, sourceStartSec, isPlaying]);

  const sendYtCommand = (
    iframe: HTMLIFrameElement | null,
    isLoaded: boolean,
    func: string,
    args: unknown[] = []
  ) => {
    if (!isLoaded) return;
    const win = iframe?.contentWindow;
    if (!win) return;
    try {
      win.postMessage(
        JSON.stringify({
          event: 'command',
          func,
          args,
        }),
        'https://www.youtube.com'
      );
    } catch {
      // Ignore transient origin mismatch while iframe redirects
    }
  };

  const syncYoutubePanes = () => {
    if (!isYouTubeSplit || !isPlaying) return;
    if (topYtLoadedRef.current) {
      const topWin = resolvedPrimaryYtRef.current;
      sendYtCommand(topWin, true, 'playVideo');
      if (audioMuted || forceMuted) {
        sendYtCommand(topWin, true, 'mute');
      } else {
        sendYtCommand(topWin, true, 'unMute');
        sendYtCommand(topWin, true, 'setVolume', [
          Math.max(20, Math.min(100, Math.round(85 + audioGainDb * 2))),
        ]);
      }
    }
    if (bottomYtLoadedRef.current) {
      const botWin = secondaryYtIframeRef.current;
      sendYtCommand(botWin, true, 'mute');
      sendYtCommand(botWin, true, 'playVideo');
    }
  };

  // Sync mute/audio and play/pause commands across both loaded YouTube iframes when state changes
  useEffect(() => {
    if (!isYouTubeSplit) return;
    if (!isPlaying) {
      sendYtCommand(resolvedPrimaryYtRef.current, topYtLoadedRef.current, 'pauseVideo');
      sendYtCommand(secondaryYtIframeRef.current, bottomYtLoadedRef.current, 'pauseVideo');
      return;
    }
    syncYoutubePanes();
  }, [isYouTubeSplit, isPlaying, audioMuted, forceMuted, audioGainDb]);

  // Sync seek changes to secondary (bottom) YouTube iframe when currentTime jumps
  const lastSyncedSeekRef = useRef<number>(-1);
  useEffect(() => {
    if (!isYouTubeSplit || !isPlaying) return;
    const absTarget =
      (Number.isFinite(sourceStartSec) ? sourceStartSec : 0) +
      (Number.isFinite(currentTime) ? currentTime : 0);
    if (
      lastSyncedSeekRef.current >= 0 &&
      Math.abs(absTarget - lastSyncedSeekRef.current) > 1.35
    ) {
      sendYtCommand(resolvedPrimaryYtRef.current, topYtLoadedRef.current, 'seekTo', [
        absTarget,
        true,
      ]);
      sendYtCommand(secondaryYtIframeRef.current, bottomYtLoadedRef.current, 'seekTo', [
        absTarget,
        true,
      ]);
    }
    lastSyncedSeekRef.current = absTarget;
  }, [isYouTubeSplit, isPlaying, currentTime, sourceStartSec]);

  const topHeightPct = `${(topPlan.splitRatio * 100).toFixed(2)}%`;
  const bottomHeightPct = `${((1 - topPlan.splitRatio) * 100).toFixed(2)}%`;
  const origin =
    typeof window !== 'undefined' ? encodeURIComponent(window.location.origin) : '';

  const renderPaneMedia = (pane: 'top' | 'bottom', frame: PaneCoverFrame) => {
    const isTop = pane === 'top';
    const thumbSrc = isTop ? thumbnailUrl : secondaryThumbnailUrl || thumbnailUrl;
    const setDims = isTop ? setTopSourceDims : setBottomSourceDims;

    if (videoObjectUrl) {
      return (
        <video
          ref={isTop ? resolvedPrimaryRef : secondaryVideoRef}
          data-testid={isTop ? 'split-pane-top-video' : 'split-pane-bottom-video'}
          src={videoObjectUrl}
          playsInline
          muted={isTop ? Boolean(audioMuted || forceMuted) : true}
          onLoadedMetadata={(e) => {
            const vid = e.currentTarget;
            if (!isTop) {
              vid.muted = true;
              vid.volume = 0;
            }
            if (vid.videoWidth > 0 && vid.videoHeight > 0) {
              setDims({ width: vid.videoWidth, height: vid.videoHeight });
            }
          }}
          onPlay={(e) => {
            if (!isTop) {
              e.currentTarget.muted = true;
              e.currentTarget.volume = 0;
            }
          }}
          style={paneMediaStyle(frame, flipHorizontal)}
        />
      );
    }

    if (youtubeVideoId && isPlaying) {
      // Start BOTH YouTube iframes muted so browsers never block unmuted autoplay and freeze the top pane;
      // top pane is unmuted cleanly via postMessage once playing if audio isn't muted.
      const ytUrl = `https://www.youtube.com/embed/${youtubeVideoId}?start=${ytPlayStartSec}&end=${Math.ceil(
        sourceEndSec
      )}&autoplay=1&controls=0&modestbranding=1&rel=0&playsinline=1&enablejsapi=1&origin=${origin}&mute=1`;
      return (
        <>
          <img
            src={thumbSrc}
            alt={isTop ? `${title} facecam` : `${title} gameplay`}
            referrerPolicy="no-referrer"
            style={paneMediaStyle(frame, flipHorizontal)}
          />
          <iframe
            ref={isTop ? resolvedPrimaryYtRef : secondaryYtIframeRef}
            key={`split-yt-${pane}-${youtubeVideoId}-${ytPlayStartSec}`}
            title={isTop ? `${title} (Facecam)` : `${title} (Gameplay)`}
            onLoad={() => {
              if (isTop) {
                topYtLoadedRef.current = true;
              } else {
                bottomYtLoadedRef.current = true;
              }
              const iframe = isTop ? resolvedPrimaryYtRef.current : secondaryYtIframeRef.current;
              const win = iframe?.contentWindow;
              if (win) {
                try {
                  win.postMessage(
                    JSON.stringify({ event: 'listening', id: isTop ? 1 : 2, channel: 'widget' }),
                    'https://www.youtube.com'
                  );
                } catch {
                  // Ignore if not yet youtube.com origin
                }
              }
              if (isTop) {
                onPrimaryYtLoad?.();
                window.setTimeout(() => {
                  syncYoutubePanes();
                }, 260);
              } else {
                sendYtCommand(iframe, true, 'mute');
                sendYtCommand(iframe, true, 'playVideo');
              }
            }}
            src={ytUrl}
            allow="autoplay; encrypted-media; picture-in-picture"
            className="pointer-events-none border-0"
            style={paneMediaStyle(frame, flipHorizontal)}
          />
        </>
      );
    }

    return (
      <img
        src={thumbSrc}
        alt={isTop ? `${title} facecam` : `${title} gameplay`}
        referrerPolicy="no-referrer"
        onLoad={(e) => {
          if (isYouTubeSplit) return;
          const img = e.currentTarget;
          if (img.naturalWidth > 0 && img.naturalHeight > 0) {
            setDims({ width: img.naturalWidth, height: img.naturalHeight });
          }
        }}
        style={paneMediaStyle(frame, flipHorizontal)}
      />
    );
  };

  return (
    <div
      data-testid={testId}
      data-split-ratio={config.splitRatio.toFixed(2)}
      data-divider-style={config.dividerStyle}
      className="absolute inset-0 h-full w-full overflow-hidden bg-black"
    >
      {/* Top Pane: Streamer Facecam */}
      <div
        data-testid="split-pane-top"
        className="absolute inset-x-0 top-0 overflow-hidden bg-black"
        style={{ height: topHeightPct }}
      >
        {renderPaneMedia('top', topPlan.top)}
      </div>

      {/* Bottom Pane: Gameplay */}
      <div
        data-testid="split-pane-bottom"
        className="absolute inset-x-0 overflow-hidden bg-black"
        style={{ top: topHeightPct, height: bottomHeightPct }}
      >
        {renderPaneMedia('bottom', bottomPlan.bottom)}
      </div>

      {/* Seam Divider */}
      {config.dividerStyle === 'thin-dark' && (
        <div
          aria-hidden="true"
          data-testid="split-seam-divider"
          className="pointer-events-none absolute inset-x-0 z-[5] h-[2px] -translate-y-1/2 bg-[#09090B]"
          style={{ top: topHeightPct }}
        />
      )}
      {config.dividerStyle === 'glow' && (
        <div
          aria-hidden="true"
          data-testid="split-seam-divider"
          className="pointer-events-none absolute inset-x-0 z-[5] h-[2px] -translate-y-1/2"
          style={{
            top: topHeightPct,
            background: 'linear-gradient(90deg, #22D3EE 0%, #A855F7 50%, #F97316 100%)',
            boxShadow: '0 0 10px rgba(34, 211, 238, 0.8), 0 0 14px rgba(168, 85, 247, 0.65)',
          }}
        />
      )}
    </div>
  );
}

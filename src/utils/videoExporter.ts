import type {
  AspectRatioMode,
  HighlightClip,
  NormalizedCropBox,
  SplitScreenDividerStyle,
} from '../types';
import { applyCaptionSyncOffset, getSyncedSubtitleWindow } from './captionSync';
import { getCaptionStylePreset, getCaptionFontStack } from './captionStyles';
import { clamp } from './clipEngine';
import { normalizeCropRect } from './cropEngine';
import { getStreamerSeamPopAccent, getViralSprintWordAccent } from './editingPresets';
import { buildLumetriCssFilter, DEFAULT_COLOR_GRADE, DEFAULT_MOTION_TRANSFORM } from './nleEngine';
import {
  computePaneCoverFrame,
  computeSplitScreenFramePlan,
  getSplitScreenSeamPercent,
  isSplitScreenActive,
  resolveClipSplitScreenConfig,
  type PaneCoverFrame,
  type SplitScreenFramePlan,
} from './splitScreenEngine';

export function resolveExportDimensions(aspectRatio: AspectRatioMode): {
  width: number;
  height: number;
} {
  if (aspectRatio === '1:1') return { width: 1080, height: 1080 };
  if (aspectRatio === '16:9') return { width: 1920, height: 1080 };
  return { width: 1080, height: 1920 };
}

export interface CanvasExportPlan {
  width: number;
  height: number;
  mode: 'split-screen' | 'standard';
  dividerStyle: SplitScreenDividerStyle;
  splitPlan?: SplitScreenFramePlan;
  standardFrame?: PaneCoverFrame;
}

export function buildStandardSourceBox(clip: Pick<HighlightClip, 'crop' | 'cropOffsetX'>): NormalizedCropBox {
  const crop = normalizeCropRect(clip.crop);
  const visibleW = Math.max(0.2, (100 - crop.left - crop.right) / 100);
  const visibleH = Math.max(0.2, (100 - crop.top - crop.bottom) / 100);
  const panShiftX = clamp((clip.cropOffsetX || 0) / 100, -0.3, 0.3);
  const rawX = crop.left / 100 + panShiftX * (1 - visibleW);
  const x = clamp(rawX, 0, Math.max(0, 1 - visibleW));
  const y = clamp(crop.top / 100, 0, Math.max(0, 1 - visibleH));
  return { x, y, width: visibleW, height: visibleH };
}

export function buildCanvasExportPlan(params: {
  clip: HighlightClip;
  sourceWidth: number;
  sourceHeight: number;
}): CanvasExportPlan {
  const { width, height } = resolveExportDimensions(params.clip.aspectRatio);
  const sourceW = Math.max(2, params.sourceWidth || 1920);
  const sourceH = Math.max(2, params.sourceHeight || 1080);

  if (isSplitScreenActive(params.clip)) {
    const splitConfig = resolveClipSplitScreenConfig(params.clip);
    const splitPlan = computeSplitScreenFramePlan({
      sourceWidth: sourceW,
      sourceHeight: sourceH,
      outputWidth: width,
      outputHeight: height,
      config: splitConfig,
    });
    return {
      width,
      height,
      mode: 'split-screen',
      dividerStyle: splitConfig.dividerStyle,
      splitPlan,
    };
  }

  const standardFrame = computePaneCoverFrame({
    sourceWidth: sourceW,
    sourceHeight: sourceH,
    box: buildStandardSourceBox(params.clip),
    destX: 0,
    destY: 0,
    destWidth: width,
    destHeight: height,
    zoom: clamp(params.clip.zoomLevel || 1.0, 1.0, 2.5),
  });

  return {
    width,
    height,
    mode: 'standard',
    dividerStyle: 'none',
    standardFrame,
  };
}

export interface ExportClipVideoResult {
  blob: Blob;
  mimeType: string;
  fileExtension: 'mp4' | 'webm';
}

function pickSupportedVideoMimeType(): { mimeType: string; ext: 'mp4' | 'webm' } {
  if (typeof MediaRecorder === 'undefined') {
    return { mimeType: 'video/webm', ext: 'webm' };
  }
  const candidates: Array<{ mime: string; ext: 'mp4' | 'webm' }> = [
    { mime: 'video/mp4;codecs=avc1,mp4a.40.2', ext: 'mp4' },
    { mime: 'video/mp4', ext: 'mp4' },
    { mime: 'video/webm;codecs=vp9,opus', ext: 'webm' },
    { mime: 'video/webm;codecs=vp8,opus', ext: 'webm' },
    { mime: 'video/webm', ext: 'webm' },
  ];
  for (const item of candidates) {
    if (MediaRecorder.isTypeSupported(item.mime)) {
      return { mimeType: item.mime, ext: item.ext };
    }
  }
  return { mimeType: 'video/webm', ext: 'webm' };
}

function drawCanvasCaptionWordRow(
  ctx: CanvasRenderingContext2D,
  clip: HighlightClip,
  currentTimeSec: number,
  width: number,
  height: number
): void {
  if (clip.autoCaptionsEnabled === false || clip.words.length === 0) return;

  const syncedOffset = clip.captionSyncOffsetSec ?? 0;
  const windowSize =
    clip.captionWindowSize ?? (clip.captionStyle === 'viral-sprint' ? 3 : 4);
  const activeWin = getSyncedSubtitleWindow(clip.words, currentTimeSec, {
    windowSize,
    syncOffsetSec: syncedOffset,
    isPlaying: true,
  });
  if (activeWin.words.length === 0) return;

  const preset = getCaptionStylePreset(clip.captionStyle);
  const isSeamPop = preset.id === 'streamer-seam-pop';
  const isViralSprint = preset.id === 'viral-sprint';

  const wordsToDraw = isSeamPop
    ? [
        activeWin.words[
          Math.max(
            0,
            activeWin.words.findIndex((w) => w.id === activeWin.activeWordId)
          )
        ],
      ]
    : activeWin.words;

  const splitActive = isSplitScreenActive(clip);
  const splitConfig = splitActive ? resolveClipSplitScreenConfig(clip) : null;
  const anchorPct = isSeamPop
    ? splitConfig
      ? getSplitScreenSeamPercent(splitConfig)
      : 50
    : clamp(clip.captionPositionY || 72, 8, 92);
  const yCenter = (anchorPct / 100) * height;

  const fontSize = isSeamPop ? Math.round(width * 0.088) : Math.round(width * 0.056);
  const fontStack = getCaptionFontStack(clip.captionFontFamily || preset.base.fontFamily);
  const uppercase = preset.base.textTransform === 'uppercase';

  ctx.save();
  ctx.font = `${preset.base.fontWeight || 800} ${fontSize}px ${fontStack}`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';

  const renderedTexts = wordsToDraw.map((w) => (uppercase ? w.text.toUpperCase() : w.text));
  const gapPx = Math.round(fontSize * 0.28);
  const widths = renderedTexts.map((txt) => ctx.measureText(txt).width);
  const totalWidth =
    widths.reduce((acc, w) => acc + w, 0) + Math.max(0, widths.length - 1) * gapPx;

  let cursorX = (width - totalWidth) / 2;

  wordsToDraw.forEach((word, idx) => {
    const label = renderedTexts[idx];
    const wordWidth = widths[idx];
    const isActive = word.id === activeWin.activeWordId || isSeamPop;

    let fillColor = preset.base.color || '#FFFFFF';
    if (isSeamPop) {
      const idMatch = /(\d+)$/.exec(word.id);
      const colorIdx = idMatch ? Number(idMatch[1]) : idx;
      fillColor = getStreamerSeamPopAccent(colorIdx).color;
    } else if (isActive && isViralSprint) {
      fillColor = getViralSprintWordAccent(word.text, idx).color;
    } else if (isActive && preset.active.color) {
      fillColor = preset.active.color;
    }

    ctx.save();
    const scale = isActive && (isSeamPop || preset.active.scale) ? preset.active.scale ?? 1.12 : 1;
    const cx = cursorX + wordWidth / 2;
    ctx.translate(cx, yCenter);
    ctx.scale(scale, scale);

    ctx.shadowColor = 'rgba(0, 0, 0, 0.92)';
    ctx.shadowBlur = Math.round(fontSize * 0.16);
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = Math.round(fontSize * 0.06);

    if (isSeamPop || preset.base.textStroke) {
      ctx.lineJoin = 'round';
      ctx.lineWidth = Math.max(4, Math.round(fontSize * 0.14));
      ctx.strokeStyle = '#000000';
      ctx.strokeText(label, -wordWidth / 2, 0);
    }

    ctx.fillStyle = fillColor;
    ctx.fillText(label, -wordWidth / 2, 0);
    ctx.restore();

    cursorX += wordWidth + gapPx;
  });

  ctx.restore();
}

export async function exportClipToVideo(
  clip: HighlightClip,
  options?: {
    onProgress?: (progressPct: number) => void;
    signal?: AbortSignal;
  }
): Promise<ExportClipVideoResult> {
  if (typeof window === 'undefined' || typeof MediaRecorder === 'undefined') {
    throw new Error('Video export requires a browser supporting MediaRecorder.');
  }

  const canvas = document.createElement('canvas');
  const { width, height } = resolveExportDimensions(clip.aspectRatio);
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Unable to initialize 2D export canvas.');
  }

  const colorGrade = clip.colorGrade ?? DEFAULT_COLOR_GRADE;
  const motion = clip.motion ?? DEFAULT_MOTION_TRANSFORM;
  const lumetriFilter = buildLumetriCssFilter(colorGrade);

  let videoEl: HTMLVideoElement | null = null;
  let imageEl: HTMLImageElement | null = null;
  let audioCtx: AudioContext | null = null;
  let mediaStream: MediaStream | null = null;

  const totalExportSec = Math.max(
    1,
    Math.min(
      60,
      Number.isFinite(clip.durationSec) && clip.durationSec > 0 ? clip.durationSec : 5
    )
  );
  const startSec = Math.max(0, Number.isFinite(clip.sourceStartSec) ? clip.sourceStartSec : 0);

  try {
    if (clip.videoObjectUrl) {
      videoEl = document.createElement('video');
      videoEl.src = clip.videoObjectUrl;
      videoEl.playsInline = true;
      videoEl.crossOrigin = 'anonymous';
      // Keep direct element volume off speaker while AudioContext captures once cleanly
      await new Promise<void>((resolve, reject) => {
        if (!videoEl) return reject(new Error('Missing video element'));
        const onReady = () => resolve();
        const onErr = () => reject(new Error('Failed to load source video for export.'));
        videoEl.addEventListener('loadedmetadata', onReady, { once: true });
        videoEl.addEventListener('error', onErr, { once: true });
      });
      videoEl.currentTime = startSec;
      await new Promise<void>((resolve) => {
        if (!videoEl) return resolve();
        if (videoEl.readyState >= 2) return resolve();
        videoEl.addEventListener('seeked', () => resolve(), { once: true });
        window.setTimeout(resolve, 600);
      });
    } else {
      imageEl = new Image();
      imageEl.crossOrigin = 'anonymous';
      imageEl.referrerPolicy = 'no-referrer';
      await new Promise<void>((resolve, reject) => {
        if (!imageEl) return reject(new Error('Missing image'));
        imageEl.onload = () => resolve();
        imageEl.onerror = () => reject(new Error('Unable to load clip frame for export.'));
        imageEl.src = clip.thumbnailUrl;
      });
    }

    const sourceWidth = videoEl
      ? videoEl.videoWidth || 1920
      : imageEl?.naturalWidth || 1920;
    const sourceHeight = videoEl
      ? videoEl.videoHeight || 1080
      : imageEl?.naturalHeight || 1080;

    const plan = buildCanvasExportPlan({ clip, sourceWidth, sourceHeight });
    const canvasStream = canvas.captureStream(30);
    const tracks: MediaStreamTrack[] = [...canvasStream.getVideoTracks()];

    // Attach SINGLE clean audio track from the single source <video> (zero echo)
    if (videoEl && !clip.audioMuted) {
      const AudioCtx = window.AudioContext;
      if (AudioCtx) {
        audioCtx = new AudioCtx();
        const sourceNode = audioCtx.createMediaElementSource(videoEl);
        const gainNode = audioCtx.createGain();
        const gainDb = clip.audioGainDb ?? 0;
        gainNode.gain.value = Math.max(0, Math.min(2, Math.pow(10, gainDb / 20)));
        const dest = audioCtx.createMediaStreamDestination();
        sourceNode.connect(gainNode);
        gainNode.connect(dest);
        for (const audioTrack of dest.stream.getAudioTracks()) {
          tracks.push(audioTrack);
        }
      }
    }

    mediaStream = new MediaStream(tracks);
    const { mimeType, ext } = pickSupportedVideoMimeType();
    const chunks: BlobPart[] = [];
    const recorder = new MediaRecorder(mediaStream, {
      mimeType,
      videoBitsPerSecond: 4_500_000,
    });
    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) chunks.push(e.data);
    };

    const stoppedPromise = new Promise<void>((resolve, reject) => {
      recorder.onstop = () => resolve();
      recorder.onerror = () => reject(new Error('Video encoder failed during export.'));
    });

    recorder.start(250);
    if (videoEl) {
      await videoEl.play().catch(() => {});
    }

    const normalizedWords = applyCaptionSyncOffset(
      clip.words,
      clip.captionSyncOffsetSec ?? 0,
      clip.durationSec
    );
    const renderClip: HighlightClip = { ...clip, words: normalizedWords };

    const startedAtMs = performance.now();
    await new Promise<void>((resolve, reject) => {
      let rafId = 0;

      const drawFrame = () => {
        if (options?.signal?.aborted) {
          cancelAnimationFrame(rafId);
          reject(new DOMException('Export cancelled.', 'AbortError'));
          return;
        }

        const relTime = videoEl
          ? Math.max(0, videoEl.currentTime - startSec)
          : (performance.now() - startedAtMs) / 1000;

        ctx.save();
        ctx.fillStyle = '#000000';
        ctx.fillRect(0, 0, width, height);

        if (!clip.videoHidden) {
          const drawable: CanvasImageSource | null = videoEl ?? imageEl;
          if (drawable) {
            ctx.filter = lumetriFilter;
            ctx.globalAlpha = clamp(motion.opacity / 100, 0, 1);

            if (motion.flipHorizontal) {
              ctx.translate(width, 0);
              ctx.scale(-1, 1);
            }

            if (plan.mode === 'split-screen' && plan.splitPlan) {
              const { top, bottom, topPaneHeight } = plan.splitPlan;
              ctx.drawImage(
                drawable,
                top.sx,
                top.sy,
                top.sw,
                top.sh,
                top.dx,
                top.dy,
                top.dw,
                top.dh
              );
              ctx.drawImage(
                drawable,
                bottom.sx,
                bottom.sy,
                bottom.sw,
                bottom.sh,
                bottom.dx,
                bottom.dy,
                bottom.dw,
                bottom.dh
              );

              ctx.filter = 'none';
              if (plan.dividerStyle === 'thin-dark') {
                ctx.fillStyle = '#09090B';
                ctx.fillRect(0, topPaneHeight - 2, width, 4);
              } else if (plan.dividerStyle === 'glow') {
                const grad = ctx.createLinearGradient(0, topPaneHeight, width, topPaneHeight);
                grad.addColorStop(0, '#22D3EE');
                grad.addColorStop(0.5, '#A855F7');
                grad.addColorStop(1, '#F97316');
                ctx.fillStyle = grad;
                ctx.fillRect(0, topPaneHeight - 2, width, 4);
              }
            } else if (plan.standardFrame) {
              const sf = plan.standardFrame;
              ctx.drawImage(
                drawable,
                sf.sx,
                sf.sy,
                sf.sw,
                sf.sh,
                sf.dx,
                sf.dy,
                sf.dw,
                sf.dh
              );
            }
          }
        }
        ctx.restore();

        // Vignette
        if (colorGrade.vignette > 0) {
          const vigGrad = ctx.createRadialGradient(
            width / 2,
            height / 2,
            width * 0.35,
            width / 2,
            height / 2,
            Math.max(width, height) * 0.72
          );
          vigGrad.addColorStop(0, 'rgba(0,0,0,0)');
          vigGrad.addColorStop(
            1,
            `rgba(0,0,0,${((colorGrade.vignette / 100) * 0.85).toFixed(2)})`
          );
          ctx.fillStyle = vigGrad;
          ctx.fillRect(0, 0, width, height);
        }

        drawCanvasCaptionWordRow(ctx, renderClip, relTime, width, height);

        const pct = Math.min(99, Math.round((relTime / totalExportSec) * 100));
        options?.onProgress?.(pct);

        if (relTime >= totalExportSec || (videoEl && videoEl.ended)) {
          cancelAnimationFrame(rafId);
          resolve();
          return;
        }
        rafId = requestAnimationFrame(drawFrame);
      };

      rafId = requestAnimationFrame(drawFrame);
    });

    if (recorder.state !== 'inactive') {
      recorder.stop();
    }
    await stoppedPromise;
    options?.onProgress?.(100);

    return {
      blob: new Blob(chunks, { type: mimeType }),
      mimeType,
      fileExtension: ext,
    };
  } finally {
    if (videoEl) {
      videoEl.pause();
      videoEl.removeAttribute('src');
      videoEl.load();
    }
    mediaStream?.getTracks().forEach((t) => t.stop());
    if (audioCtx) {
      await audioCtx.close().catch(() => {});
    }
  }
}

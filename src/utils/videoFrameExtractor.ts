export interface ExtractedVideoInfo {
  durationSec: number;
  width: number;
  height: number;
  keyframes: Array<{ timestampSec: number; dataUrl: string }>;
  thumbnailUrl: string;
}

export async function extractVideoKeyframes(
  file: File,
  maxFrames = 4
): Promise<ExtractedVideoInfo> {
  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;
    video.src = objectUrl;

    let settled = false;
    const finish = (info: ExtractedVideoInfo) => {
      if (settled) return;
      settled = true;
      video.pause();
      video.removeAttribute('src');
      video.load();
      URL.revokeObjectURL(objectUrl);
      resolve(info);
    };

    const timeout = window.setTimeout(() => {
      finish({
        durationSec: 180,
        width: 1920,
        height: 1080,
        keyframes: [],
        thumbnailUrl: '',
      });
    }, 6000);

    video.onerror = () => {
      window.clearTimeout(timeout);
      finish({
        durationSec: 180,
        width: 1920,
        height: 1080,
        keyframes: [],
        thumbnailUrl: '',
      });
    };

    video.onloadedmetadata = async () => {
      const durationSec = Number.isFinite(video.duration) && video.duration > 1 ? video.duration : 120;
      const width = video.videoWidth || 1280;
      const height = video.videoHeight || 720;

      const canvas = document.createElement('canvas');
      const targetWidth = Math.min(480, width);
      const targetHeight = Math.round((targetWidth / width) * height);
      canvas.width = targetWidth;
      canvas.height = targetHeight;
      const ctx = canvas.getContext('2d');

      const keyframes: Array<{ timestampSec: number; dataUrl: string }> = [];
      const ratios = Array.from({ length: maxFrames }, (_, i) => (i + 1) / (maxFrames + 1));

      if (ctx) {
        for (const ratio of ratios) {
          const timestampSec = Math.round(durationSec * ratio * 10) / 10;
          try {
            const seekSucceeded = await new Promise<boolean>((seekResolve) => {
              let done = false;
              const cleanup = (ok: boolean) => {
                if (done) return;
                done = true;
                window.clearTimeout(seekTimer);
                video.removeEventListener('seeked', onSeeked);
                video.removeEventListener('error', onSeekError);
                seekResolve(ok);
              };
              const onSeeked = () => cleanup(true);
              const onSeekError = () => cleanup(false);
              const seekTimer = window.setTimeout(() => cleanup(false), 1500);
              video.addEventListener('seeked', onSeeked);
              video.addEventListener('error', onSeekError);
              video.currentTime = Math.min(durationSec - 0.2, Math.max(0.1, timestampSec));
            });
            if (!seekSucceeded) continue;
            ctx.drawImage(video, 0, 0, targetWidth, targetHeight);
            const dataUrl = canvas.toDataURL('image/jpeg', 0.65);
            keyframes.push({ timestampSec, dataUrl });
          } catch {
            // Skip frame if seeking is blocked by codec
          }
        }
      }

      window.clearTimeout(timeout);
      finish({
        durationSec: Math.round(durationSec),
        width,
        height,
        keyframes,
        thumbnailUrl: keyframes[0]?.dataUrl ?? '',
      });
    };
  });
}

export interface VisionFrameSample {
  timestampSec: number;
  dataUrl: string;
}

const VISION_MAX_WIDTH = 640;
const VISION_JPEG_QUALITY = 0.75;

async function downscaleImageSourceToJpeg(src: string): Promise<string | null> {
  return new Promise((resolve) => {
    const img = new Image();
    if (!src.startsWith('data:') && !src.startsWith('blob:')) {
      img.crossOrigin = 'anonymous';
    }
    let settled = false;
    const finish = (val: string | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(val);
    };
    const timer = window.setTimeout(() => finish(null), 4000);
    img.onload = () => {
      try {
        const w = img.naturalWidth || 640;
        const h = img.naturalHeight || 360;
        const targetW = Math.min(VISION_MAX_WIDTH, w);
        const targetH = Math.max(2, Math.round((targetW / w) * h));
        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          finish(null);
          return;
        }
        ctx.drawImage(img, 0, 0, targetW, targetH);
        const dataUrl = canvas.toDataURL('image/jpeg', VISION_JPEG_QUALITY);
        finish(dataUrl);
      } catch {
        // Cross-origin tainted canvas SecurityError -> trigger server-side fallback
        finish(null);
      }
    };
    img.onerror = () => finish(null);
    img.src = src;
  });
}

async function grabFramesFromVideoSource(
  src: string,
  options: { startSec?: number; endSec?: number }
): Promise<VisionFrameSample[]> {
  return new Promise((resolve) => {
    const video = document.createElement('video');
    if (!src.startsWith('blob:') && !src.startsWith('data:')) {
      video.crossOrigin = 'anonymous';
    }
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;
    video.src = src;

    let settled = false;
    const finish = (frames: VisionFrameSample[]) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(overallTimer);
      video.pause();
      video.removeAttribute('src');
      video.load();
      resolve(frames);
    };

    const overallTimer = window.setTimeout(() => finish([]), 6000);
    video.onerror = () => finish([]);

    video.onloadedmetadata = async () => {
      const videoDuration =
        Number.isFinite(video.duration) && video.duration > 0.5 ? video.duration : 60;
      const start = Math.max(0, Number(options.startSec) || 0);
      const rawEnd =
        options.endSec !== undefined && Number(options.endSec) > start
          ? Number(options.endSec)
          : videoDuration;
      const span = Math.max(1, Math.min(videoDuration - start, rawEnd - start));
      const targets = [
        Math.min(videoDuration - 0.15, start + span * 0.25),
        Math.min(videoDuration - 0.15, start + span * 0.55),
      ];

      const vw = video.videoWidth || 1280;
      const vh = video.videoHeight || 720;
      const targetW = Math.min(VISION_MAX_WIDTH, vw);
      const targetH = Math.max(2, Math.round((targetW / vw) * vh));
      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        finish([]);
        return;
      }

      const frames: VisionFrameSample[] = [];
      for (const ts of targets) {
        try {
          const seekOk = await new Promise<boolean>((seekResolve) => {
            let done = false;
            const cleanup = (ok: boolean) => {
              if (done) return;
              done = true;
              window.clearTimeout(t);
              video.removeEventListener('seeked', onSeeked);
              video.removeEventListener('error', onErr);
              seekResolve(ok);
            };
            const onSeeked = () => cleanup(true);
            const onErr = () => cleanup(false);
            const t = window.setTimeout(() => cleanup(false), 1800);
            video.addEventListener('seeked', onSeeked);
            video.addEventListener('error', onErr);
            video.currentTime = Math.max(0.05, ts);
          });
          if (!seekOk) continue;
          ctx.drawImage(video, 0, 0, targetW, targetH);
          const dataUrl = canvas.toDataURL('image/jpeg', VISION_JPEG_QUALITY);
          frames.push({ timestampSec: Math.round(ts * 10) / 10, dataUrl });
        } catch {
          // Canvas SecurityError (tainted cross-origin media) or codec decode block
          finish([]);
          return;
        }
      }

      finish(frames);
    };
  });
}

async function fetchFrameFromServerFallback(params: {
  thumbnailUrl?: string;
  youtubeVideoId?: string;
  sourceUrl?: string;
  timestampSec?: number;
  signal?: AbortSignal;
}): Promise<VisionFrameSample | null> {
  try {
    const res = await fetch('/api/fetch-frame', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: params.signal,
      body: JSON.stringify({
        thumbnailUrl: params.thumbnailUrl,
        youtubeVideoId: params.youtubeVideoId,
        sourceUrl: params.sourceUrl,
        timestampSec: params.timestampSec,
      }),
    });
    if (!res.ok) return null;
    const payload = (await res.json()) as { dataUrl?: string };
    if (typeof payload.dataUrl === 'string' && payload.dataUrl.startsWith('data:image/')) {
      const downscaled = await downscaleImageSourceToJpeg(payload.dataUrl);
      return {
        timestampSec: params.timestampSec ?? 0,
        dataUrl: downscaled || payload.dataUrl,
      };
    }
    return null;
  } catch {
    return null;
  }
}

function isSameOriginOrInlineUrl(raw?: string): boolean {
  const url = (raw || '').trim();
  if (!url) return false;
  if (url.startsWith('blob:') || url.startsWith('data:')) return true;
  if (url.startsWith('/') && !url.startsWith('//')) return true;
  if (typeof window === 'undefined') return false;
  try {
    const parsed = new URL(url, window.location.href);
    return parsed.origin === window.location.origin;
  } catch {
    return false;
  }
}

/**
 * Grabs 1-2 representative frames (at 25% and 55% of clip range), downscaled to max 640px JPEG,
 * with automatic server-side fallback if `<video>`/`<img>` is cross-origin or remote.
 */
export async function extractRepresentativeFramesForVision(params: {
  videoObjectUrl?: string;
  sourceUrl?: string;
  youtubeVideoId?: string;
  thumbnailUrl?: string;
  startSec?: number;
  endSec?: number;
  existingKeyframes?: Array<{ timestampSec: number; dataUrl: string }>;
  signal?: AbortSignal;
}): Promise<VisionFrameSample[]> {
  if (params.signal?.aborted) {
    return [];
  }

  // 1. Try local uploaded/object URL or same-origin direct video element first
  const candidateVideoSrc =
    params.videoObjectUrl ||
    (!params.youtubeVideoId && isSameOriginOrInlineUrl(params.sourceUrl)
      ? params.sourceUrl
      : undefined);
  if (candidateVideoSrc && isSameOriginOrInlineUrl(candidateVideoSrc)) {
    const grabbed = await grabFramesFromVideoSource(candidateVideoSrc, {
      startSec: params.startSec,
      endSec: params.endSec,
    });
    if (grabbed.length > 0) {
      return grabbed;
    }
  }

  // 2. Reuse existing keyframes (downscaled to <= 640px JPEG) if available
  if (params.existingKeyframes && params.existingKeyframes.length > 0) {
    const picked =
      params.existingKeyframes.length >= 2
        ? [
            params.existingKeyframes[Math.floor(params.existingKeyframes.length * 0.25)],
            params.existingKeyframes[Math.floor(params.existingKeyframes.length * 0.55)],
          ]
        : [params.existingKeyframes[0]];
    const resized: VisionFrameSample[] = [];
    for (const k of picked) {
      if (!k?.dataUrl) continue;
      const downscaled = await downscaleImageSourceToJpeg(k.dataUrl);
      resized.push({
        timestampSec: k.timestampSec,
        dataUrl: downscaled || k.dataUrl,
      });
    }
    if (resized.length > 0) {
      return resized;
    }
  }

  // 3. Try local/same-origin thumbnail image downscale
  if (
    params.thumbnailUrl &&
    !params.youtubeVideoId &&
    isSameOriginOrInlineUrl(params.thumbnailUrl)
  ) {
    const thumbFrame = await downscaleImageSourceToJpeg(params.thumbnailUrl);
    if (thumbFrame) {
      return [{ timestampSec: params.startSec ?? 0, dataUrl: thumbFrame }];
    }
  }

  // 4. CORS-safe server fallback route (/api/fetch-frame) for YouTube, remote video, or cross-origin sources
  const midTs =
    params.startSec !== undefined && params.endSec !== undefined && params.endSec > params.startSec
      ? Math.round(((params.startSec + params.endSec) / 2) * 10) / 10
      : params.startSec ?? 0;
  const serverFrame = await fetchFrameFromServerFallback({
    thumbnailUrl: params.thumbnailUrl,
    youtubeVideoId: params.youtubeVideoId,
    sourceUrl: params.sourceUrl,
    timestampSec: midTs,
    signal: params.signal,
  });

  return serverFrame ? [serverFrame] : [];
}

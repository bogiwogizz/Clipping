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

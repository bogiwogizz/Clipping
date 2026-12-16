import { env, pipeline } from '@huggingface/transformers';
import type { WhisperModelSize } from '../types';
import {
  computeDownloadProgressPercent,
  getWhisperModelSpec,
  type RawWhisperWordChunk,
} from '../utils/whisperCaptions';

// Always load ONNX Whisper weights from Hugging Face Hub and cache via Browser Cache API
env.allowLocalModels = false;
env.useBrowserCache = true;

type WhisperBackend = 'webgpu' | 'wasm';

interface TranscribeRequestMessage {
  type: 'transcribe';
  requestId: string;
  audio: Float32Array;
  modelSize: WhisperModelSize;
  languageCode?: string;
}

type WorkerOutMessage =
  | {
      type: 'progress';
      requestId: string;
      phase: 'loading-model' | 'transcribing';
      progressPercent: number;
      backend: WhisperBackend;
      detail: string;
    }
  | {
      type: 'result';
      requestId: string;
      text: string;
      chunks: RawWhisperWordChunk[];
      backend: WhisperBackend;
      modelSize: WhisperModelSize;
    }
  | {
      type: 'error';
      requestId: string;
      message: string;
    };

type AsrPipelineFn = (
  audio: Float32Array,
  options: Record<string, unknown>
) => Promise<{
  text?: string;
  chunks?: Array<{ text: string; timestamp: [number | null, number | null] }>;
}>;

let cachedPipeline: AsrPipelineFn | null = null;
let cachedModelId: string | null = null;
let cachedBackend: WhisperBackend | null = null;

async function isWebGpuAvailable(): Promise<boolean> {
  try {
    const nav = self.navigator as Navigator & {
      gpu?: { requestAdapter: () => Promise<unknown | null> };
    };
    if (!nav?.gpu) return false;
    const adapter = await nav.gpu.requestAdapter();
    return Boolean(adapter);
  } catch {
    return false;
  }
}

function post(msg: WorkerOutMessage): void {
  self.postMessage(msg);
}

async function loadWhisperPipeline(
  modelSize: WhisperModelSize,
  requestId: string,
  preferredBackend: WhisperBackend
): Promise<{ transcriber: AsrPipelineFn; backend: WhisperBackend }> {
  const spec = getWhisperModelSpec(modelSize);

  if (cachedPipeline && cachedModelId === spec.hfModelId && cachedBackend) {
    return { transcriber: cachedPipeline, backend: cachedBackend };
  }

  const fileProgress: Record<string, { loaded: number; total: number; progress: number }> = {};

  const progressCallback = (event: {
    status?: string;
    file?: string;
    loaded?: number;
    total?: number;
    progress?: number;
  }) => {
    const fileKey = event.file || 'model';
    if (event.status === 'progress' || event.status === 'download' || event.status === 'done') {
      const prev = fileProgress[fileKey] ?? { loaded: 0, total: 0, progress: 0 };
      const total = typeof event.total === 'number' && event.total > 0 ? event.total : prev.total;
      const loaded =
        event.status === 'done'
          ? total || prev.loaded
          : typeof event.loaded === 'number'
            ? event.loaded
            : prev.loaded;
      const progress =
        event.status === 'done'
          ? 100
          : typeof event.progress === 'number'
            ? event.progress
            : total > 0
              ? (loaded / total) * 100
              : prev.progress;

      fileProgress[fileKey] = { loaded, total, progress };
      const pct = computeDownloadProgressPercent(fileProgress);
      post({
        type: 'progress',
        requestId,
        phase: 'loading-model',
        progressPercent: pct,
        backend: preferredBackend,
        detail:
          pct >= 100
            ? `Initializing ${spec.label}...`
            : `Downloading ${spec.label} (${pct}%) — cached after 1st run`,
      });
    } else if (event.status === 'ready') {
      post({
        type: 'progress',
        requestId,
        phase: 'loading-model',
        progressPercent: 100,
        backend: preferredBackend,
        detail: `${spec.label} ready`,
      });
    }
  };

  const createForBackend = async (backend: WhisperBackend): Promise<AsrPipelineFn> => {
    const dtype =
      backend === 'webgpu'
        ? {
            encoder_model: 'fp32' as const,
            decoder_model_merged: 'q4' as const,
          }
        : 'q8' as const;

    const loaded = await pipeline('automatic-speech-recognition', spec.hfModelId, {
      device: backend,
      dtype,
      progress_callback: progressCallback,
    });
    return loaded as unknown as AsrPipelineFn;
  };

  post({
    type: 'progress',
    requestId,
    phase: 'loading-model',
    progressPercent: 2,
    backend: preferredBackend,
    detail: `Loading ${spec.label} (${preferredBackend === 'webgpu' ? 'WebGPU' : 'WASM'})...`,
  });

  try {
    const transcriber = await createForBackend(preferredBackend);
    cachedPipeline = transcriber;
    cachedModelId = spec.hfModelId;
    cachedBackend = preferredBackend;
    return { transcriber, backend: preferredBackend };
  } catch (err) {
    // Transparently fall back from WebGPU to WASM if WebGPU shader/device initialization fails
    if (preferredBackend === 'webgpu') {
      post({
        type: 'progress',
        requestId,
        phase: 'loading-model',
        progressPercent: 5,
        backend: 'wasm',
        detail: `Switching ${spec.label} to WebAssembly fallback...`,
      });
      const transcriber = await createForBackend('wasm');
      cachedPipeline = transcriber;
      cachedModelId = spec.hfModelId;
      cachedBackend = 'wasm';
      return { transcriber, backend: 'wasm' };
    }
    throw err;
  }
}

self.addEventListener('message', async (event: MessageEvent<TranscribeRequestMessage>) => {
  const data = event.data;
  if (!data || data.type !== 'transcribe') return;

  const { requestId, audio, modelSize, languageCode } = data;
  const spec = getWhisperModelSpec(modelSize);

  try {
    const hasGpu = await isWebGpuAvailable();
    const preferredBackend: WhisperBackend = hasGpu ? 'webgpu' : 'wasm';
    const { transcriber, backend } = await loadWhisperPipeline(
      modelSize,
      requestId,
      preferredBackend
    );

    post({
      type: 'progress',
      requestId,
      phase: 'transcribing',
      progressPercent: 100,
      backend,
      detail: `Transcribing speech locally with ${spec.label} (${backend === 'webgpu' ? 'WebGPU' : 'WASM'})...`,
    });

    const runOptions: Record<string, unknown> = {
      return_timestamps: 'word',
      chunk_length_s: 30,
      stride_length_s: 5,
      task: 'transcribe',
    };
    if (languageCode) {
      runOptions.language = languageCode;
    }

    const output = await transcriber(audio, runOptions);
    const chunks: RawWhisperWordChunk[] = Array.isArray(output?.chunks)
      ? output.chunks.map((c) => ({
          text: String(c.text ?? ''),
          timestamp: Array.isArray(c.timestamp)
            ? [
                typeof c.timestamp[0] === 'number' ? c.timestamp[0] : null,
                typeof c.timestamp[1] === 'number' ? c.timestamp[1] : null,
              ]
            : [null, null],
        }))
      : [];

    post({
      type: 'result',
      requestId,
      text: String(output?.text ?? '').trim(),
      chunks,
      backend,
      modelSize,
    });
  } catch (err: unknown) {
    const rawMsg =
      err instanceof Error
        ? err.message
        : 'Browser Whisper could not transcribe this audio track.';
    post({
      type: 'error',
      requestId,
      message: rawMsg,
    });
  }
});

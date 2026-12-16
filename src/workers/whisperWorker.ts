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

function configureOnnxWasmRuntime(): void {
  const hasSharedArrayBuffer = typeof SharedArrayBuffer !== 'undefined';
  const crossOriginIsolated = Boolean(
    (self as unknown as { crossOriginIsolated?: boolean }).crossOriginIsolated
  );
  const supportsMultiThreadWasm = crossOriginIsolated && hasSharedArrayBuffer;

  const onnxEnv = env.backends?.onnx;
  if (onnxEnv?.wasm) {
    onnxEnv.wasm.numThreads = supportsMultiThreadWasm
      ? Math.min(4, Math.max(1, self.navigator?.hardwareConcurrency || 2))
      : 1;
    onnxEnv.wasm.proxy = false;
  }
}

configureOnnxWasmRuntime();

type WhisperBackend = 'webgpu' | 'wasm';
type WorkerProgressPhase = 'extracting-audio' | 'loading-model' | 'transcribing' | 'aligning';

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
      phase: WorkerProgressPhase;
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
let activeRequestId: string | null = null;

function resetCachedPipeline(): void {
  cachedPipeline = null;
  cachedModelId = null;
  cachedBackend = null;
}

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

self.addEventListener('error', (event: ErrorEvent) => {
  if (!activeRequestId) return;
  const reqId = activeRequestId;
  activeRequestId = null;
  resetCachedPipeline();
  post({
    type: 'error',
    requestId: reqId,
    message: event.message || 'Browser Whisper worker encountered an internal runtime error.',
  });
});

self.addEventListener('unhandledrejection', (event: PromiseRejectionEvent) => {
  if (!activeRequestId) return;
  const reqId = activeRequestId;
  activeRequestId = null;
  resetCachedPipeline();
  const reason = event.reason;
  const message =
    reason instanceof Error
      ? reason.message
      : typeof reason === 'string' && reason.trim()
        ? reason
        : 'Browser Whisper encountered an unhandled worker rejection.';
  post({
    type: 'error',
    requestId: reqId,
    message,
  });
});

async function loadWhisperPipeline(
  modelSize: WhisperModelSize,
  requestId: string,
  preferredBackend: WhisperBackend
): Promise<{ transcriber: AsrPipelineFn; backend: WhisperBackend }> {
  const spec = getWhisperModelSpec(modelSize);

  if (cachedPipeline && cachedModelId === spec.hfModelId && cachedBackend) {
    return { transcriber: cachedPipeline, backend: cachedBackend };
  }

  configureOnnxWasmRuntime();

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
    configureOnnxWasmRuntime();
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
        detail: `Switching ${spec.label} to single-thread WebAssembly fallback...`,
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
  activeRequestId = requestId;

  try {
    if (!(audio instanceof Float32Array) || audio.length < 1600) {
      throw new Error('Audio buffer is too short or invalid for local Whisper transcription.');
    }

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
      progressPercent: 72,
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
      type: 'progress',
      requestId,
      phase: 'aligning',
      progressPercent: 94,
      backend,
      detail: `Aligning word timestamps (${chunks.length} tokens)...`,
    });

    if (activeRequestId === requestId) {
      activeRequestId = null;
    }

    post({
      type: 'result',
      requestId,
      text: String(output?.text ?? '').trim(),
      chunks,
      backend,
      modelSize,
    });
  } catch (err: unknown) {
    if (activeRequestId === requestId) {
      activeRequestId = null;
    }
    resetCachedPipeline();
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

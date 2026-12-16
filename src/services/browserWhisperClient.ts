import type { SubtitleWord, WhisperModelSize } from '../types';
import {
  DEFAULT_WHISPER_MODEL,
  mapLanguageNameToWhisperCode,
  normalizeWhisperChunksToWords,
  type RawWhisperWordChunk,
} from '../utils/whisperCaptions';

export type WhisperBackend = 'webgpu' | 'wasm';
export type BrowserWhisperPhase =
  | 'extracting-audio'
  | 'loading-model'
  | 'transcribing'
  | 'aligning';

export interface BrowserWhisperProgress {
  phase: BrowserWhisperPhase;
  progressPercent: number;
  backend: WhisperBackend;
  detail: string;
}

export interface BrowserWhisperResult {
  words: SubtitleWord[];
  text: string;
  backend: WhisperBackend;
  modelSize: WhisperModelSize;
}

interface WorkerProgressMsg {
  type: 'progress';
  requestId: string;
  phase: BrowserWhisperPhase;
  progressPercent: number;
  backend: WhisperBackend;
  detail: string;
}

interface WorkerResultMsg {
  type: 'result';
  requestId: string;
  text: string;
  chunks: RawWhisperWordChunk[];
  backend: WhisperBackend;
  modelSize: WhisperModelSize;
}

interface WorkerErrorMsg {
  type: 'error';
  requestId: string;
  message: string;
}

type WorkerOutMsg = WorkerProgressMsg | WorkerResultMsg | WorkerErrorMsg;

const WORKER_LOAD_IDLE_TIMEOUT_MS = 90_000;
const WORKER_INFERENCE_TIMEOUT_MS = 150_000;

let workerInstance: Worker | null = null;
let activeReject: ((err: Error) => void) | null = null;
let activeCleanup: (() => void) | null = null;
let activeRequestId: string | null = null;

function getOrCreateWhisperWorker(): Worker {
  if (!workerInstance) {
    workerInstance = new Worker(new URL('../workers/whisperWorker.ts', import.meta.url), {
      type: 'module',
    });
  }
  return workerInstance;
}

function hasUsableFiniteSpeechSamples(pcm: Float32Array): boolean {
  let maxAbs = 0;
  for (let i = 0; i < pcm.length; i += 1) {
    const sample = pcm[i];
    if (!Number.isFinite(sample)) {
      return false;
    }
    const abs = Math.abs(sample);
    if (abs > maxAbs) maxAbs = abs;
  }
  return maxAbs >= 1e-6;
}

/**
 * Immediately cancels any in-flight Browser Whisper load/transcription by
 * terminating the background worker so the user gets instant cancellation.
 */
export function cancelBrowserWhisperTranscription(): void {
  const rejectFn = activeReject;
  const cleanupFn = activeCleanup;
  activeReject = null;
  activeCleanup = null;
  activeRequestId = null;

  cleanupFn?.();

  if (workerInstance) {
    workerInstance.terminate();
    workerInstance = null;
  }

  if (rejectFn) {
    const cancelErr = new Error('Local Whisper transcription cancelled.');
    cancelErr.name = 'AbortError';
    rejectFn(cancelErr);
  }
}

export async function transcribePcmWithBrowserWhisper(params: {
  pcm16k: Float32Array;
  durationSec: number;
  modelSize?: WhisperModelSize;
  language?: string;
  idPrefix: string;
  onProgress?: (progress: BrowserWhisperProgress) => void;
  signal?: AbortSignal;
}): Promise<BrowserWhisperResult> {
  if (typeof Worker === 'undefined') {
    throw new Error('Browser Web Workers are unavailable in this environment.');
  }
  if (!params.pcm16k || params.pcm16k.length < 1600) {
    throw new Error('Audio track is too short or silent to transcribe locally.');
  }
  if (!hasUsableFiniteSpeechSamples(params.pcm16k)) {
    throw new Error('Audio buffer is silent or corrupted (non-finite PCM samples).');
  }

  // Cancel any stale in-flight transcription cleanly before starting a new one
  if (activeRequestId) {
    cancelBrowserWhisperTranscription();
  }

  const modelSize = params.modelSize ?? DEFAULT_WHISPER_MODEL;
  const languageCode = mapLanguageNameToWhisperCode(params.language);
  const requestId = `wh-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

  return new Promise<BrowserWhisperResult>((resolve, reject) => {
    if (params.signal?.aborted) {
      const abortErr = new Error('Local Whisper transcription cancelled.');
      abortErr.name = 'AbortError';
      reject(abortErr);
      return;
    }

    const worker = getOrCreateWhisperWorker();
    activeRequestId = requestId;
    activeReject = reject;

    let watchdogTimer: ReturnType<typeof setTimeout> | null = null;
    const clearWatchdog = () => {
      if (watchdogTimer !== null) {
        clearTimeout(watchdogTimer);
        watchdogTimer = null;
      }
    };

    const cleanup = () => {
      clearWatchdog();
      worker.removeEventListener('message', handleMessage);
      worker.removeEventListener('error', handleError);
      worker.removeEventListener('messageerror', handleMessageError);
      params.signal?.removeEventListener('abort', handleAbort);
      if (activeRequestId === requestId) {
        activeRequestId = null;
        activeReject = null;
        activeCleanup = null;
      } else if (activeCleanup === cleanup) {
        activeCleanup = null;
      }
    };
    activeCleanup = cleanup;

    const armWatchdog = (timeoutMs: number, timeoutMessage: string) => {
      clearWatchdog();
      watchdogTimer = setTimeout(() => {
        cleanup();
        if (workerInstance === worker) {
          workerInstance.terminate();
          workerInstance = null;
        }
        reject(new Error(timeoutMessage));
      }, timeoutMs);
    };

    armWatchdog(
      WORKER_LOAD_IDLE_TIMEOUT_MS,
      'Browser Whisper model download or initialization timed out. Try Whisper Tiny or fall back to Gemini AI.'
    );

    const handleAbort = () => {
      cleanup();
      cancelBrowserWhisperTranscription();
      const abortErr = new Error('Local Whisper transcription cancelled.');
      abortErr.name = 'AbortError';
      reject(abortErr);
    };

    const handleError = (event: ErrorEvent) => {
      cleanup();
      if (workerInstance === worker) {
        workerInstance.terminate();
        workerInstance = null;
      }
      reject(
        new Error(
          event.message ||
            'Browser Whisper encountered a worker error. Try Whisper Tiny or fall back to Gemini AI.'
        )
      );
    };

    const handleMessageError = () => {
      cleanup();
      if (workerInstance === worker) {
        workerInstance.terminate();
        workerInstance = null;
      }
      reject(
        new Error(
          'Browser Whisper worker could not exchange data cleanly. Try reloading or fall back to Gemini AI.'
        )
      );
    };

    const handleMessage = (event: MessageEvent<WorkerOutMsg>) => {
      const msg = event.data;
      if (!msg || msg.requestId !== requestId) return;

      if (msg.type === 'progress') {
        if (msg.phase === 'transcribing' || msg.phase === 'aligning') {
          armWatchdog(
            WORKER_INFERENCE_TIMEOUT_MS,
            'Browser Whisper transcription timed out on this clip. Try Whisper Tiny or fall back to Gemini AI.'
          );
        } else {
          armWatchdog(
            WORKER_LOAD_IDLE_TIMEOUT_MS,
            'Browser Whisper model download stalled. Check your connection, try Whisper Tiny, or fall back to Gemini AI.'
          );
        }

        params.onProgress?.({
          phase: msg.phase,
          progressPercent: msg.progressPercent,
          backend: msg.backend,
          detail: msg.detail,
        });
        return;
      }

      if (msg.type === 'error') {
        cleanup();
        reject(new Error(msg.message || 'Local Whisper transcription failed.'));
        return;
      }

      if (msg.type === 'result') {
        cleanup();
        params.onProgress?.({
          phase: 'aligning',
          progressPercent: 98,
          backend: msg.backend,
          detail: 'Syncing word timings to clip timeline...',
        });
        const words = normalizeWhisperChunksToWords(
          msg.chunks,
          params.idPrefix,
          params.durationSec
        );
        if (words.length === 0) {
          reject(
            new Error(
              'Browser Whisper did not detect clear spoken words in this clip slice. Check that the video has audible speech or retry with Gemini AI.'
            )
          );
          return;
        }
        resolve({
          words,
          text: msg.text || words.map((w) => w.text).join(' '),
          backend: msg.backend,
          modelSize: msg.modelSize,
        });
      }
    };

    worker.addEventListener('message', handleMessage);
    worker.addEventListener('error', handleError);
    worker.addEventListener('messageerror', handleMessageError);
    params.signal?.addEventListener('abort', handleAbort, { once: true });

    // Copy PCM buffer so caller's Float32Array stays intact if transferred
    const transferablePcm = new Float32Array(params.pcm16k);
    worker.postMessage(
      {
        type: 'transcribe',
        requestId,
        audio: transferablePcm,
        modelSize,
        languageCode,
      },
      [transferablePcm.buffer]
    );
  });
}

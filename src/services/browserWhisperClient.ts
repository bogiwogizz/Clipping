import type { SubtitleWord, WhisperModelSize } from '../types';
import {
  DEFAULT_WHISPER_MODEL,
  mapLanguageNameToWhisperCode,
  normalizeWhisperChunksToWords,
  type RawWhisperWordChunk,
} from '../utils/whisperCaptions';

export type WhisperBackend = 'webgpu' | 'wasm';

export interface BrowserWhisperProgress {
  phase: 'loading-model' | 'transcribing';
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
  phase: 'loading-model' | 'transcribing';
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

let workerInstance: Worker | null = null;
let activeReject: ((err: Error) => void) | null = null;
let activeRequestId: string | null = null;

function getOrCreateWhisperWorker(): Worker {
  if (!workerInstance) {
    workerInstance = new Worker(new URL('../workers/whisperWorker.ts', import.meta.url), {
      type: 'module',
    });
  }
  return workerInstance;
}

/**
 * Immediately cancels any in-flight Browser Whisper load/transcription by
 * terminating the background worker so the user gets instant cancellation.
 */
export function cancelBrowserWhisperTranscription(): void {
  const rejectFn = activeReject;
  activeReject = null;
  activeRequestId = null;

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

    const cleanup = () => {
      worker.removeEventListener('message', handleMessage);
      worker.removeEventListener('error', handleError);
      params.signal?.removeEventListener('abort', handleAbort);
      if (activeRequestId === requestId) {
        activeRequestId = null;
        activeReject = null;
      }
    };

    const handleAbort = () => {
      cleanup();
      cancelBrowserWhisperTranscription();
      const abortErr = new Error('Local Whisper transcription cancelled.');
      abortErr.name = 'AbortError';
      reject(abortErr);
    };

    const handleError = (event: ErrorEvent) => {
      cleanup();
      // Reset potentially broken worker instance
      if (workerInstance === worker) {
        workerInstance.terminate();
        workerInstance = null;
      }
      reject(
        new Error(
          event.message ||
            'Browser Whisper encountered a worker error. Try Whisper Tiny or retry.'
        )
      );
    };

    const handleMessage = (event: MessageEvent<WorkerOutMsg>) => {
      const msg = event.data;
      if (!msg || msg.requestId !== requestId) return;

      if (msg.type === 'progress') {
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
        const words = normalizeWhisperChunksToWords(
          msg.chunks,
          params.idPrefix,
          params.durationSec
        );
        if (words.length === 0) {
          reject(
            new Error(
              'Browser Whisper did not detect clear spoken words in this clip slice. Check that the video has audible speech.'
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

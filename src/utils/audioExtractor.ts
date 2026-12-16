/**
 * Pure PCM resampling + 16-bit mono WAV encoding/decoding utilities and browser
 * audio track extraction so local Browser Whisper and Gemini AI always receive
 * clean, clip-bounded mono audio or an explicit root-cause error.
 */
import { TtlLruCache } from './perfUtils';
import { computeAudioEnergyEnvelope } from './captionSync';

export const WHISPER_TARGET_SAMPLE_RATE = 16000;
export const MAX_BROWSER_AUDIO_FILE_BYTES = 90 * 1024 * 1024;
export const MAX_GEMINI_AUDIO_BASE64_CHARS = 12 * 1024 * 1024;

export function resampleMonoPcm(
  samples: Float32Array,
  sourceSampleRate: number,
  targetSampleRate = WHISPER_TARGET_SAMPLE_RATE
): Float32Array {
  if (samples.length === 0 || sourceSampleRate <= 0 || targetSampleRate <= 0) {
    return new Float32Array(0);
  }
  if (sourceSampleRate === targetSampleRate) {
    return samples;
  }

  const ratio = sourceSampleRate / targetSampleRate;
  const outputLength = Math.max(1, Math.floor(samples.length / ratio));
  const result = new Float32Array(outputLength);

  for (let i = 0; i < outputLength; i += 1) {
    const srcPos = i * ratio;
    const leftIdx = Math.floor(srcPos);
    const rightIdx = Math.min(leftIdx + 1, samples.length - 1);
    const frac = srcPos - leftIdx;
    const left = Number.isFinite(samples[leftIdx]) ? samples[leftIdx] : 0;
    const right = Number.isFinite(samples[rightIdx]) ? samples[rightIdx] : 0;
    result[i] = left * (1 - frac) + right * frac;
  }

  return result;
}

export function encodePcm16Wav(
  monoSamples: Float32Array,
  sampleRate = WHISPER_TARGET_SAMPLE_RATE
): Uint8Array {
  const numChannels = 1;
  const bitsPerSample = 16;
  const bytesPerSample = bitsPerSample / 8;
  const dataLength = monoSamples.length * bytesPerSample;
  const buffer = new ArrayBuffer(44 + dataLength);
  const view = new DataView(buffer);

  const writeAscii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i += 1) {
      view.setUint8(offset + i, text.charCodeAt(i));
    }
  };

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataLength, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * bytesPerSample, true);
  view.setUint16(32, numChannels * bytesPerSample, true);
  view.setUint16(34, bitsPerSample, true);
  writeAscii(36, 'data');
  view.setUint32(40, dataLength, true);

  let offset = 44;
  for (let i = 0; i < monoSamples.length; i += 1) {
    const raw = Number.isFinite(monoSamples[i]) ? monoSamples[i] : 0;
    const clamped = Math.max(-1, Math.min(1, raw));
    const int16 = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
    view.setInt16(offset, int16, true);
    offset += 2;
  }

  return new Uint8Array(buffer);
}

/**
 * Parses a RIFF WAVE PCM buffer (16-bit integer PCM, 1+ channels) and guarantees
 * a sanitized mono 16kHz Float32Array output. Throws human-readable errors on
 * invalid headers, empty payloads, or zero-amplitude silent tracks.
 */
export function parsePcm16WavToMono16k(wavBytes: Uint8Array): {
  pcm16k: Float32Array;
  sampleRate: number;
  durationSec: number;
} {
  if (!wavBytes || wavBytes.byteLength < 44) {
    throw new Error('Extracted WAV audio stream is empty or truncated.');
  }

  const view = new DataView(wavBytes.buffer, wavBytes.byteOffset, wavBytes.byteLength);
  const riff = String.fromCharCode(wavBytes[0], wavBytes[1], wavBytes[2], wavBytes[3]);
  const wave = String.fromCharCode(wavBytes[8], wavBytes[9], wavBytes[10], wavBytes[11]);
  if (riff !== 'RIFF' || wave !== 'WAVE') {
    throw new Error('Server audio extractor returned an unrecognized audio format.');
  }

  let audioFormat = 1;
  let numChannels = 1;
  let sampleRate = WHISPER_TARGET_SAMPLE_RATE;
  let bitsPerSample = 16;
  let dataOffset = -1;
  let dataSize = 0;

  let cursor = 12;
  while (cursor + 8 <= wavBytes.byteLength) {
    const chunkId = String.fromCharCode(
      wavBytes[cursor],
      wavBytes[cursor + 1],
      wavBytes[cursor + 2],
      wavBytes[cursor + 3]
    );
    const chunkSize = view.getUint32(cursor + 4, true);
    const chunkDataStart = cursor + 8;

    if (chunkId === 'fmt ' && chunkSize >= 16 && chunkDataStart + 16 <= wavBytes.byteLength) {
      audioFormat = view.getUint16(chunkDataStart, true);
      numChannels = view.getUint16(chunkDataStart + 2, true);
      sampleRate = view.getUint32(chunkDataStart + 4, true);
      bitsPerSample = view.getUint16(chunkDataStart + 14, true);
    } else if (chunkId === 'data') {
      dataOffset = chunkDataStart;
      dataSize = Math.min(chunkSize, wavBytes.byteLength - chunkDataStart);
      break;
    }

    const paddedChunkSize = chunkSize + (chunkSize % 2);
    if (paddedChunkSize <= 0) break;
    cursor = chunkDataStart + paddedChunkSize;
  }

  if (dataOffset === -1 || dataSize <= 0) {
    throw new Error('Video has no decodable audio samples.');
  }
  if (audioFormat !== 1 || bitsPerSample !== 16 || numChannels < 1 || sampleRate <= 0) {
    throw new Error(
      `Unsupported WAV audio format (codec=${audioFormat}, bits=${bitsPerSample}, ch=${numChannels}).`
    );
  }

  const bytesPerFrame = numChannels * 2;
  const frameCount = Math.floor(dataSize / bytesPerFrame);
  if (frameCount === 0) {
    throw new Error('Audio track has zero spoken samples.');
  }

  const mono = new Float32Array(frameCount);
  let maxAbs = 0;
  for (let i = 0; i < frameCount; i += 1) {
    let sum = 0;
    const frameBase = dataOffset + i * bytesPerFrame;
    for (let ch = 0; ch < numChannels; ch += 1) {
      const sample = view.getInt16(frameBase + ch * 2, true) / 0x8000;
      sum += sample;
    }
    const mixed = sum / numChannels;
    mono[i] = mixed;
    const abs = Math.abs(mixed);
    if (abs > maxAbs) maxAbs = abs;
  }

  if (maxAbs < 1e-6) {
    throw new Error(
      'Audio track contains only silence. Ensure the video has an audible audio track.'
    );
  }

  const pcm16k =
    sampleRate === WHISPER_TARGET_SAMPLE_RATE
      ? mono
      : resampleMonoPcm(mono, sampleRate, WHISPER_TARGET_SAMPLE_RATE);

  return {
    pcm16k,
    sampleRate: WHISPER_TARGET_SAMPLE_RATE,
    durationSec: Math.round((pcm16k.length / WHISPER_TARGET_SAMPLE_RATE) * 1000) / 1000,
  };
}

export function uint8ArrayToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    parts.push(String.fromCharCode(...chunk));
  }
  return btoa(parts.join(''));
}

export interface ExtractedAudioTrack {
  audioBase64: string;
  audioMimeType: string;
  durationSec: number;
  slicedStartSec: number;
  slicedEndSec: number;
  speechEnvelope: number[];
  envelopeFrameSec: number;
}

const decodedAudioCache = new TtlLruCache<AudioBuffer>({
  maxEntries: 2,
  defaultTtlMs: 10 * 60 * 1000,
});

export function evictCachedAudioBuffer(objectUrl: string): void {
  decodedAudioCache.delete(objectUrl);
}

function resolveSliceBoundsOrThrow(
  totalDuration: number,
  options?: {
    startSec?: number;
    endSec?: number;
    maxDurationSec?: number;
  }
): { startSec: number; endSec: number } {
  if (!Number.isFinite(totalDuration) || totalDuration <= 0.1) {
    throw new Error('This media file has no playable audio duration.');
  }

  const maxDurationSec = Math.max(1, options?.maxDurationSec ?? 180);
  const requestedStart = options?.startSec ?? 0;
  const startSec = Math.max(0, Number.isFinite(requestedStart) ? requestedStart : 0);

  if (startSec >= totalDuration - 0.05) {
    throw new Error(
      `Clip start (${startSec.toFixed(1)}s) is beyond the audio duration (${totalDuration.toFixed(
        1
      )}s).`
    );
  }

  const rawEndSec =
    options?.endSec !== undefined && Number.isFinite(options.endSec)
      ? Math.min(options.endSec, totalDuration)
      : Math.min(totalDuration, startSec + maxDurationSec);

  const endSec = Math.min(totalDuration, Math.min(rawEndSec, startSec + maxDurationSec));
  if (endSec - startSec < 0.15) {
    throw new Error('Selected clip window is too short (< 0.15s) to transcribe audio.');
  }

  return { startSec, endSec };
}

function extractMonoSliceFromAudioBuffer(
  audioBuffer: AudioBuffer,
  options?: {
    startSec?: number;
    endSec?: number;
    maxDurationSec?: number;
    targetSampleRate?: number;
  }
): {
  resampled: Float32Array;
  sampleRate: number;
  startSec: number;
  endSec: number;
} {
  if (audioBuffer.numberOfChannels <= 0 || audioBuffer.length <= 0) {
    throw new Error('This video has no audio track.');
  }

  const targetSampleRate = options?.targetSampleRate ?? WHISPER_TARGET_SAMPLE_RATE;
  const { startSec, endSec } = resolveSliceBoundsOrThrow(audioBuffer.duration, options);

  const startSample = Math.floor(startSec * audioBuffer.sampleRate);
  const endSample = Math.min(audioBuffer.length, Math.ceil(endSec * audioBuffer.sampleRate));
  const length = Math.max(0, endSample - startSample);
  if (length === 0) {
    throw new Error('Selected clip slice contains zero audio samples.');
  }

  const mono = new Float32Array(length);
  const channelCount = audioBuffer.numberOfChannels;
  let maxAbs = 0;

  for (let ch = 0; ch < channelCount; ch += 1) {
    const channelData = audioBuffer.getChannelData(ch);
    for (let i = 0; i < length; i += 1) {
      const val = channelData[startSample + i];
      if (Number.isFinite(val)) {
        mono[i] += val / channelCount;
      }
    }
  }

  for (let i = 0; i < length; i += 1) {
    const abs = Math.abs(mono[i]);
    if (abs > maxAbs) maxAbs = abs;
  }

  if (maxAbs < 1e-6) {
    throw new Error(
      'This clip has no audible speech or sound (audio track is completely silent).'
    );
  }

  const resampled = resampleMonoPcm(mono, audioBuffer.sampleRate, targetSampleRate);
  if (resampled.length === 0) {
    throw new Error('Failed to resample clip audio to mono 16kHz.');
  }

  // Always return an owned Float32Array guaranteed finite
  const sanitized =
    audioBuffer.sampleRate === targetSampleRate ? new Float32Array(resampled) : resampled;

  return {
    resampled: sanitized,
    sampleRate: targetSampleRate,
    startSec,
    endSec,
  };
}

function sliceAudioBufferToWavTrack(
  audioBuffer: AudioBuffer,
  options?: {
    startSec?: number;
    endSec?: number;
    maxDurationSec?: number;
    targetSampleRate?: number;
  }
): ExtractedAudioTrack {
  const { resampled, sampleRate, startSec, endSec } = extractMonoSliceFromAudioBuffer(
    audioBuffer,
    {
      ...options,
      maxDurationSec: options?.maxDurationSec ?? 120,
      targetSampleRate: options?.targetSampleRate ?? WHISPER_TARGET_SAMPLE_RATE,
    }
  );

  const wavBytes = encodePcm16Wav(resampled, sampleRate);
  const audioBase64 = uint8ArrayToBase64(wavBytes);
  if (audioBase64.length > MAX_GEMINI_AUDIO_BASE64_CHARS) {
    throw new Error(
      'Extracted audio exceeds the 9 MB Gemini payload limit. Trim a shorter clip (< 90s) or use Browser Whisper.'
    );
  }

  const envelopeFrameSec = 0.05;
  const speechEnvelope = computeAudioEnergyEnvelope(resampled, sampleRate, envelopeFrameSec);
  return {
    audioBase64,
    audioMimeType: 'audio/wav',
    durationSec: Math.round((endSec - startSec) * 1000) / 1000,
    slicedStartSec: Math.round(startSec * 1000) / 1000,
    slicedEndSec: Math.round(endSec * 1000) / 1000,
    speechEnvelope,
    envelopeFrameSec,
  };
}

async function decodeBlobToAudioBufferOrThrow(source: Blob | File): Promise<AudioBuffer> {
  if (source.size === 0) {
    throw new Error('The selected video/audio file is empty (0 bytes).');
  }
  if (source.size > MAX_BROWSER_AUDIO_FILE_BYTES) {
    throw new Error(
      `File size (${Math.round(
        source.size / (1024 * 1024)
      )} MB) exceeds the 90 MB browser audio decode limit. Trim a shorter clip or use Gemini AI.`
    );
  }

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) {
    throw new Error('Web Audio API is unavailable in this browser.');
  }

  let audioCtx: AudioContext | null = null;
  try {
    const arrayBuffer = await source.arrayBuffer();
    audioCtx = new AudioCtx();
    const decoded = await audioCtx.decodeAudioData(arrayBuffer.slice(0));
    if (!decoded || decoded.numberOfChannels <= 0 || decoded.length <= 0) {
      throw new Error('This video file has no audio track.');
    }
    return decoded;
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : '';
    if (/no audio track/i.test(msg)) {
      throw err instanceof Error ? err : new Error(msg);
    }
    throw new Error(
      'Could not decode audio from this video. Make sure the file contains a valid audio track (MP4, WebM, MOV, MP3, or WAV).'
    );
  } finally {
    if (audioCtx) {
      await audioCtx.close().catch(() => {});
    }
  }
}

async function loadCachedAudioBufferFromObjectUrl(objectUrl: string): Promise<AudioBuffer> {
  let audioBuffer = decodedAudioCache.get(objectUrl);
  if (!audioBuffer) {
    let res: Response;
    try {
      res = await fetch(objectUrl);
    } catch {
      throw new Error(
        'Could not access the local video audio buffer. Try re-uploading the video/audio file.'
      );
    }
    if (!res.ok) {
      throw new Error(
        `Could not read clip audio buffer (HTTP ${res.status}). Try re-uploading the file.`
      );
    }
    const blob = await res.blob();
    audioBuffer = await decodeBlobToAudioBufferOrThrow(blob);
    decodedAudioCache.set(objectUrl, audioBuffer);
  }
  return audioBuffer;
}

/**
 * Decodes the audio track from an uploaded video or audio Blob/File in the browser,
 * slices the requested time window (capped at maxDurationSec), downsamples to 16kHz
 * mono WAV, and returns base64 suitable for Gemini audio transcription.
 */
export async function extractAudioTrackBase64(
  source: Blob | File,
  options?: {
    startSec?: number;
    endSec?: number;
    maxDurationSec?: number;
    targetSampleRate?: number;
  }
): Promise<ExtractedAudioTrack> {
  const audioBuffer = await decodeBlobToAudioBufferOrThrow(source);
  return sliceAudioBufferToWavTrack(audioBuffer, options);
}

export async function extractAudioFromObjectUrl(
  objectUrl: string,
  options?: {
    startSec?: number;
    endSec?: number;
    maxDurationSec?: number;
  }
): Promise<ExtractedAudioTrack> {
  const audioBuffer = await loadCachedAudioBufferFromObjectUrl(objectUrl);
  return sliceAudioBufferToWavTrack(audioBuffer, options);
}

export interface ExtractedMonoPcmTrack {
  pcm16k: Float32Array;
  sampleRate: number;
  durationSec: number;
  slicedStartSec: number;
  slicedEndSec: number;
  speechEnvelope: number[];
  envelopeFrameSec: number;
}

function sliceAudioBufferToMonoPcm(
  audioBuffer: AudioBuffer,
  options?: {
    startSec?: number;
    endSec?: number;
    maxDurationSec?: number;
    targetSampleRate?: number;
  }
): ExtractedMonoPcmTrack {
  const targetSampleRate = options?.targetSampleRate ?? WHISPER_TARGET_SAMPLE_RATE;
  const { resampled, sampleRate, startSec, endSec } = extractMonoSliceFromAudioBuffer(
    audioBuffer,
    {
      ...options,
      maxDurationSec: options?.maxDurationSec ?? 180,
      targetSampleRate,
    }
  );
  const envelopeFrameSec = 0.05;
  const speechEnvelope = computeAudioEnergyEnvelope(resampled, sampleRate, envelopeFrameSec);
  return {
    pcm16k: resampled,
    sampleRate,
    durationSec: Math.round((endSec - startSec) * 1000) / 1000,
    slicedStartSec: Math.round(startSec * 1000) / 1000,
    slicedEndSec: Math.round(endSec * 1000) / 1000,
    speechEnvelope,
    envelopeFrameSec,
  };
}

/**
 * Extracts raw 16kHz mono Float32Array PCM directly from an uploaded Blob/File
 * for zero-overhead local Browser Whisper transcription.
 */
export async function extractMonoPcmFromBlob(
  source: Blob | File,
  options?: {
    startSec?: number;
    endSec?: number;
    maxDurationSec?: number;
  }
): Promise<ExtractedMonoPcmTrack> {
  const audioBuffer = await decodeBlobToAudioBufferOrThrow(source);
  return sliceAudioBufferToMonoPcm(audioBuffer, {
    ...options,
    targetSampleRate: WHISPER_TARGET_SAMPLE_RATE,
  });
}

/**
 * Extracts raw 16kHz mono Float32Array PCM from a cached or fetched video object URL
 * for local Browser Whisper transcription without WAV/base64 overhead.
 */
export async function extractMonoPcmFromObjectUrl(
  objectUrl: string,
  options?: {
    startSec?: number;
    endSec?: number;
    maxDurationSec?: number;
  }
): Promise<ExtractedMonoPcmTrack> {
  const audioBuffer = await loadCachedAudioBufferFromObjectUrl(objectUrl);
  return sliceAudioBufferToMonoPcm(audioBuffer, {
    ...options,
    targetSampleRate: WHISPER_TARGET_SAMPLE_RATE,
  });
}

/**
 * Extracts clip-bounded mono 16kHz Float32Array PCM from a remote video/audio URL
 * via the CORS-safe server `/api/extract-audio` endpoint.
 */
export async function extractMonoPcmFromUrl(
  mediaUrl: string,
  options?: {
    startSec?: number;
    endSec?: number;
    maxDurationSec?: number;
    signal?: AbortSignal;
  }
): Promise<ExtractedMonoPcmTrack> {
  const response = await fetch('/api/extract-audio', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: options?.signal,
    body: JSON.stringify({
      url: mediaUrl,
      startSec: options?.startSec,
      endSec: options?.endSec,
      maxDurationSec: options?.maxDurationSec ?? 180,
    }),
  });

  if (!response.ok) {
    let errorMsg = `Remote audio extraction failed (HTTP ${response.status}).`;
    const raw = await response.text().catch(() => '');
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as { error?: string };
        if (parsed?.error) errorMsg = parsed.error;
      } catch {
        errorMsg = raw.slice(0, 220);
      }
    }
    throw new Error(errorMsg);
  }

  const arrayBuffer = await response.arrayBuffer();
  const parsed = parsePcm16WavToMono16k(new Uint8Array(arrayBuffer));
  const envelopeFrameSec = 0.05;
  const speechEnvelope = computeAudioEnergyEnvelope(
    parsed.pcm16k,
    WHISPER_TARGET_SAMPLE_RATE,
    envelopeFrameSec
  );
  const slicedStartSec = Math.max(0, Math.round((options?.startSec ?? 0) * 1000) / 1000);
  const slicedEndSec = Math.round((slicedStartSec + parsed.durationSec) * 1000) / 1000;

  return {
    pcm16k: parsed.pcm16k,
    sampleRate: WHISPER_TARGET_SAMPLE_RATE,
    durationSec: parsed.durationSec,
    slicedStartSec,
    slicedEndSec,
    speechEnvelope,
    envelopeFrameSec,
  };
}

/**
 * Extracts only the lightweight 20fps RMS speech energy envelope for a clip slice
 * from a cached or fetched video object URL so Studio can snap captions to real speech
 * instantaneously without re-encoding WAV or calling the server.
 */
export async function extractSpeechEnvelopeFromObjectUrl(
  objectUrl: string,
  options?: {
    startSec?: number;
    endSec?: number;
    frameDurationSec?: number;
  }
): Promise<{ envelope: number[]; frameDurationSec: number } | null> {
  try {
    const audioBuffer = await loadCachedAudioBufferFromObjectUrl(objectUrl);
    const { resampled, sampleRate } = extractMonoSliceFromAudioBuffer(audioBuffer, {
      startSec: options?.startSec,
      endSec: options?.endSec,
      maxDurationSec: 180,
      targetSampleRate: audioBuffer.sampleRate,
    });
    const frameDurationSec = options?.frameDurationSec ?? 0.05;
    const envelope = computeAudioEnergyEnvelope(resampled, sampleRate, frameDurationSec);
    return { envelope, frameDurationSec };
  } catch {
    return null;
  }
}

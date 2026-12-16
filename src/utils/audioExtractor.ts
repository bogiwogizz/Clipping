/**
 * Pure PCM resampling + 16-bit mono WAV encoding utilities and browser audio
 * track extraction so AI can listen directly to spoken words in uploaded videos.
 */
import { TtlLruCache } from './perfUtils';
import { computeAudioEnergyEnvelope } from './captionSync';

export function resampleMonoPcm(
  samples: Float32Array,
  sourceSampleRate: number,
  targetSampleRate = 16000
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
    result[i] = samples[leftIdx] * (1 - frac) + samples[rightIdx] * frac;
  }

  return result;
}

export function encodePcm16Wav(
  monoSamples: Float32Array,
  sampleRate = 16000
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
    const clamped = Math.max(-1, Math.min(1, monoSamples[i]));
    const int16 = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
    view.setInt16(offset, int16, true);
    offset += 2;
  }

  return new Uint8Array(buffer);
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

function sliceAudioBufferToWavTrack(
  audioBuffer: AudioBuffer,
  options?: {
    startSec?: number;
    endSec?: number;
    maxDurationSec?: number;
    targetSampleRate?: number;
  }
): ExtractedAudioTrack | null {
  const maxDurationSec = options?.maxDurationSec ?? 120;
  const targetSampleRate = options?.targetSampleRate ?? 16000;
  const totalDuration = audioBuffer.duration;
  if (!Number.isFinite(totalDuration) || totalDuration <= 0.1) {
    return null;
  }

  const startSec = Math.max(0, Math.min(options?.startSec ?? 0, Math.max(0, totalDuration - 1)));
  const rawEndSec =
    options?.endSec !== undefined
      ? Math.min(options.endSec, totalDuration)
      : Math.min(totalDuration, startSec + maxDurationSec);
  const endSec = Math.max(
    startSec + 0.5,
    Math.min(totalDuration, Math.min(rawEndSec, startSec + maxDurationSec))
  );

  const startSample = Math.floor(startSec * audioBuffer.sampleRate);
  const endSample = Math.min(audioBuffer.length, Math.ceil(endSec * audioBuffer.sampleRate));
  const length = Math.max(0, endSample - startSample);
  if (length === 0) return null;

  // Mix down all channels to mono
  const mono = new Float32Array(length);
  const channelCount = audioBuffer.numberOfChannels;
  for (let ch = 0; ch < channelCount; ch += 1) {
    const channelData = audioBuffer.getChannelData(ch);
    for (let i = 0; i < length; i += 1) {
      mono[i] += channelData[startSample + i] / channelCount;
    }
  }

  const resampled = resampleMonoPcm(mono, audioBuffer.sampleRate, targetSampleRate);
  const wavBytes = encodePcm16Wav(resampled, targetSampleRate);
  const envelopeFrameSec = 0.05;
  const speechEnvelope = computeAudioEnergyEnvelope(resampled, targetSampleRate, envelopeFrameSec);
  return {
    audioBase64: uint8ArrayToBase64(wavBytes),
    audioMimeType: 'audio/wav',
    durationSec: Math.round((endSec - startSec) * 1000) / 1000,
    slicedStartSec: Math.round(startSec * 1000) / 1000,
    slicedEndSec: Math.round(endSec * 1000) / 1000,
    speechEnvelope,
    envelopeFrameSec,
  };
}

async function decodeBlobToAudioBuffer(source: Blob | File): Promise<AudioBuffer | null> {
  // Skip decoding extremely large raw video files (>90 MB) in browser memory
  if (source.size === 0 || source.size > 90 * 1024 * 1024) {
    return null;
  }

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) {
    return null;
  }

  let audioCtx: AudioContext | null = null;
  try {
    const arrayBuffer = await source.arrayBuffer();
    audioCtx = new AudioCtx();
    return await audioCtx.decodeAudioData(arrayBuffer.slice(0));
  } catch {
    return null;
  } finally {
    if (audioCtx) {
      await audioCtx.close().catch(() => {});
    }
  }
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
): Promise<ExtractedAudioTrack | null> {
  const audioBuffer = await decodeBlobToAudioBuffer(source);
  if (!audioBuffer) return null;
  return sliceAudioBufferToWavTrack(audioBuffer, options);
}

export async function extractAudioFromObjectUrl(
  objectUrl: string,
  options?: {
    startSec?: number;
    endSec?: number;
    maxDurationSec?: number;
  }
): Promise<ExtractedAudioTrack | null> {
  try {
    let audioBuffer = decodedAudioCache.get(objectUrl);
    if (!audioBuffer) {
      const res = await fetch(objectUrl);
      if (!res.ok) return null;
      const blob = await res.blob();
      audioBuffer = (await decodeBlobToAudioBuffer(blob)) ?? undefined;
      if (!audioBuffer) return null;
      decodedAudioCache.set(objectUrl, audioBuffer);
    }
    return sliceAudioBufferToWavTrack(audioBuffer, options);
  } catch {
    return null;
  }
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
): ExtractedMonoPcmTrack | null {
  const maxDurationSec = options?.maxDurationSec ?? 180;
  const targetSampleRate = options?.targetSampleRate ?? 16000;
  const totalDuration = audioBuffer.duration;
  if (!Number.isFinite(totalDuration) || totalDuration <= 0.1) {
    return null;
  }

  const startSec = Math.max(0, Math.min(options?.startSec ?? 0, Math.max(0, totalDuration - 0.5)));
  const rawEndSec =
    options?.endSec !== undefined
      ? Math.min(options.endSec, totalDuration)
      : Math.min(totalDuration, startSec + maxDurationSec);
  const endSec = Math.max(
    startSec + 0.5,
    Math.min(totalDuration, Math.min(rawEndSec, startSec + maxDurationSec))
  );

  const startSample = Math.floor(startSec * audioBuffer.sampleRate);
  const endSample = Math.min(audioBuffer.length, Math.ceil(endSec * audioBuffer.sampleRate));
  const length = Math.max(0, endSample - startSample);
  if (length === 0) return null;

  const mono = new Float32Array(length);
  const channelCount = audioBuffer.numberOfChannels;
  for (let ch = 0; ch < channelCount; ch += 1) {
    const channelData = audioBuffer.getChannelData(ch);
    for (let i = 0; i < length; i += 1) {
      mono[i] += channelData[startSample + i] / channelCount;
    }
  }

  const pcm16k = resampleMonoPcm(mono, audioBuffer.sampleRate, targetSampleRate);
  const envelopeFrameSec = 0.05;
  const speechEnvelope = computeAudioEnergyEnvelope(pcm16k, targetSampleRate, envelopeFrameSec);
  return {
    pcm16k,
    sampleRate: targetSampleRate,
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
): Promise<ExtractedMonoPcmTrack | null> {
  const audioBuffer = await decodeBlobToAudioBuffer(source);
  if (!audioBuffer) return null;
  return sliceAudioBufferToMonoPcm(audioBuffer, options);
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
): Promise<ExtractedMonoPcmTrack | null> {
  try {
    let audioBuffer = decodedAudioCache.get(objectUrl);
    if (!audioBuffer) {
      const res = await fetch(objectUrl);
      if (!res.ok) return null;
      const blob = await res.blob();
      audioBuffer = (await decodeBlobToAudioBuffer(blob)) ?? undefined;
      if (!audioBuffer) return null;
      decodedAudioCache.set(objectUrl, audioBuffer);
    }
    return sliceAudioBufferToMonoPcm(audioBuffer, options);
  } catch {
    return null;
  }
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
    let audioBuffer = decodedAudioCache.get(objectUrl);
    if (!audioBuffer) {
      const res = await fetch(objectUrl);
      if (!res.ok) return null;
      const blob = await res.blob();
      audioBuffer = (await decodeBlobToAudioBuffer(blob)) ?? undefined;
      if (!audioBuffer) return null;
      decodedAudioCache.set(objectUrl, audioBuffer);
    }

    const totalDuration = audioBuffer.duration;
    if (!Number.isFinite(totalDuration) || totalDuration <= 0.1) return null;

    const startSec = Math.max(0, Math.min(options?.startSec ?? 0, Math.max(0, totalDuration - 0.5)));
    const endSec =
      options?.endSec !== undefined
        ? Math.max(startSec + 0.5, Math.min(options.endSec, totalDuration))
        : totalDuration;

    const startSample = Math.floor(startSec * audioBuffer.sampleRate);
    const endSample = Math.min(audioBuffer.length, Math.ceil(endSec * audioBuffer.sampleRate));
    const length = Math.max(0, endSample - startSample);
    if (length === 0) return null;

    const mono = new Float32Array(length);
    const channelCount = audioBuffer.numberOfChannels;
    for (let ch = 0; ch < channelCount; ch += 1) {
      const channelData = audioBuffer.getChannelData(ch);
      for (let i = 0; i < length; i += 1) {
        mono[i] += channelData[startSample + i] / channelCount;
      }
    }

    const frameDurationSec = options?.frameDurationSec ?? 0.05;
    const envelope = computeAudioEnergyEnvelope(mono, audioBuffer.sampleRate, frameDurationSec);
    return { envelope, frameDurationSec };
  } catch {
    return null;
  }
}

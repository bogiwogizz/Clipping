import 'dotenv/config';
import { spawn } from 'child_process';
import dns from 'dns/promises';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs/promises';
import net from 'net';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type, type Part } from '@google/genai';
import {
  distributePlainTranscriptToCues,
  expandTimedCuesToWords,
  parseBracketedTranscriptToCues,
  type RawTimedCue,
} from './src/utils/captionSync.ts';
import { safeParseJsonObject, TtlLruCache } from './src/utils/perfUtils.ts';
import {
  buildDefaultClipDescription,
  mergeViralTags,
  normalizeHashtags,
} from './src/utils/viralMetadata.ts';
import {
  buildAnalyzeVideoPrompt,
  normalizeAnalyzedClips,
  type RawAnalyzedClip,
} from './src/utils/analyzePromptBuilder.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

let cachedGeminiKey: string | null = null;
let cachedGeminiClient: GoogleGenAI | null = null;

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    cachedGeminiKey = null;
    cachedGeminiClient = null;
    return null;
  }
  if (cachedGeminiClient && cachedGeminiKey === apiKey) {
    return cachedGeminiClient;
  }
  cachedGeminiKey = apiKey;
  cachedGeminiClient = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
  return cachedGeminiClient;
}

interface KeyframeInput {
  timestampSec: number;
  dataUrl: string;
}

interface AnalyzeVideoBody {
  sourceTitle?: string;
  sourceUrl?: string;
  fileName?: string;
  durationSec?: number;
  analyzedWindowSec?: number;
  transcript?: string;
  clipCount?: number;
  minDurationSec?: number;
  maxDurationSec?: number;
  editIntensity?: string;
  language?: string;
  keyframes?: KeyframeInput[];
  audioBase64?: string;
  audioMimeType?: string;
}

interface SocialCopyBody {
  clipTitle?: string;
  sourceTitle?: string;
  transcriptText?: string;
  hookTitle?: string;
  platforms?: string[];
}

function parseDataUrl(
  dataUrl: string,
  fallbackMime = 'image/jpeg'
): { mimeType: string; data: string } | null {
  const trimmed = (dataUrl || '').trim();
  if (!trimmed) return null;
  const match = /^data:(image\/[a-zA-Z0-9.+-]+)(?:;[^,]*)?;base64,([\s\S]+)$/i.exec(trimmed);
  if (match) {
    const rawMime = match[1].toLowerCase();
    const mimeType = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
    const cleanData = match[2].replace(/\s+/g, '');
    return cleanData.length > 0 ? { mimeType, data: cleanData } : null;
  }
  if (!trimmed.startsWith('data:')) {
    const cleanData = trimmed.replace(/\s+/g, '');
    if (/^[A-Za-z0-9+/=]+$/.test(cleanData) && cleanData.length >= 64) {
      return { mimeType: fallbackMime, data: cleanData };
    }
  }
  return null;
}

function normalizeAudioBase64(rawAudio: unknown): string {
  if (typeof rawAudio !== 'string') return '';
  const trimmed = rawAudio.trim();
  if (!trimmed) return '';
  const stripped = trimmed.replace(/^data:audio\/[^;]+(?:;[^,]*)?;base64,/i, '');
  return stripped.replace(/\s+/g, '');
}

const modelQuotaCooldownUntil = new Map<string, number>();

function isAuthErrorMessage(msg: string): boolean {
  const lower = msg.toLowerCase();
  return (
    msg.includes('401') ||
    msg.includes('403') ||
    msg.includes('UNAUTHENTICATED') ||
    msg.includes('PERMISSION_DENIED') ||
    msg.includes('API_KEY_INVALID') ||
    msg.includes('ACCESS_TOKEN_TYPE_UNSUPPORTED') ||
    lower.includes('api key not valid') ||
    lower.includes('invalid api key')
  );
}

function isQuotaErrorMessage(msg: string): boolean {
  return (
    msg.includes('429') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.toLowerCase().includes('quota exceeded')
  );
}

function markModelQuotaCooldown(model: string, msg: string): void {
  const isDailyLimit = /per day|free_tier_requests|limit:\s*20/i.test(msg);
  const cooldownMs = isDailyLimit ? 10 * 60 * 1000 : 60 * 1000;
  modelQuotaCooldownUntil.set(model, Date.now() + cooldownMs);
}

function isModelCoolingDown(model: string): boolean {
  const until = modelQuotaCooldownUntil.get(model);
  if (!until) return false;
  if (Date.now() >= until) {
    modelQuotaCooldownUntil.delete(model);
    return false;
  }
  return true;
}

function buildModelAttemptPlan(timeoutBoostMs = 0): Array<{
  model: 'gemini-4-hydrogen' | 'gemini-3.5-flash-lite';
  timeoutMs: number;
  backoffMs: number;
}> {
  const hydrogenReady = !isModelCoolingDown('gemini-4-hydrogen');
  const lite35Ready = !isModelCoolingDown('gemini-3.5-flash-lite');

  const plan: Array<{
    model: 'gemini-4-hydrogen' | 'gemini-3.5-flash-lite';
    timeoutMs: number;
    backoffMs: number;
  }> = [];

  if (hydrogenReady) {
    plan.push({ model: 'gemini-4-hydrogen', timeoutMs: 28000 + timeoutBoostMs, backoffMs: 500 });
  }
  if (lite35Ready) {
    plan.push(
      { model: 'gemini-3.5-flash-lite', timeoutMs: 28000 + timeoutBoostMs, backoffMs: 1000 },
      { model: 'gemini-3.5-flash-lite', timeoutMs: 30000 + timeoutBoostMs, backoffMs: 0 }
    );
  }
  if (plan.length === 0) {
    plan.push(
      { model: 'gemini-3.5-flash-lite', timeoutMs: 26000 + timeoutBoostMs, backoffMs: 800 },
      { model: 'gemini-4-hydrogen', timeoutMs: 28000 + timeoutBoostMs, backoffMs: 0 }
    );
  }
  return plan;
}

function extractReadableError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : 'Unexpected server error while calling Gemini API.';
  let message = raw;
  try {
    const parsed = JSON.parse(raw);
    if (parsed?.error?.message) {
      message = String(parsed.error.message);
    }
  } catch {
    // Keep raw message if not JSON
  }

  if (isAuthErrorMessage(raw) || isAuthErrorMessage(message)) {
    const isUnauthenticated =
      raw.includes('401') ||
      raw.includes('UNAUTHENTICATED') ||
      message.toLowerCase().includes('api key not valid');
    return {
      status: isUnauthenticated ? 401 : 403,
      message:
        'Your Gemini API key is invalid or unauthorized. Please check or select a valid GEMINI_API_KEY in Settings > Secrets and try again.',
    };
  }

  if (isQuotaErrorMessage(raw) || isQuotaErrorMessage(message)) {
    return {
      status: 429,
      message:
        'Gemini free-tier request limit reached for now. Please retry shortly or select a billing-enabled API key in Settings > Secrets.',
    };
  }

  if (
    raw.includes('503') ||
    raw.includes('UNAVAILABLE') ||
    message.toLowerCase().includes('high demand')
  ) {
    return {
      status: 503,
      message,
    };
  }

  if (message.toLowerCase().includes('timed out')) {
    return {
      status: 504,
      message,
    };
  }

  const errObj = err as { status?: number; statusCode?: number } | null;
  const explicitStatus =
    typeof errObj?.status === 'number' && errObj.status >= 400 && errObj.status < 600
      ? errObj.status
      : typeof errObj?.statusCode === 'number' && errObj.statusCode >= 400 && errObj.statusCode < 600
        ? errObj.statusCode
        : 500;

  return { status: explicitStatus, message };
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  });
}

async function generateWithResilience(
  ai: GoogleGenAI,
  request: Omit<Parameters<GoogleGenAI['models']['generateContent']>[0], 'model'>,
  timeoutBoostMs = 0
) {
  const attempts = buildModelAttemptPlan(timeoutBoostMs);
  let lastError: unknown;

  for (let i = 0; i < attempts.length; i += 1) {
    const { model, timeoutMs, backoffMs } = attempts[i];
    if (i > 0 && isModelCoolingDown(model)) {
      continue;
    }

    const config =
      model === 'gemini-4-hydrogen'
        ? {
            ...(request.config ?? {}),
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          }
        : request.config;

    try {
      return await withTimeout(
        ai.models.generateContent({
          ...request,
          model,
          config,
        }),
        timeoutMs,
        model
      );
    } catch (err: unknown) {
      lastError = err;
      const msg = err instanceof Error ? err.message : '';
      if (isAuthErrorMessage(msg)) {
        throw err;
      }
      if (
        isQuotaErrorMessage(msg) ||
        msg.includes('503') ||
        msg.includes('timed out') ||
        msg.toLowerCase().includes('high demand')
      ) {
        markModelQuotaCooldown(model, msg);
      }
      if (i < attempts.length - 1 && backoffMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, backoffMs));
      }
    }
  }

  throw lastError;
}

async function transcribeAudioWithGemini(
  ai: GoogleGenAI,
  audioBase64: string,
  audioMimeType: string,
  language?: string
): Promise<string | null> {
  const cleanMime = (audioMimeType || 'audio/wav').split(';')[0].trim();
  const audioPart = {
    inlineData: {
      mimeType: cleanMime.startsWith('audio/') ? cleanMime : 'audio/wav',
      data: audioBase64,
    },
  };
  const instruction = [
    'Listen carefully to the audio track and transcribe EVERY spoken word verbatim with exact timing.',
    'Format each tight spoken phrase (1.0 to 2.5 seconds, 3 to 5 words, breaking at every breath or pause > 0.25s) on its own line with exact start and end timestamps relative to 00:00.0 at the start of this audio clip:',
    '[MM:SS.s - MM:SS.s] exact spoken words',
    'Rules: Timestamp the EXACT moment each phrase starts and stops being spoken (do NOT include leading silence). Do NOT summarize, do NOT skip speech, and do NOT invent words.',
    language ? `Target caption language context: ${language}.` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const transcribeAttempts: Array<{
    model: 'gemini-3.5-transcribe' | 'gemini-4-hydrogen' | 'gemini-3.5-flash-lite';
    timeoutMs: number;
  }> = [
    { model: 'gemini-3.5-transcribe', timeoutMs: 22000 },
    { model: 'gemini-4-hydrogen', timeoutMs: 22000 },
    { model: 'gemini-3.5-flash-lite', timeoutMs: 18000 },
  ];

  for (const { model, timeoutMs } of transcribeAttempts) {
    try {
      const result = await withTimeout(
        ai.models.generateContent({
          model,
          contents: { parts: [audioPart, { text: instruction }] },
          config:
            model === 'gemini-4-hydrogen'
              ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
              : undefined,
        }),
        timeoutMs,
        model
      );
      const text = (result.text ?? '').trim();
      if (text) return text;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      if (isAuthErrorMessage(msg)) {
        throw err;
      }
      // Try next transcription model
    }
  }
  return null;
}

function normalizeVideoUrlServer(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (/^(?:www\.|m\.)?(?:youtube\.com|youtu\.be|twitch\.tv|kick\.com)\//i.test(trimmed)) {
    return `https://${trimmed}`;
  }
  return trimmed;
}

function extractYouTubeIdServer(rawInput: string): string | null {
  const normalized = normalizeVideoUrlServer(rawInput);
  if (!normalized) return null;
  try {
    const url = new URL(normalized);
    const host = url.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '');
    if (host === 'youtu.be') {
      const id = url.pathname.split('/').filter(Boolean)[0] ?? '';
      return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
    }
    if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
      const vParam = url.searchParams.get('v');
      if (vParam && /^[A-Za-z0-9_-]{11}$/.test(vParam)) return vParam;
      const parts = url.pathname.split('/').filter(Boolean);
      if (
        parts.length >= 2 &&
        (parts[0] === 'shorts' || parts[0] === 'live' || parts[0] === 'embed' || parts[0] === 'v')
      ) {
        const candidate = parts[1];
        return /^[A-Za-z0-9_-]{11}$/.test(candidate) ? candidate : null;
      }
    }
  } catch {
    return null;
  }
  return null;
}

interface ResolvedYouTubeMeta {
  youtubeVideoId: string;
  canonicalUrl: string;
  title: string;
  channelName: string;
  thumbnailUrl: string;
}

const youtubeMetaCache = new TtlLruCache<ResolvedYouTubeMeta>({
  maxEntries: 200,
  defaultTtlMs: 30 * 60 * 1000,
});

interface CachedAutoCaptionsPayload {
  language: string;
  captionSource: 'audio-transcribed' | 'youtube-audio-scanned' | 'video-context';
  heardTranscript?: string;
  words: Array<{ text: string; start: number; end: number }>;
}

const autoCaptionsCache = new TtlLruCache<CachedAutoCaptionsPayload>({
  maxEntries: 100,
  defaultTtlMs: 15 * 60 * 1000,
});

const analyzeVideoCache = new TtlLruCache<Record<string, unknown>>({
  maxEntries: 40,
  defaultTtlMs: 15 * 60 * 1000,
});

async function fetchYouTubeMeta(rawUrl: string): Promise<ResolvedYouTubeMeta | null> {
  const videoId = extractYouTubeIdServer(rawUrl);
  if (!videoId) return null;

  const cached = youtubeMetaCache.get(videoId);
  if (cached) return cached;

  const canonicalUrl = `https://www.youtube.com/watch?v=${videoId}`;
  const fallbackThumb = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

  try {
    const oembedRes = await fetch(
      `https://www.youtube.com/oembed?url=${encodeURIComponent(canonicalUrl)}&format=json`,
      { signal: AbortSignal.timeout(5000) }
    );
    if (oembedRes.ok) {
      const data = (await oembedRes.json()) as {
        title?: string;
        author_name?: string;
        thumbnail_url?: string;
      };
      const resolved: ResolvedYouTubeMeta = {
        youtubeVideoId: videoId,
        canonicalUrl,
        title: (data.title || '').trim() || `YouTube Video (${videoId})`,
        channelName: (data.author_name || '').trim() || 'YouTube',
        thumbnailUrl: data.thumbnail_url || fallbackThumb,
      };
      youtubeMetaCache.set(videoId, resolved);
      return resolved;
    }
  } catch {
    // Fall back to canonical YouTube thumbnail & ID
  }

  // Short-TTL fallback cache (2 min) so transient network failures recover quickly
  const fallbackMeta: ResolvedYouTubeMeta = {
    youtubeVideoId: videoId,
    canonicalUrl,
    title: `YouTube Video (${videoId})`,
    channelName: 'YouTube',
    thumbnailUrl: fallbackThumb,
  };
  youtubeMetaCache.set(videoId, fallbackMeta, 2 * 60 * 1000);
  return fallbackMeta;
}

async function fetchImageInlinePart(
  imageUrl: string
): Promise<{ inlineData: { mimeType: string; data: string } } | null> {
  try {
    const res = await fetch(imageUrl, { signal: AbortSignal.timeout(4000) });
    if (!res.ok) return null;
    const contentType = res.headers.get('content-type') || 'image/jpeg';
    const mimeType = contentType.split(';')[0].trim();
    if (!mimeType.startsWith('image/')) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    return {
      inlineData: {
        mimeType,
        data: buf.toString('base64'),
      },
    };
  } catch {
    return null;
  }
}

const MAX_REMOTE_MEDIA_BYTES = 64 * 1024 * 1024;
const MAX_AUDIO_BASE64_CHARS = 13_000_000;

function isPrivateOrBlockedIpv4(ip: string): boolean {
  const parts = ip.split('.').map((n) => Number(n));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a >= 224) return true; // Multicast / reserved
  return false;
}

function isPrivateOrBlockedIp(rawIp: string): boolean {
  const ip = rawIp.trim().toLowerCase().replace(/^\[|\]$/g, '').split('%')[0];
  if (!ip) return true;
  if (net.isIPv4(ip)) {
    return isPrivateOrBlockedIpv4(ip);
  }
  if (net.isIPv6(ip)) {
    if (ip === '::' || ip === '::1') return true;
    if (ip.startsWith('fe80:') || ip.startsWith('fc') || ip.startsWith('fd') || ip.startsWith('ff')) {
      return true;
    }
    const mappedPrefix = '::ffff:';
    if (ip.startsWith(mappedPrefix)) {
      const v4 = ip.slice(mappedPrefix.length);
      if (net.isIPv4(v4)) return isPrivateOrBlockedIpv4(v4);
    }
    return false;
  }
  return true;
}

async function assertSafeExternalHttpUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Enter a valid remote video or audio URL.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http:// and https:// media URLs are supported.');
  }

  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    throw new Error('Local or internal network URLs cannot be fetched by the audio extractor.');
  }

  if (net.isIP(host)) {
    if (isPrivateOrBlockedIp(host)) {
      throw new Error('Private or loopback IP addresses are blocked.');
    }
    return parsed;
  }

  const resolved = await dns.lookup(host, { all: true }).catch(() => []);
  if (resolved.length === 0) {
    throw new Error(`Could not resolve remote host "${host}".`);
  }
  for (const addr of resolved) {
    if (isPrivateOrBlockedIp(addr.address)) {
      throw new Error('Remote URL resolves to a blocked private or internal network address.');
    }
  }
  return parsed;
}

async function fetchRemoteMediaBounded(
  initialUrl: string,
  destPath: string,
  signal?: AbortSignal
): Promise<{ contentType: string; bytesWritten: number }> {
  let currentUrl = initialUrl;

  for (let hop = 0; hop <= 4; hop += 1) {
    if (signal?.aborted) {
      throw new Error('Remote media download aborted by client.');
    }
    const safeUrl = await assertSafeExternalHttpUrl(currentUrl);
    const timeoutSignal = AbortSignal.timeout(25000);
    const requestSignal = signal
      ? AbortSignal.any([signal, timeoutSignal])
      : timeoutSignal;
    const response = await fetch(safeUrl.toString(), {
      redirect: 'manual',
      signal: requestSignal,
      headers: {
        'User-Agent': 'Cutline-Audio-Extractor/1.0',
      },
    });

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location) {
        throw new Error(`Remote media server redirected without a target (${response.status}).`);
      }
      currentUrl = new URL(location, safeUrl).toString();
      continue;
    }

    if (!response.ok) {
      throw new Error(
        `Remote media host returned HTTP ${response.status} (${response.statusText || 'error'}).`
      );
    }

    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    if (contentType.includes('text/html') || contentType.includes('application/xhtml+xml')) {
      throw new Error(
        'Remote link points to a webpage instead of a direct video/audio file. Upload the media file for local Browser Whisper or switch to Gemini AI.'
      );
    }

    const contentLength = Number(response.headers.get('content-length') || 0);
    if (contentLength > MAX_REMOTE_MEDIA_BYTES) {
      throw new Error(
        `Remote media (${Math.round(contentLength / (1024 * 1024))} MB) exceeds the 64 MB audio extraction limit.`
      );
    }

    const reader = response.body?.getReader();
    if (!reader) {
      throw new Error('Remote server returned an empty media stream.');
    }

    const handle = await fs.open(destPath, 'w');
    let totalBytes = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;
        totalBytes += value.byteLength;
        if (totalBytes > MAX_REMOTE_MEDIA_BYTES) {
          await reader.cancel().catch(() => {});
          throw new Error('Remote media download exceeded the 64 MB audio extraction limit.');
        }
        await handle.write(value);
      }
    } finally {
      await handle.close().catch(() => {});
    }

    if (totalBytes === 0) {
      throw new Error('Remote media URL returned an empty (0-byte) response.');
    }

    return { contentType, bytesWritten: totalBytes };
  }

  throw new Error('Too many HTTP redirects while fetching remote media URL.');
}

function runFfmpegToMonoWav(
  inputPath: string,
  options: { startSec?: number; durationSec?: number; signal?: AbortSignal }
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    if (options.signal?.aborted) {
      reject(new Error('Audio extraction aborted by client.'));
      return;
    }
    const args: string[] = ['-hide_banner', '-loglevel', 'error', '-y'];
    if (options.startSec !== undefined && options.startSec > 0.01) {
      args.push('-ss', options.startSec.toFixed(3));
    }
    args.push('-i', inputPath);
    if (options.durationSec !== undefined && options.durationSec > 0.1) {
      args.push('-t', options.durationSec.toFixed(3));
    }
    args.push(
      '-vn',
      '-ac',
      '1',
      '-ar',
      '16000',
      '-c:a',
      'pcm_s16le',
      '-f',
      'wav',
      'pipe:1'
    );

    const child = spawn('ffmpeg', args, { shell: false });
    const stdoutChunks: Buffer[] = [];
    let stdoutBytes = 0;
    let stderrText = '';
    let settled = false;

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill('SIGKILL');
      reject(new Error('Timed out while decoding remote audio track with ffmpeg.'));
    }, 25000);

    child.stdout.on('data', (chunk: Buffer) => {
      stdoutBytes += chunk.byteLength;
      if (stdoutBytes > 16 * 1024 * 1024) {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          child.kill('SIGKILL');
          reject(new Error('Extracted audio exceeds 16 MB WAV cap; try a shorter clip window.'));
        }
        return;
      }
      stdoutChunks.push(chunk);
    });

    child.stderr.on('data', (chunk: Buffer) => {
      if (stderrText.length < 4096) {
        stderrText += chunk.toString('utf8');
      }
    });

    const onAbort = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      child.kill('SIGKILL');
      reject(new Error('Audio extraction aborted by client.'));
    };
    options.signal?.addEventListener('abort', onAbort, { once: true });

    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', onAbort);
      reject(new Error(`Unable to start server audio decoder: ${err.message}`));
    });

    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', onAbort);
      const wavBuffer = Buffer.concat(stdoutChunks);
      if (code !== 0 || wavBuffer.length <= 44) {
        const lowerErr = stderrText.toLowerCase();
        if (
          lowerErr.includes('does not contain any stream') ||
          lowerErr.includes('matches no streams') ||
          lowerErr.includes('no audio') ||
          wavBuffer.length <= 44
        ) {
          reject(new Error('This video has no decodable audio track.'));
          return;
        }
        reject(
          new Error(
            stderrText.trim() || `Audio extraction failed with ffmpeg exit code ${code ?? 'unknown'}.`
          )
        );
        return;
      }
      resolve(wavBuffer);
    });
  });
}

function runFfmpegGrabFrame(
  inputPath: string,
  timestampSec = 10
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const args = [
      '-hide_banner',
      '-loglevel',
      'error',
      '-ss',
      Math.max(0, timestampSec).toFixed(2),
      '-i',
      inputPath,
      '-frames:v',
      '1',
      '-vf',
      "scale='min(640,iw)':-2",
      '-q:v',
      '4',
      '-f',
      'image2',
      'pipe:1',
    ];
    const child = spawn('ffmpeg', args, { shell: false });
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    let stderrText = '';
    let settled = false;

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill('SIGKILL');
      reject(new Error('Timed out while grabbing a representative video frame.'));
    }, 12000);

    child.stdout.on('data', (chunk: Buffer) => {
      totalBytes += chunk.byteLength;
      if (totalBytes <= 4 * 1024 * 1024) {
        chunks.push(chunk);
      }
    });
    child.stderr.on('data', (chunk: Buffer) => {
      if (stderrText.length < 2048) {
        stderrText += chunk.toString('utf8');
      }
    });
    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(err);
    });
    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const buf = Buffer.concat(chunks);
      if (code !== 0 || buf.length < 128) {
        reject(new Error(stderrText.trim() || 'Could not extract frame from remote video.'));
        return;
      }
      resolve(buf);
    });
  });
}

async function fetchSafeExternalImagePart(
  imageUrl: string
): Promise<{ mimeType: string; data: string } | null> {
  try {
    const safeUrl = await assertSafeExternalHttpUrl(imageUrl);
    const res = await fetch(safeUrl.toString(), {
      signal: AbortSignal.timeout(5000),
      headers: { 'User-Agent': 'Cutline-Frame-Proxy/1.0' },
    });
    if (!res.ok) return null;
    const contentType = (res.headers.get('content-type') || 'image/jpeg').split(';')[0].trim().toLowerCase();
    if (!contentType.startsWith('image/')) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.byteLength === 0 || buf.byteLength > 8 * 1024 * 1024) return null;
    if (safeUrl.hostname.endsWith('ytimg.com') && buf.byteLength <= 2600) return null;
    return {
      mimeType: contentType === 'image/png' || contentType === 'image/webp' ? contentType : 'image/jpeg',
      data: buf.toString('base64'),
    };
  } catch {
    return null;
  }
}

async function resolveServerFrameImage(params: {
  youtubeVideoId?: string;
  sourceUrl?: string;
  thumbnailUrl?: string;
  timestampSec?: number;
}): Promise<{ mimeType: string; data: string; source: string } | null> {
  const ytId =
    (params.youtubeVideoId || '').trim() ||
    (params.sourceUrl ? extractYouTubeIdServer(params.sourceUrl) : null) ||
    '';

  if (ytId && /^[A-Za-z0-9_-]{11}$/.test(ytId)) {
    const candidates = [
      `https://i.ytimg.com/vi/${ytId}/maxresdefault.jpg`,
      `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`,
      `https://i.ytimg.com/vi/${ytId}/sddefault.jpg`,
      `https://i.ytimg.com/vi/${ytId}/mqdefault.jpg`,
    ];
    for (const candidateUrl of candidates) {
      const part = await fetchImageInlinePart(candidateUrl);
      // Skip tiny 120x90 grey YouTube missing-thumbnail placeholders (~1.1KB)
      if (part?.inlineData?.data && part.inlineData.data.length > 3500) {
        return {
          mimeType: part.inlineData.mimeType,
          data: part.inlineData.data,
          source: 'youtube-thumbnail',
        };
      }
    }
  }

  const thumb = (params.thumbnailUrl || '').trim();
  if (thumb.startsWith('data:image/')) {
    const parsed = parseDataUrl(thumb);
    if (parsed) {
      return { ...parsed, source: 'inline-thumbnail' };
    }
  }

  if (thumb.startsWith('/')) {
    const cleanRel = thumb.split('?')[0].replace(/^\/+/, '');
    const allowedRoots = [
      path.resolve(__dirname, 'src', 'assets'),
      path.resolve(__dirname, 'dist', 'assets'),
    ];
    const resolvedPath = path.resolve(__dirname, cleanRel);
    const isInsideAssets = allowedRoots.some((root) =>
      resolvedPath.startsWith(root + path.sep)
    );
    if (isInsideAssets) {
      try {
        const fileBuf = await fs.readFile(resolvedPath);
        const ext = path.extname(resolvedPath).toLowerCase();
        const mimeType =
          ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
        return {
          mimeType,
          data: fileBuf.toString('base64'),
          source: 'local-asset',
        };
      } catch {
        // Ignore unreadable local asset
      }
    }
  }

  if (/^https?:\/\//i.test(thumb)) {
    const remoteThumb = await fetchSafeExternalImagePart(thumb);
    if (remoteThumb) {
      return { ...remoteThumb, source: 'remote-thumbnail' };
    }
  }

  const rawSourceUrl = (params.sourceUrl || '').trim();
  if (/^https?:\/\//i.test(rawSourceUrl) && !extractYouTubeIdServer(rawSourceUrl)) {
    let tempDir: string | null = null;
    try {
      tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cutline-frame-'));
      const tempVideoPath = path.join(tempDir, 'remote-video');
      await fetchRemoteMediaBounded(rawSourceUrl, tempVideoPath);
      const frameBuf = await runFfmpegGrabFrame(tempVideoPath, params.timestampSec ?? 8);
      return {
        mimeType: 'image/jpeg',
        data: frameBuf.toString('base64'),
        source: 'remote-video-ffmpeg',
      };
    } catch {
      return null;
    } finally {
      if (tempDir) {
        await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
      }
    }
  }

  return null;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '25mb' }));
  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (!err) {
      next();
      return;
    }
    const bodyErr = err as { type?: string; status?: number; statusCode?: number; message?: string };
    if (bodyErr.type === 'entity.too.large' || bodyErr.status === 413 || bodyErr.statusCode === 413) {
      res.status(413).json({
        error: 'Request payload exceeds the 25 MB limit. Trim the clip shorter or use Browser Whisper locally.',
      });
      return;
    }
    if (bodyErr instanceof SyntaxError || bodyErr.type === 'entity.parse.failed' || bodyErr.status === 400) {
      if (req.path.startsWith('/api')) {
        res.status(400).json({ error: 'Malformed JSON request body.' });
        return;
      }
    }
    next(err);
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      aiConfigured: Boolean(
        process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
      ),
    });
  });

  app.get('/api/resolve-url', async (req: Request, res: Response) => {
    try {
      const rawUrl = typeof req.query.url === 'string' ? req.query.url : '';
      const ytMeta = await fetchYouTubeMeta(rawUrl);
      if (!ytMeta) {
        res.json({ resolved: false });
        return;
      }
      res.json({ resolved: true, ...ytMeta });
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Unable to resolve remote video metadata.';
      res.status(500).json({ error: message });
    }
  });

  app.options('/api/extract-audio', (_req: Request, res: Response) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.status(204).end();
  });

  app.post('/api/extract-audio', async (req: Request, res: Response) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'no-store');

    const body = (req.body ?? {}) as {
      url?: string;
      startSec?: number;
      endSec?: number;
      maxDurationSec?: number;
    };
    const rawUrl = typeof body.url === 'string' ? normalizeVideoUrlServer(body.url) : '';
    if (!rawUrl) {
      res.status(400).json({ error: 'Provide a valid remote media URL to extract audio.' });
      return;
    }

    const ytId = extractYouTubeIdServer(rawUrl);
    if (ytId) {
      res.status(422).json({
        code: 'YOUTUBE_REMOTE_REQUIRES_GEMINI',
        error:
          'Browser Whisper cannot fetch raw audio directly from YouTube links due to YouTube stream restrictions. Switch to Gemini AI for YouTube captions, or upload the video/audio file for free Browser Whisper.',
      });
      return;
    }

    const abortController = new AbortController();
    const onClose = () => {
      if (!res.writableEnded) {
        abortController.abort();
      }
    };
    res.on('close', onClose);

    let tempDir: string | null = null;
    try {
      tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cutline-audio-'));
      const tempInputPath = path.join(tempDir, 'remote-media');
      await fetchRemoteMediaBounded(rawUrl, tempInputPath, abortController.signal);

      const startSec =
        body.startSec !== undefined && Number.isFinite(Number(body.startSec))
          ? Math.max(0, Number(body.startSec))
          : 0;
      const maxDurationSec = Math.max(2, Math.min(180, Number(body.maxDurationSec) || 180));
      const endSec =
        body.endSec !== undefined && Number.isFinite(Number(body.endSec))
          ? Number(body.endSec)
          : undefined;
      const rawSliceDuration =
        endSec !== undefined && endSec > startSec ? endSec - startSec : maxDurationSec;
      const durationSec = Math.max(0.5, Math.min(maxDurationSec, rawSliceDuration));

      const wavBuffer = await runFfmpegToMonoWav(tempInputPath, {
        startSec,
        durationSec,
        signal: abortController.signal,
      });

      if (abortController.signal.aborted || res.writableEnded) {
        return;
      }

      res.setHeader('Content-Type', 'audio/wav');
      res.setHeader('Content-Length', String(wavBuffer.byteLength));
      res.send(wavBuffer);
    } catch (err: unknown) {
      if (abortController.signal.aborted || res.writableEnded) {
        return;
      }
      const msg =
        err instanceof Error ? err.message : 'Unable to extract audio from remote media URL.';
      const status = /blocked|invalid|only http/i.test(msg)
        ? 400
        : /no decodable audio|webpage instead/i.test(msg)
          ? 422
          : 502;
      res.status(status).json({ error: msg });
    } finally {
      res.off('close', onClose);
      if (tempDir) {
        await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
      }
    }
  });

  app.post('/api/analyze-video', async (req: Request, res: Response) => {
    try {
      const body = (req.body ?? {}) as AnalyzeVideoBody;
      const rawUrl = (body.sourceUrl ?? '').trim();
      const sourceUrl = normalizeVideoUrlServer(rawUrl);
      const fileName = (body.fileName ?? '').trim();
      const transcript = (body.transcript ?? '').trim();

      const ytMeta = sourceUrl ? await fetchYouTubeMeta(sourceUrl) : null;
      const sourceTitle =
        (body.sourceTitle ?? '').trim() ||
        ytMeta?.title ||
        fileName.replace(/\.[^/.]+$/, '') ||
        '';

      if (!sourceTitle && !sourceUrl && !fileName && !transcript) {
        res.status(400).json({
          error: 'Provide a video URL, uploaded video file, or transcript before running AI scene detection.',
        });
        return;
      }

      const ai = getGeminiClient();
      if (!ai) {
        res.status(503).json({
          error: 'Gemini API key is not configured. Add GEMINI_API_KEY in Settings > Secrets to run live AI scene detection.',
        });
        return;
      }

      const durationSec = Math.max(30, Math.min(14400, Number(body.durationSec) || 600));
      const clipCount = Math.max(1, Math.min(10, Number(body.clipCount) || 10));
      const minDurationSec = Math.max(12, Math.min(60, Number(body.minDurationSec) || 25));
      const maxDurationSec = Math.max(minDurationSec + 5, Math.min(90, Number(body.maxDurationSec) || 55));
      const editIntensity = body.editIntensity || 'Bold';
      const language = body.language || 'English';

      const hasInlineMedia =
        (Array.isArray(body.keyframes) && body.keyframes.length > 0) ||
        Boolean(typeof body.audioBase64 === 'string' && body.audioBase64.trim());
      const analyzeCacheKey =
        !hasInlineMedia && (ytMeta?.youtubeVideoId || sourceUrl || sourceTitle)
          ? [
              ytMeta?.youtubeVideoId || sourceUrl || sourceTitle,
              clipCount,
              minDurationSec,
              maxDurationSec,
              editIntensity,
              language.toLowerCase(),
              transcript.slice(0, 180),
            ].join('|')
          : null;

      if (analyzeCacheKey) {
        const cachedAnalysis = analyzeVideoCache.get(analyzeCacheKey);
        if (cachedAnalysis) {
          res.json(cachedAnalysis);
          return;
        }
      }

      const baseParts: Array<
        | { text: string }
        | { inlineData: { mimeType: string; data: string } }
        | { fileData: { fileUri: string; mimeType?: string } }
      > = [];

      const safeKeyframes = Array.isArray(body.keyframes) ? body.keyframes.slice(0, 6) : [];
      for (const frame of safeKeyframes) {
        if (frame && typeof frame.dataUrl === 'string') {
          const parsed = parseDataUrl(frame.dataUrl);
          if (parsed) {
            baseParts.push({
              inlineData: {
                mimeType: parsed.mimeType,
                data: parsed.data,
              },
            });
          }
        }
      }

      let heardTranscript = '';
      let captionSource: 'audio-transcribed' | 'youtube-audio-scanned' | 'video-context' =
        'video-context';

      const audioBase64 = normalizeAudioBase64(body.audioBase64);
      if (audioBase64.length > MAX_AUDIO_BASE64_CHARS) {
        res.status(413).json({
          error:
            'Extracted audio payload exceeds the safe upload limit. Try a shorter clip window (< 90s).',
        });
        return;
      }
      const audioMimeType =
        typeof body.audioMimeType === 'string' && body.audioMimeType.trim()
          ? body.audioMimeType.trim()
          : 'audio/wav';
      const cleanAudioMime = audioMimeType.split(';')[0].trim();
      const audioInlinePart = audioBase64
        ? {
            inlineData: {
              mimeType: cleanAudioMime.startsWith('audio/') ? cleanAudioMime : 'audio/wav',
              data: audioBase64,
            },
          }
        : null;

      if (audioBase64) {
        const transcribed = await transcribeAudioWithGemini(
          ai,
          audioBase64,
          audioMimeType,
          language
        );
        if (transcribed) {
          heardTranscript = transcribed;
          captionSource = 'audio-transcribed';
        }
      }

      const ytScanEndSec = clipCount >= 6 ? 180 : 150;
      const analyzedWindowSec = audioBase64
        ? Math.max(
            15,
            Math.min(durationSec, Math.round(Number(body.analyzedWindowSec) || Math.min(durationSec, 120)))
          )
        : ytMeta && baseParts.length === 0
          ? Math.min(durationSec, ytScanEndSec)
          : durationSec;

      const keyframeTimestamps = safeKeyframes
        .map((k) => `${Math.round(Number(k.timestampSec) || 0)}s`)
        .join(', ');

      const promptBase = {
        clipCount,
        sourceTitle: sourceTitle || fileName || 'Untitled Long-Form Video',
        channelName: ytMeta?.channelName,
        canonicalUrl: ytMeta?.canonicalUrl,
        sourceUrl,
        fileName,
        durationSec,
        analyzedWindowSec,
        minDurationSec,
        maxDurationSec,
        editIntensity,
        language,
        keyframeTimestamps,
        heardTranscript,
        userTranscript: transcript,
      };

      const audioOrVideoPrompt = buildAnalyzeVideoPrompt({
        ...promptBase,
        mode: 'audio-or-video',
      });
      const contextFallbackPrompt = buildAnalyzeVideoPrompt({
        ...promptBase,
        mode: 'context-fallback',
      });

      const responseConfig = {
        systemInstruction:
          'Return clean, valid JSON matching the exact schema. Never invent markdown wrappers. Always return the requested number of distinct highlight clips (never an empty clips array) with clip-relative timed caption cues, a viral social description, and 8-12 trending hashtags on every clip.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            summary: {
              type: Type.STRING,
              description: 'One-sentence summary of the long-form video topic and tone.',
            },
            estimatedDurationSec: {
              type: Type.NUMBER,
              description: 'Total video duration in seconds if observable from the video.',
            },
            detectedScenes: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  timestampSec: { type: Type.NUMBER },
                  label: { type: Type.STRING },
                  visualCue: { type: Type.STRING },
                },
                required: ['timestampSec', 'label', 'visualCue'],
              },
            },
            clips: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  hookTitle: { type: Type.STRING },
                  description: {
                    type: Type.STRING,
                    description:
                      'Viral social media post description (hook + value + save/comment CTA) optimized for YouTube Shorts, TikTok, and Instagram Reels.',
                  },
                  sceneNotes: { type: Type.STRING },
                  startSec: { type: Type.NUMBER },
                  endSec: { type: Type.NUMBER },
                  scores: {
                    type: Type.OBJECT,
                    properties: {
                      hook: { type: Type.INTEGER },
                      engagement: { type: Type.INTEGER },
                      value: { type: Type.INTEGER },
                      shareability: { type: Type.INTEGER },
                    },
                    required: ['hook', 'engagement', 'value', 'shareability'],
                  },
                  suggestedTags: {
                    type: Type.ARRAY,
                    description: '8 to 12 trending social media hashtags without the # symbol.',
                    items: { type: Type.STRING },
                  },
                  cues: {
                    type: Type.ARRAY,
                    description:
                      'Timed spoken phrase cues covering the clip from 0.0s to endSec - startSec.',
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        start: { type: Type.NUMBER },
                        end: { type: Type.NUMBER },
                        text: { type: Type.STRING },
                      },
                      required: ['start', 'end', 'text'],
                    },
                  },
                },
                required: [
                  'title',
                  'hookTitle',
                  'description',
                  'sceneNotes',
                  'startSec',
                  'endSec',
                  'scores',
                  'suggestedTags',
                  'cues',
                ],
              },
            },
          },
          required: ['summary', 'detectedScenes', 'clips'],
        },
      };

      interface ParsedAnalyzeResponse {
        summary?: string;
        estimatedDurationSec?: number;
        detectedScenes?: Array<{ timestampSec: number; label: string; visualCue: string }>;
        clips?: RawAnalyzedClip[];
      }

      const tryExtractValidAnalysis = (rawText: string | undefined): ParsedAnalyzeResponse | null => {
        const trimmed = (rawText ?? '').trim();
        if (!trimmed) return null;
        try {
          const obj = safeParseJsonObject<ParsedAnalyzeResponse>(trimmed);
          if (Array.isArray(obj.clips) && obj.clips.length > 0) {
            return obj;
          }
        } catch {
          return null;
        }
        return null;
      };

      const timeoutBoost = clipCount >= 7 ? 12000 : 0;
      let parsed: ParsedAnalyzeResponse | null = null;

      if (ytMeta && baseParts.length === 0 && !heardTranscript) {
        // Stage 1: Direct YouTube video + audio scan across resilient free-tier models
        const ytPart = {
          fileData: {
            fileUri: ytMeta.canonicalUrl,
          },
          videoMetadata: {
            startOffset: '0s',
            endOffset: `${ytScanEndSec}s`,
          },
        };

        const ytScanModels = buildModelAttemptPlan(timeoutBoost).slice(0, 3);

        for (let i = 0; i < ytScanModels.length; i += 1) {
          const attempt = ytScanModels[i];
          if (i > 0 && isModelCoolingDown(attempt.model)) {
            continue;
          }
          try {
            const ytRes = await withTimeout(
              ai.models.generateContent({
                model: attempt.model,
                contents: { parts: [ytPart, { text: audioOrVideoPrompt }] },
                config:
                  attempt.model === 'gemini-4-hydrogen'
                    ? {
                        ...responseConfig,
                        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
                      }
                    : responseConfig,
              }),
              attempt.timeoutMs,
              `YouTube scan (${attempt.model})`
            );
            const candidate = tryExtractValidAnalysis(ytRes.text);
            if (candidate) {
              parsed = candidate;
              captionSource = 'youtube-audio-scanned';
              break;
            }
          } catch (ytErr: unknown) {
            const msg = ytErr instanceof Error ? ytErr.message : '';
            if (isAuthErrorMessage(msg)) {
              throw ytErr;
            }
            if (isQuotaErrorMessage(msg)) {
              markModelQuotaCooldown(attempt.model, msg);
            }
            if (i < ytScanModels.length - 1 && attempt.backoffMs > 0) {
              await new Promise((resolve) => setTimeout(resolve, attempt.backoffMs));
            }
            // Advance to next model or context fallback
          }
        }

        // Stage 2: If direct YouTube stream failed or returned 0 clips, run resilient context-fallback with thumbnail + metadata
        if (!parsed) {
          captionSource = 'video-context';
          const thumbPart = await fetchImageInlinePart(ytMeta.thumbnailUrl);
          const fallbackParts = thumbPart
            ? [thumbPart, { text: contextFallbackPrompt }]
            : [{ text: contextFallbackPrompt }];
          const fallbackRes = await generateWithResilience(
            ai,
            {
              contents: { parts: fallbackParts },
              config: responseConfig,
            },
            timeoutBoost
          );
          parsed = tryExtractValidAnalysis(fallbackRes.text);
        }

        // Stage 3: Final text-only context retry if image-assisted fallback still returned empty clips
        if (!parsed) {
          captionSource = 'video-context';
          const textOnlyRes = await generateWithResilience(
            ai,
            {
              contents: { parts: [{ text: contextFallbackPrompt }] },
              config: responseConfig,
            },
            timeoutBoost
          );
          parsed = tryExtractValidAnalysis(textOnlyRes.text);
        }
      } else {
        const mediaParts = audioInlinePart ? [...baseParts, audioInlinePart] : [...baseParts];
        const primaryPrompt =
          mediaParts.length > 0 || heardTranscript || transcript
            ? audioOrVideoPrompt
            : contextFallbackPrompt;

        const primaryRes = await generateWithResilience(
          ai,
          {
            contents: { parts: [...mediaParts, { text: primaryPrompt }] },
            config: responseConfig,
          },
          timeoutBoost
        );
        parsed = tryExtractValidAnalysis(primaryRes.text);

        if (!parsed) {
          const retryRes = await generateWithResilience(
            ai,
            {
              contents: { parts: [{ text: contextFallbackPrompt }] },
              config: responseConfig,
            },
            timeoutBoost
          );
          parsed = tryExtractValidAnalysis(retryRes.text);
        }
      }

      if (!parsed || !Array.isArray(parsed.clips) || parsed.clips.length === 0) {
        res.status(502).json({
          error:
            'AI scene detection could not extract clips from this video right now. Please try again in a moment or paste a short transcript.',
        });
        return;
      }

      const heardCuesFallback = heardTranscript
        ? parseBracketedTranscriptToCues(heardTranscript, analyzedWindowSec)
        : [];
      const strictWindow =
        captionSource === 'audio-transcribed' || captionSource === 'youtube-audio-scanned'
          ? analyzedWindowSec
          : Math.max(durationSec, Number(parsed.estimatedDurationSec) || durationSec);

      const normalizedClips = normalizeAnalyzedClips(parsed.clips, {
        strictWindowSec: strictWindow,
        heardCuesFallback,
        defaultClipDurationSec: Math.round((minDurationSec + maxDurationSec) / 2),
      });

      const responsePayload = {
        ...parsed,
        clips: normalizedClips,
        captionSource,
        heardTranscript: heardTranscript || undefined,
        resolvedMeta: ytMeta ?? undefined,
      };
      if (analyzeCacheKey) {
        analyzeVideoCache.set(analyzeCacheKey, responsePayload);
      }
      res.json(responsePayload);
    } catch (err: unknown) {
      const { status, message } = extractReadableError(err);
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/generate-social-copy', async (req: Request, res: Response) => {
    try {
      const body = (req.body ?? {}) as SocialCopyBody;
      const clipTitle = (body.clipTitle ?? '').trim();
      const sourceTitle = (body.sourceTitle ?? '').trim();
      const transcriptText = (body.transcriptText ?? '').trim();
      const hookTitle = (body.hookTitle ?? '').trim();
      const platforms =
        Array.isArray(body.platforms) && body.platforms.length > 0
          ? body.platforms
          : ['youtube', 'tiktok', 'instagram'];

      if (!clipTitle && !transcriptText) {
        res
          .status(400)
          .json({ error: 'Provide a clip title or transcript text to generate social copy.' });
        return;
      }

      const ai = getGeminiClient();
      if (!ai) {
        res.status(503).json({
          error:
            'Gemini API key is not configured. Add GEMINI_API_KEY in Settings > Secrets to generate viral descriptions and trending tags.',
        });
        return;
      }

      const viralPrompt = [
        'You are a viral short-form growth strategist specializing in 1M+ view videos on TikTok, YouTube Shorts, Instagram Reels, and X.',
        'Use Google Search to check currently trending social media hashtags, viral hook phrasing, and high-discovery search keywords for this exact topic.',
        `Clip Title: ${clipTitle}`,
        sourceTitle ? `Source Video: ${sourceTitle}` : '',
        hookTitle ? `Opening Hook: ${hookTitle}` : '',
        transcriptText ? `Spoken Transcript Excerpt: ${transcriptText.slice(0, 1600)}` : '',
        `Target Platforms: ${platforms.join(', ')}`,
        'Return ONLY a valid JSON object (no markdown fences, no commentary) with this exact structure:',
        '{',
        '  "headline": "Short punchy 5-8 word viral title",',
        '  "caption": "2-3 sentence viral social media description starting with a scroll-stopping curiosity hook, delivering the core payoff, and ending with a save/comment/share CTA designed for high watch time and comment velocity.",',
        '  "hashtags": ["10 to 12 trending + niche hashtags without # symbol mixing broad viral reach tags like shorts, viral, fyp, reels, trending with high-intent topic tags"]',
        '}',
      ]
        .filter(Boolean)
        .join('\n');

      let parsed: { headline?: string; caption?: string; hashtags?: string[] } | null = null;
      const sources: Array<{ title: string; uri: string }> = [];

      // Pass 1: Google Search grounded generation for live trending social tags & angles
      if (!isModelCoolingDown('gemini-4-hydrogen')) {
        try {
          const groundedResponse = await withTimeout(
            ai.models.generateContent({
              model: 'gemini-4-hydrogen',
              contents: viralPrompt,
              config: {
                tools: [{ googleSearch: {} }],
                thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              },
            }),
            24000,
            'Viral social copy search grounding'
          );

          const chunks = groundedResponse.candidates?.[0]?.groundingMetadata?.groundingChunks;
          if (Array.isArray(chunks)) {
            const seenUris = new Set<string>();
            for (const chunk of chunks) {
              const web = (chunk as { web?: { uri?: string; title?: string } })?.web;
              if (web?.uri && !seenUris.has(web.uri)) {
                seenUris.add(web.uri);
                sources.push({
                  title: (web.title || web.uri).trim(),
                  uri: web.uri,
                });
                if (sources.length >= 4) break;
              }
            }
          }

          const rawGrounded = (groundedResponse.text ?? '').trim();
          if (rawGrounded) {
            const candidate = safeParseJsonObject<{
              headline?: string;
              caption?: string;
              hashtags?: string[];
            }>(rawGrounded);
            if (candidate.caption || (Array.isArray(candidate.hashtags) && candidate.hashtags.length > 0)) {
              parsed = candidate;
            }
          }
        } catch (groundErr: unknown) {
          const msg = groundErr instanceof Error ? groundErr.message : '';
          if (isAuthErrorMessage(msg)) {
            throw groundErr;
          }
          if (isQuotaErrorMessage(msg)) {
            markModelQuotaCooldown('gemini-4-hydrogen', msg);
          }
        }
      }

      // Pass 2 fallback: Structured schema generation if search-grounded output was non-JSON or unavailable
      if (!parsed) {
        const structuredResponse = await generateWithResilience(ai, {
          contents: [
            'Write a viral short-form social media description and trending hashtag set engineered for high retention, shares, and 1M+ view reach across TikTok, YouTube Shorts, and Instagram Reels.',
            `Clip Title: ${clipTitle}`,
            sourceTitle ? `Source Video: ${sourceTitle}` : '',
            hookTitle ? `Opening Hook: ${hookTitle}` : '',
            transcriptText ? `Transcript Excerpt: ${transcriptText.slice(0, 1600)}` : '',
            `Target Platforms: ${platforms.join(', ')}`,
            'Return a scroll-stopping headline, a 2-3 sentence viral description with a hook + payoff + comment/save CTA, and 10-12 trending + niche hashtags (without # prefix).',
          ]
            .filter(Boolean)
            .join('\n'),
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                headline: { type: Type.STRING },
                caption: { type: Type.STRING },
                hashtags: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
              },
              required: ['headline', 'caption', 'hashtags'],
            },
          },
        });

        const rawText = (structuredResponse.text ?? '').trim();
        if (!rawText) {
          res.status(502).json({ error: 'Empty response from Gemini when generating viral social copy.' });
          return;
        }
        parsed = safeParseJsonObject<{
          headline?: string;
          caption?: string;
          hashtags?: string[];
        }>(rawText);
      }

      const headline = (parsed.headline || hookTitle || clipTitle).trim();
      const caption = (
        parsed.caption ||
        buildDefaultClipDescription({ title: clipTitle, hookTitle })
      ).trim();
      const hashtags = mergeViralTags(
        normalizeHashtags(parsed.hashtags, 12),
        undefined,
        12
      );

      res.json({
        headline,
        caption,
        description: caption,
        hashtags,
        sources: sources.length > 0 ? sources : undefined,
      });
    } catch (err: unknown) {
      const { status, message } = extractReadableError(err);
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/auto-captions', async (req: Request, res: Response) => {
    try {
      const body = (req.body ?? {}) as {
        clipTitle?: string;
        sourceTitle?: string;
        hookTitle?: string;
        sceneNotes?: string;
        existingTranscript?: string;
        durationSec?: number;
        language?: string;
        youtubeVideoId?: string;
        sourceStartSec?: number;
        sourceEndSec?: number;
        audioBase64?: string;
        audioMimeType?: string;
        keyframes?: KeyframeInput[];
      };

      const clipTitle = (body.clipTitle ?? '').trim();
      const sourceTitle = (body.sourceTitle ?? '').trim();
      const hookTitle = (body.hookTitle ?? '').trim();
      const sceneNotes = (body.sceneNotes ?? '').trim();
      const existingTranscript = (body.existingTranscript ?? '').trim();
      const durationSec = Math.max(4, Math.min(180, Number(body.durationSec) || 35));
      const language = (body.language ?? 'English').trim() || 'English';
      const rawYoutubeId = (body.youtubeVideoId ?? '').trim();
      const youtubeVideoId = /^[a-zA-Z0-9_-]{11}$/.test(rawYoutubeId) ? rawYoutubeId : '';
      const sourceStartSec = Math.max(0, Math.floor(Number(body.sourceStartSec) || 0));
      const sourceEndSec = Math.max(
        sourceStartSec + 4,
        Math.min(sourceStartSec + 180, Math.ceil(Number(body.sourceEndSec) || sourceStartSec + durationSec))
      );
      const audioBase64 = normalizeAudioBase64(body.audioBase64);
      if (audioBase64.length > MAX_AUDIO_BASE64_CHARS) {
        res.status(413).json({
          error:
            'Audio track payload exceeds the 9.5 MB upload limit. Trim a shorter clip (< 90s) or run local Browser Whisper.',
        });
        return;
      }
      const audioMimeType =
        typeof body.audioMimeType === 'string' && body.audioMimeType.trim()
          ? body.audioMimeType.trim()
          : 'audio/wav';

      if (!clipTitle && !sourceTitle && !existingTranscript && !audioBase64 && !youtubeVideoId) {
        res.status(400).json({
          error: 'Provide a video clip, audio track, YouTube link, or transcript to auto-generate captions.',
        });
        return;
      }

      const ytCaptionCacheKey =
        youtubeVideoId && !audioBase64
          ? `${youtubeVideoId}:${sourceStartSec}:${sourceEndSec}:${language.toLowerCase()}`
          : null;
      if (ytCaptionCacheKey) {
        const cachedCaptions = autoCaptionsCache.get(ytCaptionCacheKey);
        if (cachedCaptions && Array.isArray(cachedCaptions.words) && cachedCaptions.words.length > 0) {
          res.json(cachedCaptions);
          return;
        }
      }

      const ai = getGeminiClient();
      if (!ai) {
        res.status(503).json({
          error: 'Gemini API key is not configured. Add GEMINI_API_KEY in Settings > Secrets to run AI auto-captions.',
        });
        return;
      }

      const frameParts: Array<{ inlineData: { mimeType: string; data: string } }> = [];
      const safeKeyframes = Array.isArray(body.keyframes) ? body.keyframes.slice(0, 4) : [];
      for (const frame of safeKeyframes) {
        if (frame && typeof frame.dataUrl === 'string') {
          const parsedFrame = parseDataUrl(frame.dataUrl);
          if (parsedFrame) {
            frameParts.push({
              inlineData: {
                mimeType: parsedFrame.mimeType,
                data: parsedFrame.data,
              },
            });
          }
        }
      }

      let heardTranscript = '';
      let captionSource: 'audio-transcribed' | 'youtube-audio-scanned' | 'video-context' =
        'video-context';
      const cleanAudioMime = audioMimeType.split(';')[0].trim();
      const audioInlinePart = audioBase64
        ? {
            inlineData: {
              mimeType: cleanAudioMime.startsWith('audio/') ? cleanAudioMime : 'audio/wav',
              data: audioBase64,
            },
          }
        : null;

      // Step 1: If raw audio track was extracted from an uploaded video/audio file, listen with gemini-3.5-transcribe
      if (audioBase64) {
        const transcribed = await transcribeAudioWithGemini(
          ai,
          audioBase64,
          audioMimeType,
          language
        );
        if (transcribed) {
          heardTranscript = transcribed;
          captionSource = 'audio-transcribed';
        }
      }

      const captionSchemaConfig = {
        systemInstruction:
          'Return clean JSON matching the exact schema. Never wrap in markdown. Produce tight 1.0-2.5 second timed phrase cues (3-5 words each, breaking at pauses > 0.25s) with strictly monotonic timestamps in seconds relative to 0.0s at clip start.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            language: { type: Type.STRING },
            heardTranscript: {
              type: Type.STRING,
              description: 'Full spoken transcript across the clip.',
            },
            cues: {
              type: Type.ARRAY,
              description:
                'Tight 1.0-2.5 second spoken phrase cues (3-5 words each, split at breaths/pauses) with exact clip-relative start and end seconds (0.0 to clip duration). Must contain at least 2 cues.',
              items: {
                type: Type.OBJECT,
                properties: {
                  start: { type: Type.NUMBER },
                  end: { type: Type.NUMBER },
                  text: { type: Type.STRING },
                },
                required: ['start', 'end', 'text'],
              },
            },
          },
          required: ['language', 'cues'],
        },
      };

      const buildPrompt = (mode: 'audio' | 'youtube' | 'context') =>
        [
          mode === 'youtube'
            ? `Watch and listen ONLY to the exact YouTube clip slice from ${sourceStartSec}s to ${sourceEndSec}s (total length ${durationSec}s). Transcribe EVERY spoken word actually audible in this slice into tightly synced 1.0-2.5 second phrase cues (3-5 words each) in ${language}.`
            : mode === 'audio'
              ? `Listen directly to the attached ${durationSec}-second audio track (and cross-check against the verbatim timestamped transcript below). Align EVERY spoken phrase (3-5 words, 1.0-2.5s) in ${language} to its EXACT audible start and end second (0.0s to ${durationSec}s). Keep spoken words verbatim if already in ${language}, or translate faithfully preserving exact audible phrase boundaries.`
              : `Produce tightly timed spoken caption cues in ${language} for this ${durationSec}-second short-form clip using the transcript and video context below. Keep existing spoken lines faithful (or translate cleanly into ${language} if requested), and ALWAYS return a non-empty "cues" array covering 0.0s to ${durationSec}s.`,
          `Clip Title: ${clipTitle || sourceTitle}`,
          sourceTitle ? `Source Video: ${sourceTitle}` : '',
          mode === 'context' && hookTitle ? `Opening Hook: ${hookTitle}` : '',
          mode === 'context' && sceneNotes ? `Visual Scene Context: ${sceneNotes}` : '',
          heardTranscript
            ? `Verbatim Timestamped Reference Heard Directly From Audio Track (preserve exact spoken onset/offset timestamps):\n${heardTranscript.slice(0, 6000)}`
            : existingTranscript && mode === 'context'
              ? `Existing Spoken Transcript (preserve and time-sync/translate into ${language}):\n${existingTranscript.slice(0, 3500)}`
              : '',
          `Clip Duration: ${durationSec} seconds (clip time runs strictly from 0.0s to ${durationSec}s).`,
          `STRICT TIMING RULES:`,
          mode === 'context'
            ? `1. Return tight 1.0-2.5 second phrase cues ("cues" array, 3-5 words each) spanning 0.0s to ${durationSec}s in ${language}. NEVER return an empty cues array.`
            : `1. Return tight 1.0-2.5 second phrase cues ("cues" array, 3-5 words each) covering ALL spoken audio from start to finish, breaking at every pause > 0.25s.`,
          `2. CRITICAL: Every cue "start" and "end" MUST be in seconds RELATIVE TO CLIP START (0.0s = beginning of this clip slice, ${durationSec}s = end of clip). Never include leading silence before a speaker starts talking.`,
          `3. Leave natural silence gaps between sentences when nobody is speaking, and never overlap cue timestamps.`,
          `4. Include "heardTranscript" with the full spoken text.`,
        ]
          .filter(Boolean)
          .join('\n');

      type ParsedCaptionCandidate = {
        language?: string;
        heardTranscript?: string;
        cues?: RawTimedCue[];
        words?: RawTimedCue[];
      };

      const extractCuesFromCandidate = (
        candidate: ParsedCaptionCandidate | null,
        isYouTubeSlice: boolean
      ) => {
        if (!candidate) return { cues: [] as RawTimedCue[], words: [] as ReturnType<typeof expandTimedCuesToWords> };
        let candidateCues: RawTimedCue[] =
          Array.isArray(candidate.cues) && candidate.cues.length > 0
            ? candidate.cues
            : Array.isArray(candidate.words) && candidate.words.length > 0
              ? candidate.words
              : [];

        const candidateTranscript =
          typeof candidate.heardTranscript === 'string' ? candidate.heardTranscript.trim() : '';

        if (candidateCues.length === 0 && candidateTranscript) {
          candidateCues = parseBracketedTranscriptToCues(candidateTranscript, durationSec);
          if (candidateCues.length === 0) {
            candidateCues = distributePlainTranscriptToCues(candidateTranscript, durationSec);
          }
        }

        const words = expandTimedCuesToWords(candidateCues, 'ac', {
          clipDurationSec: durationSec,
          sourceStartSec: isYouTubeSlice ? sourceStartSec : 0,
          sourceEndSec: isYouTubeSlice ? sourceEndSec : durationSec,
        });

        return { cues: candidateCues, words };
      };

      let parsed: ParsedCaptionCandidate | null = null;
      let syncedWords: ReturnType<typeof expandTimedCuesToWords> = [];

      // Stage 1: Direct YouTube clip slice audio/video listen (bounded fast attempts before Stage 2 fallback)
      if (youtubeVideoId && !audioInlinePart) {
        const ytUrl = `https://www.youtube.com/watch?v=${youtubeVideoId}`;
        const ytPart = {
          fileData: {
            fileUri: ytUrl,
          },
          videoMetadata: {
            startOffset: `${sourceStartSec}s`,
            endOffset: `${sourceEndSec}s`,
          },
        };

        const ytCaptionAttempts = buildModelAttemptPlan(0).slice(0, 2);
        for (let i = 0; i < ytCaptionAttempts.length; i += 1) {
          const attempt = ytCaptionAttempts[i];
          if (i > 0 && isModelCoolingDown(attempt.model)) {
            continue;
          }
          try {
            const response = await withTimeout(
              ai.models.generateContent({
                model: attempt.model,
                contents: { parts: [ytPart, { text: buildPrompt('youtube') }] },
                config:
                  attempt.model === 'gemini-4-hydrogen'
                    ? {
                        ...captionSchemaConfig,
                        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
                      }
                    : captionSchemaConfig,
              }),
              Math.min(attempt.timeoutMs, 16_000),
              `YouTube clip audio listen (${attempt.model})`
            );
            const rawText = (response.text ?? '').trim();
            if (rawText) {
              const candidate = safeParseJsonObject<ParsedCaptionCandidate>(rawText);
              const extracted = extractCuesFromCandidate(candidate, true);
              if (extracted.words.length > 0) {
                parsed = candidate;
                syncedWords = extracted.words;
                captionSource = 'youtube-audio-scanned';
                break;
              }
            }
          } catch (ytErr: unknown) {
            const msg = ytErr instanceof Error ? ytErr.message : '';
            if (isAuthErrorMessage(msg)) {
              throw ytErr;
            }
            if (isQuotaErrorMessage(msg)) {
              markModelQuotaCooldown(attempt.model, msg);
            }
            // Fast-fail into Stage 2 if the YouTube stream itself is invalid/unavailable
            if (
              /INVALID_ARGUMENT|NOT_FOUND|400|404|unable to access|video is unavailable/i.test(msg)
            ) {
              break;
            }
            if (i < ytCaptionAttempts.length - 1 && attempt.backoffMs > 0) {
              await new Promise((resolve) => setTimeout(resolve, Math.min(attempt.backoffMs, 600)));
            }
          }
        }
      }

      // Stage 2: Uploaded audio alignment OR resilient multimodal context recovery
      // (runs for uploaded clips, context-only clips, or whenever YouTube direct slice returned empty/failed)
      if (syncedWords.length === 0) {
        const mediaParts: Part[] = audioInlinePart
          ? [...frameParts, audioInlinePart]
          : [...frameParts];

        // Attach YouTube thumbnail when falling back from a YouTube clip without uploaded frames
        if (youtubeVideoId && mediaParts.length === 0) {
          try {
            const thumbRes = await fetch(`https://i.ytimg.com/vi/${youtubeVideoId}/hqdefault.jpg`, {
              signal: AbortSignal.timeout(3000),
            });
            if (thumbRes.ok) {
              const thumbBuf = Buffer.from(await thumbRes.arrayBuffer());
              if (thumbBuf.length > 2600) {
                mediaParts.push({
                  inlineData: {
                    mimeType: 'image/jpeg',
                    data: thumbBuf.toString('base64'),
                  },
                });
              }
            }
          } catch {
            // Optional visual context — proceed with text context
          }
        }

        const runStage2 = async (parts: Part[]) => {
          const response = await generateWithResilience(ai, {
            contents: { parts },
            config: captionSchemaConfig,
          });
          const rawText = (response.text ?? '').trim();
          if (!rawText) return null;
          return safeParseJsonObject<ParsedCaptionCandidate>(rawText);
        };

        try {
          const stage2Candidate = await runStage2([
            ...mediaParts,
            { text: buildPrompt(audioInlinePart ? 'audio' : 'context') },
          ]);
          const extracted = extractCuesFromCandidate(stage2Candidate, false);
          if (extracted.words.length > 0) {
            parsed = stage2Candidate;
            syncedWords = extracted.words;
            captionSource = audioInlinePart ? 'audio-transcribed' : 'video-context';
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : '';
          if (isAuthErrorMessage(msg)) {
            throw err;
          }
          // If multimodal call failed and we have mediaParts without audio, retry text-only once
          if (!audioInlinePart && mediaParts.length > 0 && !heardTranscript) {
            const textOnlyCandidate = await runStage2([{ text: buildPrompt('context') }]);
            const extracted = extractCuesFromCandidate(textOnlyCandidate, false);
            if (extracted.words.length > 0) {
              parsed = textOnlyCandidate;
              syncedWords = extracted.words;
              captionSource = 'video-context';
            }
          } else if (!heardTranscript) {
            throw err;
          }
        }
      }

      // Stage 3: Final recovery from verbatim heardTranscript (bracketed OR plain text)
      if (syncedWords.length === 0) {
        const transcriptPool = (heardTranscript || parsed?.heardTranscript || '').trim();
        if (transcriptPool) {
          let fallbackCues = parseBracketedTranscriptToCues(transcriptPool, durationSec);
          if (fallbackCues.length === 0) {
            fallbackCues = distributePlainTranscriptToCues(transcriptPool, durationSec);
          }
          syncedWords = expandTimedCuesToWords(fallbackCues, 'ac', {
            clipDurationSec: durationSec,
            sourceStartSec: 0,
            sourceEndSec: durationSec,
          });
        }
      }

      if (syncedWords.length === 0) {
        res.status(502).json({
          error: 'No spoken dialogue was detected in this clip range. Try adjusting the clip start/end or uploading an audio track.',
        });
        return;
      }

      const responsePayload: CachedAutoCaptionsPayload = {
        language,
        captionSource,
        heardTranscript: heardTranscript || parsed?.heardTranscript || undefined,
        words: syncedWords.map(({ text, start, end }) => ({ text, start, end })),
      };
      if (ytCaptionCacheKey && captionSource === 'youtube-audio-scanned') {
        autoCaptionsCache.set(ytCaptionCacheKey, responsePayload);
      }

      res.json(responsePayload);
    } catch (err: unknown) {
      const { status, message } = extractReadableError(err);
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/fetch-frame', async (req: Request, res: Response) => {
    try {
      const body = (req.body ?? {}) as {
        youtubeVideoId?: string;
        sourceUrl?: string;
        thumbnailUrl?: string;
        timestampSec?: number;
      };
      const resolved = await resolveServerFrameImage({
        youtubeVideoId: body.youtubeVideoId,
        sourceUrl: body.sourceUrl,
        thumbnailUrl: body.thumbnailUrl,
        timestampSec: Number(body.timestampSec) || 8,
      });
      if (!resolved) {
        res.status(404).json({
          error: 'Could not retrieve a representative frame from this remote source.',
        });
        return;
      }
      res.json({
        dataUrl: `data:${resolved.mimeType};base64,${resolved.data}`,
        mimeType: resolved.mimeType,
        source: resolved.source,
      });
    } catch (err: unknown) {
      const { status, message } = extractReadableError(err);
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/detect-facecam', async (req: Request, res: Response) => {
    try {
      const ai = getGeminiClient();
      if (!ai) {
        res.status(503).json({
          error:
            'Gemini API key is not configured. Add GEMINI_API_KEY in Settings > Secrets to run Auto-Detect Facecam.',
        });
        return;
      }

      const body = (req.body ?? {}) as {
        frames?: Array<{ timestampSec?: number; dataUrl?: string; base64?: string; mimeType?: string }>;
        youtubeVideoId?: string;
        sourceUrl?: string;
        thumbnailUrl?: string;
        startSec?: number;
        endSec?: number;
      };

      const imageInputs: Array<{ mimeType: string; data: string; timestampSec?: number }> = [];
      const rawFrames = Array.isArray(body.frames) ? body.frames.slice(0, 2) : [];
      for (const frame of rawFrames) {
        const rawSource =
          typeof frame?.dataUrl === 'string' && frame.dataUrl.trim()
            ? frame.dataUrl
            : typeof frame?.base64 === 'string' && frame.base64.trim()
              ? frame.base64
              : '';
        if (rawSource) {
          const parsed = parseDataUrl(rawSource, frame?.mimeType || 'image/jpeg');
          if (parsed) {
            imageInputs.push({
              mimeType: parsed.mimeType,
              data: parsed.data.replace(/^data:image\/[^;]+;base64,/i, ''),
              timestampSec: Number(frame.timestampSec) || 0,
            });
          }
        }
      }

      const ytId =
        extractYouTubeIdServer(typeof body.youtubeVideoId === 'string' ? body.youtubeVideoId : '') ||
        extractYouTubeIdServer(typeof body.sourceUrl === 'string' ? body.sourceUrl : '');

      const start = Math.max(0, Number(body.startSec) || 0);
      const end = Math.max(start + 6, Number(body.endSec) || start + 30);
      const sampleStart = Math.max(15, Math.floor(start + (end - start) * 0.25));
      const sampleEnd = sampleStart + 6;

      const facecamPrompt = [
        'Analyze this 16:9 gaming or livestream video frame to locate two regions using normalized 0.0-1.0 coordinates (where x=0,y=0 is top-left and x=1,y=1 is bottom-right; if using 0-1000 coordinates, divide consistently):',
        '1) facecamBox: The streamer webcam/facecam overlay box (including green-screen person cutouts with no visible border). Frame the streamer head and shoulders cleanly without clipping the top of the head.',
        '2) gameplayBox: The primary gameplay / action focus box. EXCLUDE the webcam corner so the streamer is not duplicated in the bottom gameplay pane.',
        'Classify facecamStyle accurately:',
        '- "boxed": visible rectangular webcam border/PIP in a corner or edge',
        '- "greenscreen": background-removed streamer person overlaid directly onto gameplay',
        '- "fullscreen": camera fills essentially the entire frame with no separate gameplay underneath (Just Chatting / IRL / solo podcast)',
        '- "none": pure gameplay or screen recording with no visible streamer webcam',
        'Set hasFacecam=true ONLY if a distinct webcam/facecam person is clearly visible.',
        'Set confidence (0.0 to 1.0) honestly. If there is no webcam or you are unsure (< 0.45), set hasFacecam=false or confidence < 0.45.',
        'Keep facecamBox tightly around the webcam person/overlay (< 65% of total frame area unless facecamStyle is "fullscreen").',
      ].join('\n');

      const boxSchema = {
        type: Type.OBJECT,
        properties: {
          x: { type: Type.NUMBER },
          y: { type: Type.NUMBER },
          width: { type: Type.NUMBER },
          height: { type: Type.NUMBER },
        },
        required: ['x', 'y', 'width', 'height'],
      };

      const detectionConfig = {
        systemInstruction:
          'You are a precise computer-vision framing assistant for vertical 9:16 gaming split-screen Shorts. Return strict JSON matching the schema.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            hasFacecam: { type: Type.BOOLEAN },
            confidence: { type: Type.NUMBER },
            facecamStyle: {
              type: Type.STRING,
              enum: ['boxed', 'greenscreen', 'fullscreen', 'none'],
            },
            corner: {
              type: Type.STRING,
              enum: ['top-left', 'top-right', 'bottom-left', 'bottom-right', 'center', 'none'],
            },
            facecamBox: boxSchema,
            gameplayBox: boxSchema,
            reason: { type: Type.STRING },
          },
          required: [
            'hasFacecam',
            'confidence',
            'facecamStyle',
            'corner',
            'facecamBox',
            'gameplayBox',
            'reason',
          ],
        },
      };

      let parsed: Record<string, unknown> | null = null;

      // Primary YouTube path: scan real livestream video slice inside [startSec, endSec] directly with Gemini Vision
      if (imageInputs.length === 0 && ytId) {
        try {
          console.info('[Cutline Server] /api/detect-facecam scanning live YouTube stream', {
            ytId,
            startOffset: `${sampleStart}s`,
            endOffset: `${sampleEnd}s`,
          });
          const ytResponse = await generateWithResilience(ai, {
            contents: {
              parts: [
                {
                  fileData: {
                    fileUri: `https://www.youtube.com/watch?v=${ytId}`,
                  },
                  videoMetadata: {
                    startOffset: `${sampleStart}s`,
                    endOffset: `${sampleEnd}s`,
                    fps: 0.5,
                  },
                },
                { text: facecamPrompt },
              ],
            },
            config: detectionConfig,
          });
          const ytJsonText = (ytResponse.text ?? '').trim();
          if (ytJsonText) {
            parsed = safeParseJsonObject<Record<string, unknown>>(ytJsonText);
          }
        } catch (ytErr: unknown) {
          console.warn(
            '[Cutline Server] Direct YouTube video stream scan failed in /api/detect-facecam, falling back to thumbnail frame:',
            ytErr instanceof Error ? ytErr.message : ytErr
          );
          parsed = null;
        }
      }

      if (!parsed) {
        if (imageInputs.length === 0) {
          const serverFrame = await resolveServerFrameImage({
            youtubeVideoId: ytId || body.youtubeVideoId,
            sourceUrl: body.sourceUrl,
            thumbnailUrl: body.thumbnailUrl,
            timestampSec: start + (end - start) * 0.35,
          });
          if (serverFrame) {
            imageInputs.push({
              mimeType: serverFrame.mimeType,
              data: serverFrame.data.replace(/^data:image\/[^;]+;base64,/i, ''),
              timestampSec: start,
            });
          }
        }

        if (imageInputs.length === 0) {
          res.status(400).json({
            error:
              'No video frame was available to scan for a streamer webcam. Try uploading the video or selecting a corner preset manually.',
          });
          return;
        }

        const response = await generateWithResilience(ai, {
          contents: {
            parts: [
              ...imageInputs.map((img) => ({
                inlineData: {
                  mimeType: img.mimeType,
                  data: img.data,
                },
              })),
              { text: facecamPrompt },
            ],
          },
          config: detectionConfig,
        });

        const rawJsonText = (response.text ?? '').trim();
        if (!rawJsonText) {
          res.status(502).json({
            error: 'Gemini Vision returned an empty response while scanning for a webcam.',
          });
          return;
        }

        try {
          parsed = safeParseJsonObject<Record<string, unknown>>(rawJsonText);
        } catch {
          res.status(502).json({
            error:
              'Gemini Vision returned malformed JSON while scanning for a webcam. Please try again.',
          });
          return;
        }
      }

      res.json(parsed);
    } catch (err: unknown) {
      const { status, message } = extractReadableError(err);
      res.status(status).json({ error: message });
    }
  });

  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  app.use('/api', (err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (res.headersSent) return;
    const msg = err instanceof Error ? err.message : 'Unexpected server error.';
    res.status(500).json({ error: msg });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(
      '/assets',
      express.static(path.join(distDir, 'assets'), {
        maxAge: '1y',
        immutable: true,
        etag: true,
      })
    );
    app.use(express.static(distDir, { etag: true }));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Cutline server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});

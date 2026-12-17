import type {
  AspectRatioMode,
  CaptionStyleId,
  DetectedScene,
  EditIntensity,
  EditingStylePreferenceId,
  FramingLayout,
  HighlightClip,
  SocialPlatform,
  SourcePlatform,
  SourceProject,
  SplitScreenConfig,
  SubtitleWord,
} from '../types';
import { STUDIO_IMAGES } from '../data/seedData';
import { clamp, computeViralityTotal } from '../utils/clipEngine';
import { expandTimedCuesToWords } from '../utils/captionSync';
import { MAX_GEMINI_AUDIO_BASE64_CHARS } from '../utils/audioExtractor';
import { normalizeClipWords } from '../utils/wordSyncEngine';
import { getEditingStylePreset } from '../utils/editingPresets';
import { buildAutomatedSoundEffects } from '../utils/soundEffectsEngine';
import {
  createEnabledSplitScreenConfig,
  getSplitScreenSeamPercent,
} from '../utils/splitScreenEngine';
import {
  buildDefaultClipDescription,
  mergeViralTags,
  normalizeHashtags,
} from '../utils/viralMetadata';
import { extractRepresentativeFramesForVision } from '../utils/videoFrameExtractor';
import {
  buildFacecamCacheKey,
  getCachedFacecamDetection,
  sanitizeFacecamDetection,
  setCachedFacecamDetection,
  type RawFacecamDetectionResponse,
  type ValidatedFacecamDetection,
} from '../utils/facecamDetector';

async function parseApiJsonResponse<T extends { error?: string }>(
  response: Response,
  contextLabel: string
): Promise<T> {
  const contentType = response.headers.get('content-type') || '';
  let payload: T | null = null;

  if (contentType.includes('application/json')) {
    payload = (await response.json().catch(() => null)) as T | null;
  } else {
    const rawBody = await response.text().catch(() => '');
    try {
      payload = rawBody ? (JSON.parse(rawBody) as T) : null;
    } catch {
      payload = null;
    }
  }

  if (!response.ok) {
    throw new Error(payload?.error || `${contextLabel} failed (${response.status}).`);
  }
  if (!payload) {
    throw new Error(`${contextLabel} returned an unreadable response. Please retry.`);
  }
  return payload;
}

export interface AnalyzeVideoRequest {
  sourceTitle: string;
  sourcePlatform: SourcePlatform;
  sourceUrl?: string;
  fileName?: string;
  videoObjectUrl?: string;
  thumbnailUrl?: string;
  durationSec: number;
  analyzedWindowSec?: number;
  transcript?: string;
  clipCount: number;
  minDurationSec: number;
  maxDurationSec: number;
  editIntensity: EditIntensity;
  captionStyle: CaptionStyleId;
  aspectRatio: AspectRatioMode;
  framingLayout?: FramingLayout;
  splitScreen?: SplitScreenConfig;
  editingPresetId?: EditingStylePreferenceId;
  autoCaptionsEnabled?: boolean;
  autoSfxEnabled?: boolean;
  language?: string;
  keyframes?: Array<{ timestampSec: number; dataUrl: string }>;
  audioBase64?: string;
  audioMimeType?: string;
}

export interface ResolvedYouTubePreview {
  youtubeVideoId: string;
  canonicalUrl: string;
  title: string;
  channelName: string;
  thumbnailUrl: string;
}

export async function resolveYouTubeUrl(url: string): Promise<ResolvedYouTubePreview | null> {
  try {
    const res = await fetch(`/api/resolve-url?url=${encodeURIComponent(url)}`);
    if (!res.ok) return null;
    const data = (await res.json()) as {
      resolved?: boolean;
      youtubeVideoId?: string;
      canonicalUrl?: string;
      title?: string;
      channelName?: string;
      thumbnailUrl?: string;
    };
    if (!data.resolved || !data.youtubeVideoId) return null;
    return {
      youtubeVideoId: data.youtubeVideoId,
      canonicalUrl: data.canonicalUrl || `https://www.youtube.com/watch?v=${data.youtubeVideoId}`,
      title: data.title || `YouTube Video (${data.youtubeVideoId})`,
      channelName: data.channelName || 'YouTube',
      thumbnailUrl:
        data.thumbnailUrl || `https://i.ytimg.com/vi/${data.youtubeVideoId}/hqdefault.jpg`,
    };
  } catch {
    return null;
  }
}

interface RawGeminiAnalyzeResponse {
  summary?: string;
  estimatedDurationSec?: number;
  captionSource?: 'audio-transcribed' | 'youtube-audio-scanned' | 'video-context';
  heardTranscript?: string;
  resolvedMeta?: ResolvedYouTubePreview;
  detectedScenes?: Array<{
    timestampSec: number;
    label: string;
    visualCue: string;
  }>;
  clips?: Array<{
    title: string;
    hookTitle: string;
    description?: string;
    sceneNotes: string;
    startSec: number;
    endSec: number;
    scores: {
      hook: number;
      engagement: number;
      value: number;
      shareability: number;
    };
    suggestedTags?: string[];
    words?: Array<{
      text: string;
      start: number;
      end: number;
    }>;
  }>;
  error?: string;
}

const FALLBACK_THUMBS = [
  STUDIO_IMAGES.podcastHost,
  STUDIO_IMAGES.founderInterview,
  STUDIO_IMAGES.streamDesk,
  STUDIO_IMAGES.keynoteStage,
];

export async function analyzeVideoWithAI(
  req: AnalyzeVideoRequest
): Promise<{ project: SourceProject; clips: HighlightClip[] }> {
  if (req.audioBase64 && req.audioBase64.length > MAX_GEMINI_AUDIO_BASE64_CHARS) {
    throw new Error(
      'Extracted audio exceeds the Gemini upload size limit. Trim the clip shorter or switch to Browser Whisper for $0 local transcription.'
    );
  }

  const response = await fetch('/api/analyze-video', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      sourceTitle: req.sourceTitle,
      sourceUrl: req.sourceUrl,
      fileName: req.fileName,
      durationSec: req.durationSec,
      analyzedWindowSec: req.analyzedWindowSec,
      transcript: req.transcript,
      clipCount: req.clipCount,
      minDurationSec: req.minDurationSec,
      maxDurationSec: req.maxDurationSec,
      editIntensity: req.editIntensity,
      language: req.language ?? 'English',
      keyframes: req.keyframes,
      audioBase64: req.audioBase64,
      audioMimeType: req.audioMimeType,
    }),
  });

  const payload = await parseApiJsonResponse<RawGeminiAnalyzeResponse>(
    response,
    'Scene detection request'
  );

  const nowIso = new Date().toISOString();
  const projectId = `proj-${Date.now()}`;
  const resolvedMeta = payload.resolvedMeta;
  const effectiveTitle =
    (req.sourceTitle && !req.sourceTitle.startsWith('Imported ')
      ? req.sourceTitle
      : resolvedMeta?.title) ||
    req.sourceTitle ||
    resolvedMeta?.title ||
    'Untitled Video';
  const effectiveDuration =
    payload.estimatedDurationSec && payload.estimatedDurationSec >= 30
      ? Math.round(payload.estimatedDurationSec)
      : req.durationSec;

  const detectedScenes: DetectedScene[] = (payload.detectedScenes ?? []).map(
    (sc, idx) => ({
      id: `${projectId}-sc-${idx + 1}`,
      timestampSec: clamp(Math.round(Number(sc.timestampSec) || 0), 0, effectiveDuration),
      label: sc.label || `Scene ${idx + 1}`,
      visualCue: sc.visualCue || 'Detected camera shift and speaker focus.',
    })
  );

  const rawClips = Array.isArray(payload.clips) ? payload.clips : [];
  if (rawClips.length === 0) {
    throw new Error('AI scene detection returned zero clips. Try adding a brief transcript or longer duration.');
  }

  const clips: HighlightClip[] = rawClips.map((raw, idx) => {
    const startSec = clamp(
      Math.round((Number(raw.startSec) || idx * 35) * 10) / 10,
      0,
      Math.max(0, effectiveDuration - 6)
    );
    const rawEnd = Number(raw.endSec) || startSec + 30;
    const endSec = clamp(
      Math.round(rawEnd * 10) / 10,
      startSec + 6,
      Math.max(startSec + 6, effectiveDuration)
    );
    const durationSec = Math.max(6, Math.round((endSec - startSec) * 10) / 10);

    const scores = {
      hook: clamp(Math.round(Number(raw.scores?.hook) || 21), 0, 25),
      engagement: clamp(Math.round(Number(raw.scores?.engagement) || 20), 0, 25),
      value: clamp(Math.round(Number(raw.scores?.value) || 22), 0, 25),
      shareability: clamp(Math.round(Number(raw.scores?.shareability) || 21), 0, 25),
    };

    const clipId = `clip-${Date.now()}-${idx + 1}`;
    // Server already returns clip-relative [0..durationSec] word timestamps; pass 0..durationSec to prevent double-subtraction
    const rawWordItems = (Array.isArray(raw.words) ? raw.words : [])
      .filter((w) => w && typeof w.text === 'string' && w.text.trim().length > 0)
      .map((w) => ({
        text: w.text,
        start: w.start,
        end: w.end,
      }));
    const words: SubtitleWord[] = normalizeClipWords(
      expandTimedCuesToWords(rawWordItems, clipId, {
        clipDurationSec: durationSec,
        sourceStartSec: 0,
        sourceEndSec: durationSec,
      }),
      durationSec
    );

    const thumb =
      req.keyframes?.[idx % (req.keyframes.length || 1)]?.dataUrl ||
      resolvedMeta?.thumbnailUrl ||
      req.thumbnailUrl ||
      FALLBACK_THUMBS[idx % FALLBACK_THUMBS.length];

    const preset = getEditingStylePreset(req.editingPresetId);
    const useSplitScreen =
      Boolean(req.splitScreen?.enabled) || req.framingLayout === 'split-screen';
    const resolvedSplitScreen = useSplitScreen
      ? createEnabledSplitScreenConfig(req.splitScreen)
      : undefined;
    const isSeamPop = req.captionStyle === 'streamer-seam-pop';

    return {
      id: clipId,
      projectId,
      sourceTitle: effectiveTitle,
      youtubeVideoId: resolvedMeta?.youtubeVideoId,
      title: raw.title || `Highlight Clip ${idx + 1}`,
      hookTitle: raw.hookTitle || raw.title || `Highlight ${idx + 1}`,
      sceneNotes:
        raw.sceneNotes ||
        (useSplitScreen
          ? 'Gaming 9:16 split-screen (facecam top + gameplay bottom).'
          : 'Speaker-tracked vertical framing.'),
      thumbnailUrl: thumb,
      videoObjectUrl: req.videoObjectUrl,
      sourceStartSec: startSec,
      sourceEndSec: endSec,
      durationSec,
      scores,
      totalScore: computeViralityTotal(scores),
      words,
      segments: [
        {
          id: `${clipId}-seg-1`,
          label: 'Segment 1',
          startSec: 0,
          endSec: durationSec,
          enabled: true,
        },
      ],
      captionStyle: req.captionStyle,
      captionPositionY: isSeamPop
        ? getSplitScreenSeamPercent(resolvedSplitScreen)
        : preset.captionPositionY,
      captionWindowSize: isSeamPop ? 1 : preset.captionWindowSize,
      autoCaptionsEnabled: req.autoCaptionsEnabled ?? true,
      captionLanguage: req.language ?? 'English',
      captionSource: payload.captionSource ?? 'video-context',
      editingPresetId: preset.id,
      showHookBanner: preset.showHookBanner,
      aspectRatio: req.aspectRatio,
      framingLayout: useSplitScreen ? 'split-screen' : req.framingLayout ?? preset.framingLayout,
      splitScreen: resolvedSplitScreen,
      cropOffsetX: 0,
      zoomLevel: preset.zoomLevel,
      editIntensity: req.editIntensity,
      musicVolume: req.editIntensity === 'Off' ? 0 : preset.musicVolume,
      voiceBoost: preset.voiceBoost,
      colorGrade: { ...preset.colorGrade },
      autoSfxEnabled: req.autoSfxEnabled ?? true,
      soundEffects: buildAutomatedSoundEffects(words, durationSec, {
        intensity: req.editIntensity,
        enabled: req.autoSfxEnabled ?? true,
      }),
      description:
        (raw.description ?? '').trim() ||
        buildDefaultClipDescription({
          title: raw.title || `Highlight Clip ${idx + 1}`,
          hookTitle: raw.hookTitle || raw.title || `Highlight ${idx + 1}`,
          words,
        }),
      tags: mergeViralTags(raw.suggestedTags, undefined, 12),
      createdAt: nowIso,
    };
  });

  clips.sort((a, b) => b.totalScore - a.totalScore);

  const project: SourceProject = {
    id: projectId,
    title: effectiveTitle,
    sourcePlatform: req.sourcePlatform,
    sourceUrl: resolvedMeta?.canonicalUrl || req.sourceUrl,
    youtubeVideoId: resolvedMeta?.youtubeVideoId,
    channelName: resolvedMeta?.channelName,
    fileName: req.fileName,
    videoObjectUrl: req.videoObjectUrl,
    thumbnailUrl: resolvedMeta?.thumbnailUrl || req.thumbnailUrl || STUDIO_IMAGES.podcastWide,
    durationSec: effectiveDuration,
    createdAt: nowIso,
    summary:
      payload.summary ||
      `AI scene detection extracted ${clips.length} high-retention vertical clips.`,
    detectedScenes,
    clipCount: clips.length,
  };

  return { project, clips };
}

export async function generateSocialCopyWithAI(input: {
  clipTitle: string;
  sourceTitle?: string;
  hookTitle?: string;
  transcriptText: string;
  platforms: SocialPlatform[];
}): Promise<{
  headline: string;
  caption: string;
  description: string;
  hashtags: string[];
  sources?: Array<{ title: string; uri: string }>;
}> {
  const response = await fetch('/api/generate-social-copy', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });

  const payload = await parseApiJsonResponse<{
    headline?: string;
    caption?: string;
    description?: string;
    hashtags?: string[];
    sources?: Array<{ title: string; uri: string }>;
    error?: string;
  }>(response, 'Social copy generation');

  const caption = (payload.caption || payload.description || input.clipTitle).trim();
  const hashtags = normalizeHashtags(payload.hashtags, 12);

  return {
    headline: (payload.headline || input.clipTitle).trim(),
    caption,
    description: caption,
    hashtags: hashtags.length > 0 ? hashtags : mergeViralTags(['shorts', 'viral', 'fyp'], undefined, 8),
    sources: Array.isArray(payload.sources) ? payload.sources : undefined,
  };
}

export async function generateAutoCaptionsWithAI(input: {
  clipId: string;
  clipTitle: string;
  sourceTitle?: string;
  hookTitle?: string;
  sceneNotes?: string;
  existingTranscript?: string;
  durationSec: number;
  language: string;
  youtubeVideoId?: string;
  sourceStartSec?: number;
  sourceEndSec?: number;
  audioBase64?: string;
  audioMimeType?: string;
  keyframes?: Array<{ timestampSec: number; dataUrl: string }>;
}): Promise<{
  language: string;
  words: SubtitleWord[];
  captionSource: 'audio-transcribed' | 'youtube-audio-scanned' | 'video-context';
  heardTranscript?: string;
}> {
  if (input.audioBase64 && input.audioBase64.length > MAX_GEMINI_AUDIO_BASE64_CHARS) {
    throw new Error(
      'Extracted clip audio exceeds the Gemini upload limit. Trim the clip under 90s or switch to Browser Whisper.'
    );
  }

  const response = await fetch('/api/auto-captions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      clipTitle: input.clipTitle,
      sourceTitle: input.sourceTitle,
      hookTitle: input.hookTitle,
      sceneNotes: input.sceneNotes,
      existingTranscript: input.existingTranscript,
      durationSec: input.durationSec,
      language: input.language,
      youtubeVideoId: input.youtubeVideoId,
      sourceStartSec: input.sourceStartSec,
      sourceEndSec: input.sourceEndSec,
      audioBase64: input.audioBase64,
      audioMimeType: input.audioMimeType,
      keyframes: input.keyframes,
    }),
  });

  const payload = await parseApiJsonResponse<{
    language?: string;
    captionSource?: 'audio-transcribed' | 'youtube-audio-scanned' | 'video-context';
    heardTranscript?: string;
    words?: Array<{ text: string; start: number; end: number }>;
    error?: string;
  }>(response, 'Auto-caption request');

  const rawWords = (Array.isArray(payload.words) ? payload.words : []).filter(
    (w) => w && typeof w.text === 'string' && w.text.trim().length > 0
  );
  if (rawWords.length === 0) {
    throw new Error('Auto-captioning returned no timed words. Please try again.');
  }

  const maxRawEnd = rawWords.reduce(
    (max, w) => (typeof w.end === 'number' && Number.isFinite(w.end) ? Math.max(max, w.end) : max),
    0
  );
  const safeClipDuration = Math.max(2, Number(input.durationSec) || 30, maxRawEnd);

  // Server already returns clip-relative [0..durationSec] word timestamps; avoid double-subtraction or clipping
  const words = normalizeClipWords(
    expandTimedCuesToWords(
      rawWords.map((w) => ({ text: w.text, start: w.start, end: w.end })),
      `${input.clipId}-ac-${Date.now()}`,
      {
        clipDurationSec: safeClipDuration,
        sourceStartSec: 0,
        sourceEndSec: safeClipDuration,
      }
    ),
    safeClipDuration
  );

  if (words.length === 0) {
    throw new Error('Auto-captioning returned no valid timed words. Please try again.');
  }

  return {
    language: input.language,
    words,
    captionSource: payload.captionSource ?? 'video-context',
    heardTranscript: payload.heardTranscript,
  };
}

export interface DetectFacecamRequest {
  sourceVideoId?: string;
  projectId?: string;
  youtubeVideoId?: string;
  sourceUrl?: string;
  fileName?: string;
  fileSize?: number;
  videoObjectUrl?: string;
  thumbnailUrl?: string;
  startSec?: number;
  endSec?: number;
  existingKeyframes?: Array<{ timestampSec: number; dataUrl: string }>;
  forceRefresh?: boolean;
  signal?: AbortSignal;
}

export async function detectFacecamLayoutWithAI(
  req: DetectFacecamRequest
): Promise<ValidatedFacecamDetection> {
  const cacheKey = buildFacecamCacheKey({
    sourceVideoId: req.sourceVideoId,
    projectId: req.projectId,
    youtubeVideoId: req.youtubeVideoId,
    sourceUrl: req.sourceUrl,
    fileName: req.fileName,
    fileSize: req.fileSize,
    videoObjectUrl: req.videoObjectUrl,
    thumbnailUrl: req.thumbnailUrl,
  });

  if (!req.forceRefresh) {
    const cached = getCachedFacecamDetection(cacheKey);
    if (cached) {
      return cached;
    }
  }

  const frames = await extractRepresentativeFramesForVision({
    videoObjectUrl: req.videoObjectUrl,
    sourceUrl: req.sourceUrl,
    youtubeVideoId: req.youtubeVideoId,
    thumbnailUrl: req.thumbnailUrl,
    startSec: req.startSec,
    endSec: req.endSec,
    existingKeyframes: req.existingKeyframes,
    signal: req.signal,
  });

  console.info('[Cutline AI] Calling /api/detect-facecam', {
    clientFrameCount: frames.length,
    youtubeVideoId: req.youtubeVideoId ?? null,
    hasSourceUrl: Boolean(req.sourceUrl),
  });

  const response = await fetch('/api/detect-facecam', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: req.signal,
    body: JSON.stringify({
      frames,
      youtubeVideoId: req.youtubeVideoId,
      sourceUrl: req.sourceUrl,
      thumbnailUrl: req.thumbnailUrl,
      startSec: req.startSec,
      endSec: req.endSec,
    }),
  });

  const rawPayload = await parseApiJsonResponse<
    RawFacecamDetectionResponse & { error?: string }
  >(response, 'Auto-detect facecam');

  const validated = sanitizeFacecamDetection(rawPayload);
  if (validated.applicable) {
    setCachedFacecamDetection(cacheKey, validated);
  }
  return validated;
}

import type { RawTimedCue } from './captionSync.ts';
import { expandTimedCuesToWords } from './captionSync.ts';
import { buildDefaultClipDescription, mergeViralTags } from './viralMetadata.ts';

export type AnalyzePromptMode = 'audio-or-video' | 'context-fallback';

export interface BuildAnalyzePromptInput {
  mode: AnalyzePromptMode;
  clipCount: number;
  sourceTitle: string;
  channelName?: string;
  canonicalUrl?: string;
  sourceUrl?: string;
  fileName?: string;
  durationSec: number;
  analyzedWindowSec: number;
  minDurationSec: number;
  maxDurationSec: number;
  editIntensity: string;
  language: string;
  keyframeTimestamps?: string;
  heardTranscript?: string;
  userTranscript?: string;
}

/**
 * Builds an unambiguous prompt tailored to whether the model has direct audio/video access
 * or is generating highlight clips from visual thumbnails + title/channel/notes metadata.
 * Separating these two modes prevents the model from refusing with `clips: []` on fallback.
 */
export function buildAnalyzeVideoPrompt(input: BuildAnalyzePromptInput): string {
  const cueGuidance =
    input.clipCount >= 6
      ? '4 to 6 concise timed phrase cues (each 3 to 6 seconds, 5 to 10 words)'
      : 'short timed phrase cues (each 2 to 4 seconds long, 4 to 8 spoken words)';

  const header = [
    `Source Title: ${input.sourceTitle || input.fileName || 'Untitled Long-Form Video'}`,
    input.channelName ? `Creator / Channel: ${input.channelName}` : '',
    input.canonicalUrl
      ? `YouTube Video URL: ${input.canonicalUrl}`
      : input.sourceUrl
        ? `Source URL: ${input.sourceUrl}`
        : '',
    input.fileName ? `Uploaded File: ${input.fileName}` : '',
    `Target Clip Length: ${input.minDurationSec} to ${input.maxDurationSec} seconds`,
    `Edit Intensity Preset: ${input.editIntensity}`,
    `Caption Language: ${input.language}`,
    input.keyframeTimestamps ? `Attached video keyframes sampled at: ${input.keyframeTimestamps}` : '',
  ].filter(Boolean);

  if (input.mode === 'audio-or-video') {
    return [
      'You are an expert short-form video editor, visual scene scanner, and verbatim speech-to-caption aligner for vertical social media clips (YouTube Shorts, TikTok, Instagram Reels).',
      `Scan the video visuals, listen closely to the spoken words and timing in the audio, and generate EXACTLY ${input.clipCount} high-retention highlight clips with accurately timed captions.`,
      ...header,
      `Listened Audio Window: 0s to ${input.analyzedWindowSec}s (ALL clip startSec and endSec MUST stay strictly inside 0 to ${input.analyzedWindowSec} seconds).`,
      input.heardTranscript
        ? `Verbatim Timestamped Audio Transcript Heard From Video Track (USE THESE EXACT SPOKEN WORDS AND TIMESTAMPS):\n${input.heardTranscript.slice(0, 12000)}`
        : '',
      input.userTranscript
        ? `Additional Creator Notes / Transcript:\n${input.userTranscript.slice(0, 6000)}`
        : '',
      'STRICT REQUIREMENTS:',
      `1. ALWAYS return EXACTLY ${input.clipCount} distinct highlight clips inside 0s..${input.analyzedWindowSec}s (NEVER return an empty clips array). If the window is compact, space clips evenly across distinct moments.`,
      '2. For each clip, produce a sharp editorial title, a scroll-stopping opening hook title (4-8 words), a scene detection summary, sub-scores from 0 to 25 for hook, engagement, value, and shareability, a viral social media "description" (2-3 punchy sentences with a hook, key payoff, and comment/save CTA for 1M+ view potential), and 8 to 12 trending social media "suggestedTags" (without # prefix).',
      `3. CAPTION SYNC: For each clip, return a "cues" array of ${cueGuidance} covering the spoken dialogue between startSec and endSec in ${input.language}. Each cue's "start" and "end" MUST be in seconds RELATIVE TO THAT CLIP'S startSec (0.0s to clipDuration).`,
      '4. Also return 3 to 6 detected scene transitions with timestampSec, label, and visualCue.',
    ]
      .filter(Boolean)
      .join('\n');
  }

  // Context fallback mode: thumbnail + video title + channel + optional creator notes (no raw audio stream)
  const effectiveDuration = Math.max(120, input.durationSec || 600);
  return [
    'You are an expert short-form video producer and viral content strategist for YouTube Shorts, TikTok, and Instagram Reels.',
    `Direct audio streaming was unavailable for this video link, so plan and generate EXACTLY ${input.clipCount} high-retention highlight clips based on the video title, creator style, attached thumbnail visual cues, and any transcript notes provided below.`,
    ...header,
    `Estimated Video Timeline: 0s to ${effectiveDuration}s`,
    input.userTranscript
      ? `Creator Notes / Transcript:\n${input.userTranscript.slice(0, 6000)}`
      : '',
    'STRICT REQUIREMENTS:',
    `1. You MUST return EXACTLY ${input.clipCount} distinct, non-empty highlight clips spread naturally across 10s..${Math.max(90, effectiveDuration - 30)}s (each ${input.minDurationSec} to ${input.maxDurationSec} seconds long). NEVER return an empty clips array.`,
    '2. For each clip, write a compelling editorial title, a scroll-stopping opening hook title (4-8 words), a visual framing note, virality sub-scores from 0 to 25 (hook, engagement, value, shareability), a viral social media "description" (2-3 punchy sentences with a curiosity hook + payoff + comment/save CTA), and 8 to 12 trending social media "suggestedTags" (without # prefix, mixing viral discovery tags like shorts, viral, fyp, reels, trending with topic-specific tags).',
    `3. For each clip, include a "cues" array of ${cueGuidance} in ${input.language} representing engaging spoken caption lines aligned from 0.0s to clipDuration (clip-relative seconds).`,
    '4. Also return 3 to 6 detected scene transitions with timestampSec, label, and visualCue.',
  ]
    .filter(Boolean)
    .join('\n');
}

export interface RawAnalyzedClip {
  title?: string;
  hookTitle?: string;
  description?: string;
  sceneNotes?: string;
  startSec?: number;
  endSec?: number;
  scores?: {
    hook?: number;
    engagement?: number;
    value?: number;
    shareability?: number;
  };
  suggestedTags?: string[];
  cues?: RawTimedCue[];
  words?: RawTimedCue[];
}

export interface NormalizedAnalyzedClip {
  title: string;
  hookTitle: string;
  description: string;
  sceneNotes: string;
  startSec: number;
  endSec: number;
  scores: {
    hook: number;
    engagement: number;
    value: number;
    shareability: number;
  };
  suggestedTags: string[];
  words: Array<{ text: string; start: number; end: number }>;
}

function clampInt(val: unknown, fallback: number, min: number, max: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

/**
 * Normalizes raw Gemini clip objects, enforces strict window bounds, expands cues into
 * word-level timed captions (with guaranteed fallback captions if cues were omitted),
 * and ensures every clip has a viral description + trending hashtags.
 */
export function normalizeAnalyzedClips(
  rawClips: RawAnalyzedClip[] | undefined,
  options: {
    strictWindowSec: number;
    heardCuesFallback?: RawTimedCue[];
    defaultClipDurationSec?: number;
  }
): NormalizedAnalyzedClip[] {
  if (!Array.isArray(rawClips) || rawClips.length === 0) return [];

  const strictWindow = Math.max(15, options.strictWindowSec);
  const heardCuesFallback = options.heardCuesFallback ?? [];
  const defaultDur = Math.max(12, Math.min(60, options.defaultClipDurationSec ?? 32));

  return rawClips.map((clip, idx) => {
    const rawStart = Number.isFinite(Number(clip.startSec))
      ? Math.max(0, Number(clip.startSec))
      : Math.min(Math.max(0, strictWindow - 12), idx * 20);
    const startSec = Math.min(rawStart, Math.max(0, strictWindow - 8));
    const rawEnd = Number.isFinite(Number(clip.endSec))
      ? Number(clip.endSec)
      : startSec + defaultDur;
    const endSec = Math.min(strictWindow, Math.max(startSec + 6, rawEnd));
    const clipDur = Math.max(6, Math.round((endSec - startSec) * 10) / 10);

    const title = (clip.title ?? '').trim() || `Highlight Clip ${idx + 1}`;
    const hookTitle = (clip.hookTitle ?? '').trim() || title;
    const sceneNotes =
      (clip.sceneNotes ?? '').trim() || 'Speaker-tracked vertical framing with crisp hook pacing.';

    let rawCues: RawTimedCue[] =
      Array.isArray(clip.cues) && clip.cues.length > 0
        ? clip.cues
        : Array.isArray(clip.words) && clip.words.length > 0
          ? clip.words
          : [];

    if (rawCues.length === 0 && heardCuesFallback.length > 0) {
      rawCues = heardCuesFallback.filter((c) => {
        const s = Number(c.start);
        const e = Number(c.end);
        return e > startSec && s < endSec;
      });
    }

    // Guarantee at least hook/title timed cues if the model omitted cues on a clip
    if (rawCues.length === 0) {
      const seedLine =
        hookTitle.toLowerCase() !== title.toLowerCase()
          ? `${hookTitle}. ${title}`
          : title;
      rawCues = [
        {
          start: 0.2,
          end: Math.min(clipDur - 0.2, Math.max(3.5, Math.min(8, clipDur * 0.4))),
          text: seedLine,
        },
      ];
    }

    const words = expandTimedCuesToWords(rawCues, `srv-clip-${idx + 1}`, {
      clipDurationSec: clipDur,
      sourceStartSec: startSec,
      sourceEndSec: endSec,
    });

    const description =
      (clip.description ?? '').trim() ||
      buildDefaultClipDescription({
        title,
        hookTitle,
        words,
      });

    const suggestedTags = mergeViralTags(clip.suggestedTags, undefined, 12);

    return {
      title,
      hookTitle,
      description,
      sceneNotes,
      startSec: Math.round(startSec * 10) / 10,
      endSec: Math.round(endSec * 10) / 10,
      scores: {
        hook: clampInt(clip.scores?.hook, 22, 0, 25),
        engagement: clampInt(clip.scores?.engagement, 21, 0, 25),
        value: clampInt(clip.scores?.value, 22, 0, 25),
        shareability: clampInt(clip.scores?.shareability, 22, 0, 25),
      },
      suggestedTags,
      words: words.map(({ text, start, end }) => ({ text, start, end })),
    };
  });
}

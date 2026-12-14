import type {
  EditIntensity,
  SoundEffectCue,
  SoundEffectPresetId,
  SubtitleWord,
} from '../types';

const AUTO_SFX_PREF_STORAGE_KEY = 'cutline_pref_auto_sfx_v1';

export function loadPreferredAutoSfxEnabled(): boolean {
  try {
    if (typeof window === 'undefined') return true;
    const raw = window.localStorage.getItem(AUTO_SFX_PREF_STORAGE_KEY);
    if (raw === 'false') return false;
    return true;
  } catch {
    return true;
  }
}

export function savePreferredAutoSfxEnabled(enabled: boolean): void {
  try {
    if (typeof window === 'undefined') return;
    window.localStorage.setItem(AUTO_SFX_PREF_STORAGE_KEY, enabled ? 'true' : 'false');
  } catch {
    // Ignore storage quota errors
  }
}

export function getAutoSfxMaxCuesForIntensity(intensity?: EditIntensity): number {
  switch (intensity) {
    case 'Max':
      return 6;
    case 'Bold':
      return 4;
    case 'Subtle':
    case 'Off':
      return 2;
    default:
      return 4;
  }
}

export interface SoundEffectPreset {
  id: SoundEffectPresetId;
  label: string;
  shortLabel: string;
  category: 'Impact' | 'Transition' | 'Accent';
  description: string;
  durationSec: number;
  defaultVolume: number;
  accentHex: string;
  badgeBgClass: string;
  badgeTextClass: string;
}

export interface KeyCaptionMoment {
  wordId: string;
  wordText: string;
  timestampSec: number;
  reason: string;
  suggestedEffectId: SoundEffectPresetId;
}

export const SOUND_EFFECT_PRESETS: SoundEffectPreset[] = [
  {
    id: 'punch',
    label: 'Punch Hit',
    shortLabel: 'Punch',
    category: 'Impact',
    description: 'Tight kinetic thud for bold claims and visual cuts',
    durationSec: 0.16,
    defaultVolume: 82,
    accentHex: '#EA580C',
    badgeBgClass: 'bg-[#FFF7ED] border-[#FDBA74]',
    badgeTextClass: 'text-[#C2410C]',
  },
  {
    id: 'whoosh',
    label: 'Fast Whoosh',
    shortLabel: 'Whoosh',
    category: 'Transition',
    description: 'Crisp air sweep for scene switches and caption slides',
    durationSec: 0.32,
    defaultVolume: 76,
    accentHex: '#2563EB',
    badgeBgClass: 'bg-[#EFF6FF] border-[#93C5FD]',
    badgeTextClass: 'text-[#1D4ED8]',
  },
  {
    id: 'ding',
    label: 'Sparkle Ding',
    shortLabel: 'Ding',
    category: 'Accent',
    description: 'Bright bell ping for stats, takeaways, and aha moments',
    durationSec: 0.45,
    defaultVolume: 74,
    accentHex: '#059669',
    badgeBgClass: 'bg-[#ECFDF5] border-[#6EE7B7]',
    badgeTextClass: 'text-[#047857]',
  },
  {
    id: 'pop',
    label: 'Caption Pop',
    shortLabel: 'Pop',
    category: 'Accent',
    description: 'Snappy vocal pop for rapid word highlights',
    durationSec: 0.09,
    defaultVolume: 72,
    accentHex: '#7C3AED',
    badgeBgClass: 'bg-[#F5F3FF] border-[#C4B5FD]',
    badgeTextClass: 'text-[#6D28D9]',
  },
  {
    id: 'riser',
    label: 'Tension Riser',
    shortLabel: 'Riser',
    category: 'Transition',
    description: 'Quick upward swell leading into a punchline',
    durationSec: 0.42,
    defaultVolume: 70,
    accentHex: '#D97706',
    badgeBgClass: 'bg-[#FFFBEB] border-[#FCD34D]',
    badgeTextClass: 'text-[#B45309]',
  },
  {
    id: 'vine-boom',
    label: 'Bass Drop',
    shortLabel: 'Boom',
    category: 'Impact',
    description: 'Deep sub-bass slam for dramatic reveals',
    durationSec: 0.44,
    defaultVolume: 85,
    accentHex: '#DC2626',
    badgeBgClass: 'bg-[#FEF2F2] border-[#FCA5A5]',
    badgeTextClass: 'text-[#B91C1C]',
  },
];

const SFX_PRESET_MAP = new Map<SoundEffectPresetId, SoundEffectPreset>(
  SOUND_EFFECT_PRESETS.map((preset) => [preset.id, preset])
);

export function getSoundEffectPreset(id: SoundEffectPresetId): SoundEffectPreset {
  return SFX_PRESET_MAP.get(id) ?? SOUND_EFFECT_PRESETS[0];
}

const IMPACT_WORDS = new Set([
  'stop',
  'never',
  'beats',
  'faster',
  'viral',
  'secret',
  'crazy',
  'insane',
  'huge',
  'free',
  'kill',
  'broke',
  'break',
  'zero',
  'first',
  'best',
  'worst',
  'instantly',
  'truth',
  'mistake',
  'shocked',
  'dropped',
  'exploded',
  'boom',
  'punchline',
]);

const STAT_OR_WIN_WORDS = new Set([
  'million',
  'billion',
  'thousand',
  'hundred',
  'ten',
  'double',
  'triple',
  'money',
  'revenue',
  'growth',
  'trust',
  'habit',
  'listeners',
  'views',
  'followers',
  'subscribers',
  'seconds',
  'results',
  'proof',
  'winner',
  'profit',
]);

const TRANSITION_WORDS = new Set([
  'but',
  'however',
  'instead',
  'then',
  'suddenly',
  'reality',
  'meanwhile',
  'actually',
  'because',
  'here',
  'now',
  'next',
]);

function roundCueTime(sec: number): number {
  if (!Number.isFinite(sec)) return 0;
  return Math.round(sec * 100) / 100;
}

function clampCueTime(sec: number, clipDurationSec: number): number {
  const maxSec = Math.max(0.1, clipDurationSec);
  return roundCueTime(Math.max(0, Math.min(maxSec, sec)));
}

/**
 * Analyzes timed caption words to surface the strongest moments for syncing
 * Punch, Whoosh, and Ding sound effects.
 */
export function detectKeyCaptionMoments(
  words: SubtitleWord[],
  maxMoments = 6
): KeyCaptionMoment[] {
  if (words.length === 0) return [];

  const candidates: Array<KeyCaptionMoment & { priority: number; index: number }> = [];

  words.forEach((word, index) => {
    const clean = word.text.replace(/[^a-zA-Z0-9%$]/g, '').toLowerCase();
    const hasDigits = /\d/.test(word.text);
    const prevWord = index > 0 ? words[index - 1] : null;
    const isSentenceStart =
      index === 0 || (prevWord !== null && /[.!?]$/.test(prevWord.text.trim()));
    const hasPauseBefore = prevWord !== null && word.start - prevWord.end >= 0.35;

    if (index === 0) {
      candidates.push({
        wordId: word.id,
        wordText: word.text,
        timestampSec: roundCueTime(word.start),
        reason: 'Opening hook',
        suggestedEffectId: 'whoosh',
        priority: 100,
        index,
      });
      return;
    }

    if (hasDigits) {
      candidates.push({
        wordId: word.id,
        wordText: word.text,
        timestampSec: roundCueTime(word.start),
        reason: 'Key stat',
        suggestedEffectId: 'ding',
        priority: 95,
        index,
      });
      return;
    }

    if (IMPACT_WORDS.has(clean)) {
      candidates.push({
        wordId: word.id,
        wordText: word.text,
        timestampSec: roundCueTime(word.start),
        reason: 'Emphasis hit',
        suggestedEffectId: 'punch',
        priority: 90,
        index,
      });
      return;
    }

    if (STAT_OR_WIN_WORDS.has(clean)) {
      candidates.push({
        wordId: word.id,
        wordText: word.text,
        timestampSec: roundCueTime(word.start),
        reason: 'Value highlight',
        suggestedEffectId: 'ding',
        priority: 82,
        index,
      });
      return;
    }

    if (TRANSITION_WORDS.has(clean) || hasPauseBefore || isSentenceStart) {
      candidates.push({
        wordId: word.id,
        wordText: word.text,
        timestampSec: roundCueTime(word.start),
        reason: isSentenceStart ? 'New beat' : 'Topic shift',
        suggestedEffectId: hasPauseBefore ? 'punch' : 'whoosh',
        priority: 72,
        index,
      });
    }
  });

  // Ensure we always surface at least a few evenly spaced moments even on short/neutral transcripts
  if (candidates.length < Math.min(3, words.length)) {
    const stride = Math.max(1, Math.floor(words.length / Math.min(4, words.length)));
    const fallbackCycle: SoundEffectPresetId[] = ['whoosh', 'punch', 'ding'];
    for (let i = 0; i < words.length; i += stride) {
      const w = words[i];
      if (!candidates.some((c) => c.wordId === w.id)) {
        candidates.push({
          wordId: w.id,
          wordText: w.text,
          timestampSec: roundCueTime(w.start),
          reason: i === 0 ? 'Opening hook' : 'Phrase accent',
          suggestedEffectId: fallbackCycle[candidates.length % fallbackCycle.length],
          priority: 50,
          index: i,
        });
      }
    }
  }

  // Pick top-scoring moments spaced at least 1.1s apart so audio never feels cluttered
  const byPriority = [...candidates].sort(
    (a, b) => b.priority - a.priority || a.index - b.index
  );
  const picked: Array<KeyCaptionMoment & { index: number }> = [];
  for (const cand of byPriority) {
    if (picked.length >= maxMoments) break;
    const tooClose = picked.some(
      (existing) => Math.abs(existing.timestampSec - cand.timestampSec) < 1.1
    );
    if (!tooClose) {
      picked.push(cand);
    }
  }

  return picked
    .sort((a, b) => a.timestampSec - b.timestampSec)
    .map(({ wordId, wordText, timestampSec, reason, suggestedEffectId }) => ({
      wordId,
      wordText,
      timestampSec,
      reason,
      suggestedEffectId,
    }));
}

export function insertSoundEffectCue(
  cues: SoundEffectCue[],
  params: {
    effectId: SoundEffectPresetId;
    timestampSec: number;
    volume?: number;
    wordId?: string;
    wordText?: string;
  },
  clipDurationSec: number
): SoundEffectCue[] {
  const preset = getSoundEffectPreset(params.effectId);
  const timestampSec = clampCueTime(params.timestampSec, clipDurationSec);
  const volume = Math.max(
    0,
    Math.min(100, Math.round(params.volume ?? preset.defaultVolume))
  );

  // Replace if the exact same effect already sits within 0.05s of this timestamp
  const existingIdx = cues.findIndex(
    (c) =>
      c.effectId === params.effectId && Math.abs(c.timestampSec - timestampSec) <= 0.05
  );

  const nextCue: SoundEffectCue = {
    id:
      existingIdx >= 0
        ? cues[existingIdx].id
        : `sfx-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    effectId: params.effectId,
    label: preset.label,
    timestampSec,
    volume,
    wordId: params.wordId,
    wordText: params.wordText,
  };

  const nextList =
    existingIdx >= 0
      ? cues.map((c, idx) => (idx === existingIdx ? nextCue : c))
      : [...cues, nextCue];

  return nextList.sort((a, b) => a.timestampSec - b.timestampSec);
}

export function updateSoundEffectCue(
  cues: SoundEffectCue[],
  cueId: string,
  patch: Partial<Pick<SoundEffectCue, 'effectId' | 'timestampSec' | 'volume'>>,
  clipDurationSec: number
): SoundEffectCue[] {
  return cues
    .map((cue) => {
      if (cue.id !== cueId) return cue;
      const nextEffectId = patch.effectId ?? cue.effectId;
      const preset = getSoundEffectPreset(nextEffectId);
      return {
        ...cue,
        effectId: nextEffectId,
        label: preset.label,
        timestampSec:
          patch.timestampSec !== undefined
            ? clampCueTime(patch.timestampSec, clipDurationSec)
            : cue.timestampSec,
        volume:
          patch.volume !== undefined
            ? Math.max(0, Math.min(100, Math.round(patch.volume)))
            : cue.volume,
      };
    })
    .sort((a, b) => a.timestampSec - b.timestampSec);
}

export function removeSoundEffectCue(
  cues: SoundEffectCue[],
  cueId: string
): SoundEffectCue[] {
  return cues.filter((c) => c.id !== cueId);
}

/**
 * Generates a curated set of Punch, Whoosh, and Ding cues aligned to the clip's
 * detected key caption moments.
 */
export function autoGenerateKeyMomentSfx(
  words: SubtitleWord[],
  clipDurationSec: number,
  maxCues = 4
): SoundEffectCue[] {
  const moments = detectKeyCaptionMoments(words, maxCues);
  let cues: SoundEffectCue[] = [];
  for (const moment of moments) {
    cues = insertSoundEffectCue(
      cues,
      {
        effectId: moment.suggestedEffectId,
        timestampSec: moment.timestampSec,
        wordId: moment.wordId,
        wordText: moment.wordText,
      },
      clipDurationSec
    );
  }
  return cues;
}

/**
 * Returns cues that should fire during normal forward playback as the playhead
 * advances from `prevTimeSec` to `nextTimeSec`.
 */
export function getTriggeredSoundEffectCues(
  cues: SoundEffectCue[],
  prevTimeSec: number,
  nextTimeSec: number
): SoundEffectCue[] {
  if (cues.length === 0) return [];
  const delta = nextTimeSec - prevTimeSec;
  // Ignore backward seeks or huge jumps (> 0.6s) caused by manual scrubbing
  if (delta <= 0 || delta > 0.6) return [];

  return cues.filter((cue) => {
    if (prevTimeSec === 0 && cue.timestampSec === 0 && nextTimeSec > 0) {
      return true;
    }
    return cue.timestampSec > prevTimeSec && cue.timestampSec <= nextTimeSec;
  });
}

/**
 * Automated SFX builder used during AI clip extraction, manual range creation,
 * auto-captioning, and intensity changes.
 */
export function buildAutomatedSoundEffects(
  words: SubtitleWord[],
  clipDurationSec: number,
  options: {
    intensity?: EditIntensity;
    syncOffsetSec?: number;
    enabled?: boolean;
  } = {}
): SoundEffectCue[] {
  if (options.enabled === false || words.length === 0) return [];
  const maxCues = getAutoSfxMaxCuesForIntensity(options.intensity);
  const offset = options.syncOffsetSec ?? 0;
  const generated = autoGenerateKeyMomentSfx(words, clipDurationSec, maxCues);
  if (Math.abs(offset) < 0.005) return generated;
  return generated
    .map((cue) => ({
      ...cue,
      timestampSec: clampCueTime(cue.timestampSec + offset, clipDurationSec),
    }))
    .sort((a, b) => a.timestampSec - b.timestampSec);
}

/**
 * Keeps any caption-linked sound effect cues locked to their word's updated
 * start timestamp whenever word timings are adjusted in the Word-Sync Timeline
 * or snapped to audio.
 */
export function syncSoundEffectsToWords(
  cues: SoundEffectCue[],
  words: SubtitleWord[],
  clipDurationSec: number,
  syncOffsetSec = 0
): SoundEffectCue[] {
  if (cues.length === 0 || words.length === 0) return cues;
  const wordById = new Map(words.map((w) => [w.id, w]));
  let changed = false;

  const updated = cues.map((cue) => {
    if (!cue.wordId) return cue;
    const word = wordById.get(cue.wordId);
    if (!word) return cue;
    const nextTime = clampCueTime(word.start + syncOffsetSec, clipDurationSec);
    if (Math.abs(nextTime - cue.timestampSec) < 0.005 && cue.wordText === word.text) {
      return cue;
    }
    changed = true;
    return {
      ...cue,
      timestampSec: nextTime,
      wordText: word.text,
    };
  });

  if (!changed) return cues;
  return updated.sort((a, b) => a.timestampSec - b.timestampSec);
}

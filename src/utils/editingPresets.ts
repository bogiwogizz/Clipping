import type {
  AspectRatioMode,
  CaptionStyleId,
  ColorGrade,
  EditIntensity,
  EditingStylePreferenceId,
  FramingLayout,
  HighlightClip,
} from '../types';

export interface EditingStylePreset {
  id: EditingStylePreferenceId;
  label: string;
  shortLabel: string;
  tagline: string;
  referenceNote?: string;
  editIntensity: EditIntensity;
  captionStyle: CaptionStyleId;
  captionPositionY: number;
  captionWindowSize: number;
  aspectRatio: AspectRatioMode;
  framingLayout: FramingLayout;
  zoomLevel: number;
  showHookBanner: boolean;
  musicVolume: number;
  voiceBoost: boolean;
  colorGrade: ColorGrade;
}

export const EDITING_STYLE_PRESETS: ReadonlyArray<EditingStylePreset> = [
  {
    id: 'viral-sprint',
    label: 'Viral Sprint IRL',
    shortLabel: 'Viral Sprint',
    tagline:
      'Center-screen bold neon-glow captions, punch-in reaction zoom, and warm IRL contrast.',
    referenceNote: 'Inspired by @ViralSprint Shorts editing',
    editIntensity: 'Max',
    captionStyle: 'viral-sprint',
    captionPositionY: 50,
    captionWindowSize: 3,
    aspectRatio: '9:16',
    framingLayout: 'speaker-track',
    zoomLevel: 1.12,
    showHookBanner: false,
    musicVolume: 22,
    voiceBoost: true,
    colorGrade: {
      preset: 'Viral IRL',
      exposure: 4,
      contrast: 18,
      saturation: 16,
      temperature: 8,
      vignette: 24,
    },
  },
  {
    id: 'standard',
    label: 'Standard Studio',
    shortLabel: 'Standard',
    tagline:
      'Lower-third Bold Pop subtitles, opening hook banner, balanced pacing and natural color.',
    editIntensity: 'Bold',
    captionStyle: 'bold-pop',
    captionPositionY: 72,
    captionWindowSize: 4,
    aspectRatio: '9:16',
    framingLayout: 'speaker-track',
    zoomLevel: 1.05,
    showHookBanner: true,
    musicVolume: 20,
    voiceBoost: true,
    colorGrade: {
      preset: 'Natural',
      exposure: 0,
      contrast: 0,
      saturation: 0,
      temperature: 0,
      vignette: 0,
    },
  },
  {
    id: 'cinematic-doc',
    label: 'Cinematic Story',
    shortLabel: 'Cinematic',
    tagline:
      'Editorial typography, subtle motion cuts, moody film vignette, and uncluttered frame.',
    editIntensity: 'Subtle',
    captionStyle: 'cinematic',
    captionPositionY: 76,
    captionWindowSize: 4,
    aspectRatio: '9:16',
    framingLayout: 'speaker-track',
    zoomLevel: 1.06,
    showHookBanner: false,
    musicVolume: 28,
    voiceBoost: true,
    colorGrade: {
      preset: 'Cinematic',
      exposure: -4,
      contrast: 18,
      saturation: -10,
      temperature: 10,
      vignette: 34,
    },
  },
  {
    id: 'podcast-clean',
    label: 'Clean Podcast',
    shortLabel: 'Podcast',
    tagline:
      'High-legibility boxed captions, warm studio color, and steady speaker framing.',
    editIntensity: 'Subtle',
    captionStyle: 'podcast',
    captionPositionY: 74,
    captionWindowSize: 4,
    aspectRatio: '9:16',
    framingLayout: 'speaker-track',
    zoomLevel: 1.04,
    showHookBanner: true,
    musicVolume: 12,
    voiceBoost: true,
    colorGrade: {
      preset: 'Warm Studio',
      exposure: 6,
      contrast: 8,
      saturation: 12,
      temperature: 18,
      vignette: 14,
    },
  },
];

export const DEFAULT_EDITING_PRESET_ID: EditingStylePreferenceId = 'viral-sprint';

const PRESET_STORAGE_KEY = 'cutline_preferred_editing_preset_v1';

const PRESET_BY_ID = new Map<EditingStylePreferenceId, EditingStylePreset>(
  EDITING_STYLE_PRESETS.map((preset) => [preset.id, preset])
);

export function getEditingStylePreset(
  id: EditingStylePreferenceId | string | undefined
): EditingStylePreset {
  if (id && PRESET_BY_ID.has(id as EditingStylePreferenceId)) {
    return PRESET_BY_ID.get(id as EditingStylePreferenceId)!;
  }
  return PRESET_BY_ID.get(DEFAULT_EDITING_PRESET_ID)!;
}

export function loadPreferredEditingPresetId(): EditingStylePreferenceId {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return DEFAULT_EDITING_PRESET_ID;
    }
    const stored = window.localStorage.getItem(PRESET_STORAGE_KEY);
    if (stored && PRESET_BY_ID.has(stored as EditingStylePreferenceId)) {
      return stored as EditingStylePreferenceId;
    }
  } catch {
    // Ignore storage read errors in restricted sandboxes
  }
  return DEFAULT_EDITING_PRESET_ID;
}

export function savePreferredEditingPresetId(id: EditingStylePreferenceId): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(PRESET_STORAGE_KEY, id);
    }
  } catch {
    // Ignore storage write errors
  }
}

export function applyEditingPresetToClip(
  clip: HighlightClip,
  presetId: EditingStylePreferenceId
): HighlightClip {
  const preset = getEditingStylePreset(presetId);

  return {
    ...clip,
    editingPresetId: preset.id,
    editIntensity: preset.editIntensity,
    captionStyle: preset.captionStyle,
    captionFontFamily: undefined,
    captionPositionY: preset.captionPositionY,
    captionWindowSize: preset.captionWindowSize,
    aspectRatio: preset.aspectRatio,
    framingLayout: preset.framingLayout,
    zoomLevel: preset.zoomLevel,
    showHookBanner: preset.showHookBanner,
    musicVolume: preset.musicVolume,
    voiceBoost: preset.voiceBoost,
    colorGrade: { ...preset.colorGrade },
  };
}

const DRAMATIC_EMPHASIS_WORDS = new Set([
  'never',
  'stop',
  'shock',
  'shocked',
  'crazy',
  'insane',
  'broken',
  'blind',
  'surgery',
  'surgeries',
  'congenital',
  'hospital',
  'danger',
  'warning',
  'lost',
  'mistake',
  'wrong',
  'zero',
  'dead',
  'fail',
  'failed',
  'cry',
  'crying',
  'tears',
  'secret',
  'truth',
  'fired',
  'banned',
  'emergency',
  'urgent',
]);

export interface ViralSprintAccentStyle {
  color: string;
  textShadow: string;
}

/**
 * Picks the dynamic highlight color for the Viral Sprint caption style:
 * - Emotional / intense words pop in crimson glow (#FF3B30)
 * - Alternating upbeat action words pop in electric neon green (#39FF14) or crisp mint (#5EEAD4)
 */
export function getViralSprintWordAccent(
  wordText: string,
  wordIndex: number
): ViralSprintAccentStyle {
  const normalized = wordText.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (
    DRAMATIC_EMPHASIS_WORDS.has(normalized) ||
    wordText.includes('!') ||
    (normalized.length >= 10 && wordIndex % 2 === 1)
  ) {
    return {
      color: '#FF3B30',
      textShadow: '0 0 18px rgba(255,59,48,0.82), 0 3px 10px rgba(0,0,0,0.96)',
    };
  }
  if (wordIndex % 3 === 2) {
    return {
      color: '#5EEAD4',
      textShadow: '0 0 16px rgba(94,234,212,0.75), 0 3px 10px rgba(0,0,0,0.96)',
    };
  }
  return {
    color: '#39FF14',
    textShadow: '0 0 16px rgba(57,255,20,0.78), 0 3px 10px rgba(0,0,0,0.96)',
  };
}

export const STREAMER_SEAM_POP_COLORS = [
  '#FACC15', // yellow
  '#FB923C', // orange
  '#22D3EE', // cyan
  '#EC4899', // hot pink
  '#FFFFFF', // crisp white
] as const;

export function getStreamerSeamPopAccent(wordIndex: number): ViralSprintAccentStyle {
  const safeIndex = Math.abs(Math.trunc(wordIndex)) % STREAMER_SEAM_POP_COLORS.length;
  const color = STREAMER_SEAM_POP_COLORS[safeIndex];
  return {
    color,
    textShadow: `0 4px 12px rgba(0,0,0,0.98), 0 2px 3px rgba(0,0,0,1), 0 0 14px ${
      color === '#FFFFFF' ? 'rgba(255,255,255,0.4)' : `${color}77`
    }`,
  };
}

import type { CaptionAnimationId } from '../types';

export interface CaptionAnimationPreset {
  id: CaptionAnimationId;
  label: string;
  shortTag: string;
  description: string;
  /** CSS class applied to the active word span when triggered */
  activeWordClass: string;
  /** Optional CSS class applied to the phrase container when a new chunk enters */
  containerClass?: string;
  /** Whether words after the active word should stay hidden until spoken */
  progressiveReveal?: boolean;
  /** Preview CSS class used on the Studio selector card badge */
  cardDemoClass: string;
}

export const DEFAULT_CAPTION_ANIMATION_ID: CaptionAnimationId = 'none';

export const CAPTION_ANIMATION_PRESETS: CaptionAnimationPreset[] = [
  {
    id: 'none',
    label: 'Static',
    shortTag: 'Clean',
    description: 'Instant word highlight with no motion',
    activeWordClass: '',
    cardDemoClass: '',
  },
  {
    id: 'bouncy-pop',
    label: 'Bouncy Pop',
    shortTag: 'Spring',
    description: 'Elastic spring bounce on every spoken word',
    activeWordClass: 'cutline-anim-bouncy-pop',
    cardDemoClass: 'cutline-demo-bouncy-pop',
  },
  {
    id: 'typewriter',
    label: 'Typewriter',
    shortTag: 'Reveal',
    description: 'Words type onto screen progressively with a crisp caret',
    activeWordClass: 'cutline-anim-typewriter',
    progressiveReveal: true,
    cardDemoClass: 'cutline-demo-typewriter',
  },
  {
    id: 'word-glow',
    label: 'Word Glow',
    shortTag: 'Radiant',
    description: 'Luminous halo pulse radiating from the active word',
    activeWordClass: 'cutline-anim-word-glow',
    cardDemoClass: 'cutline-demo-word-glow',
  },
  {
    id: 'slide-up',
    label: 'Slide Up',
    shortTag: 'Glide',
    description: 'Smooth upward entrance as each word lands',
    activeWordClass: 'cutline-anim-slide-up',
    containerClass: 'cutline-anim-chunk-slide-up',
    cardDemoClass: 'cutline-demo-slide-up',
  },
  {
    id: 'karaoke-sweep',
    label: 'Karaoke Lift',
    shortTag: 'Fluid',
    description: 'Fluid vertical lift and gentle settle on beat',
    activeWordClass: 'cutline-anim-karaoke-sweep',
    cardDemoClass: 'cutline-demo-karaoke-sweep',
  },
  {
    id: 'punch-zoom',
    label: 'Punch Zoom',
    shortTag: 'Viral',
    description: 'High-impact viral slam zoom on spoken emphasis',
    activeWordClass: 'cutline-anim-punch-zoom',
    cardDemoClass: 'cutline-demo-punch-zoom',
  },
  {
    id: 'blur-reveal',
    label: 'Blur Reveal',
    shortTag: 'Cinema',
    description: 'Cinematic soft-focus sharpen as each word triggers',
    activeWordClass: 'cutline-anim-blur-reveal',
    cardDemoClass: 'cutline-demo-blur-reveal',
  },
];

const ANIMATION_PRESET_MAP = new Map<CaptionAnimationId, CaptionAnimationPreset>(
  CAPTION_ANIMATION_PRESETS.map((preset) => [preset.id, preset])
);

export function resolveCaptionAnimationId(
  animationId?: string | null
): CaptionAnimationId {
  if (animationId && ANIMATION_PRESET_MAP.has(animationId as CaptionAnimationId)) {
    return animationId as CaptionAnimationId;
  }
  return DEFAULT_CAPTION_ANIMATION_ID;
}

export function getCaptionAnimationPreset(
  animationId?: string | null
): CaptionAnimationPreset {
  const id = resolveCaptionAnimationId(animationId);
  return ANIMATION_PRESET_MAP.get(id) ?? CAPTION_ANIMATION_PRESETS[0];
}

export function getCaptionAnimationLabel(animationId?: string | null): string {
  return getCaptionAnimationPreset(animationId).label;
}

/**
 * Determines which words from the current subtitle window should be visible
 * for a given animation preset. For `typewriter`, words after the active word
 * remain hidden until their timestamp arrives.
 */
export function filterWordsForAnimation<T extends { id: string }>(
  words: T[],
  activeWordId: string | null,
  animationId?: string | null
): { visibleWords: T[]; activeIndex: number } {
  if (words.length === 0) {
    return { visibleWords: [], activeIndex: -1 };
  }
  const foundIdx =
    activeWordId !== null ? words.findIndex((w) => w.id === activeWordId) : 0;
  const activeIndex = foundIdx >= 0 ? foundIdx : 0;
  const preset = getCaptionAnimationPreset(animationId);

  if (preset.progressiveReveal) {
    return {
      visibleWords: words.slice(0, activeIndex + 1),
      activeIndex,
    };
  }

  return {
    visibleWords: words,
    activeIndex,
  };
}

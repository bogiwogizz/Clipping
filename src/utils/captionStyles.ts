import type { CSSProperties } from 'react';
import {
  CAPTION_FONT_OPTIONS,
  CAPTION_STYLE_PRESETS,
  type CaptionFontOption,
  type CaptionStyleCategory,
  type CaptionStylePreset,
} from '../data/captionStylesData';

export {
  CAPTION_FONT_OPTIONS,
  CAPTION_STYLE_PRESETS,
  type CaptionFontOption,
  type CaptionStyleCategory,
  type CaptionStylePreset,
};

export const CAPTION_STYLE_CATEGORIES: ReadonlyArray<'All' | CaptionStyleCategory> = [
  'All',
  'Trending',
  'Viral',
  'Dynamic',
  'Bold',
  'Clean',
  'Elegant',
  'Aesthetic',
  'Cinematic',
  'Creative',
  'Fun',
  'Luxury',
  'Minimal',
];

const PRESET_BY_ID = new Map<string, CaptionStylePreset>(
  CAPTION_STYLE_PRESETS.map((preset) => [preset.id, preset])
);

const FONT_BY_ID = new Map<string, CaptionFontOption>(
  CAPTION_FONT_OPTIONS.map((font) => [font.id.toLowerCase(), font])
);

export function getCaptionStylePreset(styleId: string | undefined): CaptionStylePreset {
  if (styleId && PRESET_BY_ID.has(styleId)) {
    return PRESET_BY_ID.get(styleId)!;
  }
  return PRESET_BY_ID.get('bold-pop') ?? CAPTION_STYLE_PRESETS[0];
}

export function getCaptionFontStack(fontFamily: string | undefined): string {
  if (!fontFamily) return '"Plus Jakarta Sans", sans-serif';
  const match = FONT_BY_ID.get(fontFamily.trim().toLowerCase());
  if (match) return match.stack;
  return `"${fontFamily.replace(/"/g, '')}", sans-serif`;
}

export function getCaptionStyleLabel(styleId: string | undefined): string {
  return getCaptionStylePreset(styleId).label;
}

export function filterCaptionStyles(
  query: string,
  category: 'All' | CaptionStyleCategory
): CaptionStylePreset[] {
  const q = query.trim().toLowerCase();
  return CAPTION_STYLE_PRESETS.filter((preset) => {
    if (category !== 'All' && preset.category !== category) {
      return false;
    }
    if (!q) return true;
    return (
      preset.label.toLowerCase().includes(q) ||
      preset.description.toLowerCase().includes(q) ||
      preset.category.toLowerCase().includes(q) ||
      preset.base.fontFamily.toLowerCase().includes(q) ||
      (preset.active.fontFamily ?? '').toLowerCase().includes(q)
    );
  });
}

export function groupCaptionStylesByCategory(): Array<{
  category: CaptionStyleCategory;
  presets: CaptionStylePreset[];
}> {
  const groups = new Map<CaptionStyleCategory, CaptionStylePreset[]>();
  for (const preset of CAPTION_STYLE_PRESETS) {
    const existing = groups.get(preset.category);
    if (existing) {
      existing.push(preset);
    } else {
      groups.set(preset.category, [preset]);
    }
  }
  return CAPTION_STYLE_CATEGORIES.filter(
    (c): c is CaptionStyleCategory => c !== 'All' && groups.has(c)
  ).map((category) => ({
    category,
    presets: groups.get(category) ?? [],
  }));
}

export interface ResolvedCaptionRenderStyles {
  preset: CaptionStylePreset;
  containerStyle: CSSProperties;
  paragraphStyle: CSSProperties;
  inactiveWordStyle: CSSProperties;
  activeWordStyle: CSSProperties;
}

export function resolveCaptionRenderStyles(
  styleId: string | undefined,
  customFontFamily: string | undefined,
  mode: 'card' | 'preview' | 'fullscreen'
): ResolvedCaptionRenderStyles {
  const preset = getCaptionStylePreset(styleId);
  const customFont = customFontFamily?.trim() || undefined;
  const baseFontStack = getCaptionFontStack(customFont ?? preset.base.fontFamily);
  const activeFontStack = customFont
    ? getCaptionFontStack(customFont)
    : preset.active.fontFamily
      ? getCaptionFontStack(preset.active.fontFamily)
      : undefined;

  const baseFontSizePx = mode === 'card' ? 13 : mode === 'fullscreen' ? 28 : 17;
  const strokeWidthPx = mode === 'card' ? 0.65 : mode === 'fullscreen' ? 1.5 : 1;

  const normalizeStroke = (stroke: string | undefined): string | undefined => {
    if (!stroke) return undefined;
    return stroke.replace(/^\d+(?:\.\d+)?px/, `${strokeWidthPx}px`);
  };

  const containerStyle: CSSProperties = preset.containerBg
    ? {
        backgroundColor: preset.containerBg,
        borderRadius: mode === 'fullscreen' ? '12px' : mode === 'card' ? '6px' : '8px',
        padding:
          mode === 'fullscreen'
            ? '8px 16px'
            : mode === 'card'
              ? '3px 8px'
              : '5px 11px',
      }
    : {};

  const paragraphStyle: CSSProperties = {
    fontFamily: baseFontStack,
    fontWeight: preset.base.fontWeight,
    fontStyle: preset.base.fontStyle ?? 'normal',
    letterSpacing: preset.base.letterSpacing,
    lineHeight: preset.base.lineHeight ?? 1.18,
    textTransform: preset.base.textTransform ?? 'none',
    color: preset.base.color ?? '#ffffff',
    textShadow: preset.base.textShadow,
    WebkitTextStroke: normalizeStroke(preset.base.textStroke),
    ...(preset.base.textStroke ? { paintOrder: 'stroke fill' as const } : {}),
    fontSize: `${baseFontSizePx}px`,
  };

  const inactiveWordStyle: CSSProperties = {
    display: 'inline-block',
    transition: 'transform 100ms ease, color 100ms ease, background-color 100ms ease',
  };

  const activeWordStyle: CSSProperties = {
    display: 'inline-block',
    transition: 'transform 100ms ease, color 100ms ease, background-color 100ms ease',
    ...(activeFontStack ? { fontFamily: activeFontStack } : {}),
    ...(preset.active.fontWeight ? { fontWeight: preset.active.fontWeight } : {}),
    ...(preset.active.fontStyle ? { fontStyle: preset.active.fontStyle } : {}),
    ...(preset.active.color ? { color: preset.active.color } : {}),
    ...(preset.active.background
      ? {
          backgroundColor: preset.active.background,
          borderRadius: preset.active.borderRadius ?? '0.24em',
          padding: preset.active.padding ?? '0.02em 0.18em',
          WebkitTextStroke: '0px transparent',
          textShadow: 'none',
        }
      : {}),
    ...(preset.active.backgroundImage
      ? {
          backgroundImage: preset.active.backgroundImage,
          WebkitBackgroundClip: 'text',
          backgroundClip: 'text',
          WebkitTextFillColor: 'transparent',
          textShadow: 'none',
          WebkitTextStroke: '0px transparent',
          filter: preset.active.filter ?? 'drop-shadow(0 2px 3px rgba(0,0,0,0.55))',
        }
      : {}),
    ...(preset.active.textDecoration
      ? {
          textDecoration: preset.active.textDecoration,
          textDecorationThickness: '0.1em',
          textUnderlineOffset: '0.14em',
        }
      : {}),
    ...(preset.active.textShadow ? { textShadow: preset.active.textShadow } : {}),
    ...(preset.active.scale
      ? {
          transform: `scale(${preset.active.scale})`,
          marginLeft: '0.1em',
          marginRight: '0.1em',
        }
      : preset.active.fontStyle === 'italic'
        ? {
            marginLeft: '0.06em',
            marginRight: '0.08em',
          }
        : {}),
  };

  return {
    preset,
    containerStyle,
    paragraphStyle,
    inactiveWordStyle,
    activeWordStyle,
  };
}

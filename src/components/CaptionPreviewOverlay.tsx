import React, { useMemo } from 'react';
import type { CaptionAnimationId, SubtitleWord } from '../types';
import {
  filterWordsForAnimation,
  getCaptionAnimationPreset,
} from '../utils/captionAnimations';
import {
  resolveCaptionRenderStyles,
  type CaptionStylePreset,
} from '../utils/captionStyles';
import { getViralSprintWordAccent } from '../utils/editingPresets';

interface CaptionPreviewOverlayProps {
  words: SubtitleWord[];
  activeWordId: string | null;
  styleId: string;
  animationId?: CaptionAnimationId;
  animationPreviewNonce?: number;
  customFontFamily?: string;
  positionY: number;
  mode: 'preview' | 'fullscreen';
  testId?: string;
}

export const CaptionPreviewOverlay: React.FC<CaptionPreviewOverlayProps> = React.memo(
  ({
    words,
    activeWordId,
    styleId,
    animationId,
    animationPreviewNonce = 0,
    customFontFamily,
    positionY,
    mode,
    testId,
  }) => {
    const resolved = useMemo(
      () => resolveCaptionRenderStyles(styleId, customFontFamily, mode),
      [styleId, customFontFamily, mode]
    );

    const animationPreset = useMemo(
      () => getCaptionAnimationPreset(animationId),
      [animationId]
    );

    const { visibleWords, activeIndex } = useMemo(
      () => filterWordsForAnimation(words, activeWordId, animationPreset.id),
      [words, activeWordId, animationPreset.id]
    );

    if (visibleWords.length === 0) return null;

    const isViralSprint = resolved.preset.id === 'viral-sprint';
    const chunkKey = `${words[0]?.id ?? 'chunk'}-${animationPreset.id}-${animationPreviewNonce}`;
    const safePosY = Number.isFinite(positionY) ? Math.max(8, Math.min(92, positionY)) : 72;

    return (
      <div
        data-testid={testId}
        data-caption-style={resolved.preset.id}
        data-caption-animation={animationPreset.id}
        data-caption-font={customFontFamily || resolved.preset.base.fontFamily}
        className={`pointer-events-none absolute flex justify-center text-center ${
          mode === 'fullscreen' ? 'inset-x-6' : 'inset-x-3'
        }`}
        style={{ top: `${safePosY}%`, transform: 'translateY(-50%)' }}
      >
        <p
          key={animationPreset.containerClass ? chunkKey : 'static-chunk'}
          className={`flex flex-wrap items-center justify-center ${
            mode === 'fullscreen' ? 'gap-x-2 gap-y-1' : 'gap-x-1.5 gap-y-0.5'
          } ${animationPreset.containerClass ?? ''}`}
          style={{
            ...resolved.containerStyle,
            ...resolved.paragraphStyle,
          }}
        >
          {visibleWords.map((word, index) => {
            const isActive = index === activeIndex;
            const activeStyle =
              isActive && isViralSprint
                ? {
                    ...resolved.activeWordStyle,
                    ...getViralSprintWordAccent(word.text, index),
                  }
                : isActive
                  ? resolved.activeWordStyle
                  : resolved.inactiveWordStyle;

            const wordKey = isActive
              ? `${word.id}-active-${animationPreset.id}-${animationPreviewNonce}`
              : word.id;

            return (
              <span
                key={wordKey}
                data-active-word={isActive ? 'true' : 'false'}
                className={isActive ? animationPreset.activeWordClass : undefined}
                style={activeStyle}
              >
                {word.text}
              </span>
            );
          })}
        </p>
      </div>
    );
  }
);

CaptionPreviewOverlay.displayName = 'CaptionPreviewOverlay';

interface CaptionStyleCardPreviewProps {
  preset: CaptionStylePreset;
}

export const CaptionStyleCardPreview: React.FC<CaptionStyleCardPreviewProps> = React.memo(
  ({ preset }) => {
    const resolved = useMemo(
      () => resolveCaptionRenderStyles(preset.id, undefined, 'card'),
      [preset.id]
    );
    const sampleWords = useMemo(() => preset.sample.split(/\s+/).filter(Boolean), [preset.sample]);
    const highlightIdx = Math.min(preset.activeIndex, Math.max(0, sampleWords.length - 1));

    return (
      <div
        className="flex h-[54px] w-full items-center justify-center overflow-hidden rounded-md px-2 text-center"
        style={{ backgroundColor: preset.previewBg ?? '#17171A' }}
      >
        <p
          className="flex flex-wrap items-center justify-center gap-x-1.5 gap-y-0.5 max-w-full overflow-hidden"
          style={{
            ...resolved.containerStyle,
            ...resolved.paragraphStyle,
          }}
        >
          {sampleWords.map((word, idx) => (
            <span
              key={`${preset.id}-${idx}`}
              style={idx === highlightIdx ? resolved.activeWordStyle : resolved.inactiveWordStyle}
            >
              {word}
            </span>
          ))}
        </p>
      </div>
    );
  }
);

CaptionStyleCardPreview.displayName = 'CaptionStyleCardPreview';

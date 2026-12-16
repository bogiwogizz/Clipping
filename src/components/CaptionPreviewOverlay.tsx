import React, { useMemo } from 'react';
import type { CaptionAnimationId, SplitScreenConfig, SubtitleWord } from '../types';
import {
  filterWordsForAnimation,
  getCaptionAnimationPreset,
} from '../utils/captionAnimations';
import {
  resolveCaptionRenderStyles,
  type CaptionStylePreset,
} from '../utils/captionStyles';
import {
  getStreamerSeamPopAccent,
  getViralSprintWordAccent,
} from '../utils/editingPresets';
import { getSplitScreenSeamPercent } from '../utils/splitScreenEngine';

interface CaptionPreviewOverlayProps {
  words: SubtitleWord[];
  activeWordId: string | null;
  styleId: string;
  animationId?: CaptionAnimationId;
  animationPreviewNonce?: number;
  customFontFamily?: string;
  positionY: number;
  mode: 'preview' | 'fullscreen';
  splitScreen?: SplitScreenConfig | null;
  isSplitScreen?: boolean;
  testId?: string;
}

function deriveWordColorCycleIndex(word: SubtitleWord, fallbackIndex: number): number {
  const match = /(\d+)$/.exec(word.id);
  if (match) return Number(match[1]);
  let hash = fallbackIndex;
  for (let i = 0; i < word.text.length; i += 1) {
    hash += word.text.charCodeAt(i);
  }
  return hash;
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
    splitScreen,
    isSplitScreen,
    testId,
  }) => {
    const resolved = useMemo(
      () => resolveCaptionRenderStyles(styleId, customFontFamily, mode),
      [styleId, customFontFamily, mode]
    );

    const isStreamerSeamPop = resolved.preset.id === 'streamer-seam-pop';
    const effectiveAnimationId: CaptionAnimationId | undefined =
      isStreamerSeamPop && (!animationId || animationId === 'none')
        ? 'bouncy-pop'
        : animationId;

    const animationPreset = useMemo(
      () => getCaptionAnimationPreset(effectiveAnimationId),
      [effectiveAnimationId]
    );

    const { visibleWords, activeIndex } = useMemo(() => {
      if (isStreamerSeamPop && words.length > 0) {
        const idx =
          activeWordId !== null ? words.findIndex((w) => w.id === activeWordId) : 0;
        const picked = words[idx >= 0 ? idx : 0];
        return { visibleWords: [picked], activeIndex: 0 };
      }
      return filterWordsForAnimation(words, activeWordId, animationPreset.id);
    }, [isStreamerSeamPop, words, activeWordId, animationPreset.id]);

    if (visibleWords.length === 0) return null;

    const isViralSprint = resolved.preset.id === 'viral-sprint';
    const chunkKey = `${words[0]?.id ?? 'chunk'}-${animationPreset.id}-${animationPreviewNonce}`;
    const seamAnchorY = isStreamerSeamPop
      ? isSplitScreen && splitScreen
        ? getSplitScreenSeamPercent(splitScreen)
        : 50
      : positionY;
    const safePosY = Number.isFinite(seamAnchorY) ? Math.max(8, Math.min(92, seamAnchorY)) : 72;

    const seamParagraphStyle = isStreamerSeamPop
      ? {
          ...resolved.paragraphStyle,
          fontSize: mode === 'fullscreen' ? '36px' : '22px',
          WebkitTextStroke: mode === 'fullscreen' ? '3.5px #000000' : '2.2px #000000',
          paintOrder: 'stroke fill' as const,
        }
      : resolved.paragraphStyle;

    return (
      <div
        data-testid={testId}
        data-caption-style={resolved.preset.id}
        data-caption-animation={animationPreset.id}
        data-caption-font={customFontFamily || resolved.preset.base.fontFamily}
        data-caption-pos-y={safePosY}
        className={`pointer-events-none absolute z-10 flex justify-center text-center ${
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
            ...seamParagraphStyle,
          }}
        >
          {visibleWords.map((word, index) => {
            const isActive = index === activeIndex;
            const activeStyle =
              isActive && isStreamerSeamPop
                ? {
                    ...resolved.activeWordStyle,
                    ...getStreamerSeamPopAccent(deriveWordColorCycleIndex(word, index)),
                    WebkitTextStroke:
                      mode === 'fullscreen' ? '3.5px #000000' : '2.2px #000000',
                    paintOrder: 'stroke fill' as const,
                  }
                : isActive && isViralSprint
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

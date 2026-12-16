import { memo, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRightFromLine,
  ChevronLeft,
  ChevronRight,
  Crosshair,
  Magnet,
  Play,
  Redo2,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { HighlightClip, SubtitleWord } from '../types';
import { extractSpeechEnvelopeFromObjectUrl } from '../utils/audioExtractor';
import { formatTimecode } from '../utils/clipEngine';
import { getSoundEffectPreset } from '../utils/soundEffectsEngine';
import {
  moveWordBlock,
  nudgeWordTiming,
  resizeWordEdge,
  snapWordEdgeToPlayhead,
  WORD_SYNC_SNAP_STEP_SEC,
} from '../utils/wordSyncEngine';

interface WordSyncTimelineProps {
  clip: HighlightClip;
  currentTime: number;
  activeWordId: string | null;
  captionSyncOffsetSec: number;
  canUndo: boolean;
  canRedo: boolean;
  onSeek: (timeSec: number) => void;
  onUndo: () => void;
  onRedo: () => void;
  onWordEditStart: () => void;
  onUpdateWordsLive: (nextWords: SubtitleWord[]) => void;
  onCommitWords: (nextWords: SubtitleWord[]) => void;
  onBakeSyncOffset?: () => void;
}

const ZOOM_LEVELS = [1, 1.5, 2, 3, 4] as const;
const BASE_PX_PER_SEC = 115;

type DragOperation =
  | { type: 'scrub' }
  | {
      type: 'move';
      wordId: string;
      initialStartSec: number;
      pointerOriginSec: number;
      moved: boolean;
      snapshotPushed: boolean;
    }
  | {
      type: 'resize';
      wordId: string;
      edge: 'start' | 'end';
      snapshotPushed: boolean;
    };

function buildFallbackCadenceBars(words: SubtitleWord[], durationSec: number, barCount: number): number[] {
  const safeDur = Math.max(1, durationSec);
  const bars = new Array<number>(barCount).fill(0.14);
  for (let i = 0; i < barCount; i += 1) {
    const t = ((i + 0.5) / barCount) * safeDur;
    const hit = words.find((w) => t >= w.start && t <= w.end);
    if (hit) {
      const progress = (t - hit.start) / Math.max(0.06, hit.end - hit.start);
      const arch = Math.sin(progress * Math.PI);
      const charWeight = Math.min(1, 0.45 + hit.text.length * 0.06);
      bars[i] = Math.min(0.95, 0.32 + arch * 0.55 * charWeight);
    } else {
      const subtle = 0.08 + (Math.sin(i * 1.7) * 0.5 + 0.5) * 0.08;
      bars[i] = subtle;
    }
  }
  return bars;
}

export const WordSyncTimeline = memo(function WordSyncTimeline({
  clip,
  currentTime,
  activeWordId,
  captionSyncOffsetSec,
  canUndo,
  canRedo,
  onSeek,
  onUndo,
  onRedo,
  onWordEditStart,
  onUpdateWordsLive,
  onCommitWords,
  onBakeSyncOffset,
}: WordSyncTimelineProps) {
  const [zoomIndex, setZoomIndex] = useState<number>(1); // Default 2x for crisp word readability
  const [rippleFollowing, setRippleFollowing] = useState<boolean>(true);
  const [snapEnabled, setSnapEnabled] = useState<boolean>(true);
  const [selectedWordId, setSelectedWordId] = useState<string | null>(
    () => clip.words[0]?.id ?? null
  );
  const [waveformBars, setWaveformBars] = useState<number[] | null>(null);
  const [waveformIsRealAudio, setWaveformIsRealAudio] = useState<boolean>(false);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const lanesRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<DragOperation | null>(null);
  const latestWordsRef = useRef<SubtitleWord[]>(clip.words);
  latestWordsRef.current = clip.words;

  const zoom = ZOOM_LEVELS[zoomIndex];
  const totalDuration = Math.max(1, clip.durationSec);
  const pxPerSec = BASE_PX_PER_SEC * zoom;
  const trackWidthPx = Math.max(640, Math.round(totalDuration * pxPerSec));
  const effectivePlayheadSec = Math.max(
    0,
    Math.min(totalDuration, currentTime - captionSyncOffsetSec)
  );

  // Keep a valid selected word whenever clip changes
  useEffect(() => {
    if (clip.words.length === 0) {
      setSelectedWordId(null);
      return;
    }
    const exists = clip.words.some((w) => w.id === selectedWordId);
    if (!exists) {
      setSelectedWordId(clip.words[0].id);
    }
  }, [clip.id, clip.words, selectedWordId]);

  // Load real PCM RMS waveform for uploaded clips when available
  useEffect(() => {
    let cancelled = false;
    if (!clip.videoObjectUrl) {
      setWaveformBars(null);
      setWaveformIsRealAudio(false);
      return;
    }
    extractSpeechEnvelopeFromObjectUrl(clip.videoObjectUrl, {
      startSec: clip.sourceStartSec,
      endSec: clip.sourceEndSec,
      frameDurationSec: 0.05,
    }).then((result) => {
      if (cancelled) return;
      if (result && result.envelope.length >= 8) {
        const targetBars = 140;
        const sampled: number[] = [];
        const src = result.envelope;
        const maxVal = Math.max(0.05, ...src);
        for (let i = 0; i < targetBars; i += 1) {
          const startIdx = Math.floor((i / targetBars) * src.length);
          const endIdx = Math.max(startIdx + 1, Math.floor(((i + 1) / targetBars) * src.length));
          let peak = 0;
          for (let j = startIdx; j < endIdx && j < src.length; j += 1) {
            if (src[j] > peak) peak = src[j];
          }
          sampled.push(Math.max(0.08, Math.min(1, peak / maxVal)));
        }
        setWaveformBars(sampled);
        setWaveformIsRealAudio(true);
      } else {
        setWaveformBars(null);
        setWaveformIsRealAudio(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [clip.videoObjectUrl, clip.sourceStartSec, clip.sourceEndSec]);

  const displayWaveform = useMemo(() => {
    if (waveformBars && waveformBars.length > 0) return waveformBars;
    return buildFallbackCadenceBars(clip.words, totalDuration, 120);
  }, [waveformBars, clip.words, totalDuration]);

  const selectedIndex = useMemo(
    () => clip.words.findIndex((w) => w.id === selectedWordId),
    [clip.words, selectedWordId]
  );
  const selectedWord = selectedIndex >= 0 ? clip.words[selectedIndex] : null;

  // Dynamic ruler tick interval based on pixels-per-second zoom scale
  const rulerTicks = useMemo(() => {
    let step = 1;
    if (pxPerSec >= 240) step = 0.25;
    else if (pxPerSec >= 130) step = 0.5;
    else step = 1;

    const ticks: number[] = [];
    for (let t = 0; t <= totalDuration + 0.001; t += step) {
      ticks.push(Math.round(t * 100) / 100);
    }
    return ticks;
  }, [totalDuration, pxPerSec]);

  // Smoothly scroll horizontally when the selected word falls outside the visible viewport
  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container || !selectedWord) return;
    const wordCenterPx = ((selectedWord.start + selectedWord.end) / 2 / totalDuration) * trackWidthPx;
    const viewLeft = container.scrollLeft;
    const viewWidth = container.clientWidth;
    const margin = Math.min(96, viewWidth * 0.2);
    if (wordCenterPx < viewLeft + margin || wordCenterPx > viewLeft + viewWidth - margin) {
      container.scrollTo({
        left: Math.max(0, wordCenterPx - viewWidth * 0.38),
        behavior: 'smooth',
      });
    }
  }, [selectedWord?.id, totalDuration, trackWidthPx]);

  const clientXToTimeSec = (clientX: number): number => {
    const rect = lanesRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return 0;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    return ratio * totalDuration;
  };

  // Global pointer listeners for drag / resize / scrub
  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      const op = dragRef.current;
      if (!op) return;
      const pointerSec = clientXToTimeSec(e.clientX);
      const snapStepSec = snapEnabled ? WORD_SYNC_SNAP_STEP_SEC : undefined;

      if (op.type === 'scrub') {
        onSeek(Math.max(0, Math.min(totalDuration, pointerSec + captionSyncOffsetSec)));
        return;
      }

      if (op.type === 'move') {
        const delta = pointerSec - op.pointerOriginSec;
        if (!op.moved && Math.abs(delta) < 0.015) return;
        op.moved = true;
        if (!op.snapshotPushed) {
          onWordEditStart();
          op.snapshotPushed = true;
        }
        const nextWords = moveWordBlock(
          latestWordsRef.current,
          op.wordId,
          op.initialStartSec + delta,
          totalDuration,
          { rippleFollowing, snapStepSec }
        );
        if (nextWords !== latestWordsRef.current) {
          onUpdateWordsLive(nextWords);
        }
        return;
      }

      if (op.type === 'resize') {
        if (!op.snapshotPushed) {
          onWordEditStart();
          op.snapshotPushed = true;
        }
        const nextWords = resizeWordEdge(
          latestWordsRef.current,
          op.wordId,
          op.edge,
          pointerSec,
          totalDuration,
          { snapStepSec }
        );
        if (nextWords !== latestWordsRef.current) {
          onUpdateWordsLive(nextWords);
        }
      }
    };

    const handlePointerUp = () => {
      dragRef.current = null;
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
  }, [
    captionSyncOffsetSec,
    onSeek,
    onUpdateWordsLive,
    onWordEditStart,
    rippleFollowing,
    snapEnabled,
    totalDuration,
  ]);

  const handleNudgeSelected = (deltaSec: number) => {
    if (!selectedWord) return;
    const nextWords = nudgeWordTiming(clip.words, selectedWord.id, deltaSec, totalDuration, {
      rippleFollowing,
    });
    if (nextWords !== clip.words) {
      onCommitWords(nextWords);
    }
  };

  const handleSnapSelectedToPlayhead = (edge: 'start' | 'end') => {
    if (!selectedWord) return;
    const nextWords = snapWordEdgeToPlayhead(
      clip.words,
      selectedWord.id,
      edge,
      effectivePlayheadSec,
      totalDuration,
      { rippleFollowing }
    );
    if (nextWords !== clip.words) {
      onCommitWords(nextWords);
    }
  };

  const handleNumericEdgeChange = (edge: 'start' | 'end', rawVal: string) => {
    if (!selectedWord) return;
    const parsed = Number(rawVal);
    if (!Number.isFinite(parsed)) return;
    const nextWords = resizeWordEdge(clip.words, selectedWord.id, edge, parsed, totalDuration);
    if (nextWords !== clip.words) {
      onCommitWords(nextWords);
    }
  };

  const handleSelectAdjacent = (direction: -1 | 1) => {
    if (clip.words.length === 0) return;
    const baseIdx = selectedIndex >= 0 ? selectedIndex : 0;
    const nextIdx = Math.max(0, Math.min(clip.words.length - 1, baseIdx + direction));
    const nextWord = clip.words[nextIdx];
    if (nextWord) {
      setSelectedWordId(nextWord.id);
      onSeek(Math.max(0, Math.min(totalDuration, nextWord.start + captionSyncOffsetSec)));
    }
  };

  const playheadPct = Math.max(0, Math.min(100, (effectivePlayheadSec / totalDuration) * 100));

  return (
    <div
      data-testid="word-sync-timeline"
      className="border-t border-[#E6E3DD] bg-white select-none"
    >
      {/* Top Precision Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EFECE7] bg-[#FAF9F7] px-3 py-1.5">
        <div className="flex items-center gap-2.5">
          <span className="font-mono text-[11px] font-semibold tabular-nums text-[#141413]">
            {formatTimecode(currentTime, true)}
            <span className="text-[#8C877F] font-normal">
              {' '}
              / {formatTimecode(totalDuration, true)}
            </span>
          </span>
          <span className="h-3.5 w-px bg-[#E6E3DD]" aria-hidden="true" />
          <span className="text-[11px] font-medium text-[#6B6862] tabular-nums">
            {clip.words.length} {clip.words.length === 1 ? 'word' : 'words'}
          </span>
          {Math.abs(captionSyncOffsetSec) >= 0.05 && (
            <div className="flex items-center gap-1.5 text-[11px] text-[#9A3412]">
              <span className="font-mono">
                Offset {captionSyncOffsetSec > 0 ? '+' : ''}
                {captionSyncOffsetSec.toFixed(1)}s
              </span>
              {onBakeSyncOffset && (
                <button
                  type="button"
                  onClick={onBakeSyncOffset}
                  className="rounded border border-[#FDBA74] bg-[#FFF7ED] px-1.5 py-0.5 text-[10px] font-medium text-[#C2410C] hover:bg-[#FFEDD5] transition-colors"
                >
                  Apply to words
                </button>
              )}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            aria-pressed={rippleFollowing}
            onClick={() => setRippleFollowing((prev) => !prev)}
            title="When enabled, moving or nudging a word shifts all following words together"
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
              rippleFollowing
                ? 'border-[#141413] bg-[#141413] text-white'
                : 'border-[#E6E3DD] bg-white text-[#6B6862] hover:text-[#141413]'
            }`}
          >
            <ArrowRightFromLine className="h-3 w-3" aria-hidden="true" />
            <span>Ripple following</span>
          </button>

          <button
            type="button"
            aria-pressed={snapEnabled}
            onClick={() => setSnapEnabled((prev) => !prev)}
            title="Snap drags to 0.05s increments"
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
              snapEnabled
                ? 'border-[#EA580C]/40 bg-[#FFF7ED] text-[#C2410C]'
                : 'border-[#E6E3DD] bg-white text-[#6B6862] hover:text-[#141413]'
            }`}
          >
            <Magnet className="h-3 w-3" aria-hidden="true" />
            <span>Snap 0.05s</span>
          </button>

          <div className="flex items-center rounded-md border border-[#E6E3DD] bg-white">
            <button
              type="button"
              onClick={() => setZoomIndex((idx) => Math.max(0, idx - 1))}
              disabled={zoomIndex === 0}
              aria-label="Zoom out word timeline"
              className="inline-flex h-6 w-6 items-center justify-center text-[#6B6862] hover:text-[#141413] disabled:opacity-35"
            >
              <ZoomOut className="h-3 w-3" aria-hidden="true" />
            </button>
            <span className="px-1.5 font-mono text-[10px] font-medium tabular-nums text-[#141413]">
              {zoom}×
            </span>
            <button
              type="button"
              onClick={() => setZoomIndex((idx) => Math.min(ZOOM_LEVELS.length - 1, idx + 1))}
              disabled={zoomIndex === ZOOM_LEVELS.length - 1}
              aria-label="Zoom in word timeline"
              className="inline-flex h-6 w-6 items-center justify-center text-[#6B6862] hover:text-[#141413] disabled:opacity-35"
            >
              <ZoomIn className="h-3 w-3" aria-hidden="true" />
            </button>
          </div>

          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={onUndo}
              disabled={!canUndo}
              aria-label="Undo word timing edit"
              title="Undo"
              className="inline-flex h-6 w-6 items-center justify-center rounded border border-[#E6E3DD] bg-white text-[#141413] hover:bg-[#FAF9F7] disabled:opacity-35"
            >
              <Undo2 className="h-3 w-3" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onRedo}
              disabled={!canRedo}
              aria-label="Redo word timing edit"
              title="Redo"
              className="inline-flex h-6 w-6 items-center justify-center rounded border border-[#E6E3DD] bg-white text-[#141413] hover:bg-[#FAF9F7] disabled:opacity-35"
            >
              <Redo2 className="h-3 w-3" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      {/* Empty State if Clip Has No Captions */}
      {clip.words.length === 0 ? (
        <div className="px-4 py-7 text-center text-xs text-[#6B6862]">
          No timed caption words on this clip yet. Generate auto-captions in the Captions tab to
          fine-tune word sync here.
        </div>
      ) : (
        <>
          {/* Zoomable Horizontal Timeline Deck */}
          <div className="flex">
            {/* Fixed Track Headers */}
            <div className="w-[74px] shrink-0 border-r border-[#E6E3DD] bg-[#FAF9F7]">
              <div className="h-6 border-b border-[#EFECE7] px-2 flex items-center">
                <span className="font-mono text-[9px] font-semibold uppercase tracking-wider text-[#8C877F]">
                  Time
                </span>
              </div>
              <div className="h-14 border-b border-[#EFECE7] px-2 flex flex-col justify-center">
                <span className="font-mono text-[10px] font-bold text-[#141413]">T1</span>
                <span className="text-[10px] text-[#6B6862] leading-tight">Words</span>
              </div>
              <div className="h-10 px-2 flex flex-col justify-center">
                <span className="font-mono text-[10px] font-bold text-[#141413]">A1</span>
                <span className="text-[10px] text-[#6B6862] leading-tight">
                  {waveformIsRealAudio ? 'Audio' : 'Cadence'}
                </span>
              </div>
            </div>

            {/* Scrollable Track Area */}
            <div
              ref={scrollContainerRef}
              className="flex-1 overflow-x-auto overflow-y-hidden bg-white"
            >
              <div
                ref={lanesRef}
                data-testid="word-sync-canvas"
                className="relative"
                style={{ width: `${trackWidthPx}px` }}
              >
                {/* Scrubbable Time Ruler */}
                <div
                  role="slider"
                  aria-label="Word-sync timeline playhead scrubber"
                  aria-valuemin={0}
                  aria-valuemax={totalDuration}
                  aria-valuenow={Math.round(effectivePlayheadSec * 100) / 100}
                  tabIndex={0}
                  onPointerDown={(e) => {
                    e.preventDefault();
                    dragRef.current = { type: 'scrub' };
                    const clickedSec = clientXToTimeSec(e.clientX);
                    onSeek(Math.max(0, Math.min(totalDuration, clickedSec + captionSyncOffsetSec)));
                  }}
                  className="relative h-6 border-b border-[#EFECE7] bg-[#FAF9F7] cursor-ew-resize"
                >
                  {rulerTicks.map((tick) => {
                    const leftPct = (tick / totalDuration) * 100;
                    return (
                      <div
                        key={tick}
                        className="pointer-events-none absolute top-0 bottom-0 flex flex-col justify-between"
                        style={{ left: `${leftPct}%` }}
                      >
                        <span className="pl-1 pt-0.5 font-mono text-[9px] tabular-nums text-[#8C877F]">
                          {tick.toFixed(tick % 1 === 0 ? 0 : 1)}s
                        </span>
                        <span className="h-1.5 w-px bg-[#D6D2C9]" />
                      </div>
                    );
                  })}
                </div>

                {/* T1 Draggable Word Blocks Track */}
                <div
                  className="relative h-14 border-b border-[#EFECE7] bg-[#FCFBFA]"
                  onPointerDown={(e) => {
                    if (e.target === e.currentTarget) {
                      const clickedSec = clientXToTimeSec(e.clientX);
                      onSeek(
                        Math.max(0, Math.min(totalDuration, clickedSec + captionSyncOffsetSec))
                      );
                    }
                  }}
                >
                  {clip.words.map((word) => {
                    const leftPct = Math.max(0, Math.min(100, (word.start / totalDuration) * 100));
                    const widthPct = Math.max(
                      0.35,
                      Math.min(100 - leftPct, ((word.end - word.start) / totalDuration) * 100)
                    );
                    const isSelected = word.id === selectedWordId;
                    const isActive = word.id === activeWordId;

                    return (
                      <div
                        key={word.id}
                        data-testid={`word-block-${word.id}`}
                        data-selected={isSelected ? 'true' : 'false'}
                        title={`"${word.text}" (${word.start.toFixed(2)}s – ${word.end.toFixed(
                          2
                        )}s) · Drag to move, double-click to play from word`}
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          setSelectedWordId(word.id);
                          dragRef.current = {
                            type: 'move',
                            wordId: word.id,
                            initialStartSec: word.start,
                            pointerOriginSec: clientXToTimeSec(e.clientX),
                            moved: false,
                            snapshotPushed: false,
                          };
                        }}
                        onDoubleClick={(e) => {
                          e.stopPropagation();
                          setSelectedWordId(word.id);
                          onSeek(
                            Math.max(0, Math.min(totalDuration, word.start + captionSyncOffsetSec))
                          );
                        }}
                        style={{
                          left: `${leftPct}%`,
                          width: `${widthPct}%`,
                        }}
                        className={`group absolute top-2 bottom-2 flex items-center justify-center rounded-md border px-1.5 transition-colors cursor-grab active:cursor-grabbing ${
                          isSelected
                            ? 'z-20 border-[#141413] bg-[#141413] text-white shadow-sm ring-2 ring-[#EA580C]/35'
                            : isActive
                              ? 'z-10 border-[#EA580C] bg-[#FFF7ED] text-[#9A3412] font-semibold'
                              : 'border-[#D9D5CC] bg-white text-[#141413] hover:border-[#9E9A92] hover:bg-[#FAF9F7]'
                        }`}
                      >
                        {/* Left Trim Handle */}
                        <div
                          data-testid={isSelected ? 'word-resize-start' : undefined}
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            setSelectedWordId(word.id);
                            dragRef.current = {
                              type: 'resize',
                              wordId: word.id,
                              edge: 'start',
                              snapshotPushed: false,
                            };
                          }}
                          className={`absolute left-0 top-0 bottom-0 w-2 cursor-ew-resize rounded-l-md flex items-center justify-center ${
                            isSelected
                              ? 'bg-[#EA580C]/90 hover:bg-[#EA580C]'
                              : 'opacity-0 group-hover:opacity-100 bg-[#141413]/15 hover:bg-[#EA580C]/70'
                          }`}
                          aria-label={`Trim start of ${word.text}`}
                        >
                          <span className="h-3 w-[1.5px] rounded-full bg-white/85" />
                        </div>

                        <span className="truncate text-[11px] font-medium leading-none pointer-events-none px-1">
                          {word.text}
                        </span>

                        {/* Right Trim Handle */}
                        <div
                          data-testid={isSelected ? 'word-resize-end' : undefined}
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            setSelectedWordId(word.id);
                            dragRef.current = {
                              type: 'resize',
                              wordId: word.id,
                              edge: 'end',
                              snapshotPushed: false,
                            };
                          }}
                          className={`absolute right-0 top-0 bottom-0 w-2 cursor-ew-resize rounded-r-md flex items-center justify-center ${
                            isSelected
                              ? 'bg-[#EA580C]/90 hover:bg-[#EA580C]'
                              : 'opacity-0 group-hover:opacity-100 bg-[#141413]/15 hover:bg-[#EA580C]/70'
                          }`}
                          aria-label={`Trim end of ${word.text}`}
                        >
                          <span className="h-3 w-[1.5px] rounded-full bg-white/85" />
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* A1 Audio Energy / Speech Cadence Reference Lane */}
                <div
                  className="relative h-10 bg-[#F7F5F1] px-0.5 flex items-center gap-[1px] cursor-ew-resize"
                  onPointerDown={(e) => {
                    e.preventDefault();
                    dragRef.current = { type: 'scrub' };
                    const clickedSec = clientXToTimeSec(e.clientX);
                    onSeek(Math.max(0, Math.min(totalDuration, clickedSec + captionSyncOffsetSec)));
                  }}
                >
                  {displayWaveform.map((level, i) => (
                    <div
                      key={i}
                      className="flex-1 rounded-full bg-[#B9B3A8]"
                      style={{
                        height: `${Math.max(12, Math.round(level * 84))}%`,
                        opacity: waveformIsRealAudio ? 0.85 : 0.55,
                      }}
                    />
                  ))}

                  {/* Inserted Sound Effect Cue Markers aligned under words */}
                  {(clip.soundEffects ?? []).map((cue) => {
                    const preset = getSoundEffectPreset(cue.effectId);
                    const cueEffectiveSec = Math.max(
                      0,
                      Math.min(totalDuration, cue.timestampSec - captionSyncOffsetSec)
                    );
                    const leftPct = Math.min(98, Math.max(0, (cueEffectiveSec / totalDuration) * 100));
                    return (
                      <button
                        key={cue.id}
                        type="button"
                        data-testid="word-timeline-sfx-pin"
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          onSeek(cue.timestampSec);
                        }}
                        title={`${preset.label} at ${formatTimecode(cue.timestampSec, true)}${
                          cue.wordText ? ` on "${cue.wordText}"` : ''
                        }`}
                        style={{
                          left: `${leftPct}%`,
                          backgroundColor: preset.accentHex,
                        }}
                        className="absolute bottom-1 z-20 rounded px-1.5 py-0.5 text-[9px] font-bold leading-none text-white shadow-xs hover:brightness-110"
                      >
                        {preset.shortLabel}
                      </button>
                    );
                  })}
                </div>

                {/* Live Playhead Needle */}
                <div
                  className="pointer-events-none absolute top-0 bottom-0 z-30"
                  style={{ left: `${playheadPct}%` }}
                >
                  <div className="-ml-[4.5px] h-2.5 w-2.5 rotate-45 rounded-[1px] bg-[#EA580C] shadow-sm" />
                  <div className="mx-auto -mt-1 h-full w-[1.5px] bg-[#EA580C]" />
                </div>
              </div>
            </div>
          </div>

          {/* Selected Word Precision Inspector Bar */}
          {selectedWord && (
            <div
              data-testid="word-sync-inspector"
              className="flex flex-wrap items-center justify-between gap-2 border-t border-[#EFECE7] bg-[#FAF9F7] px-3 py-2 text-xs"
            >
              {/* Word Selector & Playback Jump */}
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleSelectAdjacent(-1)}
                  disabled={selectedIndex <= 0}
                  aria-label="Previous word"
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[#E6E3DD] bg-white text-[#141413] hover:bg-[#F4F2EE] disabled:opacity-35"
                >
                  <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <div className="flex items-center gap-1.5 rounded-md border border-[#E6E3DD] bg-white px-2.5 py-1">
                  <span className="font-mono text-[10px] text-[#8C877F] tabular-nums">
                    #{selectedIndex + 1}
                  </span>
                  <span
                    data-testid="selected-word-label"
                    className="max-w-[110px] truncate font-semibold text-[#141413]"
                  >
                    “{selectedWord.text}”
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => handleSelectAdjacent(1)}
                  disabled={selectedIndex >= clip.words.length - 1}
                  aria-label="Next word"
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[#E6E3DD] bg-white text-[#141413] hover:bg-[#F4F2EE] disabled:opacity-35"
                >
                  <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onSeek(
                      Math.max(0, Math.min(totalDuration, selectedWord.start + captionSyncOffsetSec))
                    )
                  }
                  title="Jump playhead to selected word start"
                  aria-label="Jump playhead to word start"
                  className="inline-flex h-7 items-center gap-1 rounded-md border border-[#E6E3DD] bg-white px-2 text-[11px] font-medium text-[#141413] hover:bg-[#F4F2EE]"
                >
                  <Play className="h-3 w-3 text-[#EA580C]" aria-hidden="true" />
                  <span>Jump</span>
                </button>
              </div>

              {/* Exact Start / End Inputs & Duration */}
              <div className="flex items-center gap-2">
                <label className="flex items-center gap-1 text-[11px] text-[#6B6862]">
                  <span>Start</span>
                  <input
                    data-testid="word-start-input"
                    aria-label="Selected word start seconds"
                    type="number"
                    step={0.05}
                    min={0}
                    max={totalDuration}
                    value={Number(selectedWord.start.toFixed(2))}
                    onChange={(e) => handleNumericEdgeChange('start', e.target.value)}
                    className="w-[66px] rounded-md border border-[#E6E3DD] bg-white px-1.5 py-1 font-mono text-[11px] tabular-nums text-[#141413] focus:border-[#141413] focus:outline-none"
                  />
                </label>
                <label className="flex items-center gap-1 text-[11px] text-[#6B6862]">
                  <span>End</span>
                  <input
                    data-testid="word-end-input"
                    aria-label="Selected word end seconds"
                    type="number"
                    step={0.05}
                    min={0}
                    max={totalDuration}
                    value={Number(selectedWord.end.toFixed(2))}
                    onChange={(e) => handleNumericEdgeChange('end', e.target.value)}
                    className="w-[66px] rounded-md border border-[#E6E3DD] bg-white px-1.5 py-1 font-mono text-[11px] tabular-nums text-[#141413] focus:border-[#141413] focus:outline-none"
                  />
                </label>
                <span className="font-mono text-[10px] tabular-nums text-[#8C877F]">
                  {(selectedWord.end - selectedWord.start).toFixed(2)}s
                </span>
              </div>

              {/* Nudge & Playhead Lock Controls */}
              <div className="flex flex-wrap items-center gap-1">
                {(
                  [
                    [-0.1, '-0.1s'],
                    [-0.05, '-0.05s'],
                    [0.05, '+0.05s'],
                    [0.1, '+0.1s'],
                  ] as const
                ).map(([delta, label]) => (
                  <button
                    key={label}
                    type="button"
                    data-testid={`word-nudge-${label}`}
                    onClick={() => handleNudgeSelected(delta)}
                    className="rounded-md border border-[#E6E3DD] bg-white px-1.5 py-1 font-mono text-[10px] font-medium text-[#141413] hover:border-[#141413] hover:bg-[#F4F2EE] transition-colors"
                  >
                    {label}
                  </button>
                ))}

                <span className="mx-0.5 h-4 w-px bg-[#E6E3DD]" aria-hidden="true" />

                <button
                  type="button"
                  data-testid="word-snap-start-playhead"
                  onClick={() => handleSnapSelectedToPlayhead('start')}
                  title="Set selected word start time to current playhead"
                  className="inline-flex items-center gap-1 rounded-md border border-[#EA580C]/35 bg-[#FFF7ED] px-2 py-1 text-[11px] font-medium text-[#C2410C] hover:bg-[#FFEDD5] transition-colors"
                >
                  <Crosshair className="h-3 w-3" aria-hidden="true" />
                  <span>Start = Playhead</span>
                </button>
                <button
                  type="button"
                  data-testid="word-snap-end-playhead"
                  onClick={() => handleSnapSelectedToPlayhead('end')}
                  title="Set selected word end time to current playhead"
                  className="inline-flex items-center gap-1 rounded-md border border-[#E6E3DD] bg-white px-2 py-1 text-[11px] font-medium text-[#141413] hover:border-[#141413] hover:bg-[#F4F2EE] transition-colors"
                >
                  <Crosshair className="h-3 w-3 text-[#6B6862]" aria-hidden="true" />
                  <span>End = Playhead</span>
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
});

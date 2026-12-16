import { memo, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Bookmark,
  Copy,
  Crop,
  Eye,
  EyeOff,
  Gauge,
  Lock,
  Magnet,
  MousePointer2,
  Redo2,
  Scissors,
  Trash2,
  Type as TypeIcon,
  Undo2,
  Unlock,
  Volume2,
  VolumeX,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { HighlightClip, NleTool, TimelineSegment } from '../types';
import { formatTimecode } from '../utils/clipEngine';
import { formatPremiereTimecode, snapTime } from '../utils/nleEngine';
import { getSoundEffectPreset } from '../utils/soundEffectsEngine';

interface PremiereTimelineProps {
  clip: HighlightClip;
  currentTime: number;
  activeTool: NleTool;
  selectedSegmentId: string | null;
  snapEnabled: boolean;
  canUndo: boolean;
  canRedo: boolean;
  onSelectTool: (tool: NleTool) => void;
  onSelectSegment: (segmentId: string | null) => void;
  onSeek: (timeSec: number) => void;
  onToggleSnap: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onRazorCut: (timeSec: number) => void;
  onTrimStart?: () => void;
  onTrimEdge: (segmentId: string, edge: 'start' | 'end', nextTimeSec: number, ripple: boolean) => void;
  onRippleDeleteSegment: (segmentId: string) => void;
  onDuplicateSegment: (segmentId: string) => void;
  onToggleSegmentEnabled: (segmentId: string) => void;
  onCycleSegmentSpeed: (segmentId: string) => void;
  onSetInPoint: () => void;
  onSetOutPoint: () => void;
  onClearInOut: () => void;
  onTrimToInOut: () => void;
  onAddMarker: () => void;
  onRemoveMarker: (markerId: string) => void;
  onToggleVideoTrack: () => void;
  onToggleCaptionTrack: () => void;
  onToggleAudioMute: () => void;
  onOpenTextTool: () => void;
}

const TOOLS: Array<{
  id: NleTool;
  label: string;
  shortcut: string;
  Icon: typeof MousePointer2;
}> = [
  { id: 'select', label: 'Selection tool', shortcut: 'V', Icon: MousePointer2 },
  { id: 'razor', label: 'Razor cut tool', shortcut: 'C', Icon: Scissors },
  { id: 'ripple', label: 'Ripple edit tool', shortcut: 'B', Icon: ArrowLeftRight },
  { id: 'rate', label: 'Rate stretch (speed)', shortcut: 'R', Icon: Gauge },
  { id: 'type', label: 'Type overlay tool', shortcut: 'T', Icon: TypeIcon },
];

function deterministicWaveHeight(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  const frac = x - Math.floor(x);
  return 22 + Math.round(frac * 68);
}

export const PremiereTimeline = memo(function PremiereTimeline({
  clip,
  currentTime,
  activeTool,
  selectedSegmentId,
  snapEnabled,
  canUndo,
  canRedo,
  onSelectTool,
  onSelectSegment,
  onSeek,
  onToggleSnap,
  onUndo,
  onRedo,
  onRazorCut,
  onTrimStart,
  onTrimEdge,
  onRippleDeleteSegment,
  onDuplicateSegment,
  onToggleSegmentEnabled,
  onCycleSegmentSpeed,
  onSetInPoint,
  onSetOutPoint,
  onClearInOut,
  onTrimToInOut,
  onAddMarker,
  onRemoveMarker,
  onToggleVideoTrack,
  onToggleCaptionTrack,
  onToggleAudioMute,
  onOpenTextTool,
}: PremiereTimelineProps) {
  const [timelineZoom, setTimelineZoom] = useState<number>(1);
  const [v1Locked, setV1Locked] = useState<boolean>(false);
  const [hoverTimeSec, setHoverTimeSec] = useState<number | null>(null);
  const [dragState, setDragState] = useState<
    | { type: 'scrub' }
    | { type: 'trim'; segmentId: string; edge: 'start' | 'end' }
    | null
  >(null);

  const trackCanvasRef = useRef<HTMLDivElement | null>(null);

  const duration = Math.max(5, clip.durationSec);
  const markers = clip.markers ?? [];
  const textOverlays = clip.textOverlays ?? [];
  const activeSegmentId =
    selectedSegmentId && clip.segments.some((s) => s.id === selectedSegmentId)
      ? selectedSegmentId
      : clip.segments[0]?.id ?? null;

  const clientXToTime = (clientX: number): number => {
    const el = trackCanvasRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    const rawSec = ratio * duration;
    return snapTime(rawSec, snapEnabled, markers, 0.5);
  };

  const dragContextRef = useRef({
    clientXToTime,
    onSeek,
    onTrimEdge,
    activeTool,
  });
  dragContextRef.current = {
    clientXToTime,
    onSeek,
    onTrimEdge,
    activeTool,
  };

  useEffect(() => {
    if (!dragState) return;

    const handleMove = (e: PointerEvent) => {
      const ctx = dragContextRef.current;
      const t = ctx.clientXToTime(e.clientX);
      if (dragState.type === 'scrub') {
        ctx.onSeek(t);
      } else if (dragState.type === 'trim') {
        ctx.onTrimEdge(dragState.segmentId, dragState.edge, t, ctx.activeTool === 'ripple');
      }
    };

    const handleUp = () => setDragState(null);

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
    };
  }, [dragState]);

  // Build grouped caption blocks (4 words per visual block) for T1 track, aligned by captionSyncOffsetSec
  const captionBlocks = useMemo(() => {
    const offset = Number.isFinite(clip.captionSyncOffsetSec)
      ? (clip.captionSyncOffsetSec as number)
      : 0;
    const blocks: Array<{ id: string; text: string; start: number; end: number }> = [];
    for (let i = 0; i < clip.words.length; i += 4) {
      const slice = clip.words.slice(i, i + 4);
      if (slice.length === 0) continue;
      const start = Math.max(0, Math.min(duration - 0.1, slice[0].start + offset));
      const rawEnd = slice[slice.length - 1].end + offset;
      const end = Math.max(start + 0.2, Math.min(duration, Math.max(rawEnd, start + 0.6)));
      blocks.push({
        id: slice[0].id,
        text: slice.map((w) => w.text).join(' '),
        start,
        end,
      });
    }
    return blocks;
  }, [clip.words, clip.captionSyncOffsetSec, duration]);

  // Ruler ticks
  const rulerTicks = useMemo(() => {
    const step = duration <= 20 ? 2 : duration <= 50 ? 5 : 10;
    const ticks: number[] = [];
    for (let t = 0; t <= duration; t += step) {
      ticks.push(t);
    }
    return ticks;
  }, [duration]);

  // Precompute deterministic A1 waveform bars per segment so playback ticks avoid recomputation
  const segmentWaveforms = useMemo(() => {
    const gainScale = Math.max(0.3, Math.min(1.2, 1 + ((clip.audioGainDb ?? 0) / 18)));
    return clip.segments.map((seg, sIdx) => {
      const leftPct = (seg.startSec / duration) * 100;
      const widthPct = Math.max(2, ((seg.endSec - seg.startSec) / duration) * 100);
      const barCount = Math.max(8, Math.round(widthPct * 0.6));
      const bars = Array.from({ length: barCount }, (_, bIdx) =>
        Math.min(94, Math.round(deterministicWaveHeight(sIdx * 100 + bIdx + 1) * gainScale))
      );
      return {
        segId: seg.id,
        enabled: seg.enabled,
        leftPct,
        widthPct,
        bars,
      };
    });
  }, [clip.segments, duration, clip.audioGainDb]);

  const playheadPct = Math.max(0, Math.min(100, (currentTime / duration) * 100));
  const hoverPct =
    hoverTimeSec !== null ? Math.max(0, Math.min(100, (hoverTimeSec / duration) * 100)) : null;

  const hasInOut =
    clip.inPointSec !== undefined &&
    clip.outPointSec !== undefined &&
    clip.outPointSec > clip.inPointSec + 1;

  const handleSegmentClick = (seg: TimelineSegment, e: React.MouseEvent<HTMLDivElement>) => {
    if (v1Locked) return;
    if (activeTool === 'razor') {
      const cutTime = clientXToTime(e.clientX);
      onRazorCut(cutTime);
      return;
    }
    if (activeTool === 'rate') {
      onCycleSegmentSpeed(seg.id);
      return;
    }
    if (activeTool === 'type') {
      onOpenTextTool();
      return;
    }
    onSelectSegment(seg.id);
  };

  return (
    <div
      data-testid="premiere-timeline"
      className="rounded-xl border border-[#E6E3DD] bg-white overflow-hidden"
    >
      {/* Premiere Pro Sequence Control Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EFECE7] bg-[#FAF9F7] px-3 py-2">
        {/* Left: History + In/Out + Marker + Snap */}
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={onUndo}
            disabled={!canUndo}
            aria-label="Undo edit"
            title="Undo (Ctrl+Z)"
            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-transparent text-[#141413] hover:border-[#E6E3DD] hover:bg-white disabled:opacity-35 transition-colors"
          >
            <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={onRedo}
            disabled={!canRedo}
            aria-label="Redo edit"
            title="Redo (Ctrl+Shift+Z)"
            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-transparent text-[#141413] hover:border-[#E6E3DD] hover:bg-white disabled:opacity-35 transition-colors"
          >
            <Redo2 className="h-3.5 w-3.5" aria-hidden="true" />
          </button>

          <span className="mx-1 h-4 w-px bg-[#E6E3DD]" aria-hidden="true" />

          <button
            type="button"
            onClick={onToggleSnap}
            aria-pressed={snapEnabled}
            aria-label="Toggle timeline snapping"
            title="Snap in timeline (S)"
            className={`inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[11px] font-medium transition-colors ${
              snapEnabled
                ? 'border-[#141413] bg-[#141413] text-white'
                : 'border-[#E6E3DD] bg-white text-[#6B6862] hover:text-[#141413]'
            }`}
          >
            <Magnet className="h-3 w-3" aria-hidden="true" />
            <span className="hidden sm:inline">Snap</span>
          </button>

          <button
            type="button"
            onClick={onAddMarker}
            aria-label="Add timeline marker"
            title="Add Marker (M)"
            className="inline-flex h-7 items-center gap-1 rounded-md border border-[#E6E3DD] bg-white px-2 text-[11px] font-medium text-[#141413] hover:bg-[#F4F2EE] transition-colors"
          >
            <Bookmark className="h-3 w-3 text-[#EA580C]" aria-hidden="true" />
            <span className="hidden sm:inline">Marker</span>
          </button>

          <button
            type="button"
            onClick={onSetInPoint}
            aria-label="Mark In point"
            title="Mark In (I)"
            className="inline-flex h-7 items-center rounded-md border border-[#E6E3DD] bg-white px-2 font-mono text-[11px] font-medium text-[#141413] hover:bg-[#F4F2EE] transition-colors"
          >
            In
          </button>
          <button
            type="button"
            onClick={onSetOutPoint}
            aria-label="Mark Out point"
            title="Mark Out (O)"
            className="inline-flex h-7 items-center rounded-md border border-[#E6E3DD] bg-white px-2 font-mono text-[11px] font-medium text-[#141413] hover:bg-[#F4F2EE] transition-colors"
          >
            Out
          </button>

          {hasInOut && (
            <>
              <button
                type="button"
                onClick={onTrimToInOut}
                className="inline-flex h-7 items-center gap-1 rounded-md bg-[#EA580C] px-2 text-[11px] font-medium text-white hover:bg-[#D24B08] transition-colors whitespace-nowrap"
              >
                <Crop className="h-3 w-3" aria-hidden="true" />
                <span>Trim to In/Out</span>
              </button>
              <button
                type="button"
                onClick={onClearInOut}
                className="text-[11px] font-medium text-[#6B6862] hover:text-[#141413] px-1"
              >
                Clear
              </button>
            </>
          )}
        </div>

        {/* Right: Segment Actions + Timecode + Zoom */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => onRazorCut(currentTime)}
            disabled={v1Locked}
            title="Split at playhead (Ctrl+K)"
            className="inline-flex h-7 items-center gap-1 rounded-md border border-[#E6E3DD] bg-white px-2 text-[11px] font-medium text-[#141413] hover:bg-[#F4F2EE] disabled:opacity-40 transition-colors whitespace-nowrap"
          >
            <Scissors className="h-3 w-3 text-[#EA580C]" aria-hidden="true" />
            <span>Split</span>
          </button>

          <button
            type="button"
            onClick={() => activeSegmentId && onDuplicateSegment(activeSegmentId)}
            disabled={!activeSegmentId || v1Locked}
            aria-label="Duplicate selected segment"
            title="Duplicate segment"
            className="inline-flex h-7 items-center gap-1 rounded-md border border-[#E6E3DD] bg-white px-2 text-[11px] font-medium text-[#141413] hover:bg-[#F4F2EE] disabled:opacity-40 transition-colors"
          >
            <Copy className="h-3 w-3" aria-hidden="true" />
            <span className="hidden md:inline">Duplicate</span>
          </button>

          <button
            type="button"
            onClick={() => activeSegmentId && onRippleDeleteSegment(activeSegmentId)}
            disabled={!activeSegmentId || clip.segments.length <= 1 || v1Locked}
            aria-label="Ripple delete selected segment"
            title="Ripple Delete segment (Delete)"
            className="inline-flex h-7 items-center gap-1 rounded-md border border-[#E6E3DD] bg-white px-2 text-[11px] font-medium text-[#B91C1C] hover:border-[#DC2626]/40 hover:bg-[#FEF2F2] disabled:opacity-35 transition-colors whitespace-nowrap"
          >
            <Trash2 className="h-3 w-3" aria-hidden="true" />
            <span className="hidden md:inline">Ripple delete</span>
          </button>

          <span className="mx-0.5 h-4 w-px bg-[#E6E3DD]" aria-hidden="true" />

          <span className="font-mono text-[11px] font-semibold tabular-nums text-[#EA580C]">
            {formatPremiereTimecode(currentTime)}
          </span>

          <div className="flex items-center gap-1 pl-1">
            <button
              type="button"
              onClick={() => setTimelineZoom((z) => Math.max(1, Math.round((z - 0.5) * 10) / 10))}
              aria-label="Zoom out timeline"
              className="inline-flex h-6 w-6 items-center justify-center rounded text-[#6B6862] hover:bg-[#EFECE7] hover:text-[#141413]"
            >
              <ZoomOut className="h-3 w-3" aria-hidden="true" />
            </button>
            <span className="font-mono text-[10px] tabular-nums text-[#6B6862] w-7 text-center">
              {timelineZoom.toFixed(1)}×
            </span>
            <button
              type="button"
              onClick={() => setTimelineZoom((z) => Math.min(3, Math.round((z + 0.5) * 10) / 10))}
              aria-label="Zoom in timeline"
              className="inline-flex h-6 w-6 items-center justify-center rounded text-[#6B6862] hover:bg-[#EFECE7] hover:text-[#141413]"
            >
              <ZoomIn className="h-3 w-3" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      {/* Main Premiere Pro Workspace Dock: Left Tools Strip + Track Headers + Multi-Track Canvas */}
      <div className="flex min-w-0">
        {/* Adobe Premiere Pro Vertical Tool Palette */}
        <div
          role="toolbar"
          aria-label="Editing tools"
          className="flex flex-col items-center gap-1 border-r border-[#EFECE7] bg-[#FAF9F7] px-1.5 py-2 shrink-0"
        >
          {TOOLS.map(({ id, label, shortcut, Icon }) => {
            const active = activeTool === id;
            return (
              <button
                key={id}
                type="button"
                aria-label={`${label} (${shortcut})`}
                aria-pressed={active}
                title={`${label} (${shortcut})`}
                onClick={() => {
                  onSelectTool(id);
                  if (id === 'type') onOpenTextTool();
                }}
                className={`relative flex h-8 w-8 items-center justify-center rounded-lg transition-colors ${
                  active
                    ? 'bg-[#141413] text-white shadow-xs'
                    : 'text-[#6B6862] hover:bg-[#EFECE7] hover:text-[#141413]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                <span
                  className={`absolute bottom-0.5 right-0.5 font-mono text-[8px] leading-none ${
                    active ? 'text-[#FB923C]' : 'text-[#8C877F]'
                  }`}
                >
                  {shortcut}
                </span>
              </button>
            );
          })}
        </div>

        {/* Fixed Track Headers Column (V1 / T1 / A1) */}
        <div className="w-[74px] shrink-0 border-r border-[#EFECE7] bg-[#FAF9F7]/70 flex flex-col select-none">
          {/* Ruler corner spacer */}
          <div className="h-7 border-b border-[#EFECE7] px-2 flex items-center justify-between text-[10px] font-mono text-[#8C877F] tabular-nums">
            <span>{clip.segments.length} seg</span>
          </div>

          {/* V1 Header */}
          <div className="h-11 border-b border-[#EFECE7] px-2 flex items-center justify-between">
            <span className="font-mono text-[11px] font-bold text-[#141413]">V1</span>
            <div className="flex items-center gap-0.5">
              <button
                type="button"
                onClick={onToggleVideoTrack}
                aria-label={clip.videoHidden ? 'Show video track V1' : 'Hide video track V1'}
                title={clip.videoHidden ? 'Show V1' : 'Hide V1'}
                className="p-1 text-[#6B6862] hover:text-[#141413]"
              >
                {clip.videoHidden ? (
                  <EyeOff className="h-3 w-3 text-[#B91C1C]" aria-hidden="true" />
                ) : (
                  <Eye className="h-3 w-3" aria-hidden="true" />
                )}
              </button>
              <button
                type="button"
                onClick={() => setV1Locked((prev) => !prev)}
                aria-label={v1Locked ? 'Unlock video track V1' : 'Lock video track V1'}
                title={v1Locked ? 'Unlock V1' : 'Lock V1'}
                className="p-1 text-[#6B6862] hover:text-[#141413]"
              >
                {v1Locked ? (
                  <Lock className="h-3 w-3 text-[#EA580C]" aria-hidden="true" />
                ) : (
                  <Unlock className="h-3 w-3" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>

          {/* T1 Captions/Text Header */}
          <div className="h-9 border-b border-[#EFECE7] px-2 flex items-center justify-between">
            <span className="font-mono text-[11px] font-bold text-[#EA580C]">T1</span>
            <button
              type="button"
              onClick={onToggleCaptionTrack}
              aria-label={
                clip.autoCaptionsEnabled === false
                  ? 'Show captions track T1'
                  : 'Hide captions track T1'
              }
              title="Toggle T1 captions"
              className="p-1 text-[#6B6862] hover:text-[#141413]"
            >
              {clip.autoCaptionsEnabled === false ? (
                <EyeOff className="h-3 w-3 text-[#8C877F]" aria-hidden="true" />
              ) : (
                <Eye className="h-3 w-3" aria-hidden="true" />
              )}
            </button>
          </div>

          {/* A1 Audio Header */}
          <div className="h-10 px-2 flex items-center justify-between">
            <span className="font-mono text-[11px] font-bold text-[#0F766E]">A1</span>
            <button
              type="button"
              onClick={onToggleAudioMute}
              aria-label={clip.audioMuted ? 'Unmute audio track A1' : 'Mute audio track A1'}
              title={clip.audioMuted ? 'Unmute A1' : 'Mute A1'}
              className="p-1 text-[#6B6862] hover:text-[#141413]"
            >
              {clip.audioMuted ? (
                <VolumeX className="h-3 w-3 text-[#B91C1C]" aria-hidden="true" />
              ) : (
                <Volume2 className="h-3 w-3 text-[#0F766E]" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        {/* Scrollable Multi-Track Timeline Canvas */}
        <div className="flex-1 min-w-0 overflow-x-auto">
          <div
            ref={trackCanvasRef}
            style={{ width: `${Math.round(timelineZoom * 100)}%`, minWidth: '100%' }}
            onPointerMove={(e) => {
              if (activeTool === 'razor') {
                setHoverTimeSec(clientXToTime(e.clientX));
              } else if (hoverTimeSec !== null) {
                setHoverTimeSec(null);
              }
            }}
            onPointerLeave={() => setHoverTimeSec(null)}
            className={`relative select-none ${
              activeTool === 'razor' ? 'cursor-crosshair' : ''
            }`}
          >
            {/* Timecode Ruler */}
            <div
              role="slider"
              aria-label="Premiere timeline playhead scrubber"
              aria-valuemin={0}
              aria-valuemax={duration}
              aria-valuenow={Math.round(currentTime * 10) / 10}
              tabIndex={0}
              onPointerDown={(e) => {
                onSeek(clientXToTime(e.clientX));
                setDragState({ type: 'scrub' });
              }}
              onKeyDown={(e) => {
                if (e.key === 'ArrowRight') onSeek(Math.min(duration, currentTime + 0.5));
                if (e.key === 'ArrowLeft') onSeek(Math.max(0, currentTime - 0.5));
              }}
              className="relative h-7 border-b border-[#EFECE7] bg-[#FAF9F7] cursor-pointer"
            >
              {/* Work Area In/Out Highlight */}
              {hasInOut && clip.inPointSec !== undefined && clip.outPointSec !== undefined && (
                <div
                  className="pointer-events-none absolute inset-y-0 bg-[#EA580C]/15 border-x-2 border-[#EA580C]"
                  style={{
                    left: `${(clip.inPointSec / duration) * 100}%`,
                    width: `${((clip.outPointSec - clip.inPointSec) / duration) * 100}%`,
                  }}
                />
              )}

              {/* Ruler Tick Labels */}
              {rulerTicks
                .filter((tick) => tick / duration <= 0.92)
                .map((tick) => (
                  <div
                    key={tick}
                    style={{ left: `${(tick / duration) * 100}%` }}
                    className="pointer-events-none absolute top-0 bottom-0 flex flex-col justify-between"
                  >
                    <span className="pl-1 pt-0.5 font-mono text-[9px] tabular-nums text-[#8C877F]">
                      {formatTimecode(tick)}
                    </span>
                    <span className="h-1.5 w-px bg-[#D8D4CC]" />
                  </div>
                ))}

              {/* Timeline Markers */}
              {markers.map((marker) => (
                <button
                  key={marker.id}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onSeek(marker.timeSec);
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    onRemoveMarker(marker.id);
                  }}
                  title={`${marker.label} (${formatTimecode(marker.timeSec, true)}) — double-click to remove`}
                  style={{ left: `${(marker.timeSec / duration) * 100}%` }}
                  className="absolute bottom-0.5 -translate-x-1/2 z-20 flex h-3.5 w-3.5 items-center justify-center rounded-xs bg-[#EA580C] text-[8px] font-bold text-white shadow-xs hover:scale-110 transition-transform"
                >
                  M
                </button>
              ))}
            </div>

            {/* Track V1: Video Segments */}
            <div className="relative h-11 border-b border-[#EFECE7] bg-white">
              {clip.segments.map((seg) => {
                const leftPct = (seg.startSec / duration) * 100;
                const widthPct = Math.max(2, ((seg.endSec - seg.startSec) / duration) * 100);
                const isSelected = seg.id === activeSegmentId;
                const speed = seg.speed ?? 1;

                return (
                  <div
                    key={seg.id}
                    data-testid="timeline-v1-segment"
                    onClick={(e) => handleSegmentClick(seg, e)}
                    onDoubleClick={() => !v1Locked && onToggleSegmentEnabled(seg.id)}
                    style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                    className={`absolute inset-y-1 rounded-md border px-2 flex items-center justify-between overflow-hidden transition-colors ${
                      clip.videoHidden
                        ? 'opacity-35 border-[#D8D4CC] bg-[#F4F2EE]'
                        : !seg.enabled
                          ? 'border-dashed border-[#C9C4BA] bg-[#F4F2EE]/70 text-[#8C877F] line-through'
                          : isSelected
                            ? 'border-[#141413] bg-[#F0ECE4] text-[#141413] ring-1 ring-[#141413]/20'
                            : 'border-[#D8D4CC] bg-[#FAF9F7] text-[#141413] hover:border-[#8C877F]'
                    }`}
                  >
                    {/* Left Trim Handle */}
                    {(activeTool === 'select' || activeTool === 'ripple') && !v1Locked && (
                      <div
                        role="separator"
                        aria-label={`Trim start of ${seg.label}`}
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          onSelectSegment(seg.id);
                          onTrimStart?.();
                          setDragState({ type: 'trim', segmentId: seg.id, edge: 'start' });
                        }}
                        className="absolute inset-y-0 left-0 w-2 cursor-ew-resize hover:bg-[#EA580C]/40"
                      />
                    )}

                    <div className="min-w-0 flex items-center gap-1.5 pointer-events-none">
                      <img
                        src={clip.thumbnailUrl}
                        alt=""
                        referrerPolicy="no-referrer"
                        className="h-6 w-5 shrink-0 rounded-xs object-cover hidden sm:block"
                      />
                      <div className="min-w-0">
                        <span className="block truncate text-[11px] font-semibold leading-tight">
                          {seg.label}
                        </span>
                        <span className="block font-mono text-[9px] tabular-nums text-[#6B6862] truncate">
                          {formatTimecode(seg.startSec)}–{formatTimecode(seg.endSec)}
                        </span>
                      </div>
                    </div>

                    {speed !== 1 && (
                      <span className="shrink-0 rounded bg-[#141413] px-1 py-0.5 font-mono text-[9px] font-semibold text-white">
                        {speed}×
                      </span>
                    )}

                    {/* Right Trim Handle */}
                    {(activeTool === 'select' || activeTool === 'ripple') && !v1Locked && (
                      <div
                        role="separator"
                        aria-label={`Trim end of ${seg.label}`}
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          onSelectSegment(seg.id);
                          onTrimStart?.();
                          setDragState({ type: 'trim', segmentId: seg.id, edge: 'end' });
                        }}
                        className="absolute inset-y-0 right-0 w-2 cursor-ew-resize hover:bg-[#EA580C]/40"
                      />
                    )}
                  </div>
                );
              })}
            </div>

            {/* Track T1: Timed Captions & Custom Text Overlays */}
            <div className="relative h-9 border-b border-[#EFECE7] bg-[#FAF9F7]/40">
              {clip.autoCaptionsEnabled !== false &&
                captionBlocks.map((blk) => {
                  const leftPct = Math.min(98, (blk.start / duration) * 100);
                  const widthPct = Math.max(
                    3,
                    Math.min(100 - leftPct, ((blk.end - blk.start) / duration) * 100)
                  );
                  return (
                    <button
                      key={blk.id}
                      type="button"
                      onClick={() => onSeek(Math.max(0, Math.min(duration, blk.start + 0.05)))}
                      title={blk.text}
                      style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                      className="absolute top-1 bottom-1 rounded border border-[#EA580C]/35 bg-[#FFF7ED] px-1.5 text-left text-[10px] font-medium text-[#9A3412] truncate hover:border-[#EA580C]"
                    >
                      {blk.text}
                    </button>
                  );
                })}

              {textOverlays.map((ov) => {
                const leftPct = Math.min(96, (ov.startSec / duration) * 100);
                const widthPct = Math.max(
                  6,
                  Math.min(100 - leftPct, ((ov.endSec - ov.startSec) / duration) * 100)
                );
                return (
                  <button
                    key={ov.id}
                    type="button"
                    onClick={() => {
                      onSeek(ov.startSec + 0.05);
                      onOpenTextTool();
                    }}
                    title={`Title overlay: ${ov.text}`}
                    style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                    className="absolute top-0.5 h-3.5 rounded-xs bg-[#141413] px-1 text-[9px] font-medium text-white truncate"
                  >
                    T: {ov.text}
                  </button>
                );
              })}
            </div>

            {/* Track A1: Audio Waveform Track */}
            <div
              onClick={(e) => onSeek(clientXToTime(e.clientX))}
              className="relative h-10 bg-white cursor-pointer"
            >
              {segmentWaveforms.map((wf) => (
                <div
                  key={`a1-${wf.segId}`}
                  style={{ left: `${wf.leftPct}%`, width: `${wf.widthPct}%` }}
                  className={`absolute inset-y-1 rounded-md border px-1 flex items-center gap-[2px] overflow-hidden ${
                    clip.audioMuted || !wf.enabled
                      ? 'border-[#E6E3DD] bg-[#F4F2EE]/60 opacity-40'
                      : 'border-[#0F766E]/30 bg-[#F0FDFA]'
                  }`}
                >
                  {wf.bars.map((pct, bIdx) => (
                    <span
                      key={bIdx}
                      style={{ height: `${pct}%` }}
                      className={`flex-1 rounded-full ${
                        clip.audioMuted ? 'bg-[#9E9A92]' : 'bg-[#0F766E]/65'
                      }`}
                    />
                  ))}
                </div>
              ))}

              {/* Inserted Sound Effect Cue Markers on A1 */}
              {(clip.soundEffects ?? []).map((cue) => {
                const preset = getSoundEffectPreset(cue.effectId);
                const leftPct = Math.min(96, Math.max(0, (cue.timestampSec / duration) * 100));
                return (
                  <button
                    key={cue.id}
                    type="button"
                    data-testid="timeline-sfx-pin"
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
                    className="absolute bottom-1 z-10 rounded px-1 py-0.5 text-[9px] font-bold leading-none text-white shadow-xs hover:brightness-110 transition-all"
                  >
                    {preset.shortLabel}
                  </button>
                );
              })}
            </div>

            {/* Razor Hover Cut Guide */}
            {activeTool === 'razor' && hoverPct !== null && (
              <div
                style={{ left: `${hoverPct}%` }}
                className="pointer-events-none absolute inset-y-0 z-20 w-px border-l border-dashed border-[#EA580C]"
                aria-hidden="true"
              />
            )}

            {/* Full-Height Premiere Playhead Needle */}
            <div
              style={{ left: `${playheadPct}%` }}
              className="pointer-events-none absolute inset-y-0 z-30 -translate-x-1/2 flex flex-col items-center"
              aria-hidden="true"
            >
              <div className="h-2.5 w-2.5 rounded-b-sm bg-[#EA580C]" />
              <div className="w-[1.5px] flex-1 bg-[#EA580C]" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
});

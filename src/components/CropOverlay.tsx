import { useEffect, useRef } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import type { CropRect } from '../types';
import {
  applyCropHandleDrag,
  normalizeCropRect,
  type CropHandle,
} from '../utils/cropEngine';

interface CropOverlayProps {
  crop: CropRect;
  onChange: (nextCrop: CropRect) => void;
  onCommit?: (nextCrop: CropRect) => void;
}

const EDGE_HANDLES: Array<{
  handle: CropHandle;
  label: string;
  className: string;
  cursor: string;
}> = [
  {
    handle: 'nw',
    label: 'Crop top-left corner',
    className: '-top-1.5 -left-1.5 h-3.5 w-3.5 rounded-sm border-2 border-white bg-[#EA580C]',
    cursor: 'nwse-resize',
  },
  {
    handle: 'ne',
    label: 'Crop top-right corner',
    className: '-top-1.5 -right-1.5 h-3.5 w-3.5 rounded-sm border-2 border-white bg-[#EA580C]',
    cursor: 'nesw-resize',
  },
  {
    handle: 'sw',
    label: 'Crop bottom-left corner',
    className: '-bottom-1.5 -left-1.5 h-3.5 w-3.5 rounded-sm border-2 border-white bg-[#EA580C]',
    cursor: 'nesw-resize',
  },
  {
    handle: 'se',
    label: 'Crop bottom-right corner',
    className: '-bottom-1.5 -right-1.5 h-3.5 w-3.5 rounded-sm border-2 border-white bg-[#EA580C]',
    cursor: 'nwse-resize',
  },
  {
    handle: 'n',
    label: 'Crop top edge',
    className: '-top-1 left-1/2 -translate-x-1/2 h-2 w-8 rounded-full border border-white bg-[#EA580C]',
    cursor: 'ns-resize',
  },
  {
    handle: 's',
    label: 'Crop bottom edge',
    className: '-bottom-1 left-1/2 -translate-x-1/2 h-2 w-8 rounded-full border border-white bg-[#EA580C]',
    cursor: 'ns-resize',
  },
  {
    handle: 'w',
    label: 'Crop left edge',
    className: 'top-1/2 -left-1 -translate-y-1/2 h-8 w-2 rounded-full border border-white bg-[#EA580C]',
    cursor: 'ew-resize',
  },
  {
    handle: 'e',
    label: 'Crop right edge',
    className: 'top-1/2 -right-1 -translate-y-1/2 h-8 w-2 rounded-full border border-white bg-[#EA580C]',
    cursor: 'ew-resize',
  },
];

export function CropOverlay({ crop: rawCrop, onChange, onCommit }: CropOverlayProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const activeDragCleanupRef = useRef<(() => void) | null>(null);
  const crop = normalizeCropRect(rawCrop);
  const visibleW = Math.round(100 - crop.left - crop.right);
  const visibleH = Math.round(100 - crop.top - crop.bottom);

  useEffect(() => {
    return () => {
      activeDragCleanupRef.current?.();
      activeDragCleanupRef.current = null;
    };
  }, []);

  const startDrag = (handle: CropHandle, e: ReactPointerEvent<HTMLElement>) => {
    e.preventDefault();
    e.stopPropagation();

    const container = containerRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    activeDragCleanupRef.current?.();

    const startX = e.clientX;
    const startY = e.clientY;
    const startCrop = normalizeCropRect(rawCrop);
    let latestCrop = startCrop;

    const onPointerMove = (moveEvent: PointerEvent) => {
      const deltaXPct = ((moveEvent.clientX - startX) / rect.width) * 100;
      const deltaYPct = ((moveEvent.clientY - startY) / rect.height) * 100;
      latestCrop = applyCropHandleDrag(startCrop, handle, deltaXPct, deltaYPct, 20);
      onChange(latestCrop);
    };

    const cleanup = () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
      if (activeDragCleanupRef.current === cleanup) {
        activeDragCleanupRef.current = null;
      }
    };

    const onPointerUp = () => {
      cleanup();
      if (onCommit) {
        onCommit(latestCrop);
      }
    };

    activeDragCleanupRef.current = cleanup;
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
  };

  return (
    <div
      ref={containerRef}
      data-testid="interactive-crop-overlay"
      className="absolute inset-0 z-20 select-none touch-none"
    >
      {/* Shaded exterior crop masks */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-0 left-0 right-0 bg-black/60"
        style={{ height: `${crop.top}%` }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute bottom-0 left-0 right-0 bg-black/60"
        style={{ height: `${crop.bottom}%` }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute left-0 bg-black/60"
        style={{
          top: `${crop.top}%`,
          bottom: `${crop.bottom}%`,
          width: `${crop.left}%`,
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute right-0 bg-black/60"
        style={{
          top: `${crop.top}%`,
          bottom: `${crop.bottom}%`,
          width: `${crop.right}%`,
        }}
      />

      {/* Interactive Crop Frame */}
      <div
        role="region"
        aria-label="Interactive crop frame"
        onPointerDown={(e) => startDrag('move', e)}
        className="absolute border-2 border-[#EA580C] shadow-[0_0_0_1px_rgba(255,255,255,0.65)] cursor-move"
        style={{
          top: `${crop.top}%`,
          right: `${crop.right}%`,
          bottom: `${crop.bottom}%`,
          left: `${crop.left}%`,
        }}
      >
        {/* Rule-of-thirds interior guides */}
        <div aria-hidden="true" className="pointer-events-none absolute inset-0">
          <div className="absolute inset-y-0 left-1/3 w-px bg-white/35" />
          <div className="absolute inset-y-0 left-2/3 w-px bg-white/35" />
          <div className="absolute inset-x-0 top-1/3 h-px bg-white/35" />
          <div className="absolute inset-x-0 top-2/3 h-px bg-white/35" />
        </div>

        {/* Live crop dimensions readout */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-1.5 left-1.5 rounded bg-black/75 px-1.5 py-0.5 font-mono text-[10px] font-medium tabular-nums text-white"
        >
          {visibleW}% × {visibleH}%
        </div>

        {/* 8 Draggable Corner & Edge Handles */}
        {EDGE_HANDLES.map(({ handle, label, className, cursor }) => (
          <button
            key={handle}
            type="button"
            aria-label={label}
            onPointerDown={(e) => startDrag(handle, e)}
            style={{ cursor }}
            className={`absolute z-10 shadow-sm focus:outline-none focus:ring-2 focus:ring-white ${className}`}
          />
        ))}
      </div>
    </div>
  );
}

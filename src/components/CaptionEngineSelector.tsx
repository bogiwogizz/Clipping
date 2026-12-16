import { Cpu, Sparkles, X } from 'lucide-react';
import type { CaptionEngineId, WhisperModelSize } from '../types';
import type { BrowserWhisperProgress } from '../services/browserWhisperClient';
import { WHISPER_MODEL_SPECS } from '../utils/whisperCaptions';

interface CaptionEngineSelectorProps {
  engine: CaptionEngineId;
  modelSize: WhisperModelSize;
  onChangeEngine: (engine: CaptionEngineId) => void;
  onChangeModelSize: (size: WhisperModelSize) => void;
  disabled?: boolean;
  compact?: boolean;
  testIdPrefix?: string;
}

export function CaptionEngineSelector({
  engine,
  modelSize,
  onChangeEngine,
  onChangeModelSize,
  disabled = false,
  compact = false,
  testIdPrefix = 'caption',
}: CaptionEngineSelectorProps) {
  return (
    <div className={compact ? 'space-y-2' : 'space-y-2'}>
      <div
        className={`flex flex-wrap items-center ${
          compact ? 'justify-between gap-2' : 'justify-between gap-3'
        }`}
      >
        <div
          role="group"
          aria-label="Auto caption engine"
          data-testid={`${testIdPrefix}-engine-selector`}
          className={`inline-grid grid-cols-2 rounded-lg bg-[#EFECE6] p-0.5 ${
            compact ? 'w-full' : ''
          }`}
        >
          <button
            type="button"
            disabled={disabled}
            aria-pressed={engine === 'whisper-local'}
            data-testid={`${testIdPrefix}-engine-whisper`}
            onClick={() => onChangeEngine('whisper-local')}
            className={`inline-flex items-center justify-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 ${
              engine === 'whisper-local'
                ? 'bg-white text-[#141413] shadow-xs'
                : 'text-[#6B6862] hover:text-[#141413]'
            }`}
          >
            <Cpu className="h-3 w-3 text-[#EA580C] shrink-0" aria-hidden="true" />
            <span>Browser Whisper (Free)</span>
          </button>
          <button
            type="button"
            disabled={disabled}
            aria-pressed={engine === 'gemini'}
            data-testid={`${testIdPrefix}-engine-gemini`}
            onClick={() => onChangeEngine('gemini')}
            className={`inline-flex items-center justify-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 ${
              engine === 'gemini'
                ? 'bg-white text-[#141413] shadow-xs'
                : 'text-[#6B6862] hover:text-[#141413]'
            }`}
          >
            <Sparkles className="h-3 w-3 text-[#EA580C] shrink-0" aria-hidden="true" />
            <span>Gemini AI</span>
          </button>
        </div>

        {!compact && engine === 'whisper-local' && (
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-1.5">
              <label
                htmlFor={`${testIdPrefix}-whisper-model`}
                className="text-xs text-[#6B6862]"
              >
                Model
              </label>
              <select
                id={`${testIdPrefix}-whisper-model`}
                data-testid={`${testIdPrefix}-whisper-model`}
                aria-label="Whisper model size"
                value={modelSize}
                disabled={disabled}
                onChange={(e) => onChangeModelSize(e.target.value as WhisperModelSize)}
                className="rounded-md border border-[#E6E3DD] bg-white px-2.5 py-1 text-xs font-medium text-[#141413] focus:border-[#141413] focus:outline-none disabled:opacity-50"
              >
                {WHISPER_MODEL_SPECS.map((spec) => (
                  <option key={spec.id} value={spec.id}>
                    {spec.shortLabel}
                  </option>
                ))}
              </select>
            </div>
            <span className="text-[11px] text-[#6B6862] tabular-nums">
              Local · $0 · Cached after 1st run
            </span>
          </div>
        )}
      </div>

      {compact && engine === 'whisper-local' && (
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor={`${testIdPrefix}-whisper-model`}
              className="text-[11px] font-medium text-[#6B6862] shrink-0"
            >
              Whisper model
            </label>
            <select
              id={`${testIdPrefix}-whisper-model`}
              data-testid={`${testIdPrefix}-whisper-model`}
              aria-label="Whisper model size"
              value={modelSize}
              disabled={disabled}
              onChange={(e) => onChangeModelSize(e.target.value as WhisperModelSize)}
              className="min-w-0 flex-1 max-w-[200px] rounded-md border border-[#E6E3DD] bg-white px-2 py-1 text-[11px] font-medium text-[#141413] focus:border-[#141413] focus:outline-none disabled:opacity-50"
            >
              {WHISPER_MODEL_SPECS.map((spec) => (
                <option key={spec.id} value={spec.id}>
                  {spec.shortLabel}
                </option>
              ))}
            </select>
          </div>
          <p className="text-[10px] text-[#6B6862] tabular-nums">
            Runs locally in browser · $0 forever · Cached after 1st run
          </p>
        </div>
      )}
    </div>
  );
}

interface WhisperProgressBarProps {
  progress: BrowserWhisperProgress;
  onCancel?: () => void;
  compact?: boolean;
}

export function WhisperProgressBar({
  progress,
  onCancel,
  compact = false,
}: WhisperProgressBarProps) {
  const clampedPct = Math.max(0, Math.min(100, Math.round(progress.progressPercent)));
  const isTranscribing = progress.phase === 'transcribing';
  const badgeText =
    progress.phase === 'transcribing'
      ? progress.backend === 'webgpu'
        ? 'WebGPU'
        : 'WASM'
      : progress.phase === 'extracting-audio'
        ? 'Audio'
        : progress.phase === 'aligning'
          ? 'Align'
          : `${clampedPct}%`;

  return (
    <div
      role="status"
      aria-live="polite"
      className={`rounded-lg border border-[#E6E3DD] bg-white ${
        compact ? 'px-2.5 py-2 space-y-1.5' : 'px-3.5 py-2.5 space-y-2'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-medium text-[#141413] truncate">
          {progress.detail}
        </span>
        <div className="flex items-center gap-2 shrink-0">
          <span className="font-mono text-[10px] text-[#6B6862] tabular-nums">
            {badgeText}
          </span>
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="inline-flex items-center gap-0.5 text-[11px] font-medium text-[#6B6862] hover:text-[#DC2626] transition-colors whitespace-nowrap"
            >
              <X className="h-3 w-3" aria-hidden="true" />
              <span>Cancel</span>
            </button>
          )}
        </div>
      </div>
      <div
        role="progressbar"
        aria-label="Browser Whisper progress"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={clampedPct}
        className="h-1.5 w-full overflow-hidden rounded-full bg-[#EFECE6]"
      >
        <div
          className={`h-full w-full origin-left rounded-full bg-[#EA580C] transition-transform duration-150 ${
            isTranscribing ? 'animate-pulse' : ''
          }`}
          style={{ transform: `scaleX(${Math.max(0.04, clampedPct / 100)})` }}
        />
      </div>
    </div>
  );
}

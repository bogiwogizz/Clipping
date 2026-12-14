import { useState } from 'react';
import { ClipboardList, Plus, Trash2 } from 'lucide-react';
import {
  createEmptyManualTimingDraft,
  formatTimingInput,
  parseBulkTimingLines,
  parseFlexibleTimestamp,
  validateManualTimingRow,
  type ManualTimingDraft,
} from '../utils/manualTimingEngine';

interface ManualTimingListProps {
  rows: ManualTimingDraft[];
  onChange: (nextRows: ManualTimingDraft[]) => void;
  maxDurationSec?: number;
  disabled?: boolean;
  showValidationErrors?: boolean;
}

export function ManualTimingList({
  rows,
  onChange,
  maxDurationSec,
  disabled = false,
  showValidationErrors = false,
}: ManualTimingListProps) {
  const [showBulkPaste, setShowBulkPaste] = useState(false);
  const [bulkText, setBulkText] = useState('');
  const [bulkFeedback, setBulkFeedback] = useState<string | null>(null);

  const handleUpdateRow = (id: string, patch: Partial<ManualTimingDraft>) => {
    onChange(rows.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  };

  const handleAddRow = () => {
    const last = rows[rows.length - 1];
    const lastEnd = last ? parseFlexibleTimestamp(last.endInput) : 0;
    const nextStart = lastEnd !== null ? lastEnd : 0;
    const rawNextEnd = nextStart + 30;
    const nextEnd =
      maxDurationSec && maxDurationSec > nextStart + 2
        ? Math.min(rawNextEnd, Math.floor(maxDurationSec))
        : rawNextEnd;
    onChange([...rows, createEmptyManualTimingDraft(rows.length, nextStart, Math.max(nextStart + 5, nextEnd))]);
  };

  const handleRemoveRow = (id: string) => {
    if (rows.length <= 1) return;
    onChange(rows.filter((r) => r.id !== id));
  };

  const handleApplyBulk = () => {
    const parsed = parseBulkTimingLines(bulkText);
    if (parsed.length === 0) {
      setBulkFeedback('No valid ranges found. Use format like "0:15 - 0:45 Opening hook".');
      return;
    }
    onChange(parsed);
    setBulkText('');
    setBulkFeedback(null);
    setShowBulkPaste(false);
  };

  return (
    <div className="space-y-3" data-testid="manual-timing-list">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-xs font-semibold text-[#141413]">Clip start &amp; end timings</p>
          <p className="text-[11px] text-[#6B6862]">
            Enter times as <span className="font-mono text-[#141413]">M:SS</span>,{' '}
            <span className="font-mono text-[#141413]">H:MM:SS</span>, or seconds (e.g.{' '}
            <span className="font-mono text-[#141413]">0:15</span> to{' '}
            <span className="font-mono text-[#141413]">0:45</span>)
            {maxDurationSec ? ` · Video length ${formatTimingInput(maxDurationSec)}` : ''}.
          </p>
        </div>

        <button
          type="button"
          disabled={disabled}
          onClick={() => {
            setShowBulkPaste((prev) => !prev);
            setBulkFeedback(null);
          }}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#E6E3DD] bg-white px-2.5 py-1.5 text-[11px] font-medium text-[#141413] hover:bg-[#FAF9F7] disabled:opacity-50 transition-colors whitespace-nowrap"
        >
          <ClipboardList className="h-3.5 w-3.5 text-[#6B6862]" aria-hidden="true" />
          <span>{showBulkPaste ? 'Hide bulk paste' : 'Bulk paste timings'}</span>
        </button>
      </div>

      {showBulkPaste && (
        <div className="rounded-lg border border-[#E6E3DD] bg-[#FAF9F7] p-3 space-y-2">
          <label
            htmlFor="bulk-timings-textarea"
            className="block text-[11px] font-medium text-[#6B6862]"
          >
            Paste one timing range per line (e.g. <span className="font-mono">0:15 - 0:45 Hook</span>)
          </label>
          <textarea
            id="bulk-timings-textarea"
            rows={3}
            value={bulkText}
            onChange={(e) => {
              setBulkText(e.target.value);
              setBulkFeedback(null);
            }}
            placeholder={'0:00 - 0:25 Opening hook\n1:10 - 1:45 Main breakdown\n2:30 - 3:05 Closing lesson'}
            className="w-full rounded-md border border-[#E6E3DD] bg-white px-3 py-2 font-mono text-xs text-[#141413] placeholder:text-[#9E9A92] focus:border-[#141413] focus:outline-none"
          />
          {bulkFeedback && (
            <p role="alert" className="text-[11px] text-[#B91C1C]">
              {bulkFeedback}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowBulkPaste(false)}
              className="rounded-md px-2.5 py-1 text-[11px] font-medium text-[#6B6862] hover:text-[#141413]"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleApplyBulk}
              className="rounded-md bg-[#141413] px-3 py-1 text-[11px] font-medium text-white hover:bg-[#2B2A28]"
            >
              Apply lines
            </button>
          </div>
        </div>
      )}

      {/* Timing Rows */}
      <div className="space-y-2">
        {rows.map((row, idx) => {
          const check = validateManualTimingRow(row, idx, { maxDurationSec });
          const startParsed = parseFlexibleTimestamp(row.startInput);
          const endParsed = parseFlexibleTimestamp(row.endInput);
          const durationLabel =
            startParsed !== null && endParsed !== null && endParsed > startParsed
              ? formatTimingInput(Math.round((endParsed - startParsed) * 10) / 10)
              : '—';

          return (
            <div
              key={row.id}
              data-testid="manual-timing-row"
              className={`rounded-lg border p-2.5 transition-colors ${
                showValidationErrors && !check.valid
                  ? 'border-[#DC2626]/45 bg-[#FEF2F2]/60'
                  : 'border-[#E6E3DD] bg-[#FAF9F7]'
              }`}
            >
              <div className="grid grid-cols-12 items-center gap-2">
                <div className="col-span-1 text-center font-mono text-[11px] font-semibold tabular-nums text-[#8C877F]">
                  #{idx + 1}
                </div>

                <div className="col-span-4 sm:col-span-2">
                  <label htmlFor={`mt-start-${row.id}`} className="sr-only">
                    Clip {idx + 1} start time
                  </label>
                  <input
                    id={`mt-start-${row.id}`}
                    type="text"
                    disabled={disabled}
                    value={row.startInput}
                    onChange={(e) => handleUpdateRow(row.id, { startInput: e.target.value })}
                    placeholder="0:00"
                    className="w-full rounded-md border border-[#E6E3DD] bg-white px-2.5 py-1.5 font-mono text-xs tabular-nums text-[#141413] placeholder:text-[#9E9A92] focus:border-[#141413] focus:outline-none"
                  />
                </div>

                <div className="col-span-1 text-center text-xs text-[#8C877F]" aria-hidden="true">
                  –
                </div>

                <div className="col-span-4 sm:col-span-2">
                  <label htmlFor={`mt-end-${row.id}`} className="sr-only">
                    Clip {idx + 1} end time
                  </label>
                  <input
                    id={`mt-end-${row.id}`}
                    type="text"
                    disabled={disabled}
                    value={row.endInput}
                    onChange={(e) => handleUpdateRow(row.id, { endInput: e.target.value })}
                    placeholder="0:30"
                    className="w-full rounded-md border border-[#E6E3DD] bg-white px-2.5 py-1.5 font-mono text-xs tabular-nums text-[#141413] placeholder:text-[#9E9A92] focus:border-[#141413] focus:outline-none"
                  />
                </div>

                <div className="col-span-2 sm:col-span-1 text-right font-mono text-[11px] tabular-nums text-[#6B6862]">
                  {durationLabel}
                </div>

                <div className="col-span-10 sm:col-span-4">
                  <label htmlFor={`mt-title-${row.id}`} className="sr-only">
                    Clip {idx + 1} title
                  </label>
                  <input
                    id={`mt-title-${row.id}`}
                    type="text"
                    disabled={disabled}
                    value={row.title}
                    onChange={(e) => handleUpdateRow(row.id, { title: e.target.value })}
                    placeholder={`Clip ${idx + 1} title (optional)`}
                    className="w-full rounded-md border border-[#E6E3DD] bg-white px-2.5 py-1.5 text-xs text-[#141413] placeholder:text-[#9E9A92] focus:border-[#141413] focus:outline-none"
                  />
                </div>

                <div className="col-span-2 sm:col-span-1 flex justify-end">
                  <button
                    type="button"
                    disabled={disabled || rows.length <= 1}
                    onClick={() => handleRemoveRow(row.id)}
                    aria-label={`Remove clip timing ${idx + 1}`}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[#8C877F] hover:bg-[#FEF2F2] hover:text-[#B91C1C] disabled:opacity-30 transition-colors"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>

              {showValidationErrors && !check.valid && check.error && (
                <p role="alert" className="mt-1.5 pl-7 text-[11px] text-[#B91C1C]">
                  {check.error}
                </p>
              )}
            </div>
          );
        })}
      </div>

      <button
        type="button"
        disabled={disabled}
        onClick={handleAddRow}
        className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-[#C9C4BA] bg-white px-3 py-1.5 text-xs font-medium text-[#141413] hover:border-[#141413] hover:bg-[#FAF9F7] disabled:opacity-50 transition-colors"
      >
        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
        <span>Add another timing</span>
      </button>
    </div>
  );
}

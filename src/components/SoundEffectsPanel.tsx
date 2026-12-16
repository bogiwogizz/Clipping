import { memo, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  ChevronDown,
  ChevronUp,
  Play,
  Plus,
  Sparkles,
  Trash2,
  Volume2,
  Wind,
  Zap,
} from 'lucide-react';
import type {
  EditIntensity,
  HighlightClip,
  SoundEffectCue,
  SoundEffectPresetId,
} from '../types';
import { formatTimecode } from '../utils/clipEngine';
import {
  buildAutomatedSoundEffects,
  detectKeyCaptionMoments,
  getAutoSfxMaxCuesForIntensity,
  getSoundEffectPreset,
  insertSoundEffectCue,
  removeSoundEffectCue,
  SOUND_EFFECT_PRESETS,
  updateSoundEffectCue,
} from '../utils/soundEffectsEngine';
import { playSoundEffect } from '../utils/soundEffectSynth';

interface SoundEffectsPanelProps {
  clip: HighlightClip;
  currentTime: number;
  activeWordId: string | null;
  captionSyncOffsetSec: number;
  onSeek: (timeSec: number) => void;
  onCommitSoundEffects: (nextCues: SoundEffectCue[]) => void;
  onToggleAutoSfx: (enabled: boolean, autoCues?: SoundEffectCue[]) => void;
  onChangeAutoSfxIntensity: (intensity: EditIntensity, nextCues: SoundEffectCue[]) => void;
  onTriggerFlash?: (cueLabel: string, accentHex: string) => void;
}

function getEffectIcon(effectId: SoundEffectPresetId) {
  switch (effectId) {
    case 'punch':
    case 'vine-boom':
      return Zap;
    case 'whoosh':
    case 'riser':
      return Wind;
    case 'ding':
    case 'pop':
    default:
      return Bell;
  }
}

export const SoundEffectsPanel = memo(function SoundEffectsPanel({
  clip,
  currentTime,
  activeWordId,
  captionSyncOffsetSec,
  onSeek,
  onCommitSoundEffects,
  onToggleAutoSfx,
  onChangeAutoSfxIntensity,
  onTriggerFlash,
}: SoundEffectsPanelProps) {
  const [selectedEffectId, setSelectedEffectId] = useState<SoundEffectPresetId>('punch');
  const [auditioningId, setAuditioningId] = useState<string | null>(null);
  const [showAllWordsPicker, setShowAllWordsPicker] = useState<boolean>(false);
  const auditionTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (auditionTimerRef.current !== null) {
        window.clearTimeout(auditionTimerRef.current);
      }
    };
  }, []);

  const cues = clip.soundEffects ?? [];
  const autoSfxEnabled = clip.autoSfxEnabled !== false;
  const selectedPreset = getSoundEffectPreset(selectedEffectId);

  const keyMoments = useMemo(
    () => detectKeyCaptionMoments(clip.words, 6),
    [clip.words]
  );

  const activeWord = useMemo(() => {
    if (activeWordId) {
      return clip.words.find((w) => w.id === activeWordId) ?? null;
    }
    const effectiveTime = Math.max(0, currentTime - captionSyncOffsetSec);
    return (
      clip.words.find((w) => effectiveTime >= w.start && effectiveTime <= w.end) ??
      null
    );
  }, [activeWordId, clip.words, currentTime, captionSyncOffsetSec]);

  const triggerAudition = (effectId: SoundEffectPresetId, volume = 80, flashKey?: string) => {
    const preset = getSoundEffectPreset(effectId);
    playSoundEffect(effectId, volume);
    onTriggerFlash?.(preset.shortLabel, preset.accentHex);
    const idKey = flashKey ?? effectId;
    setAuditioningId(idKey);
    if (auditionTimerRef.current !== null) {
      window.clearTimeout(auditionTimerRef.current);
    }
    auditionTimerRef.current = window.setTimeout(() => {
      setAuditioningId((prev) => (prev === idKey ? null : prev));
      auditionTimerRef.current = null;
    }, 320);
  };

  const handleInsertAtPlayhead = () => {
    const next = insertSoundEffectCue(
      cues,
      {
        effectId: selectedEffectId,
        timestampSec: currentTime,
        wordId: activeWord?.id,
        wordText: activeWord?.text,
      },
      clip.durationSec
    );
    onCommitSoundEffects(next);
    triggerAudition(selectedEffectId, selectedPreset.defaultVolume);
  };

  const handleInsertAtWord = (
    wordId: string,
    wordText: string,
    wordStartSec: number,
    effectId: SoundEffectPresetId
  ) => {
    const syncedTime = Math.max(
      0,
      Math.min(clip.durationSec, wordStartSec + captionSyncOffsetSec)
    );
    const preset = getSoundEffectPreset(effectId);
    const next = insertSoundEffectCue(
      cues,
      {
        effectId,
        timestampSec: syncedTime,
        wordId,
        wordText,
      },
      clip.durationSec
    );
    onCommitSoundEffects(next);
    onSeek(syncedTime);
    triggerAudition(effectId, preset.defaultVolume, `${wordId}-${effectId}`);
  };

  const handleAutoSyncKeyMoments = (intensityOverride?: EditIntensity) => {
    const generated = buildAutomatedSoundEffects(clip.words, clip.durationSec, {
      intensity: intensityOverride ?? clip.editIntensity,
      syncOffsetSec: captionSyncOffsetSec,
      enabled: true,
    });
    if (generated.length === 0) return;
    if (intensityOverride) {
      onChangeAutoSfxIntensity(intensityOverride, generated);
    } else {
      onCommitSoundEffects(generated);
    }
    triggerAudition(generated[0].effectId, generated[0].volume, 'auto-sync');
  };

  const handleToggleAutoAutomation = (nextEnabled: boolean) => {
    if (nextEnabled) {
      const generated = buildAutomatedSoundEffects(clip.words, clip.durationSec, {
        intensity: clip.editIntensity,
        syncOffsetSec: captionSyncOffsetSec,
        enabled: true,
      });
      onToggleAutoSfx(true, generated);
      if (generated.length > 0) {
        triggerAudition(generated[0].effectId, generated[0].volume, 'auto-toggle');
      }
    } else {
      onToggleAutoSfx(false);
    }
  };

  return (
    <div data-testid="sound-effects-panel" className="space-y-5">
      {/* Auto Sound Effects Automation Card */}
      <div className="space-y-2.5 rounded-xl border border-[#E6E3DD] bg-[#FAF9F7] p-3.5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-semibold text-[#141413]">Auto sound effects</h3>
            <p className="text-[11px] text-[#6B6862]">
              Auto-sync Punch, Whoosh &amp; Ding to captions &amp; word edits
            </p>
          </div>
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              data-testid="studio-auto-sfx-toggle"
              aria-label="Enable auto sound effects"
              checked={autoSfxEnabled}
              onChange={(e) => handleToggleAutoAutomation(e.target.checked)}
              className="h-4 w-4 accent-[#EA580C] rounded"
            />
            <span className="text-[11px] font-medium text-[#141413]">
              {autoSfxEnabled ? 'On' : 'Off'}
            </span>
          </label>
        </div>

        <div className="flex items-center justify-between gap-2 pt-0.5">
          <div
            role="group"
            aria-label="Auto SFX density"
            className="grid flex-1 grid-cols-3 gap-1"
          >
            {(
              [
                ['Subtle', 'Light · 2'],
                ['Bold', 'Balanced · 4'],
                ['Max', 'Viral · 6'],
              ] as const
            ).map(([level, label]) => {
              const active =
                clip.editIntensity === level ||
                (clip.editIntensity === 'Off' && level === 'Subtle');
              return (
                <button
                  key={level}
                  type="button"
                  data-testid={`auto-sfx-density-${level.toLowerCase()}`}
                  disabled={!autoSfxEnabled || clip.words.length === 0}
                  onClick={() => handleAutoSyncKeyMoments(level)}
                  className={`rounded-md border px-1.5 py-1 text-[10px] font-medium transition-colors disabled:opacity-45 ${
                    active
                      ? 'border-[#141413] bg-[#141413] text-white'
                      : 'border-[#E6E3DD] bg-white text-[#6B6862] hover:border-[#141413] hover:text-[#141413]'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
          {clip.words.length > 0 && (
            <button
              type="button"
              data-testid="auto-sync-sfx-btn"
              onClick={() => handleAutoSyncKeyMoments()}
              className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[#EA580C]/35 bg-[#FFF7ED] px-2 py-1 text-[10.5px] font-medium text-[#C2410C] hover:bg-[#FFEDD5] transition-colors"
            >
              <Sparkles className="h-3 w-3" aria-hidden="true" />
              <span>Re-sync</span>
            </button>
          )}
        </div>

        <p className="text-[10px] text-[#6B6862]">
          {autoSfxEnabled
            ? `Active · Up to ${getAutoSfxMaxCuesForIntensity(clip.editIntensity)} synced hits. Linked cues automatically follow Word-Sync & Auto-Caption updates.`
            : 'Automation paused · Existing cues stay editable, or toggle On to auto-sync.'}
        </p>
      </div>

      {/* Sound Library Picker */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-semibold text-[#141413]">Sound library</h3>
            <p className="text-[11px] text-[#6B6862]">
              Audition or manually insert Punch, Whoosh &amp; Ding cues
            </p>
          </div>
        </div>

        <div
          role="radiogroup"
          aria-label="Sound effect presets"
          className="grid grid-cols-2 gap-1.5"
        >
          {SOUND_EFFECT_PRESETS.map((preset) => {
            const Icon = getEffectIcon(preset.id);
            const selected = selectedEffectId === preset.id;
            const isAuditioning = auditioningId === preset.id;
            return (
              <div
                key={preset.id}
                role="radio"
                aria-checked={selected}
                tabIndex={0}
                data-testid={`sfx-preset-${preset.id}`}
                onClick={() => setSelectedEffectId(preset.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setSelectedEffectId(preset.id);
                  }
                }}
                className={`group flex flex-col justify-between rounded-lg border p-2 transition-colors cursor-pointer ${
                  selected
                    ? 'border-[#141413] bg-[#FAF9F7] ring-1 ring-[#141413]'
                    : 'border-[#E6E3DD] bg-white hover:border-[#C9C4BA]'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-white"
                      style={{ backgroundColor: preset.accentHex }}
                    >
                      <Icon className="h-3 w-3" aria-hidden="true" />
                    </span>
                    <span className="truncate text-[11px] font-semibold text-[#141413]">
                      {preset.label}
                    </span>
                  </div>
                  <button
                    type="button"
                    data-testid={`sfx-audition-${preset.id}`}
                    aria-label={`Preview ${preset.label}`}
                    title={`Audition ${preset.label}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedEffectId(preset.id);
                      triggerAudition(preset.id, preset.defaultVolume);
                    }}
                    className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border transition-colors ${
                      isAuditioning
                        ? 'border-[#EA580C] bg-[#EA580C] text-white'
                        : 'border-[#E6E3DD] bg-white text-[#6B6862] hover:border-[#141413] hover:text-[#141413]'
                    }`}
                  >
                    <Volume2 className="h-3 w-3" aria-hidden="true" />
                  </button>
                </div>
                <div className="mt-1.5 flex items-center justify-between text-[10px] text-[#6B6862]">
                  <span>{preset.category}</span>
                  <span className="font-mono tabular-nums">{preset.durationSec.toFixed(2)}s</span>
                </div>
              </div>
            );
          })}
        </div>

        {/* Insert Selected SFX at Playhead */}
        <button
          type="button"
          data-testid="insert-sfx-playhead-btn"
          onClick={handleInsertAtPlayhead}
          className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#141413] px-3 py-2 text-xs font-medium text-white hover:bg-[#2B2A28] transition-colors"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          <span>
            Insert {selectedPreset.shortLabel} at {formatTimecode(currentTime, true)}
            {activeWord ? ` · "${activeWord.text}"` : ''}
          </span>
        </button>
      </div>

      {/* Key Caption Moments (1-click sync) */}
      <div className="space-y-2.5 border-t border-[#EFECE7] pt-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-semibold text-[#141413]">Key caption moments</h3>
            <p className="text-[11px] text-[#6B6862]">
              Sync sound effects directly to emphasis words
            </p>
          </div>
          {clip.words.length > 0 && (
            <button
              type="button"
              onClick={() => setShowAllWordsPicker((prev) => !prev)}
              className="inline-flex items-center gap-0.5 text-[11px] font-medium text-[#6B6862] hover:text-[#141413]"
            >
              <span>All words</span>
              {showAllWordsPicker ? (
                <ChevronUp className="h-3 w-3" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-3 w-3" aria-hidden="true" />
              )}
            </button>
          )}
        </div>

        {clip.words.length === 0 ? (
          <div className="rounded-lg border border-dashed border-[#E6E3DD] bg-[#FAF9F7] px-3 py-4 text-center text-[11px] text-[#6B6862]">
            Generate captions in the Captions tab to unlock one-click caption moment syncing, or
            insert sound effects directly at the playhead above.
          </div>
        ) : (
          <>
            <div className="space-y-1.5">
              {keyMoments.map((moment) => {
                const suggested = getSoundEffectPreset(moment.suggestedEffectId);
                const alreadySynced = cues.some((c) => c.wordId === moment.wordId);
                return (
                  <div
                    key={moment.wordId}
                    data-testid={`key-moment-row-${moment.wordId}`}
                    className="flex items-center justify-between gap-2 rounded-lg border border-[#E6E3DD] bg-[#FAF9F7] px-2.5 py-2"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        onSeek(
                          Math.max(
                            0,
                            Math.min(clip.durationSec, moment.timestampSec + captionSyncOffsetSec)
                          )
                        )
                      }
                      className="min-w-0 flex-1 text-left"
                    >
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-xs font-semibold text-[#141413]">
                          “{moment.wordText}”
                        </span>
                        <span className="font-mono text-[10px] tabular-nums text-[#8C877F]">
                          {formatTimecode(moment.timestampSec, true)}
                        </span>
                      </div>
                      <span className="block text-[10px] text-[#6B6862]">
                        {moment.reason}
                        {alreadySynced ? ' · Synced' : ''}
                      </span>
                    </button>

                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        data-testid={`sync-moment-${moment.wordId}`}
                        onClick={() =>
                          handleInsertAtWord(
                            moment.wordId,
                            moment.wordText,
                            moment.timestampSec,
                            selectedEffectId
                          )
                        }
                        title={`Insert ${selectedPreset.label} on "${moment.wordText}"`}
                        className="inline-flex items-center gap-1 rounded-md border border-[#E6E3DD] bg-white px-2 py-1 text-[10px] font-semibold text-[#141413] hover:border-[#141413] transition-colors"
                      >
                        <Plus className="h-2.5 w-2.5" aria-hidden="true" />
                        <span>{selectedPreset.shortLabel}</span>
                      </button>
                      {suggested.id !== selectedEffectId && (
                        <button
                          type="button"
                          onClick={() =>
                            handleInsertAtWord(
                              moment.wordId,
                              moment.wordText,
                              moment.timestampSec,
                              suggested.id
                            )
                          }
                          title={`Insert suggested ${suggested.label} on "${moment.wordText}"`}
                          className={`rounded-md border px-1.5 py-1 text-[10px] font-semibold transition-colors ${suggested.badgeBgClass} ${suggested.badgeTextClass}`}
                        >
                          {suggested.shortLabel}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {showAllWordsPicker && (
              <div className="rounded-lg border border-[#E6E3DD] bg-white p-2.5 space-y-1.5">
                <p className="text-[10px] font-medium text-[#6B6862]">
                  Click any word to insert{' '}
                  <span className="font-semibold text-[#141413]">{selectedPreset.label}</span>:
                </p>
                <div className="flex flex-wrap gap-1 max-h-36 overflow-y-auto pr-1">
                  {clip.words.map((word) => {
                    const hasCue = cues.some((c) => c.wordId === word.id);
                    return (
                      <button
                        key={word.id}
                        type="button"
                        onClick={() =>
                          handleInsertAtWord(word.id, word.text, word.start, selectedEffectId)
                        }
                        className={`rounded px-1.5 py-0.5 text-[11px] font-medium transition-colors ${
                          hasCue
                            ? 'bg-[#FFF7ED] text-[#C2410C] ring-1 ring-[#FDBA74]'
                            : 'bg-[#FAF9F7] text-[#141413] hover:bg-[#141413] hover:text-white'
                        }`}
                      >
                        {word.text}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Inserted Sound Effect Cues Track List */}
      <div className="space-y-2.5 border-t border-[#EFECE7] pt-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold text-[#141413]">
            Inserted sound effects{' '}
            <span className="font-mono font-normal text-[#8C877F]">({cues.length})</span>
          </h3>
          {cues.length > 0 && (
            <button
              type="button"
              data-testid="clear-all-sfx-btn"
              onClick={() => onCommitSoundEffects([])}
              className="text-[11px] font-medium text-[#6B6862] hover:text-[#B91C1C]"
            >
              Clear all
            </button>
          )}
        </div>

        {cues.length === 0 ? (
          <p className="rounded-lg border border-dashed border-[#E6E3DD] bg-[#FAF9F7] px-3 py-4 text-center text-[11px] text-[#6B6862]">
            No sound effects inserted yet. Click a key caption moment above or press Auto-sync to
            add punch, whoosh, and ding hits.
          </p>
        ) : (
          <div className="space-y-2">
            {cues.map((cue) => {
              const preset = getSoundEffectPreset(cue.effectId);
              return (
                <div
                  key={cue.id}
                  data-testid="sfx-cue-row"
                  data-sfx-effect={cue.effectId}
                  className="rounded-lg border border-[#E6E3DD] bg-white p-2.5 space-y-2"
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <select
                        aria-label="Sound effect preset"
                        value={cue.effectId}
                        onChange={(e) => {
                          const nextId = e.target.value as SoundEffectPresetId;
                          onCommitSoundEffects(
                            updateSoundEffectCue(
                              cues,
                              cue.id,
                              { effectId: nextId },
                              clip.durationSec
                            )
                          );
                          triggerAudition(nextId, cue.volume, cue.id);
                        }}
                        className={`rounded-md border px-1.5 py-0.5 text-[11px] font-semibold focus:outline-none ${preset.badgeBgClass} ${preset.badgeTextClass}`}
                      >
                        {SOUND_EFFECT_PRESETS.map((opt) => (
                          <option key={opt.id} value={opt.id}>
                            {opt.shortLabel}
                          </option>
                        ))}
                      </select>

                      <button
                        type="button"
                        onClick={() => onSeek(cue.timestampSec)}
                        title="Jump playhead to cue"
                        className="font-mono text-[11px] font-medium tabular-nums text-[#141413] hover:text-[#EA580C]"
                      >
                        {formatTimecode(cue.timestampSec, true)}
                      </button>

                      {cue.wordText && (
                        <span className="truncate text-[10px] text-[#6B6862]">
                          on “{cue.wordText}”
                        </span>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => triggerAudition(cue.effectId, cue.volume, cue.id)}
                        aria-label={`Play ${preset.label} cue`}
                        title="Audition cue"
                        className="inline-flex h-6 w-6 items-center justify-center rounded border border-[#E6E3DD] bg-[#FAF9F7] text-[#141413] hover:border-[#141413]"
                      >
                        <Play className="h-2.5 w-2.5 fill-current" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        data-testid="remove-sfx-cue-btn"
                        onClick={() =>
                          onCommitSoundEffects(removeSoundEffectCue(cues, cue.id))
                        }
                        aria-label={`Remove ${preset.label} cue`}
                        className="inline-flex h-6 w-6 items-center justify-center rounded border border-[#E6E3DD] bg-white text-[#6B6862] hover:border-[#FCA5A5] hover:text-[#B91C1C]"
                      >
                        <Trash2 className="h-3 w-3" aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  {/* Cue Volume Control */}
                  <div className="flex items-center gap-2">
                    <Volume2 className="h-3 w-3 shrink-0 text-[#8C877F]" aria-hidden="true" />
                    <input
                      type="range"
                      aria-label={`${preset.label} volume`}
                      min={10}
                      max={100}
                      step={5}
                      value={cue.volume}
                      onChange={(e) =>
                        onCommitSoundEffects(
                          updateSoundEffectCue(
                            cues,
                            cue.id,
                            { volume: Number(e.target.value) },
                            clip.durationSec
                          )
                        )
                      }
                      className="flex-1 accent-[#141413]"
                    />
                    <span className="w-8 text-right font-mono text-[10px] tabular-nums text-[#6B6862]">
                      {cue.volume}%
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
});

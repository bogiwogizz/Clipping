import { RotateCcw } from 'lucide-react';
import type { ColorGrade } from '../types';
import { DEFAULT_COLOR_GRADE, LUMETRI_PRESETS } from '../utils/nleEngine';

interface LumetriColorPanelProps {
  grade: ColorGrade;
  onChange: (next: ColorGrade) => void;
}

export function LumetriColorPanel({ grade, onChange }: LumetriColorPanelProps) {
  const updateField = <K extends keyof ColorGrade>(key: K, value: ColorGrade[K]) => {
    onChange({
      ...grade,
      preset: 'Custom',
      [key]: value,
    });
  };

  return (
    <div className="space-y-5">
      {/* Creative Looks / LUT Presets */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-xs font-semibold text-[#141413]">Lumetri looks</h3>
            <p className="text-[11px] text-[#6B6862]">
              Premiere-style color profiles applied live
            </p>
          </div>
          <button
            type="button"
            onClick={() => onChange({ ...DEFAULT_COLOR_GRADE })}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-[#6B6862] hover:text-[#141413]"
          >
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
            <span>Reset</span>
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2">
          {LUMETRI_PRESETS.map(({ name, grade: presetGrade }) => {
            const active = grade.preset === name;
            return (
              <button
                key={name}
                type="button"
                aria-pressed={active}
                onClick={() => onChange({ ...presetGrade })}
                className={`rounded-lg border px-3 py-2 text-left text-xs font-medium transition-colors ${
                  active
                    ? 'border-[#141413] bg-[#141413] text-white'
                    : 'border-[#E6E3DD] bg-white text-[#141413] hover:bg-[#FAF9F7]'
                }`}
              >
                {name}
              </button>
            );
          })}
        </div>
      </div>

      {/* Basic Correction Sliders */}
      <div className="space-y-3.5 border-t border-[#EFECE7] pt-4">
        <h3 className="text-xs font-semibold text-[#141413]">Basic correction</h3>

        {(
          [
            ['exposure', 'Exposure', -50, 50, grade.exposure, ''],
            ['contrast', 'Contrast', -50, 50, grade.contrast, ''],
            ['saturation', 'Saturation', -100, 100, grade.saturation, ''],
            ['temperature', 'Temperature', -50, 50, grade.temperature, ''],
            ['vignette', 'Vignette', 0, 100, grade.vignette, '%'],
          ] as const
        ).map(([key, label, min, max, value, suffix]) => (
          <div key={key} className="space-y-1">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor={`lumetri-${key}`} className="font-medium text-[#141413]">
                {label}
              </label>
              <span className="font-mono text-[11px] tabular-nums text-[#6B6862]">
                {value > 0 && key !== 'vignette' ? `+${value}` : value}
                {suffix}
              </span>
            </div>
            <input
              id={`lumetri-${key}`}
              type="range"
              min={min}
              max={max}
              value={value}
              onChange={(e) => updateField(key, Number(e.target.value))}
              className="w-full accent-[#141413]"
            />
          </div>
        ))}
      </div>
    </div>
  );
}

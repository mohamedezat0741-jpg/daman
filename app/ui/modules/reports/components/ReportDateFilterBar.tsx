import { useEffect, useMemo, useState } from 'react';
import type { ReportComparisonMode, ReportFilters } from '../../../../shared/types/ipc.js';
import { buildComparisonLabel } from '../report-comparison.utils.js';
import { buildCurrentPeriodLabel, buildDateRange, normalizeReportFilters, REPORT_PRESETS, type ReportPresetKey, validateReportDateRange } from '../report-filter.utils.js';

type Props = {
  filters: ReportFilters;
  compareMode: ReportComparisonMode;
  onFiltersChange: (filters: ReportFilters) => void;
  onCompareModeChange: (mode: ReportComparisonMode) => void;
  onRefresh: () => void;
};

export function ReportDateFilterBar({ filters, compareMode, onFiltersChange, onCompareModeChange, onRefresh }: Props) {
  const normalized = useMemo(() => normalizeReportFilters(filters), [filters]);
  const selectedPreset = normalized.presetKey;
  const [customFrom, setCustomFrom] = useState(filters.from ?? '');
  const [customTo, setCustomTo] = useState(filters.to ?? '');
  const [customError, setCustomError] = useState('');
  const [draftPreset, setDraftPreset] = useState<ReportPresetKey>(selectedPreset);

  useEffect(() => {
    setCustomFrom(filters.from ?? '');
    setCustomTo(filters.to ?? '');
    setDraftPreset(selectedPreset);
  }, [filters.from, filters.to, selectedPreset]);

  const hasDraftChanges = customFrom !== (filters.from ?? '') || customTo !== (filters.to ?? '');
  const displayedPreset = hasDraftChanges ? draftPreset : selectedPreset;
  const periodLabel = buildCurrentPeriodLabel(normalized.filters);
  const comparisonLabel = buildComparisonLabel(normalized.filters, compareMode);

  const commitCustomRange = (nextFrom: string, nextTo: string) => {
    const validation = validateReportDateRange(nextFrom, nextTo);
    if (!validation.valid) {
      setCustomError(validation.error);
      return;
    }
    setCustomError('');
    onFiltersChange({ from: nextFrom, to: nextTo, compare: filters.compare });
  };

  const handlePresetClick = (preset: ReportPresetKey) => {
    if (preset === 'custom') return;
    const range = buildDateRange(preset);
    setCustomError('');
    setDraftPreset(preset);
    onFiltersChange({ ...range, compare: filters.compare });
  };

  return (
    <div className="rounded-3xl border border-slate-800/80 bg-slate-950/70 p-4 shadow-inner shadow-black/10">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-900/40 bg-emerald-950/15 px-4 py-3">
        <div>
          <div className="text-xs font-semibold tracking-[0.18em] text-emerald-300/80">REPORT PERIOD</div>
          <div className="mt-1 text-sm font-semibold text-white">{periodLabel}</div>
          {comparisonLabel ? <div className="mt-1 text-xs text-slate-400">{comparisonLabel}</div> : null}
        </div>
        <div className="rounded-full border border-slate-700 bg-slate-900 px-3 py-1 text-xs text-slate-300">
          الحالة: {REPORT_PRESETS.find((preset) => preset.key === displayedPreset)?.label ?? 'مخصص'}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {REPORT_PRESETS.map((preset) => (
          <button
            key={preset.key}
            type="button"
            className={`rounded-2xl px-3 py-2 text-sm font-semibold transition ${displayedPreset === preset.key ? 'bg-emerald-600 text-white' : 'border border-slate-700 bg-slate-900 text-slate-200 hover:border-emerald-500 hover:bg-slate-800'}`}
            onClick={() => handlePresetClick(preset.key)}
          >
            {preset.label}
          </button>
        ))}
      </div>

      <div className="mt-4 grid items-end gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-xs text-slate-400">
            من
            <input
              type="date"
              className="w-full rounded-2xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 outline-none focus:border-emerald-500"
              value={customFrom}
              onChange={(event) => {
                const nextFrom = event.target.value;
                setCustomFrom(nextFrom);
                setDraftPreset('custom');
                if (nextFrom && customTo) commitCustomRange(nextFrom, customTo);
              }}
            />
          </label>
          <label className="space-y-1 text-xs text-slate-400">
            إلى
            <input
              type="date"
              className="w-full rounded-2xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 outline-none focus:border-emerald-500"
              value={customTo}
              onChange={(event) => {
                const nextTo = event.target.value;
                setCustomTo(nextTo);
                setDraftPreset('custom');
                if (customFrom && nextTo) commitCustomRange(customFrom, nextTo);
              }}
            />
          </label>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="rounded-2xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-500"
            onClick={() => commitCustomRange(customFrom, customTo)}
          >
            تطبيق يدوي
          </button>
          <button type="button" className="rounded-2xl border border-slate-700 px-4 py-2 text-sm font-semibold text-slate-100 hover:bg-slate-900" onClick={onRefresh}>تحديث</button>
        </div>
      </div>

      {customError ? <div className="mt-3 text-xs text-rose-300">{customError}</div> : null}
      {!customError && hasDraftChanges ? <div className="mt-3 text-xs text-amber-300">أي تعديل يدوي يتحول مباشرة إلى حالة "مخصص" ويظل مرتبطًا بنفس فلاتر التقرير الحالية.</div> : null}

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button
          type="button"
          className={`rounded-2xl px-4 py-2 text-sm font-semibold transition ${compareMode === 'none' ? 'bg-slate-800 text-slate-100' : 'border border-slate-700 bg-slate-900 text-slate-200 hover:border-emerald-500 hover:bg-slate-800'}`}
          onClick={() => onCompareModeChange('none')}
        >
          بدون مقارنة
        </button>
        <button
          type="button"
          className={`rounded-2xl px-4 py-2 text-sm font-semibold transition ${compareMode === 'previous_period' ? 'bg-emerald-600 text-white' : 'border border-slate-700 bg-slate-900 text-slate-200 hover:border-emerald-500 hover:bg-slate-800'}`}
          onClick={() => onCompareModeChange('previous_period')}
        >
          مقارنة بالفترة السابقة
        </button>
      </div>
    </div>
  );
}

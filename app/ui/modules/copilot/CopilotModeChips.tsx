// Phase 117B: DAMAN Copilot mode chips — a few contextual suggestions (NOT a button grid). Pure
// presentational; static labels only in this phase, no execution.
const COPILOT_MODE_CHIPS = ['حلل المخزون', 'راجع ربح منتج', 'استيراد منتجات', 'ربط صور'];

export function CopilotModeChips() {
  return (
    <div className="flex flex-wrap gap-1">
      {COPILOT_MODE_CHIPS.map((chip) => (
        <span key={chip} className="rounded-full border border-slate-700 bg-slate-900/60 px-2 py-0.5 text-[10px] text-slate-300">{chip}</span>
      ))}
    </div>
  );
}

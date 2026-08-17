// Phase 117B: DAMAN Copilot safety bar — single compact strip replacing the repeated safety badges.
// Pure presentational, UI-only.
const COPILOT_SAFETY = [
  'لا تنفيذ بدون موافقة',
  'معاينة قبل التنفيذ',
  'قراءة وتحليل فقط',
];

export function CopilotSafetyBar() {
  return (
    <div className="rounded-lg border border-emerald-700/30 bg-emerald-950/20 px-2 py-1">
      <div className="flex flex-wrap gap-1 text-[9px] text-emerald-200/90">
        {COPILOT_SAFETY.map((line) => <span key={line} className="rounded-full border border-emerald-700/40 px-1.5 py-0.5">{line}</span>)}
      </div>
    </div>
  );
}

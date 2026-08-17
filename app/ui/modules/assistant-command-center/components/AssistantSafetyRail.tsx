// Phase 114B: presentational safety rail for the Assistant Command Center workspace. UI-only — no logic,
// no data calls, no execution. It makes the assistant's hard limits visible at all times.
const SAFETY_LINES = [
  'Read-only mode — وضع القراءة فقط',
  'Draft-only mode — مسودات فقط',
  'No auto-send — لا إرسال تلقائي',
  'No financial mutation — لا تعديل مالي',
  'Approval required for executable actions — أي إجراء تنفيذي يتطلب موافقة',
];

export function AssistantSafetyRail() {
  return (
    <div className="rounded-xl border border-emerald-700/30 bg-emerald-950/20 p-2">
      <div className="mb-1 text-[11px] font-bold text-emerald-100">حدود الأمان</div>
      <ul className="space-y-0.5 text-[10px] text-emerald-200/80">
        {SAFETY_LINES.map((line) => <li key={line}>• {line}</li>)}
      </ul>
    </div>
  );
}

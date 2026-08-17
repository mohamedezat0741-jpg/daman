// Phase 115B: DAMAN Copilot approval panel — STATIC placeholder. No approve/reject buttons, no approval
// calls. Real approval (via the existing approval / manual-handoff services) arrives in a later phase.
export function CopilotApprovalPanel() {
  return (
    <div className="rounded-xl border border-amber-700/30 bg-amber-950/20 p-3">
      <div className="text-[11px] font-bold text-amber-100">الموافقة قبل التنفيذ</div>
      <div className="mt-1 text-[11px] text-amber-200/80">أي إجراء تنفيذي سيحتاج موافقتك قبل التنفيذ.</div>
    </div>
  );
}

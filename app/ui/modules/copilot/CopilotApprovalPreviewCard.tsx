// Phase 117C: DAMAN Copilot approval PREVIEW card — visual only. It illustrates that a sensitive action
// will need approval, but it is NOT wired to any execution. The real approval lives in the import/image
// attach panels (116C). The checkbox here is a disabled visual only.
export function CopilotApprovalPreviewCard() {
  return (
    <div className="rounded-lg border border-amber-700/40 bg-amber-950/20 p-2 text-[10px] text-amber-100">
      <div className="font-bold">هذا الإجراء يحتاج موافقة</div>
      <label className="mt-1 flex items-center gap-2 text-amber-200/80">
        <input type="checkbox" disabled aria-disabled="true" className="cursor-not-allowed" />
        <span>راجع التفاصيل قبل التنفيذ</span>
      </label>
      <div className="mt-1 text-[9px] text-amber-200/70">عرض توضيحي فقط — التنفيذ من لوحة الإجراء المختصة.</div>
    </div>
  );
}

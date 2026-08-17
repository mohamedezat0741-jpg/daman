// Phase 117B: DAMAN Copilot capability hints — small contextual line, not primary buttons. Pure
// presentational, UI-only.
const COPILOT_HINTS = ['اكتب أمرك بالعربي', 'المعاينة قبل أي تنفيذ', 'الصلاحيات تحكم ما يمكن تنفيذه'];

export function CopilotCapabilityHints() {
  return (
    <div className="text-[9px] text-slate-500">
      {COPILOT_HINTS.map((hint, index) => (
        <span key={hint}>{index > 0 ? ' · ' : ''}{hint}</span>
      ))}
    </div>
  );
}

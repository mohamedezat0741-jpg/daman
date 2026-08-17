// Phase 115G: DAMAN Copilot import issues panel — pure presentational, READ-ONLY. No fix/apply button, no
// auto-correction. Props only.
interface CopilotImportIssue {
  sourceFile: string;
  rowNumber: number;
  reason: string;
  preview: string;
}

interface CopilotImportIssuesPanelProps {
  issues: CopilotImportIssue[];
  readyToImport: boolean;
}

const MAX_ISSUES = 8;

export function CopilotImportIssuesPanel({ issues, readyToImport }: CopilotImportIssuesPanelProps) {
  return (
    <div className="rounded-lg border border-slate-700/70 bg-slate-900/50 p-2">
      <div className="mb-1 text-[11px] font-bold text-slate-200">المشاكل والتحذيرات</div>
      {!readyToImport ? (
        <div className="mb-1 rounded border border-rose-700/40 bg-rose-950/20 px-2 py-1 text-[10px] text-rose-200">
          تم منع التنفيذ لأن المعاينة تحتوي على مشاكل يجب حلها.
        </div>
      ) : null}
      {issues.length === 0 ? (
        <div className="text-[10px] text-slate-500">لا توجد مشاكل في المعاينة.</div>
      ) : (
        <ul className="space-y-0.5 text-[10px] text-amber-200/90">
          {issues.slice(0, MAX_ISSUES).map((issue, index) => (
            <li key={`${issue.sourceFile}-${issue.rowNumber}-${index}`}>
              {issue.sourceFile} · صف {issue.rowNumber}: {issue.reason} — <span className="text-slate-400">{issue.preview}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

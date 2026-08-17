// Presentational-only. Builds copyable handoff reports from already-available session data:
// a workspace snapshot, an issue report from the last failed run, and a next-prompt for Claude.
// Clipboard only — no file export/write, no IPC, no execution.
import { useState } from 'react';
import type { DevAssistantOverview, DevAssistantToolAvailability } from '@shared/types/ipc';
import type { DevHistoryItem } from '../dev-history.types';
import { copyToClipboard, formatIssueReport, formatNextClaudePrompt, formatWorkspaceReport } from '../dev-history.report';

export function WorkspaceReports({
  history,
  selectedCount,
  overview,
  toolAvailability,
  gitSummary
}: {
  history: DevHistoryItem[];
  selectedCount: number;
  overview?: DevAssistantOverview;
  toolAvailability?: DevAssistantToolAvailability;
  gitSummary?: string;
}) {
  const [copied, setCopied] = useState<string | null>(null);
  const flash = (key: string) => {
    setCopied(key);
    if (typeof window !== 'undefined') window.setTimeout(() => setCopied((current) => (current === key ? null : current)), 1500);
  };

  const ctx = {
    projectName: overview?.summary?.projectName,
    rootPath: overview?.summary?.rootPath,
    rootValid: overview?.rootStatus?.isSavedRootValid,
    gitSummary,
    node: toolAvailability?.environment?.node?.version,
    npm: toolAvailability?.environment?.npm?.version,
    git: toolAvailability?.environment?.git?.version,
    openaiConfigured: toolAvailability?.openai?.configured,
    scriptsCount: overview?.summary?.packageScriptsCount,
    selectedCount,
    history
  };
  const lastFailed = history.find((item) => item.status === 'fail') || null;

  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4">
      <h3 className="mb-1 text-lg font-bold">التقارير والتصدير</h3>
      <p className="mb-3 text-xs text-slate-400">نسخ إلى الحافظة فقط — لا يتم حفظ أي ملف. التقارير مبنية على بيانات هذه الجلسة.</p>
      <div className="flex flex-wrap gap-2 text-[11px]">
        <button onClick={() => copyToClipboard(formatWorkspaceReport(ctx)).then(() => flash('ws'))} className="rounded-lg border border-cyan-700 px-2 py-1 text-cyan-200">{copied === 'ws' ? 'تم النسخ' : 'نسخ تقرير مساحة العمل'}</button>
        <button onClick={() => { if (lastFailed) copyToClipboard(formatIssueReport(lastFailed)).then(() => flash('issue')); }} disabled={!lastFailed} className="rounded-lg border border-amber-700 px-2 py-1 text-amber-200 disabled:opacity-40">{copied === 'issue' ? 'تم النسخ' : 'نسخ تقرير آخر مشكلة'}</button>
        <button onClick={() => copyToClipboard(formatNextClaudePrompt(ctx)).then(() => flash('prompt'))} className="rounded-lg border border-emerald-700 px-2 py-1 text-emerald-200">{copied === 'prompt' ? 'تم النسخ' : 'نسخ موجّه Claude التالي'}</button>
      </div>
    </div>
  );
}

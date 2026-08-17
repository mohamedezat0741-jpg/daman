// Presentational-only. Detail view for a single history entry: status, risk, approval,
// files-changed, command, duration, summary, expandable full output, next action, and a
// copy-decision-summary action. run_task entries show an explicit proposal/audit-only
// banner so the operator never assumes files were written. No actions beyond clipboard copy.
import { useState } from 'react';
import type { DevHistoryItem, DevHistoryStatus } from '../dev-history.types';
import type { DevToolRisk } from '../dev-tools.catalog';
import { copyToClipboard, formatDecisionSummary } from '../dev-history.report';

const STATUS_LABEL: Record<DevHistoryStatus, string> = {
  pass: 'ناجح',
  fail: 'فشل',
  warning: 'تحذير',
  info: 'معلومة'
};

const STATUS_CLASS: Record<DevHistoryStatus, string> = {
  pass: 'border-emerald-800 text-emerald-200',
  fail: 'border-red-800 text-red-300',
  warning: 'border-amber-800 text-amber-200',
  info: 'border-slate-700 text-slate-300'
};

const RISK_LABEL: Record<DevToolRisk, string> = {
  'read-only': 'قراءة فقط',
  'safe-write': 'كتابة آمنة',
  destructive: 'تدميري',
  network: 'شبكة'
};

export function CommandResultViewer({ item }: { item: DevHistoryItem }) {
  const [copied, setCopied] = useState(false);

  const copyDecision = () => {
    copyToClipboard(formatDecisionSummary(item)).then(() => {
      setCopied(true);
      if (typeof window !== 'undefined') window.setTimeout(() => setCopied(false), 1500);
    });
  };

  return (
    <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-sm text-slate-300">
      {item.kind === 'run_task' ? (
        <div className="rounded-lg border border-cyan-800 bg-cyan-950/20 px-3 py-2 text-xs text-cyan-100">
          نتيجة اقتراح/تدقيق فقط — لم تُكتب أي ملفات ولم يُنفَّذ أي تغيير تلقائي.
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-2 text-[11px]">
        <span className={`rounded-full border px-2 py-0.5 ${STATUS_CLASS[item.status]}`}>{STATUS_LABEL[item.status]}</span>
        <span className="rounded-full border border-slate-700 px-2 py-0.5 text-slate-300">{RISK_LABEL[item.riskLevel]}</span>
        <span className={`rounded-full border px-2 py-0.5 ${item.approvalRequired ? 'border-amber-800 text-amber-200' : 'border-slate-800 text-slate-500'}`}>
          {item.approvalRequired ? 'يتطلب موافقة' : 'لا يتطلب موافقة'}
        </span>
        <span className={`rounded-full border px-2 py-0.5 ${item.filesChanged ? 'border-amber-800 text-amber-200' : 'border-slate-800 text-slate-500'}`}>
          {item.filesChanged ? 'غيّر ملفات' : 'لم يغيّر ملفات'}
        </span>
        <button onClick={copyDecision} className="rounded-lg border border-slate-700 px-2 py-0.5 text-slate-200">{copied ? 'تم النسخ' : 'نسخ ملخص القرار'}</button>
      </div>

      <div className="grid gap-2 text-xs text-slate-400 md:grid-cols-2">
        {item.command ? <div>الأمر: <span className="text-slate-200">{item.command}</span></div> : null}
        {typeof item.durationMs === 'number' ? <div>المدة: <span className="text-slate-200">{item.durationMs} مللي ثانية</span></div> : null}
      </div>

      <div>
        <div className="mb-1 text-xs text-slate-500">الملخص</div>
        <div className="text-sm text-slate-200">{item.summary}</div>
      </div>

      {item.output ? (
        <details className="rounded-lg border border-slate-800 bg-slate-900/60 p-2">
          <summary className="cursor-pointer text-xs text-cyan-300">عرض المخرجات الكاملة</summary>
          <pre className="mt-2 max-h-[320px] overflow-auto whitespace-pre-wrap text-xs text-slate-200">{item.output}</pre>
        </details>
      ) : null}

      {item.nextAction ? (
        <div className="rounded-lg border border-slate-800 bg-slate-900/40 px-3 py-2 text-xs text-slate-300">
          الإجراء المقترح: {item.nextAction}
        </div>
      ) : null}
    </div>
  );
}

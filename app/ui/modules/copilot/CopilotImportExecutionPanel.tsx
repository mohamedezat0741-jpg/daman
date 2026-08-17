import { useState } from 'react';

// Phase 115I-2: DAMAN Copilot import EXECUTION panel — approval-gated. It is pure presentational: it owns
// only a local approval checkbox and calls the parent's onExecute (which calls importProductsFromSession).
// It never touches the bridge/services itself, never opens a picker, never attaches images.
interface CopilotImportExecutionResult {
  rows?: number;
  created?: number;
  updated?: number;
  inventoryAdjusted?: number;
}

interface CopilotImportExecutionPanelProps {
  hasAnalysis: boolean;
  readyToImport: boolean;
  executionStatus: string;
  executionResult: CopilotImportExecutionResult | null;
  executionError: string | null;
  onExecute: () => void;
}

const BLOCK_REASON_LABEL: Record<string, string> = {
  no_session: 'لا توجد جلسة معاينة صالحة. أعد المعاينة.',
  not_ready_to_import: 'المعاينة غير جاهزة للتنفيذ.',
  session_not_found: 'انتهت جلسة المعاينة. أعد المعاينة.',
  session_consumed: 'تم تنفيذ هذه الجلسة مسبقًا. أعد المعاينة.',
  session_expired: 'انتهت صلاحية جلسة المعاينة. أعد المعاينة.',
  recheck_not_ready: 'تغيّرت نتيجة الفحص عند إعادة التحقق. أعد المعاينة.',
  import_failed: 'تعذّر التنفيذ. أعد المحاولة لاحقًا.',
};

export function CopilotImportExecutionPanel({ hasAnalysis, readyToImport, executionStatus, executionResult, executionError, onExecute }: CopilotImportExecutionPanelProps) {
  const [approved, setApproved] = useState(false);

  if (!hasAnalysis) {
    return <div className="rounded-lg border border-slate-700/70 bg-slate-900/50 p-2 text-[10px] text-slate-500">ابدأ بمعاينة ملف المنتجات أولًا.</div>;
  }
  if (!readyToImport) {
    return (
      <div className="rounded-lg border border-rose-700/40 bg-rose-950/20 p-2 text-[10px] text-rose-200">لا يمكن تنفيذ الاستيراد لأن المعاينة تحتوي على مشاكل.</div>
    );
  }

  const importing = executionStatus === 'importing';
  const success = executionStatus === 'success';
  const canExecute = approved && !importing && !success;

  return (
    <div className="rounded-lg border border-slate-700/70 bg-slate-900/50 p-2 text-[10px] text-slate-300">
      <div className="text-[11px] font-bold text-slate-200">تنفيذ الاستيراد</div>
      <ul className="mt-1 list-disc space-y-0.5 pr-4 text-slate-400">
        <li>راجعت عدد الصفوف.</li>
        <li>راجعت الأخطاء والتحذيرات.</li>
        <li>أوافق أن التنفيذ سيتم عبر خدمات DAMAN الموجودة.</li>
        <li>أعلم أن ربط الصور غير متاح في هذه المرحلة.</li>
      </ul>

      <label className="mt-2 flex items-start gap-2 text-slate-200">
        <input type="checkbox" checked={approved} onChange={(event) => setApproved(event.target.checked)} disabled={success} className="mt-0.5" />
        <span>أوافق على تنفيذ الاستيراد بناءً على هذه المعاينة</span>
      </label>

      <div className="mt-2">
        <button type="button" onClick={onExecute} disabled={!canExecute} className="rounded-lg bg-cyan-600 px-3 py-1.5 text-[11px] font-bold text-white disabled:opacity-50">تنفيذ الاستيراد الآن</button>
      </div>

      {importing ? <div className="mt-1 text-slate-400">جارٍ التنفيذ عبر خدمات DAMAN...</div> : null}
      {success && executionResult ? (
        <div className="mt-1 rounded border border-emerald-700/40 bg-emerald-950/20 px-2 py-1 text-emerald-200">
          تم الاستيراد — صفوف: {executionResult.rows ?? '—'} · جديدة: {executionResult.created ?? '—'} · محدّثة: {executionResult.updated ?? '—'} · مخزون: {executionResult.inventoryAdjusted ?? '—'}
        </div>
      ) : null}
      {(executionStatus === 'blocked' || executionStatus === 'error') ? (
        <div className="mt-1 rounded border border-rose-700/40 bg-rose-950/20 px-2 py-1 text-rose-200">{BLOCK_REASON_LABEL[executionError ?? ''] ?? 'تعذّر التنفيذ. أعد المعاينة.'}</div>
      ) : null}

      <div className="mt-2 space-y-0.5 text-[9px] text-amber-200/80">
        <div>التنفيذ يتم عبر خدمات DAMAN الموجودة فقط.</div>
        <div>لا يوجد تعديل مباشر في قاعدة البيانات من Copilot.</div>
        <div>لا يتم ربط الصور في هذه المرحلة.</div>
        <div>لن يتم فتح اختيار ملف جديد عند التنفيذ.</div>
      </div>
    </div>
  );
}

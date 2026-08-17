import { useCopilotImportPreview } from './useCopilotImportPreview';
import { CopilotImportDraftSummary } from './CopilotImportDraftSummary';
import { CopilotImportRowsPreview } from './CopilotImportRowsPreview';
import { CopilotImportIssuesPanel } from './CopilotImportIssuesPanel';
import { CopilotImageMappingPreview } from './CopilotImageMappingPreview';
import { CopilotImportExecutionPanel } from './CopilotImportExecutionPanel';
import { CopilotImageAttachPanel } from './CopilotImageAttachPanel';

// Phase 115F→115I-2: DAMAN Copilot product-import. PREVIEW uses the read-only session analyze bridge;
// EXECUTION (the panel below) is approval-gated and runs ONLY the same cached session via the hook. No new
// picker, no media attach, no DB write from Copilot.
const STATUS_LABEL: Record<string, string> = {
  idle: 'بانتظار اختيار ملف',
  analyzing: 'جارٍ التحليل...',
  ready: 'جاهز للاستيراد (معاينة)',
  blocked: 'غير جاهز — توجد مشاكل',
  error: 'تعذّر التحليل',
  canceled: 'تم الإلغاء',
};

export function CopilotImportPreview() {
  const { status, analysis, error, expiresAt, rowCount, validRows, issueCount, executionStatus, executionResult, executionError, runPreview, executeImport } = useCopilotImportPreview();

  return (
    <div className="rounded-lg border border-slate-700/70 bg-slate-900/50 p-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12px] font-bold text-slate-200">معاينة استيراد المنتجات</span>
        <span className="rounded-full border border-cyan-700/40 px-1.5 py-0.5 text-[9px] text-cyan-200/80">معاينة ثم موافقة</span>
      </div>
      <div className="mt-1 text-[10px] text-slate-400">الحالة: {STATUS_LABEL[status] ?? status}</div>
      {expiresAt ? <div className="text-[10px] text-slate-500">جلسة المعاينة صالحة حتى {expiresAt}</div> : null}
      {status === 'error' && error ? <div className="mt-1 text-[10px] text-rose-300">تعذّر التحليل: {error}</div> : null}

      {analysis ? (
        <div className="mt-2 space-y-1.5">
          <CopilotImportDraftSummary totalRows={rowCount} validRows={validRows} issueCount={issueCount} readyToImport={analysis.readyToImport} />
          <CopilotImportRowsPreview rows={analysis.rowsPreview} />
          <CopilotImportIssuesPanel issues={analysis.issuesPreview} readyToImport={analysis.readyToImport} />
          <CopilotImageMappingPreview rows={analysis.rowsPreview} />
          <CopilotImageAttachPanel />
          <CopilotImportExecutionPanel
            hasAnalysis={Boolean(analysis)}
            readyToImport={analysis.readyToImport}
            executionStatus={executionStatus}
            executionResult={executionResult}
            executionError={executionError}
            onExecute={executeImport}
          />
        </div>
      ) : null}

      <div className="mt-2 flex flex-wrap gap-1.5">
        <button type="button" onClick={runPreview} disabled={status === 'analyzing'} className="rounded-lg border border-cyan-700/50 bg-cyan-900/40 px-2 py-1 text-[10px] text-cyan-100 hover:bg-cyan-800 disabled:opacity-50">اختيار ملف للمعاينة</button>
      </div>

      <div className="mt-2 text-[10px] text-slate-500">المعاينة لا تنفّذ شيئًا — التنفيذ يتطلب موافقة صريحة في لوحة التنفيذ أعلاه.</div>
    </div>
  );
}

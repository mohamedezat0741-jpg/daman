import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import type { PreviewResult } from '../components/supplier-acceptance-view-types';
import type { FlowPatch } from '../workspace/acceptance-flow';
import { daman, ensureOk } from './cockpit-shared';

// MKI-15X: the STANDALONE bottom Approval Bar of the Focus Workspace. It is the only approve surface in the
// cockpit and never sits inside a table. All gates from MKI-14/15 hold unchanged: reconciliation must balance,
// the preview must not be expired, an explicit confirmation is required, approve:true is always sent, and the
// server re-verifies file hash + template version + count and stamps the actor from the session. No escape hatch.

interface ApproveResult { status: string; message: string }

export function SupplierApprovalBar({ preview, patchFlow, onStatus }: {
  preview: PreviewResult | null;
  patchFlow: (patch: FlowPatch) => void;
  onStatus: (tone: 'ok' | 'error' | 'neutral', message: string) => void;
}) {
  const [confirmChecked, setConfirmChecked] = useState(false);
  const rec = preview?.diagnostics.reconciliation;
  const reconciliationHolds = rec?.holds === true;

  const approveMutation = useMutation({
    mutationFn: async (): Promise<ApproveResult> => {
      if (!preview) throw new Error('لا توجد معاينة.');
      if (!reconciliationHolds) throw new Error('معادلة المطابقة غير متوازنة — الاعتماد محظور بلا تجاوز.');
      if (Date.now() > Date.parse(preview.expiresAt)) { patchFlow({ preview: null, suggestions: null }); setConfirmChecked(false); throw new Error('انتهت صلاحية المعاينة — أنشئ معاينة جديدة.'); }
      return ensureOk<ApproveResult>(await daman().mobileKnowledgeApproveSupplierAcceptance({
        previewId: preview.previewId, approve: true,
        fileSha256: preview.provenance.fileSha256, templateVersion: preview.provenance.templateVersion, acceptedRowCount: preview.expectedWriteCount,
      }));
    },
    onSuccess: (d) => {
      onStatus(d.status === 'accepted' ? 'ok' : 'neutral', `${d.status}: ${d.message}`);
      if (d.status === 'accepted' || d.status === 'already_accepted') { patchFlow({ preview: null, suggestions: null, intake: null }); setConfirmChecked(false); }
    },
    onError: (e) => onStatus('error', (e as Error).message),
  });
  const reconcileMutation = useMutation({
    mutationFn: async (): Promise<{ status: string }> => {
      if (!preview) throw new Error('لا توجد معاينة.');
      return ensureOk<{ status: string }>(await daman().mobileKnowledgeReconcileSupplierAcceptance({
        supplierId: preview.provenance.supplierId, fileSha256: preview.provenance.fileSha256,
        templateId: preview.provenance.templateId, templateVersion: preview.provenance.templateVersion,
      }));
    },
    onSuccess: (d) => onStatus('neutral', `حالة المطابقة في السجل: ${d.status}`),
    onError: (e) => onStatus('error', (e as Error).message),
  });
  const rejectMutation = useMutation({
    mutationFn: async (): Promise<{ rejected: boolean }> => { if (!preview) throw new Error('لا توجد معاينة.'); return ensureOk<{ rejected: boolean }>(await daman().mobileKnowledgeRejectSupplierAcceptance({ previewId: preview.previewId })); },
    onSuccess: () => { patchFlow({ preview: null, suggestions: null }); setConfirmChecked(false); onStatus('neutral', 'أُلغيت المعاينة؛ لم تُكتب أي بيانات.'); },
    onError: (e) => onStatus('error', (e as Error).message),
  });

  const approveDisabled = !preview || !confirmChecked || !reconciliationHolds || approveMutation.isPending;

  return (
    <div data-section="approval-bar" className={`sticky bottom-3 z-20 rounded-3xl px-5 py-4 shadow-2xl shadow-black/40 ring-1 backdrop-blur ${
      !preview ? 'bg-slate-950/90 ring-slate-800' : reconciliationHolds ? 'bg-emerald-950/85 ring-emerald-800/70' : 'bg-rose-950/90 ring-rose-700'
    }`}>
      {!preview ? (
        <div className="text-sm font-bold text-slate-400">شريط الاعتماد — يُفعَّل بعد إنشاء معاينة صالحة.</div>
      ) : (
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <div className="min-w-0 flex-1">
            <div className={`text-sm font-black ${reconciliationHolds ? 'text-emerald-100' : 'text-rose-100'}`}>
              {reconciliationHolds ? `جاهز: ${preview.expectedWriteCount} حقيقة جديدة ستُكتب عند الاعتماد` : 'معادلة المطابقة غير متوازنة — الاعتماد محظور ولا يوجد أي تجاوز'}
            </div>
            {rec ? <div className="mt-0.5 font-mono text-xs text-slate-300" dir="ltr">{rec.acceptedDistinctFacts} accepted + {rec.skippedDuplicates} skipped + {rec.rejectedRows} rejected = {rec.analyzedCandidateRows} analyzed</div> : null}
            <label className="mt-2 flex items-start gap-2 text-xs leading-6 text-slate-200">
              <input type="checkbox" className="mt-1" checked={confirmChecked} onChange={(e) => setConfirmChecked(e.target.checked)} disabled={!reconciliationHolds} />
              <span>أؤكد مراجعة المشكلات والصفوف — الحفظ يمر حصريًا عبر مستورد MKI-9D المعتمد، ولا يُنشأ منتج ولا يتغير مخزون أو سعر.</span>
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => approveMutation.mutate()} disabled={approveDisabled}
              className="rounded-2xl bg-emerald-600 px-6 py-3 text-sm font-black text-white hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-40">
              {approveMutation.isPending ? 'جارٍ الاعتماد…' : 'اعتماد الملف'}
            </button>
            <button type="button" onClick={() => reconcileMutation.mutate()} disabled={reconcileMutation.isPending}
              className="rounded-2xl bg-slate-900/80 px-4 py-3 text-sm font-bold text-slate-200 hover:bg-slate-800 disabled:opacity-50">فحص السجل</button>
            <button type="button" onClick={() => rejectMutation.mutate()} disabled={rejectMutation.isPending}
              className="rounded-2xl bg-slate-900/80 px-4 py-3 text-sm font-bold text-rose-300 hover:bg-rose-950/60 disabled:opacity-50">إلغاء المعاينة</button>
          </div>
        </div>
      )}
    </div>
  );
}

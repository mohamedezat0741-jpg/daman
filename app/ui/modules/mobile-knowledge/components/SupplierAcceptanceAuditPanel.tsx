import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';

// Phase MKI-15 (Workstream E — السجل tab): READ-ONLY acceptance lifecycle lookup. Reuses the EXISTING MKI-14A
// reconcile bridge only (compatibility.view). Strictly click-gated (never on mount / never in a useEffect); it
// writes nothing, commits nothing, and touches no products/stock/price/POS/messaging surface.

const daman = () => (window as unknown as { daman: Record<string, (input: unknown) => Promise<{ ok: boolean; data?: unknown; error?: string }>> }).daman;
function ensureOk<T>(result: { ok: boolean; data?: unknown; error?: string }): T {
  if (!result.ok) throw new Error(result.error || 'حدث خطأ غير متوقع');
  return result.data as T;
}

interface ReconcileEvidence { started: boolean; factsCommitted: boolean; completed: boolean; events: Array<{ event: string; at: string }> }
interface ReconcileResult { status: 'not_accepted' | 'facts_committed_pending_audit' | 'completed'; acceptanceKey: string; evidence: ReconcileEvidence }

const STATUS_AR: Record<string, string> = {
  not_accepted: 'لم يُعتمد هذا الملف بعد',
  facts_committed_pending_audit: 'الحقائق كُتبت لكن سجل الإتمام ناقص — يحتاج مطابقة',
  completed: 'اعتماد مكتمل وموثق',
};

export function SupplierAcceptanceAuditPanel() {
  const [fileSha256, setFileSha256] = useState('');
  const [templateId, setTemplateId] = useState('');
  const [templateVersion, setTemplateVersion] = useState('');
  const [supplierId, setSupplierId] = useState('');
  const [result, setResult] = useState<ReconcileResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const lookupMutation = useMutation({
    mutationFn: async (): Promise<ReconcileResult> => {
      if (!fileSha256.trim() || !templateId.trim() || !templateVersion.trim()) throw new Error('أدخل fileSha256 وtemplateId وtemplateVersion (من شاشة القبول بعد المعاينة).');
      return ensureOk<ReconcileResult>(await daman().mobileKnowledgeReconcileSupplierAcceptance({
        supplierId: supplierId.trim() || undefined, fileSha256: fileSha256.trim(), templateId: templateId.trim(), templateVersion: templateVersion.trim(),
      }));
    },
    onSuccess: (d) => { setResult(d); setError(null); },
    onError: (e) => { setResult(null); setError((e as Error).message); },
  });

  return (
    <section data-section="acceptance-audit-log" className="rounded-2xl border border-slate-800 bg-slate-900/40 p-4 space-y-3 text-[11px] text-slate-300">
      <div>
        <div className="text-sm font-black text-slate-100">سجل دورة حياة القبول (قراءة فقط)</div>
        <div className="mt-1 text-[10px] text-slate-500">يقرأ أحداث دورة الحياة (approval_started / facts_committed / approval_completed) من سجل التدقيق الحالي — لا يكتب شيئًا ولا يعتمد شيئًا.</div>
      </div>

      <div className="grid gap-2 md:grid-cols-2">
        <label className="text-[10px] text-slate-400">File SHA-256
          <input value={fileSha256} onChange={(e) => setFileSha256(e.target.value)} dir="ltr" className="mt-1 w-full rounded-md border border-slate-700 bg-slate-950/60 px-2 py-1 font-mono text-[10px] text-slate-200" />
        </label>
        <label className="text-[10px] text-slate-400">Template ID
          <input value={templateId} onChange={(e) => setTemplateId(e.target.value)} dir="ltr" className="mt-1 w-full rounded-md border border-slate-700 bg-slate-950/60 px-2 py-1 font-mono text-[10px] text-slate-200" />
        </label>
        <label className="text-[10px] text-slate-400">Template Version
          <input value={templateVersion} onChange={(e) => setTemplateVersion(e.target.value)} dir="ltr" className="mt-1 w-full rounded-md border border-slate-700 bg-slate-950/60 px-2 py-1 font-mono text-[10px] text-slate-200" />
        </label>
        <label className="text-[10px] text-slate-400">Supplier ID (اختياري)
          <input value={supplierId} onChange={(e) => setSupplierId(e.target.value)} dir="ltr" className="mt-1 w-full rounded-md border border-slate-700 bg-slate-950/60 px-2 py-1 font-mono text-[10px] text-slate-200" />
        </label>
      </div>

      <button type="button" onClick={() => lookupMutation.mutate()} disabled={lookupMutation.isPending}
        className="rounded-lg border border-cyan-700 bg-cyan-900/30 px-3 py-1 text-cyan-100 hover:bg-cyan-900/50 disabled:opacity-50">
        {lookupMutation.isPending ? '…' : 'فحص السجل / Reconcile lookup'}
      </button>

      {error ? <div className="rounded-lg border border-rose-800/60 bg-rose-950/20 p-2 text-rose-200">{error}</div> : null}

      {result ? (
        <div className="rounded-xl border border-slate-800 bg-slate-950/40 p-3 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${result.status === 'completed' ? 'border-emerald-700 bg-emerald-900/40 text-emerald-100' : result.status === 'not_accepted' ? 'border-slate-700 bg-slate-800/60 text-slate-200' : 'border-amber-700 bg-amber-900/40 text-amber-100'}`}>{STATUS_AR[result.status] ?? result.status}</span>
            <span className="font-mono text-[10px] text-slate-500" dir="ltr">key: {result.acceptanceKey.slice(0, 16)}…</span>
          </div>
          {result.evidence.events.length ? (
            <table className="w-full text-[10px] text-slate-300">
              <thead><tr className="text-slate-500"><th className="px-1 text-start">الحدث</th><th className="px-1 text-start">الوقت</th></tr></thead>
              <tbody>
                {result.evidence.events.map((ev, i) => (
                  <tr key={`ev-${i}`} className="border-t border-slate-800"><td className="px-1 font-mono" dir="ltr">{ev.event}</td><td className="px-1 font-mono" dir="ltr">{ev.at}</td></tr>
                ))}
              </tbody>
            </table>
          ) : <div className="text-[10px] text-slate-500">لا أحداث مسجلة لهذا المفتاح.</div>}
        </div>
      ) : <div className="rounded-lg border border-dashed border-slate-700 bg-slate-950/30 p-3 text-center text-[10px] text-slate-500">انسخ SHA-256 وTemplate Version من شاشة القبول بعد المعاينة ثم افحص السجل.</div>}
    </section>
  );
}

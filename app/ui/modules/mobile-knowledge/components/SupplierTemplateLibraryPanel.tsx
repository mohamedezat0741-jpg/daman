import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';

// Phase MKI-12A: Template Library / Pilot Summary. Collapsed by default; strictly click-gated (never runs a bridge
// on mount / in a useEffect). READ-ONLY: it lists suppliers/templates and computes a data-quality report for a
// pasted sample. It creates no products, mutates no stock/price, runs no network/scrape, copies no remote images,
// and never approves anything. Prices/stock are ignored (out-of-scope). Compatibility candidates are not governed.

const daman = () => (window as unknown as { daman: Record<string, (input: unknown) => Promise<{ ok: boolean; data?: unknown; error?: string }>> }).daman;
function ensureOk<T>(result: { ok: boolean; data?: unknown; error?: string }): T {
  if (!result.ok) throw new Error(result.error || 'حدث خطأ غير متوقع');
  return result.data as T;
}

interface Supplier { id: string; supplierName: string; sourceKind: string }
interface Template { id: string; templateName: string; sourceType: string; routeType: string }
interface Quality { totalRows: number; detectedColumns: number; mappedColumns: number; unknownColumns: number; outOfScopeColumns: number; candidateCount: number; needsReviewCount: number; conflictCount: number; mappingCoveragePercent: number; safetyScore: number; recommendedStatus: string; notes: string[] }
interface QualityReport { templateId: string; typeMismatch: boolean; preview: { outOfScopeColumns: string[]; unknownColumns: string[] }; quality: Quality }
type Tone = 'neutral' | 'error' | 'ok';

export function SupplierTemplateLibraryPanel() {
  const [open, setOpen] = useState(false);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [templateId, setTemplateId] = useState('');
  const [text, setText] = useState('');
  const [report, setReport] = useState<QualityReport | null>(null);
  const [status, setStatus] = useState<{ tone: Tone; message: string } | null>(null);
  const fail = (e: unknown) => setStatus({ tone: 'error', message: (e as Error).message });

  const loadLibrary = useMutation({
    mutationFn: async (): Promise<{ suppliers: Supplier[]; templates: Template[] }> => {
      const s = ensureOk<{ suppliers: Supplier[] }>(await daman().mobileKnowledgeListSourceSuppliers({}));
      const t = ensureOk<{ templates: Template[] }>(await daman().mobileKnowledgeListSourceMappingTemplates({}));
      return { suppliers: s.suppliers, templates: t.templates };
    },
    onSuccess: (d) => { setSuppliers(d.suppliers); setTemplates(d.templates); setStatus({ tone: 'neutral', message: `المكتبة: ${d.suppliers.length} مورد، ${d.templates.length} قالب.` }); }, onError: fail,
  });
  const qualityMutation = useMutation({
    mutationFn: async (): Promise<QualityReport> => {
      if (!templateId) throw new Error('اختر قالبًا.');
      if (!text.trim()) throw new Error('الصق عينة من ملف المورد.');
      return ensureOk<QualityReport>(await daman().mobileKnowledgeGetSupplierQualityReport({ templateId, fileName: 'sample', rawText: text }));
    },
    onSuccess: (d) => { setReport(d); setStatus({ tone: d.quality.recommendedStatus === 'ready_for_review' ? 'ok' : 'neutral', message: `الجودة: ${d.quality.recommendedStatus} · تغطية ${d.quality.mappingCoveragePercent}%` }); }, onError: fail,
  });
  const copyReport = () => { if (report) void navigator.clipboard?.writeText(JSON.stringify(report, null, 2)); };
  const q = report?.quality ?? null;

  return (
    <section data-section="supplier-template-library" className="rounded-2xl border border-slate-800 bg-slate-900/40 p-4">
      <button type="button" onClick={() => setOpen((v) => !v)} className="flex w-full items-center justify-between text-start">
        <span className="text-sm font-black text-slate-100">Template Library & Pilot Summary — مكتبة القوالب وجودة الموردين</span>
        <span className="text-xs text-slate-400">{open ? '▲ إخفاء' : '▼ عرض'}</span>
      </button>

      {open ? (
        <div className="mt-4 space-y-3 text-[11px] text-slate-300">
          <div className="rounded-lg border border-amber-800/60 bg-amber-950/10 p-2 text-[10px] text-amber-200">
            Pilot metrics do not create products. Prices and stock are ignored. Compatibility candidates are not governed approvals. مقاييس قراءة فقط — لا حفظ ولا اعتماد.
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => loadLibrary.mutate()} disabled={loadLibrary.isPending} className="rounded-lg border border-cyan-700 bg-cyan-900/30 px-3 py-1 text-cyan-100 hover:bg-cyan-900/50 disabled:opacity-50">تحميل المكتبة</button>
            {report ? <button type="button" onClick={copyReport} className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1 text-slate-200 hover:bg-slate-800">Copy report JSON</button> : null}
          </div>

          {suppliers.length ? <div className="text-[10px] text-slate-400">الموردون: {suppliers.map((s) => `${s.supplierName} (${s.sourceKind})`).join(' · ')}</div> : null}
          {templates.length ? (
            <div className="space-y-0.5">
              {templates.map((t) => (
                <button key={t.id} type="button" onClick={() => setTemplateId(t.id)} className={`block w-full rounded-md border border-slate-800 bg-slate-950/40 px-2 py-1 text-start text-[10px] ${templateId === t.id ? 'text-cyan-200' : 'text-slate-300'}`}>{t.templateName} · {t.sourceType} · {t.routeType}{templateId === t.id ? ' ✓' : ''}</button>
              ))}
            </div>
          ) : null}

          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={4} placeholder="الصق عينة من ملف المورد لحساب الجودة…" className="w-full rounded-md border border-slate-700 bg-slate-950/60 p-2 font-mono text-[10px] text-slate-200" />
          <button type="button" onClick={() => qualityMutation.mutate()} disabled={qualityMutation.isPending || !templateId || !text.trim()} className="rounded-lg border border-cyan-700 bg-cyan-900/30 px-3 py-1 text-cyan-100 hover:bg-cyan-900/50 disabled:opacity-50">حساب الجودة</button>

          {status ? <div className={`rounded-lg border p-2 ${status.tone === 'error' ? 'border-rose-800/60 bg-rose-950/20 text-rose-200' : status.tone === 'ok' ? 'border-emerald-800/60 bg-emerald-950/20 text-emerald-200' : 'border-slate-700 bg-slate-950/40 text-slate-300'}`}>{status.message}</div> : null}

          {q ? (
            <div className="rounded-xl border border-slate-800 bg-slate-950/40 p-3 space-y-1">
              <div className="flex flex-wrap gap-1">
                <span className="rounded-full border border-slate-700 bg-slate-800/60 px-2 py-0.5">تغطية: {q.mappingCoveragePercent}%</span>
                <span className="rounded-full border border-slate-700 bg-slate-800/60 px-2 py-0.5">أمان: {q.safetyScore}</span>
                <span className="rounded-full border border-violet-700 bg-violet-900/40 px-2 py-0.5 text-violet-100">{q.recommendedStatus}</span>
              </div>
              <div className="text-[10px] text-slate-400">أعمدة: {q.detectedColumns} · مُطابقة: {q.mappedColumns} · غير معروفة: {q.unknownColumns} · خارج النطاق: {q.outOfScopeColumns}</div>
              <div className="text-[10px] text-slate-400">مرشحات: {q.candidateCount} · تحتاج مراجعة: {q.needsReviewCount} · تعارضات: {q.conflictCount}</div>
              {report?.preview.outOfScopeColumns.length ? <div className="rounded-lg border border-amber-800/60 bg-amber-950/10 p-2 text-[10px] text-amber-200">أعمدة سعر/مخزون مستبعَدة: {report.preview.outOfScopeColumns.join('، ')}</div> : null}
              {q.notes.length ? <ul className="list-disc ps-4 text-[10px] text-slate-400">{q.notes.map((n, i) => <li key={i}>{n}</li>)}</ul> : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

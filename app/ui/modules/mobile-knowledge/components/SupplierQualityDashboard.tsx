import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';

// Phase MKI-13A: Supplier Data Quality Dashboard. Collapsed by default; strictly click-gated (never runs a bridge
// on mount / in a useEffect). READ-ONLY and ADVISORY: it summarizes suppliers/templates and computes quality for a
// pasted sample. It creates no products, mutates no stock/price, runs no network/scrape, copies no remote images,
// and NEVER approves an import. Prices/stock are ignored (out-of-scope). Compatibility candidates are not governed.

const daman = () => (window as unknown as { daman: Record<string, (input: unknown) => Promise<{ ok: boolean; data?: unknown; error?: string }>> }).daman;
function ensureOk<T>(result: { ok: boolean; data?: unknown; error?: string }): T {
  if (!result.ok) throw new Error(result.error || 'حدث خطأ غير متوقع');
  return result.data as T;
}

interface Card { supplierId: string; supplierName: string; supplierCode: string | null; sourceKind: string; activeTemplateCount: number; inactiveTemplateCount: number; lastUsedAt: string | null; mappingCoveragePercent: number | null; safetyScore: number | null; unknownColumns: number | null; outOfScopeColumns: number | null; candidateCount: number | null; conflictCount: number; recommendedAction: string }
interface Dashboard { suppliers: Card[]; riskWarnings: string[]; conflictCount: number }
interface Template { id: string; templateName: string; sourceType: string }
interface TemplateSummary { templateId: string; typeMismatch: boolean; recommendedAction: string; quality: { mappingCoveragePercent: number; safetyScore: number; unknownColumns: number; outOfScopeColumns: number; candidateCount: number; conflictCount: number; recommendedStatus: string; notes: string[] } }
type Tone = 'neutral' | 'error' | 'ok';

const ACTION_TONE: Record<string, string> = {
  ready_for_real_files_with_review: 'border-emerald-700 bg-emerald-900/40 text-emerald-100',
  ready_for_review: 'border-cyan-700 bg-cyan-900/40 text-cyan-100',
  needs_mapping_improvement: 'border-amber-700 bg-amber-900/40 text-amber-100',
  conflict_review_required: 'border-rose-700 bg-rose-900/40 text-rose-100',
  unsafe_rejected: 'border-rose-800 bg-rose-950/40 text-rose-200',
  inactive: 'border-slate-700 bg-slate-800/60 text-slate-300',
};

export function SupplierQualityDashboard() {
  const [open, setOpen] = useState(false);
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [templateId, setTemplateId] = useState('');
  const [sample, setSample] = useState('');
  const [summary, setSummary] = useState<TemplateSummary | null>(null);
  const [status, setStatus] = useState<{ tone: Tone; message: string } | null>(null);
  const fail = (e: unknown) => setStatus({ tone: 'error', message: (e as Error).message });

  const loadDashboard = useMutation({
    mutationFn: async (): Promise<{ dashboard: Dashboard; templates: Template[] }> => {
      const d = ensureOk<Dashboard>(await daman().mobileKnowledgeGetSupplierQualityDashboard({}));
      const t = ensureOk<{ templates: Template[] }>(await daman().mobileKnowledgeListSourceMappingTemplates({}));
      return { dashboard: d, templates: t.templates };
    },
    onSuccess: (d) => { setDashboard(d.dashboard); setTemplates(d.templates); setStatus({ tone: 'neutral', message: `اللوحة: ${d.dashboard.suppliers.length} مورد.` }); }, onError: fail,
  });
  const templateQuality = useMutation({
    mutationFn: async (): Promise<TemplateSummary> => {
      if (!templateId) throw new Error('اختر قالبًا.');
      if (!sample.trim()) throw new Error('الصق عينة.');
      return ensureOk<TemplateSummary>(await daman().mobileKnowledgeGetSupplierTemplateQualitySummary({ templateId, rawText: sample, fileName: 'sample' }));
    },
    onSuccess: (d) => { setSummary(d); setStatus({ tone: 'neutral', message: `الجودة: ${d.recommendedAction}` }); }, onError: fail,
  });
  const copyDashboard = () => { if (dashboard) void navigator.clipboard?.writeText(JSON.stringify(dashboard, null, 2)); };

  return (
    <section data-section="supplier-quality-dashboard" className="rounded-2xl border border-slate-800 bg-slate-900/40 p-4">
      <button type="button" onClick={() => setOpen((v) => !v)} className="flex w-full items-center justify-between text-start">
        <span className="text-sm font-black text-slate-100">Supplier Quality Dashboard — لوحة جودة الموردين</span>
        <span className="text-xs text-slate-400">{open ? '▲ إخفاء' : '▼ عرض'}</span>
      </button>

      {open ? (
        <div className="mt-4 space-y-3 text-[11px] text-slate-300">
          <div className="rounded-lg border border-amber-800/60 bg-amber-950/10 p-2 text-[10px] text-amber-200 space-y-0.5">
            <div>This dashboard does not create products. Prices and stock are ignored.</div>
            <div>Supplier SKU is external only. Compatibility candidates are not governed approvals.</div>
            <div>Imports still require explicit approval in the Supplier Onboarding Wizard. Conflicts must be reviewed before approval.</div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => loadDashboard.mutate()} disabled={loadDashboard.isPending} className="rounded-lg border border-cyan-700 bg-cyan-900/30 px-3 py-1 text-cyan-100 hover:bg-cyan-900/50 disabled:opacity-50">Load dashboard / تحميل اللوحة</button>
            {dashboard ? <button type="button" onClick={copyDashboard} className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1 text-slate-200 hover:bg-slate-800">Copy dashboard JSON</button> : null}
          </div>

          {status ? <div className={`rounded-lg border p-2 ${status.tone === 'error' ? 'border-rose-800/60 bg-rose-950/20 text-rose-200' : 'border-slate-700 bg-slate-950/40 text-slate-300'}`}>{status.message}</div> : null}

          {dashboard ? (
            <div className="grid gap-2 md:grid-cols-2">
              {dashboard.suppliers.map((c) => (
                <div key={c.supplierId} className="rounded-xl border border-slate-800 bg-slate-950/40 p-3">
                  <div className="flex items-center justify-between">
                    <span className="font-black text-slate-100">{c.supplierName} <span className="text-slate-500">({c.sourceKind})</span></span>
                    <span className={`rounded-full border px-2 py-0.5 text-[10px] ${ACTION_TONE[c.recommendedAction] ?? 'border-slate-700 bg-slate-800/60'}`}>{c.recommendedAction}</span>
                  </div>
                  <div className="mt-1 text-[10px] text-slate-400">قوالب فعّالة: {c.activeTemplateCount} · غير فعّالة: {c.inactiveTemplateCount} · آخر استخدام: {c.lastUsedAt ? c.lastUsedAt.slice(0, 10) : '—'}</div>
                  {c.mappingCoveragePercent != null ? (
                    <div className="mt-1 flex flex-wrap gap-1">
                      <span className="rounded-full border border-slate-700 bg-slate-800/60 px-2 py-0.5">تغطية {c.mappingCoveragePercent}%</span>
                      <span className="rounded-full border border-slate-700 bg-slate-800/60 px-2 py-0.5">أمان {c.safetyScore}</span>
                      <span className="rounded-full border border-slate-700 bg-slate-800/60 px-2 py-0.5">غير معروفة {c.unknownColumns}</span>
                      <span className="rounded-full border border-slate-700 bg-slate-800/60 px-2 py-0.5">خارج النطاق {c.outOfScopeColumns}</span>
                      <span className="rounded-full border border-slate-700 bg-slate-800/60 px-2 py-0.5">تعارضات {c.conflictCount}</span>
                    </div>
                  ) : <div className="mt-1 text-[10px] text-slate-500">الصق عينة أدناه لحساب الجودة.</div>}
                </div>
              ))}
            </div>
          ) : null}

          <div className="rounded-xl border border-slate-800 bg-slate-950/40 p-3">
            <div className="font-black text-slate-200">جودة قالب من عينة (قراءة فقط)</div>
            <div className="mt-1 flex flex-wrap items-center gap-1">
              <select value={templateId} onChange={(e) => setTemplateId(e.target.value)} className="rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-slate-200"><option value="">— قالب</option>{templates.map((t) => <option key={t.id} value={t.id}>{t.templateName} ({t.sourceType})</option>)}</select>
              <button type="button" onClick={() => templateQuality.mutate()} disabled={templateQuality.isPending || !templateId || !sample.trim()} className="rounded-md border border-cyan-700 bg-cyan-900/30 px-2 py-1 text-cyan-100 hover:bg-cyan-900/50 disabled:opacity-50">حساب الجودة</button>
            </div>
            <textarea value={sample} onChange={(e) => setSample(e.target.value)} rows={3} placeholder="الصق عينة من ملف المورد…" className="mt-1 w-full rounded-md border border-slate-700 bg-slate-950/60 p-2 font-mono text-[10px] text-slate-200" />
            {summary ? (
              <div className="mt-1 rounded-lg border border-slate-800 bg-slate-900/50 p-2 text-[10px]">
                <span className={`rounded-full border px-2 py-0.5 ${ACTION_TONE[summary.recommendedAction] ?? ''}`}>{summary.recommendedAction}</span> · تغطية {summary.quality.mappingCoveragePercent}% · أمان {summary.quality.safetyScore} · تعارضات {summary.quality.conflictCount}
                {summary.quality.notes.length ? <ul className="mt-1 list-disc ps-4 text-slate-400">{summary.quality.notes.map((n, i) => <li key={i}>{n}</li>)}</ul> : null}
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </section>
  );
}

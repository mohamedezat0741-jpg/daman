import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';

// Phase MKI-11A: Supplier Onboarding & Field Mapping Wizard. Collapsed by default; strictly click-gated (never runs
// a bridge on mount / in a useEffect). It ONLY calls mobileKnowledge* onboarding bridges. It creates no products,
// mutates no stock/price, runs no network/scrape, copies no remote images. Analyze is a read-only preview; approve
// is disabled until a template + route + explicit confirmation are set, and always sends approve:true. Supplier SKU
// is an external reference only. Compatibility candidates are never governed approvals.

const daman = () => (window as unknown as { daman: Record<string, (input: unknown) => Promise<{ ok: boolean; data?: unknown; error?: string }>> }).daman;
function ensureOk<T>(result: { ok: boolean; data?: unknown; error?: string }): T {
  if (!result.ok) throw new Error(result.error || 'حدث خطأ غير متوقع');
  return result.data as T;
}

interface Supplier { id: string; supplierName: string; supplierCode: string | null; sourceKind: string }
interface Template { id: string; templateName: string; sourceType: string; routeType: string; supplierId: string | null }
type RouteType = 'accessory_facts' | 'mobile_profile_facts' | 'compatibility_studio_review' | 'needs_review_only' | 'reject';
interface Preview { detectedType: string; detectedColumns: string[]; accessoryRequirementCandidates: Array<{ deviceLabel: string; accessoryType: string; requirementKey: string; requirementValue: string; knowledgeStatus: string; mobileDeviceProfileId: string | null }>; compatibilityFactCandidates: Array<{ deviceLabel: string; factValue: string }>; unknownColumns: string[]; outOfScopeColumns: string[]; proposedRoutes: RouteType[] }
interface AnalyzeResult { sessionId: string; templateId: string; routeType: RouteType; typeMismatch: boolean; preview: Preview }

const KINDS = ['supplier', 'official', 'technician', 'imported_csv', 'imported_json', 'saved_html', 'user_verified', 'other'];
const SOURCE_TYPES = ['csv', 'json', 'xlsx', 'txt', 'saved_html'];
const ROUTES: RouteType[] = ['accessory_facts', 'compatibility_studio_review', 'needs_review_only'];
type Tone = 'neutral' | 'error' | 'ok';

export function SupplierOnboardingWizard() {
  const [open, setOpen] = useState(false);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [supForm, setSupForm] = useState({ supplierName: '', supplierCode: '', sourceKind: 'supplier' });
  const [tplForm, setTplForm] = useState({ templateName: '', sourceType: 'csv', routeType: 'accessory_facts', supplierId: '', mappingText: '{\n  "Accessory Type": "accessory_type",\n  "Brand": "brand",\n  "Model": "model",\n  "Connector": "connector",\n  "Retail Price": "out_of_scope",\n  "SKU": "supplier_sku_external"\n}' });
  const [text, setText] = useState('');
  const [templateId, setTemplateId] = useState('');
  const [analysis, setAnalysis] = useState<AnalyzeResult | null>(null);
  const [route, setRoute] = useState<RouteType>('needs_review_only');
  const [confirmChecked, setConfirmChecked] = useState(false);
  const [status, setStatus] = useState<{ tone: Tone; message: string } | null>(null);
  const fail = (error: unknown) => setStatus({ tone: 'error', message: (error as Error).message });

  const loadSuppliers = useMutation({
    mutationFn: async (): Promise<Supplier[]> => (ensureOk<{ suppliers: Supplier[] }>(await daman().mobileKnowledgeListSourceSuppliers({}))).suppliers,
    onSuccess: (d) => setSuppliers(d), onError: fail,
  });
  const createSupplier = useMutation({
    mutationFn: async (): Promise<{ id: string }> => {
      if (!supForm.supplierName.trim()) throw new Error('اسم المورد مطلوب.');
      return ensureOk<{ id: string }>(await daman().mobileKnowledgeCreateSourceSupplier({ supplierName: supForm.supplierName, supplierCode: supForm.supplierCode || undefined, sourceKind: supForm.sourceKind }));
    },
    onSuccess: () => { setStatus({ tone: 'ok', message: 'تم إنشاء المورد.' }); loadSuppliers.mutate(); }, onError: fail,
  });
  const loadTemplates = useMutation({
    mutationFn: async (): Promise<Template[]> => (ensureOk<{ templates: Template[] }>(await daman().mobileKnowledgeListSourceMappingTemplates({}))).templates,
    onSuccess: (d) => setTemplates(d), onError: fail,
  });
  const createTemplate = useMutation({
    mutationFn: async (): Promise<{ id: string }> => {
      if (!tplForm.templateName.trim()) throw new Error('اسم القالب مطلوب.');
      let mapping: Record<string, string>;
      try { mapping = JSON.parse(tplForm.mappingText); } catch { throw new Error('خريطة الأعمدة يجب أن تكون JSON صالحًا.'); }
      return ensureOk<{ id: string }>(await daman().mobileKnowledgeCreateSourceMappingTemplate({ templateName: tplForm.templateName, sourceType: tplForm.sourceType, routeType: tplForm.routeType, supplierId: tplForm.supplierId || undefined, mapping }));
    },
    onSuccess: () => { setStatus({ tone: 'ok', message: 'تم حفظ القالب.' }); loadTemplates.mutate(); }, onError: fail,
  });
  const deactivateTemplate = useMutation({
    mutationFn: async (id: string): Promise<{ deactivated: boolean }> => ensureOk<{ deactivated: boolean }>(await daman().mobileKnowledgeDeactivateSourceMappingTemplate({ id })),
    onSuccess: () => { setStatus({ tone: 'neutral', message: 'تم تعطيل القالب.' }); loadTemplates.mutate(); }, onError: fail,
  });
  const analyzeMutation = useMutation({
    mutationFn: async (): Promise<AnalyzeResult> => {
      if (!templateId) throw new Error('اختر قالبًا أولًا.');
      if (!text.trim()) throw new Error('الصق محتوى ملف المورد.');
      return ensureOk<AnalyzeResult>(await daman().mobileKnowledgeAnalyzeSourceWithTemplate({ templateId, fileName: 'paste', rawText: text }));
    },
    onSuccess: (d) => { setAnalysis(d); setRoute(d.routeType); setConfirmChecked(false); setStatus({ tone: d.typeMismatch ? 'error' : 'neutral', message: d.typeMismatch ? 'تنبيه: نوع الملف لا يطابق نوع القالب — أكد قبل الاعتماد.' : `تحليل عبر القالب: ${d.preview.accessoryRequirementCandidates.length} متطلب.` }); }, onError: fail,
  });
  const approveMutation = useMutation({
    mutationFn: async (): Promise<{ persisted: boolean; message: string }> => {
      if (!analysis) throw new Error('لا يوجد تحليل.');
      return ensureOk<{ persisted: boolean; message: string }>(await daman().mobileKnowledgeApproveSourceWithTemplateRoute({ templateId: analysis.templateId, sessionId: analysis.sessionId, route, approve: true }));
    },
    onSuccess: (d) => { setStatus({ tone: 'ok', message: `${d.message}${d.persisted ? '' : ' (لم تتم كتابة بيانات)'}` }); if (d.persisted) { setAnalysis(null); setConfirmChecked(false); } }, onError: fail,
  });

  const preview = analysis?.preview ?? null;
  const approveDisabled = !analysis || !confirmChecked || approveMutation.isPending;

  return (
    <section data-section="supplier-onboarding-wizard" className="rounded-2xl border border-slate-800 bg-slate-900/40 p-4">
      <button type="button" onClick={() => setOpen((v) => !v)} className="flex w-full items-center justify-between text-start">
        <span className="text-sm font-black text-slate-100">Supplier Onboarding & Mapping Wizard — إعداد المورّدين وخرائط الحقول</span>
        <span className="text-xs text-slate-400">{open ? '▲ إخفاء' : '▼ عرض'}</span>
      </button>

      {open ? (
        <div className="mt-4 space-y-3 text-[11px] text-slate-300">
          <div className="rounded-lg border border-amber-800/60 bg-amber-950/10 p-2 text-[10px] text-amber-200">
            This does not create products. لا يحدّث السعر أو المخزون، ولا يرسل واتساب/حملات. Supplier SKU is external reference only. مرشحات التوافق ليست اعتماد توافق نهائي. أعمدة السعر/المخزون خارج النطاق. الحقول غير المعروفة تحتاج مراجعة.
          </div>

          {/* 1) suppliers */}
          <div className="rounded-xl border border-slate-800 bg-slate-950/40 p-3">
            <div className="flex items-center justify-between">
              <span className="font-black text-slate-200">1) المورّدون</span>
              <button type="button" onClick={() => loadSuppliers.mutate()} disabled={loadSuppliers.isPending} className="rounded-md border border-slate-700 bg-slate-900 px-2 py-0.5 text-[10px] text-slate-200 hover:bg-slate-800 disabled:opacity-50">تحميل</button>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-1">
              <input value={supForm.supplierName} onChange={(e) => setSupForm({ ...supForm, supplierName: e.target.value })} placeholder="اسم المورد" className="rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-slate-200" />
              <input value={supForm.supplierCode} onChange={(e) => setSupForm({ ...supForm, supplierCode: e.target.value })} placeholder="كود (اختياري)" className="rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-slate-200" />
              <select value={supForm.sourceKind} onChange={(e) => setSupForm({ ...supForm, sourceKind: e.target.value })} className="rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-slate-200">{KINDS.map((k) => <option key={k} value={k}>{k}</option>)}</select>
              <button type="button" onClick={() => createSupplier.mutate()} disabled={createSupplier.isPending || !supForm.supplierName.trim()} className="rounded-md border border-cyan-700 bg-cyan-900/30 px-2 py-1 text-cyan-100 hover:bg-cyan-900/50 disabled:opacity-50">إنشاء مورد</button>
            </div>
            {suppliers.length ? <div className="mt-1 text-[10px] text-slate-400">{suppliers.map((s) => `${s.supplierName} (${s.sourceKind})`).join(' · ')}</div> : null}
          </div>

          {/* 2) templates */}
          <div className="rounded-xl border border-slate-800 bg-slate-950/40 p-3">
            <div className="flex items-center justify-between">
              <span className="font-black text-slate-200">2) قوالب الخرائط</span>
              <button type="button" onClick={() => loadTemplates.mutate()} disabled={loadTemplates.isPending} className="rounded-md border border-slate-700 bg-slate-900 px-2 py-0.5 text-[10px] text-slate-200 hover:bg-slate-800 disabled:opacity-50">تحميل</button>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-1">
              <input value={tplForm.templateName} onChange={(e) => setTplForm({ ...tplForm, templateName: e.target.value })} placeholder="اسم القالب" className="rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-slate-200" />
              <select value={tplForm.sourceType} onChange={(e) => setTplForm({ ...tplForm, sourceType: e.target.value })} className="rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-slate-200">{SOURCE_TYPES.map((k) => <option key={k} value={k}>{k}</option>)}</select>
              <select value={tplForm.routeType} onChange={(e) => setTplForm({ ...tplForm, routeType: e.target.value })} className="rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-slate-200">{ROUTES.map((k) => <option key={k} value={k}>{k}</option>)}</select>
            </div>
            <div className="mt-1 text-[10px] text-slate-500">خريطة الأعمدة (JSON): عمود المورد ← الحقل الآمن. السعر/المخزون ← out_of_scope. SKU ← supplier_sku_external (ليس product_id).</div>
            <textarea value={tplForm.mappingText} onChange={(e) => setTplForm({ ...tplForm, mappingText: e.target.value })} rows={6} className="mt-1 w-full rounded-md border border-slate-700 bg-slate-950/60 p-2 font-mono text-[10px] text-slate-200" />
            <div className="mt-1 flex flex-wrap items-center gap-1">
              <button type="button" onClick={() => createTemplate.mutate()} disabled={createTemplate.isPending || !tplForm.templateName.trim()} className="rounded-md border border-cyan-700 bg-cyan-900/30 px-2 py-1 text-cyan-100 hover:bg-cyan-900/50 disabled:opacity-50">حفظ القالب</button>
            </div>
            {templates.length ? (
              <div className="mt-1 space-y-0.5">
                {templates.map((t) => (
                  <div key={t.id} className="flex items-center justify-between rounded-md border border-slate-800 bg-slate-950/40 px-2 py-1 text-[10px]">
                    <button type="button" onClick={() => setTemplateId(t.id)} className={`text-start ${templateId === t.id ? 'text-cyan-200' : 'text-slate-300'}`}>{t.templateName} · {t.sourceType} · {t.routeType}{templateId === t.id ? ' ✓' : ''}</button>
                    <button type="button" onClick={() => deactivateTemplate.mutate(t.id)} disabled={deactivateTemplate.isPending} className="rounded border border-rose-800 bg-rose-950/30 px-2 py-0.5 text-rose-200 hover:bg-rose-950/50 disabled:opacity-50">تعطيل</button>
                  </div>
                ))}
              </div>
            ) : null}
          </div>

          {/* 3) analyze with template */}
          <div className="rounded-xl border border-slate-800 bg-slate-950/40 p-3">
            <div className="font-black text-slate-200">3) تحليل ملف المورد بالقالب</div>
            <textarea value={text} onChange={(e) => setText(e.target.value)} rows={5} placeholder="الصق CSV/JSON/TXT/HTML للمورد…" className="mt-1 w-full rounded-md border border-slate-700 bg-slate-950/60 p-2 font-mono text-[10px] text-slate-200" />
            <div className="mt-1 flex flex-wrap items-center gap-1">
              <span className="text-[10px] text-slate-400">القالب: {templateId ? templateId.slice(0, 8) : '— اختر قالبًا'}</span>
              <button type="button" onClick={() => analyzeMutation.mutate()} disabled={analyzeMutation.isPending || !templateId || !text.trim()} className="rounded-md border border-cyan-700 bg-cyan-900/30 px-2 py-1 text-cyan-100 hover:bg-cyan-900/50 disabled:opacity-50">تحليل بالقالب</button>
            </div>
          </div>

          {status ? <div className={`rounded-lg border p-2 ${status.tone === 'error' ? 'border-rose-800/60 bg-rose-950/20 text-rose-200' : status.tone === 'ok' ? 'border-emerald-800/60 bg-emerald-950/20 text-emerald-200' : 'border-slate-700 bg-slate-950/40 text-slate-300'}`}>{status.message}</div> : null}

          {preview ? (
            <div className="rounded-xl border border-slate-800 bg-slate-950/40 p-3 space-y-2">
              <div className="flex flex-wrap gap-1">
                <span className="rounded-full border border-slate-700 bg-slate-800/60 px-2 py-0.5">النوع: {preview.detectedType}</span>
                <span className="rounded-full border border-slate-700 bg-slate-800/60 px-2 py-0.5">متطلبات: {preview.accessoryRequirementCandidates.length}</span>
              </div>
              {preview.outOfScopeColumns.length ? <div className="rounded-lg border border-amber-800/60 bg-amber-950/10 p-2 text-[10px] text-amber-200">أعمدة خارج النطاق (لن تُحفظ): {preview.outOfScopeColumns.join('، ')}</div> : null}
              {preview.unknownColumns.length ? <div className="text-[10px] text-slate-500">أعمدة غير معروفة (تحتاج مراجعة): {preview.unknownColumns.join('، ')}</div> : null}
              {preview.accessoryRequirementCandidates.length ? (
                <div className="grid gap-1 md:grid-cols-2">
                  {preview.accessoryRequirementCandidates.map((c, i) => (
                    <div key={`ar-${i}`} className="rounded-md border border-slate-800 bg-slate-950/40 p-2 text-[10px]">
                      <span className="rounded-full border border-violet-700 bg-violet-900/40 px-2 py-0.5 text-violet-100">{c.accessoryType}</span> {c.requirementKey}={c.requirementValue} · <span className={c.knowledgeStatus === 'verified' ? 'text-emerald-300' : 'text-amber-300'}>{c.knowledgeStatus === 'verified' ? 'موثّق' : 'يحتاج مراجعة'}</span>
                      <div className="text-slate-500">{c.deviceLabel}{c.mobileDeviceProfileId ? '' : ' — جهاز غير محلول'}</div>
                    </div>
                  ))}
                </div>
              ) : null}
              {preview.compatibilityFactCandidates.length ? <div className="rounded-lg border border-amber-800/60 bg-amber-950/10 p-2 text-[10px] text-amber-200">مرشحات توافق (ليست اعتمادًا — تحتاج مراجعة عبر استوديو التوافق): {preview.compatibilityFactCandidates.length}</div> : null}

              <div className="rounded-lg border border-slate-800 bg-slate-900/50 p-2">
                <div className="font-black text-slate-200">التوجيه والاعتماد</div>
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  <select value={route} onChange={(e) => { setRoute(e.target.value as RouteType); setConfirmChecked(false); }} className="rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-slate-200">{preview.proposedRoutes.concat(['needs_review_only', 'reject']).filter((r, i, a) => a.indexOf(r) === i).map((r) => <option key={r} value={r}>{r}</option>)}</select>
                  <label className="flex items-center gap-1 text-[10px] text-slate-300"><input type="checkbox" checked={confirmChecked} onChange={(e) => setConfirmChecked(e.target.checked)} /> أؤكد — الحفظ يمر عبر مستورد MKI-9D فقط</label>
                  <button type="button" onClick={() => approveMutation.mutate()} disabled={approveDisabled} className="rounded-md border border-emerald-700 bg-emerald-900/30 px-2 py-1 text-emerald-100 hover:bg-emerald-900/50 disabled:opacity-50">اعتماد المسار</button>
                </div>
                <div className="mt-1 text-[10px] text-slate-500">لا إنشاء منتجات، ولا مخزون/سعر، ولا اعتماد توافق تلقائي.</div>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

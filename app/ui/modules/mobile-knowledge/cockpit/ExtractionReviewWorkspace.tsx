import { useMemo, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { formatDateTime } from '../../common/ModuleShell';
import { DetailsDrawer } from '../workspace/workspace-shared';
import { CanvasBlock, CockpitEmpty, CockpitError, daman, ensureOk, GhostButton, InlineStat, ListRow, PrimaryButton, StatePill, type StateTone } from './cockpit-shared';
import { DEGRADED_MESSAGE_AR, type AiHealth } from './LocalAiPanel';

// MKI-16B «مراجعة الاستخراج»: the extraction-review mode of the processing space. Five steps (المستند → تشغيل
// الاستخراج → الادعاءات → الأدلة → ملخص المراجعة) over ONE immutable raw document. The claims viewer filters by
// status/method/unmapped; the evidence viewer highlights the REAL stored offsets on the raw text (never a fake
// text-search highlight; not_found/ambiguous get no highlight at all). There is NO approve and NO publish surface
// in this phase — the closing state is explicitly human-review-ready with zero fact writes.

const FIELD_AR: Record<string, string> = {
  battery_mah: 'سعة البطارية', charging_watts: 'قدرة الشحن', chipset: 'المعالج', display: 'الشاشة', os: 'نظام التشغيل',
  network: 'الشبكة', nfc: 'NFC', release_year: 'سنة الإصدار', rear_camera: 'الكاميرا الخلفية', front_camera: 'الكاميرا الأمامية',
  water_resistance: 'مقاومة الماء', fingerprint: 'البصمة', connector_type: 'نوع الموصل', min_wattage: 'أدنى قدرة شحن',
  charging_standard: 'معيار الشحن', case_fit_family: 'عائلة الجراب', screen_fit_family: 'عائلة الشاشة', lens_fit_family: 'عائلة العدسة',
  unmapped_claim: 'ادعاء غير مُعيَّن',
};
const METHOD_AR: Record<string, { label: string; tone: StateTone }> = {
  exact: { label: 'دليل حرفي', tone: 'emerald' },
  normalized: { label: 'دليل مُوحَّد', tone: 'cyan' },
  not_found: { label: 'دليل غير موجود', tone: 'rose' },
  ambiguous: { label: 'دليل غامض', tone: 'amber' },
};
const STEPS = [
  { id: 1, title: 'المستند' }, { id: 2, title: 'تشغيل الاستخراج' }, { id: 3, title: 'الادعاءات' },
  { id: 4, title: 'الأدلة' }, { id: 5, title: 'ملخص المراجعة' },
] as const;
type ClaimFilter = 'all' | 'pending' | 'technical_rejected' | 'exact' | 'normalized' | 'unmapped';

interface ClaimRow {
  id: string; fieldKey: string; valueRaw: string; valueNormalized: string | null; unit: string | null;
  evidenceQuote: string; startOffset: number | null; endOffset: number | null; matchMethod: string;
  model: string; promptSha: string; confidence: number; status: string; technicalReason: string | null;
  brandHint: string | null; modelHint: string | null; regionHint: string | null; note: string | null; createdAt: string;
}
interface ClaimsResponse {
  documentId: string; claims: ClaimRow[];
  counts: { total: number; pending: number; technicalRejected: number; unmapped: number; exact: number; normalized: number };
  state: {
    lastModel: string | null; lastPromptSha: string | null; lastExtractedAt: string | null; running: boolean;
    jobStatus: string | null;
    lastFailure: { errorCategory: string | null; at: string | null; retryable: boolean; blockedReasonAr: string | null; model: string | null; promptSha: string | null } | null;
  };
}
// MKI-16B-R1 (integrity fix): Arabic wording keyed by the CANONICAL error categories only.
// 'aborted' is a user cancellation — presented as such, never as a connection error.
const FAILURE_AR: Record<string, string> = {
  connection_refused: 'تعذر الاتصال بمحرك الذكاء المحلي',
  timeout: 'انتهت مهلة المحرك قبل اكتمال الاستخراج',
  aborted: 'أُلغيت المحاولة السابقة، ويمكن إعادة تشغيلها.',
  invalid_json: 'أعاد النموذج مخرجات غير صالحة (JSON)',
  schema_validation: 'مخرجات النموذج خالفت عقد الاستخراج',
  empty_output: 'أعاد النموذج ردًا فارغًا',
  model_temporarily_unavailable: 'الموديل لم يكن متاحًا وقت المحاولة',
  non_local_base_url: 'عنوان المحرك غير محلي',
  safety_rejection: 'رفض بسياسة الأمان',
  internal_integrity_error: 'خلل تكامل داخلي',
};
interface DocMeta { id: string; sourceTitle: string | null; contentSha256: string; charCount: number; region: string | null; language: string | null; retrievedAt: string }
interface RunResult { status: string; message: string; counts: { total: number; pending: number; technicalRejected: number; unmapped: number }; errorCategory?: string }

export function ExtractionReviewWorkspace({ documentId, aiHealth, selectedModel, onOpenAiPanel, onBack }: {
  documentId: string;
  aiHealth: AiHealth | null;
  selectedModel: string;
  onOpenAiPanel: () => void;
  onBack: () => void;
}) {
  const [step, setStep] = useState(1);
  const [doc, setDoc] = useState<(DocMeta & { contentText: string }) | null>(null);
  const [claims, setClaims] = useState<ClaimsResponse | null>(null);
  const [filter, setFilter] = useState<ClaimFilter>('all');
  const [evidenceClaim, setEvidenceClaim] = useState<ClaimRow | null>(null);
  const [status, setStatus] = useState<{ tone: 'ok' | 'warn' | 'error'; text: string } | null>(null);
  const fail = (e: unknown) => setStatus({ tone: 'error', text: (e as Error).message });

  const loadDoc = useMutation({
    mutationFn: async (): Promise<DocMeta & { contentText: string }> => {
      const r = ensureOk<{ document: DocMeta; contentText?: string }>(await daman().mobileKnowledgeGetRawDocument({ id: documentId, includeContent: true }));
      if (!r.document) throw new Error('المستند غير موجود.');
      return { ...r.document, contentText: r.contentText ?? '' };
    },
    onSuccess: (d) => { setDoc(d); setStatus(null); }, onError: fail,
  });
  const loadClaims = useMutation({
    // the current model is passed so lastFailure matches THIS document+model+prompt exactly (integrity fix)
    mutationFn: async (): Promise<ClaimsResponse> => ensureOk<ClaimsResponse>(await daman().mobileKnowledgeListDocumentClaims({ documentId, model: selectedModel || undefined })),
    onSuccess: (c) => setClaims(c), onError: fail,
  });
  const startExtraction = useMutation({
    mutationFn: async (): Promise<RunResult> => ensureOk<RunResult>(await daman().mobileKnowledgeStartDocumentExtraction({ documentId, model: selectedModel || undefined })),
    onSuccess: (r) => {
      setStatus({ tone: r.status === 'extracted' || r.status === 'already_extracted' ? 'ok' : r.status === 'blocked' ? 'warn' : 'error', text: r.message });
      loadClaims.mutate();
      if (r.status === 'extracted' || r.status === 'already_extracted') setStep(3);
    },
    onError: fail,
  });
  const cancelExtraction = useMutation({
    mutationFn: async (): Promise<{ cancelled: boolean; message: string }> => ensureOk(await daman().mobileKnowledgeCancelDocumentExtraction({ documentId })),
    onSuccess: (r) => setStatus({ tone: r.cancelled ? 'warn' : 'ok', text: r.message }), onError: fail,
  });

  const aiOnline = aiHealth?.status === 'online';
  const canExtract = aiOnline && !!selectedModel && !startExtraction.isPending;
  const filtered = useMemo(() => {
    const list = claims?.claims ?? [];
    if (filter === 'all') return list;
    if (filter === 'pending' || filter === 'technical_rejected') return list.filter((c) => c.status === filter);
    if (filter === 'unmapped') return list.filter((c) => c.fieldKey === 'unmapped_claim');
    return list.filter((c) => c.matchMethod === filter);
  }, [claims, filter]);

  return (
    <div data-section="extraction-review" className="space-y-4">
      {/* context header */}
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-3xl bg-slate-950/90 px-5 py-3.5 ring-1 ring-slate-800">
        <div className="min-w-0">
          <div className="text-[11px] text-slate-500">مراجعة الاستخراج — مستند</div>
          <div className="truncate text-base font-black text-slate-50" dir="auto" style={{ overflowWrap: 'anywhere' }}>{doc?.sourceTitle ?? documentId.slice(0, 8) + '…'}</div>
        </div>
        {doc ? <div className="font-mono text-xs text-slate-500" dir="ltr">SHA {doc.contentSha256.slice(0, 12)}… · {doc.charCount} حرف · {doc.region ?? 'منطقة مجهولة'}</div> : null}
        <div className="ms-auto flex items-center gap-2">
          <StatePill label={aiOnline ? 'المحرك متاح' : 'المحرك غير متاح'} tone={aiOnline ? 'emerald' : 'rose'} />
          <GhostButton label="الذكاء المحلي" tone="cyan" onClick={onOpenAiPanel} />
          <GhostButton label="→ رجوع" onClick={onBack} />
        </div>
      </div>

      {status ? <div className={`rounded-2xl px-5 py-3 text-sm leading-6 ring-1 ${status.tone === 'error' ? 'bg-rose-950/40 text-rose-100 ring-rose-800/60' : status.tone === 'warn' ? 'bg-amber-950/40 text-amber-100 ring-amber-800/60' : 'bg-emerald-950/40 text-emerald-100 ring-emerald-800/60'}`}>{status.text}</div> : null}
      {!aiOnline ? <div data-section="extraction-degraded" className="rounded-2xl bg-amber-950/30 px-5 py-3 text-sm leading-6 text-amber-100 ring-1 ring-amber-800/50">{DEGRADED_MESSAGE_AR}</div> : null}

      <div className="grid gap-4 lg:grid-cols-[190px_minmax(0,1fr)]">
        {/* step rail */}
        <nav data-section="extraction-step-rail" className="rounded-3xl bg-slate-950/50 p-2.5 ring-1 ring-slate-800/60">
          <ol className="flex gap-1.5 overflow-x-auto lg:flex-col">
            {STEPS.map((s) => (
              <li key={s.id} className="min-w-[120px] lg:min-w-0">
                <button type="button" onClick={() => setStep(s.id)}
                  className={`w-full rounded-2xl px-4 py-3 text-start ${step === s.id ? 'bg-violet-950/60 text-violet-100 ring-1 ring-violet-700/60' : 'text-slate-300 hover:bg-slate-900'}`}>
                  <div className="text-[11px] font-bold opacity-75">خطوة {s.id}</div>
                  <div className="text-sm font-black">{s.title}</div>
                </button>
              </li>
            ))}
          </ol>
        </nav>

        <div className="min-w-0 space-y-4">
          {/* 1 — المستند */}
          {step === 1 ? (
            <CanvasBlock title="المستند" hint="المستند الخام الخالد هو الدليل الوحيد — حمّله للاطلاع قبل الاستخراج." tone="cyan"
              actions={<GhostButton label={loadDoc.isPending ? '…' : 'تحميل المستند'} onClick={() => loadDoc.mutate()} disabled={loadDoc.isPending} />}>
              {!doc ? <CockpitEmpty title="لم يُحمَّل المستند" hint="اضغط «تحميل المستند»." /> : (
                <div className="space-y-3">
                  <div className="flex flex-wrap gap-x-8 gap-y-2 text-sm text-slate-300">
                    <span>التُقط: {formatDateTime(doc.retrievedAt)}</span>
                    <span>اللغة: {doc.language ?? 'مجهولة'} · المنطقة: {doc.region ?? 'مجهولة'}</span>
                  </div>
                  <pre className="max-h-[360px] overflow-auto whitespace-pre-wrap rounded-2xl bg-slate-950/70 p-4 font-mono text-xs leading-6 text-slate-300 ring-1 ring-slate-800" dir="auto">{doc.contentText.slice(0, 20000)}</pre>
                  <div className="flex justify-end"><PrimaryButton label="متابعة إلى التشغيل" onClick={() => setStep(2)} /></div>
                </div>
              )}
            </CanvasBlock>
          ) : null}

          {/* 2 — تشغيل الاستخراج (MKI-16B-R1: failed jobs get a dedicated recovery panel — never a contradictory
              normal button next to a failure message) */}
          {step === 2 ? (
            <CanvasBlock title="تشغيل الاستخراج" hint="الاستخراج محلي بالكامل عبر Ollama بعقد JSON مغلق — لا يكتب حقائق، ومخرجاته ادعاءات تنتظر مراجعتك." tone="violet">
              <div className="space-y-3 text-sm text-slate-300">
                <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
                  <span>الموديل النشط: {selectedModel ? <span className="font-mono text-xs text-cyan-200" dir="ltr">{selectedModel}</span> : <span className="text-amber-300">لم يُختر — افتح «الذكاء المحلي»</span>}</span>
                  {claims?.state.lastExtractedAt ? <span>آخر استخراج: {formatDateTime(claims.state.lastExtractedAt)} · <span className="font-mono text-xs" dir="ltr">{claims.state.lastModel}</span></span> : null}
                  <button type="button" onClick={() => loadClaims.mutate()} disabled={loadClaims.isPending} className="text-xs font-bold text-cyan-300 hover:text-cyan-200 disabled:opacity-50">{loadClaims.isPending ? '…' : 'تحديث الحالة'}</button>
                </div>

                {claims?.state.jobStatus === 'failed' ? (
                  <div data-section="failed-recovery-panel" className="space-y-3 rounded-2xl bg-rose-950/30 p-4 ring-1 ring-rose-800/50">
                    <div className="text-sm font-black text-rose-100">فشل الاستخراج السابق</div>
                    <div className="space-y-1 text-xs leading-6 text-slate-300">
                      <div>السبب: <span className="font-bold text-rose-200">{claims.state.lastFailure?.errorCategory ? (FAILURE_AR[claims.state.lastFailure.errorCategory] ?? claims.state.lastFailure.errorCategory) : 'لا توجد محاولة فاشلة مطابقة لهذا الموديل والعقد'}</span>{claims.state.lastFailure?.errorCategory ? <span className="ms-1 font-mono text-[10px] text-slate-500" dir="ltr">({claims.state.lastFailure.errorCategory})</span> : null}</div>
                      <div>آخر محاولة مطابقة: {claims.state.lastFailure?.at ? formatDateTime(claims.state.lastFailure.at) : '—'} · الموديل الحالي: <span className="font-mono" dir="ltr">{selectedModel || '—'}</span></div>
                      <div>هل يمكن إعادة المحاولة؟ <span className={(claims.state.lastFailure == null || claims.state.lastFailure.retryable) ? 'font-black text-emerald-300' : 'font-black text-rose-300'}>{claims.state.lastFailure == null ? 'نعم — محاولة جديدة بهذا الموديل' : claims.state.lastFailure.retryable ? 'نعم — السبب مؤقت' : 'لا'}</span></div>
                    </div>
                    {claims.state.lastFailure == null || claims.state.lastFailure.retryable ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <PrimaryButton label={startExtraction.isPending ? 'جارٍ إعادة المحاولة…' : 'إعادة محاولة الاستخراج'} onClick={() => startExtraction.mutate()} disabled={!canExtract} busy={startExtraction.isPending} />
                        {startExtraction.isPending ? <GhostButton label="إلغاء" tone="rose" onClick={() => cancelExtraction.mutate()} /> : null}
                      </div>
                    ) : (
                      <div data-section="retry-blocked-reason" className="rounded-xl bg-slate-950/60 px-3 py-2.5 text-xs leading-6 text-amber-200 ring-1 ring-amber-800/50">
                        {claims.state.lastFailure?.blockedReasonAr ?? 'عالج سبب الفشل أولًا ثم أعد المحاولة من مسار جديد.'}
                      </div>
                    )}
                    <p className="text-[11px] leading-5 text-slate-500">إعادة المحاولة قرار خادم مضبوط (failed → extracting عبر مسار retry الصريح فقط)، ولا تُحذف أحداث المحاولات السابقة من السجل.</p>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <PrimaryButton label={startExtraction.isPending ? 'جارٍ الاستخراج…' : 'استخراج المواصفات'} onClick={() => startExtraction.mutate()} disabled={!canExtract} busy={startExtraction.isPending} />
                    {startExtraction.isPending ? <GhostButton label="إلغاء الاستخراج" tone="rose" onClick={() => cancelExtraction.mutate()} /> : null}
                    <GhostButton label={loadClaims.isPending ? '…' : 'تحديث الادعاءات'} onClick={() => loadClaims.mutate()} disabled={loadClaims.isPending} />
                  </div>
                )}
                <p className="text-xs leading-6 text-slate-500">إعادة تشغيل نفس المستند بنفس الموديل والعقد لا تكرر الادعاءات (idempotent). الفشل لا يترك أي كتابات جزئية.</p>
              </div>
            </CanvasBlock>
          ) : null}

          {/* 3 — الادعاءات */}
          {step === 3 ? (
            <CanvasBlock title="الادعاءات المستخرجة" hint="عرض فقط — لا اعتماد ولا نشر في هذه المرحلة." tone="violet"
              actions={<GhostButton label={loadClaims.isPending ? '…' : 'تحديث'} onClick={() => loadClaims.mutate()} disabled={loadClaims.isPending} />}>
              {!claims ? <CockpitEmpty title="لم تُحمَّل الادعاءات" hint="اضغط «تحديث» أو شغّل الاستخراج أولًا." /> : claims.counts.total === 0 ? (
                <CockpitEmpty title="لا ادعاءات لهذا المستند" hint="شغّل الاستخراج من الخطوة السابقة — أو قد يكون المستند بلا مواصفات صريحة." />
              ) : (
                <div className="space-y-3">
                  <div data-section="claims-filters" className="flex flex-wrap gap-1.5">
                    {([['all', `الكل (${claims.counts.total})`], ['pending', `بانتظار المراجعة (${claims.counts.pending})`], ['technical_rejected', `مرفوض تقنيًا (${claims.counts.technicalRejected})`], ['exact', `دليل حرفي (${claims.counts.exact})`], ['normalized', `دليل مُوحَّد (${claims.counts.normalized})`], ['unmapped', `غير مُعيَّن (${claims.counts.unmapped})`]] as const).map(([k, label]) => (
                      <button key={k} type="button" onClick={() => setFilter(k)}
                        className={`rounded-2xl px-4 py-2 text-xs font-bold ${filter === k ? 'bg-violet-950/70 text-violet-100 ring-1 ring-violet-700/60' : 'bg-slate-900/70 text-slate-400 hover:text-slate-200'}`}>{label}</button>
                    ))}
                  </div>
                  {filtered.length === 0 ? <CockpitEmpty title="لا ادعاءات بهذا الفلتر" /> : (
                    <div className="space-y-1.5">
                      {filtered.map((c) => {
                        const m = METHOD_AR[c.matchMethod] ?? { label: c.matchMethod, tone: 'slate' as StateTone };
                        return (
                          <ListRow key={c.id} onClick={() => { setEvidenceClaim(c); }}>
                            <StatePill label={FIELD_AR[c.fieldKey] ?? c.fieldKey} tone={c.fieldKey === 'unmapped_claim' ? 'slate' : 'cyan'} />
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-x-3 text-sm">
                                <span className="font-black text-slate-100" dir="auto" style={{ overflowWrap: 'anywhere' }}>{c.valueRaw}{c.unit ? ` ${c.unit}` : ''}</span>
                                {c.valueNormalized ? <span className="font-mono text-xs text-slate-400" dir="ltr">→ {c.valueNormalized}</span> : null}
                              </div>
                              <div className="mt-0.5 truncate text-xs text-slate-500" dir="auto">«{c.evidenceQuote.slice(0, 90)}»</div>
                            </div>
                            <StatePill label={m.label} tone={m.tone} />
                            <StatePill label={c.status === 'pending' ? 'بانتظار المراجعة' : 'مرفوض تقنيًا'} tone={c.status === 'pending' ? 'violet' : 'rose'} />
                            <span className="text-xs text-slate-500" dir="ltr">{Math.round(c.confidence * 100)}%</span>
                          </ListRow>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </CanvasBlock>
          ) : null}

          {/* 4 — الأدلة */}
          {step === 4 ? (
            <CanvasBlock title="الأدلة" hint="اختر ادعاءً من الخطوة السابقة (أو من القائمة هنا) لعرض اقتباسه مظللًا داخل المستند الخام — التظليل من الإزاحات المخزنة، لا من بحث نصي." tone="emerald">
              {!claims || claims.counts.total === 0 ? <CockpitEmpty title="لا ادعاءات" hint="شغّل الاستخراج أولًا." /> : (
                <div className="space-y-1.5">
                  {(claims.claims ?? []).map((c) => {
                    const m = METHOD_AR[c.matchMethod] ?? { label: c.matchMethod, tone: 'slate' as StateTone };
                    return (
                      <ListRow key={c.id} onClick={() => setEvidenceClaim(c)}>
                        <StatePill label={m.label} tone={m.tone} />
                        <span className="min-w-0 flex-1 truncate text-sm text-slate-200" dir="auto">{FIELD_AR[c.fieldKey] ?? c.fieldKey}: {c.valueRaw}</span>
                        <span className="text-xs font-bold text-cyan-300">عرض الدليل ←</span>
                      </ListRow>
                    );
                  })}
                </div>
              )}
            </CanvasBlock>
          ) : null}

          {/* 5 — ملخص المراجعة */}
          {step === 5 ? (
            <CanvasBlock title="ملخص المراجعة" tone="emerald">
              {!claims ? <CockpitEmpty title="لا بيانات" hint="حمّل الادعاءات أولًا." /> : (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-end gap-x-10 gap-y-4">
                    <InlineStat value={claims.counts.total} label="إجمالي الادعاءات" tone="cyan" />
                    <InlineStat value={claims.counts.pending} label="بانتظار المراجعة البشرية" tone="violet" />
                    <InlineStat value={claims.counts.technicalRejected} label="مرفوض تقنيًا (دليل غير محسوم)" tone="rose" />
                    <InlineStat value={claims.counts.unmapped} label="غير مُعيَّن" tone="slate" />
                  </div>
                  <div data-section="human-review-ready" className="rounded-2xl bg-emerald-950/30 px-5 py-4 text-sm leading-7 text-emerald-100 ring-1 ring-emerald-800/50">
                    جاهز لمرحلة المراجعة البشرية — لا توجد كتابة حقائق في هذه المرحلة. اعتماد الادعاءات وحسم التعارضات والنشر بالنسب يأتي في المرحلة القادمة (16C) خلف بواباتها.
                  </div>
                </div>
              )}
            </CanvasBlock>
          ) : null}
        </div>
      </div>

      {/* Evidence viewer drawer — highlight from STORED offsets on the raw text */}
      <DetailsDrawer open={evidenceClaim != null} title="عارض الدليل" onClose={() => setEvidenceClaim(null)}>
        {evidenceClaim ? (
          <EvidenceViewer claim={evidenceClaim} contentText={doc?.contentText ?? null} onNeedDoc={() => loadDoc.mutate()} docLoading={loadDoc.isPending} />
        ) : null}
      </DetailsDrawer>
    </div>
  );
}

function EvidenceViewer({ claim, contentText, onNeedDoc, docLoading }: { claim: ClaimRow; contentText: string | null; onNeedDoc: () => void; docLoading: boolean }) {
  const m = METHOD_AR[claim.matchMethod] ?? { label: claim.matchMethod, tone: 'slate' as StateTone };
  const decisive = (claim.matchMethod === 'exact' || claim.matchMethod === 'normalized') && claim.startOffset != null && claim.endOffset != null;
  return (
    <div className="space-y-4 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <StatePill label={FIELD_AR[claim.fieldKey] ?? claim.fieldKey} tone="cyan" />
        <StatePill label={m.label} tone={m.tone} />
        <StatePill label={claim.status === 'pending' ? 'بانتظار المراجعة' : 'مرفوض تقنيًا'} tone={claim.status === 'pending' ? 'violet' : 'rose'} />
        <span className="text-xs text-slate-500" dir="ltr">confidence {Math.round(claim.confidence * 100)}%</span>
      </div>
      <div className="space-y-2 text-slate-300">
        <div>القيمة الخام: <span className="font-black text-slate-100" dir="auto">{claim.valueRaw}{claim.unit ? ` ${claim.unit}` : ''}</span></div>
        {claim.valueNormalized ? <div>القيمة المقترحة بعد التطبيع: <span className="font-mono text-xs text-emerald-300" dir="ltr">{claim.valueNormalized}</span></div> : null}
        <div className="font-mono text-xs text-slate-500" dir="ltr">model: {claim.model} · prompt: {claim.promptSha.slice(0, 12)}…</div>
        {claim.technicalReason ? <div className="text-rose-300">سبب الرفض التقني: <span className="font-mono text-xs" dir="ltr">{claim.technicalReason}</span></div> : null}
      </div>
      <section>
        <h5 className="text-xs font-black text-slate-400">الاقتباس الدليل</h5>
        <blockquote className="mt-1 rounded-xl bg-slate-950/70 p-3 text-sm leading-7 text-slate-200 ring-1 ring-slate-800" dir="auto" style={{ overflowWrap: 'anywhere' }}>«{claim.evidenceQuote}»</blockquote>
      </section>
      <section data-section="evidence-highlight">
        <h5 className="text-xs font-black text-slate-400">داخل المستند</h5>
        {!decisive ? (
          <div className="mt-1 rounded-xl bg-rose-950/30 px-3 py-2.5 text-xs leading-6 text-rose-200 ring-1 ring-rose-800/50">
            الدليل {claim.matchMethod === 'not_found' ? 'غير موجود في المستند' : 'غامض (أكثر من موضع)'} — لا يُعرض تظليل زائف، والادعاء مرفوض تقنيًا قبل أي مراجعة.
          </div>
        ) : contentText == null ? (
          <button type="button" onClick={onNeedDoc} disabled={docLoading} className="mt-1 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-cyan-200 hover:bg-slate-800 disabled:opacity-50">{docLoading ? '…' : 'حمّل المستند لعرض التظليل'}</button>
        ) : (
          <div className="mt-1 max-h-[300px] overflow-auto whitespace-pre-wrap rounded-xl bg-slate-950/70 p-3 font-mono text-xs leading-6 text-slate-400 ring-1 ring-slate-800" dir="auto">
            {contentText.slice(Math.max(0, claim.startOffset! - 300), claim.startOffset!)}
            <mark className="rounded bg-emerald-500/30 px-0.5 font-black text-emerald-100">{contentText.slice(claim.startOffset!, claim.endOffset!)}</mark>
            {contentText.slice(claim.endOffset!, claim.endOffset! + 300)}
          </div>
        )}
      </section>
    </div>
  );
}

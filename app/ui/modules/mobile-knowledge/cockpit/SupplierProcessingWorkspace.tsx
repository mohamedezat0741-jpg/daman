import { useMemo, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { SupplierFileIntakePanel } from '../components/SupplierFileIntakePanel';
import { SupplierMappingSuggestionPanel } from '../components/SupplierMappingSuggestionPanel';
import { SourceAcquisitionInbox } from '../components/SourceAcquisitionInbox';
import type { IntakeFile, IntakeState, MappingSuggestionResult, PreviewResult, ReviewRow, Template } from '../components/supplier-acceptance-view-types';
import { DetailsDrawer } from '../workspace/workspace-shared';
import { buildReviewRows, extractColumnSamples, invalidateDerived, REVIEW_CLASS_AR, type AcceptanceFlowState, type FlowPatch, type SupplierOption } from '../workspace/acceptance-flow';
import { CanvasBlock, CockpitEmpty, CockpitError, daman, ensureOk, GhostButton, PrimaryButton, StatePill, type CockpitSpace } from './cockpit-shared';
import { SupplierProcessingStepRail } from './SupplierProcessingStepRail';
import { SupplierIssuesPanel, IssuesSideSummary, bucketIssues, type IssueCategory } from './SupplierIssuesPanel';
import { SupplierApprovalBar } from './SupplierApprovalBar';

// MKI-15X «مساحة المعالجة»: the FULL-FOCUS workspace for one supplier file. Sticky file context header, a side
// step rail (six steps — only the current step's canvas is mounted), an always-visible issues side panel, and the
// standalone bottom Approval Bar. Exception-first: problems surface before healthy rows, and healthy rows stay
// collapsed by default. Every bridge call is click-gated inside a mutation; changing supplier/template/file
// invalidates the preview through the shared flow state.

export function SupplierProcessingWorkspace({ flow, patchFlow, step, setStep, onNavigate }: {
  flow: AcceptanceFlowState; patchFlow: (patch: FlowPatch) => void;
  step: number; setStep: (s: number) => void;
  onNavigate: (s: CockpitSpace) => void;
}) {
  const [status, setStatus] = useState<{ tone: 'ok' | 'error' | 'neutral'; message: string } | null>(null);
  const [problemState, setProblemState] = useState<IntakeState | null>(null);
  const [issueCat, setIssueCat] = useState<IssueCategory | null>(null);
  const [drawerRow, setDrawerRow] = useState<ReviewRow | null>(null);
  const [healthyOpen, setHealthyOpen] = useState(false); // exception-first: healthy rows collapsed by default
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const fail = (e: unknown) => setStatus({ tone: 'error', message: (e as Error).message });

  const loadSuppliers = useMutation({
    mutationFn: async (): Promise<SupplierOption[]> => (ensureOk<{ suppliers: SupplierOption[] }>(await daman().mobileKnowledgeListSourceSuppliers({}))).suppliers,
    onSuccess: (suppliers) => patchFlow({ suppliers }), onError: fail,
  });
  const loadTemplates = useMutation({
    mutationFn: async (supplierId: string): Promise<Template[]> => (ensureOk<{ templates: Template[] }>(await daman().mobileKnowledgeListSourceMappingTemplates(supplierId ? { supplierId } : {}))).templates,
    onSuccess: (templates) => patchFlow({ templates }), onError: fail,
  });
  const previewMutation = useMutation({
    mutationFn: async (): Promise<PreviewResult> => {
      if (!flow.templateId) throw new Error('اختر قالبًا أولًا (خطوة الملف).');
      if (!flow.intake) throw new Error('اختر ملفًا أولًا (خطوة الملف).');
      return ensureOk<PreviewResult>(await daman().mobileKnowledgePreviewSupplierAcceptance({
        templateId: flow.templateId, supplierId: flow.supplierId || undefined,
        fileName: flow.intake.fileName, fileSize: flow.intake.fileSize,
        rawText: flow.intake.rawText, base64: flow.intake.base64,
      }));
    },
    onSuccess: (preview) => { patchFlow({ preview, suggestions: null }); setProblemState(null); setStatus({ tone: 'neutral', message: `معاينة جاهزة: ${preview.expectedWriteCount} حقيقة جديدة · الحالة السابقة: ${preview.idempotency.priorStatus}` }); },
    onError: (e) => { setProblemState('preview_rejected'); fail(e); },
  });
  const suggestMutation = useMutation({
    mutationFn: async (): Promise<MappingSuggestionResult> => {
      if (!flow.preview) throw new Error('شغّل المعاينة أولًا.');
      let existingMapping: Record<string, string> | undefined;
      try { existingMapping = JSON.parse(String(flow.templates.find((t) => t.id === flow.templateId)?.mappingJson ?? '{}')); } catch { existingMapping = undefined; }
      return ensureOk<MappingSuggestionResult>(await daman().mobileKnowledgeSuggestHeaderMappings({ headers: flow.preview.preview?.detectedColumns ?? [], existingMapping }));
    },
    onSuccess: (suggestions) => patchFlow({ suggestions }), onError: fail,
  });

  const chooseSupplier = (supplierId: string) => patchFlow(invalidateDerived({ supplierId, templateId: '', templates: [] }));
  const chooseTemplate = (templateId: string) => patchFlow(invalidateDerived({ templateId }));
  const onIntake = (intake: IntakeFile | null) => { patchFlow(invalidateDerived({ intake })); setProblemState(null); };

  const preview = flow.preview;
  const rows = useMemo(() => (preview ? buildReviewRows(preview) : []), [preview]);
  const { total: issueCount, healthy } = useMemo(() => bucketIssues(preview), [preview]);
  const samples = useMemo(() => extractColumnSamples(flow.intake), [flow.intake]);
  const maxReached = preview ? 6 : flow.intake && flow.templateId ? 2 : 1;
  const intakeState: IntakeState = problemState ?? (previewMutation.isPending ? 'analyzing' : preview ? 'preview_ok' : flow.intake ? 'ready_for_preview' : 'no_file');
  const openIssues = (c: IssueCategory) => { setIssueCat(c); setStep(5); };

  return (
    <div className="space-y-4">
      {/* Sticky file context header */}
      <div data-section="processing-context-header" className="sticky top-[74px] z-20 flex flex-wrap items-center gap-x-6 gap-y-2 rounded-3xl bg-slate-950/90 px-5 py-3.5 ring-1 ring-slate-800 backdrop-blur">
        <div className="min-w-0">
          <div className="text-[11px] text-slate-500">الملف قيد المعالجة</div>
          <div className="truncate text-base font-black text-slate-50" dir="ltr">{flow.intake?.fileName ?? preview?.provenance.fileName ?? 'لم يُختر ملف بعد'}</div>
        </div>
        <div className="hidden sm:block"><div className="text-[11px] text-slate-500">المورد</div><div className="text-sm font-bold text-slate-200">{flow.suppliers.find((s) => s.id === flow.supplierId)?.supplierName ?? 'بدون مورد'}</div></div>
        <div className="hidden sm:block"><div className="text-[11px] text-slate-500">القالب</div><div className="text-sm font-bold text-slate-200">{flow.templates.find((t) => t.id === flow.templateId)?.templateName ?? '—'}</div></div>
        {preview ? <div><div className="text-[11px] text-slate-500">انتهاء المعاينة</div><div className="text-sm font-bold text-amber-200" dir="ltr">{preview.expiresAt.slice(11, 19)} UTC</div></div> : null}
        <div className="ms-auto">
          <StatePill
            label={preview ? (preview.diagnostics.reconciliation.holds ? 'جاهز للمراجعة والاعتماد' : 'محظور — مطابقة غير متوازنة') : flow.intake ? 'بانتظار المعاينة' : 'بداية جديدة'}
            tone={preview ? (preview.diagnostics.reconciliation.holds ? 'emerald' : 'rose') : 'cyan'} />
        </div>
      </div>

      {status ? (
        <div className={`rounded-2xl px-5 py-3.5 text-sm leading-6 ring-1 ${status.tone === 'error' ? 'bg-rose-950/40 text-rose-100 ring-rose-800/60' : status.tone === 'ok' ? 'bg-emerald-950/40 text-emerald-100 ring-emerald-800/60' : 'bg-slate-950/60 text-slate-300 ring-slate-800'}`}>{status.message}</div>
      ) : null}

      {/* rail + canvas + issues side panel */}
      <div className="grid gap-4 lg:grid-cols-[210px_minmax(0,1fr)] xl:grid-cols-[210px_minmax(0,1fr)_260px]">
        <SupplierProcessingStepRail step={step} setStep={setStep} maxReached={maxReached} issueCount={issueCount} />

        <div className="min-w-0 space-y-4">
          {/* step 1 — الملف */}
          {step === 1 ? (
            <CanvasBlock title="الملف" hint="اختر المورد والقالب ثم الملف المحلي — تغيير أي منها يلغي المعاينة." tone="cyan"
              actions={<GhostButton label={loadSuppliers.isPending ? '…' : 'تحميل الموردين'} onClick={() => loadSuppliers.mutate()} disabled={loadSuppliers.isPending} />}>
              <div className="grid gap-4 md:grid-cols-2">
                <label className="text-sm text-slate-300">المورد
                  <select value={flow.supplierId} onChange={(e) => chooseSupplier(e.target.value)} className="mt-1.5 w-full rounded-2xl bg-slate-950/80 px-4 py-3 text-sm text-slate-100 ring-1 ring-slate-700">
                    <option value="">بدون مورد محدد</option>
                    {flow.suppliers.map((s) => <option key={s.id} value={s.id}>{s.supplierName}{s.isActive ? '' : ' (موقوف)'}</option>)}
                  </select>
                </label>
                <label className="text-sm text-slate-300">
                  <span className="flex items-center justify-between">القالب
                    <button type="button" onClick={() => loadTemplates.mutate(flow.supplierId)} disabled={loadTemplates.isPending} className="text-xs font-bold text-cyan-300 hover:text-cyan-200 disabled:opacity-50">{loadTemplates.isPending ? '…' : 'تحميل القوالب'}</button>
                  </span>
                  <select value={flow.templateId} onChange={(e) => chooseTemplate(e.target.value)} className="mt-1.5 w-full rounded-2xl bg-slate-950/80 px-4 py-3 text-sm text-slate-100 ring-1 ring-slate-700">
                    <option value="">— اختر قالبًا</option>
                    {flow.templates.map((t) => <option key={t.id} value={t.id}>{t.templateName} ({t.sourceType})</option>)}
                  </select>
                </label>
              </div>
              <div className="mt-4">
                <SupplierFileIntakePanel intake={flow.intake} state={intakeState} preview={preview} disabled={previewMutation.isPending}
                  onIntake={onIntake} onStateProblem={(s, msg) => { setProblemState(s); setStatus({ tone: 'error', message: msg }); }} />
              </div>
              <div className="mt-4 flex justify-end">
                <PrimaryButton label="متابعة إلى الأعمدة" onClick={() => setStep(2)} disabled={!flow.intake || !flow.templateId} />
              </div>
              <div className="mt-4 border-t border-slate-800/60 pt-3">
                <button type="button" onClick={() => setAdvancedOpen((v) => !v)} className="text-sm font-bold text-slate-400 hover:text-slate-200">
                  {advancedOpen ? '▲ إخفاء أدوات التحليل المتقدمة' : '▼ أدوات تحليل المصادر المتقدمة (اختياري)'}
                </button>
                {advancedOpen ? <div className="mt-3"><SourceAcquisitionInbox /></div> : null}
              </div>
            </CanvasBlock>
          ) : null}

          {/* step 2 — الأعمدة */}
          {step === 2 ? (
            <CanvasBlock title="الأعمدة" hint="شغّل المعاينة (قراءة فقط) ثم افحص تصنيف كل عمود وعينات قيمه الفعلية." tone="cyan"
              actions={<PrimaryButton label={previewMutation.isPending ? 'جارٍ التحليل…' : preview ? 'إعادة تشغيل المعاينة' : 'تشغيل المعاينة'} onClick={() => previewMutation.mutate()} busy={previewMutation.isPending} disabled={!flow.intake || !flow.templateId} />}>
              {!preview ? (
                <CockpitEmpty title="لا معاينة بعد" hint="المعاينة قراءة فقط ولا تكتب شيئًا — شغّلها لعرض تصنيف الأعمدة." />
              ) : (
                <div className="space-y-3">
                  {([
                    ['مُطابَقة', preview.classification.mappedColumns, 'emerald'],
                    ['خارج النطاق (سعر/مخزون — تُستبعد دائمًا)', preview.classification.outOfScopeColumns, 'amber'],
                    ['تحتاج مراجعة (ادعاء توافق)', preview.classification.reviewRequiredColumns, 'violet'],
                    ['بلا مطابقة (تحتاج قرارًا)', preview.classification.unmappedColumns, 'rose'],
                  ] as const).map(([label, cols, tone]) => (
                    <div key={label} className="rounded-2xl bg-slate-950/50 p-4 ring-1 ring-slate-800/60">
                      <div className="flex items-center justify-between gap-2">
                        <StatePill label={`${label} · ${cols.length}`} tone={tone} />
                      </div>
                      {cols.length ? (
                        <ul className="mt-3 space-y-1.5">
                          {cols.map((h) => {
                            const s = samples.get(h);
                            return (
                              <li key={h} className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                                <span className="min-w-[140px] font-mono font-bold text-slate-100" dir="auto">{h}</span>
                                <span className="text-slate-500">عينات:</span>
                                <span className="font-mono text-xs text-slate-300" dir="ltr">{s?.samples.length ? s.samples.join(' · ') : '—'}</span>
                                {s ? <span className="text-xs text-slate-500">({s.nonEmptyCount} قيمة غير فارغة)</span> : null}
                              </li>
                            );
                          })}
                        </ul>
                      ) : <div className="mt-2 text-sm text-slate-500">لا أعمدة.</div>}
                    </div>
                  ))}
                  <div className="flex justify-end"><PrimaryButton label="متابعة إلى المطابقة" onClick={() => setStep(3)} /></div>
                </div>
              )}
            </CanvasBlock>
          ) : null}

          {/* step 3 — المطابقة */}
          {step === 3 ? (
            <CanvasBlock title="المطابقة" hint="اقتراحات قراءة فقط للأعمدة — تطبيق أي اقتراح يتم من استوديو القوالب بتأكيد صريح." tone="violet">
              {!preview ? <CockpitEmpty title="شغّل المعاينة أولًا" hint="ارجع لخطوة «الأعمدة»." /> : (
                <div className="space-y-4">
                  <SupplierMappingSuggestionPanel result={flow.suggestions} loading={suggestMutation.isPending} disabled={!preview} onLoad={() => suggestMutation.mutate()} />
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <GhostButton label="فتح استوديو القوالب لتطبيق قرار" tone="cyan" onClick={() => onNavigate('partners')} />
                    <PrimaryButton label="متابعة إلى الصفوف" onClick={() => setStep(4)} />
                  </div>
                </div>
              )}
            </CanvasBlock>
          ) : null}

          {/* step 4 — الصفوف (السليمة مطوية افتراضيًا — الاستثناءات في خطوة المشكلات) */}
          {step === 4 ? (
            <CanvasBlock title="الصفوف" hint="الاستثناءات أولًا: المشكلات في الخطوة التالية؛ الصفوف السليمة مطوية هنا افتراضيًا." tone="emerald">
              {!preview ? <CockpitEmpty title="شغّل المعاينة أولًا" hint="ارجع لخطوة «الأعمدة»." /> : (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-end gap-x-10 gap-y-3">
                    <div><div className="text-3xl font-black text-slate-50">{rows.length}</div><div className="text-xs text-slate-400">إجمالي صفوف الملف</div></div>
                    <div><div className="text-3xl font-black text-emerald-300">{healthy.length}</div><div className="text-xs text-slate-400">صف سليم سيدخل قاعدة المعرفة</div></div>
                    <div><div className="text-3xl font-black text-rose-300">{issueCount}</div><div className="text-xs text-slate-400">عنصر في المشكلات</div></div>
                    <GhostButton label="افتح المشكلات ←" tone="cyan" onClick={() => setStep(5)} />
                  </div>
                  <div className="border-t border-slate-800/60 pt-3">
                    <button type="button" data-section="healthy-rows-toggle" onClick={() => setHealthyOpen((v) => !v)} className="text-sm font-bold text-slate-300 hover:text-slate-100">
                      {healthyOpen ? `▲ إخفاء الصفوف السليمة (${healthy.length})` : `▼ عرض الصفوف السليمة (${healthy.length})`}
                    </button>
                    {healthyOpen ? (
                      healthy.length === 0 ? <div className="mt-3 text-sm text-slate-500">لا صفوف سليمة.</div> : (
                        <div className="mt-3 max-h-[420px] space-y-1.5 overflow-auto pe-1">
                          {healthy.map((r) => (
                            <button key={r.rowIndex} type="button" onClick={() => setDrawerRow(r)} className="flex w-full flex-wrap items-center gap-x-4 rounded-xl bg-slate-950/45 px-4 py-2.5 text-start hover:bg-slate-900/80">
                              <span className="w-10 text-sm font-black text-slate-500">#{r.rowIndex}</span>
                              <span className="text-sm font-bold text-slate-100">{[r.brand, r.model].filter(Boolean).join(' ')}</span>
                              <span className="font-mono text-xs text-slate-400" dir="ltr">{r.accessoryType}</span>
                              <span className="min-w-0 flex-1 truncate font-mono text-xs text-slate-500" dir="ltr">{r.normalizedFacts}</span>
                              <StatePill label={`${r.acceptedFactsCount} حقيقة`} tone="emerald" />
                            </button>
                          ))}
                        </div>
                      )
                    ) : null}
                  </div>
                  <div className="flex justify-end"><PrimaryButton label="متابعة إلى المشكلات" onClick={() => setStep(5)} /></div>
                </div>
              )}
            </CanvasBlock>
          ) : null}

          {/* step 5 — المشكلات (Exception-First) */}
          {step === 5 ? (
            <CanvasBlock title="المشكلات" hint="الفئات أولًا بأعدادها — افتح فئة لعرض عناصرها فقط." tone="rose">
              <SupplierIssuesPanel preview={preview} activeCategory={issueCat} onSelectCategory={setIssueCat} onOpenRow={setDrawerRow} />
              {preview ? <div className="mt-4 flex justify-end"><PrimaryButton label="متابعة إلى الاعتماد" onClick={() => setStep(6)} /></div> : null}
            </CanvasBlock>
          ) : null}

          {/* step 6 — الاعتماد */}
          {step === 6 ? (
            <CanvasBlock title="الاعتماد" hint="القرار النهائي يتم من شريط الاعتماد أسفل الشاشة بعد التأكيد الصريح." tone="emerald">
              {!preview ? <CockpitEmpty title="لا معاينة جاهزة" hint="أكمل الخطوات السابقة أولًا." /> : (
                <div className="space-y-3 text-sm leading-7 text-slate-300">
                  <div>الملف <span className="font-black text-slate-100" dir="ltr">{preview.provenance.fileName}</span> جاهز للقرار: <span className="font-black text-emerald-300">{preview.expectedWriteCount}</span> حقيقة جديدة، <span className="font-black text-amber-300">{preview.diagnostics.reconciliation.skippedDuplicates}</span> متخطاة، <span className="font-black text-rose-300">{preview.diagnostics.reconciliation.rejectedRows}</span> مرفوضة.</div>
                  <div>بصمة الملف وإصدار القالب سيُعاد التحقق منهما على الخادم، وهوية المعتمِد تُؤخذ من الجلسة، وإعادة نفس الملف لا تكرر البيانات.</div>
                  {issueCount > 0 ? <div className="text-amber-200">تنبيه: ما زال هناك {issueCount} عنصر في المشكلات — راجعها قبل التأكيد.</div> : null}
                </div>
              )}
            </CanvasBlock>
          ) : null}
        </div>

        {/* always-visible issues side panel (xl) */}
        <div className="hidden xl:block"><IssuesSideSummary preview={preview} onOpenCategory={openIssues} /></div>
      </div>

      {/* the standalone bottom approval bar */}
      <SupplierApprovalBar preview={preview} patchFlow={patchFlow} onStatus={(tone, message) => setStatus({ tone, message })} />

      {/* row details drawer */}
      <DetailsDrawer open={drawerRow != null} title={`تفاصيل الصف ${drawerRow?.rowIndex ?? ''}`} onClose={() => setDrawerRow(null)}>
        {drawerRow ? <RowDetails row={drawerRow} /> : null}
      </DetailsDrawer>
    </div>
  );
}

function RowDetails({ row }: { row: ReviewRow }) {
  const c = REVIEW_CLASS_AR[row.classification];
  const D = ({ label, value, ltr }: { label: string; value: string; ltr?: boolean }) => (
    <div className="border-b border-slate-800/70 py-2.5 last:border-b-0">
      <div className="text-[11px] text-slate-500">{label}</div>
      <div className="mt-0.5 break-all text-sm text-slate-200" dir={ltr ? 'ltr' : 'auto'}>{value || '—'}</div>
    </div>
  );
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <StatePill label={c.label} tone={c.tone} />
        <StatePill label={row.willBeSkipped ? 'سيُتخطى عند الاعتماد' : 'سيدخل قاعدة المعرفة'} tone={row.willBeSkipped ? 'amber' : 'emerald'} />
      </div>
      <section>
        <h5 className="text-xs font-black text-slate-400">البيانات الأصلية من الملف</h5>
        <D label="كود المورد (SKU)" value={row.supplierSku ?? ''} ltr />
        <D label="الماركة" value={row.brand ?? ''} />
        <D label="الموديل" value={row.model ?? ''} />
        <D label="نوع الملحق" value={row.accessoryType} ltr />
      </section>
      <section>
        <h5 className="text-xs font-black text-slate-400">الحقائق المُوحَّدة الناتجة</h5>
        <D label="الحقائق (مفتاح=قيمة)" value={row.normalizedFacts} ltr />
        <D label="عدد الحقائق المقبولة من هذا الصف" value={String(row.acceptedFactsCount)} />
      </section>
      <section>
        <h5 className="text-xs font-black text-slate-400">التشخيص</h5>
        <D label="كود الرفض" value={row.rejectionCode ?? ''} ltr />
        <D label="سبب الرفض" value={row.reasonAr ?? ''} />
        <D label="نوع التكرار" value={row.duplicateType ?? ''} ltr />
        <D label="الصف/المرجع المطابق" value={row.matchingRowOrRef ?? ''} />
        <D label="موجود مسبقًا في قاعدة المعرفة؟" value={row.existsInDb ? 'نعم' : 'لا'} />
      </section>
    </div>
  );
}

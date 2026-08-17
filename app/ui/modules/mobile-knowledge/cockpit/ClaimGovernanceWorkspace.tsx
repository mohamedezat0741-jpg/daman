import { useMemo, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { formatDateTime } from '../../common/ModuleShell';
import { DetailsDrawer } from '../workspace/workspace-shared';
import { CanvasBlock, CockpitEmpty, daman, ensureOk, GhostButton, InlineStat, ListRow, PrimaryButton, StatePill, type StateTone } from './cockpit-shared';

// MKI-16C «حوكمة الادعاءات»: the human decision cycle over extracted claims — Review → Conflict Resolution →
// Governed Publishing. THREE tabs, one mounted at a time. The Claim Review Drawer approves/edits/rejects/defers a
// claim but has NO publish button (approve-for-publishing NEVER writes a fact). The Conflict Center resolves open
// conflicts by explicit human choice. Publishing Preview is a SEPARATE stage: it needs a confirm checkbox AND a
// balanced reconciliation (holds===true) AND no open conflicts before «نشر الحقائق المعتمدة» is enabled. The
// renderer sends NO actor / table / column / writer / SQL; confirm/approve live on the server.

const FIELD_AR: Record<string, string> = {
  battery_mah: 'سعة البطارية', charging_watts: 'قدرة الشحن', chipset: 'المعالج', display: 'الشاشة', os: 'نظام التشغيل',
  network: 'الشبكة', nfc: 'NFC', release_year: 'سنة الإصدار', rear_camera: 'الكاميرا الخلفية', front_camera: 'الكاميرا الأمامية',
  water_resistance: 'مقاومة الماء', fingerprint: 'البصمة', connector_type: 'نوع الموصل', min_wattage: 'أدنى قدرة شحن',
  charging_standard: 'معيار الشحن', case_fit_family: 'عائلة الجراب', screen_fit_family: 'عائلة الشاشة', lens_fit_family: 'عائلة العدسة',
  unmapped_claim: 'ادعاء غير مُعيَّن',
};
const REJECT_REASONS_AR: Array<[string, string]> = [
  ['incorrect_value', 'قيمة غير صحيحة'], ['unsupported_claim', 'ادعاء بلا سند'], ['weak_evidence', 'دليل ضعيف'],
  ['wrong_device', 'جهاز خاطئ'], ['wrong_region', 'منطقة خاطئة'], ['duplicate_claim', 'ادعاء مكرر'],
  ['forbidden_field', 'حقل محظور'], ['conflict_unresolved', 'تعارض غير محلول'], ['source_not_trusted', 'مصدر غير موثوق'], ['other', 'أخرى'],
];
const EDIT_REASONS_AR: Array<[string, string]> = [
  ['normalize_unit', 'توحيد الوحدة'], ['correct_typo', 'تصحيح خطأ إملائي'], ['normalize_format', 'توحيد الصيغة'],
  ['correct_value_from_evidence', 'تصحيح القيمة من الدليل'], ['region_adjustment', 'ضبط المنطقة'], ['other', 'أخرى'],
];
const BLOCK_AR: Record<string, string> = {
  claim_not_approved: 'الادعاء غير معتمد للنشر', evidence_not_decisive: 'الدليل غير حاسم', field_not_publishable: 'الحقل غير قابل للنشر',
  source_inactive: 'المصدر موقوف', device_not_resolved: 'لم يُربط الجهاز بعد', conflict_open: 'يوجد تعارض مفتوح يمنع النشر',
  no_physical_device_column: 'لا يوجد عمود فيزيائي لهذا الحقل', device_profile_missing: 'ملف الجهاز غير موجود',
  value_not_normalizable: 'القيمة غير قابلة للتطبيع', already_current: 'القيمة منشورة بالفعل (لا تكرار)',
  // MKI-16C-R2 legacy destination reasons
  legacy_destination_conflict: 'تعارض مع بيانات قديمة في الوجهة', legacy_equivalent_requires_adoption: 'قيمة قديمة مكافئة — تحتاج اعتمادًا لا نشرًا',
  mixed_governed_and_legacy: 'خليط بيانات محكومة وقديمة — يلزم تسوية', destination_integrity_unknown: 'حالة وجهة غير مفهومة — محظور',
};
const LEGACY_REASONS = new Set(['legacy_destination_conflict', 'legacy_equivalent_requires_adoption', 'mixed_governed_and_legacy', 'destination_integrity_unknown']);
type Tab = 'review' | 'conflicts' | 'publishing';
interface ReviewClaim { id: string; fieldKey: string; valueRaw: string; valueNormalized: string | null; unit: string | null; evidenceQuote: string; matchMethod: string; confidence: number; status: string; resolvedDeviceModelId: string | null; conflictGroupId: string | null; trustTier: string }
interface PublishItem { claimId: string; outcome: string; reason?: string; entityKind?: string; entityId?: string; fieldKey?: string; value?: string; factVersion?: number; provenanceId?: string; supersededProvenanceId?: string }
interface Recon { selected: number; published: number; replaced: number; skippedDuplicate: number; blocked: number; failed: number; rejected: number; holds: boolean }
interface LegacyRow { rowId: string; rawValue: string; canonicalValue: string | null; sourceKind: string; governed: boolean }
interface LegacyPreview { claimId: string; claimCanonicalValue: string | null; destination: { classification: string; distinctCanonicalValues: string[]; equivalentRows: number; conflictingRows: number; rows: LegacyRow[] } | null; proposedSafeActions: string[]; requiresHumanDecision: boolean }

const methodTone = (m: string): StateTone => (m === 'exact' ? 'emerald' : m === 'normalized' ? 'cyan' : 'rose');

export function ClaimGovernanceWorkspace({ documentId, onBack }: { documentId: string; onBack: () => void }) {
  const [tab, setTab] = useState<Tab>('review');
  const [status, setStatus] = useState<{ tone: 'ok' | 'warn' | 'error'; text: string } | null>(null);
  const fail = (e: unknown) => setStatus({ tone: 'error', text: (e as Error).message });

  // review state
  const [reviewClaims, setReviewClaims] = useState<ReviewClaim[]>([]);
  const [reviewCounts, setReviewCounts] = useState<{ pending: number; approved: number; rejected: number }>({ pending: 0, approved: 0, rejected: 0 });
  const [detailClaimId, setDetailClaimId] = useState<string | null>(null);

  // conflict state
  const [conflicts, setConflicts] = useState<ConflictView[]>([]);
  const [conflictDetail, setConflictDetail] = useState<ConflictView | null>(null);

  // publishing state
  const [approved, setApproved] = useState<ReviewClaim[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [preview, setPreview] = useState<{ items: PublishItem[]; reconciliation: Recon } | null>(null);
  const [confirmPublish, setConfirmPublish] = useState(false);
  const [publishResult, setPublishResult] = useState<{ results: PublishItem[]; reconciliation: Recon; blockedByReconciliation: boolean } | null>(null);
  const [legacy, setLegacy] = useState<LegacyPreview | null>(null);
  const [resolveClaimId, setResolveClaimId] = useState<string | null>(null);

  const loadReview = useMutation({
    mutationFn: async (): Promise<{ claims: ReviewClaim[]; counts: { pending: number; approved: number; rejected: number } }> =>
      ensureOk(await daman().mobileKnowledgeListClaimsForReview({ documentId, status: 'pending' })),
    onSuccess: (r) => { setReviewClaims(r.claims); setReviewCounts(r.counts); setStatus(null); }, onError: fail,
  });
  const loadApproved = useMutation({
    mutationFn: async (): Promise<{ claims: ReviewClaim[] }> => ensureOk(await daman().mobileKnowledgeListClaimsForReview({ documentId, status: 'approved' })),
    onSuccess: (r) => { setApproved(r.claims); setPreview(null); setPublishResult(null); setSelected(new Set()); }, onError: fail,
  });
  const loadConflicts = useMutation({
    mutationFn: async (): Promise<{ conflicts: ConflictView[] }> => ensureOk(await daman().mobileKnowledgeListOpenClaimConflicts({})),
    onSuccess: (r) => setConflicts(r.conflicts), onError: fail,
  });
  const doPreview = useMutation({
    mutationFn: async (ids: string[]): Promise<{ items: PublishItem[]; reconciliation: Recon }> => ensureOk(await daman().mobileKnowledgeGetPublishingPreview({ claimIds: ids })),
    onSuccess: (r) => { setPreview(r); setPublishResult(null); setLegacy(null); }, onError: fail,
  });
  const inspectLegacy = useMutation({
    mutationFn: async (claimId: string): Promise<LegacyPreview> => ensureOk(await daman().mobileKnowledgeGetLegacyDestinationConflictPreview({ claimId })),
    onSuccess: (r) => setLegacy(r), onError: fail,
  });
  const doPublish = useMutation({
    mutationFn: async (ids: string[]): Promise<{ results: PublishItem[]; reconciliation: Recon; blockedByReconciliation: boolean }> =>
      ensureOk(await daman().mobileKnowledgePublishReviewedClaimsBatch({ claimIds: ids, confirm: true })),
    onSuccess: (r) => {
      setPublishResult(r);
      setStatus(r.blockedByReconciliation ? { tone: 'error', text: 'فشلت المطابقة (reconciliation) — لم يُنشر شيء.' } : { tone: 'ok', text: `اكتمل النشر: ${r.reconciliation.published} جديدة و${r.reconciliation.replaced} مستبدلة.` });
      setConfirmPublish(false); loadApproved.mutate();
    }, onError: fail,
  });

  const selectedIds = useMemo(() => [...selected], [selected]);
  const canPublish = confirmPublish && selectedIds.length > 0 && !!preview && preview.reconciliation.holds
    && preview.items.some((i) => i.outcome === 'published' || i.outcome === 'replaced')
    && !preview.items.some((i) => i.reason === 'conflict_open');

  return (
    <div data-section="claim-governance" className="space-y-4">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-3xl bg-slate-950/90 px-5 py-3.5 ring-1 ring-slate-800">
        <div className="min-w-0">
          <div className="text-[11px] text-slate-500">حوكمة الادعاءات — مراجعة بشرية ونشر محكوم</div>
          <div className="truncate text-base font-black text-slate-50" dir="ltr">{documentId.slice(0, 8)}…</div>
        </div>
        <div className="ms-auto flex items-center gap-2">
          <GhostButton label="→ رجوع" onClick={onBack} />
        </div>
      </div>

      {status ? <div className={`rounded-2xl px-5 py-3 text-sm leading-6 ring-1 ${status.tone === 'error' ? 'bg-rose-950/40 text-rose-100 ring-rose-800/60' : status.tone === 'warn' ? 'bg-amber-950/40 text-amber-100 ring-amber-800/60' : 'bg-emerald-950/40 text-emerald-100 ring-emerald-800/60'}`}>{status.text}</div> : null}

      {/* tab switch */}
      <div data-section="governance-tab-switch" className="inline-flex flex-wrap rounded-2xl bg-slate-950/70 p-1 ring-1 ring-slate-800">
        {([['review', 'مراجعة الادعاءات'], ['conflicts', 'مركز التعارضات'], ['publishing', 'معاينة النشر']] as const).map(([k, label]) => (
          <button key={k} type="button" onClick={() => setTab(k)}
            className={`rounded-xl px-5 py-2 text-sm font-black ${tab === k ? 'bg-violet-950/80 text-violet-100' : 'text-slate-400 hover:text-slate-200'}`}>{label}</button>
        ))}
      </div>

      {/* ── REVIEW ── */}
      {tab === 'review' ? (
        <CanvasBlock title="مراجعة الادعاءات" hint="قرار الإنسان وحده — قبول للنشر لا يكتب حقيقة، بل يحوّل الادعاء إلى حالة معتمدة تمهيدية." tone="violet"
          actions={<GhostButton label={loadReview.isPending ? '…' : 'تحميل الادعاءات'} onClick={() => loadReview.mutate()} disabled={loadReview.isPending} />}>
          <div className="mb-3 flex flex-wrap items-end gap-x-8 gap-y-3">
            <InlineStat value={reviewCounts.pending} label="بانتظار المراجعة" tone="violet" />
            <InlineStat value={reviewCounts.approved} label="معتمد للنشر" tone="emerald" />
            <InlineStat value={reviewCounts.rejected} label="مرفوض" tone="rose" />
          </div>
          {reviewClaims.length === 0 ? <CockpitEmpty title="لا ادعاءات بانتظار المراجعة" hint="اضغط «تحميل الادعاءات»." /> : (
            <div className="space-y-1.5">
              {reviewClaims.map((c) => (
                <ListRow key={c.id} onClick={() => setDetailClaimId(c.id)}>
                  <StatePill label={FIELD_AR[c.fieldKey] ?? c.fieldKey} tone={c.fieldKey === 'unmapped_claim' ? 'slate' : 'cyan'} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-3 text-sm">
                      <span className="font-black text-slate-100" dir="auto">{c.valueRaw}{c.unit ? ` ${c.unit}` : ''}</span>
                      {c.valueNormalized ? <span className="font-mono text-xs text-slate-400" dir="ltr">→ {c.valueNormalized}</span> : null}
                    </div>
                    <div className="mt-0.5 truncate text-xs text-slate-500" dir="auto">«{c.evidenceQuote.slice(0, 80)}»</div>
                  </div>
                  {c.conflictGroupId ? <StatePill label="تعارض" tone="amber" /> : null}
                  <StatePill label={c.resolvedDeviceModelId ? 'جهاز مربوط' : 'بلا جهاز'} tone={c.resolvedDeviceModelId ? 'emerald' : 'slate'} />
                  <span className="text-xs font-bold text-cyan-300">فتح المراجعة ←</span>
                </ListRow>
              ))}
            </div>
          )}
        </CanvasBlock>
      ) : null}

      {/* ── CONFLICTS ── */}
      {tab === 'conflicts' ? (
        <CanvasBlock title="مركز التعارضات" hint="التعارض المفتوح يمنع النشر — الترجيح اقتراح فقط، والقرار بشري." tone="amber"
          actions={<GhostButton label={loadConflicts.isPending ? '…' : 'تحميل التعارضات'} onClick={() => loadConflicts.mutate()} disabled={loadConflicts.isPending} />}>
          {conflicts.length === 0 ? <CockpitEmpty title="لا تعارضات مفتوحة" hint="اضغط «تحميل التعارضات»." /> : (
            <div className="space-y-1.5">
              {conflicts.map((cf) => (
                <ListRow key={cf.groupKey} onClick={() => setConflictDetail(cf)}>
                  <StatePill label={FIELD_AR[cf.fieldKey] ?? cf.fieldKey} tone="amber" />
                  <div className="min-w-0 flex-1 text-sm text-slate-200">
                    <span className="font-mono text-xs text-slate-500" dir="ltr">{cf.deviceModelId.slice(0, 8)}…</span>
                    <span className="ms-2">{cf.claims.length} قيم متعارضة{cf.existingFact ? ' + حقيقة حالية' : ''}</span>
                  </div>
                  <StatePill label={cf.status === 'open' ? 'مفتوح' : cf.status} tone="rose" />
                  <span className="text-xs font-bold text-cyan-300">حسم ←</span>
                </ListRow>
              ))}
            </div>
          )}
        </CanvasBlock>
      ) : null}

      {/* ── PUBLISHING ── */}
      {tab === 'publishing' ? (
        <CanvasBlock title="معاينة النشر" hint="مرحلة منفصلة بعد الاعتماد — النشر يحتاج تأكيدًا صريحًا ومطابقة متوازنة وغياب التعارضات." tone="emerald"
          actions={<GhostButton label={loadApproved.isPending ? '…' : 'تحميل المعتمدة'} onClick={() => loadApproved.mutate()} disabled={loadApproved.isPending} />}>
          {approved.length === 0 ? <CockpitEmpty title="لا ادعاءات معتمدة للنشر" hint="اعتمد ادعاءات من تبويب المراجعة أولًا." /> : (
            <div className="space-y-4">
              <div data-section="publish-selection" className="space-y-1.5">
                {approved.map((c) => (
                  <label key={c.id} className="flex cursor-pointer items-center gap-3 rounded-2xl bg-slate-900/60 px-4 py-2.5 ring-1 ring-slate-800 hover:bg-slate-900">
                    <input type="checkbox" checked={selected.has(c.id)} onChange={(e) => setSelected((s) => { const n = new Set(s); if (e.target.checked) n.add(c.id); else n.delete(c.id); return n; })} className="h-4 w-4 accent-emerald-500" />
                    <StatePill label={FIELD_AR[c.fieldKey] ?? c.fieldKey} tone="cyan" />
                    <span className="min-w-0 flex-1 text-sm font-bold text-slate-100" dir="auto">{c.valueNormalized ?? c.valueRaw}{c.unit ? ` ${c.unit}` : ''}</span>
                    <StatePill label={c.resolvedDeviceModelId ? 'جهاز مربوط' : 'بلا جهاز'} tone={c.resolvedDeviceModelId ? 'emerald' : 'rose'} />
                  </label>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <GhostButton label={doPreview.isPending ? '…' : 'معاينة النشر'} tone="cyan" onClick={() => doPreview.mutate(selectedIds)} disabled={doPreview.isPending || selectedIds.length === 0} />
                <span className="text-xs text-slate-500">محدد: {selectedIds.length} (الحد الأقصى 20)</span>
              </div>

              {preview ? (
                <div data-section="publishing-preview" className="space-y-3 rounded-2xl bg-slate-950/60 p-4 ring-1 ring-slate-800">
                  <div className="flex flex-wrap items-end gap-x-8 gap-y-3">
                    <InlineStat value={preview.reconciliation.selected} label="مختارة" tone="cyan" />
                    <InlineStat value={preview.reconciliation.published} label="ستُكتب جديدة" tone="emerald" />
                    <InlineStat value={preview.reconciliation.replaced} label="استبدال (نسخة أحدث)" tone="violet" />
                    <InlineStat value={preview.reconciliation.skippedDuplicate} label="مكررة (تُتخطى)" tone="slate" />
                    <InlineStat value={preview.reconciliation.blocked} label="محظورة" tone="rose" />
                  </div>
                  <div className="space-y-1">
                    {preview.items.map((it) => (
                      <div key={it.claimId} className="flex flex-wrap items-center gap-2 rounded-xl bg-slate-900/60 px-3 py-2 text-xs">
                        <StatePill label={it.fieldKey ? (FIELD_AR[it.fieldKey] ?? it.fieldKey) : it.claimId.slice(0, 8)} tone="cyan" />
                        <span className="font-bold text-slate-200" dir="auto">{it.value ?? '—'}</span>
                        <StatePill label={outcomeAr(it.outcome)} tone={outcomeTone(it.outcome)} />
                        {it.reason ? <span className={LEGACY_REASONS.has(it.reason) ? 'font-bold text-amber-300' : 'text-slate-500'}>{BLOCK_AR[it.reason] ?? it.reason}</span> : null}
                        {it.reason && LEGACY_REASONS.has(it.reason) ? <GhostButton label="فحص البيانات القديمة" onClick={() => inspectLegacy.mutate(it.claimId)} disabled={inspectLegacy.isPending} /> : null}
                      </div>
                    ))}
                  </div>
                  <div data-section="reconciliation" className={`rounded-xl px-3 py-2 text-xs font-bold ${preview.reconciliation.holds ? 'bg-emerald-950/40 text-emerald-200 ring-1 ring-emerald-800/50' : 'bg-rose-950/50 text-rose-100 ring-1 ring-rose-700'}`}>
                    {preview.reconciliation.holds ? 'المطابقة متوازنة (holds = true) — selected = published + replaced + skipped + blocked + failed' : '⚠ المطابقة غير متوازنة — النشر محظور'}
                  </div>
                  {legacy && legacy.destination ? (
                    <div data-section="legacy-destination-panel" className="space-y-2 rounded-xl bg-amber-950/20 p-3 ring-1 ring-amber-800/50">
                      <div className="text-xs font-black text-amber-200">فحص البيانات القديمة في الوجهة — التصنيف: {legacy.destination.classification}</div>
                      <div className="text-xs text-slate-300">القيمة المراد نشرها: <span className="font-bold text-emerald-300">{legacy.claimCanonicalValue}</span> · القيم الحالية: {legacy.destination.distinctCanonicalValues.join('، ')}</div>
                      <div className="space-y-1">
                        {legacy.destination.rows.map((row) => (
                          <div key={row.rowId} className="flex flex-wrap items-center gap-2 rounded-lg bg-slate-950/50 px-2.5 py-1.5 text-[11px]">
                            <span className="font-bold text-slate-100" dir="auto">{row.rawValue}</span>
                            <span className="font-mono text-slate-400" dir="ltr">→ {row.canonicalValue ?? '؟'}</span>
                            <StatePill label={row.governed ? 'محكوم' : 'قديم'} tone={row.governed ? 'emerald' : 'amber'} />
                            <span className="text-slate-500">{row.sourceKind}</span>
                          </div>
                        ))}
                      </div>
                      <div className="text-[11px] leading-5 text-slate-400">مكافئ: {legacy.destination.equivalentRows} · متعارض: {legacy.destination.conflictingRows} · النشر محظور حتى التسوية البشرية. لا حذف تلقائي، لا نشر رغمًا، لا تجاهل.</div>
                      <GhostButton label="مركز التسوية (تقاعد غير مدمّر)" tone="cyan" onClick={() => setResolveClaimId(legacy.claimId)} />
                    </div>
                  ) : null}
                  <label className="flex items-center gap-2 text-sm text-slate-200">
                    <input type="checkbox" data-section="publish-confirm" checked={confirmPublish} onChange={(e) => setConfirmPublish(e.target.checked)} className="h-4 w-4 accent-emerald-500" />
                    أؤكد نشر الحقائق المعتمدة المحددة (قرار لا رجعة فيه يُسجَّل بالكامل).
                  </label>
                  <PrimaryButton label={doPublish.isPending ? 'جارٍ النشر…' : 'نشر الحقائق المعتمدة'} onClick={() => doPublish.mutate(selectedIds)} disabled={!canPublish || doPublish.isPending} busy={doPublish.isPending} />
                </div>
              ) : null}

              {publishResult ? (
                <div data-section="publish-result" className="space-y-2 rounded-2xl bg-slate-950/70 p-4 ring-1 ring-slate-800">
                  <div className="text-sm font-black text-slate-100">نتيجة النشر</div>
                  <div className="flex flex-wrap items-end gap-x-8 gap-y-2">
                    <InlineStat value={publishResult.reconciliation.published} label="نُشرت" tone="emerald" />
                    <InlineStat value={publishResult.reconciliation.replaced} label="استُبدلت" tone="violet" />
                    <InlineStat value={publishResult.reconciliation.skippedDuplicate} label="تُخطّيت" tone="slate" />
                    <InlineStat value={publishResult.reconciliation.blocked} label="حُظرت" tone="rose" />
                    <InlineStat value={publishResult.reconciliation.failed} label="فشلت" tone="rose" />
                  </div>
                  <div className="space-y-1">
                    {publishResult.results.map((it) => (
                      <div key={it.claimId} className="flex flex-wrap items-center gap-2 rounded-xl bg-slate-900/60 px-3 py-2 text-xs">
                        <StatePill label={it.fieldKey ? (FIELD_AR[it.fieldKey] ?? it.fieldKey) : it.claimId.slice(0, 8)} tone="cyan" />
                        <StatePill label={outcomeAr(it.outcome)} tone={outcomeTone(it.outcome)} />
                        {it.factVersion ? <span className="font-mono text-slate-400" dir="ltr">v{it.factVersion}</span> : null}
                        {it.provenanceId ? <span className="font-mono text-[10px] text-slate-500" dir="ltr">prov {it.provenanceId.slice(0, 8)}…</span> : null}
                        {it.reason ? <span className="text-slate-500">{BLOCK_AR[it.reason] ?? it.reason}</span> : null}
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          )}
        </CanvasBlock>
      ) : null}

      {/* Claim Review Drawer — NO publish button here by design */}
      <DetailsDrawer open={detailClaimId != null} title="مراجعة الادعاء" onClose={() => setDetailClaimId(null)}>
        {detailClaimId ? <ClaimReviewDrawer claimId={detailClaimId} onDone={() => { setDetailClaimId(null); loadReview.mutate(); }} onError={fail} /> : null}
      </DetailsDrawer>

      {/* Conflict resolution drawer */}
      <DetailsDrawer open={conflictDetail != null} title="حسم التعارض" onClose={() => setConflictDetail(null)}>
        {conflictDetail ? <ConflictResolveDrawer conflict={conflictDetail} onDone={() => { setConflictDetail(null); loadConflicts.mutate(); }} onError={fail} /> : null}
      </DetailsDrawer>

      {/* MKI-16D: non-destructive legacy resolution center */}
      <DetailsDrawer open={resolveClaimId != null} title="مركز التسوية غير المدمّرة" onClose={() => setResolveClaimId(null)}>
        {resolveClaimId ? <LegacyResolutionCenter claimId={resolveClaimId} onDone={() => { setResolveClaimId(null); if (preview) doPreview.mutate(selectedIds); setLegacy(null); }} onError={fail} /> : null}
      </DetailsDrawer>
    </div>
  );
}

function outcomeAr(o: string): string {
  return o === 'published' ? 'ستُنشر' : o === 'replaced' ? 'استبدال' : o === 'skipped_duplicate' ? 'مكررة' : o === 'failed' ? 'فشل' : 'محظورة';
}
function outcomeTone(o: string): StateTone {
  return o === 'published' ? 'emerald' : o === 'replaced' ? 'violet' : o === 'skipped_duplicate' ? 'slate' : 'rose';
}

interface ConflictView { conflictId: string | null; groupKey: string; deviceModelId: string; fieldKey: string; status: string; claims: Array<{ claimId: string; valueNormalized: string; unit: string | null; trustTier: string; matchMethod: string; regionHint: string | null; status: string }>; existingFact: { claimId: string; valueNormalized: string } | null; suggestedWinnerClaimId: string | null; suggestionReason: string | null; requiresRegionReview: boolean }

// ---- Claim Review Drawer ----
function ClaimReviewDrawer({ claimId, onDone, onError }: { claimId: string; onDone: () => void; onError: (e: unknown) => void }) {
  const [detail, setDetail] = useState<ClaimReviewDetailShape | null>(null);
  const [mode, setMode] = useState<'idle' | 'edit' | 'reject'>('idle');
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [editedValue, setEditedValue] = useState('');
  const [editedUnit, setEditedUnit] = useState('');

  const load = useMutation({
    mutationFn: async (): Promise<ClaimReviewDetailShape> => ensureOk(await daman().mobileKnowledgeGetClaimReviewDetail({ claimId })),
    onSuccess: (d) => setDetail(d), onError,
  });
  const [deviceOpen, setDeviceOpen] = useState(false);
  const decide = useMutation({
    mutationFn: async (payload: Record<string, unknown>): Promise<{ applied: boolean; message: string }> => ensureOk(await daman().mobileKnowledgeSubmitClaimReviewDecision(payload)),
    onSuccess: () => onDone(), onError,
  });
  const detectConflict = useMutation({
    mutationFn: async (): Promise<{ conflict: ConflictView | null }> => ensureOk(await daman().mobileKnowledgeDetectClaimConflict({ claimId })),
    onSuccess: () => load.mutate(), onError,
  });

  if (!detail) return <div className="space-y-3"><PrimaryButton label={load.isPending ? '…' : 'تحميل التفاصيل'} onClick={() => load.mutate()} busy={load.isPending} /></div>;
  const c = detail.claim; if (!c) return <CockpitEmpty title="الادعاء غير موجود" />;
  const elig = detail.eligibility;

  return (
    <div className="space-y-4 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <StatePill label={FIELD_AR[String(c.fieldKey)] ?? String(c.fieldKey)} tone="cyan" />
        <StatePill label={String(c.matchMethod)} tone={methodTone(String(c.matchMethod))} />
        <StatePill label={String(c.status)} tone={c.status === 'pending' ? 'violet' : 'slate'} />
        {detail.conflict ? <StatePill label={`تعارض: ${detail.conflict.status}`} tone="rose" /> : null}
      </div>
      <div className="space-y-1.5 text-slate-300">
        <div>القيمة الخام: <span className="font-black text-slate-100" dir="auto">{String(c.valueRaw)}{c.unit ? ` ${c.unit}` : ''}</span></div>
        {c.valueNormalized ? <div>القيمة المقترحة: <span className="font-mono text-xs text-emerald-300" dir="ltr">{String(c.valueNormalized)}</span></div> : null}
        <div>المصدر: {detail.source?.name} · طبقة الثقة: <span className="font-bold">{detail.source?.trustTier}</span> · المنطقة: {detail.document?.region ?? 'مجهولة'}</div>
        <div className="font-mono text-xs text-slate-500" dir="ltr">device: {c.resolvedDeviceModelId ? String(c.resolvedDeviceModelId).slice(0, 12) + '…' : 'غير مربوط'}</div>
      </div>
      <section>
        <h5 className="text-xs font-black text-slate-400">الاقتباس الدليل</h5>
        <blockquote className="mt-1 rounded-xl bg-slate-950/70 p-3 leading-7 text-slate-200 ring-1 ring-slate-800" dir="auto" style={{ overflowWrap: 'anywhere' }}>«{String(c.evidenceQuote)}»</blockquote>
      </section>
      {detail.currentProvenance ? (
        <div className="rounded-xl bg-slate-900/60 px-3 py-2 text-xs text-slate-300">حقيقة حالية منشورة: نسخة v{String(detail.currentProvenance.factVersion)} · اعتمدها {String(detail.currentProvenance.approvedBy)}</div>
      ) : null}

      {/* device resolution (governed picker) + conflict detection */}
      <div className="flex flex-wrap gap-2">
        {!c.resolvedDeviceModelId ? <GhostButton label="اختيار وربط الجهاز" tone="cyan" onClick={() => setDeviceOpen((v) => !v)} /> : null}
        {c.resolvedDeviceModelId ? <GhostButton label={detectConflict.isPending ? '…' : 'فحص التعارض'} onClick={() => detectConflict.mutate()} disabled={detectConflict.isPending} /> : null}
      </div>
      {deviceOpen && !c.resolvedDeviceModelId ? (
        <DeviceResolvePanel claimId={claimId} onResolved={() => { setDeviceOpen(false); load.mutate(); }} onError={onError} />
      ) : null}

      {elig.reasons.length > 0 ? <div className="rounded-xl bg-amber-950/30 px-3 py-2 text-xs leading-6 text-amber-200 ring-1 ring-amber-800/50">تنبيهات: {elig.reasons.map((r) => BLOCK_AR[r] ?? r).join(' · ')}</div> : null}

      {mode === 'idle' ? (
        <div data-section="review-decisions" className="flex flex-wrap gap-2">
          <PrimaryButton label="قبول للنشر" onClick={() => decide.mutate({ claimId, decision: 'approve_for_publishing', confirm: true, note })} disabled={!elig.canApprove || decide.isPending} />
          <GhostButton label="تعديل ثم قبول" tone="cyan" onClick={() => { setMode('edit'); setEditedValue(String(c.valueNormalized ?? c.valueRaw)); }} disabled={!elig.canEdit} />
          <GhostButton label="رفض" tone="rose" onClick={() => setMode('reject')} disabled={!elig.canReject} />
          <GhostButton label="تأجيل" onClick={() => decide.mutate({ claimId, decision: 'defer', confirm: true, note })} disabled={!elig.canDefer || decide.isPending} />
        </div>
      ) : null}

      {mode === 'edit' ? (
        <div data-section="edit-form" className="space-y-2 rounded-xl bg-slate-950/60 p-3 ring-1 ring-slate-800">
          <div className="text-xs font-black text-slate-400">تعديل القيمة (يُحفظ الأصل ويُسجَّل)</div>
          <div className="flex gap-2">
            <input value={editedValue} onChange={(e) => setEditedValue(e.target.value)} placeholder="القيمة المعدّلة" dir="auto" className="flex-1 rounded-lg bg-slate-900 px-3 py-2 text-sm text-slate-100 ring-1 ring-slate-700" />
            <input value={editedUnit} onChange={(e) => setEditedUnit(e.target.value)} placeholder="وحدة" dir="ltr" className="w-24 rounded-lg bg-slate-900 px-3 py-2 text-sm text-slate-100 ring-1 ring-slate-700" />
          </div>
          <select value={reason} onChange={(e) => setReason(e.target.value)} className="w-full rounded-lg bg-slate-900 px-3 py-2 text-sm text-slate-100 ring-1 ring-slate-700">
            <option value="">— سبب التعديل —</option>
            {EDIT_REASONS_AR.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <div className="flex gap-2">
            <PrimaryButton label="حفظ التعديل والاعتماد" onClick={() => decide.mutate({ claimId, decision: 'edit_and_approve', reasonCode: reason, editedValue, editedUnit: editedUnit || undefined, confirm: true, note })} disabled={!reason || !editedValue || decide.isPending} />
            <GhostButton label="إلغاء" onClick={() => setMode('idle')} />
          </div>
        </div>
      ) : null}

      {mode === 'reject' ? (
        <div data-section="reject-form" className="space-y-2 rounded-xl bg-slate-950/60 p-3 ring-1 ring-slate-800">
          <select value={reason} onChange={(e) => setReason(e.target.value)} className="w-full rounded-lg bg-slate-900 px-3 py-2 text-sm text-slate-100 ring-1 ring-slate-700">
            <option value="">— سبب الرفض —</option>
            {REJECT_REASONS_AR.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="ملاحظة (اختياري)" dir="auto" className="w-full rounded-lg bg-slate-900 px-3 py-2 text-sm text-slate-100 ring-1 ring-slate-700" />
          <div className="flex gap-2">
            <PrimaryButton label="تأكيد الرفض" onClick={() => decide.mutate({ claimId, decision: 'reject', reasonCode: reason, confirm: true, note })} disabled={!reason || decide.isPending} />
            <GhostButton label="إلغاء" onClick={() => setMode('idle')} />
          </div>
        </div>
      ) : null}

      <p className="text-[11px] leading-5 text-slate-500">قبول الادعاء للنشر لا يكتب أي حقيقة — النشر خطوة منفصلة في تبويب «معاينة النشر» خلف تأكيد ومطابقة.</p>
    </div>
  );
}
interface ClaimReviewDetailShape { claim: Record<string, unknown> | null; document: { id: string; region: string | null; contentPreview: string } | null; source: { name: string; trustTier: string } | null; conflict: { status: string } | null; currentProvenance: Record<string, unknown> | null; eligibility: { canApprove: boolean; canEdit: boolean; canReject: boolean; canDefer: boolean; reasons: string[] } }

// ---- Device Resolve Panel (MKI-16C-R1): suggestions (non-binding) + explicit select-existing + explicit create ----
interface DeviceCandidate { deviceModelId: string; brandName: string; modelName: string; familyName: string | null; releaseYear: number | null; status: string; hasProfile: boolean; matchReasons: string[] }
interface DeviceSuggestion { brandName: string | null; modelName: string | null; suggestionSources: string[]; suggestionOnly: boolean; confidenceKind: string; requiresHumanConfirmation: boolean }
function DeviceResolvePanel({ claimId, onResolved, onError }: { claimId: string; onResolved: () => void; onError: (e: unknown) => void }) {
  const [query, setQuery] = useState('');
  const [suggestion, setSuggestion] = useState<DeviceSuggestion | null>(null);
  const [candidates, setCandidates] = useState<DeviceCandidate[]>([]);
  const [picked, setPicked] = useState<string | null>(null);
  const [confirmSelect, setConfirmSelect] = useState(false);
  const [createBrand, setCreateBrand] = useState('');
  const [createModel, setCreateModel] = useState('');
  const [confirmCreate, setConfirmCreate] = useState(false);
  const [searched, setSearched] = useState(false);

  const search = useMutation({
    mutationFn: async (): Promise<{ suggestion: DeviceSuggestion; candidates: DeviceCandidate[] }> => ensureOk(await daman().mobileKnowledgeSearchDeviceModelsForClaim({ claimId, query: query || undefined })),
    onSuccess: (r) => { setSuggestion(r.suggestion); setCandidates(r.candidates); setSearched(true); setCreateBrand(r.suggestion.brandName ?? ''); setCreateModel(r.suggestion.modelName ?? ''); }, onError,
  });
  const linkExisting = useMutation({
    mutationFn: async (deviceModelId: string): Promise<{ resolved: boolean; message: string }> => ensureOk(await daman().mobileKnowledgeResolveClaimDevice({ claimId, mode: 'select_existing', deviceModelId, confirm: true })),
    onSuccess: () => onResolved(), onError,
  });
  const createLink = useMutation({
    mutationFn: async (): Promise<{ resolved: boolean; message: string }> => ensureOk(await daman().mobileKnowledgeResolveClaimDevice({ claimId, mode: 'confirm_identity', brandName: createBrand, modelName: createModel, allowCreate: true, confirm: true })),
    onSuccess: () => onResolved(), onError,
  });

  return (
    <div data-section="device-resolve-panel" className="space-y-3 rounded-2xl bg-slate-950/70 p-4 ring-1 ring-slate-800">
      <div className="flex items-center gap-2">
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="ابحث عن جهاز (مثال: Galaxy A15)" dir="auto" className="flex-1 rounded-lg bg-slate-900 px-3 py-2 text-sm text-slate-100 ring-1 ring-slate-700" />
        <GhostButton label={search.isPending ? '…' : 'بحث'} tone="cyan" onClick={() => search.mutate()} disabled={search.isPending} />
      </div>
      {suggestion ? (
        <div data-section="device-suggestion" className="rounded-xl bg-slate-900/60 px-3 py-2 text-xs leading-6 text-slate-300">
          <div className="font-black text-amber-200">هذه اقتراحات فقط ولن يتم الربط دون اختيارك.</div>
          <div>العلامة المقترحة: <span className="font-bold text-slate-100">{suggestion.brandName ?? '—'}</span> · الموديل المقترح: <span className="font-bold text-slate-100">{suggestion.modelName ?? '—'}</span></div>
          <div className="text-slate-500">المصادر: {suggestion.suggestionSources.join('، ') || '—'} · نوع الثقة: {suggestion.confidenceKind}</div>
        </div>
      ) : null}

      {candidates.length > 0 ? (
        <div data-section="device-candidates" className="space-y-1.5">
          {candidates.map((cd) => (
            <label key={cd.deviceModelId} className="flex cursor-pointer flex-wrap items-center gap-2 rounded-xl bg-slate-900/60 px-3 py-2 ring-1 ring-slate-800 hover:bg-slate-900">
              <input type="radio" name="devpick" checked={picked === cd.deviceModelId} onChange={() => { setPicked(cd.deviceModelId); setConfirmSelect(false); }} className="h-4 w-4 accent-cyan-500" />
              <span className="font-bold text-slate-100">{cd.brandName} · {cd.modelName}</span>
              {cd.releaseYear ? <span className="text-xs text-slate-500" dir="ltr">{cd.releaseYear}</span> : null}
              <StatePill label={cd.hasProfile ? 'له ملف' : 'بلا ملف'} tone={cd.hasProfile ? 'emerald' : 'slate'} />
              {cd.matchReasons.length > 0 ? <span className="text-[10px] text-slate-500">أسباب: {cd.matchReasons.join('، ')}</span> : null}
            </label>
          ))}
          {picked ? (
            <div className="space-y-2 rounded-xl bg-slate-950/60 p-3 ring-1 ring-slate-800">
              <label className="flex items-center gap-2 text-sm text-slate-200">
                <input type="checkbox" data-section="confirm-select-device" checked={confirmSelect} onChange={(e) => setConfirmSelect(e.target.checked)} className="h-4 w-4 accent-cyan-500" />
                أؤكد ربط هذا الجهاز بالادعاء.
              </label>
              <PrimaryButton label="اختيار هذا الجهاز وربطه" onClick={() => linkExisting.mutate(picked)} disabled={!confirmSelect || linkExisting.isPending} busy={linkExisting.isPending} />
            </div>
          ) : null}
        </div>
      ) : searched ? <CockpitEmpty title="لا يوجد جهاز مطابق" hint="أنشئ سجل جهاز جديد أدناه بعد التأكيد." /> : null}

      {searched ? (
        <div data-section="device-create-new" className="space-y-2 rounded-xl bg-slate-950/60 p-3 ring-1 ring-slate-800">
          <div className="text-xs font-black text-slate-400">إنشاء سجل جهاز جديد</div>
          <div className="flex gap-2">
            <input value={createBrand} onChange={(e) => setCreateBrand(e.target.value)} placeholder="العلامة" dir="auto" className="flex-1 rounded-lg bg-slate-900 px-3 py-2 text-sm text-slate-100 ring-1 ring-slate-700" />
            <input value={createModel} onChange={(e) => setCreateModel(e.target.value)} placeholder="الموديل" dir="auto" className="flex-1 rounded-lg bg-slate-900 px-3 py-2 text-sm text-slate-100 ring-1 ring-slate-700" />
          </div>
          <label className="flex items-center gap-2 text-sm text-slate-200">
            <input type="checkbox" data-section="confirm-create-device" checked={confirmCreate} onChange={(e) => setConfirmCreate(e.target.checked)} className="h-4 w-4 accent-emerald-500" />
            أؤكد عدم وجود جهاز مطابق وإنشاء سجل جديد.
          </label>
          <PrimaryButton label="إنشاء الجهاز وربطه" onClick={() => createLink.mutate()} disabled={!confirmCreate || !createBrand || !createModel || createLink.isPending} busy={createLink.isPending} />
        </div>
      ) : null}
      <p className="text-[11px] leading-5 text-slate-500">لا ربط تلقائي ولا إنشاء تلقائي — الاختيار والتأكيد البشريان هما السلطة الوحيدة.</p>
    </div>
  );
}

// ---- MKI-16D Legacy Resolution Center (non-destructive lifecycle) ----
interface LifecycleRow { rowId: string; rawValue: string; canonicalValue: string | null; sourceKind: string; lifecycleStatus: string; lifecycleVersion: number; retirementReason: string | null; retirementPolicy: string; retirable: boolean; equivalent: boolean; conflicting: boolean }
interface ResolutionPreview { claimId: string; error?: string; claimCanonicalValue: string | null; fieldKey: string; activeRows: LifecycleRow[]; historicalRows: LifecycleRow[]; equivalentActiveRows: number; conflictingActiveRows: number; proposedSafeActions: string[]; protectedConflicts: number; destinationFingerprint: string; requiresHumanDecision: boolean }
const RETIRE_REASONS_AR: Array<[string, string]> = [
  ['superseded_by_governed_fact', 'استبدال بحقيقة محكومة'], ['conflicting_with_evidence', 'يعارض الدليل'],
  ['incorrect_legacy_value', 'قيمة قديمة خاطئة'], ['duplicate_legacy_row', 'صف مكرر'], ['other', 'أخرى'],
];
const ACTION_AR: Record<string, string> = {
  adopt_equivalent_legacy: 'اعتماد صف قديم مكافئ', choose_claim_and_retire_conflicts: 'اختيار قيمة الادعاء وتقاعد المتعارض',
  keep_existing_legacy: 'الاحتفاظ بالقيمة القديمة', mark_legacy_row_invalid: 'تعليم صف غير صالح', defer: 'تأجيل',
};
function LegacyResolutionCenter({ claimId, onDone, onError }: { claimId: string; onDone: () => void; onError: (e: unknown) => void }) {
  const [pv, setPv] = useState<ResolutionPreview | null>(null);
  const [action, setAction] = useState<string>('');
  const [reason, setReason] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirm, setConfirm] = useState(false);
  const [result, setResult] = useState<{ message: string; lifecycleOnly?: boolean; publishingPerformed?: boolean; provenanceCreated?: boolean; reconciliation?: Recon & { rowsRetired?: number; equivalentRowsKept?: number; activeRowsAfter?: number } } | null>(null);

  const load = useMutation({
    mutationFn: async (): Promise<ResolutionPreview> => ensureOk(await daman().mobileKnowledgeGetLegacyResolutionPreview({ claimId })),
    onSuccess: (r) => { setPv(r); setAction(''); setSelected(new Set()); setConfirm(false); setResult(null); }, onError,
  });
  const resolve = useMutation({
    mutationFn: async (): Promise<{ resolved: boolean; message: string; reasonCode: string; lifecycleOnly?: boolean; publishingPerformed?: boolean; provenanceCreated?: boolean; reconciliation?: Recon }> => ensureOk(await daman().mobileKnowledgeResolveLegacyDestinationConflict({
      claimId, decision: action, reasonCode: reason || undefined,
      selectedRowIds: [...selected], conflictingRowIds: [...selected],
      destinationFingerprint: pv?.destinationFingerprint, confirm: true,
    })),
    // MKI-16D-R1: retirement is lifecycle-only — do NOT auto-publish. Show the decoupled result; the operator
    // re-inspects and decides publishing/adoption as a SEPARATE explicit step.
    onSuccess: (r) => { setResult(r); load.mutate(); }, onError,
  });

  if (result) return (
    <div data-section="legacy-resolution-result" className="space-y-3 text-sm">
      <div className="rounded-2xl bg-emerald-950/30 px-4 py-3 leading-7 text-emerald-100 ring-1 ring-emerald-800/50">تمت تسوية الصفوف القديمة غير تدميريًا. لم يتم نشر الحقيقة بعد.</div>
      <div className="text-xs text-slate-300">{result.message}</div>
      {result.reconciliation ? (
        <div className="flex flex-wrap gap-x-6 gap-y-2 text-xs text-slate-400">
          <span>مُقاعدة: {result.reconciliation.rowsRetired ?? '—'}</span>
          <span>مكافئة باقية: {result.reconciliation.equivalentRowsKept ?? '—'}</span>
          <span>نشطة بعد: {result.reconciliation.activeRowsAfter ?? '—'}</span>
          <span>provenance مُنشأة: 0</span>
          <span>نشر: لا</span>
        </div>
      ) : null}
      <p className="text-[11px] leading-5 text-slate-500">النشر/الاعتماد قرار منفصل لاحق — لا يُنفَّذ تلقائيًا. أعِد الفحص من «معاينة النشر» عند الرغبة.</p>
      <GhostButton label="إغلاق وتحديث" onClick={onDone} />
    </div>
  );
  if (!pv) return <div className="space-y-3"><PrimaryButton label={load.isPending ? '…' : 'فحص الوجهة والتاريخ'} onClick={() => load.mutate()} busy={load.isPending} /></div>;
  const needsConflictRows = action === 'choose_claim_and_retire_conflicts' || action === 'mark_legacy_row_invalid';
  const needsEquivalentRow = action === 'adopt_equivalent_legacy';   // MKI-16D-R2: explicit single equivalent row
  const needsRows = needsConflictRows || needsEquivalentRow;
  const needsReason = action === 'choose_claim_and_retire_conflicts' || action === 'keep_existing_legacy' || action === 'mark_legacy_row_invalid';
  const canRun = !!action && confirm && (!needsRows || selected.size > 0) && (!needsEquivalentRow || selected.size === 1) && (!needsReason || !!reason);

  return (
    <div data-section="legacy-resolution-center" className="space-y-4 text-sm">
      <div className="text-xs text-slate-300">القيمة الكنسية للادعاء: <span className="font-bold text-emerald-300">{pv.claimCanonicalValue}</span> · بصمة الوجهة: <span className="font-mono text-[10px] text-slate-500" dir="ltr">{pv.destinationFingerprint.slice(0, 12)}…</span></div>

      <section data-section="active-rows">
        <h5 className="text-xs font-black text-slate-400">الصفوف النشطة</h5>
        <div className="mt-1 space-y-1">
          {pv.activeRows.map((r) => (
            <label key={r.rowId} className="flex flex-wrap items-center gap-2 rounded-lg bg-slate-950/50 px-2.5 py-1.5 text-[11px]">
              {needsConflictRows && r.conflicting ? <input type="checkbox" checked={selected.has(r.rowId)} onChange={(e) => setSelected((s) => { const n = new Set(s); if (e.target.checked) n.add(r.rowId); else n.delete(r.rowId); return n; })} className="h-3.5 w-3.5 accent-rose-500" /> : null}
              {needsEquivalentRow && r.equivalent ? <input type="radio" name="adoptrow" checked={selected.has(r.rowId)} onChange={() => setSelected(new Set([r.rowId]))} className="h-3.5 w-3.5 accent-emerald-500" /> : null}
              <span className="font-bold text-slate-100" dir="auto">{r.rawValue}</span>
              <span className="font-mono text-slate-400" dir="ltr">→ {r.canonicalValue ?? '؟'}</span>
              <StatePill label={r.equivalent ? 'مكافئ' : 'متعارض'} tone={r.equivalent ? 'emerald' : 'rose'} />
              <span className="text-slate-500">{r.sourceKind}</span>
              <StatePill label={r.retirable ? 'قابل للتقاعد' : 'مصدر محمي'} tone={r.retirable ? 'cyan' : 'amber'} />
              <span className="font-mono text-[10px] text-slate-600" dir="ltr">{r.rowId.slice(0, 10)}…</span>
            </label>
          ))}
        </div>
      </section>

      {pv.historicalRows.length > 0 ? (
        <section data-section="historical-rows">
          <h5 className="text-xs font-black text-slate-400">التاريخ (غير نشط — محفوظ)</h5>
          <div className="mt-1 space-y-1">
            {pv.historicalRows.map((r) => (
              <div key={r.rowId} className="flex flex-wrap items-center gap-2 rounded-lg bg-slate-950/40 px-2.5 py-1.5 text-[11px] text-slate-500">
                <span dir="auto">{r.rawValue}</span><StatePill label={r.lifecycleStatus} tone="slate" /><span>v{r.lifecycleVersion}</span>{r.retirementReason ? <span>· {r.retirementReason}</span> : null}
              </div>
            ))}
          </div>
        </section>
      ) : null}

      <section data-section="resolution-actions" className="space-y-2">
        <h5 className="text-xs font-black text-slate-400">القرار البشري</h5>
        <div className="flex flex-wrap gap-1.5">
          {pv.proposedSafeActions.map((a) => (
            <button key={a} type="button" onClick={() => { setAction(a); setConfirm(false); }}
              className={`rounded-xl px-3 py-1.5 text-xs font-bold ${action === a ? 'bg-cyan-950/70 text-cyan-100 ring-1 ring-cyan-700/60' : 'bg-slate-900/70 text-slate-400 hover:text-slate-200'}`}>{ACTION_AR[a] ?? a}</button>
          ))}
        </div>
        {needsReason ? (
          <select value={reason} onChange={(e) => setReason(e.target.value)} className="w-full rounded-lg bg-slate-900 px-3 py-2 text-sm text-slate-100 ring-1 ring-slate-700">
            <option value="">— السبب —</option>
            {RETIRE_REASONS_AR.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        ) : null}
        {needsEquivalentRow && selected.size === 1 ? (
          <div data-section="adoption-selected-note" className="rounded-xl bg-emerald-950/25 px-3 py-2 text-xs leading-6 text-emerald-100 ring-1 ring-emerald-800/50">سيتم ربط الدليل بهذا الصف القديم تحديدًا (<span className="font-mono text-[10px]" dir="ltr">{[...selected][0].slice(0, 12)}…</span>) دون إنشاء صف جديد.</div>
        ) : null}
        {action ? (
          <>
            <label className="flex items-center gap-2 text-sm text-slate-200">
              <input type="checkbox" data-section="confirm-legacy-resolution" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} className="h-4 w-4 accent-emerald-500" />
              {needsEquivalentRow ? 'أؤكد اعتماد الصف المحدد وربطه بالدليل.' : 'أؤكد تنفيذ التسوية غير المدمّرة (لا حذف — تقاعد/تعليم فقط).'}
            </label>
            <PrimaryButton label={resolve.isPending ? 'جارٍ التنفيذ…' : `تنفيذ: ${ACTION_AR[action] ?? action}`} onClick={() => resolve.mutate()} disabled={!canRun || resolve.isPending} busy={resolve.isPending} />
          </>
        ) : null}
      </section>
      <p className="text-[11px] leading-5 text-slate-500">لا حذف، لا نشر رغمًا، لا تجاهل، لا تقاعد شامل تلقائي. كل صف يبقى في التاريخ؛ التقاعد يسجّل من ولماذا ومتى.</p>
    </div>
  );
}

// ---- Conflict Resolution Drawer ----
function ConflictResolveDrawer({ conflict, onDone, onError }: { conflict: ConflictView; onDone: () => void; onError: (e: unknown) => void }) {
  const [note, setNote] = useState('');
  const resolve = useMutation({
    mutationFn: async (payload: Record<string, unknown>): Promise<{ resolved: boolean; message: string }> => ensureOk(await daman().mobileKnowledgeResolveClaimConflict({ conflictId: conflict.conflictId, ...payload, note, confirm: true })),
    onSuccess: () => onDone(), onError,
  });
  return (
    <div className="space-y-4 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <StatePill label={FIELD_AR[conflict.fieldKey] ?? conflict.fieldKey} tone="amber" />
        <span className="font-mono text-xs text-slate-500" dir="ltr">{conflict.deviceModelId.slice(0, 12)}…</span>
      </div>
      {conflict.existingFact ? <div className="rounded-xl bg-slate-900/60 px-3 py-2 text-xs text-slate-300">الحقيقة الحالية: <span className="font-bold" dir="auto">{conflict.existingFact.valueNormalized}</span></div> : null}
      <div data-section="conflict-claims" className="space-y-1.5">
        {conflict.claims.map((cl) => (
          <div key={cl.claimId} className="flex flex-wrap items-center gap-2 rounded-xl bg-slate-950/60 px-3 py-2 ring-1 ring-slate-800">
            <StatePill label={`ثقة ${cl.trustTier}`} tone="cyan" />
            <StatePill label={cl.matchMethod} tone={methodTone(cl.matchMethod)} />
            <span className="min-w-0 flex-1 font-bold text-slate-100" dir="auto">{cl.valueNormalized}{cl.unit ? ` ${cl.unit}` : ''}</span>
            {conflict.suggestedWinnerClaimId === cl.claimId ? <StatePill label="مرشّح (اقتراح)" tone="emerald" /> : null}
            <GhostButton label="اختيار هذا الادعاء" tone="cyan" onClick={() => resolve.mutate({ resolution: 'choose_claim', winningClaimId: cl.claimId })} disabled={resolve.isPending} />
          </div>
        ))}
      </div>
      {conflict.suggestionReason ? <div className="text-[11px] text-slate-500">الاقتراح: {conflict.suggestionReason}</div> : null}
      {conflict.requiresRegionReview ? <div className="rounded-xl bg-amber-950/30 px-3 py-2 text-xs text-amber-200 ring-1 ring-amber-800/50">تتطلب مراجعة منطقة صريحة (منطقة مجهولة مقابل محددة).</div> : null}
      <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="ملاحظة الحل (اختياري)" dir="auto" className="w-full rounded-lg bg-slate-900 px-3 py-2 text-sm text-slate-100 ring-1 ring-slate-700" />
      <div data-section="conflict-decisions" className="flex flex-wrap gap-2">
        {conflict.existingFact ? <GhostButton label="الاحتفاظ بالحقيقة الحالية" onClick={() => resolve.mutate({ resolution: 'keep_existing_fact' })} disabled={resolve.isPending} /> : null}
        <GhostButton label="رفض الجميع" tone="rose" onClick={() => resolve.mutate({ resolution: 'reject_all' })} disabled={resolve.isPending} />
        <GhostButton label="تأجيل" onClick={() => resolve.mutate({ resolution: 'defer' })} disabled={resolve.isPending} />
      </div>
      <p className="text-[11px] leading-5 text-slate-500">لا فائز تلقائي — كل حل قرار بشري صريح يُسجَّل بالكامل. التعارض المفتوح يمنع النشر.</p>
    </div>
  );
}

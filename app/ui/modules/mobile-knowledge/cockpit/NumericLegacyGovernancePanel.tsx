import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { DetailsDrawer } from '../workspace/workspace-shared';
import { CanvasBlock, CockpitEmpty, daman, ensureOk, InlineStat, PrimaryButton, StatePill, type StateTone } from './cockpit-shared';

// MKI-16F «حوكمة الحقائق الرقمية القديمة» — READ-ONLY preview surface for conflicting/invalid legacy numeric
// accessory facts (first target: min_wattage). It ONLY reads (assessment / validation / semantic grouping /
// integrity) and SIMULATES lifecycle decisions — it NEVER executes a lifecycle transition, never publishes, never
// adopts, never auto-corrects a raw value (-20 stays -20), never picks highest/lowest/average. Every read is
// click-gated; there is NO live-execution button anywhere in this panel.

const CLASS_AR: Record<string, string> = {
  valid_supported: 'صحيحة (مدعومة بأصل)', valid_unproven: 'صحيحة (بلا دليل)', conflicting_valid: 'صحيحة متعارضة',
  invalid_negative: 'سالبة غير صالحة', invalid_zero: 'صفر غير صالحة', invalid_format: 'صيغة غير صالحة',
  invalid_unit: 'وحدة غير صالحة', out_of_range: 'خارج النطاق', semantically_incompatible: 'دلاليًا غير متوافقة',
  duplicate_equivalent: 'مكررة مكافئة', protected_unresolved: 'محميّة غير محلولة', deferred: 'مؤجلة',
};
const GROUP_AR: Record<string, string> = {
  device_minimum_input_wattage: 'أدنى دخل للجهاز', device_maximum_charging_wattage: 'أقصى شحن للجهاز', charger_output_wattage: 'خرج الشاحن',
  power_bank_output_wattage: 'خرج الباور بانك', cable_supported_wattage: 'قدرة الكابل', unknown_numeric_requirement: 'متطلب رقمي غير معروف',
};
const groupTone = (g: string): StateTone => (g === 'unknown_numeric_requirement' ? 'slate' : 'cyan');
const DECISION_AR: Record<string, string> = {
  keep_existing_rows: 'إبقاء الصفوف', retire_invalid_rows: 'تقاعد الصفوف غير الصالحة', invalidate_invalid_rows: 'إبطال الصفوف غير الصالحة',
  defer_resolution: 'تأجيل', request_evidence: 'طلب دليل', separate_semantic_groups: 'فصل المجموعات الدلالية', choose_supported_claim: 'اختيار ادعاء مدعوم',
};
const WARN_AR: Record<string, string> = {
  numeric_value_without_unit: 'بلا وحدة', semantic_group_ambiguous: 'مجموعة دلالية غامضة', numeric_legacy_without_evidence: 'بلا دليل محكوم',
};
const classTone = (c: string): StateTone => c.startsWith('invalid_') || c === 'out_of_range' ? 'rose' : c === 'semantically_incompatible' || c === 'conflicting_valid' || c === 'protected_unresolved' ? 'amber' : c === 'valid_supported' ? 'emerald' : 'cyan';

interface Assessment { rowId: string; profileId: string; fieldKey: string; rawValue: string; parsedValue: number | null; normalizedValue: number | null; unit: string | null; expectedUnit: string | null; accessoryType: string; sourceKind: string; sourceRef: string | null; parseState: string; rangeState: string; semanticState: string; semanticGroup: string; sourcePolicy: string; lifecycleStatus: string; lifecycleVersion: number; evidenceState: string; classification: string; warnings: string[]; eligibleActions: string[]; publishEligible: boolean; adoptionEligible: boolean; protected: boolean; retirable: boolean }
interface GroupView { group: string; rowIds: string[]; distinctValidValues: number[]; hasConflict: boolean; conflictKind: string }
interface Preview {
  resolved: boolean; reason?: string; profileId: string; fieldKey: string;
  activeAssessments: Assessment[]; historicalAssessments: Assessment[]; semanticGroups: GroupView[];
  summary: { activeRows: number; validValues: number; invalidValues: number; semanticGroups: number; evidenceCoverage: number; recommendedNextAction: string };
  assistantContract: { found: boolean; reason: string; warning: string };
  fingerprints: Record<string, string>; forbiddenDecisions: string[]; previewOnly: boolean;
}
interface SimResult { accepted: boolean; reason?: string; decision: string | null; simulated: { rowsAffected: string[]; projectedLifecycleStatus: string | null; rawValuePreserved: boolean; provenanceCreated: boolean; factPublished: boolean; auditWritten: boolean } | null }
interface Fingerprints { destinationFingerprint: string; activeRowsFingerprint: string; numericAssessmentFingerprint: string; sourcePolicyFingerprint: string; profileFingerprint: string }
interface InvPreview { resolved: boolean; reason?: string; selectedRowId: string | null; target: Assessment | null; fingerprints: Fingerprints | null; simulation: { currentLifecycle: { status: string; version: number }; expectedLifecycle: { status: string; version: number }; rawBefore: string; rawAfter: string; siblingRowIds: string[]; expectedAudit: string[]; holds: boolean } | null }
interface InvResult { resolved: boolean; reasonCode: string; message: string; selectedRowId: string | null; invalidatedRowId: string | null; rawValueChanged: boolean; provenanceCreated: boolean; publishingPerformed: boolean; priorLifecycle?: { status: string; version: number }; newLifecycle?: { status: string; version: number } }
interface SemanticRow { rowId: string; rawValue: string; accessoryType: string; semanticGroup: string; semanticConfidence: string; advisoryHint: string | null; hintConflictsWithType: boolean; semanticallyIncompatible: boolean; evidenceNeeded: boolean; importFile: string | null; supplierSku: string | null; warnings: string[] }
interface SemanticClassification { resolved: boolean; reason?: string; activeRows: SemanticRow[]; historicalRowCount: number; groups: Array<{ group: string; rowIds: string[]; distinctValues: number[]; count: number }>; crossGroupConflict: boolean; conflictKind: string; summary: { activeRows: number; clearGroups: number; ambiguousRows: number; rowsNeedingEvidence: number } }
interface EvidenceProposal { proposedRequestFingerprint: string; semanticGroup: string; legacyRowIds: string[]; rawValues: string[]; requestedSourceTier: string; reasonCode: string; semanticallyAmbiguous: boolean; duplicateOpenRequest: boolean; duplicateOpenRequestId: string | null; expectedDbEffect: { evidenceRequestsInserted: number; factsCreated: number; provenanceCreated: number; lifecycleChanges: number; claimsCreated: number } }
interface EvidencePreview { resolved: boolean; reason?: string; proposals: EvidenceProposal[] }
interface EvidenceRequestRow { id: string; semanticGroup: string; status: string; statusVersion: number; requestedSourceTier: string; reason: string; requestedBy: string; createdAt: string }

const FIELDS = ['min_wattage', 'max_wattage', 'charging_wattage'] as const;

export function NumericLegacyGovernancePanel({ profileId }: { profileId: string }) {
  const [fieldKey, setFieldKey] = useState<(typeof FIELDS)[number]>('min_wattage');
  const [data, setData] = useState<Preview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [detail, setDetail] = useState<Assessment | null>(null);
  const [sim, setSim] = useState<{ decision: string; result: SimResult } | null>(null);
  // MKI-16F-R1 live invalidation state — NO default selection; execute is gated behind an explicit confirm
  const [invRow, setInvRow] = useState<string | null>(null);
  const [invConfirm, setInvConfirm] = useState(false);
  const [invPreview, setInvPreview] = useState<InvPreview | null>(null);
  const [invResult, setInvResult] = useState<InvResult | null>(null);
  const [semantic, setSemantic] = useState<SemanticClassification | null>(null);
  const [evidence, setEvidence] = useState<{ preview: EvidencePreview; requests: EvidenceRequestRow[] } | null>(null);

  const resetInvalidation = () => { setInvRow(null); setInvConfirm(false); setInvPreview(null); setInvResult(null); };
  const load = useMutation({
    mutationFn: async (): Promise<Preview> => ensureOk<Preview>(await daman().mobileKnowledgeGetNumericLegacyFieldPreview({ profileId, fieldKey })),
    onSuccess: (d) => { setData(d); setError(null); setSim(null); resetInvalidation(); },
    onError: (e) => { setError((e as Error).message); setData(null); },
  });

  // MKI-16F-R1: read-only invalidation preview for the chosen row (fresh fingerprints + projected effect)
  const previewInv = useMutation({
    mutationFn: async (rowId: string): Promise<InvPreview> => ensureOk<InvPreview>(await daman().mobileKnowledgePreviewNumericInvalidation({ profileId, fieldKey, selectedRowId: rowId })),
    onSuccess: (r) => { setInvPreview(r); setInvResult(null); },
    onError: (e) => setError((e as Error).message),
  });
  // MKI-16F-R1: the SOLE write — invalidate exactly the selected invalid-negative row (confirm + fresh fingerprints)
  const invalidate = useMutation({
    mutationFn: async (): Promise<InvResult> => {
      const fp = invPreview?.fingerprints;
      if (!invRow || !fp) throw new Error('لا توجد معاينة صالحة للإبطال');
      return ensureOk<InvResult>(await daman().mobileKnowledgeInvalidateNumericLegacyRow({
        profileId, fieldKey, selectedRowId: invRow, ...fp,
        reasonCode: 'incorrect_legacy_value', note: 'إبطال صف min_wattage ذي القيمة السالبة كقيمة Legacy غير صالحة مع حفظ القيمة الخام.', confirm: true,
      }));
    },
    onSuccess: (r) => { setInvResult(r); if (r.resolved) load.mutate(); },
    onError: (e) => setError((e as Error).message),
  });
  const chooseInvRow = (rowId: string) => { setInvRow(rowId); setInvConfirm(false); setInvResult(null); previewInv.mutate(rowId); };
  // MKI-16F-R2: read-only semantic classification of the active numeric rows
  const loadSemantic = useMutation({
    mutationFn: async (): Promise<SemanticClassification> => ensureOk<SemanticClassification>(await daman().mobileKnowledgeGetNumericSemanticClassification({ profileId, fieldKey })),
    onSuccess: (s) => setSemantic(s),
    onError: (e) => setError((e as Error).message),
  });
  // MKI-16F-R3: read-only evidence-request PREVIEW + existing requests list (no live creation in this round)
  const loadEvidence = useMutation({
    mutationFn: async (): Promise<{ preview: EvidencePreview; requests: EvidenceRequestRow[] }> => {
      const preview = ensureOk<EvidencePreview>(await daman().mobileKnowledgePreviewEvidenceRequests({ profileId, fieldKey }));
      const list = ensureOk<{ requests: EvidenceRequestRow[] }>(await daman().mobileKnowledgeListEvidenceRequests({ profileId, fieldKey }));
      return { preview, requests: list.requests };
    },
    onSuccess: (e) => setEvidence(e),
    onError: (e) => setError((e as Error).message),
  });

  // SIMULATION ONLY — projects a decision effect; the service performs no write (previewOnly)
  const runSim = useMutation({
    mutationFn: async (vars: { decision: string; rowIds: string[] }): Promise<SimResult> =>
      ensureOk<SimResult>(await daman().mobileKnowledgeSimulateNumericLifecycleDecision({ profileId, fieldKey, decision: vars.decision, rowIds: vars.rowIds })),
    onSuccess: (r, vars) => setSim({ decision: vars.decision, result: r }),
    onError: (e) => setError((e as Error).message),
  });

  return (
    <div data-section="numeric-governance-root" className="space-y-4">
      <CanvasBlock title="حوكمة الحقائق الرقمية القديمة (عرض ومحاكاة فقط)" tone="amber"
        hint="تقييم القيم الرقمية القديمة المتعارضة أو غير الصالحة دون تعديل القيمة الخام أو نشر أو تصحيح تلقائي. القرارات هنا محاكاة فقط — لا تنفيذ حيّ.">
        <div className="flex flex-wrap items-end gap-2">
          <div className="inline-flex rounded-2xl bg-slate-950/70 p-1 ring-1 ring-slate-800">
            {FIELDS.map((f) => (
              <button key={f} type="button" onClick={() => setFieldKey(f)}
                className={`rounded-xl px-4 py-1.5 text-sm font-black ${fieldKey === f ? 'bg-amber-950/70 text-amber-100' : 'text-slate-400'}`}>{f}</button>
            ))}
          </div>
          <PrimaryButton label={load.isPending ? 'جارٍ التحميل…' : 'تحميل التقييم'} onClick={() => load.mutate()} disabled={load.isPending} busy={load.isPending} />
        </div>
        {error ? <div className="mt-2 rounded-xl bg-rose-950/50 px-3 py-2 text-sm text-rose-200 ring-1 ring-rose-800/60">{error}</div> : null}
      </CanvasBlock>

      {!data ? (
        <CockpitEmpty title="لا يوجد تقييم محمّل" hint="اختر الحقل الرقمي ثم اضغط تحميل التقييم." />
      ) : !data.resolved ? (
        <CockpitEmpty title="الحقل غير خاضع للحوكمة الرقمية" hint={data.reason ?? ''} />
      ) : (
        <>
          {/* Summary */}
          <CanvasBlock title="الملخص">
            <div data-section="numeric-governance-summary" className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              <InlineStat value={data.summary.activeRows} label="صفوف نشطة" />
              <InlineStat value={data.summary.validValues} label="قيم صحيحة" tone="emerald" />
              <InlineStat value={data.summary.invalidValues} label="قيم غير صالحة" tone={data.summary.invalidValues > 0 ? 'rose' : 'slate'} />
              <InlineStat value={data.summary.semanticGroups} label="مجموعات دلالية" tone="amber" />
              <InlineStat value={`${Math.round(data.summary.evidenceCoverage * 100)}%`} label="تغطية الدليل" tone={data.summary.evidenceCoverage > 0 ? 'cyan' : 'slate'} />
              <InlineStat value={DECISION_AR[data.summary.recommendedNextAction] ?? data.summary.recommendedNextAction} label="الإجراء المقترح" tone="violet" />
            </div>
            <div className="mt-3 rounded-xl bg-violet-950/30 px-3 py-2 text-sm text-violet-100 ring-1 ring-violet-800/40">
              المساعد: <span className="font-mono">{data.assistantContract.reason}</span> — {data.assistantContract.warning} (لا يعرض هذه القيم كحقيقة نهائية).
            </div>
            {data.semanticGroups.length > 1 ? (
              <div className="mt-2 rounded-xl bg-amber-950/40 px-3 py-2 text-sm text-amber-100 ring-1 ring-amber-800/50">
                <span className="font-black">semantic_group_conflict</span> — القيم موزّعة على {data.semanticGroups.length} مجموعات دلالية مختلفة؛ لا تُعالَج كتعارض رقمي بفائز واحد.
              </div>
            ) : null}
          </CanvasBlock>

          {/* Rows table */}
          <CanvasBlock title={`الصفوف النشطة (${data.activeAssessments.length})`}>
            <div data-section="numeric-governance-rows" className="overflow-x-auto">
              <table className="w-full min-w-[52rem] text-sm">
                <thead>
                  <tr className="text-xs text-slate-500">
                    {['الخام', 'المحلَّلة', 'الوحدة', 'الملحق', 'المجموعة', 'المصدر', 'التصنيف', 'الدليل', 'المقترح', ''].map((h) => <th key={h} className="px-2 py-1.5 text-start font-bold">{h}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {data.activeAssessments.map((a) => (
                    <tr key={a.rowId} className="border-t border-slate-800/60">
                      <td className="px-2 py-1.5 font-mono font-bold text-slate-100" dir="ltr">{a.rawValue}</td>
                      <td className="px-2 py-1.5 font-mono text-slate-300" dir="ltr">{a.parsedValue ?? '—'}</td>
                      <td className="px-2 py-1.5 text-slate-400">{a.unit ?? '—'}</td>
                      <td className="px-2 py-1.5 text-slate-300">{a.accessoryType}</td>
                      <td className="px-2 py-1.5"><StatePill label={GROUP_AR[a.semanticGroup] ?? a.semanticGroup} tone={a.semanticGroup === 'unknown_numeric_requirement' ? 'slate' : 'cyan'} /></td>
                      <td className="px-2 py-1.5 text-xs text-slate-400">{a.sourceKind}</td>
                      <td className="px-2 py-1.5"><StatePill label={CLASS_AR[a.classification] ?? a.classification} tone={classTone(a.classification)} /></td>
                      <td className="px-2 py-1.5">{a.evidenceState === 'has_governed_provenance' ? <StatePill label="محكوم" tone="emerald" /> : <StatePill label="بلا دليل" tone="amber" />}</td>
                      <td className="px-2 py-1.5 text-xs text-slate-400">{DECISION_AR[a.eligibleActions[0]] ?? a.eligibleActions[0]}</td>
                      <td className="px-2 py-1.5"><button type="button" onClick={() => { setDetail(a); setSim(null); }} className="rounded-lg bg-slate-900 px-2.5 py-1 text-xs font-bold text-slate-200 hover:bg-slate-800">تفصيل</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CanvasBlock>

          {/* MKI-16F-R2: semantic classification (read-only) — accessory_type authoritative, notes advisory only */}
          <CanvasBlock title="التصنيف الدلالي (عرض فقط)" tone="cyan"
            hint="نوع الملحق هو المرجع؛ ملاحظات المورد تلميح استشاري فقط ولا تُعيد التصنيف. القيم المختلفة معانٍ مختلفة — لا فائز رقمي واحد."
            actions={<button type="button" onClick={() => loadSemantic.mutate()} disabled={loadSemantic.isPending} className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-bold text-slate-200 hover:bg-slate-800 disabled:opacity-50">{loadSemantic.isPending ? 'جارٍ…' : 'تحميل التصنيف'}</button>}>
            <div data-section="numeric-governance-semantic" className="space-y-2">
              {semantic == null ? (
                <div className="text-sm text-slate-500">اضغط «تحميل التصنيف» لعرض المجموعات الدلالية.</div>
              ) : (
                <>
                  <div className="flex flex-wrap gap-3">
                    <InlineStat value={semantic.summary.activeRows} label="صفوف نشطة" />
                    <InlineStat value={semantic.summary.clearGroups} label="مجموعات واضحة" tone="cyan" />
                    <InlineStat value={semantic.summary.ambiguousRows} label="صفوف غامضة" tone="amber" />
                    <InlineStat value={semantic.summary.rowsNeedingEvidence} label="تحتاج دليلًا" tone="rose" />
                    <InlineStat value={GROUP_AR[semantic.conflictKind] ?? semantic.conflictKind} label="نوع التعارض" tone={semantic.conflictKind === 'semantic_group_conflict' ? 'amber' : 'slate'} />
                  </div>
                  {semantic.crossGroupConflict ? (
                    <div className="rounded-xl bg-amber-950/40 px-3 py-2 text-sm text-amber-100 ring-1 ring-amber-800/50">
                      <span className="font-black">semantic_group_conflict</span> — القيم موزّعة على {semantic.groups.length} مجموعات دلالية مختلفة؛ لا تُعالَج كتعارض رقمي بفائز واحد.
                    </div>
                  ) : null}
                  {semantic.groups.map((g) => (
                    <div key={g.group} className="rounded-xl bg-slate-950/60 px-3 py-2 ring-1 ring-slate-800">
                      <div className="flex items-center justify-between gap-2">
                        <StatePill label={GROUP_AR[g.group] ?? g.group} tone={groupTone(g.group)} />
                        <span className="text-xs text-slate-500">{g.count} صف · قيم: {g.distinctValues.join('، ')}</span>
                      </div>
                    </div>
                  ))}
                  <div className="space-y-1">
                    {semantic.activeRows.map((c) => (
                      <div key={c.rowId} className="flex flex-wrap items-center gap-2 border-b border-slate-800/50 py-1.5 text-xs last:border-b-0">
                        <span className="font-mono font-bold text-slate-100" dir="ltr">{c.rawValue}</span>
                        <span className="text-slate-400">{c.accessoryType}</span>
                        <StatePill label={GROUP_AR[c.semanticGroup] ?? c.semanticGroup} tone={groupTone(c.semanticGroup)} />
                        <StatePill label={c.semanticConfidence === 'high' ? 'ثقة عالية' : 'ثقة منخفضة'} tone={c.semanticConfidence === 'high' ? 'emerald' : 'amber'} />
                        {c.semanticallyIncompatible && c.advisoryHint ? <span className="text-slate-500">تلميح: {GROUP_AR[c.advisoryHint] ?? c.advisoryHint} (يحتاج دليلًا)</span> : null}
                        {c.evidenceNeeded ? <StatePill label="يحتاج دليلًا" tone="rose" /> : null}
                        <span className="ms-auto font-mono text-[11px] text-slate-600">{c.supplierSku ?? c.rowId.slice(0, 8)}</span>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          </CanvasBlock>

          {/* MKI-16F-R3: evidence requests — read-only PREVIEW + existing requests (no live creation this round) */}
          <CanvasBlock title="طلبات الأدلة (معاينة فقط)" tone="violet"
            hint="اقتراحات طلب دليل موثّق للصفوف الرقمية غير المثبتة — منفصلة حسب المعنى، لا تُجمع كحقيقة واحدة. لا تُنشئ حقيقة ولا provenance ولا تغيّر دورة الحياة. الإنشاء الحي يحتاج موافقة منفصلة."
            actions={<button type="button" onClick={() => loadEvidence.mutate()} disabled={loadEvidence.isPending} className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-bold text-slate-200 hover:bg-slate-800 disabled:opacity-50">{loadEvidence.isPending ? 'جارٍ…' : 'تحميل المعاينة'}</button>}>
            <div data-section="numeric-governance-evidence" className="space-y-2">
              {evidence == null ? (
                <div className="text-sm text-slate-500">اضغط «تحميل المعاينة» لعرض مقترحات طلب الدليل.</div>
              ) : !evidence.preview.resolved ? (
                <div className="text-sm text-slate-500">{evidence.preview.reason ?? '—'}</div>
              ) : (
                <>
                  <div className="text-xs text-slate-400">{evidence.preview.proposals.length} مقترح · {evidence.requests.length} طلب قائم</div>
                  {evidence.preview.proposals.map((p) => (
                    <div key={p.proposedRequestFingerprint} className="rounded-xl bg-slate-950/60 px-3 py-2 ring-1 ring-slate-800">
                      <div className="flex flex-wrap items-center gap-2">
                        <StatePill label={GROUP_AR[p.semanticGroup] ?? p.semanticGroup} tone={groupTone(p.semanticGroup)} />
                        <span className="font-mono font-bold text-slate-100" dir="ltr">{p.rawValues.join('، ')}</span>
                        <StatePill label={`مصدر ${p.requestedSourceTier}`} tone="cyan" />
                        <span className="text-xs text-slate-500">{p.reasonCode}</span>
                        {p.semanticallyAmbiguous ? <StatePill label="غامض — طلب منفصل" tone="amber" /> : null}
                        {p.duplicateOpenRequest ? <StatePill label="طلب مفتوح موجود" tone="rose" /> : null}
                      </div>
                      <div className="mt-1 text-[11px] text-slate-500">أثر متوقع: {p.expectedDbEffect.evidenceRequestsInserted} طلب · حقائق {p.expectedDbEffect.factsCreated} · provenance {p.expectedDbEffect.provenanceCreated} · دورة حياة {p.expectedDbEffect.lifecycleChanges}</div>
                    </div>
                  ))}
                  {evidence.requests.length ? (
                    <div className="mt-1 space-y-1">
                      <div className="text-xs font-black text-slate-300">الطلبات القائمة</div>
                      {evidence.requests.map((r) => (
                        <div key={r.id} className="flex items-center gap-2 border-b border-slate-800/50 py-1 text-xs last:border-b-0">
                          <StatePill label={GROUP_AR[r.semanticGroup] ?? r.semanticGroup} tone={groupTone(r.semanticGroup)} />
                          <StatePill label={r.status} tone="slate" />
                          <span className="text-slate-500">v{r.statusVersion} · {r.requestedSourceTier}</span>
                          <span className="ms-auto font-mono text-[11px] text-slate-600" dir="ltr">{r.id.slice(0, 8)}</span>
                        </div>
                      ))}
                    </div>
                  ) : <div className="text-xs text-slate-500">لا طلبات قائمة (لم يُنشأ أي طلب حي بعد).</div>}
                </>
              )}
            </div>
          </CanvasBlock>

          {/* Integrity findings (read-only) */}
          <NumericIntegritySection profileId={profileId} onError={setError} />

          {/* MKI-16F-R1: controlled invalid-negative invalidation — single explicit row, confirm-gated, non-destructive */}
          {data.activeAssessments.some((a) => a.classification === 'invalid_negative') ? (
            <CanvasBlock title="التنفيذ المحكوم — إبطال صف رقمي سالب غير صالح" tone="rose"
              hint="إبطال تاريخي غير مدمّر لصف واحد سالب فقط. لا حذف، لا تعديل للقيمة الخام، لا اختيار قيمة بديلة، لا لمس لأي صف آخر.">
              <div data-section="numeric-governance-invalidation" className="space-y-3">
                <div className="space-y-1.5">
                  {data.activeAssessments.filter((a) => a.classification === 'invalid_negative').map((a) => (
                    <label key={a.rowId} className={`flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2 ring-1 ${invRow === a.rowId ? 'bg-rose-950/40 ring-rose-700/60' : 'bg-slate-950/60 ring-slate-800'}`}>
                      <input type="radio" name="numeric-invalidation-row" checked={invRow === a.rowId} onChange={() => chooseInvRow(a.rowId)} className="h-4 w-4 accent-rose-500" />
                      <span className="font-mono font-bold text-rose-200" dir="ltr">{a.rawValue}</span>
                      <StatePill label={CLASS_AR[a.classification] ?? a.classification} tone="rose" />
                      <span className="text-xs text-slate-400">{a.accessoryType} · {a.sourceKind}</span>
                      <span className="ms-auto font-mono text-[11px] text-slate-600" dir="ltr">{a.rowId.slice(0, 8)}</span>
                    </label>
                  ))}
                </div>

                {invRow && invPreview?.resolved && invPreview.simulation ? (
                  <div className="rounded-xl bg-slate-950/70 p-3 text-sm ring-1 ring-slate-800">
                    <div className="font-bold text-slate-200">سيتم إبطال هذا الصف تاريخيًا دون حذف أو تعديل القيمة الخام.</div>
                    <div className="mt-1.5 grid gap-1 text-xs text-slate-400 sm:grid-cols-2">
                      <div>الحالة قبل: <span className="font-mono">{invPreview.simulation.currentLifecycle.status} · v{invPreview.simulation.currentLifecycle.version}</span></div>
                      <div>الحالة بعد: <span className="font-mono">{invPreview.simulation.expectedLifecycle.status} · v{invPreview.simulation.expectedLifecycle.version}</span></div>
                      <div>القيمة الخام قبل: <span className="font-mono" dir="ltr">{invPreview.simulation.rawBefore}</span></div>
                      <div>القيمة الخام بعد: <span className="font-mono" dir="ltr">{invPreview.simulation.rawAfter}</span> (بلا تغيير)</div>
                      <div>الصفوف الأخرى: <span className="font-mono">{invPreview.simulation.siblingRowIds.length} دون مساس</span></div>
                    </div>
                    <label className="mt-3 flex items-start gap-2 rounded-lg bg-slate-900/70 px-3 py-2">
                      <input type="checkbox" checked={invConfirm} onChange={(e) => setInvConfirm(e.target.checked)} className="mt-0.5 h-4 w-4 accent-rose-500" />
                      <span className="text-xs font-bold text-slate-200">أؤكد إبطال صف -20 المحدد فقط مع الاحتفاظ بالقيمة الأصلية.</span>
                    </label>
                    <button type="button"
                      disabled={!invConfirm || invalidate.isPending || invPreview.target?.classification !== 'invalid_negative' || invPreview.target?.lifecycleStatus !== 'active'}
                      onClick={() => invalidate.mutate()}
                      className="mt-2 rounded-xl bg-rose-700 px-5 py-2 text-sm font-black text-white hover:bg-rose-600 disabled:cursor-not-allowed disabled:opacity-40">
                      {invalidate.isPending ? 'جارٍ الإبطال…' : 'إبطال الصف المحدد'}
                    </button>
                  </div>
                ) : null}

                {invResult ? (
                  <div className={`rounded-xl px-3 py-2 text-sm ring-1 ${invResult.resolved ? 'bg-emerald-950/40 text-emerald-100 ring-emerald-800/50' : 'bg-rose-950/50 text-rose-100 ring-rose-800/60'}`}>
                    {invResult.resolved ? (
                      <div className="space-y-0.5">
                        <div className="font-black">{invResult.message}</div>
                        <div className="text-xs" dir="ltr">selectedRowId={invResult.selectedRowId} · invalidatedRowId={invResult.invalidatedRowId}</div>
                        <div className="text-xs">قبل: {invResult.priorLifecycle?.status} v{invResult.priorLifecycle?.version} → بعد: {invResult.newLifecycle?.status} v{invResult.newLifecycle?.version} · rawValueChanged={String(invResult.rawValueChanged)} · publishing={String(invResult.publishingPerformed)}</div>
                      </div>
                    ) : (
                      <div className="font-bold">تعذّر الإبطال: {invResult.reasonCode} — {invResult.message}</div>
                    )}
                  </div>
                ) : null}
              </div>
            </CanvasBlock>
          ) : null}
        </>
      )}

      {/* Detail drawer + view-only decision simulation */}
      <DetailsDrawer open={detail != null} title={detail ? `تفصيل الصف — ${detail.rawValue}` : ''} onClose={() => { setDetail(null); setSim(null); }}>
        {detail ? (
          <div data-section="numeric-governance-detail-drawer" className="space-y-3 text-sm text-slate-200">
            <div className="flex flex-wrap gap-2">
              <StatePill label={CLASS_AR[detail.classification] ?? detail.classification} tone={classTone(detail.classification)} />
              <StatePill label={GROUP_AR[detail.semanticGroup] ?? detail.semanticGroup} tone="cyan" />
              <StatePill label={detail.lifecycleStatus} tone={detail.lifecycleStatus === 'active' ? 'emerald' : 'slate'} />
              {detail.protected ? <StatePill label="محميّ" tone="rose" /> : <StatePill label="قابل للتقاعد" tone="slate" />}
            </div>
            {([
              ['القيمة الخام (لا تُعدَّل)', detail.rawValue], ['القيمة المحلَّلة', detail.parsedValue], ['المطبَّعة', detail.normalizedValue],
              ['الوحدة', detail.unit ?? '—'], ['الوحدة المتوقعة', detail.expectedUnit ?? '—'], ['حالة التحليل', detail.parseState],
              ['حالة النطاق', detail.rangeState], ['الحالة الدلالية', detail.semanticState], ['نوع الملحق', detail.accessoryType],
              ['المصدر', detail.sourceKind], ['سياسة المصدر', detail.sourcePolicy], ['المرجع', detail.sourceRef ?? '—'],
              ['الدليل', detail.evidenceState], ['قابل للنشر', String(detail.publishEligible)], ['قابل للتبني', String(detail.adoptionEligible)],
              ['إصدار دورة الحياة', detail.lifecycleVersion],
            ] as const).map(([k, v]) => (
              <div key={k} className="flex items-start justify-between gap-3 border-b border-slate-800/60 pb-1.5">
                <span className="text-xs text-slate-500">{k}</span><span className="text-end font-mono text-xs text-slate-300" dir="ltr">{String(v)}</span>
              </div>
            ))}
            {detail.warnings.length ? <div className="flex flex-wrap gap-1.5">{detail.warnings.map((w) => <StatePill key={w} label={WARN_AR[w] ?? w} tone="amber" />)}</div> : null}

            <div data-section="numeric-governance-simulation" className="rounded-xl bg-slate-950/60 p-3 ring-1 ring-slate-800">
              <div className="mb-2 text-xs font-black text-slate-300">محاكاة قرار (عرض فقط — بلا تنفيذ)</div>
              <div className="flex flex-wrap gap-1.5">
                {detail.eligibleActions.map((d) => (
                  <button key={d} type="button" onClick={() => runSim.mutate({ decision: d, rowIds: [detail.rowId] })} disabled={runSim.isPending}
                    className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-bold text-slate-200 hover:bg-slate-800 disabled:opacity-50">{DECISION_AR[d] ?? d}</button>
                ))}
              </div>
              {sim ? (
                <div className="mt-2 rounded-lg bg-slate-900/70 px-3 py-2 text-xs">
                  <div className="font-bold text-slate-200">محاكاة: {DECISION_AR[sim.decision] ?? sim.decision} — {sim.result.accepted ? 'مقبولة' : `مرفوضة (${sim.result.reason})`}</div>
                  {sim.result.simulated ? (
                    <div className="mt-1 space-y-0.5 text-slate-400">
                      <div>الحالة المتوقعة: <span className="font-mono">{sim.result.simulated.projectedLifecycleStatus ?? '—'}</span></div>
                      <div>القيمة الخام محفوظة: <span className="font-mono">{String(sim.result.simulated.rawValuePreserved)}</span> · نشر: <span className="font-mono">{String(sim.result.simulated.factPublished)}</span> · أصل: <span className="font-mono">{String(sim.result.simulated.provenanceCreated)}</span> · تدقيق: <span className="font-mono">{String(sim.result.simulated.auditWritten)}</span></div>
                    </div>
                  ) : null}
                  <div className="mt-1 text-[11px] text-slate-500">هذه محاكاة فقط؛ لم يُنفَّذ أي تغيير على البيانات.</div>
                </div>
              ) : null}
            </div>
          </div>
        ) : null}
      </DetailsDrawer>
    </div>
  );
}

function NumericIntegritySection({ profileId, onError }: { profileId: string; onError: (e: string) => void }) {
  const [findings, setFindings] = useState<Array<{ findingId: string; severity: string; count: number; sample: string[]; description: string }> | null>(null);
  const load = useMutation({
    mutationFn: async () => ensureOk<{ findings: Array<{ findingId: string; severity: string; count: number; sample: string[]; description: string }> }>(await daman().mobileKnowledgeGetNumericGovernanceIntegrity({ profileId })),
    onSuccess: (d) => setFindings(d.findings),
    onError: (e) => onError((e as Error).message),
  });
  return (
    <CanvasBlock title="فحوص التكامل الرقمي (قراءة فقط — بلا إصلاح)" tone="slate"
      actions={<button type="button" onClick={() => load.mutate()} disabled={load.isPending} className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-bold text-slate-200 hover:bg-slate-800 disabled:opacity-50">{load.isPending ? 'جارٍ…' : 'تشغيل الفحص'}</button>}>
      <div data-section="numeric-governance-integrity" className="space-y-1.5">
        {findings == null ? (
          <div className="text-sm text-slate-500">اضغط «تشغيل الفحص» لعرض النتائج (تشخيص فقط، بلا تصحيح آليّ).</div>
        ) : findings.length === 0 ? (
          <div className="rounded-xl bg-emerald-950/40 px-3 py-2 text-sm text-emerald-200 ring-1 ring-emerald-800/50">لا ملاحظات.</div>
        ) : findings.map((f) => (
          <div key={f.findingId} className="rounded-xl bg-slate-950/60 px-3 py-2 ring-1 ring-slate-800">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-xs text-slate-300">{f.findingId}</span>
              <StatePill label={`${f.severity === 'critical' ? 'حرج' : 'تحذير'} · ${f.count}`} tone={f.severity === 'critical' ? 'rose' : 'amber'} />
            </div>
            <div className="mt-1 text-xs text-slate-400">{f.description}</div>
          </div>
        ))}
      </div>
    </CanvasBlock>
  );
}

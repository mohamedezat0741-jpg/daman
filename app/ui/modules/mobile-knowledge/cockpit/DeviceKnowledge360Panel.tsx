import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { formatDateTime } from '../../common/ModuleShell';
import { DetailsDrawer } from '../workspace/workspace-shared';
import { CanvasBlock, CockpitEmpty, daman, ensureOk, InlineStat, ListRow, PrimaryButton, StatePill, type StateTone } from './cockpit-shared';
import { NumericLegacyGovernancePanel } from './NumericLegacyGovernancePanel';
import { ProtectedReplacementPreviewPanel } from './ProtectedReplacementPreviewPanel';
import { ProvenanceTimelinePanel } from './ProvenanceTimelinePanel';
import { ConflictCenterPanel } from './ConflictCenterPanel';
import { FieldCatalogPanel } from './FieldCatalogPanel';
import { AcquisitionReadinessPanel } from './AcquisitionReadinessPanel';
import { AssistantAnswerPanel } from './AssistantAnswerPanel';
import { SemanticReadinessPanel } from './SemanticReadinessPanel';
import { SemanticSearchPanel } from './SemanticSearchPanel';
import { CorpusGovernancePanel } from './CorpusGovernancePanel';
import { EvidenceIntakeReadinessPanel } from './EvidenceIntakeReadinessPanel';

// MKI-16E «معرفة الجهاز 360» — a READ-ONLY governance consumption surface over the knowledge platform (MKI-16A..D).
// It shows the governed CURRENT facts (backed by is_current=1 provenance), the physical destination snapshot, the
// lifecycle timeline, the claim summary, the integrity checks, and the assistant safe-read contract. It exposes NO
// mutation whatsoever: no approve / publish / retire / invalidate / delete / auto-fix / extract button exists here.
// Every read is click-gated through a compatibility.view bridge channel; the panel writes nothing.

const FIELD_AR: Record<string, string> = {
  battery_mah: 'سعة البطارية', charging_watts: 'قدرة الشحن', chipset: 'المعالج', display: 'الشاشة', os: 'نظام التشغيل',
  network: 'الشبكة', nfc: 'NFC', release_year: 'سنة الإصدار', rear_camera: 'الكاميرا الخلفية', front_camera: 'الكاميرا الأمامية',
  water_resistance: 'مقاومة الماء', fingerprint: 'البصمة', connector_type: 'نوع الموصل', min_wattage: 'أدنى قدرة شحن',
  charging_standard: 'معيار الشحن', case_fit_family: 'عائلة الجراب', screen_fit_family: 'عائلة الشاشة', lens_fit_family: 'عائلة العدسة',
};
const fieldLabel = (k: string): string => FIELD_AR[k] ?? k;
const LIFECYCLE_AR: Record<string, string> = { active: 'نشط', retired: 'متقاعد', superseded: 'مُستبدَل', invalidated: 'مُبطَل' };
const trustTone = (t: string | null): StateTone => (t === 'T0' ? 'emerald' : t === 'T1' ? 'cyan' : t === 'T2' ? 'amber' : 'slate');
const lifecycleTone = (s: string): StateTone => (s === 'active' ? 'emerald' : s === 'retired' ? 'slate' : s === 'superseded' ? 'amber' : 'rose');

interface GovernedFact { fieldKey: string; entityKind: string; provenanceId: string; factVersion: number; value: string | null; unit: string | null; approvedBy: string; approvedAt: string; claimId: string; claimStatus: string; evidenceQuote: string | null; evidenceMatchMethod: string | null; sourceName: string | null; trustTier: string | null; sourceKind: string | null }
interface AccessoryRow { rowId: string; requirementKey: string; requirementValue: string; canonicalValue: string | null; lifecycleStatus: string; lifecycleVersion: number; sourceKind: string; provenanceBacked: boolean }
interface IntegrityCheck { checkId: string; severity: 'info' | 'warning' | 'critical'; ok: boolean; count: number; sample: string[]; description: string }
interface Device360 {
  resolved: boolean; reason?: string;
  identity: { deviceModelId: string | null; profileId: string | null; brand: string | null; model: string | null; family: string | null; releaseYear: number | null } | null;
  governedCurrentFacts: GovernedFact[]; historicalFactCount: number; accessoryDestinationRows: AccessoryRow[];
  lifecycleCounts: { active: number; retired: number; superseded: number; invalidated: number };
  claimSummary: { total: number; pending: number; approved: number; rejected: number; technicalRejected: number; superseded: number };
  openConflictCount: number;
  recentAuditEvents: Array<{ id: string; entityKind: string; eventType: string; actorId: string | null; createdAt: string }>;
  integrity: { ok: boolean; criticalCount: number; warningCount: number; checks: IntegrityCheck[] };
  limits: { claims: number; audit: number; history: number };
}
interface ChainRow { provenanceId: string; entityKind: string; fieldKey: string; factVersion: number; isCurrent: number; supersededBy: string | null; approvedBy: string; approvedAt: string; claimId: string; valueRaw: string | null; valueNorm: string | null; unit: string | null; evidenceQuote: string | null; matchMethod: string | null; claimStatus: string; sourceName: string | null; trustTier: string | null }
interface EvidenceTrace { claimId: string; fieldKey: string; valueRaw: string; valueNorm: string | null; unit: string | null; claimStatus: string; evidenceQuote: string | null; evidenceQuoteNorm: string | null; evidenceStart: number | null; evidenceEnd: number | null; matchMethod: string | null; extractorKind: string | null; extractorModel: string | null; extractorConfidence: number | null; documentId: string; sourceTitle: string | null; sourceRef: string | null; canonicalSourceRef: string | null; retrievedAt: string | null; captureMode: string | null; contentSha256: string | null; sourceId: string; sourceName: string | null; sourceKind: string | null; trustTier: string | null; baseDomain: string | null }

export function DeviceKnowledge360Panel() {
  const [idKind, setIdKind] = useState<'deviceModelId' | 'profileId'>('profileId');
  const [idValue, setIdValue] = useState('');
  const [data, setData] = useState<Device360 | null>(null);
  const [error, setError] = useState<string | null>(null);
  // provenance chain drawer
  const [chain, setChain] = useState<{ fieldKey: string; entityId: string; rows: ChainRow[] } | null>(null);
  // evidence trace drawer
  const [trace, setTrace] = useState<EvidenceTrace | null>(null);
  // assistant contract drawer
  const [assistant, setAssistant] = useState<{ facts: Array<{ fieldKey: string; value: string | null; unit: string | null; sourceName: string | null; trustTier: string | null }>; contract: Record<string, unknown> } | null>(null);

  const load = useMutation({
    mutationFn: async (): Promise<Device360> => {
      const input = idKind === 'deviceModelId' ? { deviceModelId: idValue.trim() } : { profileId: idValue.trim() };
      return ensureOk<Device360>(await daman().mobileKnowledgeGetDeviceKnowledge360(input));
    },
    onSuccess: (d) => { setData(d); setError(null); },
    onError: (e) => { setError((e as Error).message); setData(null); },
  });

  const openChain = useMutation({
    mutationFn: async (fact: GovernedFact): Promise<{ fieldKey: string; entityId: string; rows: ChainRow[] }> => {
      const entityId = data?.identity?.profileId ?? '';
      const r = ensureOk<{ entityId: string; fieldKey: string; chain: ChainRow[] }>(await daman().mobileKnowledgeGetFactProvenanceChain({ entityId, fieldKey: fact.fieldKey }));
      return { fieldKey: r.fieldKey, entityId: r.entityId, rows: r.chain };
    },
    onSuccess: (c) => setChain(c),
    onError: (e) => setError((e as Error).message),
  });

  const openTrace = useMutation({
    mutationFn: async (claimId: string): Promise<EvidenceTrace> => {
      const r = ensureOk<{ found: boolean; trace: EvidenceTrace | null }>(await daman().mobileKnowledgeGetClaimEvidenceTrace({ claimId }));
      if (!r.found || !r.trace) throw new Error('لا يوجد أثر دليل لهذا الادعاء');
      return r.trace;
    },
    onSuccess: (t) => setTrace(t),
    onError: (e) => setError((e as Error).message),
  });

  const openAssistant = useMutation({
    mutationFn: async (): Promise<{ facts: Array<{ fieldKey: string; value: string | null; unit: string | null; sourceName: string | null; trustTier: string | null }>; contract: Record<string, unknown> }> => {
      const input = idKind === 'deviceModelId' ? { deviceModelId: idValue.trim() } : { profileId: idValue.trim() };
      const r = ensureOk<{ facts: Array<{ fieldKey: string; value: string | null; unit: string | null; sourceName: string | null; trustTier: string | null }>; contract: Record<string, unknown> }>(await daman().mobileKnowledgeGetAssistantDeviceFacts(input));
      return { facts: r.facts, contract: r.contract };
    },
    onSuccess: (a) => setAssistant(a),
    onError: (e) => setError((e as Error).message),
  });

  const identity = data?.identity;

  return (
    <div data-section="device360-root" className="space-y-4">
      <CanvasBlock title="معرفة الجهاز 360 — عرض محكوم للقراءة فقط"
        hint="لوحة قراءة فوق منصة المعرفة: الحقائق المحكومة الحالية، الأصل والدليل، دورة الحياة، وفحوص التكامل. عرض للقراءة فقط؛ كل إجراءات الحوكمة تتم من مساحاتها المخصّصة.">
        <div data-section="device360-selector" className="flex flex-wrap items-end gap-2">
          <div className="inline-flex rounded-2xl bg-slate-950/70 p-1 ring-1 ring-slate-800">
            <button type="button" onClick={() => setIdKind('profileId')}
              className={`rounded-xl px-4 py-1.5 text-sm font-black ${idKind === 'profileId' ? 'bg-cyan-950/70 text-cyan-100' : 'text-slate-400'}`}>معرّف الملف</button>
            <button type="button" onClick={() => setIdKind('deviceModelId')}
              className={`rounded-xl px-4 py-1.5 text-sm font-black ${idKind === 'deviceModelId' ? 'bg-cyan-950/70 text-cyan-100' : 'text-slate-400'}`}>معرّف الطراز</button>
          </div>
          <input value={idValue} onChange={(e) => setIdValue(e.target.value)} dir="ltr" placeholder={idKind === 'profileId' ? 'mobile_device_profiles.id' : 'device_models.id'}
            className="min-w-[22rem] flex-1 rounded-2xl bg-slate-950/70 px-4 py-2.5 font-mono text-sm text-slate-100 ring-1 ring-slate-800 focus:ring-cyan-700" />
          <PrimaryButton label={load.isPending ? 'جارٍ التحميل…' : 'تحميل المعرفة'} onClick={() => load.mutate()} disabled={!idValue.trim() || load.isPending} busy={load.isPending} />
        </div>
        {error ? <div className="mt-2 rounded-xl bg-rose-950/50 px-3 py-2 text-sm text-rose-200 ring-1 ring-rose-800/60">{error}</div> : null}
      </CanvasBlock>

      {!data ? (
        <CockpitEmpty title="لا يوجد جهاز محمّل" hint="أدخل معرّف ملف الجهاز أو معرّف الطراز ثم اضغط تحميل المعرفة." />
      ) : !data.resolved ? (
        <CockpitEmpty title="تعذّر تحديد الجهاز" hint={data.reason === 'device_not_found' ? 'المعرّف غير موجود في سجل الأجهزة.' : data.reason ?? ''} />
      ) : (
        <>
          {/* 1) Device Identity */}
          <CanvasBlock title="هوية الجهاز" tone="cyan">
            <div data-section="device360-identity" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <InlineStat value={identity?.brand ?? '—'} label="العلامة" tone="cyan" />
              <InlineStat value={identity?.model ?? '—'} label="الطراز" />
              <InlineStat value={identity?.family ?? '—'} label="العائلة" />
              <InlineStat value={identity?.releaseYear ?? '—'} label="سنة الإصدار" />
            </div>
            {identity?.profileId === null ? <div className="mt-3 rounded-xl bg-amber-950/40 px-3 py-2 text-sm text-amber-200 ring-1 ring-amber-800/50">لا يوجد ملف معرفة غنيّ لهذا الطراز بعد — لا حقائق محكومة.</div> : null}
          </CanvasBlock>

          {/* 9) Integrity summary — surfaced high so a critical issue is seen first */}
          <CanvasBlock title="فحوص التكامل (قراءة فقط)" hint="تشخيص فقط — لا يُجري أي تصحيح آليّ." tone={data.integrity.criticalCount > 0 ? 'rose' : data.integrity.warningCount > 0 ? 'amber' : 'emerald'}>
            <div data-section="device360-integrity" className="space-y-2">
              <div className="flex flex-wrap gap-3">
                <InlineStat value={data.integrity.criticalCount} label="حرجة" tone={data.integrity.criticalCount > 0 ? 'rose' : 'slate'} />
                <InlineStat value={data.integrity.warningCount} label="تحذيرات" tone={data.integrity.warningCount > 0 ? 'amber' : 'slate'} />
                <InlineStat value={data.integrity.checks.filter((c) => c.ok).length} label="سليمة" tone="emerald" />
              </div>
              <div className="space-y-1.5">
                {data.integrity.checks.filter((c) => !c.ok).length === 0 ? (
                  <div className="rounded-xl bg-emerald-950/40 px-3 py-2 text-sm text-emerald-200 ring-1 ring-emerald-800/50">كل الفحوص سليمة.</div>
                ) : data.integrity.checks.filter((c) => !c.ok).map((c) => (
                  <div key={c.checkId} className="rounded-xl bg-slate-950/60 px-3 py-2 ring-1 ring-slate-800">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs text-slate-300">{c.checkId}</span>
                      <StatePill label={`${c.severity === 'critical' ? 'حرج' : c.severity === 'warning' ? 'تحذير' : 'معلومة'} · ${c.count}`} tone={c.severity === 'critical' ? 'rose' : c.severity === 'warning' ? 'amber' : 'slate'} />
                    </div>
                    <div className="mt-1 text-xs text-slate-400">{c.description}</div>
                    {c.sample.length ? <div className="mt-1 font-mono text-[11px] text-slate-500" dir="ltr">{c.sample.join(', ')}</div> : null}
                  </div>
                ))}
              </div>
            </div>
          </CanvasBlock>

          {/* 2) Governed Current Facts */}
          <CanvasBlock title={`الحقائق المحكومة الحالية (${data.governedCurrentFacts.length})`} tone="emerald"
            hint="كل صف مدعوم بأصل provenance حالي (is_current=1) وادعاء معتمد. هذه هي الحقيقة الوحيدة التي يقرؤها المساعد.">
            <div data-section="device360-current-facts" className="space-y-1.5">
              {data.governedCurrentFacts.length === 0 ? (
                <div className="rounded-xl bg-slate-950/60 px-3 py-2 text-sm text-slate-400 ring-1 ring-slate-800">لا حقائق محكومة منشورة لهذا الجهاز بعد.</div>
              ) : data.governedCurrentFacts.map((f) => (
                <ListRow key={f.provenanceId} onClick={() => openChain.mutate(f)}>
                  <div className="flex flex-1 flex-wrap items-center gap-2">
                    <StatePill label={fieldLabel(f.fieldKey)} tone="cyan" />
                    <span className="font-bold text-slate-100">{f.value ?? '—'}{f.unit ? ` ${f.unit}` : ''}</span>
                    <StatePill label={`v${f.factVersion}`} tone="violet" />
                    <StatePill label={f.entityKind === 'accessory_fact' ? 'ملحق' : 'ملف'} tone="slate" />
                    {f.trustTier ? <StatePill label={f.trustTier} tone={trustTone(f.trustTier)} /> : null}
                    <span className="text-xs text-slate-500">{f.sourceName ?? '—'}</span>
                    <span className="ms-auto text-[11px] text-slate-500">{formatDateTime(f.approvedAt)}</span>
                  </div>
                </ListRow>
              ))}
            </div>
          </CanvasBlock>

          {/* 6) Lifecycle timeline (accessory destination snapshot) */}
          <CanvasBlock title="دورة حياة الملحقات (لقطة الوجهة الفيزيائية)" tone="amber"
            hint="صفوف mobile_device_accessory_requirements الفعلية — استشارية للعرض، وليست الحقيقة المحكومة. النشِط فقط تشغيلي.">
            <div data-section="device360-lifecycle" className="space-y-2">
              <div className="flex flex-wrap gap-3">
                {(['active', 'retired', 'superseded', 'invalidated'] as const).map((k) => (
                  <InlineStat key={k} value={data.lifecycleCounts[k]} label={LIFECYCLE_AR[k]} tone={lifecycleTone(k)} />
                ))}
                <InlineStat value={data.historicalFactCount} label="حقائق تاريخية (provenance)" tone="slate" />
              </div>
              <div className="space-y-1.5">
                {data.accessoryDestinationRows.length === 0 ? (
                  <div className="rounded-xl bg-slate-950/60 px-3 py-2 text-sm text-slate-400 ring-1 ring-slate-800">لا صفوف ملحقات لهذا الجهاز.</div>
                ) : data.accessoryDestinationRows.map((r) => (
                  <div key={r.rowId} className="flex flex-wrap items-center gap-2 rounded-xl bg-slate-950/60 px-3 py-2 ring-1 ring-slate-800">
                    <StatePill label={fieldLabel(r.requirementKey)} tone="slate" />
                    <span className="font-bold text-slate-100">{r.requirementValue}</span>
                    {r.canonicalValue && r.canonicalValue !== r.requirementValue ? <span className="text-xs text-slate-500">→ {r.canonicalValue}</span> : null}
                    <StatePill label={LIFECYCLE_AR[r.lifecycleStatus] ?? r.lifecycleStatus} tone={lifecycleTone(r.lifecycleStatus)} />
                    <StatePill label={`v${r.lifecycleVersion}`} tone="slate" />
                    <span className="text-xs text-slate-500">{r.sourceKind}</span>
                    {r.provenanceBacked ? <StatePill label="محكوم" tone="emerald" /> : <StatePill label="قديم (بلا أصل)" tone="amber" />}
                    <span className="ms-auto font-mono text-[11px] text-slate-600" dir="ltr">{r.rowId.slice(0, 8)}</span>
                  </div>
                ))}
              </div>
            </div>
          </CanvasBlock>

          {/* 5) Claim summary + 7) Conflicts */}
          <div className="grid gap-4 lg:grid-cols-2">
            <CanvasBlock title="ملخص الادعاءات">
              <div data-section="device360-claims" className="grid grid-cols-3 gap-3">
                <InlineStat value={data.claimSummary.total} label="الإجمالي" />
                <InlineStat value={data.claimSummary.pending} label="قيد المراجعة" tone="amber" />
                <InlineStat value={data.claimSummary.approved} label="معتمد" tone="emerald" />
                <InlineStat value={data.claimSummary.rejected} label="مرفوض" tone="rose" />
                <InlineStat value={data.claimSummary.technicalRejected} label="مرفوض فنيًا" tone="slate" />
                <InlineStat value={data.claimSummary.superseded} label="مُستبدَل" tone="violet" />
              </div>
            </CanvasBlock>
            <CanvasBlock title="التعارضات المفتوحة" tone={data.openConflictCount > 0 ? 'rose' : 'emerald'}>
              <div data-section="device360-conflicts">
                <InlineStat value={data.openConflictCount} label="تعارضات مفتوحة (على مستوى المنصة)" tone={data.openConflictCount > 0 ? 'rose' : 'emerald'} />
                <div className="mt-2 text-xs text-slate-500">تتم تسوية التعارضات من مساحة «حوكمة الادعاءات» فقط — هذه اللوحة للعرض.</div>
              </div>
            </CanvasBlock>
          </div>

          {/* 3) Recent audit + 8) assistant contract entry */}
          <div className="grid gap-4 lg:grid-cols-2">
            <CanvasBlock title="أحدث أحداث التدقيق">
              <div data-section="device360-audit" className="space-y-1">
                {data.recentAuditEvents.length === 0 ? (
                  <div className="rounded-xl bg-slate-950/60 px-3 py-2 text-sm text-slate-400 ring-1 ring-slate-800">لا أحداث.</div>
                ) : data.recentAuditEvents.slice(0, 12).map((e) => (
                  <div key={e.id} className="flex items-center justify-between gap-2 border-b border-slate-800/60 py-1.5 last:border-b-0">
                    <span className="font-mono text-xs text-slate-300">{e.eventType}</span>
                    <span className="text-[11px] text-slate-500">{formatDateTime(e.createdAt)}</span>
                  </div>
                ))}
              </div>
            </CanvasBlock>
            <CanvasBlock title="عقد القراءة الآمن للمساعد" tone="violet"
              hint="ما يراه المساعد: الحقائق المحكومة الحالية فقط — لا رجوع لادعاء بلا أصل ولا لأول صف قديم ولا لقيمة متقاعدة.">
              <div data-section="device360-assistant-contract" className="space-y-2">
                <PrimaryButton label={openAssistant.isPending ? 'جارٍ…' : 'عرض ما يقرؤه المساعد'} onClick={() => openAssistant.mutate()} disabled={openAssistant.isPending} busy={openAssistant.isPending} />
                {assistant ? (
                  <div className="space-y-1.5">
                    <div className="text-xs text-slate-400">مصدر: <span className="font-mono">{String(assistant.contract.source)}</span> · بلا رجوع احتياطي</div>
                    {assistant.facts.length === 0 ? (
                      <div className="rounded-xl bg-slate-950/60 px-3 py-2 text-sm text-slate-400 ring-1 ring-slate-800">لا حقائق محكومة يقرؤها المساعد لهذا الجهاز.</div>
                    ) : assistant.facts.map((f) => (
                      <div key={f.fieldKey} className="flex items-center gap-2 rounded-xl bg-slate-950/60 px-3 py-1.5 ring-1 ring-slate-800">
                        <StatePill label={fieldLabel(f.fieldKey)} tone="cyan" />
                        <span className="font-bold text-slate-100">{f.value ?? '—'}{f.unit ? ` ${f.unit}` : ''}</span>
                        {f.trustTier ? <StatePill label={f.trustTier} tone={trustTone(f.trustTier)} /> : null}
                        <span className="ms-auto text-[11px] text-slate-500">{f.sourceName ?? '—'}</span>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            </CanvasBlock>
          </div>

          {/* MKI-16F: legacy numeric fact governance (read-only preview + simulation) — mounted as a section here */}
          {identity?.profileId ? (
            <div data-section="device360-numeric-governance">
              <NumericLegacyGovernancePanel profileId={identity.profileId} />
            </div>
          ) : null}

          {/* MKI-16G: protected source replacement PREVIEW (read-only; no live replacement) */}
          {identity?.profileId ? (
            <div data-section="device360-protected-replacement">
              <ProtectedReplacementPreviewPanel profileId={identity.profileId} />
            </div>
          ) : null}

          {/* MKI-16H: provenance version timeline / supersession (read-only) */}
          {identity?.profileId ? (
            <div data-section="device360-provenance-timeline">
              <ProvenanceTimelinePanel profileId={identity.profileId} />
            </div>
          ) : null}

          {/* MKI-16I: unified knowledge conflict center (read-only), scoped to this device */}
          {identity?.profileId ? (
            <div data-section="device360-conflict-center">
              <ConflictCenterPanel profileId={identity.profileId} />
            </div>
          ) : null}

          {/* MKI-16J: governed field catalog (read-only registry/readiness reference) */}
          <div data-section="device360-field-catalog">
            <FieldCatalogPanel />
          </div>

          {/* MKI-16K: governed local acquisition readiness + controlled import PREVIEW (read-only) */}
          <div data-section="device360-acquisition-readiness">
            <AcquisitionReadinessPanel />
          </div>

          {/* MKI-16L: evidence-aware assistant answers (read-only; governed facts only) */}
          <div data-section="device360-assistant-answers">
            <AssistantAnswerPanel profileId={identity.profileId} deviceModelId={identity.deviceModelId} />
          </div>

          {/* MKI-16M_PREVIEW: governed semantic search & embeddings readiness (read-only preview; no generation) */}
          <div data-section="device360-semantic-readiness">
            <SemanticReadinessPanel />
          </div>

          {/* MKI-16N: governed semantic retrieval & hybrid search (read-only; final answer via MKI-16L) */}
          <div data-section="device360-semantic-search">
            <SemanticSearchPanel profileId={identity.profileId} deviceModelId={identity.deviceModelId} />
          </div>

          {/* MKI-16O: semantic corpus expansion governance (read-only preview; no admission/generation) */}
          <div data-section="device360-corpus-governance">
            <CorpusGovernancePanel />
          </div>

          {/* MKI-16P: trusted source & evidence intake readiness (read-only preview; no source/document/claim create) */}
          <div data-section="device360-evidence-intake">
            <EvidenceIntakeReadinessPanel />
          </div>
        </>
      )}

      {/* 4) Provenance chain drawer */}
      <DetailsDrawer open={chain != null} title={chain ? `سلسلة الأصل — ${fieldLabel(chain.fieldKey)}` : ''} onClose={() => setChain(null)}>
        <div data-section="provenance-chain-drawer" className="space-y-2">
          {chain?.rows.map((r) => (
            <div key={r.provenanceId} className={`rounded-xl px-3 py-2 ring-1 ${r.isCurrent ? 'bg-emerald-950/30 ring-emerald-800/50' : 'bg-slate-950/60 ring-slate-800'}`}>
              <div className="flex flex-wrap items-center gap-2">
                <StatePill label={`v${r.factVersion}`} tone="violet" />
                {r.isCurrent ? <StatePill label="حالي" tone="emerald" /> : <StatePill label="تاريخي" tone="slate" />}
                <span className="font-bold text-slate-100">{r.valueNorm ?? r.valueRaw ?? '—'}{r.unit ? ` ${r.unit}` : ''}</span>
                {r.trustTier ? <StatePill label={r.trustTier} tone={trustTone(r.trustTier)} /> : null}
              </div>
              {r.evidenceQuote ? <div className="mt-1 text-xs text-slate-400">«{r.evidenceQuote}»</div> : null}
              <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-slate-500">
                <span>{r.sourceName ?? '—'} · {r.approvedBy}</span>
                <button type="button" onClick={() => openTrace.mutate(r.claimId)} className="rounded-lg bg-slate-900 px-2.5 py-1 font-bold text-slate-200 hover:bg-slate-800">أثر الدليل</button>
              </div>
            </div>
          ))}
        </div>
      </DetailsDrawer>

      {/* 8) Evidence trace drawer */}
      <DetailsDrawer open={trace != null} title="تتبع الدليل والمصدر" onClose={() => setTrace(null)}>
        {trace ? (
          <div data-section="evidence-trace-drawer" className="space-y-3 text-sm text-slate-200">
            <div className="flex flex-wrap gap-2">
              <StatePill label={fieldLabel(trace.fieldKey)} tone="cyan" />
              <StatePill label={trace.claimStatus} tone="slate" />
              {trace.matchMethod ? <StatePill label={trace.matchMethod} tone={trace.matchMethod === 'exact' ? 'emerald' : trace.matchMethod === 'normalized' ? 'cyan' : 'rose'} /> : null}
              {trace.trustTier ? <StatePill label={trace.trustTier} tone={trustTone(trace.trustTier)} /> : null}
            </div>
            <div className="rounded-xl bg-slate-950/60 px-3 py-2 ring-1 ring-slate-800">
              <div className="text-xs text-slate-500">القيمة</div>
              <div className="font-bold">{trace.valueNorm ?? trace.valueRaw}{trace.unit ? ` ${trace.unit}` : ''}</div>
            </div>
            {trace.evidenceQuote ? (
              <div className="rounded-xl bg-slate-950/60 px-3 py-2 ring-1 ring-slate-800">
                <div className="text-xs text-slate-500">اقتباس الدليل {trace.evidenceStart != null ? `(${trace.evidenceStart}–${trace.evidenceEnd})` : ''}</div>
                <div className="leading-7">«{trace.evidenceQuote}»</div>
              </div>
            ) : null}
            {([
              ['المصدر', trace.sourceName], ['نوع المصدر', trace.sourceKind], ['النطاق', trace.baseDomain],
              ['عنوان المستند', trace.sourceTitle], ['مرجع المصدر', trace.sourceRef], ['المرجع القانوني', trace.canonicalSourceRef],
              ['وضع الالتقاط', trace.captureMode], ['وقت الجلب', trace.retrievedAt ? formatDateTime(trace.retrievedAt) : null],
              ['المستخرِج', trace.extractorKind], ['النموذج', trace.extractorModel],
              ['بصمة المحتوى', trace.contentSha256], ['معرّف المستند', trace.documentId],
            ] as const).map(([k, v]) => v ? (
              <div key={k} className="flex items-start justify-between gap-3 border-b border-slate-800/60 pb-1.5">
                <span className="text-xs text-slate-500">{k}</span>
                <span className="text-end font-mono text-xs text-slate-300" dir="ltr">{String(v)}</span>
              </div>
            ) : null)}
          </div>
        ) : null}
      </DetailsDrawer>
    </div>
  );
}

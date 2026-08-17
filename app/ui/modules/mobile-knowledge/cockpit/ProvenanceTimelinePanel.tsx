import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { formatDateTime } from '../../common/ModuleShell';
import { CanvasBlock, CockpitEmpty, daman, ensureOk, InlineStat, StatePill, type StateTone } from './cockpit-shared';

// MKI-16H «إصدارات الحقيقة» — READ-ONLY provenance version timeline + supersession graph + integrity + comparison.
// It renders the version chain (v1 historical -> v2 current ...) with current/historical badges, source, evidence,
// effective ranges, and integrity state. PREVIEW/READ ONLY — there is NO Replace / Supersede / Publish / Create-v2
// button; nothing is written. effective_from/to are derived (a derived_effective_time warning is shown).

const FIELD_AR: Record<string, string> = { battery_mah: 'سعة البطارية', connector_type: 'نوع الموصل', charging_watts: 'قدرة الشحن' };
const intTone = (s: string): StateTone => (s === 'critical' ? 'rose' : s === 'warning' ? 'amber' : 'emerald');

interface FactVersion { provenanceId: string; factVersion: number; isCurrent: boolean; canonicalValue: string | null; displayValue: string | null; claimId: string; sourceName: string | null; sourceTier: string | null; evidenceQuote: string | null; approvedBy: string; approvedAt: string; effectiveFrom: string; effectiveTo: string | null; supersedesProvenanceId: string | null; supersededByProvenanceId: string | null; adoptedLegacyRowId: string | null; claimStatus: string; integrityState: string; versionWarnings: string[] }
interface Finding { checkId: string; severity: string; count: number; description: string }
interface Chain { found: boolean; entityKind: string; fieldKey: string; currentVersion: number | null; versions: FactVersion[]; integrity: { holds: boolean; severity: string; findings: Finding[] }; warnings: string[]; holds: boolean }
interface Graph { found: boolean; classification: string; chainDepth: number; branchCount: number; currentHead: string | null; chainRoot: string | null }
interface Comparison { found: boolean; comparison: { valueChanged: boolean; sourceTierDelta: string; evidenceDelta: string; freshnessDelta: string; destinationChanged: boolean } | null; classifications: string[] }

const FIELDS: Array<{ key: string; entityKind: string }> = [
  { key: 'battery_mah', entityKind: 'device_profile' }, { key: 'connector_type', entityKind: 'accessory_fact' },
];

export function ProvenanceTimelinePanel({ profileId }: { profileId: string }) {
  const [sel, setSel] = useState<{ key: string; entityKind: string }>(FIELDS[0]);
  const [data, setData] = useState<{ chain: Chain; graph: Graph; comparison: Comparison } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useMutation({
    mutationFn: async (): Promise<{ chain: Chain; graph: Graph; comparison: Comparison }> => {
      const q = { entityKind: sel.entityKind, entityId: profileId, fieldKey: sel.key };
      const chain = ensureOk<Chain>(await daman().mobileKnowledgeGetFactVersionChain(q));
      const graph = ensureOk<Graph>(await daman().mobileKnowledgeGetFactSupersessionGraph(q));
      const comparison = ensureOk<Comparison>(await daman().mobileKnowledgeGetFactVersionComparison(q));
      return { chain, graph, comparison };
    },
    onSuccess: (d) => { setData(d); setError(null); },
    onError: (e) => { setError((e as Error).message); setData(null); },
  });

  return (
    <div data-section="provenance-timeline-root" className="space-y-3">
      <CanvasBlock title="إصدارات الحقيقة (عرض فقط)" tone="cyan"
        hint="سلسلة إصدارات الحقيقة المحكومة: v1 تاريخية → v2 حالية … مع المصدر والدليل والتواريخ الفعّالة وحالة التكامل. عرض فقط — لا استبدال ولا إنشاء إصدار."
        actions={<button type="button" onClick={() => load.mutate()} disabled={load.isPending} className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-bold text-slate-200 hover:bg-slate-800 disabled:opacity-50">{load.isPending ? 'جارٍ…' : 'تحميل السلسلة'}</button>}>
        <div className="inline-flex rounded-2xl bg-slate-950/70 p-1 ring-1 ring-slate-800">
          {FIELDS.map((f) => (
            <button key={f.key} type="button" onClick={() => setSel(f)} className={`rounded-xl px-4 py-1.5 text-sm font-black ${sel.key === f.key ? 'bg-cyan-950/70 text-cyan-100' : 'text-slate-400'}`}>{FIELD_AR[f.key] ?? f.key}</button>
          ))}
        </div>
        {error ? <div className="mt-2 rounded-xl bg-rose-950/50 px-3 py-2 text-sm text-rose-200 ring-1 ring-rose-800/60">{error}</div> : null}
      </CanvasBlock>

      {data == null ? (
        <CockpitEmpty title="لا توجد سلسلة محمّلة" hint="اختر الحقل ثم اضغط تحميل السلسلة." />
      ) : !data.chain.found ? (
        <CockpitEmpty title="لا إصدارات محكومة" hint="لا provenance حالية لهذا الحقل." />
      ) : (
        <>
          <CanvasBlock title="الحالة" tone={intTone(data.chain.integrity.severity)}>
            <div data-section="provenance-timeline-summary" className="flex flex-wrap gap-3">
              <InlineStat value={data.chain.versions.length} label="عدد الإصدارات" />
              <InlineStat value={`v${data.chain.currentVersion}`} label="الإصدار الحالي" tone="cyan" />
              <InlineStat value={data.graph.classification} label="تصنيف السلسلة" tone={data.graph.classification === 'valid_linear_chain' || data.graph.classification === 'current_only' ? 'emerald' : 'amber'} />
              <InlineStat value={data.chain.holds ? 'سليمة' : 'مشاكل حرجة'} label="التكامل" tone={data.chain.holds ? 'emerald' : 'rose'} />
            </div>
            {data.chain.warnings.includes('derived_effective_time') ? <div className="mt-2 text-[11px] text-amber-300">التواريخ الفعّالة مشتقّة من approved_at (derived_effective_time) وليست مخزّنة صراحةً.</div> : null}
            {data.chain.integrity.findings.length ? (
              <div data-section="provenance-timeline-integrity" className="mt-2 space-y-1">
                {data.chain.integrity.findings.map((f) => (
                  <div key={f.checkId} className="flex items-center justify-between rounded-lg bg-slate-950/60 px-3 py-1.5 text-xs ring-1 ring-slate-800">
                    <span className="font-mono text-slate-300">{f.checkId}</span>
                    <StatePill label={`${f.severity === 'critical' ? 'حرج' : 'تحذير'} · ${f.count}`} tone={f.severity === 'critical' ? 'rose' : 'amber'} />
                  </div>
                ))}
              </div>
            ) : null}
          </CanvasBlock>

          <CanvasBlock title="الخط الزمني للإصدارات">
            <div data-section="provenance-timeline-versions" className="space-y-1.5">
              {[...data.chain.versions].sort((a, b) => b.factVersion - a.factVersion).map((v) => (
                <div key={v.provenanceId} className={`rounded-xl px-3 py-2 ring-1 ${v.isCurrent ? 'bg-emerald-950/30 ring-emerald-800/50' : 'bg-slate-950/60 ring-slate-800'}`}>
                  <div className="flex flex-wrap items-center gap-2">
                    <StatePill label={`v${v.factVersion}`} tone="violet" />
                    {v.isCurrent ? <StatePill label="حالية" tone="emerald" /> : <StatePill label="تاريخية" tone="slate" />}
                    <span className="font-bold text-slate-100">{v.canonicalValue ?? '—'}</span>
                    {v.sourceTier ? <StatePill label={v.sourceTier} tone={v.sourceTier === 'T0' ? 'emerald' : 'cyan'} /> : null}
                    <StatePill label={v.integrityState === 'ok' ? 'سليم' : v.integrityState} tone={intTone(v.integrityState)} />
                    <span className="text-xs text-slate-500">{v.sourceName ?? '—'}</span>
                    <span className="ms-auto text-[11px] text-slate-500">{formatDateTime(v.effectiveFrom)}{v.effectiveTo ? ` → ${formatDateTime(v.effectiveTo)}` : ' → الآن'}</span>
                  </div>
                  {v.evidenceQuote ? <div className="mt-1 text-xs text-slate-400">«{v.evidenceQuote}»</div> : null}
                  <div className="mt-1 flex flex-wrap gap-3 text-[11px] text-slate-500">
                    {v.supersedesProvenanceId ? <span>يستبدل: {v.supersedesProvenanceId.slice(0, 8)}</span> : null}
                    {v.supersededByProvenanceId ? <span>استُبدل بـ: {v.supersededByProvenanceId.slice(0, 8)}</span> : null}
                    {v.adoptedLegacyRowId ? <span>صف قديم مُعتمَد: {v.adoptedLegacyRowId.slice(0, 8)}</span> : null}
                    <span>اعتمدها: {v.approvedBy}</span>
                  </div>
                </div>
              ))}
            </div>
          </CanvasBlock>

          {data.comparison.found && data.comparison.comparison ? (
            <CanvasBlock title="مقارنة الإصدارين">
              <div data-section="provenance-timeline-compare" className="flex flex-wrap gap-2">
                <StatePill label={data.comparison.comparison.valueChanged ? 'القيمة تغيّرت' : 'القيمة ثابتة'} tone={data.comparison.comparison.valueChanged ? 'amber' : 'slate'} />
                <StatePill label={`المصدر: ${data.comparison.comparison.sourceTierDelta}`} tone={data.comparison.comparison.sourceTierDelta === 'upgraded' ? 'emerald' : data.comparison.comparison.sourceTierDelta === 'downgraded' ? 'rose' : 'slate'} />
                <StatePill label={`الدليل: ${data.comparison.comparison.evidenceDelta}`} tone={data.comparison.comparison.evidenceDelta === 'improved' ? 'emerald' : data.comparison.comparison.evidenceDelta === 'weakened' ? 'rose' : 'slate'} />
                <StatePill label={`الحداثة: ${data.comparison.comparison.freshnessDelta}`} tone="slate" />
                {data.comparison.classifications.map((c) => <StatePill key={c} label={c} tone="cyan" />)}
              </div>
            </CanvasBlock>
          ) : null}
        </>
      )}
    </div>
  );
}

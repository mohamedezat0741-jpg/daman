import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { CanvasBlock, CockpitEmpty, daman, ensureOk, InlineStat, StatePill, type StateTone } from './cockpit-shared';

// MKI-16O «حوكمة توسعة الجسم الدلالي» — READ-ONLY governance/preview for expanding the semantic corpus. CORPUS
// EXPANSION PREVIEW ONLY · NO EMBEDDINGS WILL BE GENERATED · NO SOURCE OR ENTITY IS AUTO-APPROVED. There is NO
// Admit / Generate / Rebuild / Delete / Approve Source / Promote Tier / Start Batch / Add Document / Create Claim /
// Publish affordance anywhere.

type Row = Record<string, unknown>;
const CLASS_TONE: Record<string, StateTone> = { governed_production: 'emerald', governed_limited: 'cyan', test_only: 'amber', candidate_review_only: 'amber', supplier_archive: 'amber', historical_archive: 'slate', unsupported: 'rose' };
const classTone = (c: string): StateTone => CLASS_TONE[c] ?? (c.startsWith('blocked') ? 'rose' : 'slate');
const TABS: Array<{ key: string; label: string; f: (c: Row) => boolean }> = [
  { key: 'all', label: 'المرشحون', f: () => true },
  { key: 'production', label: 'إنتاج', f: (c) => c.classification === 'governed_production' },
  { key: 'review', label: 'مراجعة', f: (c) => ['candidate_review_only', 'supplier_archive'].includes(String(c.classification)) },
  { key: 'historical', label: 'تاريخي', f: (c) => c.classification === 'historical_archive' },
  { key: 'test', label: 'Test-only', f: (c) => c.classification === 'test_only' },
  { key: 'blocked', label: 'المحجوب', f: (c) => String(c.classification).startsWith('blocked') || c.classification === 'unsupported' },
];

export function CorpusGovernancePanel() {
  const [tab, setTab] = useState('all');
  const [data, setData] = useState<{ summary: Row; candidates: Row[]; preview: Row; capacity: Row; chunking: Row; index: Row; risks: Row[] } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useMutation({
    mutationFn: async () => {
      const summary = ensureOk<{ summary: Row }>(await daman().mobileKnowledgeGetSemanticCorpusSummary()).summary;
      const candidates = ensureOk<{ candidates: Row[] }>(await daman().mobileKnowledgeListSemanticCorpusCandidates()).candidates;
      const preview = ensureOk<{ preview: Row }>(await daman().mobileKnowledgePreviewSemanticCorpusExpansion()).preview;
      const capacity = ensureOk<{ capacity: Row }>(await daman().mobileKnowledgeGetSemanticCorpusCapacity()).capacity;
      const chunking = ensureOk<Row>(await daman().mobileKnowledgeGetSemanticChunkingReadiness());
      const index = ensureOk<Row>(await daman().mobileKnowledgeGetSemanticIndexReadiness());
      const risks = ensureOk<{ risks: Row[] }>(await daman().mobileKnowledgeGetSemanticCorpusRiskMatrix()).risks;
      return { summary, candidates, preview, capacity, chunking, index, risks };
    },
    onSuccess: (d) => { setData(d); setError(null); },
    onError: (e) => { setError((e as Error).message); },
  });

  const cands = data ? data.candidates.filter(TABS.find((t) => t.key === tab)!.f) : [];
  const sources = (data?.summary.sources as Row[]) ?? [];

  return (
    <div data-section="corpus-governance-root" className="space-y-3">
      <CanvasBlock title="حوكمة توسعة الجسم الدلالي (عرض فقط)" tone="violet"
        hint="تصنيف الجسم الحالي واكتشاف المرشحين وقرار القبول وجاهزية التقطيع/المخطط/السعة/الفهرسة والمخاطر — دون توسعة أو توليد أو اعتماد."
        actions={<button type="button" onClick={() => load.mutate()} disabled={load.isPending} className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-bold text-slate-200 hover:bg-slate-800 disabled:opacity-50">{load.isPending ? 'جارٍ…' : 'فحص الحوكمة'}</button>}>
        <div data-section="corpus-governance-banner" className="rounded-xl bg-rose-950/40 px-3 py-2 text-xs font-black leading-5 text-rose-100 ring-1 ring-rose-800/50">
          CORPUS EXPANSION PREVIEW ONLY · NO EMBEDDINGS WILL BE GENERATED · NO SOURCE OR ENTITY IS AUTO-APPROVED
        </div>
        {error ? <div className="mt-2 rounded-xl bg-rose-950/50 px-3 py-2 text-sm text-rose-200 ring-1 ring-rose-800/60">{error}</div> : null}
      </CanvasBlock>

      {data == null ? (
        <CockpitEmpty title="لم تُفحص الحوكمة" hint="اضغط فحص الحوكمة." />
      ) : (
        <>
          <CanvasBlock title="الجسم الحالي والتوسعة">
            <div data-section="corpus-governance-summary" className="flex flex-wrap gap-3">
              <InlineStat value={Number(data.summary.currentRows)} label="متجهات حالية" />
              <InlineStat value={Number(data.summary.newProductionCandidates)} label="مرشحو إنتاج جدد" tone={Number(data.summary.newProductionCandidates) ? 'emerald' : 'slate'} />
              <InlineStat value={Number(data.summary.historical)} label="تاريخي" tone="slate" />
              <InlineStat value={Number(data.summary.testOnly)} label="Test-only" tone="amber" />
              <InlineStat value={Number(data.summary.blocked)} label="محجوب" tone="rose" />
              <InlineStat value={Number((data.preview as Row).expectedNewEmbeddings)} label="Embeddings متوقعة" tone={Number((data.preview as Row).expectedNewEmbeddings) ? 'emerald' : 'slate'} />
            </div>
            <div className="mt-2 flex flex-wrap gap-2 text-xs">
              <StatePill label={String(data.summary.outcome)} tone={data.summary.outcome === 'NO_NEW_PRODUCTION_CORPUS_CANDIDATES' ? 'slate' : 'emerald'} />
              <StatePill label={data.summary.migrationRequired ? 'يلزم Migration' : 'لا Migration'} tone={data.summary.migrationRequired ? 'rose' : 'emerald'} />
              <StatePill label={`الفهرسة: ${data.index.decision}`} tone="cyan" />
              <span className="font-mono text-[11px] text-slate-500" dir="ltr">corpus {String(data.summary.corpusFingerprint).slice(0, 12)}</span>
              <StatePill label={`writes: ${(data.preview as Row).writesPerformed === false ? 'false' : 'true'}`} tone="emerald" />
            </div>
          </CanvasBlock>

          <nav data-section="corpus-governance-tabs" className="flex flex-wrap gap-1.5">
            {TABS.map((t) => (
              <button key={t.key} type="button" onClick={() => setTab(t.key)} aria-current={tab === t.key ? 'page' : undefined}
                className={`rounded-xl px-3 py-1.5 text-xs font-black ${tab === t.key ? 'bg-violet-950/70 text-violet-100 ring-1 ring-violet-700/60' : 'text-slate-400 hover:bg-slate-900'}`}>
                {t.label} {data.candidates.filter(t.f).length ? `(${data.candidates.filter(t.f).length})` : ''}
              </button>
            ))}
          </nav>

          <CanvasBlock title="المرشحون">
            <div data-section="corpus-governance-candidates" className="space-y-1.5">
              {cands.length === 0 ? <CockpitEmpty title="لا مرشحين" hint="لا مرشحين ضمن هذا التبويب." /> : cands.map((c, i) => (
                <div key={i} className="flex flex-wrap items-center gap-2 rounded-xl bg-slate-950/60 px-3 py-2 text-xs ring-1 ring-slate-800">
                  <StatePill label={String(c.entityKind)} tone="slate" />
                  <span className="font-mono text-[11px] text-slate-500" dir="ltr">{String(c.entityId).slice(0, 12)}</span>
                  <StatePill label={String(c.classification)} tone={classTone(String(c.classification))} />
                  {c.alreadyEmbedded ? <StatePill label="مضمَّن" tone="emerald" /> : null}
                  {c.stale ? <StatePill label="متقادم" tone="amber" /> : null}
                  <StatePill label={String(c.recommendation)} tone="cyan" />
                </div>
              ))}
            </div>
          </CanvasBlock>

          <CanvasBlock title="المصادر">
            <div data-section="corpus-governance-sources" className="space-y-1.5 text-xs">
              {sources.map((s, i) => (
                <div key={i} className="flex flex-wrap items-center gap-2 rounded-lg bg-slate-950/60 px-3 py-1.5 ring-1 ring-slate-800">
                  <span className="font-bold text-slate-200">{String(s.sourceName)}</span>
                  <StatePill label={String(s.sourceTier)} tone="slate" />
                  <StatePill label={s.productionEligible ? 'إنتاج' : 'مراجعة/أرشيف'} tone={s.productionEligible ? 'emerald' : 'amber'} />
                  <span className="text-slate-500">{String(s.recommendation)}</span>
                </div>
              ))}
            </div>
          </CanvasBlock>

          <CanvasBlock title="التقطيع والسعة والفهرسة">
            <div data-section="corpus-governance-readiness" className="space-y-2 text-xs">
              <div className="flex flex-wrap gap-3">
                <InlineStat value={Number((data.capacity as Row).estimatedTotalBytes)} label="بايت تقديري" tone="slate" />
                <InlineStat value={String((data.capacity as Row).currentStrategy)} label="استراتيجية" tone="cyan" />
                <StatePill label={`تقطيع: ${(data.chunking as Row).migrationRequired ? 'يلزم مخطط' : 'مقطع واحد'}`} tone={(data.chunking as Row).migrationRequired ? 'rose' : 'emerald'} />
                <StatePill label={`فهرسة: ${data.index.decision}`} tone="cyan" />
              </div>
            </div>
          </CanvasBlock>

          <CanvasBlock title="مصفوفة المخاطر">
            <div data-section="corpus-governance-risks" className="space-y-1.5 text-xs">
              {data.risks.filter((r) => r.detected).length === 0 ? <div className="text-slate-500">لا مخاطر مكتشَفة نشطة (كلها مُخفَّفة).</div> : null}
              {data.risks.map((r, i) => (
                <div key={i} className="flex flex-wrap items-center gap-2 rounded-lg bg-slate-950/60 px-3 py-1 ring-1 ring-slate-800">
                  <StatePill label={String(r.risk)} tone={r.severity === 'critical' ? 'rose' : r.severity === 'high' ? 'amber' : 'slate'} />
                  {r.detected ? <StatePill label="مكتشَف" tone="amber" /> : <StatePill label="غير مكتشَف" tone="emerald" />}
                  <span className="truncate text-slate-500">{String(r.mitigation)}</span>
                </div>
              ))}
            </div>
          </CanvasBlock>
        </>
      )}
    </div>
  );
}

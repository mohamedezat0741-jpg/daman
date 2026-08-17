import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { CanvasBlock, CockpitEmpty, daman, ensureOk, InlineStat, StatePill, type StateTone } from './cockpit-shared';

// MKI-16P «جاهزية المصدر والدليل» — READ-ONLY admission/preview for a real production source + evidence document.
// SOURCE & EVIDENCE INTAKE PREVIEW ONLY · NO SOURCE OR DOCUMENT WILL BE CREATED · NO CLAIM OR FACT WILL BE PUBLISHED.
// There is NO Register Source / Import / Upload / Attach / Extract / Create Claim / Approve / Publish / Promote Tier /
// Generate Embedding affordance anywhere.

type Row = Record<string, unknown>;
const docTone = (rec: string): StateTone => (rec === 'reuse_existing_document' || rec === 'eligible_for_controlled_intake' ? 'emerald' : rec === 'supplier_review_only' ? 'amber' : 'rose');
const TABS: Array<{ key: string; label: string }> = [
  { key: 'sources', label: 'المصادر' }, { key: 'documents', label: 'المستندات' }, { key: 'requests', label: 'طلبات الأدلة' }, { key: 'risks', label: 'المخاطر' },
];

export function EvidenceIntakeReadinessPanel() {
  const [tab, setTab] = useState('sources');
  const [data, setData] = useState<{ sources: Row[]; documents: Row[]; docSummary: Row; matches: Row[]; matchSummary: Row; readiness: Row; risks: Row[] } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useMutation({
    mutationFn: async () => {
      const sources = ensureOk<{ candidates: Row[] }>(await daman().mobileKnowledgeListTrustedSourceCandidates()).candidates;
      const docs = ensureOk<{ candidates: Row[]; summary: Row }>(await daman().mobileKnowledgeListEvidenceDocumentCandidates());
      const rm = ensureOk<{ matches: Row[]; summary: Row }>(await daman().mobileKnowledgeMatchDocumentsToEvidenceRequests());
      const readiness = ensureOk<{ readiness: Row }>(await daman().mobileKnowledgeGetEvidenceIntakeReadiness()).readiness;
      const risks = ensureOk<{ risks: Row[] }>(await daman().mobileKnowledgeGetEvidenceIntakeRiskSummary()).risks;
      return { sources, documents: docs.candidates, docSummary: docs.summary, matches: rm.matches, matchSummary: rm.summary, readiness, risks };
    },
    onSuccess: (d) => { setData(d); setError(null); },
    onError: (e) => { setError((e as Error).message); },
  });

  return (
    <div data-section="evidence-intake-root" className="space-y-3">
      <CanvasBlock title="جاهزية المصدر والدليل (عرض فقط)" tone="amber"
        hint="تقييم قبول مصدر إنتاجي ومستند دليل حقيقي: السلطة والنطاق والتكرار والدليل الدائري ومطابقة الطلبات ومعاينة الإدخال — دون إنشاء مصدر أو مستند أو نشر."
        actions={<button type="button" onClick={() => load.mutate()} disabled={load.isPending} className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-bold text-slate-200 hover:bg-slate-800 disabled:opacity-50">{load.isPending ? 'جارٍ…' : 'فحص الجاهزية'}</button>}>
        <div data-section="evidence-intake-banner" className="rounded-xl bg-rose-950/40 px-3 py-2 text-xs font-black leading-5 text-rose-100 ring-1 ring-rose-800/50">
          SOURCE &amp; EVIDENCE INTAKE PREVIEW ONLY · NO SOURCE OR DOCUMENT WILL BE CREATED · NO CLAIM OR FACT WILL BE PUBLISHED
        </div>
        {error ? <div className="mt-2 rounded-xl bg-rose-950/50 px-3 py-2 text-sm text-rose-200 ring-1 ring-rose-800/60">{error}</div> : null}
      </CanvasBlock>

      {data == null ? (
        <CockpitEmpty title="لم تُفحص الجاهزية" hint="اضغط فحص الجاهزية." />
      ) : (
        <>
          <CanvasBlock title="الملخص">
            <div data-section="evidence-intake-summary" className="flex flex-wrap gap-3">
              <InlineStat value={Number((data.readiness as Row).existingSources)} label="مصادر" />
              <InlineStat value={Number((data.readiness as Row).productionEligibleSources)} label="مصادر إنتاجية" tone="emerald" />
              <InlineStat value={Number((data.docSummary as Row).total)} label="مستندات" />
              <InlineStat value={Number((data.docSummary as Row).productionEligible)} label="مستندات إنتاجية" tone={Number((data.docSummary as Row).productionEligible) ? 'emerald' : 'slate'} />
              <InlineStat value={Number((data.matchSummary as Row).eligibleIntakeCandidates)} label="مرشحو إدخال" tone={Number((data.matchSummary as Row).eligibleIntakeCandidates) ? 'emerald' : 'slate'} />
            </div>
            <div className="mt-2 flex flex-wrap gap-2 text-xs">
              <StatePill label={String((data.readiness as Row).outcome)} tone={(data.readiness as Row).outcome === 'NO_ELIGIBLE_EVIDENCE_INTAKE_CANDIDATES' ? 'slate' : 'emerald'} />
              <StatePill label={`شبكة: ${(data.readiness as Row).networkUsed ? 'نعم' : 'لا'}`} tone="emerald" />
              <StatePill label={`أنواع مدعومة: ${((data.readiness as Row).supportedDocumentTypes as string[]).join('، ')}`} tone="slate" />
              <StatePill label={String((data.readiness as Row).finalStop)} tone="violet" />
            </div>
          </CanvasBlock>

          <nav data-section="evidence-intake-tabs" className="flex flex-wrap gap-1.5">
            {TABS.map((t) => (
              <button key={t.key} type="button" onClick={() => setTab(t.key)} aria-current={tab === t.key ? 'page' : undefined}
                className={`rounded-xl px-4 py-1.5 text-xs font-black ${tab === t.key ? 'bg-amber-950/70 text-amber-100 ring-1 ring-amber-700/60' : 'text-slate-400 hover:bg-slate-900'}`}>{t.label}</button>
            ))}
          </nav>

          {tab === 'sources' ? (
            <CanvasBlock title="المصادر (السلطة والنطاق)">
              <div data-section="evidence-intake-sources" className="space-y-1.5 text-xs">
                {data.sources.map((s, i) => (
                  <div key={i} className="flex flex-wrap items-center gap-2 rounded-xl bg-slate-950/60 px-3 py-2 ring-1 ring-slate-800">
                    <span className="font-bold text-slate-100">{String(s.proposedName)}</span>
                    <StatePill label={String(s.proposedTier)} tone="slate" />
                    <StatePill label={s.authorityVerified ? 'سلطة (سجل)' : 'سلطة غير مُتحقَّقة'} tone={s.authorityVerified ? 'cyan' : 'rose'} />
                    <StatePill label={s.scopeVerified ? 'نطاق مُتحقَّق' : 'نطاق غير مُتحقَّق'} tone={s.scopeVerified ? 'cyan' : 'rose'} />
                    <StatePill label={s.productionEligible ? 'إنتاجي' : 'محدود'} tone={s.productionEligible ? 'emerald' : 'amber'} />
                    <StatePill label={String(s.recommendation)} tone="slate" />
                    {(s.warnings as string[])?.map((w, j) => <StatePill key={j} label={w} tone="amber" />)}
                  </div>
                ))}
              </div>
            </CanvasBlock>
          ) : null}

          {tab === 'documents' ? (
            <CanvasBlock title="المستندات المحلية">
              <div data-section="evidence-intake-documents" className="space-y-1.5 text-xs">
                {data.documents.map((d, i) => (
                  <div key={i} className="flex flex-wrap items-center gap-2 rounded-xl bg-slate-950/60 px-3 py-2 ring-1 ring-slate-800">
                    <span className="font-mono text-slate-200" dir="ltr">{String(d.fileName ?? `db:${String(d.existingRawDocumentId).slice(0, 8)}`)}</span>
                    <StatePill label={String(d.documentType)} tone="slate" />
                    {d.synthetic ? <StatePill label="synthetic" tone="rose" /> : null}
                    {d.supplierDocument ? <StatePill label="مورّد" tone="amber" /> : null}
                    {d.circularEvidence ? <StatePill label="دائري" tone="rose" /> : null}
                    {d.parserSupported === false ? <StatePill label="محلّل غير مدعوم" tone="rose" /> : null}
                    <StatePill label={String(d.recommendation)} tone={docTone(String(d.recommendation))} />
                  </div>
                ))}
              </div>
            </CanvasBlock>
          ) : null}

          {tab === 'requests' ? (
            <CanvasBlock title="مطابقة طلبات الأدلة">
              <div data-section="evidence-intake-requests" className="space-y-1.5 text-xs">
                {data.matches.map((m, i) => (
                  <div key={i} className="flex flex-wrap items-center gap-2 rounded-xl bg-slate-950/60 px-3 py-2 ring-1 ring-slate-800">
                    <span className="font-mono text-[11px] text-slate-500" dir="ltr">{String(m.requestId).slice(0, 10)}</span>
                    <StatePill label={String(m.fieldKey)} tone="cyan" />
                    <StatePill label={`طبقة ${m.requestedTier}`} tone="slate" />
                    <StatePill label={m.attachmentEligible ? 'قابل للإرفاق' : 'محجوب'} tone={m.attachmentEligible ? 'emerald' : 'rose'} />
                    <span className="text-slate-500">{String(m.recommendation)}</span>
                  </div>
                ))}
              </div>
            </CanvasBlock>
          ) : null}

          {tab === 'risks' ? (
            <CanvasBlock title="مصفوفة المخاطر">
              <div data-section="evidence-intake-risks" className="space-y-1 text-xs">
                {data.risks.map((r, i) => (
                  <div key={i} className="flex flex-wrap items-center gap-2 rounded-lg bg-slate-950/60 px-3 py-1 ring-1 ring-slate-800">
                    <StatePill label={String(r.risk)} tone={r.severity === 'critical' ? 'rose' : r.severity === 'high' ? 'amber' : 'slate'} />
                    {r.detected ? <StatePill label="مكتشَف" tone="amber" /> : <StatePill label="غير مكتشَف" tone="emerald" />}
                    <span className="truncate text-slate-500">{String(r.mitigation)}</span>
                  </div>
                ))}
              </div>
            </CanvasBlock>
          ) : null}
        </>
      )}
    </div>
  );
}

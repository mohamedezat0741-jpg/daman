import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { CanvasBlock, CockpitEmpty, daman, ensureOk, InlineStat, StatePill, type StateTone } from './cockpit-shared';

// MKI-16L «مساعد معرفة الجهاز» — a READ-ONLY evidence-aware assistant. Every answer comes from GOVERNED current
// facts only, with citation + evidence + governance state + warnings. READ-ONLY KNOWLEDGE ASSISTANT · ANSWERS FROM
// GOVERNED FACTS ONLY: there is NO Apply / Publish / Fix / Resolve / Import / Attach / Create Claim / Update Product /
// Add to Sale affordance anywhere. Ungoverned legacy numbers are never shown as answers.

interface Props { profileId: string | null; deviceModelId: string | null }
type Answer = Record<string, unknown>;

const CONF_AR: Record<string, string> = { verified: 'مؤكَّدة', governed: 'محكومة', limited: 'محدودة', unavailable: 'غير متاحة', blocked: 'محجوبة' };
const CONF_TONE: Record<string, StateTone> = { verified: 'emerald', governed: 'cyan', limited: 'amber', unavailable: 'slate', blocked: 'rose' };
const GOV_AR: Record<string, string> = {
  governed_current: 'محكومة حالية', governed_historical: 'محكومة تاريخية', candidate_only: 'مرشحة فقط', legacy_unproven: 'قديمة غير مثبتة',
  missing_evidence: 'دليل ناقص', conflict_blocked: 'محجوبة بتعارض', integrity_blocked: 'محجوبة بسلامة', unsupported: 'غير مدعومة',
};
const govTone = (g: string): StateTone => (g === 'governed_current' ? 'emerald' : g === 'missing_evidence' || g === 'candidate_only' ? 'amber' : g === 'legacy_unproven' || g === 'unsupported' ? 'slate' : 'rose');

const PROMPTS: Array<{ key: string; label: string; input: Answer }> = [
  { key: 'battery', label: 'سعة البطارية', input: { questionType: 'battery_capacity' } },
  { key: 'connector', label: 'نوع الموصل', input: { questionType: 'connector_type' } },
  { key: 'charging', label: 'قدرة الشحن', input: { questionType: 'charging_wattage' } },
  { key: 'source', label: 'مصدر المعلومة', input: { questionType: 'fact_source', fieldKey: 'battery_mah' } },
  { key: 'missing', label: 'البيانات الناقصة', input: { questionType: 'missing_knowledge' } },
  { key: 'conflicts', label: 'التعارضات', input: { questionType: 'device_conflicts' } },
  { key: 'history', label: 'تاريخ الحقيقة', input: { questionType: 'fact_history', fieldKey: 'battery_mah' } },
  { key: 'compat', label: 'توافق الشاحن', input: { questionType: 'accessory_compatibility', accessoryReference: { kind: 'charger', connector: 'usb_c', wattage: 25 } } },
];

export function AssistantAnswerPanel({ profileId, deviceModelId }: Props) {
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [active, setActive] = useState<string | null>(null);
  const [details, setDetails] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const ask = useMutation({
    mutationFn: async (p: { key: string; input: Answer }): Promise<Answer> => {
      setActive(p.key);
      return ensureOk<Answer>(await daman().mobileKnowledgeAnswerDeviceKnowledgeQuestion({ profileId, deviceModelId, details, ...p.input }));
    },
    onSuccess: (a) => { setAnswer(a); setError(null); },
    onError: (e) => { setError((e as Error).message); setAnswer(null); },
  });

  const facts = (answer?.facts as Answer[]) ?? [];
  const citations = (answer?.citations as Answer[]) ?? [];
  const warnings = (answer?.warnings as string[]) ?? [];
  const missing = (answer?.missingFields as string[]) ?? [];
  const evReqs = (answer?.openEvidenceRequests as Answer[]) ?? [];
  const compat = answer?.compatibility as Answer | undefined;

  return (
    <div data-section="assistant-answer-root" className="space-y-3">
      <CanvasBlock title="مساعد معرفة الجهاز (عرض فقط)" tone="cyan"
        hint="يجيب من الحقائق المحكومة الحالية فقط، مع المصدر والدليل وحالة الحوكمة والتحذيرات. لا يُنشئ ولا يعدّل ولا ينفّذ أي إجراء.">
        <div data-section="assistant-answer-banner" className="rounded-xl bg-slate-950/70 px-3 py-2 text-xs font-black text-cyan-100 ring-1 ring-cyan-800/50">READ-ONLY KNOWLEDGE ASSISTANT · ANSWERS FROM GOVERNED FACTS ONLY</div>
        <nav data-section="assistant-answer-prompts" className="mt-2 flex flex-wrap gap-1.5">
          {PROMPTS.map((p) => (
            <button key={p.key} type="button" disabled={ask.isPending || !profileId} onClick={() => ask.mutate(p)}
              className={`rounded-xl px-3 py-1.5 text-xs font-black disabled:opacity-40 ${active === p.key ? 'bg-cyan-950/70 text-cyan-100 ring-1 ring-cyan-700/60' : 'bg-slate-900 text-slate-300 hover:bg-slate-800'}`}>
              {p.label}
            </button>
          ))}
          <label className="ms-auto flex items-center gap-1.5 text-xs text-slate-400">
            <input type="checkbox" checked={details} onChange={(e) => setDetails(e.target.checked)} /> تفاصيل تقنية
          </label>
        </nav>
        {!profileId ? <div className="mt-2 text-xs text-slate-500">اختر جهازًا أولًا لعرض الإجابات المحكومة.</div> : null}
        {error ? <div className="mt-2 rounded-xl bg-rose-950/50 px-3 py-2 text-sm text-rose-200 ring-1 ring-rose-800/60">{error}</div> : null}
      </CanvasBlock>

      {answer == null ? (
        <CockpitEmpty title="لا إجابة بعد" hint="اختر سؤالًا سريعًا أعلاه." />
      ) : (
        <>
          <CanvasBlock title="الإجابة">
            <div data-section="assistant-answer-card" className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <StatePill label={`الثقة: ${CONF_AR[String(answer.confidence)] ?? String(answer.confidence)}`} tone={CONF_TONE[String(answer.confidence)] ?? 'slate'} />
                <StatePill label={`الحوكمة: ${GOV_AR[String(answer.governanceState)] ?? String(answer.governanceState)}`} tone={govTone(String(answer.governanceState))} />
                {String(answer.conflictState) !== 'none' ? <StatePill label={`تعارض: ${answer.conflictState}`} tone="rose" /> : null}
                {answer.found ? <StatePill label="موجودة" tone="emerald" /> : <StatePill label="غير موجودة" tone="amber" />}
              </div>
              <p data-section="assistant-answer-text" className="text-sm leading-6 text-slate-100" dir="rtl">{String(answer.answerText || '—')}</p>
            </div>
          </CanvasBlock>

          {facts.length ? (
            <CanvasBlock title="الحقائق المحكومة">
              <div data-section="assistant-answer-facts" className="space-y-1.5">
                {facts.map((f, i) => (
                  <div key={i} className="flex flex-wrap items-center gap-2 rounded-xl bg-emerald-950/20 px-3 py-2 text-xs ring-1 ring-emerald-900/40">
                    <span className="font-bold text-slate-100">{String(f.fieldLabelAr)}</span>
                    <span className="font-mono text-emerald-200" dir="ltr">{String(f.displayValue)}</span>
                    <StatePill label={`v${f.factVersion}`} tone="violet" />
                    {details && f.canonicalValue ? <span className="font-mono text-[11px] text-slate-500" dir="ltr">canonical: {String(f.canonicalValue)}</span> : null}
                  </div>
                ))}
              </div>
            </CanvasBlock>
          ) : null}

          {citations.length ? (
            <CanvasBlock title="المصدر والدليل">
              <div data-section="assistant-answer-evidence" className="space-y-1.5">
                {citations.map((c, i) => (
                  <div key={i} className="rounded-xl bg-slate-950/60 px-3 py-2 text-xs ring-1 ring-slate-800">
                    <div className="flex flex-wrap items-center gap-2">
                      {c.sourceName ? <StatePill label={`${c.sourceName}${c.sourceTier ? ` (${c.sourceTier})` : ''}`} tone="cyan" /> : <StatePill label="بلا مصدر" tone="rose" />}
                      <StatePill label={`سلامة: ${c.integrityState}`} tone={c.integrityState === 'holds' ? 'emerald' : c.integrityState === 'warning' ? 'amber' : 'rose'} />
                    </div>
                    {c.evidenceQuote ? <p className="mt-1 text-slate-300">الدليل: «{String(c.evidenceQuote)}»{c.evidenceLocation && details ? ` (${c.evidenceLocation})` : ''}</p> : <p className="mt-1 text-rose-300">لا يوجد اقتباس دليل.</p>}
                    {details ? <div className="mt-1 font-mono text-[11px] text-slate-600" dir="ltr">prov {String(c.provenanceId).slice(0, 10)} · doc {c.rawDocumentId ? String(c.rawDocumentId).slice(0, 10) : '—'} · approved {c.approvedAt ? String(c.approvedAt).slice(0, 10) : '—'}</div> : null}
                  </div>
                ))}
              </div>
            </CanvasBlock>
          ) : null}

          {compat ? (
            <CanvasBlock title="تقييم التوافق">
              <div data-section="assistant-answer-compat" className="space-y-1.5 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <StatePill label={`النتيجة: ${compat.result}`} tone={compat.result === 'confirmed' ? 'emerald' : compat.result === 'incompatible' || compat.result === 'blocked' ? 'rose' : 'amber'} />
                  {compat.humanReviewRequired ? <StatePill label="يلزم مراجعة بشرية" tone="amber" /> : null}
                </div>
                {(compat.missingFacts as string[])?.length ? <div className="text-slate-400">حقائق غير محكومة: {(compat.missingFacts as string[]).join('، ')}</div> : null}
              </div>
            </CanvasBlock>
          ) : null}

          {(warnings.length || missing.length || evReqs.length || answer.recommendedHumanAction) ? (
            <CanvasBlock title="تحذيرات والإجراء المقترح">
              <div data-section="assistant-answer-warnings" className="space-y-2">
                {warnings.length ? <div className="flex flex-wrap gap-1.5">{warnings.map((w, i) => <StatePill key={i} label={w} tone="amber" />)}</div> : null}
                {missing.length ? <div className="flex flex-wrap items-center gap-2 text-xs"><span className="text-slate-400">حقول ناقصة:</span>{missing.map((m, i) => <StatePill key={i} label={m} tone="slate" />)}</div> : null}
                {evReqs.length ? <InlineStat value={evReqs.length} label="طلبات دليل مفتوحة" tone="amber" /> : null}
                {answer.legacyValuesPresent ? <div className="rounded-lg bg-slate-950/60 px-3 py-1.5 text-xs text-slate-400 ring-1 ring-slate-800">توجد قيم قديمة غير محكومة — لا تُعرض كإجابة.</div> : null}
                {answer.recommendedHumanAction ? <div className="rounded-lg bg-cyan-950/30 px-3 py-1.5 text-xs text-cyan-100 ring-1 ring-cyan-900/50">الإجراء البشري المقترح: {String(answer.recommendedHumanAction)}</div> : null}
              </div>
            </CanvasBlock>
          ) : null}
        </>
      )}
    </div>
  );
}

import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { CanvasBlock, CockpitEmpty, daman, ensureOk, InlineStat, StatePill, type StateTone } from './cockpit-shared';

// MKI-16N «البحث الدلالي المحكوم» — READ-ONLY governed semantic/hybrid retrieval that ASSISTS routing only. The final
// answer always comes from governed provenance (MKI-16L). SEMANTIC RETRIEVAL IS NOT A FACT SOURCE · FINAL ANSWERS
// REQUIRE GOVERNED PROVENANCE. There is NO Generate / Rebuild / Download / Delete / Approve / Publish / Apply /
// Add Product / business-action affordance anywhere.

type Row = Record<string, unknown>;
const CONF_TONE: Record<string, StateTone> = { verified: 'emerald', governed: 'cyan', limited: 'amber', unavailable: 'slate', blocked: 'rose' };
const QUICK = ['سعة البطارية', 'نوع الموصل', 'قدرة الشحن', 'المواصفات المؤكدة', 'مصدر البطارية'];

interface Props { profileId: string | null; deviceModelId: string | null }

export function SemanticSearchPanel({ profileId, deviceModelId }: Props) {
  const [query, setQuery] = useState('');
  const [details, setDetails] = useState(false);
  const [res, setRes] = useState<Row | null>(null);
  const [health, setHealth] = useState<Row | null>(null);
  const [error, setError] = useState<string | null>(null);

  const search = useMutation({
    mutationFn: async (q: string): Promise<Row> => {
      if (!q.trim()) throw new Error('أدخل استعلامًا');
      return ensureOk<Row>(await daman().mobileKnowledgeAnswerKnowledgeQuestionWithRetrieval({ query: q, profileId, deviceModelId, mode: 'hybrid', details }));
    },
    onSuccess: (r) => { setRes(r); setError(null); },
    onError: (e) => { setError((e as Error).message); setRes(null); },
  });
  const loadHealth = useMutation({
    mutationFn: async (): Promise<Row> => ensureOk<{ health: Row }>(await daman().mobileKnowledgeGetSemanticSearchHealth()).health,
    onSuccess: (h) => setHealth(h),
    onError: (e) => setError((e as Error).message),
  });

  const retrieval = res?.retrieval as Row | undefined;
  const answer = res?.answer as Row | undefined;
  const top = (retrieval?.topResults as Row[]) ?? [];
  const warnings = (retrieval?.warnings as string[]) ?? [];

  return (
    <div data-section="semantic-search-root" className="space-y-3">
      <CanvasBlock title="البحث الدلالي المحكوم (عرض فقط)" tone="cyan"
        hint="بحث دلالي/هجين فوق المتجهات المحكومة الموجودة — يساعد في التوجيه فقط؛ الإجابة النهائية من الأصل المحكوم (MKI-16L)."
        actions={<button type="button" onClick={() => loadHealth.mutate()} disabled={loadHealth.isPending} className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-bold text-slate-200 hover:bg-slate-800 disabled:opacity-50">صحة البحث</button>}>
        <div data-section="semantic-search-banner" className="rounded-xl bg-slate-950/70 px-3 py-2 text-xs font-black leading-5 text-cyan-100 ring-1 ring-cyan-800/50">
          SEMANTIC RETRIEVAL IS NOT A FACT SOURCE · FINAL ANSWERS REQUIRE GOVERNED PROVENANCE
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <input value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') search.mutate(query); }}
            placeholder="اكتب سؤالك عن الجهاز…" dir="rtl" className="min-w-[16rem] flex-1 rounded-lg bg-slate-950/70 px-3 py-1.5 text-sm text-slate-100 ring-1 ring-slate-800 placeholder:text-slate-600" />
          <button type="button" onClick={() => search.mutate(query)} disabled={search.isPending || !profileId} className="rounded-lg bg-cyan-950/70 px-3 py-1.5 text-xs font-black text-cyan-100 ring-1 ring-cyan-700/60 disabled:opacity-40">{search.isPending ? 'جارٍ…' : 'ابحث'}</button>
          <label className="flex items-center gap-1.5 text-xs text-slate-400"><input type="checkbox" checked={details} onChange={(e) => setDetails(e.target.checked)} /> تفاصيل</label>
        </div>
        <nav data-section="semantic-search-quick" className="mt-2 flex flex-wrap gap-1.5">
          {QUICK.map((q) => (
            <button key={q} type="button" disabled={!profileId} onClick={() => { setQuery(q); search.mutate(q); }} className="rounded-xl bg-slate-900 px-3 py-1 text-xs font-bold text-slate-300 hover:bg-slate-800 disabled:opacity-40">{q}</button>
          ))}
        </nav>
        {!profileId ? <div className="mt-2 text-xs text-slate-500">اختر جهازًا أولًا.</div> : null}
        {error ? <div className="mt-2 rounded-xl bg-rose-950/50 px-3 py-2 text-sm text-rose-200 ring-1 ring-rose-800/60">{error}</div> : null}
      </CanvasBlock>

      {health ? (
        <CanvasBlock title="صحة البحث الدلالي">
          <div data-section="semantic-search-health" className="flex flex-wrap gap-3">
            <InlineStat value={Number(health.embeddingRows)} label="متجهات" />
            <InlineStat value={Number(health.validRows)} label="صالحة" tone="emerald" />
            <InlineStat value={Number(health.staleRows)} label="متقادمة" tone={Number(health.staleRows) ? 'amber' : 'slate'} />
            <InlineStat value={Number(health.orphanRows)} label="يتيمة" tone={Number(health.orphanRows) ? 'rose' : 'slate'} />
            <InlineStat value={Number(health.corruptRows)} label="تالفة" tone={Number(health.corruptRows) ? 'rose' : 'slate'} />
            <StatePill label={`سجل الاستعلام: ${health.queryHistoryPersisted ? 'محفوظ' : 'غير محفوظ'}`} tone="slate" />
          </div>
        </CanvasBlock>
      ) : null}

      {res == null ? (
        <CockpitEmpty title="لا نتائج بعد" hint="اكتب سؤالًا أو اختر استعلامًا سريعًا." />
      ) : (
        <>
          <CanvasBlock title="الاسترجاع (توجيه فقط)">
            <div data-section="semantic-search-retrieval" className="space-y-2 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <StatePill label={`الوضع: ${retrieval?.effectiveMode}`} tone="violet" />
                {retrieval?.fallbackUsed ? <StatePill label="fallback: lexical" tone="amber" /> : null}
                {(res.intent as Row) ? <StatePill label={`النية: ${(res.intent as Row).questionType}`} tone="cyan" /> : null}
              </div>
              {top.length ? top.map((t, i) => (
                <div key={i} className="flex flex-wrap items-center gap-2 rounded-lg bg-slate-950/60 px-3 py-1.5 ring-1 ring-slate-800">
                  <StatePill label={String(t.entityKind)} tone="slate" />
                  <span className="font-mono text-[11px] text-slate-500">score {String(t.hybridScore)}</span>
                  <StatePill label={t.answerEligible ? 'مؤهَّل للإجابة' : 'مرشح فقط'} tone={t.answerEligible ? 'emerald' : 'amber'} />
                </div>
              )) : <div className="text-slate-500">لا نتائج استرجاع.</div>}
              {warnings.length ? <div className="flex flex-wrap gap-1.5">{warnings.map((w, i) => <StatePill key={i} label={w} tone="amber" />)}</div> : null}
            </div>
          </CanvasBlock>

          {answer ? (
            <CanvasBlock title="الإجابة المحكومة (MKI-16L)">
              <div data-section="semantic-search-answer" className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <StatePill label={`الثقة: ${answer.confidence}`} tone={CONF_TONE[String(answer.confidence)] ?? 'slate'} />
                  <StatePill label={String(answer.answerType)} tone="slate" />
                  {answer.found ? <StatePill label="موجودة" tone="emerald" /> : <StatePill label="غير موجودة" tone="amber" />}
                </div>
                <p data-section="semantic-search-answer-text" className="text-sm leading-6 text-slate-100" dir="rtl">{String(answer.answerText || '—')}</p>
                {(answer.citations as Row[])?.length ? (
                  <div className="rounded-lg bg-slate-950/60 px-3 py-2 text-xs text-slate-300">
                    المصدر: {String((answer.citations as Row[])[0].sourceName)} ({String((answer.citations as Row[])[0].sourceTier)}) — الدليل من الأصل المحكوم، لا من المتجه.
                  </div>
                ) : null}
              </div>
            </CanvasBlock>
          ) : null}
        </>
      )}
    </div>
  );
}

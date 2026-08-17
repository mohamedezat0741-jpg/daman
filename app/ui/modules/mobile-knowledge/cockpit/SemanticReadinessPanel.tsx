import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { CanvasBlock, CockpitEmpty, daman, ensureOk, InlineStat, StatePill, type StateTone } from './cockpit-shared';

// MKI-16M_PREVIEW «جاهزية البحث الدلالي» — a READ-ONLY readiness/preview surface for governed semantic search &
// embeddings. PREVIEW ONLY · NO EMBEDDINGS GENERATED · NO MODEL DOWNLOAD · NO DATABASE WRITE. There is NO Download /
// Pull Model / Generate / Rebuild / Delete / Start Batch / Approve Model / Execute Vector Search affordance anywhere.

type Row = Record<string, unknown>;

export function SemanticReadinessPanel() {
  const [readiness, setReadiness] = useState<Row | null>(null);
  const [entities, setEntities] = useState<Row[] | null>(null);
  const [gen, setGen] = useState<Row | null>(null);
  const [sim, setSim] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useMutation({
    mutationFn: async (): Promise<{ readiness: Row; entities: Row[]; gen: Row }> => {
      const r = ensureOk<{ readiness: Row }>(await daman().mobileKnowledgeGetSemanticSearchReadiness());
      const e = ensureOk<{ entities: Row[] }>(await daman().mobileKnowledgeListEmbeddableKnowledgeEntities({}));
      const g = ensureOk<{ preview: Row }>(await daman().mobileKnowledgePreviewEmbeddingGeneration({}));
      return { readiness: r.readiness, entities: e.entities, gen: g.preview };
    },
    onSuccess: (d) => { setReadiness(d.readiness); setEntities(d.entities); setGen(d.gen); setError(null); },
    onError: (err) => { setError((err as Error).message); },
  });
  const simulate = useMutation({
    mutationFn: async (): Promise<Row[]> => ensureOk<{ results: Row[] }>(await daman().mobileKnowledgeSimulateSemanticKnowledgeSearch({ query: 'سعة البطارية USB-C', mode: 'hybrid' })).results,
    onSuccess: (r) => setSim(r),
    onError: (err) => setError((err as Error).message),
  });

  return (
    <div data-section="semantic-readiness-root" className="space-y-3">
      <CanvasBlock title="جاهزية البحث الدلالي (عرض فقط)" tone="violet"
        hint="تدقيق جاهزية البحث الدلالي والـEmbeddings المحكومة: النموذج، أهلية الجسم المعرفي، المعاينة، محاكاة البحث — دون أي توليد أو تنزيل أو كتابة."
        actions={<button type="button" onClick={() => load.mutate()} disabled={load.isPending} className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-bold text-slate-200 hover:bg-slate-800 disabled:opacity-50">{load.isPending ? 'جارٍ…' : 'فحص الجاهزية'}</button>}>
        <div data-section="semantic-readiness-banner" className="rounded-xl bg-rose-950/40 px-3 py-2 text-xs font-black leading-5 text-rose-100 ring-1 ring-rose-800/50">
          PREVIEW ONLY · NO EMBEDDINGS GENERATED · NO MODEL DOWNLOAD · NO DATABASE WRITE
        </div>
        {error ? <div className="mt-2 rounded-xl bg-rose-950/50 px-3 py-2 text-sm text-rose-200 ring-1 ring-rose-800/60">{error}</div> : null}
      </CanvasBlock>

      {readiness == null ? (
        <CockpitEmpty title="لم تُفحص الجاهزية" hint="اضغط فحص الجاهزية." />
      ) : (
        <>
          <CanvasBlock title="النموذج المحلي (تحقّق الطيّار)">
            <div data-section="semantic-readiness-model" className="flex flex-wrap items-center gap-2 text-xs">
              <StatePill label={`النموذج: ${readiness.model}`} tone="violet" />
              <StatePill label={String(readiness.modelOutcome)} tone={readiness.modelAvailable ? 'emerald' : 'rose'} />
              <StatePill label={readiness.modelAvailable ? 'مكتشَف محليًا' : 'غير متوفّر'} tone={readiness.modelAvailable ? 'emerald' : 'slate'} />
              {readiness.modelDimension ? <StatePill label={`البعد: ${readiness.modelDimension}`} tone="cyan" /> : null}
              {readiness.modelDigestShort ? <span className="font-mono text-[11px] text-slate-500" dir="ltr">digest {String(readiness.modelDigestShort)}</span> : null}
              <StatePill label={readiness.disposablePilotApproved ? 'طيّار disposable: ناجح' : 'طيّار: لا'} tone={readiness.disposablePilotApproved ? 'emerald' : 'slate'} />
              <StatePill label={`إنتاج: ${readiness.productionGenerationApproved ? 'معتمَد' : 'غير معتمَد'}`} tone={readiness.productionGenerationApproved ? 'emerald' : 'amber'} />
              <StatePill label={`متجهات SQLite: ${readiness.vectorSimilarityInSqlite ? 'نعم' : 'لا (بالذاكرة)'}`} tone="slate" />
            </div>
          </CanvasBlock>

          <CanvasBlock title="أهلية الجسم المعرفي">
            <div data-section="semantic-readiness-corpus" className="flex flex-wrap gap-3">
              {Object.entries((readiness.counts as Record<string, { total: number; eligible: number }>) ?? {}).map(([k, v]) => (
                <InlineStat key={k} value={`${v.eligible}/${v.total}`} label={k} tone="cyan" />
              ))}
              <InlineStat value={Number(readiness.expectedEmbeddingRows)} label="صفوف متوقعة" tone="violet" />
              <InlineStat value={Number(readiness.existingEmbeddingRows)} label="متجهات حالية" tone={Number(readiness.existingEmbeddingRows) ? 'amber' : 'slate'} />
            </div>
            <div className="mt-2 flex flex-wrap gap-2 text-xs">
              <StatePill label={`قرار المخطط: ${readiness.chunkSchemaDecision}`} tone="slate" />
              <StatePill label={readiness.migrationRequiredNow ? 'يلزم Migration' : 'لا Migration الآن'} tone={readiness.migrationRequiredNow ? 'rose' : 'emerald'} />
            </div>
          </CanvasBlock>

          {entities && entities.length ? (
            <CanvasBlock title="الكيانات القابلة للتضمين">
              <div data-section="semantic-readiness-entities" className="space-y-1.5">
                {entities.map((e, i) => (
                  <div key={i} className="flex flex-wrap items-center gap-2 rounded-xl bg-slate-950/60 px-3 py-2 text-xs ring-1 ring-slate-800">
                    <StatePill label={String(e.entityKind)} tone="slate" />
                    <span className="font-mono text-[11px] text-slate-500" dir="ltr">{String(e.entityId).slice(0, 10)}</span>
                    <StatePill label={e.eligible ? 'مؤهَّل' : 'محجوب'} tone={e.eligible ? 'emerald' : 'rose'} />
                    {e.candidateOnly ? <StatePill label="مرشح فقط" tone="amber" /> : null}
                    {(e.warnings as string[])?.map((w, j) => <StatePill key={j} label={w} tone="amber" />)}
                    {(e.blockers as string[])?.map((b, j) => <StatePill key={j} label={b} tone="rose" />)}
                  </div>
                ))}
              </div>
            </CanvasBlock>
          ) : null}

          {gen ? (
            <CanvasBlock title="معاينة التوليد (لن يُنفَّذ)">
              <div data-section="semantic-readiness-generation" className="space-y-2 text-xs">
                <div className="flex flex-wrap gap-3">
                  <InlineStat value={Number(gen.eligibleEntities)} label="كيانات مؤهَّلة" tone="emerald" />
                  <InlineStat value={Number(gen.chunks)} label="مقاطع" tone="cyan" />
                  <InlineStat value={Number(gen.expectedEmbeddingRows)} label="صفوف متوقعة" tone="violet" />
                </div>
                <div className="rounded-lg bg-slate-950/60 px-3 py-2 font-mono text-[11px] text-slate-400" dir="ltr">expectedWrites: {JSON.stringify(gen.expectedWrites)}</div>
                <div className="flex flex-wrap gap-2">
                  <StatePill label={`writesPerformed: false`} tone="emerald" />
                  <StatePill label="approvalRequired" tone="amber" />
                  {(gen.blockers as string[])?.map((b, i) => <StatePill key={i} label={b} tone="rose" />)}
                </div>
              </div>
            </CanvasBlock>
          ) : null}

          <CanvasBlock title="محاكاة البحث الدلالي" actions={<button type="button" onClick={() => simulate.mutate()} disabled={simulate.isPending} className="rounded-lg bg-slate-900 px-2.5 py-1 text-xs font-bold text-slate-200 hover:bg-slate-800 disabled:opacity-50">محاكاة (بلا توليد)</button>}>
            <div data-section="semantic-readiness-simulation" className="space-y-1.5 text-xs">
              <div className="rounded-lg bg-slate-950/60 px-3 py-1.5 text-slate-400">الاسترجاع الدلالي مرشِّح فقط — لا يتحول إلى إجابة إلا بعد التحقق المحكوم (MKI-16L).</div>
              {sim == null ? <div className="text-slate-500">اضغط محاكاة لعرض ترتيب تجريبي (متجهات صناعية).</div> : sim.map((r, i) => (
                <div key={i} className="flex flex-wrap items-center gap-2 rounded-xl bg-slate-950/60 px-3 py-2 ring-1 ring-slate-800">
                  <StatePill label={String(r.entityKind)} tone="slate" />
                  <span className="font-mono text-[11px] text-slate-500">hyb {String(r.hybridScore)}</span>
                  <StatePill label={r.answerEligible ? 'قابل للإجابة (بعد التحقق)' : 'مرشح فقط'} tone={r.answerEligible ? 'cyan' : 'amber'} />
                  <span className="truncate text-slate-400" dir="auto">{String(r.textSnippet)}</span>
                </div>
              ))}
            </div>
          </CanvasBlock>

          <div data-section="semantic-readiness-stop" className="rounded-xl bg-violet-950/30 px-3 py-2 text-xs font-black text-violet-100 ring-1 ring-violet-800/50">
            READY_FOR_MKI16M_R2_DEV_DB_EMBEDDING_GENERATION_APPROVAL — تحقّق الطيّار على DB مؤقتة اكتمل؛ Dev DB embeddings=0 · إنتاج غير معتمَد. يلزم اعتماد صريح لتوليد Dev DB.
          </div>
        </>
      )}
    </div>
  );
}

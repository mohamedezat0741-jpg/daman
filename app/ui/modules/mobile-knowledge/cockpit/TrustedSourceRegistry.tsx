import { useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { formatDateTime } from '../../common/ModuleShell';
import { DetailsDrawer } from '../workspace/workspace-shared';
import {
  CanvasBlock, CockpitEmpty, CockpitError, daman, ensureOk, GhostButton, ListRow, PrimaryButton, StatePill, type StateTone,
} from './cockpit-shared';

// MKI-16A «سجل المصادر الموثوقة»: the third segment of الموردون والقوالب. Sources have NO delete anywhere —
// lifecycle is create / edit metadata / activate / deactivate only. From a source's drawer the user can start an
// acquisition job and capture an IMMUTABLE raw document (manual paste or a LOCAL text file read via FileReader —
// no upload, no network, no directory scan). Purge here is evaluate + mark-purgeable ONLY. Every action is
// click-gated inside a mutation and lands in the append-only knowledge audit trail with the session actor.

interface TrustedSource {
  id: string; sourceName: string; sourceKind: string; trustTier: 'T0' | 'T1' | 'T2' | 'T3';
  baseDomain: string | null; licenseNote: string | null; isActive: number | boolean; notes: string | null; updatedAt: string;
}
interface AcquisitionJob { id: string; sourceId: string; targetKind: string; targetRef: string; mode: string; status: string; error: string | null; updatedAt: string }
interface RawDocumentMeta { id: string; jobId: string; contentSha256: string; charCount: number; language: string | null; region: string | null; retrievedAt: string; retentionState: string; sourceTitle: string | null; captureMode: string }

const TIER_AR: Record<string, { label: string; tone: StateTone }> = {
  T0: { label: 'T0 — مصنّع رسمي', tone: 'emerald' },
  T1: { label: 'T1 — قاعدة صناعية', tone: 'cyan' },
  T2: { label: 'T2 — مورد/موزع', tone: 'amber' },
  T3: { label: 'T3 — مجتمعي/يدوي', tone: 'slate' },
};
const KIND_AR: Record<string, string> = {
  official_vendor: 'مصنّع رسمي', industry_db: 'قاعدة بيانات صناعية', regulator: 'جهة تنظيمية',
  retailer: 'موزع/تجزئة', community: 'مجتمعي', manual_expert: 'خبير يدوي',
};
const JOB_STATUS_AR: Record<string, { label: string; tone: StateTone }> = {
  draft: { label: 'مسودة', tone: 'slate' }, captured: { label: 'التُقط مستند', tone: 'cyan' },
  extracting: { label: 'جارٍ الاستخراج', tone: 'amber' }, extracted: { label: 'استُخرج', tone: 'violet' },
  in_review: { label: 'قيد المراجعة', tone: 'amber' }, closed: { label: 'مغلقة', tone: 'emerald' }, failed: { label: 'فشلت', tone: 'rose' },
};

export function TrustedSourceRegistry({ onOpenExtraction }: { onOpenExtraction?: (documentId: string) => void }) {
  const [sources, setSources] = useState<TrustedSource[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [selected, setSelected] = useState<TrustedSource | null>(null);
  const [selectedJobs, setSelectedJobs] = useState<AcquisitionJob[] | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const fail = (e: unknown) => setError((e as Error).message);

  // create form
  const [fName, setFName] = useState('');
  const [fKind, setFKind] = useState('official_vendor');
  const [fTier, setFTier] = useState('T0');
  const [fDomain, setFDomain] = useState('');
  const [fLicense, setFLicense] = useState('');

  const refresh = useMutation({
    mutationFn: async (): Promise<TrustedSource[]> => (ensureOk<{ sources: TrustedSource[] }>(await daman().mobileKnowledgeListTrustedSources({ includeInactive: true }))).sources,
    onSuccess: (d) => { setSources(d); setError(null); }, onError: fail,
  });
  const createSource = useMutation({
    mutationFn: async (): Promise<{ id: string }> => ensureOk<{ id: string }>(await daman().mobileKnowledgeCreateTrustedSource({
      sourceName: fName, sourceKind: fKind, trustTier: fTier, baseDomain: fDomain || undefined, licenseNote: fLicense || undefined,
    })),
    onSuccess: () => { setCreateOpen(false); setFName(''); setFDomain(''); setFLicense(''); setStatus('أُنشئ المصدر.'); refresh.mutate(); }, onError: fail,
  });
  const setActive = useMutation({
    mutationFn: async (v: { id: string; isActive: boolean }): Promise<unknown> => ensureOk(await daman().mobileKnowledgeSetTrustedSourceActive(v)),
    onSuccess: () => { setStatus('تم تحديث حالة المصدر.'); setSelected(null); refresh.mutate(); }, onError: fail,
  });
  const loadJobs = useMutation({
    mutationFn: async (sourceId: string): Promise<AcquisitionJob[]> => (ensureOk<{ jobs: AcquisitionJob[] }>(await daman().mobileKnowledgeListAcquisitionJobs({ sourceId, limit: 20 }))).jobs,
    onSuccess: setSelectedJobs, onError: fail,
  });
  const openSource = (s: TrustedSource) => { setSelected(s); setSelectedJobs(null); loadJobs.mutate(s.id); };

  return (
    <div className="space-y-4">
      <CanvasBlock
        title="سجل المصادر الموثوقة"
        hint="المصدر هو الدليل: كل مستند معرفة يلتصق بمصدر مسجّل بطبقة ثقة. المصادر لا تُحذف أبدًا — توقف فقط."
        tone="cyan"
        actions={
          <>
            <GhostButton label={createOpen ? 'إغلاق النموذج' : 'إضافة مصدر'} tone="cyan" onClick={() => setCreateOpen((v) => !v)} />
            <GhostButton label={refresh.isPending ? '…' : 'تحميل المصادر'} onClick={() => refresh.mutate()} disabled={refresh.isPending} />
          </>
        }
      >
        {error ? <div className="mb-3"><CockpitError message={error} /></div> : null}
        {status ? <div className="mb-3 rounded-2xl bg-emerald-950/40 px-4 py-3 text-sm text-emerald-100 ring-1 ring-emerald-800/60">{status}</div> : null}

        {createOpen ? (
          <div className="mb-4 grid gap-3 rounded-2xl bg-slate-950/60 p-4 ring-1 ring-slate-800/70 sm:grid-cols-2 xl:grid-cols-3">
            <label className="text-sm text-slate-300">اسم المصدر
              <input value={fName} onChange={(e) => setFName(e.target.value)} className="mt-1.5 w-full rounded-xl bg-slate-900 px-3 py-2.5 text-sm text-slate-100 ring-1 ring-slate-700" />
            </label>
            <label className="text-sm text-slate-300">النوع
              <select value={fKind} onChange={(e) => setFKind(e.target.value)} className="mt-1.5 w-full rounded-xl bg-slate-900 px-3 py-2.5 text-sm text-slate-100 ring-1 ring-slate-700">
                {Object.entries(KIND_AR).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>
            <label className="text-sm text-slate-300">طبقة الثقة
              <select value={fTier} onChange={(e) => setFTier(e.target.value)} className="mt-1.5 w-full rounded-xl bg-slate-900 px-3 py-2.5 text-sm text-slate-100 ring-1 ring-slate-700">
                {(['T0', 'T1', 'T2', 'T3'] as const).map((t) => <option key={t} value={t}>{TIER_AR[t].label}</option>)}
              </select>
            </label>
            <label className="text-sm text-slate-300">النطاق (اختياري — للمصادر اليدوية اتركه فارغًا)
              <input value={fDomain} onChange={(e) => setFDomain(e.target.value)} dir="ltr" placeholder="example.com" className="mt-1.5 w-full rounded-xl bg-slate-900 px-3 py-2.5 text-sm text-slate-100 ring-1 ring-slate-700" />
            </label>
            <label className="text-sm text-slate-300 xl:col-span-2">ملاحظة الترخيص
              <input value={fLicense} onChange={(e) => setFLicense(e.target.value)} className="mt-1.5 w-full rounded-xl bg-slate-900 px-3 py-2.5 text-sm text-slate-100 ring-1 ring-slate-700" />
            </label>
            <div className="flex items-end"><PrimaryButton label="إنشاء المصدر" onClick={() => createSource.mutate()} busy={createSource.isPending} disabled={!fName.trim()} /></div>
          </div>
        ) : null}

        {!sources ? (
          <CockpitEmpty title="السجل غير محمّل" hint="اضغط «تحميل المصادر» — لا يتم أي تحميل تلقائي." />
        ) : sources.length === 0 ? (
          <CockpitEmpty title="لا مصادر مسجلة" hint="أضف أول مصدر موثوق (المصنّع الرسمي عادة T0)." />
        ) : (
          <div className="space-y-1.5">
            {sources.map((s) => {
              const tier = TIER_AR[s.trustTier] ?? TIER_AR.T3;
              return (
                <ListRow key={s.id} onClick={() => openSource(s)}>
                  <StatePill label={tier.label} tone={tier.tone} />
                  <div className="min-w-0 flex-1">
                    <div className="text-base font-black text-slate-100">{s.sourceName}</div>
                    <div className="mt-0.5 text-sm text-slate-400">{KIND_AR[s.sourceKind] ?? s.sourceKind}{s.baseDomain ? <> · <span dir="ltr">{s.baseDomain}</span></> : null}</div>
                  </div>
                  <StatePill label={Number(s.isActive) === 1 ? 'نشط' : 'موقوف'} tone={Number(s.isActive) === 1 ? 'emerald' : 'slate'} />
                  <span className="text-sm font-bold text-cyan-300">فتح ←</span>
                </ListRow>
              );
            })}
          </div>
        )}
      </CanvasBlock>

      <DetailsDrawer open={selected != null} title={selected ? `المصدر: ${selected.sourceName}` : ''} onClose={() => setSelected(null)}>
        {selected ? (
          <SourceDrawer source={selected} jobs={selectedJobs} jobsLoading={loadJobs.isPending}
            onJobsChanged={() => loadJobs.mutate(selected.id)}
            onOpenExtraction={onOpenExtraction}
            onToggleActive={() => setActive.mutate({ id: selected.id, isActive: Number(selected.isActive) !== 1 })} />
        ) : null}
      </DetailsDrawer>
    </div>
  );
}

// drawer: LOCAL tabs (نظرة عامة / مهمة جديدة / المهام / المستندات) — clear separation between creating a job
// (a short target LABEL) and capturing a document (the actual content). Local tab state only; the cockpit's
// global navigation is untouched.
type DrawerTab = 'overview' | 'new_job' | 'jobs' | 'documents';
const DRAWER_TABS: ReadonlyArray<readonly [DrawerTab, string]> = [
  ['overview', 'نظرة عامة'], ['new_job', 'مهمة جديدة'], ['jobs', 'المهام'], ['documents', 'المستندات'],
];
const MAX_TARGET_CHARS = 160; // mirrors MAX_TARGET_REF_CHARS in the acquisition service
const normalizeTarget = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();

function SourceDrawer({ source, jobs, jobsLoading, onJobsChanged, onToggleActive, onOpenExtraction }: {
  source: TrustedSource; jobs: AcquisitionJob[] | null; jobsLoading: boolean;
  onJobsChanged: () => void; onToggleActive: () => void;
  onOpenExtraction?: (documentId: string) => void;
}) {
  const [tab, setTab] = useState<DrawerTab>('overview');
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error' | 'warn'; text: string } | null>(null);
  const [targetRef, setTargetRef] = useState('');
  const [mode, setMode] = useState<'manual_paste' | 'local_file'>('manual_paste');
  const [dupAcknowledged, setDupAcknowledged] = useState(false);
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [pasteText, setPasteText] = useState('');
  const [docMeta, setDocMeta] = useState({ sourceRef: '', sourceTitle: '', language: '', region: '' });
  const [jobDocs, setJobDocs] = useState<RawDocumentMeta[] | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const ok = (text: string) => setMsg({ tone: 'ok', text });
  const fail = (e: unknown) => setMsg({ tone: 'error', text: (e as Error).message });

  // target is a single-line bounded label — line breaks are stripped on input, never sent
  const onTargetChange = (v: string) => { setTargetRef(v.replace(/[\r\n]+/g, ' ').slice(0, MAX_TARGET_CHARS)); setDupAcknowledged(false); };
  // duplicate OPEN job warning: same source + same normalized target in draft/captured
  const duplicateOpenJob = (jobs ?? []).find((j) => ['draft', 'captured'].includes(j.status) && normalizeTarget(j.targetRef) === normalizeTarget(targetRef) && normalizeTarget(targetRef) !== '');
  const activeJob = (jobs ?? []).find((j) => j.id === activeJobId) ?? null;

  const createJob = useMutation({
    mutationFn: async (): Promise<{ id: string }> => ensureOk<{ id: string }>(await daman().mobileKnowledgeCreateAcquisitionJob({
      sourceId: source.id, targetKind: 'device_model', targetRef: targetRef.trim(), mode,
    })),
    onSuccess: (d) => {
      setActiveJobId(d.id); setDupAcknowledged(false); setJobDocs(null);
      ok('أُنشئت المهمة وحُددت كمهمة حالية — التقط المستند من تبويب «المستندات».');
      onJobsChanged(); setTab('documents');
    },
    onError: fail,
  });
  const requestCreateJob = () => {
    if (duplicateOpenJob && !dupAcknowledged) {
      setDupAcknowledged(true);
      setMsg({ tone: 'warn', text: `توجد مهمة مفتوحة بنفس المصدر والهدف («${duplicateOpenJob.targetRef}»). اضغط «تأكيد الإنشاء رغم ذلك» أو افتح المهمة القائمة من تبويب «المهام».` });
      return;
    }
    createJob.mutate();
  };
  const capture = useMutation({
    mutationFn: async (contentText: string): Promise<{ documentId: string; duplicate: boolean; contentSha256: string }> => {
      if (!activeJobId) throw new Error('أنشئ مهمة اكتساب أولًا.');
      return ensureOk(await daman().mobileKnowledgeCaptureAcquisitionDocument({
        jobId: activeJobId, contentText,
        sourceRef: docMeta.sourceRef || undefined, sourceTitle: docMeta.sourceTitle || undefined,
        language: docMeta.language || undefined, region: docMeta.region || undefined,
      }));
    },
    onSuccess: (d) => { ok(d.duplicate ? `المستند مكرر — نفس البصمة موجودة (${d.contentSha256.slice(0, 12)}…).` : `التُقط المستند الخالد (${d.contentSha256.slice(0, 12)}…).`); setPasteText(''); onJobsChanged(); loadDocs.mutate(activeJobId!); },
    onError: fail,
  });
  const loadDocs = useMutation({
    mutationFn: async (jobId: string): Promise<RawDocumentMeta[]> => (ensureOk<{ documents: RawDocumentMeta[] }>(await daman().mobileKnowledgeGetAcquisitionJob({ id: jobId }))).documents,
    onSuccess: setJobDocs, onError: fail,
  });
  const purgeEval = useMutation({
    mutationFn: async (documentId: string): Promise<{ eligible: boolean; reasons: string[]; retentionDays: number }> => ensureOk(await daman().mobileKnowledgeEvaluateDocumentPurge({ documentId })),
    onSuccess: (d) => ok(d.eligible ? 'المستند مؤهل للتعليم بقابلية التنظيف.' : `غير مؤهل: ${d.reasons.join('، ')} (فترة الاحتفاظ ${d.retentionDays} يومًا)`),
    onError: fail,
  });
  const markPurgeable = useMutation({
    mutationFn: async (documentId: string): Promise<{ marked: boolean; reasons: string[] }> => ensureOk(await daman().mobileKnowledgeMarkDocumentPurgeable({ documentId, approve: true })),
    onSuccess: (d) => { ok(d.marked ? 'عُلّم المستند purgeable — الحذف الفعلي خارج نطاق هذه المرحلة.' : `لم يُعلَّم: ${d.reasons.join('، ')}`); if (activeJobId) loadDocs.mutate(activeJobId); },
    onError: fail,
  });

  const readLocalFile = (f: File) => {
    const reader = new FileReader();
    reader.onload = () => capture.mutate(String(reader.result ?? ''));
    reader.onerror = () => setMsg({ tone: 'error', text: 'تعذّرت قراءة الملف محليًا.' });
    reader.readAsText(f);
  };

  return (
    <div className="space-y-4 text-sm">
      {/* local drawer tabs — the cockpit's global navigation is untouched */}
      <div data-section="source-drawer-tabs" className="flex flex-wrap gap-1 rounded-2xl bg-slate-950/70 p-1 ring-1 ring-slate-800">
        {DRAWER_TABS.map(([k, label]) => (
          <button key={k} type="button" onClick={() => setTab(k)}
            className={`rounded-xl px-4 py-2 text-xs font-black ${tab === k ? 'bg-cyan-950/80 text-cyan-100' : 'text-slate-400 hover:text-slate-200'}`}>
            {label}{k === 'documents' && activeJob ? ' •' : ''}
          </button>
        ))}
      </div>

      {msg ? <div className={`rounded-xl px-3 py-2.5 text-sm ring-1 ${msg.tone === 'ok' ? 'bg-emerald-950/40 text-emerald-100 ring-emerald-800/60' : msg.tone === 'warn' ? 'bg-amber-950/40 text-amber-100 ring-amber-800/60' : 'bg-rose-950/40 text-rose-100 ring-rose-800/60'}`}>{msg.text}</div> : null}

      {/* ── نظرة عامة ── */}
      {tab === 'overview' ? (
        <section className="space-y-2 text-slate-300">
          <div>طبقة الثقة: <StatePill label={(TIER_AR[source.trustTier] ?? TIER_AR.T3).label} tone={(TIER_AR[source.trustTier] ?? TIER_AR.T3).tone} /></div>
          <div>النوع: {KIND_AR[source.sourceKind] ?? source.sourceKind}</div>
          {source.baseDomain ? <div>النطاق: <span dir="ltr" className="font-mono text-xs" style={{ overflowWrap: 'anywhere' }}>{source.baseDomain}</span></div> : null}
          <div>الترخيص: {source.licenseNote ?? '—'} · آخر تحديث: {formatDateTime(source.updatedAt)}</div>
          <div>المهام: {jobs ? jobs.length : '…'} · المفتوحة: {(jobs ?? []).filter((j) => ['draft', 'captured'].includes(j.status)).length}</div>
          <button type="button" onClick={onToggleActive} className={`mt-2 rounded-xl px-4 py-2 text-sm font-bold ${Number(source.isActive) === 1 ? 'bg-slate-900 text-rose-300 hover:bg-rose-950/40' : 'bg-emerald-900/50 text-emerald-100 hover:bg-emerald-900/70'}`}>
            {Number(source.isActive) === 1 ? 'إيقاف المصدر (لا حذف — الدليل يبقى)' : 'إعادة تفعيل المصدر'}
          </button>
        </section>
      ) : null}

      {/* ── مهمة جديدة ── */}
      {tab === 'new_job' ? (
        <section data-section="new-job-form" className="rounded-2xl bg-slate-950/60 p-4 ring-1 ring-slate-800/70">
          <h5 className="text-sm font-black text-slate-200">مهمة اكتساب جديدة</h5>
          <label className="mt-3 block text-xs font-bold text-slate-300">الجهاز أو موضوع المهمة
            <input
              value={targetRef}
              onChange={(e) => onTargetChange(e.target.value)}
              maxLength={MAX_TARGET_CHARS}
              placeholder="مثال: Samsung Galaxy A15"
              dir="auto"
              className="mt-1.5 w-full rounded-xl bg-slate-900 px-3 py-2.5 text-sm text-slate-100 ring-1 ring-slate-700"
            />
          </label>
          <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500">
            <span>اكتب اسم الجهاز أو موضوع البحث، وليس نص المستند.</span>
            <span dir="ltr">{targetRef.length}/{MAX_TARGET_CHARS}</span>
          </div>
          <div className="mt-3 flex gap-2 text-xs">
            <button type="button" onClick={() => setMode('manual_paste')} className={`rounded-xl px-3 py-1.5 font-bold ${mode === 'manual_paste' ? 'bg-cyan-950/70 text-cyan-100' : 'bg-slate-900 text-slate-400'}`}>لصق نصي</button>
            <button type="button" onClick={() => setMode('local_file')} className={`rounded-xl px-3 py-1.5 font-bold ${mode === 'local_file' ? 'bg-cyan-950/70 text-cyan-100' : 'bg-slate-900 text-slate-400'}`}>ملف محلي</button>
          </div>
          {duplicateOpenJob && dupAcknowledged ? (
            <div data-section="duplicate-job-warning" className="mt-3 rounded-xl bg-amber-950/40 px-3 py-2.5 text-xs leading-6 text-amber-100 ring-1 ring-amber-800/60">
              توجد مهمة مفتوحة بنفس المصدر والهدف. يمكنك فتحها من تبويب «المهام» بدل إنشاء نسخة جديدة.
            </div>
          ) : null}
          <button type="button" onClick={requestCreateJob} disabled={createJob.isPending || !targetRef.trim() || Number(source.isActive) !== 1}
            className={`mt-3 rounded-xl px-4 py-2 text-sm font-black text-white disabled:opacity-40 ${duplicateOpenJob && dupAcknowledged ? 'bg-amber-700/90 hover:bg-amber-600' : 'bg-emerald-700/80 hover:bg-emerald-600'}`}>
            {createJob.isPending ? '…' : duplicateOpenJob && dupAcknowledged ? 'تأكيد الإنشاء رغم التحذير' : 'إنشاء المهمة'}
          </button>
        </section>
      ) : null}

      {/* ── المهام ── */}
      {tab === 'jobs' ? (
        <section>
          <h5 className="text-sm font-black text-slate-200">مهام هذا المصدر</h5>
          {jobsLoading ? <div className="mt-2 text-xs text-slate-500">جارٍ التحميل…</div> : null}
          {jobs && jobs.length === 0 ? <div className="mt-2 text-xs text-slate-500">لا مهام بعد — أنشئ واحدة من تبويب «مهمة جديدة».</div> : null}
          {jobs?.length ? (
            <ul className="mt-2 space-y-1.5">
              {jobs.map((j) => {
                const st = JOB_STATUS_AR[j.status] ?? { label: j.status, tone: 'slate' as StateTone };
                return (
                  <li key={j.id} className={`flex flex-wrap items-center gap-2 rounded-xl px-3 py-2 text-xs text-slate-300 ${j.id === activeJobId ? 'bg-cyan-950/40 ring-1 ring-cyan-800/60' : 'bg-slate-950/60'}`}>
                    <StatePill label={st.label} tone={st.tone} />
                    <span className="min-w-0 max-w-[220px] flex-1 truncate font-bold text-slate-200" dir="auto" style={{ overflowWrap: 'anywhere' }} title={j.targetRef}>{j.targetRef}</span>
                    <span className="ms-auto text-slate-500">{formatDateTime(j.updatedAt)}</span>
                    <button type="button" onClick={() => { setActiveJobId(j.id); setJobDocs(null); loadDocs.mutate(j.id); setTab('documents'); }} className="font-bold text-cyan-300 hover:text-cyan-200">فتح ←</button>
                  </li>
                );
              })}
            </ul>
          ) : null}
        </section>
      ) : null}

      {/* ── المستندات: التقاط + قائمة مستندات المهمة الحالية ── */}
      {tab === 'documents' ? (
        !activeJob ? (
          <div className="rounded-2xl bg-slate-950/50 px-4 py-8 text-center text-xs leading-6 text-slate-500 ring-1 ring-dashed ring-slate-700">
            لا مهمة حالية محددة — أنشئ مهمة من «مهمة جديدة» أو افتح واحدة من «المهام».
          </div>
        ) : (
          <section data-section="capture-current-job" className="space-y-3">
            <div className="rounded-2xl bg-cyan-950/30 px-4 py-3 ring-1 ring-cyan-800/50">
              <div className="text-xs text-slate-400">التقاط مستند للمهمة الحالية</div>
              <div className="mt-0.5 truncate text-sm font-black text-cyan-100" dir="auto" style={{ overflowWrap: 'anywhere' }} title={activeJob.targetRef}>{activeJob.targetRef}</div>
              <div className="mt-0.5 text-[11px] text-slate-500">هدف المهمة أعلاه مجرد اسم — نص المستند نفسه يوضع في حقل الالتقاط أدناه.</div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input value={docMeta.sourceTitle} onChange={(e) => setDocMeta({ ...docMeta, sourceTitle: e.target.value })} dir="auto" placeholder="عنوان المستند" className="rounded-xl bg-slate-900 px-3 py-2 text-xs text-slate-100 ring-1 ring-slate-700" />
              <input value={docMeta.sourceRef} onChange={(e) => setDocMeta({ ...docMeta, sourceRef: e.target.value })} dir="ltr" placeholder="مرجع/رابط نصي" className="rounded-xl bg-slate-900 px-3 py-2 text-xs text-slate-100 ring-1 ring-slate-700" />
              <input value={docMeta.language} onChange={(e) => setDocMeta({ ...docMeta, language: e.target.value })} dir="ltr" placeholder="اللغة (ar/en)" className="rounded-xl bg-slate-900 px-3 py-2 text-xs text-slate-100 ring-1 ring-slate-700" />
              <input value={docMeta.region} onChange={(e) => setDocMeta({ ...docMeta, region: e.target.value })} dir="ltr" placeholder="المنطقة (global/EG…) — اتركها إن كانت مجهولة" className="rounded-xl bg-slate-900 px-3 py-2 text-xs text-slate-100 ring-1 ring-slate-700" />
            </div>
            {mode === 'manual_paste' ? (
              <>
                <textarea value={pasteText} onChange={(e) => setPasteText(e.target.value)} rows={6} dir="auto" placeholder="الصق نص المستند هنا (مواصفات رسمية، صفحة منتج…) — هذا هو المحتوى الخالد وليس اسم المهمة"
                  className="w-full rounded-xl bg-slate-900 px-3 py-2 font-mono text-xs text-slate-100 ring-1 ring-slate-700" style={{ overflowWrap: 'anywhere' }} />
                <button type="button" onClick={() => capture.mutate(pasteText)} disabled={capture.isPending || !pasteText.trim()}
                  className="rounded-xl bg-cyan-800/80 px-4 py-2 text-sm font-black text-white hover:bg-cyan-700 disabled:opacity-40">
                  {capture.isPending ? '…' : 'التقاط المستند (خالد + بصمة)'}
                </button>
              </>
            ) : (
              <input ref={fileRef} type="file" accept=".txt,.html,.htm,.md,.csv,.json"
                onChange={(e) => { const f = e.target.files?.[0]; if (f) readLocalFile(f); }}
                className="text-xs text-slate-300 file:me-2 file:rounded-lg file:border-0 file:bg-slate-800 file:px-3 file:py-1.5 file:text-xs file:font-bold file:text-slate-100" />
            )}
            <button type="button" onClick={() => loadDocs.mutate(activeJob.id)} disabled={loadDocs.isPending} className="text-xs font-bold text-cyan-300 hover:text-cyan-200 disabled:opacity-50">
              {loadDocs.isPending ? '…' : 'تحديث مستندات المهمة'}
            </button>
            {jobDocs && jobDocs.length === 0 ? <div className="text-xs text-slate-500">لا مستندات ملتقطة لهذه المهمة بعد.</div> : null}
            {jobDocs?.length ? (
              <ul className="space-y-1.5">
                {jobDocs.map((d) => (
                  <li key={d.id} className="rounded-xl bg-slate-900/70 px-3 py-2 text-xs text-slate-300">
                    {d.sourceTitle ? <div className="truncate font-bold text-slate-200" dir="auto" style={{ overflowWrap: 'anywhere' }}>{d.sourceTitle}</div> : null}
                    <div className="font-mono" dir="ltr" style={{ overflowWrap: 'anywhere' }}>SHA: {d.contentSha256.slice(0, 16)}… · {d.charCount} حرف · {d.captureMode === 'manual_paste' ? 'لصق' : d.captureMode === 'local_file' ? 'ملف' : d.captureMode}</div>
                    <div className="mt-0.5">المنطقة: {d.region ?? 'مجهولة'} · الحالة: {d.retentionState === 'purgeable' ? 'قابل للتنظيف' : 'نشط'} · {formatDateTime(d.retrievedAt)}</div>
                    <div className="mt-1 flex flex-wrap gap-2">
                      {/* MKI-16B: extraction entry — opens the review mode; the run itself is gated there */}
                      {onOpenExtraction ? (
                        <button type="button" data-section="doc-extract-open" onClick={() => onOpenExtraction(d.id)} className="font-black text-violet-300 hover:text-violet-200">استخراج المواصفات ←</button>
                      ) : null}
                      <button type="button" onClick={() => purgeEval.mutate(d.id)} className="font-bold text-slate-400 hover:text-slate-200">فحص أهلية التنظيف</button>
                      <button type="button" onClick={() => markPurgeable.mutate(d.id)} className="font-bold text-amber-300 hover:text-amber-200">تعليم purgeable</button>
                    </div>
                  </li>
                ))}
              </ul>
            ) : null}
          </section>
        )
      ) : null}
    </div>
  );
}

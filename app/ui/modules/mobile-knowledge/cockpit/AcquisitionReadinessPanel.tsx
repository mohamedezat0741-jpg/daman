import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { DetailsDrawer } from '../workspace/workspace-shared';
import { CanvasBlock, CockpitEmpty, daman, ensureOk, InlineStat, StatePill, type StateTone } from './cockpit-shared';

// MKI-16K «جاهزية إدخال المعرفة» — READ-ONLY acquisition readiness + controlled import PREVIEW. It lists allowlisted
// local files with SHA/dedup/source-tier/circular/parser/decision, and a per-file preview drawer. PREVIEW ONLY —
// NO LIVE IMPORT — NO DATABASE WRITE: there is NO Import / Upload / Extract / Create Source / Create Document /
// Create Claim / Approve / Publish / Attach affordance anywhere.

const DECISION_AR: Record<string, string> = {
  ready_for_controlled_import: 'جاهز للاستيراد المحكوم', ready_for_source_registration_only: 'جاهز لتسجيل مصدر فقط', reuse_existing_document: 'إعادة استخدام مستند قائم',
  blocked_duplicate: 'محجوب — مكرر', blocked_circular_evidence: 'محجوب — دليل دائري', blocked_insufficient_tier: 'محجوب — طبقة غير كافية',
  blocked_wrong_scope: 'محجوب — نطاق خاطئ', blocked_missing_identity: 'محجوب — هوية ناقصة', blocked_missing_unit: 'محجوب — وحدة ناقصة',
  blocked_semantic_ambiguity: 'محجوب — غموض دلالي', blocked_parser_unsupported: 'محجوب — محلّل غير مدعوم', defer: 'مؤجل',
};
const decisionTone = (d: string): StateTone => (d.startsWith('ready') ? 'emerald' : d === 'reuse_existing_document' ? 'cyan' : d === 'defer' ? 'amber' : 'rose');
const TABS: Array<{ key: string; label: string; f: (f: FileRow) => boolean }> = [
  { key: 'all', label: 'الملفات المحلية', f: () => true },
  { key: 'duplicates', label: 'التكرارات', f: (x) => x.dedup === 'exact_duplicate' },
  { key: 'circular', label: 'الدليل الدائري', f: (x) => x.circular },
  { key: 'blocked', label: 'المحجوب', f: (x) => x.decision.startsWith('blocked') },
  { key: 'ready', label: 'الجاهز للمراجعة', f: (x) => x.decision.startsWith('ready') },
];

interface FileRow { fileId: string; fileName: string; extension: string; size: number; sha256: string; dedup: string; existingRawDocumentId: string | null; sourceTier: string; circular: boolean; decision: string; parserEligible: boolean }

export function AcquisitionReadinessPanel() {
  const [tab, setTab] = useState('all');
  const [files, setFiles] = useState<FileRow[] | null>(null);
  const [detail, setDetail] = useState<Record<string, unknown> | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useMutation({
    mutationFn: async (): Promise<FileRow[]> => ensureOk<{ files: FileRow[] }>(await daman().mobileKnowledgeListLocalKnowledgeFiles()).files,
    onSuccess: (f) => { setFiles(f); setError(null); },
    onError: (e) => { setError((e as Error).message); setFiles(null); },
  });
  const openPreview = useMutation({
    mutationFn: async (fileId: string): Promise<Record<string, unknown>> => {
      const r = ensureOk<{ found: boolean; preview: Record<string, unknown> | null }>(await daman().mobileKnowledgePreviewKnowledgeAcquisition({ fileId }));
      if (!r.found || !r.preview) throw new Error('تعذّر تحميل المعاينة');
      return r.preview;
    },
    onSuccess: (p) => setDetail(p),
    onError: (e) => setError((e as Error).message),
  });

  const shown = files ? files.filter(TABS.find((t) => t.key === tab)!.f) : [];
  const readyCount = files ? files.filter((f) => f.decision.startsWith('ready')).length : 0;

  return (
    <div data-section="acquisition-readiness-root" className="space-y-3">
      <CanvasBlock title="جاهزية إدخال المعرفة (عرض فقط)" tone="amber"
        hint="معاينة جاهزية استيراد ملفات المعرفة المحلية: SHA وتكرار ومصدر ودليل دائري ومحلّل وClaims مرشحة. جاهزية/معاينة فقط — لا استيراد حيّ ولا كتابة."
        actions={<button type="button" onClick={() => load.mutate()} disabled={load.isPending} className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-bold text-slate-200 hover:bg-slate-800 disabled:opacity-50">{load.isPending ? 'جارٍ…' : 'فحص الملفات المحلية'}</button>}>
        <div data-section="acquisition-readiness-banner" className="rounded-xl bg-rose-950/40 px-3 py-2 text-xs font-black text-rose-100 ring-1 ring-rose-800/50">PREVIEW ONLY · NO LIVE IMPORT · NO DATABASE WRITE</div>
        {error ? <div className="mt-2 rounded-xl bg-rose-950/50 px-3 py-2 text-sm text-rose-200 ring-1 ring-rose-800/60">{error}</div> : null}
      </CanvasBlock>

      {files == null ? (
        <CockpitEmpty title="لم تُفحص الملفات" hint="اضغط فحص الملفات المحلية." />
      ) : (
        <>
          <CanvasBlock title="الملخص">
            <div data-section="acquisition-readiness-summary" className="flex flex-wrap gap-3">
              <InlineStat value={files.length} label="ملفات محلية" />
              <InlineStat value={files.filter((f) => f.circular).length} label="دليل دائري" tone="rose" />
              <InlineStat value={files.filter((f) => f.dedup === 'exact_duplicate').length} label="مكررة" tone="amber" />
              <InlineStat value={readyCount} label="جاهزة للمراجعة" tone={readyCount ? 'emerald' : 'slate'} />
            </div>
            {readyCount === 0 ? <div className="mt-2 rounded-xl bg-slate-950/60 px-3 py-2 text-xs text-slate-400 ring-1 ring-slate-800">NO_APPROVED_CONTROLLED_IMPORT_CANDIDATES — لا ملف مؤهَّل للاستيراد المحكوم كدليل مستقل.</div> : null}
          </CanvasBlock>

          <nav data-section="acquisition-readiness-tabs" className="flex flex-wrap gap-1.5">
            {TABS.map((t) => (
              <button key={t.key} type="button" onClick={() => setTab(t.key)} aria-current={tab === t.key ? 'page' : undefined}
                className={`rounded-xl px-4 py-1.5 text-xs font-black ${tab === t.key ? 'bg-amber-950/70 text-amber-100 ring-1 ring-amber-700/60' : 'text-slate-400 hover:bg-slate-900'}`}>
                {t.label} {files.filter(t.f).length ? `(${files.filter(t.f).length})` : ''}
              </button>
            ))}
          </nav>

          <div data-section="acquisition-readiness-files" className="space-y-1.5">
            {shown.length === 0 ? <CockpitEmpty title="لا ملفات" hint="لا ملفات ضمن هذا التبويب." /> : shown.map((f) => (
              <div key={f.fileId} className="flex flex-wrap items-center gap-2 rounded-xl bg-slate-950/60 px-3 py-2 text-xs ring-1 ring-slate-800">
                <span className="font-mono font-bold text-slate-100" dir="ltr">{f.fileName}</span>
                <StatePill label={f.extension} tone="slate" />
                <span className="text-slate-500">{f.size}B</span>
                <span className="font-mono text-[11px] text-slate-600" dir="ltr">{f.sha256.slice(0, 10)}</span>
                <StatePill label={`مصدر ${f.sourceTier}`} tone="slate" />
                {f.circular ? <StatePill label="دليل دائري" tone="rose" /> : null}
                {f.dedup === 'exact_duplicate' ? <StatePill label="مكرر" tone="amber" /> : null}
                <StatePill label={DECISION_AR[f.decision] ?? f.decision} tone={decisionTone(f.decision)} />
                <button type="button" onClick={() => openPreview.mutate(f.fileId)} className="ms-auto rounded-lg bg-slate-900 px-2.5 py-1 font-bold text-slate-200 hover:bg-slate-800">فتح المعاينة</button>
              </div>
            ))}
          </div>
        </>
      )}

      <DetailsDrawer open={detail != null} title={detail ? `معاينة الاستيراد — ${(detail.file as Record<string, unknown>)?.fileName}` : ''} onClose={() => setDetail(null)}>
        {detail ? (
          <div data-section="acquisition-readiness-drawer" className="space-y-3 text-sm text-slate-200">
            <div className="rounded-xl bg-rose-950/40 px-3 py-2 text-xs font-black text-rose-100 ring-1 ring-rose-800/50">PREVIEW ONLY · NO LIVE IMPORT · NO DATABASE WRITE</div>
            <div className="flex flex-wrap gap-2">
              <StatePill label={DECISION_AR[String(detail.decision)] ?? String(detail.decision)} tone={decisionTone(String(detail.decision))} />
              {(detail.circularEvidenceAssessment as Record<string, unknown>)?.circular ? <StatePill label="دليل دائري" tone="rose" /> : null}
              <StatePill label={`مصدر ${(detail.sourceAssessment as Record<string, unknown>)?.proposedTrustTier}`} tone="slate" />
            </div>
            {(detail.blockers as string[])?.length ? <div className="rounded-lg bg-rose-950/40 px-3 py-2 text-xs text-rose-100">حواجز: {(detail.blockers as string[]).join(' · ')}</div> : null}
            <div className="rounded-lg bg-slate-950/60 px-3 py-2 text-xs">
              <div className="font-bold text-slate-200">الكتابات المتوقعة (لن تُنفَّذ)</div>
              <div className="mt-1 font-mono text-slate-400" dir="ltr">{JSON.stringify(detail.expectedWrites)}</div>
              <div className="mt-1 text-slate-500">أحداث متوقعة: {(detail.expectedAuditEvents as string[])?.join('، ') || 'لا شيء'}</div>
            </div>
            <div className="rounded-lg bg-slate-950/60 px-3 py-2 text-xs">
              <div className="font-bold text-slate-200">Claims المرشحة (في الذاكرة فقط — {(detail.candidateClaimsPreview as unknown[])?.length ?? 0})</div>
              {(detail.candidateClaimsPreview as Record<string, unknown>[])?.slice(0, 8).map((c, i) => (
                <div key={i} className="mt-1 flex flex-wrap items-center gap-2">
                  <StatePill label={String(c.fieldKey)} tone="cyan" />
                  <span className="font-mono" dir="ltr">{String(c.rawValue)}</span>
                  <span className="text-slate-500">{String(c.validationResult)}</span>
                  <StatePill label={c.publishable ? 'قابل للنشر' : 'مرشح فقط'} tone={c.publishable ? 'emerald' : 'slate'} />
                  {c.circularEvidence ? <StatePill label="دائري" tone="rose" /> : null}
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </DetailsDrawer>
    </div>
  );
}

import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { DetailsDrawer } from '../workspace/workspace-shared';
import { CanvasBlock, CockpitEmpty, daman, ensureOk, InlineStat, StatePill, type StateTone } from './cockpit-shared';

// MKI-16I «مركز تعارضات المعرفة» — READ-ONLY. Aggregates every knowledge conflict from the existing services into
// one filtered view with a details drawer. READ-ONLY CONFLICT CENTER — NO LIVE RESOLUTION: there is NO Resolve /
// Execute / Publish / Approve / Retire / Invalidate / Replace / resolve-all / select-all affordance. Each card can
// only open a details drawer or route to the ORIGINAL read-only preview service.

const FAMILY_AR: Record<string, string> = { claim: 'ادعاءات', legacy: 'قديمة', numeric: 'رقمية', provenance: 'إصدارات', protected_source: 'مصادر محمية', evidence: 'أدلة', lifecycle: 'دورة حياة', assistant_visibility: 'رؤية المساعد' };
const SEV_AR: Record<string, string> = { critical: 'حرج', blocked: 'محجوب', warning: 'تحذير', informational: 'معلوماتي' };
const sevTone = (s: string): StateTone => (s === 'critical' ? 'rose' : s === 'blocked' ? 'rose' : s === 'warning' ? 'amber' : 'slate');
const TABS: Array<{ key: string; label: string; f: (c: Conflict) => boolean }> = [
  { key: 'all', label: 'الكل', f: () => true },
  { key: 'critical', label: 'حرجة', f: (c) => c.severity === 'critical' },
  { key: 'blocked', label: 'محجوبة', f: (c) => c.severity === 'blocked' },
  { key: 'evidence', label: 'تحتاج دليلًا', f: (c) => c.conflictFamily === 'evidence' || c.conflictType === 'no_governed_current_fact' },
  { key: 'numeric', label: 'تعارضات رقمية', f: (c) => c.conflictFamily === 'numeric' },
  { key: 'protected', label: 'المصادر المحمية', f: (c) => c.conflictFamily === 'protected_source' },
  { key: 'provenance', label: 'سلامة الإصدارات', f: (c) => c.conflictFamily === 'provenance' },
  { key: 'deferred', label: 'مؤجلة', f: (c) => c.status === 'deferred' },
  { key: 'historical', label: 'السجل المحلول', f: (c) => c.status === 'resolved' || c.status === 'historical' },
];

interface Conflict { conflictId: string; conflictType: string; conflictFamily: string; profileId: string | null; fieldKey: string | null; severity: string; status: string; title: string; summary: string; competingValues: string[]; semanticGroups: string[]; claimIds: string[]; provenanceIds: string[]; legacyRowIds: string[]; evidenceRequestIds: string[]; sourceTiers: string[]; lifecycleStates: string[]; integrityFindings: string[]; blockers: string[]; warnings: string[]; allowedDecisions: string[]; previewRoute: string | null; executionEligible: boolean; parentConflictId: string | null; childConflictIds: string[] }
interface Summary { total: number; critical: number; blocked: number; warning: number; informational: number; open: number; deferred: number; missingEvidenceCount: number; provenanceIntegrityCount: number }

export function ConflictCenterPanel({ profileId }: { profileId?: string }) {
  const [tab, setTab] = useState('all');
  const [data, setData] = useState<{ conflicts: Conflict[]; summary: Summary } | null>(null);
  const [detail, setDetail] = useState<Conflict | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useMutation({
    mutationFn: async (): Promise<{ conflicts: Conflict[]; summary: Summary }> => {
      const q = profileId ? { profileId } : {};
      const list = ensureOk<{ conflicts: Conflict[] }>(await daman().mobileKnowledgeListKnowledgeConflicts({ ...q, sort: 'severity', limit: 200 }));
      const summary = ensureOk<Summary>(await daman().mobileKnowledgeGetKnowledgeConflictSummary(q));
      return { conflicts: list.conflicts, summary };
    },
    onSuccess: (d) => { setData(d); setError(null); },
    onError: (e) => { setError((e as Error).message); setData(null); },
  });

  const shown = data ? data.conflicts.filter(TABS.find((t) => t.key === tab)!.f) : [];

  return (
    <div data-section="conflict-center-root" className="space-y-3">
      <CanvasBlock title="مركز تعارضات المعرفة (عرض فقط)" tone="amber"
        hint="تجميع موحّد لكل تعارضات المعرفة من الخدمات القائمة. مركز قراءة فقط — لا حلّ ولا تنفيذ ولا نشر؛ كل بطاقة تفتح تفاصيل أو معاينة الخدمة الأصلية."
        actions={<button type="button" onClick={() => load.mutate()} disabled={load.isPending} className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-bold text-slate-200 hover:bg-slate-800 disabled:opacity-50">{load.isPending ? 'جارٍ…' : 'تحميل التعارضات'}</button>}>
        <div data-section="conflict-center-banner" className="rounded-xl bg-rose-950/40 px-3 py-2 text-xs font-black text-rose-100 ring-1 ring-rose-800/50">READ-ONLY CONFLICT CENTER · NO LIVE RESOLUTION</div>
        {error ? <div className="mt-2 rounded-xl bg-rose-950/50 px-3 py-2 text-sm text-rose-200 ring-1 ring-rose-800/60">{error}</div> : null}
      </CanvasBlock>

      {data == null ? (
        <CockpitEmpty title="لا تعارضات محمّلة" hint="اضغط تحميل التعارضات." />
      ) : (
        <>
          <CanvasBlock title="الملخص">
            <div data-section="conflict-center-summary" className="flex flex-wrap gap-3">
              <InlineStat value={data.summary.total} label="الإجمالي" />
              <InlineStat value={data.summary.critical} label="حرجة" tone={data.summary.critical ? 'rose' : 'slate'} />
              <InlineStat value={data.summary.blocked} label="محجوبة" tone={data.summary.blocked ? 'rose' : 'slate'} />
              <InlineStat value={data.summary.warning} label="تحذيرات" tone={data.summary.warning ? 'amber' : 'slate'} />
              <InlineStat value={data.summary.missingEvidenceCount} label="تحتاج دليلًا" tone="cyan" />
              <InlineStat value={data.summary.provenanceIntegrityCount} label="سلامة الإصدارات" tone={data.summary.provenanceIntegrityCount ? 'rose' : 'emerald'} />
            </div>
          </CanvasBlock>

          <nav data-section="conflict-center-tabs" className="flex flex-wrap gap-1.5">
            {TABS.map((t) => (
              <button key={t.key} type="button" onClick={() => setTab(t.key)} aria-current={tab === t.key ? 'page' : undefined}
                className={`rounded-xl px-4 py-1.5 text-xs font-black ${tab === t.key ? 'bg-amber-950/70 text-amber-100 ring-1 ring-amber-700/60' : 'text-slate-400 hover:bg-slate-900'}`}>
                {t.label} {data.conflicts.filter(t.f).length ? `(${data.conflicts.filter(t.f).length})` : ''}
              </button>
            ))}
          </nav>

          <div data-section="conflict-center-cards" className="space-y-1.5">
            {shown.length === 0 ? (
              <CockpitEmpty title="لا عناصر" hint="لا تعارضات ضمن هذا التبويب." />
            ) : shown.map((c) => (
              <div key={c.conflictId} className="rounded-xl bg-slate-950/60 px-3 py-2 ring-1 ring-slate-800">
                <div className="flex flex-wrap items-center gap-2">
                  <StatePill label={SEV_AR[c.severity] ?? c.severity} tone={sevTone(c.severity)} />
                  <StatePill label={FAMILY_AR[c.conflictFamily] ?? c.conflictFamily} tone="cyan" />
                  <span className="font-bold text-slate-100">{c.title}</span>
                  {c.fieldKey ? <span className="text-xs text-slate-500">{c.fieldKey}</span> : null}
                  {c.competingValues.length ? <span className="font-mono text-xs text-slate-400" dir="ltr">{c.competingValues.join('، ')}</span> : null}
                  {c.parentConflictId ? <StatePill label="عنصر فرعي" tone="slate" /> : null}
                  {c.childConflictIds.length ? <StatePill label={`${c.childConflictIds.length} فرعي`} tone="violet" /> : null}
                  <StatePill label={c.status} tone={c.status === 'historical' ? 'slate' : 'amber'} />
                  <button type="button" onClick={() => setDetail(c)} className="ms-auto rounded-lg bg-slate-900 px-2.5 py-1 text-xs font-bold text-slate-200 hover:bg-slate-800">فتح التفاصيل</button>
                  {c.previewRoute ? <span className="rounded-lg bg-slate-900/60 px-2.5 py-1 text-[11px] text-slate-400">عرض المعاينة: {c.previewRoute.replace('mobileKnowledge:', '')}</span> : null}
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      <DetailsDrawer open={detail != null} title={detail ? detail.title : ''} onClose={() => setDetail(null)}>
        {detail ? (
          <div data-section="conflict-center-drawer" className="space-y-3 text-sm text-slate-200">
            <div className="rounded-xl bg-rose-950/40 px-3 py-2 text-xs font-black text-rose-100 ring-1 ring-rose-800/50">READ-ONLY CONFLICT CENTER · NO LIVE RESOLUTION</div>
            <div className="flex flex-wrap gap-2">
              <StatePill label={SEV_AR[detail.severity] ?? detail.severity} tone={sevTone(detail.severity)} />
              <StatePill label={FAMILY_AR[detail.conflictFamily] ?? detail.conflictFamily} tone="cyan" />
              <StatePill label={detail.status} tone="slate" />
              <StatePill label={detail.conflictType} tone="violet" />
            </div>
            <div className="text-slate-300">{detail.summary}</div>
            {([
              ['الحقل', detail.fieldKey], ['القيم المتنافسة', detail.competingValues.join('، ')], ['المجموعات الدلالية', detail.semanticGroups.join('، ')],
              ['طلبات أدلة', detail.evidenceRequestIds.join('، ')], ['صفوف قديمة', detail.legacyRowIds.map((x) => x.slice(0, 8)).join('، ')],
              ['ادعاءات', detail.claimIds.map((x) => x.slice(0, 8)).join('، ')], ['إصدارات', detail.provenanceIds.map((x) => x.slice(0, 8)).join('، ')],
              ['طبقات المصادر', detail.sourceTiers.join('، ')], ['دورة الحياة', detail.lifecycleStates.join('، ')], ['ملاحظات تكامل', detail.integrityFindings.join('، ')],
            ] as const).map(([k, v]) => v ? (
              <div key={k} className="flex items-start justify-between gap-3 border-b border-slate-800/60 pb-1.5"><span className="text-xs text-slate-500">{k}</span><span className="text-end font-mono text-xs text-slate-300" dir="ltr">{String(v)}</span></div>
            ) : null)}
            {detail.blockers.length ? <div className="rounded-lg bg-rose-950/40 px-3 py-2 text-xs text-rose-100">حواجز التنفيذ: {detail.blockers.join(' · ')}</div> : null}
            <div className="rounded-lg bg-slate-900/60 px-3 py-2 text-xs">
              <div className="font-bold text-slate-200">القرارات المسموحة (بالخدمة الأصلية فقط)</div>
              <div className="mt-1 flex flex-wrap gap-1.5">{detail.allowedDecisions.map((d) => <StatePill key={d} label={d} tone="slate" />)}</div>
              <div className="mt-2 text-[11px] text-slate-500">التنفيذ محجوب هنا (executionEligible=false) — المعاينة عبر: {detail.previewRoute ?? '—'}</div>
            </div>
          </div>
        ) : null}
      </DetailsDrawer>
    </div>
  );
}

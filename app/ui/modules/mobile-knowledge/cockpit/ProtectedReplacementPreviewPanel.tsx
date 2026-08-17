import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { CanvasBlock, CockpitEmpty, daman, ensureOk, InlineStat, PrimaryButton, StatePill, type StateTone } from './cockpit-shared';

// MKI-16G «معاينة استبدال المصدر المحمي» — READ-ONLY. Compares a governed protected fact against a proposed claim
// and shows a closed recommendation (replace/keep/defer/reject). PREVIEW ONLY — there is NO Replace / Publish /
// Supersede / Approve-and-Apply / Execute / Create-v2 button anywhere; nothing is written to any database.

const DECISION_AR: Record<string, string> = {
  replace_current_fact: 'استبدال الحقيقة الحالية', keep_current_fact: 'إبقاء الحقيقة الحالية', defer: 'تأجيل', reject_new_claim: 'رفض الادعاء الجديد',
};
const decisionTone = (d: string): StateTone => (d === 'replace_current_fact' ? 'emerald' : d === 'keep_current_fact' ? 'cyan' : d === 'defer' ? 'amber' : 'rose');
const FIELD_AR: Record<string, string> = { battery_mah: 'سعة البطارية', connector_type: 'نوع الموصل', charging_watts: 'قدرة الشحن', chipset: 'المعالج', min_wattage: 'أدنى قدرة شحن' };

interface Preview {
  ok: true; previewOnly: boolean; found: boolean; reason?: string; entityId: string; fieldKey: string;
  currentFact: { value: string | null; version: number } | null;
  currentSource: { name: string | null; tier: string | null; kind: string | null; protected: boolean } | null;
  proposedClaim: { claimId: string; value: string | null; status: string; evidenceMethod: string | null } | null;
  proposedSource: { name: string | null; tier: string | null; kind: string | null; active: boolean } | null;
  comparison: { tierCurrent: string | null; tierProposed: string | null; tierDelta: string; freshnessComparison: string; canonicalValueMatch: boolean; destinationMatch: boolean; evidenceExactnessProposed: string | null } | null;
  currentVersion: number | null; proposedNextVersion: number | null;
  policyChecks: Record<string, boolean>; circularEvidenceCheck: { circular: boolean; reason: string };
  staleFingerprintCheck: { supplied: boolean; matches: boolean };
  allowedDecisions: string[]; recommendation: string; blockers: string[]; warnings: string[];
  writeEligibility: { replaceEligible: boolean; provenanceV2WouldBeCreated: boolean; anyWritePerformed: boolean };
}

export function ProtectedReplacementPreviewPanel({ profileId }: { profileId: string }) {
  const [fieldKey, setFieldKey] = useState('battery_mah');
  const [proposedClaimId, setProposedClaimId] = useState('');
  const [data, setData] = useState<Preview | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = useMutation({
    mutationFn: async (): Promise<Preview> => ensureOk<Preview>(await daman().mobileKnowledgePreviewProtectedReplacement({ entityId: profileId, fieldKey: fieldKey.trim(), proposedClaimId: proposedClaimId.trim() || undefined })),
    onSuccess: (d) => { setData(d); setError(null); },
    onError: (e) => { setError((e as Error).message); setData(null); },
  });

  return (
    <div data-section="protected-replacement-root" className="space-y-3">
      <CanvasBlock title="معاينة استبدال المصدر المحمي (عرض فقط)" tone="violet"
        hint="مقارنة حقيقة محكومة محمية بادعاء مقترح لإصدار توصية مغلقة (استبدال/إبقاء/تأجيل/رفض). معاينة فقط — لا استبدال حيّ ولا كتابة في قاعدة البيانات ولا إنشاء إصدار v2.">
        <div data-section="protected-replacement-preview-only-banner" className="mb-3 rounded-xl bg-rose-950/40 px-3 py-2 text-xs font-black text-rose-100 ring-1 ring-rose-800/50">
          PREVIEW ONLY · NO LIVE REPLACEMENT · NO DATABASE WRITE
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <div className="inline-flex rounded-2xl bg-slate-950/70 p-1 ring-1 ring-slate-800">
            {['battery_mah', 'connector_type'].map((f) => (
              <button key={f} type="button" onClick={() => setFieldKey(f)} className={`rounded-xl px-4 py-1.5 text-sm font-black ${fieldKey === f ? 'bg-violet-950/70 text-violet-100' : 'text-slate-400'}`}>{FIELD_AR[f] ?? f}</button>
            ))}
          </div>
          <input value={proposedClaimId} onChange={(e) => setProposedClaimId(e.target.value)} dir="ltr" placeholder="proposed claim id (mk_extracted_claims.id)"
            className="min-w-[20rem] flex-1 rounded-2xl bg-slate-950/70 px-4 py-2.5 font-mono text-sm text-slate-100 ring-1 ring-slate-800 focus:ring-violet-700" />
          <PrimaryButton label={run.isPending ? 'جارٍ…' : 'تشغيل المعاينة'} onClick={() => run.mutate()} disabled={run.isPending} busy={run.isPending} />
        </div>
        {error ? <div className="mt-2 rounded-xl bg-rose-950/50 px-3 py-2 text-sm text-rose-200 ring-1 ring-rose-800/60">{error}</div> : null}
      </CanvasBlock>

      {data == null ? (
        <CockpitEmpty title="لا توجد معاينة" hint="اختر الحقل، أدخل معرّف الادعاء المقترح، ثم شغّل المعاينة." />
      ) : !data.found ? (
        <CockpitEmpty title="لا حقيقة محكومة حالية" hint={data.reason ?? ''} />
      ) : (
        <CanvasBlock title="نتيجة المعاينة" tone={decisionTone(data.recommendation)}>
          <div data-section="protected-replacement-result" className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm text-slate-400">التوصية:</span>
              <StatePill label={DECISION_AR[data.recommendation] ?? data.recommendation} tone={decisionTone(data.recommendation)} />
              <span className="text-xs text-slate-500">القرارات المتاحة: {data.allowedDecisions.map((d) => DECISION_AR[d] ?? d).join(' · ')}</span>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl bg-slate-950/60 px-3 py-2 ring-1 ring-slate-800">
                <div className="text-xs font-black text-slate-300">الحالية</div>
                <div className="mt-1 text-sm">القيمة: <span className="font-bold">{data.currentFact?.value ?? '—'}</span> · v{data.currentFact?.version}</div>
                <div className="text-xs text-slate-500">المصدر: {data.currentSource?.name ?? '—'} · {data.currentSource?.tier} · {data.currentSource?.kind}{data.currentSource?.protected ? ' · محميّ' : ''}</div>
              </div>
              <div className="rounded-xl bg-slate-950/60 px-3 py-2 ring-1 ring-slate-800">
                <div className="text-xs font-black text-slate-300">المقترحة</div>
                <div className="mt-1 text-sm">القيمة: <span className="font-bold">{data.proposedClaim?.value ?? '—'}</span> · {data.proposedClaim?.status}</div>
                <div className="text-xs text-slate-500">المصدر: {data.proposedSource?.name ?? '—'} · {data.proposedSource?.tier} · {data.proposedSource?.kind} · دليل {data.comparison?.evidenceExactnessProposed}</div>
              </div>
            </div>
            <div className="flex flex-wrap gap-3">
              <InlineStat value={`${data.comparison?.tierCurrent}→${data.comparison?.tierProposed}`} label={`الطبقة (${data.comparison?.tierDelta})`} tone={data.comparison?.tierDelta === 'higher' ? 'emerald' : data.comparison?.tierDelta === 'lower' ? 'rose' : 'slate'} />
              <InlineStat value={data.comparison?.freshnessComparison ?? '—'} label="الحداثة" tone="slate" />
              <InlineStat value={`v${data.currentVersion}→v${data.proposedNextVersion}`} label="الإصدار المتوقع" tone="violet" />
              <InlineStat value={data.circularEvidenceCheck.circular ? 'نعم' : 'لا'} label="دليل دائري" tone={data.circularEvidenceCheck.circular ? 'rose' : 'emerald'} />
              <InlineStat value={data.comparison?.destinationMatch ? 'مطابقة' : 'غير مطابقة'} label="الوجهة" tone={data.comparison?.destinationMatch ? 'emerald' : 'rose'} />
            </div>
            {data.blockers.length ? <div className="rounded-xl bg-rose-950/40 px-3 py-2 text-sm text-rose-100 ring-1 ring-rose-800/50">حواجز: {data.blockers.join(' · ')}</div> : null}
            {data.warnings.length ? <div className="rounded-xl bg-amber-950/40 px-3 py-2 text-sm text-amber-100 ring-1 ring-amber-800/50">تنبيهات: {data.warnings.join(' · ')}</div> : null}
            <div className="text-[11px] text-slate-500">
              previewOnly={String(data.previewOnly)} · replaceEligible={String(data.writeEligibility.replaceEligible)} · v2WouldBeCreated={String(data.writeEligibility.provenanceV2WouldBeCreated)} · anyWritePerformed={String(data.writeEligibility.anyWritePerformed)}
            </div>
          </div>
        </CanvasBlock>
      )}
    </div>
  );
}

import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { CanvasBlock, CockpitEmpty, daman, ensureOk, InlineStat, StatePill, type StateTone } from './cockpit-shared';

// MKI-16J «كتالوج الحقول المحكوم» — READ-ONLY registry/readiness view. It lists the governed field taxonomy with
// canonical keys, types, units, validation, aliases, Arabic labels, evidence tiers and destination readiness. It
// is Registry/Contract/Readiness only: NO live facts, NO publishing, NO writes, NO execute buttons.

const GROUP_AR: Record<string, string> = { identity: 'الهوية', display: 'الشاشة', performance: 'الأداء', battery_charging: 'البطارية والشحن', camera: 'الكاميرا', connectivity: 'الاتصال', physical: 'المادي', accessories: 'الملحقات' };
const COVERAGE_AR: Record<string, string> = { publishable: 'قابل للنشر', destination_ready: 'وجهة جاهزة', readiness_only: 'جاهزية فقط' };
const covTone = (c: string): StateTone => (c === 'publishable' ? 'emerald' : c === 'destination_ready' ? 'cyan' : 'slate');

interface CatalogField { canonicalKey: string; group: string; valueType: string; unit: string | null; validation: { min?: number; max?: number; maxLen?: number; enumValues?: string[] }; aliases: string[]; labelAr: string; evidenceTier: string; destinationTable: string | null; destinationColumn: string | null; destinationReady: boolean; publishable: boolean; coverageStatus: string }
interface Summary { total: number; publishable: number; destinationReady: number; readinessOnly: number; byGroup: Record<string, number>; byEvidenceTier: Record<string, number> }

export function FieldCatalogPanel() {
  const [group, setGroup] = useState('all');
  const [data, setData] = useState<{ fields: CatalogField[]; summary: Summary } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useMutation({
    mutationFn: async (): Promise<{ fields: CatalogField[]; summary: Summary }> => {
      const fields = ensureOk<{ fields: CatalogField[] }>(await daman().mobileKnowledgeGetFieldCatalog({})).fields;
      const summary = ensureOk<Summary>(await daman().mobileKnowledgeGetFieldCoverageSummary());
      return { fields, summary };
    },
    onSuccess: (d) => { setData(d); setError(null); },
    onError: (e) => { setError((e as Error).message); setData(null); },
  });

  const groups = data ? ['all', ...Object.keys(GROUP_AR)] : [];
  const shown = data ? data.fields.filter((f) => group === 'all' || f.group === group) : [];

  return (
    <div data-section="field-catalog-root" className="space-y-3">
      <CanvasBlock title="كتالوج الحقول المحكوم (عرض فقط)" tone="cyan"
        hint="تصنيف الحقول المحكومة: مفاتيح قانونية، أنواع، وحدات، تحقق، مرادفات، تسميات عربية، طبقة الدليل، وجاهزية الوجهة. جاهزية/عقد فقط — لا نشر ولا كتابة ولا حقائق حية."
        actions={<button type="button" onClick={() => load.mutate()} disabled={load.isPending} className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-bold text-slate-200 hover:bg-slate-800 disabled:opacity-50">{load.isPending ? 'جارٍ…' : 'تحميل الكتالوج'}</button>}>
        {error ? <div className="mt-2 rounded-xl bg-rose-950/50 px-3 py-2 text-sm text-rose-200 ring-1 ring-rose-800/60">{error}</div> : null}
      </CanvasBlock>

      {data == null ? (
        <CockpitEmpty title="لا كتالوج محمّل" hint="اضغط تحميل الكتالوج." />
      ) : (
        <>
          <CanvasBlock title="التغطية">
            <div data-section="field-catalog-summary" className="flex flex-wrap gap-3">
              <InlineStat value={data.summary.total} label="إجمالي الحقول" />
              <InlineStat value={data.summary.publishable} label="قابلة للنشر" tone="emerald" />
              <InlineStat value={data.summary.destinationReady} label="وجهة جاهزة" tone="cyan" />
              <InlineStat value={data.summary.readinessOnly} label="جاهزية فقط" tone="slate" />
            </div>
          </CanvasBlock>

          <nav data-section="field-catalog-groups" className="flex flex-wrap gap-1.5">
            {groups.map((g) => (
              <button key={g} type="button" onClick={() => setGroup(g)} aria-current={group === g ? 'page' : undefined}
                className={`rounded-xl px-4 py-1.5 text-xs font-black ${group === g ? 'bg-cyan-950/70 text-cyan-100 ring-1 ring-cyan-700/60' : 'text-slate-400 hover:bg-slate-900'}`}>
                {g === 'all' ? 'الكل' : GROUP_AR[g] ?? g}{g !== 'all' && data.summary.byGroup[g] ? ` (${data.summary.byGroup[g]})` : ''}
              </button>
            ))}
          </nav>

          <div data-section="field-catalog-fields" className="space-y-1">
            {shown.map((f) => (
              <div key={f.canonicalKey} className="flex flex-wrap items-center gap-2 rounded-xl bg-slate-950/60 px-3 py-2 text-xs ring-1 ring-slate-800">
                <span className="font-mono font-bold text-slate-100" dir="ltr">{f.canonicalKey}</span>
                <span className="text-slate-300">{f.labelAr}</span>
                <StatePill label={GROUP_AR[f.group] ?? f.group} tone="cyan" />
                <StatePill label={f.valueType} tone="slate" />
                {f.unit ? <span className="text-slate-500">{f.unit}</span> : null}
                <StatePill label={`دليل ${f.evidenceTier}`} tone={f.evidenceTier === 'T0' ? 'emerald' : 'slate'} />
                <StatePill label={COVERAGE_AR[f.coverageStatus] ?? f.coverageStatus} tone={covTone(f.coverageStatus)} />
                {f.aliases.length ? <span className="text-slate-600">مرادفات: {f.aliases.join('، ')}</span> : null}
                <span className="ms-auto font-mono text-[11px] text-slate-600" dir="ltr">{f.destinationTable ? `${f.destinationTable}.${f.destinationColumn}` : 'لا وجهة'}</span>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

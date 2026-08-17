import { useQuery } from '@tanstack/react-query';
import type { FinanceOverview, FinancialConsistencyReview, ReportDrilldownMetric, ReportDrilldownPayload, ReportFilters } from '../../../../shared/types/ipc.js';
import type { DetailGroup } from '../shared.js';
import { ensureOk, formatDifference } from '../shared.js';
import { formatDate, formatMoney } from '../../common/ModuleShell';

type Props = {
  detailGroups: Array<[string, DetailGroup]>;
  finance?: FinanceOverview;
  consistency?: FinancialConsistencyReview;
  filters: ReportFilters;
  selectedMetric: ReportDrilldownMetric;
  onMetricChange: (metric: ReportDrilldownMetric) => void;
};

function Panel({ title, subtitle, children }: { title: string; subtitle: string; children: React.ReactNode }) {
  return <section className="rounded-3xl border border-slate-800 bg-slate-950/50 p-5"><div className="mb-4"><h3 className="text-lg font-bold text-white">{title}</h3><p className="mt-1 text-sm text-slate-400">{subtitle}</p></div>{children}</section>;
}

const metricOptions: Array<{ key: ReportDrilldownMetric; label: string }> = [
  { key: 'sales', label: 'المبيعات' },
  { key: 'net_sales', label: 'صافي المبيعات' },
  { key: 'expenses', label: 'المصروفات' },
  { key: 'inventory', label: 'حركة المخزون' },
  { key: 'differences', label: 'المرتجعات والفروقات' }
];

function formatDrilldownValue(metric: ReportDrilldownMetric, value: number) {
  if (metric === 'inventory') {
    return new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 }).format(value);
  }
  return formatMoney(value);
}

export default function DrilldownsSection({ detailGroups, finance, consistency, filters, selectedMetric, onMetricChange }: Props) {
  const drilldownQuery = useQuery({
    queryKey: ['report-drilldown', selectedMetric, filters],
    queryFn: async () => ensureOk<ReportDrilldownPayload>(await window.daman.getReportDrilldown(selectedMetric, filters)),
    keepPreviousData: true
  });
  const drilldown = drilldownQuery.data;

  return (
    <div className="space-y-6">
      <div className="grid gap-6 xl:grid-cols-2">
        <Panel title="Drill-down حي" subtitle="كل Drill-down هنا يستخدم نفس الفترة الحالية المطبقة على التقارير والتصدير.">
          <div className="mb-4 flex flex-wrap gap-2">
            {metricOptions.map((metric) => (
              <button
                key={metric.key}
                type="button"
                onClick={() => onMetricChange(metric.key)}
                className={selectedMetric === metric.key ? 'rounded-2xl bg-emerald-600 px-3 py-2 text-sm font-semibold text-white' : 'rounded-2xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm font-semibold text-slate-200 hover:border-emerald-500 hover:bg-slate-800'}
              >
                {metric.label}
              </button>
            ))}
          </div>
          {drilldownQuery.isLoading ? <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-6 text-sm text-slate-400">جارٍ تحميل التفاصيل بنفس فلتر الفترة الحالي...</div> : null}
          {drilldownQuery.error ? <div className="rounded-2xl border border-rose-700/40 bg-rose-950/20 p-4 text-sm text-rose-200">{(drilldownQuery.error as Error).message}</div> : null}
          {drilldown ? (
            <div className="space-y-3">
              <div className="grid gap-3 md:grid-cols-3">
                <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
                  <div className="text-xs text-slate-500">العنوان</div>
                  <div className="mt-2 font-semibold text-white">{drilldown.title}</div>
                </div>
                <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
                  <div className="text-xs text-slate-500">الملخص</div>
                  <div className="mt-2 font-semibold text-white">{drilldown.summary}</div>
                </div>
                <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
                  <div className="text-xs text-slate-500">الإجمالي</div>
                  <div className="mt-2 font-semibold text-emerald-300">{formatDrilldownValue(selectedMetric, Number(drilldown.total ?? 0))}</div>
                </div>
              </div>
              {drilldown.rows.length ? (
                <div className="overflow-hidden rounded-2xl border border-slate-800">
                  <table className="min-w-full divide-y divide-slate-800 text-sm">
                    <thead className="bg-slate-950 text-slate-300">
                      <tr>
                        <th className="px-4 py-3 text-right font-medium">العنصر</th>
                        <th className="px-4 py-3 text-right font-medium">التفصيل</th>
                        <th className="px-4 py-3 text-right font-medium">التاريخ</th>
                        <th className="px-4 py-3 text-right font-medium">القيمة</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800 bg-slate-900">
                      {drilldown.rows.map((row, index) => (
                        <tr key={`${row.referenceId ?? row.id ?? row.title}-${index}`} className="hover:bg-slate-800/60">
                          <td className="px-4 py-3 align-top">
                            <div className="font-semibold text-slate-100">{row.title}</div>
                            {row.referenceId ? <div className="mt-1 text-[11px] text-slate-500">Ref: {row.referenceId}</div> : null}
                          </td>
                          <td className="px-4 py-3 align-top text-slate-300">{row.subtitle || row.details || '—'}</td>
                          <td className="px-4 py-3 align-top text-slate-400">{formatDate(row.date)}</td>
                          <td className="px-4 py-3 align-top font-semibold text-emerald-300">{formatDrilldownValue(selectedMetric, Number(row.amount ?? 0))}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="rounded-2xl border border-dashed border-slate-700 bg-slate-950/80 p-8 text-center text-slate-500">لا توجد بيانات تفصيلية لهذه الفترة الحالية.</div>
              )}
            </div>
          ) : null}
        </Panel>

        <Panel title="تفصيل المسارات" subtitle="قارن المتوقع بالفعلي لكل مسار دون ضوضاء زائدة.">
          <div className="space-y-4">
            {detailGroups.map(([key, group]) => (
              <div key={key} className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="font-semibold text-white">{group.bucket?.label ?? key}</div>
                    <div className="text-xs text-slate-500">الفرق الحالي {formatDifference(group.bucket?.difference ?? 0)}</div>
                  </div>
                  <span className={`rounded-full px-3 py-1 text-xs ${group.bucket?.ok ? 'bg-emerald-950/40 text-emerald-200' : 'bg-amber-950/40 text-amber-200'}`}>{group.bucket?.ok ? 'متطابق' : 'يحتاج تشخيص'}</span>
                </div>
                <div className="mt-4 grid gap-3 md:grid-cols-2">
                  <div className="rounded-2xl border border-slate-800 bg-slate-950/70 p-3 text-sm text-slate-300">
                    <div className="mb-2 font-semibold text-slate-100">المتوقع</div>
                    <div className="space-y-2">{group.expected.length ? group.expected.map((item) => <div key={`${key}-${item.label}-e`} className="flex items-center justify-between gap-3"><span>{item.label}</span><span>{formatMoney(item.amount)}</span></div>) : <div className="text-slate-500">لا يوجد</div>}</div>
                  </div>
                  <div className="rounded-2xl border border-slate-800 bg-slate-950/70 p-3 text-sm text-slate-300">
                    <div className="mb-2 font-semibold text-slate-100">الفعلي</div>
                    <div className="space-y-2">{group.actual.length ? group.actual.map((item) => <div key={`${key}-${item.label}-a`} className="flex items-center justify-between gap-3"><span>{item.label}</span><span>{formatMoney(item.amount)}</span></div>) : <div className="text-slate-500">لا يوجد</div>}</div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </Panel>

        <Panel title="لقطة ربحية وتكلفة" subtitle="تفصيل يجاوب بسرعة: من أين يأتي الربح ومن أين تأتي الفجوات؟">
          <div className="grid gap-3 md:grid-cols-2">
            <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4"><div className="text-xs text-slate-500">صافي الربح</div><div className="mt-2 text-xl font-bold text-emerald-300">{formatMoney(finance?.netProfit ?? 0)}</div></div>
            <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4"><div className="text-xs text-slate-500">إجمالي الربح</div><div className="mt-2 text-xl font-bold text-cyan-300">{formatMoney(finance?.grossProfit ?? 0)}</div></div>
            <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4"><div className="text-xs text-slate-500">نسبة الهامش الإجمالي</div><div className="mt-2 text-xl font-bold text-violet-300">{finance?.grossMarginPct ?? 0}%</div></div>
            <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4"><div className="text-xs text-slate-500">الحالات المفتوحة</div><div className="mt-2 text-xl font-bold text-amber-300">{consistency?.issueCount ?? 0}</div></div>
          </div>
        </Panel>
      </div>
    </div>
  );
}

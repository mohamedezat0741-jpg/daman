import type { FinancialConsistencyReview, ReconcileActionType } from '../../../../shared/types/ipc.js';
import { formatDifference } from '../shared.js';
import { formatMoney } from '../../common/ModuleShell';

type ActionRequest = { actionType: ReconcileActionType; referenceId: string };

type Props = {
  consistency?: FinancialConsistencyReview;
  allActionableIssues: ActionRequest[];
  actionableFilteredIssues: ActionRequest[];
  batchActionBusy: boolean;
  reconcileBusy: boolean;
  runBatchActions: (actions: ActionRequest[], label: string) => Promise<void>;
};

function Card({ label, value, helper }: { label: string; value: string | number; helper?: string }) {
  return <div className="rounded-3xl border border-slate-800 bg-slate-950/50 p-4"><div className="text-xs text-slate-500">{label}</div><div className="mt-2 text-2xl font-bold text-amber-300">{value}</div>{helper ? <div className="mt-1 text-xs text-slate-400">{helper}</div> : null}</div>;
}

export default function ConsistencySection({ consistency, allActionableIssues, actionableFilteredIssues, batchActionBusy, reconcileBusy, runBatchActions }: Props) {
  return (
    <div className="space-y-6">
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <Card label="المسارات المكسورة" value={consistency?.mismatchCount ?? 0} helper="عدد buckets غير المتطابقة" />
        <Card label="إجمالي الحالات" value={consistency?.issueCount ?? 0} helper="كل حالات المراجعة المفتوحة" />
        <Card label="قابلة للتسوية الآمنة" value={consistency?.actionableIssueCount ?? 0} helper="يمكن تنفيذها مباشرة" />
        <Card label="عالية الخطورة" value={consistency?.severitySummary?.high ?? 0} helper="تحتاج انتباهًا سريعًا" />
      </div>

      <section className="rounded-3xl border border-slate-800 bg-slate-950/50 p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h3 className="text-lg font-bold text-white">ورشة المراجعة والتسوية</h3>
            <p className="mt-1 text-sm text-slate-400">تشغيل التسويات الآمنة مجمعة بدل دفنها وسط تفاصيل التقرير.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button className="rounded-2xl border border-emerald-700 px-4 py-2 text-sm font-semibold text-emerald-200 hover:bg-emerald-950/40 disabled:opacity-50" onClick={() => runBatchActions(allActionableIssues, 'تم تنفيذ كل التسويات الآمنة')} disabled={batchActionBusy || reconcileBusy || !allActionableIssues.length}>تنفيذ كل التسويات الآمنة</button>
            <button className="rounded-2xl border border-slate-700 px-4 py-2 text-sm font-semibold text-slate-200 hover:bg-slate-900 disabled:opacity-50" onClick={() => runBatchActions(actionableFilteredIssues, 'تم تنفيذ التسويات المطابقة للفلاتر')} disabled={batchActionBusy || reconcileBusy || !actionableFilteredIssues.length}>تنفيذ القابل للتسوية حسب الفلاتر</button>
          </div>
        </div>

        <div className={`mt-4 rounded-2xl border px-4 py-4 text-sm ${consistency?.allConsistent ? 'border-emerald-800/50 bg-emerald-950/20 text-emerald-100' : 'border-amber-800/50 bg-amber-950/20 text-amber-100'}`}>
          {consistency?.allConsistent ? 'الوضع المالي متماسك الآن. لا توجد فروق مفتوحة تحتاج تدخلًا.' : `هناك ${consistency?.issueCount ?? 0} حالة مراجعة، منها ${consistency?.actionableIssueCount ?? 0} يمكن التعامل معها آمنًا الآن.`}
        </div>
      </section>

      <section className="rounded-3xl border border-slate-800 bg-slate-950/50 p-5">
        <div className="mb-4">
          <h3 className="text-lg font-bold text-white">لوحة الفروقات</h3>
          <p className="mt-1 text-sm text-slate-400">مقارنة المتوقّع بالفعلي لكل مسار محاسبي.</p>
        </div>
        <div className="grid gap-4 xl:grid-cols-2">
          {(consistency?.buckets ?? []).map((row) => (
            <div key={row.key} className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="font-semibold text-white">{row.label}</div>
                  <div className="mt-1 text-xs text-slate-500">المتوقع {formatMoney(row.expected ?? 0)} • الفعلي {formatMoney(row.actual ?? 0)}</div>
                </div>
                <span className={`rounded-full px-3 py-1 text-xs ${row.ok ? 'bg-emerald-950/40 text-emerald-200' : 'bg-amber-950/40 text-amber-200'}`}>{row.ok ? 'متطابق' : 'يحتاج مراجعة'}</span>
              </div>
              <div className="mt-4 text-sm text-slate-300">الفرق الحالي: <span className="font-semibold text-amber-200">{formatDifference(row.difference ?? 0)}</span></div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

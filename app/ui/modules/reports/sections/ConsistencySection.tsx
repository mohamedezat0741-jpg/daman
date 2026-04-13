import { TableShell, StatGrid, formatMoney } from '../../common/ModuleShell';
import type { FinancialConsistencyReview, ReconcileActionType } from '../../../../shared/types/ipc.js';
import { formatDifference, SectionTitle } from '../shared.js';

type ActionRequest = { actionType: ReconcileActionType; referenceId: string };

type Props = {
  consistency?: FinancialConsistencyReview;
  allActionableIssues: ActionRequest[];
  actionableFilteredIssues: ActionRequest[];
  batchActionBusy: boolean;
  reconcileBusy: boolean;
  runBatchActions: (actions: ActionRequest[], label: string) => Promise<void>;
};

export default function ConsistencySection({
  consistency,
  allActionableIssues,
  actionableFilteredIssues,
  batchActionBusy,
  reconcileBusy,
  runBatchActions
}: Props) {
  return (
    <div className="mb-5 rounded-2xl border border-slate-800 bg-slate-950/40 p-4">
      <SectionTitle>إغلاق مرحلة مراجعة الاتساق</SectionTitle>
      <StatGrid items={[
        { label: 'المسارات المكسورة', value: consistency?.mismatchCount ?? 0 },
        { label: 'إجمالي الحالات', value: consistency?.issueCount ?? 0 },
        { label: 'قابلة للتسوية الآمنة', value: consistency?.actionableIssueCount ?? 0 },
        { label: 'عالية الخطورة', value: consistency?.severitySummary?.high ?? 0 }
      ]} />
      <div className={`mt-4 rounded-xl border p-4 ${consistency?.allConsistent ? 'border-emerald-700 bg-emerald-950/30 text-emerald-200' : 'border-amber-700 bg-amber-950/30 text-amber-100'}`}>
        {consistency?.allConsistent
          ? 'الفحص الحالي نظيف: لا توجد فروقات إجمالية ولا حالات مراجعة مفتوحة.'
          : `الفحص الآن تشخيص حقيقي، وليس تنبيهًا شكليًا. هناك ${consistency?.issueCount ?? 0} حالة فعلية، منها ${consistency?.actionableIssueCount ?? 0} يمكن تسويتها آمنًا مباشرة من هنا.`}
      </div>
      <div className="mt-4 flex flex-wrap gap-3">
        <button
          className="rounded-xl border border-emerald-700 px-4 py-2 text-sm font-semibold text-emerald-200 hover:bg-emerald-950/40 disabled:opacity-50"
          onClick={() => runBatchActions(allActionableIssues, 'تم تنفيذ كل التسويات الآمنة')}
          disabled={batchActionBusy || reconcileBusy || !allActionableIssues.length}
        >
          تنفيذ كل التسويات الآمنة
        </button>
        <button
          className="rounded-xl border border-slate-700 px-4 py-2 text-sm font-semibold text-slate-200 hover:bg-slate-900 disabled:opacity-50"
          onClick={() => runBatchActions(actionableFilteredIssues, 'تم تنفيذ التسويات المطابقة للفلاتر')}
          disabled={batchActionBusy || reconcileBusy || !actionableFilteredIssues.length}
        >
          تنفيذ القابل للتسوية حسب الفلاتر
        </button>
        {(consistency?.actionGroups ?? []).map((group) => (
          <button
            key={group.key}
            className="rounded-xl border border-slate-700 px-4 py-2 text-sm font-semibold text-slate-200 hover:bg-slate-900 disabled:opacity-50"
            onClick={() => runBatchActions(
              (consistency?.issues ?? [])
                .filter((issue) => issue.actionType === group.key && issue.actionable)
                .map((issue) => ({ actionType: issue.actionType as ReconcileActionType, referenceId: String(issue.referenceId) })),
              `${group.label}`
            )}
            disabled={batchActionBusy || reconcileBusy || !group.count}
          >
            {group.label} ({group.count})
          </button>
        ))}
      </div>
      <div className="mt-4">
        <TableShell
          headers={['المسار', 'المتوقع', 'الفعلي', 'الفرق', 'الحالة']}
          emptyText="لا توجد بيانات اتساق بعد"
          rows={(consistency?.buckets ?? []).map((row) => [
            row.label,
            formatMoney(row.expected ?? 0),
            formatMoney(row.actual ?? 0),
            formatDifference(row.difference ?? 0),
            row.ok ? 'متطابق' : 'يحتاج مراجعة'
          ])}
        />
      </div>
    </div>
  );
}

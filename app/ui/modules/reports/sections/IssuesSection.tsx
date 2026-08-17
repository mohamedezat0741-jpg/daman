import type { FinancialConsistencyIssue } from '../../../../shared/types/ipc.js';
import { actionLabelMap, domainLabels, severityLabels, type SeverityFilter, formatDifference } from '../shared.js';
import { formatMoney } from '../../common/ModuleShell';

type Props = {
  severityFilter: SeverityFilter;
  domainFilter: string;
  issueDomains: string[];
  filteredIssues: FinancialConsistencyIssue[];
  issueActionBusyKey: string;
  batchActionBusy: boolean;
  reconcileBusy: boolean;
  setSeverityFilter: (value: SeverityFilter) => void;
  setDomainFilter: (value: string) => void;
  runIssueAction: (issue: FinancialConsistencyIssue) => Promise<void>;
};

export default function IssuesSection({ severityFilter, domainFilter, issueDomains, filteredIssues, issueActionBusyKey, batchActionBusy, reconcileBusy, setSeverityFilter, setDomainFilter, runIssueAction }: Props) {
  return (
    <div className="space-y-6">
      <section className="rounded-3xl border border-slate-800 bg-slate-950/50 p-5">
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-[220px] flex-1">
            <div className="text-sm font-bold text-white">فلاتر المشاكل</div>
            <div className="mt-1 text-sm text-slate-400">اعزل الحالات بسرعة بدل قراءة جدول كامل عشوائي.</div>
          </div>
          <select className="rounded-2xl border border-slate-700 bg-slate-900 px-3 py-3 text-sm" value={severityFilter} onChange={(e) => setSeverityFilter(e.target.value as SeverityFilter)}>
            <option value="all">كل درجات الخطورة</option>
            <option value="high">عالية</option>
            <option value="medium">متوسطة</option>
            <option value="low">منخفضة</option>
          </select>
          <select className="rounded-2xl border border-slate-700 bg-slate-900 px-3 py-3 text-sm" value={domainFilter} onChange={(e) => setDomainFilter(e.target.value)}>
            <option value="all">كل المسارات</option>
            {issueDomains.map((domain) => <option key={domain} value={domain}>{domainLabels[domain] ?? domain}</option>)}
          </select>
        </div>
      </section>

      <div className="grid gap-4">
        {!filteredIssues.length ? <div className="rounded-3xl border border-dashed border-slate-700 bg-slate-950/50 p-6 text-sm text-slate-500">لا توجد حالات مطابقة للفلاتر الحالية.</div> : filteredIssues.map((issue) => (
          <section key={issue.id} className="rounded-3xl border border-slate-800 bg-slate-950/50 p-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`rounded-full px-3 py-1 text-xs ${issue.severity === 'high' ? 'bg-rose-950/40 text-rose-200' : issue.severity === 'medium' ? 'bg-amber-950/40 text-amber-200' : 'bg-slate-900 text-slate-300'}`}>{severityLabels[issue.severity]}</span>
                  <span className="rounded-full border border-slate-700 px-3 py-1 text-xs text-slate-300">{domainLabels[issue.domain] ?? issue.domain}</span>
                </div>
                <h3 className="mt-3 text-lg font-bold text-white">{issue.title}</h3>
                <p className="mt-1 text-sm text-slate-400">{issue.partyName || issue.referenceId}</p>
              </div>
              {issue.actionable && issue.actionType ? <button className="rounded-2xl border border-emerald-700 px-4 py-3 text-sm font-semibold text-emerald-200 hover:bg-emerald-950/40 disabled:opacity-50" onClick={() => runIssueAction(issue)} disabled={issueActionBusyKey === issue.id || batchActionBusy || reconcileBusy}>{issueActionBusyKey === issue.id ? 'جارٍ التنفيذ...' : (issue.actionLabel || actionLabelMap[issue.actionType])}</button> : <div className="rounded-2xl border border-slate-700 px-4 py-3 text-sm text-slate-400">مراجعة يدوية</div>}
            </div>
            <div className="mt-4 grid gap-3 md:grid-cols-3">
              <div className="rounded-2xl border border-slate-800 bg-slate-900/60 px-4 py-3"><div className="text-xs text-slate-500">المتوقع</div><div className="mt-1 font-semibold text-slate-100">{formatMoney(issue.expected ?? 0)}</div></div>
              <div className="rounded-2xl border border-slate-800 bg-slate-900/60 px-4 py-3"><div className="text-xs text-slate-500">الفعلي</div><div className="mt-1 font-semibold text-slate-100">{formatMoney(issue.actual ?? 0)}</div></div>
              <div className="rounded-2xl border border-slate-800 bg-slate-900/60 px-4 py-3"><div className="text-xs text-slate-500">الفرق</div><div className="mt-1 font-semibold text-amber-200">{formatDifference(issue.difference ?? 0)}</div></div>
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}

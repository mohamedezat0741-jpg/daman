import { TableShell, formatMoney } from '../../common/ModuleShell';
import type { FinancialConsistencyIssue } from '../../../../shared/types/ipc.js';
import { actionLabelMap, domainLabels, SectionTitle, severityLabels, type SeverityFilter, formatDifference } from '../shared.js';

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

export default function IssuesSection({
  severityFilter,
  domainFilter,
  issueDomains,
  filteredIssues,
  issueActionBusyKey,
  batchActionBusy,
  reconcileBusy,
  setSeverityFilter,
  setDomainFilter,
  runIssueAction
}: Props) {
  return (
    <div className="mb-5 rounded-2xl border border-slate-800 bg-slate-950/40 p-4">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <SectionTitle>فلترة حالات المراجعة</SectionTitle>
        <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm" value={severityFilter} onChange={(e) => setSeverityFilter(e.target.value as SeverityFilter)}>
          <option value="all">كل درجات الخطورة</option>
          <option value="high">عالية</option>
          <option value="medium">متوسطة</option>
          <option value="low">منخفضة</option>
        </select>
        <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm" value={domainFilter} onChange={(e) => setDomainFilter(e.target.value)}>
          <option value="all">كل المسارات</option>
          {issueDomains.map((domain) => <option key={domain} value={domain}>{domainLabels[domain] ?? domain}</option>)}
        </select>
      </div>
      <TableShell
        headers={['الخطورة', 'المسار', 'الحالة', 'الطرف', 'المتوقع', 'الفعلي', 'الفرق', 'الإجراء']}
        emptyText="لا توجد حالات مطابقة للفلاتر"
        rows={filteredIssues.map((issue) => [
          severityLabels[issue.severity],
          domainLabels[issue.domain] ?? issue.domain,
          issue.title,
          issue.partyName || issue.referenceId,
          formatMoney(issue.expected ?? 0),
          formatMoney(issue.actual ?? 0),
          formatDifference(issue.difference ?? 0),
          issue.actionable && issue.actionType ? (
            <button
              className="rounded-lg border border-emerald-700 px-3 py-1 text-xs font-semibold text-emerald-200 hover:bg-emerald-950/40 disabled:opacity-50"
              onClick={() => runIssueAction(issue)}
              disabled={issueActionBusyKey === issue.id || batchActionBusy || reconcileBusy}
            >
              {issueActionBusyKey === issue.id ? 'جارٍ التنفيذ...' : (issue.actionLabel || actionLabelMap[issue.actionType])}
            </button>
          ) : 'مراجعة يدوية'
        ])}
      />
    </div>
  );
}

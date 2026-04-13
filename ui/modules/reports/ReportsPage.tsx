import { lazy, Suspense, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ModuleShell } from '../common/ModuleShell';
import type { FinanceOverview, FinancialConsistencyBucket, FinancialConsistencyReview, ReportsOverview, ReconcileActionType } from '../../../shared/types/ipc.js';
import { ensureOk, type ActionRequest, actionLabelMap, type DetailGroup, type SeverityFilter } from './shared.js';

const OverviewSection = lazy(() => import('./sections/OverviewSection.js'));
const ConsistencySection = lazy(() => import('./sections/ConsistencySection.js'));
const IssuesSection = lazy(() => import('./sections/IssuesSection.js'));
const DrilldownsSection = lazy(() => import('./sections/DrilldownsSection.js'));

function SectionFallback() {
  return <div className="mb-5 rounded-2xl border border-slate-800 bg-slate-950/40 p-4 text-sm text-slate-400">جارٍ تحميل القسم...</div>;
}

export function ReportsPage() {
  const [pdfMessage, setPdfMessage] = useState('');
  const [csvMessage, setCsvMessage] = useState('');
  const [actionMessage, setActionMessage] = useState('');
  const [severityFilter, setSeverityFilter] = useState<SeverityFilter>('all');
  const [domainFilter, setDomainFilter] = useState('all');
  const [reconcileBusy, setReconcileBusy] = useState(false);
  const [issueActionBusyKey, setIssueActionBusyKey] = useState('');
  const [batchActionBusy, setBatchActionBusy] = useState(false);

  const reportsQuery = useQuery({
    queryKey: ['reports'],
    queryFn: async () => ensureOk<ReportsOverview>(await window.daman.getReportsOverview())
  });

  const financeQuery = useQuery({
    queryKey: ['reports-finance'],
    queryFn: async () => ensureOk<FinanceOverview>(await window.daman.getFinanceOverview())
  });

  const consistencyQuery = useQuery({
    queryKey: ['reports-consistency-review'],
    queryFn: async () => ensureOk<FinancialConsistencyReview>(await window.daman.getFinancialConsistencyReview())
  });

  async function refreshAll() {
    await Promise.all([reportsQuery.refetch(), financeQuery.refetch(), consistencyQuery.refetch()]);
  }

  async function exportFinancePdf() {
    setPdfMessage('');
    const result = await window.daman.exportFinanceOverviewPdf('system');
    if (!result.ok) {
      setPdfMessage(result.error || 'تعذر إنشاء ملف PDF.');
      return;
    }
    const filePath = result.data?.filePath || '';
    setPdfMessage(filePath ? `تم إنشاء ملف PDF: ${filePath}` : 'تم إنشاء ملف PDF بنجاح.');
  }

  async function exportConsistencyCsv() {
    setCsvMessage('');
    const result = await window.daman.exportFinancialConsistencyCsv('system');
    if (!result.ok) {
      setCsvMessage(result.error || 'تعذر إنشاء ملف CSV.');
      return;
    }
    const filePath = result.data?.filePath || '';
    setCsvMessage(filePath ? `تم إنشاء ملف CSV: ${filePath}` : 'تم إنشاء ملف CSV بنجاح.');
  }

  async function reconcileSafe(scope: 'customers' | 'suppliers' | 'all') {
    setReconcileBusy(true);
    setActionMessage('');
    try {
      const result = await window.daman.reconcileSafeFinancialBalances(scope);
      if (!result.ok) {
        setActionMessage(result.error || 'تعذر تنفيذ المزامنة الآمنة.');
        return;
      }
      const data = result.data;
      setActionMessage(`تمت المزامنة: ${data?.customersUpdated ?? 0} عميل، ${data?.suppliersUpdated ?? 0} مورد، بإجمالي فرق ${Math.abs(data?.totalDifferenceAbs ?? 0).toFixed(2)}.`);
      await refreshAll();
    } finally {
      setReconcileBusy(false);
    }
  }

  async function runIssueAction(issue: FinancialConsistencyReview['issues'][number]) {
    if (!issue.actionable || !issue.actionType || !issue.referenceId) return;
    setIssueActionBusyKey(String(issue.id ?? ''));
    setActionMessage('');
    try {
      const result = await window.daman.reconcileFinancialIssueAction({
        actionType: issue.actionType,
        referenceId: String(issue.referenceId)
      });
      if (!result.ok) {
        setActionMessage(result.error || 'تعذر تنفيذ الإجراء.');
        return;
      }
      const data = result.data;
      const title = issue.actionLabel || actionLabelMap[issue.actionType] || 'تم تنفيذ الإجراء';
      const state = data?.changed ? `تم تحديث الفرق ${Math.abs(data?.difference ?? 0).toFixed(2)}.` : 'لا يوجد فرق حاليًا، لم يتم تعديل شيء.';
      setActionMessage(`${title} — ${state}`);
      await refreshAll();
    } finally {
      setIssueActionBusyKey('');
    }
  }

  async function runBatchActions(actions: ActionRequest[], label: string) {
    if (!actions.length) {
      setActionMessage('لا توجد حالات قابلة للتنفيذ الآن.');
      return;
    }
    setBatchActionBusy(true);
    setActionMessage('');
    try {
      const result = await window.daman.reconcileFinancialIssueActionsBatch(actions);
      if (!result.ok) {
        setActionMessage(result.error || 'تعذر تنفيذ التسويات المجمعة.');
        return;
      }
      const data = result.data;
      setActionMessage(`${label}: تم تنفيذ ${data?.executedCount ?? 0} إجراء، وتعديل ${data?.changedCount ?? 0} حالة، وتخطي ${data?.skippedCount ?? 0}، بإجمالي فرق ${Math.abs(data?.totalDifferenceAbs ?? 0).toFixed(2)}.`);
      await refreshAll();
    } finally {
      setBatchActionBusy(false);
    }
  }

  const overview = reportsQuery.data;
  const finance = financeQuery.data;
  const consistency = consistencyQuery.data;
  const loading = reportsQuery.isLoading || financeQuery.isLoading || consistencyQuery.isLoading;
  const combinedError = (reportsQuery.error || financeQuery.error || consistencyQuery.error) as Error | null;

  const issueDomains = useMemo(
    () => Array.from(new Set((consistency?.issues ?? []).map((row) => String(row.domain ?? 'other')))),
    [consistency]
  );

  const filteredIssues = useMemo(() => {
    return (consistency?.issues ?? []).filter((row) => {
      if (severityFilter !== 'all' && String(row.severity ?? '') !== severityFilter) return false;
      if (domainFilter !== 'all' && String(row.domain ?? '') !== domainFilter) return false;
      return true;
    });
  }, [consistency, severityFilter, domainFilter]);

  const actionableFilteredIssues = useMemo(() => {
    return filteredIssues
      .filter((row) => row.actionable && row.actionType && row.referenceId)
      .map((row) => ({ actionType: row.actionType as ReconcileActionType, referenceId: String(row.referenceId) }));
  }, [filteredIssues]);

  const allActionableIssues = useMemo(() => {
    return (consistency?.issues ?? [])
      .filter((row) => row.actionable && row.actionType && row.referenceId)
      .map((row) => ({ actionType: row.actionType as ReconcileActionType, referenceId: String(row.referenceId) }));
  }, [consistency]);

  const detailGroups = useMemo<Array<[string, DetailGroup]>>(() => {
    const bucketMap = new Map<string, FinancialConsistencyBucket>();
    for (const bucket of consistency?.buckets ?? []) bucketMap.set(String(bucket.key ?? ''), bucket);
    const groups = new Map<string, DetailGroup>();
    for (const detail of consistency?.bucketDetails ?? []) {
      const key = String(detail.bucketKey ?? 'other');
      if (!groups.has(key)) groups.set(key, { bucket: bucketMap.get(key), expected: [], actual: [] });
      const group = groups.get(key)!;
      if (detail.side === 'expected') group.expected.push(detail);
      else group.actual.push(detail);
    }
    return Array.from(groups.entries());
  }, [consistency]);

  return (
    <ModuleShell title="التقارير" subtitle="لوحة مالية وتشغيلية أعمق مع مراجعة اتساق قابلة للتشخيص والتنفيذ الآمن.">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <button className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-500" onClick={exportFinancePdf}>تصدير الملخص المالي PDF</button>
        <button className="rounded-xl border border-slate-700 px-4 py-2 text-sm font-semibold text-slate-100 hover:bg-slate-900" onClick={exportConsistencyCsv}>تصدير مراجعة الاتساق CSV</button>
        <button className="rounded-xl border border-amber-700 px-4 py-2 text-sm font-semibold text-amber-200 hover:bg-amber-950/40 disabled:opacity-50" onClick={() => reconcileSafe('all')} disabled={reconcileBusy || batchActionBusy}>مزامنة آمنة لكل الأرصدة</button>
        <button className="rounded-xl border border-slate-700 px-4 py-2 text-sm font-semibold text-slate-200 hover:bg-slate-900 disabled:opacity-50" onClick={() => reconcileSafe('customers')} disabled={reconcileBusy || batchActionBusy}>مزامنة العملاء فقط</button>
        <button className="rounded-xl border border-slate-700 px-4 py-2 text-sm font-semibold text-slate-200 hover:bg-slate-900 disabled:opacity-50" onClick={() => reconcileSafe('suppliers')} disabled={reconcileBusy || batchActionBusy}>مزامنة الموردين فقط</button>
      </div>
      {(pdfMessage || csvMessage || actionMessage) && (
        <div className="mb-4 grid gap-2">
          {pdfMessage && <div className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-300">{pdfMessage}</div>}
          {csvMessage && <div className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-300">{csvMessage}</div>}
          {actionMessage && <div className="rounded-xl border border-amber-700 bg-amber-950/30 px-3 py-2 text-xs text-amber-100">{actionMessage}</div>}
        </div>
      )}
      {loading && <div className="mb-5 rounded-xl border border-slate-800 bg-slate-950 p-4 text-slate-400">جارٍ تحميل التقارير...</div>}
      {combinedError && <div className="mb-5 rounded-xl border border-rose-700 bg-rose-950/40 p-4 text-rose-200">{combinedError.message}</div>}

      <Suspense fallback={<SectionFallback />}>
        <OverviewSection overview={overview} finance={finance} />
      </Suspense>
      <Suspense fallback={<SectionFallback />}>
        <ConsistencySection
          consistency={consistency}
          allActionableIssues={allActionableIssues}
          actionableFilteredIssues={actionableFilteredIssues}
          batchActionBusy={batchActionBusy}
          reconcileBusy={reconcileBusy}
          runBatchActions={runBatchActions}
        />
      </Suspense>
      <Suspense fallback={<SectionFallback />}>
        <IssuesSection
          severityFilter={severityFilter}
          domainFilter={domainFilter}
          issueDomains={issueDomains}
          filteredIssues={filteredIssues}
          issueActionBusyKey={issueActionBusyKey}
          batchActionBusy={batchActionBusy}
          reconcileBusy={reconcileBusy}
          setSeverityFilter={setSeverityFilter}
          setDomainFilter={setDomainFilter}
          runIssueAction={runIssueAction}
        />
      </Suspense>
      <Suspense fallback={<SectionFallback />}>
        <DrilldownsSection detailGroups={detailGroups} finance={finance} />
      </Suspense>
    </ModuleShell>
  );
}

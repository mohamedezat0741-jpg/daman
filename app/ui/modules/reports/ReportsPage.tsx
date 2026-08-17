import { lazy, Suspense, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ModuleShell } from '../common/ModuleShell';
import type {
  FinanceOverview,
  FinancialConsistencyBucket,
  FinancialConsistencyReview,
  ReportComparisonMode,
  ReportDrilldownMetric,
  ReportFilters,
  ReportsOverview,
  ReconcileActionType
} from '../../../shared/types/ipc.js';
import { ensureOk, type ActionRequest, actionLabelMap, type DetailGroup, type SeverityFilter } from './shared.js';
import { ReportsSidebar, type ReportsSectionKey } from './components/ReportsSidebar';
import { ReportsHeader } from './components/ReportsHeader';
import { ReportDateFilterBar } from './components/ReportDateFilterBar';
import { resolveComparisonFilters } from './report-comparison.utils.js';
import { buildDateRange, normalizeReportFilters } from './report-filter.utils.js';

const ExecutiveSection = lazy(() => import('./sections/Executive/ExecutiveSection.js'));
const SalesSection = lazy(() => import('./sections/SalesSection.js'));
const FinanceSection = lazy(() => import('./sections/Finance/FinanceSection.js'));
const InventorySection = lazy(() => import('./sections/InventorySection.js'));
const ConsistencySection = lazy(() => import('./sections/ConsistencySection.js'));
const IssuesSection = lazy(() => import('./sections/IssuesSection.js'));
const DrilldownsSection = lazy(() => import('./sections/DrilldownsSection.js'));

function SectionFallback() {
  return <div className="rounded-2xl border border-slate-800 bg-slate-950/40 p-4 text-sm text-slate-400">جارٍ تحميل القسم...</div>;
}

const sectionCopy: Record<ReportsSectionKey, { title: string; description: string }> = {
  executive: {
    title: 'الملخص التنفيذي',
    description: 'لوحة قيادة سريعة للإدارة تعرض أهم الأرقام والتنبيهات وحالة النقدية بدون إغراق في التفاصيل.'
  },
  sales: {
    title: 'تقارير المبيعات',
    description: 'تحليل المبيعات وطرق الدفع وأداء المستخدمين والأصناف الأعلى حركة داخل نفس الفترة المحددة.'
  },
  finance: {
    title: 'القسم المالي',
    description: 'الربحية والهوامش والتدفق النقدي وتحليل الربح والخسارة داخل طبقة مالية موحدة.'
  },
  inventory: {
    title: 'تقارير المخزون',
    description: 'ملخص المنتجات، ربحية الأصناف، التنبيهات، والحركة الراكدة داخل نفس فترة التقرير.'
  },
  consistency: {
    title: 'الاتساق والمراجعة',
    description: 'تشغيل التسويات الآمنة ومراجعة فروقات العملاء والموردين والقيود الداعمة.'
  },
  issues: {
    title: 'سجل المشاكل المالية',
    description: 'عرض الحالات القابلة للتنفيذ مباشرة مع تصفية حسب الشدة والنطاق.'
  },
  drilldowns: {
    title: 'التفاصيل المتعمقة',
    description: 'تفصيل القيود والحركات عند الحاجة بنفس الفترة الحالية وبدون كسر سياق التقرير.'
  }
};

export function ReportsPage() {
  const navigate = useNavigate();
  const [activeSection, setActiveSection] = useState<ReportsSectionKey>('executive');
  const [pdfMessage, setPdfMessage] = useState('');
  const [csvMessage, setCsvMessage] = useState('');
  const [actionMessage, setActionMessage] = useState('');
  const [severityFilter, setSeverityFilter] = useState<SeverityFilter>('all');
  const [domainFilter, setDomainFilter] = useState('all');
  const [reconcileBusy, setReconcileBusy] = useState(false);
  const [issueActionBusyKey, setIssueActionBusyKey] = useState('');
  const [batchActionBusy, setBatchActionBusy] = useState(false);
  const [reportFilters, setReportFilters] = useState<ReportFilters>(buildDateRange('thisMonth'));
  const [compareMode, setCompareMode] = useState<ReportComparisonMode>('none');
  const [selectedDrilldownMetric, setSelectedDrilldownMetric] = useState<ReportDrilldownMetric>('sales');

  const normalizedFilters = useMemo(() => normalizeReportFilters(reportFilters).filters, [reportFilters]);
  const previousFilters = useMemo(() => resolveComparisonFilters(normalizedFilters, compareMode), [compareMode, normalizedFilters]);

  const reportsQuery = useQuery({
    queryKey: ['reports', normalizedFilters],
    queryFn: async () => ensureOk<ReportsOverview>(await window.daman.getReportsOverview(normalizedFilters)),
    keepPreviousData: true
  });

  const financeQuery = useQuery({
    queryKey: ['reports-finance', normalizedFilters],
    queryFn: async () => ensureOk<FinanceOverview>(await window.daman.getFinanceOverview(normalizedFilters)),
    keepPreviousData: true
  });

  const consistencyQuery = useQuery({
    queryKey: ['reports-consistency-review', normalizedFilters],
    queryFn: async () => ensureOk<FinancialConsistencyReview>(await window.daman.getFinancialConsistencyReview(normalizedFilters)),
    keepPreviousData: true
  });

  const previousReportsQuery = useQuery({
    queryKey: ['reports', 'previous', normalizedFilters, compareMode],
    queryFn: async () => ensureOk<ReportsOverview>(await window.daman.getReportsOverview(previousFilters ?? {})),
    enabled: compareMode !== 'none' && Boolean(previousFilters?.from && previousFilters?.to),
    keepPreviousData: true
  });

  const previousFinanceQuery = useQuery({
    queryKey: ['reports-finance', 'previous', normalizedFilters, compareMode],
    queryFn: async () => ensureOk<FinanceOverview>(await window.daman.getFinanceOverview(previousFilters ?? {})),
    enabled: compareMode !== 'none' && Boolean(previousFilters?.from && previousFilters?.to),
    keepPreviousData: true
  });

  async function refreshAll() {
    await Promise.all([reportsQuery.refetch(), financeQuery.refetch(), consistencyQuery.refetch()]);
  }

  async function exportFinancePdf() {
    setPdfMessage('');
    const result = await window.daman.exportFinanceOverviewPdf(normalizedFilters, 'system');
    if (!result.ok) {
      setPdfMessage(result.error || 'تعذر إنشاء ملف PDF.');
      return;
    }
    const filePath = result.data?.filePath || '';
    setPdfMessage(filePath ? `تم إنشاء ملف PDF: ${filePath}` : 'تم إنشاء ملف PDF بنجاح.');
  }

  async function exportOverviewPdf() {
    setPdfMessage('');
    const result = await window.daman.exportReportsOverviewPdf(normalizedFilters, 'system');
    if (!result.ok) {
      setPdfMessage(result.error || 'تعذر إنشاء ملف PDF.');
      return;
    }
    const filePath = result.data?.filePath || '';
    setPdfMessage(filePath ? `تم إنشاء ملف PDF: ${filePath}` : 'تم إنشاء ملف PDF بنجاح.');
  }

  async function exportOverviewCsv() {
    setCsvMessage('');
    const result = await window.daman.exportReportsOverviewCsv(normalizedFilters);
    if (!result.ok) {
      setCsvMessage(result.error || 'تعذر إنشاء ملف CSV.');
      return;
    }
    const filePath = result.data?.filePath || '';
    setCsvMessage(filePath ? `تم إنشاء ملف CSV: ${filePath}` : 'تم إنشاء ملف CSV بنجاح.');
  }

  async function exportConsistencyCsv() {
    setCsvMessage('');
    const result = await window.daman.exportFinancialConsistencyCsv(normalizedFilters, 'system');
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
      setActionMessage(
        `تمت المزامنة: ${data?.customersUpdated ?? 0} عميل، ${data?.suppliersUpdated ?? 0} مورد، بإجمالي فرق ${Math.abs(data?.totalDifferenceAbs ?? 0).toFixed(2)}.`
      );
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
      const state = data?.changed
        ? `تم تحديث الفرق ${Math.abs(data?.difference ?? 0).toFixed(2)}.`
        : 'لا يوجد فرق حاليًا، لم يتم تعديل شيء.';
      setActionMessage(`${title} - ${state}`);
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
      setActionMessage(
        `${label}: تم تنفيذ ${data?.executedCount ?? 0} إجراء، وتعديل ${data?.changedCount ?? 0} حالة، وتخطي ${data?.skippedCount ?? 0}، بإجمالي فرق ${Math.abs(data?.totalDifferenceAbs ?? 0).toFixed(2)}.`
      );
      await refreshAll();
    } finally {
      setBatchActionBusy(false);
    }
  }

  function openDrilldown(metric: ReportDrilldownMetric) {
    setSelectedDrilldownMetric(metric);
    setActiveSection('drilldowns');
  }

  const overview = reportsQuery.data;
  const finance = financeQuery.data;
  const consistency = consistencyQuery.data;
  const previousOverview = previousReportsQuery.data;
  const previousFinance = previousFinanceQuery.data;
  const loading = reportsQuery.isLoading || financeQuery.isLoading || consistencyQuery.isLoading;
  const combinedError = (reportsQuery.error || financeQuery.error || consistencyQuery.error) as Error | null;

  const quickActions = [
    { label: 'فتح نقطة البيع', path: '/pos' },
    { label: 'فتح المنتجات', path: '/products' },
    { label: 'إضافة طلب شراء', path: '/purchases' },
    { label: 'تسجيل مصروف', path: '/expenses' },
    { label: 'فتح تسوية درج', path: '/drawer-settlement' }
  ];

  const issueDomains = useMemo(
    () => Array.from(new Set((consistency?.issues ?? []).map((row) => String(row.domain ?? 'other')))),
    [consistency]
  );
  const filteredIssues = useMemo(
    () =>
      (consistency?.issues ?? []).filter(
        (row) => (severityFilter === 'all' || String(row.severity ?? '') === severityFilter) && (domainFilter === 'all' || String(row.domain ?? '') === domainFilter)
      ),
    [consistency, severityFilter, domainFilter]
  );
  const actionableFilteredIssues = useMemo(
    () =>
      filteredIssues
        .filter((row) => row.actionable && row.actionType && row.referenceId)
        .map((row) => ({ actionType: row.actionType as ReconcileActionType, referenceId: String(row.referenceId) })),
    [filteredIssues]
  );
  const allActionableIssues = useMemo(
    () =>
      (consistency?.issues ?? [])
        .filter((row) => row.actionable && row.actionType && row.referenceId)
        .map((row) => ({ actionType: row.actionType as ReconcileActionType, referenceId: String(row.referenceId) })),
    [consistency]
  );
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

  const headerActions =
    activeSection === 'finance' ? (
      <div className="flex flex-wrap gap-2">
        <button className="rounded-xl border border-slate-700 px-4 py-2 text-sm font-semibold text-slate-100 hover:bg-slate-900" onClick={exportOverviewCsv}>
          تصدير CSV
        </button>
        <button className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-500" onClick={exportFinancePdf}>
          تصدير PDF مالي
        </button>
      </div>
    ) : activeSection === 'executive' || activeSection === 'sales' || activeSection === 'inventory' ? (
      <div className="flex flex-wrap gap-2">
        <button className="rounded-xl border border-slate-700 px-4 py-2 text-sm font-semibold text-slate-100 hover:bg-slate-900" onClick={exportOverviewCsv}>
          تصدير CSV
        </button>
        <button className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-500" onClick={exportOverviewPdf}>
          تصدير PDF
        </button>
      </div>
    ) : activeSection === 'consistency' || activeSection === 'issues' || activeSection === 'drilldowns' ? (
      <>
        <button className="rounded-xl border border-slate-700 px-4 py-2 text-sm font-semibold text-slate-100 hover:bg-slate-900" onClick={exportConsistencyCsv}>
          تصدير CSV
        </button>
        <button
          className="rounded-xl border border-amber-700 px-4 py-2 text-sm font-semibold text-amber-200 hover:bg-amber-950/40 disabled:opacity-50"
          onClick={() => reconcileSafe('all')}
          disabled={reconcileBusy || batchActionBusy}
        >
          مزامنة آمنة
        </button>
      </>
    ) : null;

  return (
    <ModuleShell title="التقارير" subtitle="تقسيم التقارير إلى مساحات استخدام واضحة بدل تجميع كل شيء في صفحة واحدة.">
      {(pdfMessage || csvMessage || actionMessage) && (
        <div className="mb-4 grid gap-2">
          {pdfMessage && <div className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-300">{pdfMessage}</div>}
          {csvMessage && <div className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-300">{csvMessage}</div>}
          {actionMessage && <div className="rounded-xl border border-amber-700 bg-amber-950/30 px-3 py-2 text-xs text-amber-100">{actionMessage}</div>}
        </div>
      )}

      {loading && <div className="mb-5 rounded-xl border border-slate-800 bg-slate-950 p-4 text-slate-400">جارٍ تحميل التقارير...</div>}
      {combinedError && <div className="mb-5 rounded-xl border border-rose-700 bg-rose-950/40 p-4 text-rose-200">{combinedError.message}</div>}

      <div className="mb-5">
        <ReportDateFilterBar
          filters={normalizedFilters}
          compareMode={compareMode}
          onFiltersChange={setReportFilters}
          onCompareModeChange={(mode) => {
            setCompareMode(mode);
            setReportFilters((current) => ({ ...current, compare: mode === 'none' ? undefined : mode }));
          }}
          onRefresh={refreshAll}
        />
      </div>

      <div className="grid gap-5 xl:grid-cols-[280px_minmax(0,1fr)]">
        <ReportsSidebar activeSection={activeSection} onChange={setActiveSection} />
        <div>
          <ReportsHeader title={sectionCopy[activeSection].title} description={sectionCopy[activeSection].description} actions={headerActions} />

          <section className="mb-5 rounded-3xl border border-slate-800/80 bg-slate-950/70 p-4 shadow-inner shadow-black/10">
            <div className="flex flex-wrap items-center gap-3">
              {quickActions.map((action) => (
                <button
                  key={action.path}
                  type="button"
                  className="rounded-2xl border border-slate-700 bg-slate-900 px-4 py-2 text-sm font-semibold text-slate-100 transition hover:border-emerald-500 hover:bg-slate-800"
                  onClick={() => navigate(action.path, { state: { reportFilters: normalizedFilters } })}
                >
                  {action.label}
                </button>
              ))}
            </div>
            <p className="mt-3 text-sm text-slate-400">استخدم نفس الفلاتر الحالية للانتقال إلى الخدمة المناسبة دون فقدان سياق التحليل.</p>
          </section>

          <Suspense fallback={<SectionFallback />}>
            {activeSection === 'executive' && (
              <ExecutiveSection
                overview={overview}
                finance={finance}
                previousOverview={previousOverview}
                previousFinance={previousFinance}
                onOpenDrilldown={openDrilldown}
                selectedDrilldownMetric={selectedDrilldownMetric}
              />
            )}
            {activeSection === 'sales' && <SalesSection overview={overview} finance={finance} />}
            {activeSection === 'finance' && <FinanceSection finance={finance} previousFinance={previousFinance} />}
            {activeSection === 'inventory' && <InventorySection overview={overview} finance={finance} />}
            {activeSection === 'consistency' && (
              <ConsistencySection
                consistency={consistency}
                allActionableIssues={allActionableIssues}
                actionableFilteredIssues={actionableFilteredIssues}
                batchActionBusy={batchActionBusy}
                reconcileBusy={reconcileBusy}
                runBatchActions={runBatchActions}
              />
            )}
            {activeSection === 'issues' && (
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
            )}
            {activeSection === 'drilldowns' && (
              <DrilldownsSection
                detailGroups={detailGroups}
                finance={finance}
                consistency={consistency}
                filters={normalizedFilters}
                selectedMetric={selectedDrilldownMetric}
                onMetricChange={setSelectedDrilldownMetric}
              />
            )}
          </Suspense>
        </div>
      </div>
    </ModuleShell>
  );
}

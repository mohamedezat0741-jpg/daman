import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type {
  FeasibilityAnalysis,
  FeasibilityAnalysisFilters,
  FeasibilityProductRow,
  QueryResult
} from '../../../shared/types/ipc.js';
import { ProductDetailsDrawer } from './components/ProductDetailsDrawer.js';
import {
  ConfidenceBadge,
  EmptyState,
  Metric,
  Section,
  SimpleBarChart,
  SimpleDonut,
  StatusBadge,
  cx,
  formatConfidenceLevel,
  formatMoney,
  formatNumber,
  formatPct,
  formatStatusLabel
} from './components/feasibility-ui.js';
import { buildScenarioDefaults, useFeasibilityScenario } from './hooks/useFeasibilityScenario.js';

type PresetKey = 'today' | 'yesterday' | 'last7Days' | 'last30Days' | 'thisMonth' | 'previousMonth' | 'custom';

const PRESETS: Array<{ key: PresetKey; label: string }> = [
  { key: 'today', label: 'اليوم' },
  { key: 'yesterday', label: 'أمس' },
  { key: 'last7Days', label: 'آخر 7 أيام' },
  { key: 'last30Days', label: 'آخر 30 يوم' },
  { key: 'thisMonth', label: 'هذا الشهر' },
  { key: 'previousMonth', label: 'الشهر السابق' },
  { key: 'custom', label: 'مخصص' }
];

function ensureOk<T>(result: QueryResult<T>) {
  if (!result.ok) throw new Error(result.error || 'تعذر تحميل دراسة الجدوى.');
  return result.data as T;
}

function queryDate(date: Date) {
  return date.toISOString().slice(0, 10);
}

function buildDateRange(preset: Exclude<PresetKey, 'custom'>, now = new Date()) {
  const today = queryDate(now);
  if (preset === 'today') return { from: today, to: today };
  if (preset === 'yesterday') {
    const date = new Date(now);
    date.setDate(now.getDate() - 1);
    const value = queryDate(date);
    return { from: value, to: value };
  }
  if (preset === 'last7Days') {
    const from = new Date(now);
    from.setDate(now.getDate() - 6);
    return { from: queryDate(from), to: today };
  }
  if (preset === 'last30Days') {
    const from = new Date(now);
    from.setDate(now.getDate() - 29);
    return { from: queryDate(from), to: today };
  }
  if (preset === 'thisMonth') {
    return { from: queryDate(new Date(now.getFullYear(), now.getMonth(), 1)), to: today };
  }
  return {
    from: queryDate(new Date(now.getFullYear(), now.getMonth() - 1, 1)),
    to: queryDate(new Date(now.getFullYear(), now.getMonth(), 0))
  };
}

function downloadScenarioCsv(subject: string, rows: Array<[string, string, string, string]>) {
  const lines = [
    ['metric', 'before', 'after', 'delta'],
    ...rows
  ].map((row) => row.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(','));
  const blob = new Blob([`\ufeff# ${subject}\n${lines.join('\n')}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `feasibility-simulation-${Date.now()}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

export function FeasibilityPage() {
  const initialRange = useMemo(() => buildDateRange('last30Days'), []);
  const [preset, setPreset] = useState<PresetKey>('last30Days');
  const [filters, setFilters] = useState<Required<Pick<FeasibilityAnalysisFilters, 'from' | 'to'>>>(initialRange);
  const [selectedProductId, setSelectedProductId] = useState<string | null>(null);
  const [drawerProductId, setDrawerProductId] = useState<string | null>(null);

  const analysisQuery = useQuery({
    queryKey: ['feasibility-analysis-phase3', filters],
    queryFn: async () => ensureOk<FeasibilityAnalysis>(await window.daman.getFeasibilityAnalysis(filters)),
    placeholderData: (previous) => previous,
    staleTime: 30_000
  });

  const analysis = analysisQuery.data;
  const selectedProduct = useMemo(
    () => analysis?.productDetails.find((product) => product.productId === selectedProductId) ?? null,
    [analysis, selectedProductId]
  );
  const drawerProduct = useMemo(
    () => analysis?.productDetails.find((product) => product.productId === drawerProductId) ?? null,
    [analysis, drawerProductId]
  );

  useEffect(() => {
    if (!analysis?.productDetails.length) return;
    if (selectedProductId && analysis.productDetails.some((item) => item.productId === selectedProductId)) return;
    const candidate = analysis.healthDashboard.topRiskProducts[0]
      ?? analysis.productProfitability.topProfitProducts[0]
      ?? analysis.productDetails[0];
    if (candidate) setSelectedProductId(candidate.productId);
  }, [analysis?.generatedAt, analysis?.productDetails.length, selectedProductId]);

  const scenario = useFeasibilityScenario(filters, selectedProduct);

  useEffect(() => {
    if (!selectedProduct) return;
    scenario.setForm(buildScenarioDefaults(selectedProduct));
  }, [selectedProduct?.productId]);

  function applyPreset(key: PresetKey) {
    setPreset(key);
    if (key !== 'custom') setFilters(buildDateRange(key));
  }

  const hasSalesInPeriod = Boolean(analysis && analysis.financialHealth.invoicesCount > 0);
  const healthItems = analysis ? [
    { label: 'ممتاز', value: analysis.healthDashboard.excellentCount, status: 'excellent' },
    { label: 'مربح', value: analysis.healthDashboard.profitableCount, status: 'profitable' },
    { label: 'مستقر', value: analysis.healthDashboard.stableCount, status: 'stable' },
    { label: 'ضعيف', value: analysis.healthDashboard.weakCount, status: 'weak' },
    { label: 'راكد', value: analysis.healthDashboard.stagnantCount, status: 'stagnant' },
    { label: 'خطر', value: analysis.healthDashboard.riskCount, status: 'risk' },
    { label: 'خاسر', value: analysis.healthDashboard.lossCount, status: 'loss' }
  ] : [];

  return (
    <div className="space-y-5" dir="rtl">
      <header className="rounded-2xl border border-slate-800 bg-slate-950/75 p-5">
        <div className="text-xs font-semibold uppercase tracking-[0.18em] text-emerald-300/80">Business Intelligence</div>
        <h1 className="mt-2 text-3xl font-black text-white">دراسة الجدوى</h1>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-300">
          قراءة ربحية النشاط والمخزون والمنتجات من منظور القرار، لا من منظور عرض الأرقام فقط.
        </p>

        <div className="mt-4 flex flex-wrap gap-2">
          {PRESETS.map((item) => (
            <button
              key={item.key}
              onClick={() => applyPreset(item.key)}
              className={cx(
                'rounded-lg border px-3 py-2 text-sm',
                preset === item.key
                  ? 'border-emerald-500/30 bg-emerald-950/30 text-emerald-100'
                  : 'border-slate-700 bg-slate-900/70 text-slate-300'
              )}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="mt-4 grid gap-3 md:grid-cols-2">
          <label className="text-sm text-slate-300">
            من
            <input
              type="date"
              value={filters.from}
              onChange={(event) => {
                setPreset('custom');
                setFilters((current) => ({ ...current, from: event.target.value }));
              }}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-slate-100"
            />
          </label>
          <label className="text-sm text-slate-300">
            إلى
            <input
              type="date"
              value={filters.to}
              onChange={(event) => {
                setPreset('custom');
                setFilters((current) => ({ ...current, to: event.target.value }));
              }}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-slate-100"
            />
          </label>
        </div>
      </header>

      {analysisQuery.isLoading && <EmptyState text="جارٍ تحميل دراسة الجدوى..." />}
      {analysisQuery.error instanceof Error && <EmptyState text={analysisQuery.error.message} />}

      {analysis && (
        <>
          {analysis.dataQuality.warnings.length > 0 && (
            <Section title="Warnings">
              <div className="space-y-3">
                {analysis.dataQuality.warnings.map((warning) => (
                  <div
                    key={warning.code}
                    className={cx(
                      'rounded-xl border p-4 text-sm',
                      warning.severity === 'danger'
                        ? 'border-rose-500/20 bg-rose-950/20 text-rose-100'
                        : 'border-amber-500/20 bg-amber-950/20 text-amber-100'
                    )}
                  >
                    {warning.message}
                  </div>
                ))}
              </div>
            </Section>
          )}

          <Section title="Executive Overview">
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
              <Metric label="إجمالي الإيرادات" value={formatMoney(analysis.executiveOverview.revenue)} tone="good" />
              <Metric label="COGS" value={formatMoney(analysis.executiveOverview.cogs)} tone="warn" />
              <Metric label="إجمالي المصروفات" value={formatMoney(analysis.executiveOverview.expenses)} tone="warn" />
              <Metric label="صافي الربح" value={formatMoney(analysis.executiveOverview.netProfit)} tone={analysis.executiveOverview.netProfit >= 0 ? 'good' : 'danger'} />
              <Metric label="هامش الربح" value={formatPct(analysis.executiveOverview.profitMarginPct)} tone={analysis.executiveOverview.profitMarginPct >= 12 ? 'good' : 'warn'} />
              <Metric label="رأس المال في المخزون" value={formatMoney(analysis.inventoryCapital.stockCostValue)} />
              <Metric label="نقطة التعادل" value={analysis.breakEvenAnalysis.breakEvenSales === null ? 'غير متاح' : formatMoney(analysis.breakEvenAnalysis.breakEvenSales)} />
              <Metric label="الحد الأدنى اليومي" value={analysis.breakEvenAnalysis.requiredDailySales === null ? 'غير متاح' : formatMoney(analysis.breakEvenAnalysis.requiredDailySales)} />
            </div>
          </Section>

          <Section title="Product Health Summary" description="سطح قرار سريع يضغط صحة المنتجات والمخزون في إشارات واضحة قابلة للتنفيذ.">
            <div className="grid gap-5 xl:grid-cols-[1.05fr,0.95fr,1.15fr]">
              <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
                <div className="text-sm font-semibold text-white">توزيع الحالات</div>
                <div className="mt-4">
                  <SimpleBarChart items={healthItems} />
                </div>
              </div>

              <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
                <div className="text-sm font-semibold text-white">مخاطر الصحة</div>
                <div className="mt-4 flex flex-col items-center gap-4">
                  <SimpleDonut
                    items={[
                      { value: analysis.healthDashboard.excellentCount + analysis.healthDashboard.profitableCount + analysis.healthDashboard.stableCount, color: '#10b981' },
                      { value: analysis.healthDashboard.weakCount + analysis.healthDashboard.stagnantCount, color: '#f59e0b' },
                      { value: analysis.healthDashboard.riskCount + analysis.healthDashboard.lossCount, color: '#f43f5e' }
                    ]}
                    centerLabel="مخاطر المخزون"
                    centerValue={formatPct(analysis.healthDashboard.inventoryRiskPct)}
                  />
                  <div className="grid w-full gap-3 md:grid-cols-2">
                    <Metric label="منتجات خطرة" value={analysis.healthDashboard.dangerousCount} tone="danger" />
                    <Metric label="منتجات راكدة" value={analysis.healthDashboard.stagnantCount} tone="warn" />
                    <Metric label="رأس المال المجمد" value={formatMoney(analysis.healthDashboard.frozenCapitalValue)} tone="warn" />
                    <Metric label="التعرض للخسارة" value={formatMoney(analysis.healthDashboard.estimatedLossExposure)} tone="danger" />
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
                <div className="text-sm font-semibold text-white">أعلى المنتجات</div>
                <div className="mt-4 grid gap-4 md:grid-cols-2">
                  <div>
                    <div className="mb-2 text-xs font-semibold text-slate-400">الأعلى ربحية</div>
                    <div className="space-y-2">
                      {analysis.productProfitability.topProfitProducts.slice(0, 5).map((product) => (
                        <button
                          key={product.productId}
                          className="flex w-full items-center justify-between rounded-lg border border-slate-800 bg-slate-950/50 px-3 py-2 text-right"
                          onClick={() => setDrawerProductId(product.productId)}
                        >
                          <div>
                            <div className="text-sm font-semibold text-slate-100">{product.name}</div>
                            <div className="text-xs text-slate-500">{formatPct(product.profitMarginPct)}</div>
                          </div>
                          <div className="text-sm text-emerald-300">{formatMoney(product.netProfit)}</div>
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <div className="mb-2 text-xs font-semibold text-slate-400">الأعلى خطورة</div>
                    <div className="space-y-2">
                      {analysis.healthDashboard.topRiskProducts.slice(0, 5).map((product) => (
                        <button
                          key={product.productId}
                          className="flex w-full items-center justify-between rounded-lg border border-slate-800 bg-slate-950/50 px-3 py-2 text-right"
                          onClick={() => setDrawerProductId(product.productId)}
                        >
                          <div>
                            <div className="text-sm font-semibold text-slate-100">{product.name}</div>
                            <div className="mt-1">
                              <StatusBadge label={product.health?.statusLabel ?? product.statusLabel} status={product.health?.status ?? product.status} />
                            </div>
                          </div>
                          <div className="text-sm text-rose-300">{formatMoney(product.stockCostValue)}</div>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </Section>

          <Section title="Product Profitability" description="جدول مضغوط يربط الربحية بالحالة الصحية والثقة والتحذيرات بدل عرض أرقام بلا سياق.">
            {!hasSalesInPeriod ? (
              <EmptyState text="لا توجد مبيعات في الفترة المحددة، لذلك تم إخفاء جدول الربحية حتى لا يتحول إلى ضوضاء." />
            ) : !analysis.productDetails.length ? (
              <EmptyState text="لا توجد منتجات كافية للتحليل في الفترة المحددة." />
            ) : (
              <div className="overflow-hidden rounded-xl border border-slate-800">
                <div className="max-h-[560px] overflow-auto">
                  <table className="min-w-full divide-y divide-slate-800 text-sm">
                    <thead className="sticky top-0 z-10 bg-slate-950 text-slate-300">
                      <tr>
                        {['المنتج', 'الحالة', 'الثقة', 'الإيراد', 'الربح', 'الهامش', 'التغطية', 'آخر بيع', 'تحذيرات'].map((header) => (
                          <th key={header} className="px-3 py-3 text-right font-semibold">{header}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800 bg-slate-900/60">
                      {analysis.productDetails.map((product) => (
                        <tr key={product.productId} className="hover:bg-slate-800/60">
                          <td className="px-3 py-3">
                            <button
                              className="text-right text-slate-100 hover:text-emerald-200"
                              onClick={() => {
                                setSelectedProductId(product.productId);
                                setDrawerProductId(product.productId);
                              }}
                            >
                              <div className="font-semibold">{product.name}</div>
                              <div className="text-xs text-slate-500">{product.sku}</div>
                            </button>
                          </td>
                          <td className="px-3 py-3">
                            <StatusBadge label={product.health?.statusLabel ?? product.statusLabel} status={product.health?.status ?? product.status} />
                          </td>
                          <td className="px-3 py-3">
                            {product.confidence ? <ConfidenceBadge label={product.confidence.label} level={product.confidence.level} /> : '—'}
                          </td>
                          <td className="px-3 py-3 text-slate-100">{formatMoney(product.revenue)}</td>
                          <td className={cx('px-3 py-3', product.netProfit >= 0 ? 'text-emerald-300' : 'text-rose-300')}>{formatMoney(product.netProfit)}</td>
                          <td className="px-3 py-3 text-slate-100">{formatPct(product.profitMarginPct)}</td>
                          <td className="px-3 py-3 text-slate-100">{product.inventoryCoverageDays === null ? 'غير متاح' : `${formatNumber(product.inventoryCoverageDays, 1)} يوم`}</td>
                          <td className="px-3 py-3 text-slate-100">{product.daysSinceLastSale === null ? 'غير متاح' : `منذ ${formatNumber(product.daysSinceLastSale, 0)} يوم`}</td>
                          <td className="px-3 py-3 text-amber-200">{product.warnings.length ? `${product.warnings.length} تحذير` : 'لا يوجد'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </Section>

          <Section title="Scenario Simulation" description="محاكاة what-if فورية على منتج محدد، مع مقارنة before / after وثقة قابلة لإعادة الحساب.">
            <div className="grid gap-5 xl:grid-cols-[0.9fr,1.1fr]">
              <div className="space-y-4 rounded-xl border border-slate-800 bg-slate-900/70 p-4">
                <label className="block text-sm text-slate-300">
                  المنتج
                  <select
                    value={selectedProductId ?? ''}
                    onChange={(event) => setSelectedProductId(event.target.value || null)}
                    className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
                  >
                    <option value="">اختر منتجًا</option>
                    {analysis.productDetails.map((product) => (
                      <option key={product.productId} value={product.productId}>{product.name}</option>
                    ))}
                  </select>
                </label>

                {!selectedProduct ? (
                  <EmptyState text="اختر منتجًا لبدء المحاكاة." />
                ) : (
                  <>
                    <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="text-sm font-semibold text-white">{selectedProduct.name}</div>
                          <div className="mt-1 text-xs text-slate-500">{selectedProduct.sku}</div>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <StatusBadge label={selectedProduct.health?.statusLabel ?? selectedProduct.statusLabel} status={selectedProduct.health?.status ?? selectedProduct.status} />
                          {selectedProduct.confidence ? <ConfidenceBadge label={selectedProduct.confidence.label} level={selectedProduct.confidence.level} /> : null}
                        </div>
                      </div>
                    </div>

                    <div className="grid gap-3 md:grid-cols-2">
                      <label className="block text-sm text-slate-300">
                        سعر البيع
                        <input
                          type="number"
                          value={scenario.form.sellingPrice ?? ''}
                          onChange={(event) => scenario.setForm((current) => ({ ...current, sellingPrice: Number(event.target.value) }))}
                          className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
                        />
                      </label>
                      <label className="block text-sm text-slate-300">
                        التكلفة
                        <input
                          type="number"
                          value={scenario.form.unitCost ?? ''}
                          onChange={(event) => scenario.setForm((current) => ({ ...current, unitCost: Number(event.target.value) }))}
                          className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
                        />
                      </label>
                      <label className="block text-sm text-slate-300">
                        الكمية المتوقعة
                        <input
                          type="number"
                          value={scenario.form.quantity ?? ''}
                          onChange={(event) => scenario.setForm((current) => ({ ...current, quantity: Number(event.target.value) }))}
                          className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
                        />
                      </label>
                      <label className="block text-sm text-slate-300">
                        الخصم %
                        <input
                          type="number"
                          value={scenario.form.discountPct}
                          onChange={(event) => scenario.setForm((current) => ({ ...current, discountPct: Number(event.target.value) }))}
                          className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
                        />
                      </label>
                      <label className="block text-sm text-slate-300 md:col-span-2">
                        المرتجعات المتوقعة
                        <input
                          type="number"
                          value={scenario.form.expectedReturnQty}
                          onChange={(event) => scenario.setForm((current) => ({ ...current, expectedReturnQty: Number(event.target.value) }))}
                          className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
                        />
                      </label>
                    </div>
                  </>
                )}
              </div>

              <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
                {!selectedProduct ? (
                  <EmptyState text="المحاكاة ستظهر هنا بعد اختيار المنتج." />
                ) : scenario.query.isLoading ? (
                  <EmptyState text="جارٍ حساب المحاكاة..." />
                ) : scenario.query.error instanceof Error ? (
                  <EmptyState text={scenario.query.error.message} />
                ) : scenario.query.data ? (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-sm font-semibold text-white">قبل / بعد</div>
                        <div className="mt-1 text-xs text-slate-400">{scenario.query.data.subject?.name}</div>
                      </div>
                      <div className="flex gap-2">
                        <ConfidenceBadge label={`${formatConfidenceLevel(scenario.query.data.after.confidenceLevel)} - ${formatNumber(scenario.query.data.after.confidenceScore, 0)}%`} level={scenario.query.data.after.confidenceLevel} />
                        <button
                          className="rounded-lg border border-slate-700 px-3 py-1.5 text-sm text-slate-200 hover:border-slate-500"
                          onClick={() => downloadScenarioCsv(
                            scenario.query.data.subject?.name ?? 'simulation',
                            [
                              ['revenue', formatMoney(scenario.query.data.before.revenue), formatMoney(scenario.query.data.after.revenue), formatMoney(scenario.query.data.delta.revenue)],
                              ['net_profit', formatMoney(scenario.query.data.before.netProfit), formatMoney(scenario.query.data.after.netProfit), formatMoney(scenario.query.data.delta.netProfit)],
                              ['margin', formatPct(scenario.query.data.before.profitMarginPct), formatPct(scenario.query.data.after.profitMarginPct), formatPct(scenario.query.data.delta.profitMarginPct)],
                              ['break_even', scenario.query.data.before.breakEvenSales === null ? 'N/A' : formatMoney(scenario.query.data.before.breakEvenSales), scenario.query.data.after.breakEvenSales === null ? 'N/A' : formatMoney(scenario.query.data.after.breakEvenSales), scenario.query.data.after.breakEvenSales === null || scenario.query.data.before.breakEvenSales === null ? 'N/A' : formatMoney((scenario.query.data.after.breakEvenSales ?? 0) - (scenario.query.data.before.breakEvenSales ?? 0))],
                              ['roi', formatPct(scenario.query.data.before.roiPct), formatPct(scenario.query.data.after.roiPct), formatPct(scenario.query.data.delta.roiPct)],
                              ['health_score', scenario.query.data.before.healthScore === null ? 'N/A' : formatNumber(scenario.query.data.before.healthScore, 0), scenario.query.data.after.healthScore === null ? 'N/A' : formatNumber(scenario.query.data.after.healthScore, 0), scenario.query.data.delta.healthScore === null ? 'N/A' : formatNumber(scenario.query.data.delta.healthScore, 0)]
                            ]
                          )}
                        >
                          تصدير
                        </button>
                      </div>
                    </div>

                    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                      <Metric label="الربح المتوقع" value={formatMoney(scenario.query.data.after.netProfit)} tone={scenario.query.data.after.netProfit >= 0 ? 'good' : 'danger'} helper={`قبل: ${formatMoney(scenario.query.data.before.netProfit)}`} />
                      <Metric label="هامش الربح" value={formatPct(scenario.query.data.after.profitMarginPct)} tone={scenario.query.data.after.profitMarginPct >= 12 ? 'good' : 'warn'} helper={`أثر: ${formatPct(scenario.query.data.delta.profitMarginPct)}`} />
                      <Metric label="نقطة التعادل" value={scenario.query.data.after.breakEvenSales === null ? 'غير متاح' : formatMoney(scenario.query.data.after.breakEvenSales)} helper={scenario.query.data.before.breakEvenSales === null ? 'قبل: غير متاح' : `قبل: ${formatMoney(scenario.query.data.before.breakEvenSales)}`} />
                      <Metric label="العائد على التكلفة ROI" value={formatPct(scenario.query.data.after.roiPct)} tone={scenario.query.data.after.roiPct >= 0 ? 'good' : 'danger'} helper={`أثر: ${formatPct(scenario.query.data.delta.roiPct)}`} />
                      <Metric label="الصحة المتوقعة" value={scenario.query.data.after.healthScore === null ? 'غير متاح' : formatNumber(scenario.query.data.after.healthScore, 0)} helper={`${formatStatusLabel(scenario.query.data.before.healthStatus)} → ${formatStatusLabel(scenario.query.data.after.healthStatus)}`} />
                      <Metric label="الثقة" value={formatPct(scenario.query.data.after.confidenceScore)} tone={scenario.query.data.after.confidenceScore >= 80 ? 'good' : scenario.query.data.after.confidenceScore >= 55 ? 'warn' : 'danger'} helper={`أثر: ${formatNumber(scenario.query.data.delta.confidenceScore, 0)} نقطة`} />
                    </div>

                    {scenario.query.data.warnings.length > 0 && (
                      <div className="space-y-2">
                        {scenario.query.data.warnings.map((warning, index) => (
                          <div key={index} className="rounded-lg border border-amber-500/20 bg-amber-950/20 p-3 text-sm text-amber-100">
                            {warning}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ) : (
                  <EmptyState text="أدخل تغييرات السيناريو ليتم الحساب تلقائيًا." />
                )}
              </div>
            </div>
          </Section>
        </>
      )}

      {drawerProduct ? <ProductDetailsDrawer product={drawerProduct} onClose={() => setDrawerProductId(null)} /> : null}
    </div>
  );
}

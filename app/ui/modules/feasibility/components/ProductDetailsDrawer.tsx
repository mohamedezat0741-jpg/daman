import type { FeasibilityProductRow } from '../../../../shared/types/ipc.js';
import {
  ConfidenceBadge,
  EmptyState,
  Metric,
  Section,
  StatusBadge,
  cx,
  formatConfidenceLevel,
  formatCostSource,
  formatDateTime,
  formatMoney,
  formatNumber,
  formatPct,
  formatStatusLabel
} from './feasibility-ui.js';

function recommendationTone(severity: string) {
  if (severity === 'critical') return 'border-rose-500/20 bg-rose-950/20 text-rose-100';
  if (severity === 'warning') return 'border-amber-500/20 bg-amber-950/20 text-amber-100';
  return 'border-cyan-500/20 bg-cyan-950/20 text-cyan-100';
}

export function ProductDetailsDrawer({
  product,
  onClose
}: {
  product: FeasibilityProductRow;
  onClose: () => void;
}) {
  const isDev = import.meta.env.DEV;

  return (
    <div className="fixed inset-0 z-50 flex bg-black/65" onClick={onClose}>
      <div
        className="mr-auto h-full w-full max-w-3xl overflow-y-auto border-l border-slate-800 bg-slate-950 p-6"
        onClick={(event) => event.stopPropagation()}
        dir="rtl"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge label={product.health?.statusLabel ?? product.statusLabel} status={product.health?.status ?? product.status} />
              {product.confidence ? <ConfidenceBadge label={product.confidence.label} level={product.confidence.level} /> : null}
            </div>
            <h3 className="mt-3 text-2xl font-bold text-white">{product.name}</h3>
            <div className="mt-2 flex flex-wrap gap-4 text-sm text-slate-400">
              <span>SKU: {product.sku}</span>
              <span>التصنيف: {product.categoryName || 'غير مصنف'}</span>
              <span>المورد الأساسي: {product.supplierName || 'غير متاح'}</span>
            </div>
          </div>
          <button className="rounded-lg border border-slate-700 px-3 py-1.5 text-sm text-slate-300 hover:border-slate-500 hover:text-white" onClick={onClose}>
            إغلاق
          </button>
        </div>

        <div className="mt-6 grid gap-5 xl:grid-cols-[1.2fr,0.9fr]">
          <div className="space-y-5">
            <Section title="Financial Breakdown">
              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                <Metric label="إجمالي الإيرادات" value={formatMoney(product.revenue)} />
                <Metric label="إجمالي التكلفة" value={formatMoney(product.cost)} />
                <Metric label="صافي الربح" value={formatMoney(product.netProfit)} tone={product.netProfit >= 0 ? 'good' : 'danger'} />
                <Metric label="هامش الربح" value={formatPct(product.profitMarginPct)} tone={product.profitMarginPct >= 12 ? 'good' : 'warn'} />
                <Metric label="متوسط سعر البيع" value={formatMoney(product.averageSellingPrice)} />
                <Metric label="متوسط التكلفة" value={formatMoney(product.averageCost)} />
                <Metric label="العائد على التكلفة ROI" value={product.roiPct === null ? 'غير متاح' : formatPct(product.roiPct)} tone={(product.roiPct ?? 0) >= 0 ? 'good' : 'danger'} />
                <Metric label="المساهمة في الإيراد الكلي" value={formatPct(product.revenueContributionPct)} />
                <Metric label="العائد على رأس المال" value={product.profitToCapitalPct === null ? 'غير متاح' : formatPct(product.profitToCapitalPct)} />
              </div>
            </Section>

            <Section title="Health Analysis">
              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                <Metric label="مؤشر الصحة" value={formatNumber(product.health?.score ?? 0, 0)} tone={(product.health?.score ?? 0) >= 70 ? 'good' : (product.health?.score ?? 0) >= 45 ? 'warn' : 'danger'} />
                <Metric label="نقاط الهامش" value={formatNumber(product.health?.marginScore ?? 0, 0)} />
                <Metric label="نقاط الدوران" value={formatNumber(product.health?.turnoverScore ?? 0, 0)} />
                <Metric label="نقاط الطلب" value={formatNumber(product.health?.demandScore ?? 0, 0)} />
                <Metric label="نقاط مخاطر المخزون" value={formatNumber(product.health?.stockRiskScore ?? 0, 0)} />
                <Metric label="نقاط ثبات التكلفة" value={formatNumber(product.health?.costStabilityScore ?? 0, 0)} />
              </div>
              <div className="mt-4 space-y-2">
                {(product.health?.reasons ?? []).length ? product.health?.reasons.map((reason, index) => (
                  <div key={index} className="rounded-lg border border-slate-800 bg-slate-900/70 p-3 text-sm text-slate-300">
                    {reason}
                  </div>
                )) : <EmptyState text="لا توجد ملاحظات تحليلية إضافية." />}
              </div>
              {isDev && product.health ? (
                <details className="mt-4 rounded-xl border border-dashed border-slate-700 bg-slate-950/50 p-4">
                  <summary className="cursor-pointer text-sm font-semibold text-slate-200">تشخيص التطوير: تفسير النتيجة</summary>
                  <div className="mt-4 grid gap-3 md:grid-cols-2">
                    <Metric label="الحالة المحسوبة" value={formatStatusLabel(product.health.status)} />
                    <Metric label="النتيجة الكلية" value={formatNumber(product.health.score, 0)} />
                    <Metric label="هامش الربح الفعلي" value={formatPct(product.profitMarginPct)} />
                    <Metric label="معدل الدوران" value={formatNumber(product.turnoverRate, 2)} />
                    <Metric label="تغطية المخزون" value={product.inventoryCoverageDays === null ? 'غير متاح' : `${formatNumber(product.inventoryCoverageDays, 1)} يوم`} />
                    <Metric label="ثقة التكلفة" value={product.costAccuracy ? `${formatNumber(product.costAccuracy.confidenceScore, 0)}%` : 'غير متاح'} />
                  </div>
                </details>
              ) : null}
            </Section>

            <Section title="Recommendations Engine">
              <div className="space-y-3">
                {(product.recommendations ?? []).length ? product.recommendations?.map((item, index) => (
                  <div key={`${item.action}-${index}`} className={cx('rounded-xl border p-4', recommendationTone(item.severity))}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-sm font-semibold">{item.action}</div>
                      <ConfidenceBadge label={`${formatConfidenceLevel(item.confidenceLevel)} - ${formatNumber(item.confidenceScore, 0)}%`} level={item.confidenceLevel} />
                    </div>
                    <div className="mt-2 text-sm">{item.impact}</div>
                    <div className="mt-2 text-sm text-slate-200">{item.expectedOutcome}</div>
                  </div>
                )) : <EmptyState text="لا توجد توصيات عملية لهذا المنتج في الفترة الحالية." />}
              </div>
            </Section>

            <Section title="Insights">
              <div className="space-y-3">
                {(product.insights ?? []).length ? product.insights?.map((insight) => (
                  <div key={insight.id} className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-sm font-semibold text-white">{insight.title}</div>
                      <ConfidenceBadge label={`${formatNumber(insight.confidenceScore, 0)}%`} level={insight.confidenceLevel} />
                    </div>
                    <div className="mt-2 text-sm text-slate-300">{insight.description}</div>
                    <div className="mt-2 text-xs text-slate-500">{insight.reason}</div>
                    <div className="mt-3 text-xs text-slate-400">{insight.recommendation}</div>
                  </div>
                )) : <EmptyState text="لا توجد insights مرتبطة بهذا المنتج في هذه الفترة." />}
              </div>
            </Section>
          </div>

          <div className="space-y-5">
            <Section title="Cost Accuracy Warnings">
              <div className="space-y-3">
                {(product.costAccuracy?.warnings ?? []).length ? product.costAccuracy?.warnings.map((warning, index) => (
                  <div key={`${warning.type}-${index}`} className={cx(
                    'rounded-lg border p-3 text-sm',
                    warning.severity === 'critical' || warning.severity === 'high'
                      ? 'border-rose-500/20 bg-rose-950/20 text-rose-100'
                      : 'border-amber-500/20 bg-amber-950/20 text-amber-100'
                  )}>
                    <div className="font-semibold">{warning.message}</div>
                    {warning.reason ? <div className="mt-1 text-xs text-slate-300">{warning.reason}</div> : null}
                  </div>
                )) : <EmptyState text="لا توجد تحذيرات تكلفة مهمة على هذا المنتج." />}
              </div>
              {product.costAccuracy ? (
                <div className="mt-4 rounded-lg border border-slate-800 bg-slate-900/70 p-3 text-sm text-slate-300">
                  <div>مصدر التكلفة: {formatCostSource(product.costAccuracy.costSource)}</div>
                  <div className="mt-2">درجة الثقة: {product.costAccuracy.confidenceScore}%</div>
                  {product.costAccuracy.marginWarning ? <div className="mt-2 text-amber-200">{product.costAccuracy.marginWarning}</div> : null}
                </div>
              ) : null}
            </Section>

            <Section title="Timeline">
              <div className="space-y-3">
                {[
                  ['آخر بيع', product.timeline?.lastSaleAt],
                  ['آخر شراء', product.timeline?.lastPurchaseAt],
                  ['آخر تغيير تكلفة', product.timeline?.lastCostChangeAt],
                  ['آخر مرتجع', product.timeline?.lastReturnAt],
                  ['آخر حركة مخزون', product.timeline?.lastStockMovementAt]
                ].map(([label, value]) => (
                  <div key={label} className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-900/70 px-3 py-3 text-sm">
                    <span className="text-slate-400">{label}</span>
                    <span className="text-slate-100">{formatDateTime(value)}</span>
                  </div>
                ))}
              </div>
            </Section>

            <Section title="Inventory Snapshot">
              <div className="grid gap-3">
                <Metric label="المخزون الحالي" value={`${formatNumber(product.stockQty, 0)} وحدة`} />
                <Metric label="تغطية المخزون" value={product.inventoryCoverageDays === null ? 'غير متاح' : `${formatNumber(product.inventoryCoverageDays, 1)} يوم`} />
                <Metric label="معدل الحركة اليومي" value={`${formatNumber(product.averageDailySales, 2)} وحدة`} />
                <Metric label="رأس المال في المخزون" value={formatMoney(product.stockCostValue)} />
                <Metric label="قيمة البيع المحتملة" value={formatMoney(product.stockRetailValue)} />
                <Metric label="حصة المورد الأساسي" value={product.primarySupplierSharePct === null || product.primarySupplierSharePct === undefined ? 'غير متاح' : formatPct(product.primarySupplierSharePct)} />
              </div>
            </Section>
          </div>
        </div>
      </div>
    </div>
  );
}

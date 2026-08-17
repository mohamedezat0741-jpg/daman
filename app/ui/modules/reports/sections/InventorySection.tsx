import { useMemo, useState } from 'react';
import { TableShell, formatDate, formatMoney } from '../../common/ModuleShell';
import type { FinanceOverview, ProductFeasibilityRow, ProductProfitabilityRow, ReportsOverview } from '../../../../shared/types/ipc.js';

function Card({ title, value, helper }: { title: string; value: string; helper?: string }) {
  return (
    <div className="rounded-3xl border border-slate-800 bg-slate-950/60 p-4">
      <div className="text-xs text-slate-500">{title}</div>
      <div className="mt-2 text-2xl font-bold text-cyan-300">{value}</div>
      {helper ? <div className="mt-1 text-xs text-slate-400">{helper}</div> : null}
    </div>
  );
}

function Panel({ title, subtitle, children }: { title: string; subtitle: string; children: React.ReactNode }) {
  return (
    <section className="rounded-3xl border border-slate-800 bg-slate-950/50 p-5">
      <div className="mb-4">
        <h3 className="text-lg font-bold text-white">{title}</h3>
        <p className="mt-1 text-sm text-slate-400">{subtitle}</p>
      </div>
      {children}
    </section>
  );
}

function EmptyState({ title, description }: { title: string; description: string }) {
  return (
    <div className="rounded-2xl border border-dashed border-slate-700 bg-slate-950/60 p-8 text-center">
      <div className="text-sm font-semibold text-slate-200">{title}</div>
      <div className="mt-2 text-sm leading-6 text-slate-500">{description}</div>
    </div>
  );
}

function ToneBadge({ children, tone }: { children: React.ReactNode; tone: 'neutral' | 'warning' | 'success' | 'danger' }) {
  const classes = {
    neutral: 'border-slate-700 bg-slate-900 text-slate-200',
    warning: 'border-amber-700/50 bg-amber-950/30 text-amber-100',
    success: 'border-emerald-700/50 bg-emerald-950/30 text-emerald-100',
    danger: 'border-rose-700/50 bg-rose-950/30 text-rose-100'
  } as const;

  return <span className={`inline-flex rounded-full border px-2 py-1 text-xs font-semibold ${classes[tone]}`}>{children}</span>;
}

type RankingMode = 'highest_profit' | 'top_selling' | 'lowest_margin' | 'loss_making' | 'stagnant';

type Props = {
  overview?: ReportsOverview;
  finance?: FinanceOverview;
};

const rankingOptions: Array<{ key: RankingMode; label: string }> = [
  { key: 'highest_profit', label: 'الأعلى ربحًا' },
  { key: 'top_selling', label: 'الأعلى مبيعًا' },
  { key: 'lowest_margin', label: 'أقل هامش ربح' },
  { key: 'loss_making', label: 'منتجات خاسرة' },
  { key: 'stagnant', label: 'منتجات راكدة' }
];

function ProductFeasibilityDrawer({
  product,
  onClose
}: {
  product?: ProductFeasibilityRow | null;
  onClose: () => void;
}) {
  if (!product) return null;

  const recommendationTone =
    product.recommendedAction === 'استمر'
      ? 'success'
      : product.recommendedAction === 'زود الكمية'
        ? 'success'
        : product.recommendedAction === 'ارفع السعر' || product.recommendedAction === 'أوقف الشراء'
          ? 'warning'
          : 'danger';

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/70 backdrop-blur-sm">
      <button type="button" className="flex-1" aria-label="إغلاق دراسة الجدوى" onClick={onClose} />
      <aside className="h-full w-full max-w-2xl overflow-y-auto border-r border-slate-800 bg-slate-950 p-6 shadow-2xl shadow-black/50">
        <div className="mb-6 flex items-start justify-between gap-4">
          <div>
            <div className="text-xs tracking-[0.2em] text-emerald-300/80">PRODUCT FEASIBILITY</div>
            <h3 className="mt-2 text-2xl font-bold text-white">{product.name}</h3>
            <p className="mt-2 text-sm text-slate-400">تحليل جدوى المنتج مبني على نفس الفترة الحالية ونفس فلتر التقارير.</p>
          </div>
          <button type="button" className="rounded-2xl border border-slate-700 px-4 py-2 text-sm text-slate-300 hover:bg-slate-900" onClick={onClose}>
            إغلاق
          </button>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <Card title="SKU" value={product.sku || '—'} helper="المرجع التشغيلي للمنتج" />
          <Card title="التوصية الحالية" value={product.recommendedAction} helper="ناتجة من الهامش والحركة والمخزون" />
          <Card title="تكلفة الوحدة" value={formatMoney(product.unitCost)} helper="التكلفة الحالية المعتمدة" />
          <Card title="سعر البيع" value={formatMoney(product.unitPrice)} helper="السعر الحالي للمنتج" />
          <Card title="هامش الربح" value={`${product.marginPct.toFixed(2)}%`} helper={`ربح الوحدة ${formatMoney(product.unitProfit)}`} />
          <Card title="نقطة التعادل" value={product.breakEvenUnits === null ? 'غير متاحة' : `${product.breakEvenUnits.toFixed(2)} وحدة`} helper={product.breakEvenSalesValue === null ? 'الهامش الحالي لا يسمح بحسابها' : `قيمة مبيعات ${formatMoney(product.breakEvenSalesValue)}`} />
          <Card title="متوسط المبيعات" value={`${product.averageDailySales.toFixed(2)} يوميًا`} helper={`${product.averageWeeklySales.toFixed(2)} أسبوعيًا`} />
          <Card title="مدة التصريف المتوقعة" value={product.expectedSellThroughDays === null ? 'غير معروفة' : `${product.expectedSellThroughDays.toFixed(1)} يوم`} helper={`المتاح حاليًا ${product.qtyOnHand.toFixed(2)} وحدة`} />
          <Card title="العائد المتوقع من المخزون" value={formatMoney(product.expectedStockProfit)} helper={`القيمة البيعية الحالية ${formatMoney(product.currentInventoryRetailValue)}`} />
          <Card title="آخر بيع" value={formatDate(product.lastSaleAt)} helper={`الدوران ${product.turnoverRate.toFixed(2)} مرة`} />
        </div>

        <div className="mt-6 rounded-3xl border border-slate-800 bg-slate-900/50 p-5">
          <div className="mb-3 flex items-center justify-between gap-3">
            <h4 className="text-lg font-bold text-white">حكم النظام</h4>
            <ToneBadge tone={recommendationTone}>{product.recommendedAction}</ToneBadge>
          </div>
          <p className="text-sm leading-7 text-slate-300">
            المنتج حقق {product.netSoldQty.toFixed(2)} وحدة صافية خلال الفترة، بصافي ربح {formatMoney(product.netProfit)}،
            وقيمة مخزون حالية بالتكلفة {formatMoney(product.currentInventoryCostValue)}.
          </p>
        </div>

        <div className="mt-6 rounded-3xl border border-slate-800 bg-slate-900/50 p-5">
          <h4 className="text-lg font-bold text-white">تنبيهات المنتج</h4>
          {!product.warnings.length ? (
            <div className="mt-3 text-sm text-emerald-200">لا توجد تنبيهات حرجة على هذا المنتج في الفترة الحالية.</div>
          ) : (
            <div className="mt-4 flex flex-wrap gap-2">
              {product.warnings.map((warning) => (
                <ToneBadge key={warning} tone="warning">
                  {warning}
                </ToneBadge>
              ))}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}

export default function InventorySection({ overview, finance }: Props) {
  const [rankingMode, setRankingMode] = useState<RankingMode>('highest_profit');
  const [selectedProductId, setSelectedProductId] = useState<string | null>(null);

  const lowStock = overview?.lowStock ?? [];
  const profitability = finance?.profitabilityByProduct ?? [];
  const catalog = finance?.productCatalogSummary;
  const selectedProduct = useMemo(
    () => (finance?.productFeasibility ?? []).find((row) => row.productId === selectedProductId) ?? null,
    [finance?.productFeasibility, selectedProductId]
  );

  const rankedProducts = useMemo(() => {
    switch (rankingMode) {
      case 'top_selling':
        return finance?.topSellingProducts ?? [];
      case 'lowest_margin':
        return finance?.lowestMarginProducts ?? [];
      case 'loss_making':
        return finance?.lossMakingProducts ?? [];
      case 'stagnant':
        return finance?.stagnantProducts ?? [];
      case 'highest_profit':
      default:
        return finance?.highestProfitProducts ?? [];
    }
  }, [finance?.highestProfitProducts, finance?.lossMakingProducts, finance?.lowestMarginProducts, finance?.stagnantProducts, finance?.topSellingProducts, rankingMode]);

  const noSalesRows = finance?.noSalesProducts ?? [];
  const inventoryCost = Number(finance?.inventoryCostEstimate ?? 0);
  const purchasesTotal = Number(finance?.purchasesTotal ?? 0);
  const supplierReturnsTotal = Number(finance?.supplierReturnsTotal ?? 0);

  const profitabilityRows = rankedProducts.slice(0, 20).map((row: ProductProfitabilityRow) => [
    <div key={`${row.productId}-meta`}>
      <div className="font-semibold text-white">{row.name}</div>
      <div className="mt-1 text-xs text-slate-500">{row.sku || 'بدون SKU'}</div>
    </div>,
    formatMoney(row.unitPrice),
    formatMoney(row.unitCost),
    <span key={`${row.productId}-unit-profit`} className={row.unitProfit >= 0 ? 'text-emerald-200' : 'text-rose-200'}>
      {formatMoney(row.unitProfit)}
    </span>,
    `${row.marginPct.toFixed(2)}%`,
    row.netSoldQty.toFixed(2),
    formatMoney(row.revenue),
    formatMoney(row.cogs),
    <span key={`${row.productId}-net-profit`} className={row.netProfit >= 0 ? 'text-emerald-200' : 'text-rose-200'}>
      {formatMoney(row.netProfit)}
    </span>,
    row.turnoverRate.toFixed(2),
    formatDate(row.lastSaleAt),
    <button
      key={`${row.productId}-action`}
      type="button"
      className="rounded-xl border border-cyan-700/50 px-3 py-2 text-xs font-semibold text-cyan-100 hover:bg-cyan-950/30"
      onClick={() => setSelectedProductId(row.productId)}
    >
      دراسة جدوى
    </button>
  ]);

  return (
    <div className="space-y-6">
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-5">
        <Card title="إجمالي المنتجات" value={String(catalog?.totalProducts ?? 0)} helper={`نشط ${catalog?.activeProducts ?? 0} | غير نشط ${catalog?.inactiveProducts ?? 0}`} />
        <Card title="إجمالي الكمية المتاحة" value={(catalog?.totalQtyOnHand ?? 0).toFixed(2)} helper="إجمالي الوحدات بالمخزون الحالي" />
        <Card title="قيمة المخزون بالتكلفة" value={formatMoney(catalog?.inventoryCostValue ?? 0)} helper="رأس المال المجمد بالمخزون" />
        <Card title="قيمة المخزون بسعر البيع" value={formatMoney(catalog?.inventoryRetailValue ?? 0)} helper="القيمة البيعية الحالية المتوقعة" />
        <Card title="فرق القيمة المتوقع" value={formatMoney(catalog?.expectedValueSpread ?? 0)} helper={`منخفض المخزون ${catalog?.lowStockProducts ?? 0} | بدون حركة ${catalog?.noSalesProducts ?? 0}`} />
      </div>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <Card title="تنبيهات المخزون" value={String(lowStock.length)} helper="أصناف عند أو تحت الحد الأدنى" />
        <Card title="تكلفة البضاعة المباعة" value={formatMoney(inventoryCost)} helper="COGS للفترة الحالية" />
        <Card title="إجمالي المشتريات" value={formatMoney(purchasesTotal)} helper="المشتريات المعتمدة داخل نفس الفترة" />
        <Card title="مرتجعات الموردين" value={formatMoney(supplierReturnsTotal)} helper="القيمة المرتدة للموردين" />
      </div>

      <Panel title="تحليل ربحية المنتجات" subtitle="جدول تشغيلي موحد لقراءة الربح، التكلفة، الحركة، والدوران حسب نفس فلتر الفترة.">
        {!profitability.length ? (
          <EmptyState title="لا توجد بيانات ربحية" description="لم يتم العثور على مبيعات أو حركة قابلة للتحليل في الفترة الحالية." />
        ) : (
          <>
            <div className="mb-4 flex flex-wrap gap-2">
              {rankingOptions.map((option) => (
                <button
                  key={option.key}
                  type="button"
                  onClick={() => setRankingMode(option.key)}
                  className={[
                    'rounded-2xl border px-4 py-2 text-sm font-semibold transition',
                    rankingMode === option.key
                      ? 'border-emerald-600/60 bg-emerald-950/30 text-white'
                      : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-600'
                  ].join(' ')}
                >
                  {option.label}
                </button>
              ))}
            </div>
            <TableShell
              headers={['المنتج', 'سعر البيع', 'التكلفة', 'ربح الوحدة', 'الهامش', 'المباع', 'الإيراد', 'COGS', 'صافي الربح', 'الدوران', 'آخر بيع', 'الإجراء']}
              rows={profitabilityRows}
              emptyText="لا توجد بيانات ربحية مطابقة للترتيب الحالي."
            />
          </>
        )}
      </Panel>

      <div className="grid gap-6 xl:grid-cols-2">
        <Panel title="تنبيهات المخزون" subtitle="أصناف تحتاج تدخلاً سريعًا أو متابعة إعادة توريد.">
          <TableShell
            headers={['الصنف', 'SKU', 'المتاح', 'الحد الأدنى']}
            emptyText="لا توجد تنبيهات مخزون"
            rows={lowStock.map((row) => [row.name, row.sku ?? '—', Number(row.qtyOnHand ?? 0).toFixed(2), Number(row.minStock ?? 0).toFixed(2)])}
          />
        </Panel>

        <Panel title="منتجات بدون حركة بيع" subtitle="أصناف لم تحقق صافي بيع داخل الفترة الحالية وقد تجمد رأس المال.">
          {!noSalesRows.length ? (
            <EmptyState title="لا توجد منتجات راكدة" description="كل المنتجات المعروضة حققت حركة بيع صافية خلال الفترة الحالية." />
          ) : (
            <TableShell
              headers={['الصنف', 'المخزون الحالي', 'قيمة المخزون', 'آخر بيع', 'تنبيه']}
              rows={noSalesRows.slice(0, 12).map((row) => [
                row.name,
                row.qtyOnHand.toFixed(2),
                formatMoney(row.currentInventoryCostValue),
                formatDate(row.lastSaleAt),
                row.warnings[0] ?? 'بدون مبيعات'
              ])}
            />
          )}
        </Panel>
      </div>

      <ProductFeasibilityDrawer product={selectedProduct} onClose={() => setSelectedProductId(null)} />
    </div>
  );
}

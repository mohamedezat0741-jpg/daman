import type { PerfumeItemRow, PerfumeProductionRow, PerfumeSizeRow } from '@shared/types/ipc';
import { AlertPanel, TableShell, formatMoney, formatDateTime } from '../../common/ModuleShell'

type ProductionSectionProps = {
  productionPerfumeId: string;
  setProductionPerfumeId: (value: string) => void;
  setProductionSizeId: (value: string) => void;
  perfumes: PerfumeItemRow[];
  productionSizeId: string;
  selectedPerfumeSizes: PerfumeSizeRow[];
  selectedProductionSize?: PerfumeSizeRow;
  productionQty: string;
  setProductionQty: (value: string) => void;
  productionLossPercent: string;
  setProductionLossPercent: (value: string) => void;
  productionNotes: string;
  setProductionNotes: (value: string) => void;
  produce: { mutate: () => void };
  productions: PerfumeProductionRow[];
  reconciliationBatchId: string;
  setReconciliationBatchId: (value: string) => void;
  reconciliationActualQty: string;
  setReconciliationActualQty: (value: string) => void;
  reconciliationActualLossMl: string;
  setReconciliationActualLossMl: (value: string) => void;
  reconciliationNotes: string;
  setReconciliationNotes: (value: string) => void;
  reconcileProduction: { mutate: () => void };
  canManageProduction: boolean;
  canReconcileProduction: boolean;
};

export function ProductionSection(props: ProductionSectionProps) {
  const {
    productionPerfumeId,
    setProductionPerfumeId,
    setProductionSizeId,
    perfumes,
    productionSizeId,
    selectedPerfumeSizes,
    selectedProductionSize,
    productionQty,
    setProductionQty,
    productionLossPercent,
    setProductionLossPercent,
    productionNotes,
    setProductionNotes,
    produce,
    productions,
    reconciliationBatchId,
    setReconciliationBatchId,
    reconciliationActualQty,
    setReconciliationActualQty,
    reconciliationActualLossMl,
    setReconciliationActualLossMl,
    reconciliationNotes,
    setReconciliationNotes,
    reconcileProduction,
    canManageProduction,
    canReconcileProduction
  } = props;

  const selectedReconciliationBatch = productions.find((item) => item.id === reconciliationBatchId);
  const selectedBatchSizeMl = Number(selectedReconciliationBatch?.sizeMl ?? 0);
  const selectedBatchPlannedQty = Number(selectedReconciliationBatch?.quantityBottles ?? 0);
  const selectedBatchCurrentActualQty = Number(selectedReconciliationBatch?.reconciledQuantityBottles ?? selectedReconciliationBatch?.quantityBottles ?? 0);
  const adjustmentQty = Number(reconciliationActualQty || 0) - selectedBatchCurrentActualQty;

  return (
    <div className="grid gap-5 xl:grid-cols-[420px_1fr]">
      <div className="space-y-5">
        {canManageProduction ? (
          <div className="space-y-3 rounded-2xl border border-slate-800 bg-slate-950 p-4">
            <h3 className="text-lg font-bold">إنتاج العطور</h3>
            <select className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={productionPerfumeId} onChange={(e) => { setProductionPerfumeId(e.target.value); setProductionSizeId(''); }}>
              <option value="">اختر العطر</option>
              {perfumes.map((perfume) => <option key={perfume.id} value={perfume.id}>{perfume.name}</option>)}
            </select>
            <select className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={productionSizeId} onChange={(e) => setProductionSizeId(e.target.value)}>
              <option value="">اختر الحجم</option>
              {selectedPerfumeSizes.map((size) => <option key={size.id} value={size.id}>{size.sizeMl}ml - {formatMoney(size.price)}</option>)}
            </select>
            <input className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={productionQty} onChange={(e) => setProductionQty(e.target.value)} placeholder="عدد الزجاجات" />
            <input className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={productionLossPercent} onChange={(e) => setProductionLossPercent(e.target.value)} placeholder="نسبة الفاقد % (اختياري)" />
            <textarea className="min-h-[90px] w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={productionNotes} onChange={(e) => setProductionNotes(e.target.value)} placeholder="ملاحظات الإنتاج / سبب الفاقد" />
            {selectedProductionSize ? <AlertPanel>سيتم تصنيع {productionQty} × {selectedProductionSize.sizeMl}ml = {Number(productionQty || 0) * Number(selectedProductionSize.sizeMl || 0)}ml — الفاقد المتوقع: {(((Number(productionQty || 0) * Number(selectedProductionSize.sizeMl || 0)) * Number(productionLossPercent || 0)) / 100).toFixed(2)}ml — تكلفة التغليف: {formatMoney(Number(productionQty || 0) * Number(selectedProductionSize.packagingCostPerUnit || ((selectedProductionSize.bottleCost || 0) + (selectedProductionSize.sprayerCost || 0) + (selectedProductionSize.capCost || 0) + (selectedProductionSize.boxCost || 0) + (selectedProductionSize.labelCost || 0))))}</AlertPanel> : null}
            <button className="rounded-xl bg-emerald-600 px-4 py-2 font-bold text-white" onClick={() => produce.mutate()}>إنتاج الدفعة</button>
          </div>
        ) : (
          <AlertPanel tone="warning">لا تملك صلاحية إنشاء دفعات إنتاج جديدة.</AlertPanel>
        )}

        {canReconcileProduction ? (
          <div className="space-y-3 rounded-2xl border border-amber-800/60 bg-slate-950 p-4">
            <h3 className="text-lg font-bold">تسوية فعلية بعد الإنتاج</h3>
            <select className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={reconciliationBatchId} onChange={(e) => setReconciliationBatchId(e.target.value)}>
              <option value="">اختر دفعة الإنتاج</option>
              {productions.map((row) => <option key={row.id} value={row.id}>{row.batchNo} — {row.perfumeName} — {row.sizeMl}ml</option>)}
            </select>
            <input className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={reconciliationActualQty} onChange={(e) => setReconciliationActualQty(e.target.value)} placeholder="الكمية الفعلية القابلة للبيع" />
            <input className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={reconciliationActualLossMl} onChange={(e) => setReconciliationActualLossMl(e.target.value)} placeholder="الفاقد الفعلي بالمللي" />
            <textarea className="min-h-[80px] w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={reconciliationNotes} onChange={(e) => setReconciliationNotes(e.target.value)} placeholder="سبب التسوية / نتائج الجرد الفعلي" />
            {selectedReconciliationBatch ? (
              <AlertPanel tone="warning">
                المخطط: {selectedBatchPlannedQty} عبوة — المسجل فعليًا الآن: {selectedBatchCurrentActualQty} عبوة — الجديد بعد التسوية: {Number(reconciliationActualQty || 0)} عبوة = {Number(reconciliationActualQty || 0) * selectedBatchSizeMl}ml — تعديل المخزون: {adjustmentQty > 0 ? '+' : ''}{adjustmentQty}
              </AlertPanel>
            ) : null}
            <button className="rounded-xl bg-amber-600 px-4 py-2 font-bold text-white" onClick={() => reconcileProduction.mutate()}>حفظ التسوية الفعلية</button>
          </div>
        ) : null}
      </div>
      <TableShell
        headers={['الدفعة', 'العطر', 'الحجم', 'مخطط', 'تسوية فعلية', 'الفاقد', 'العائد', 'تكلفة الخام', 'تكلفة التغليف', 'إجمالي التكلفة', 'تكلفة العبوة', 'التاريخ']}
        emptyText="لا توجد دفعات تصنيع"
        rows={productions.map((row) => [
          row.batchNo,
          row.perfumeName,
          `${row.sizeMl}ml`,
          row.quantityBottles,
          <div key={`${row.id}-recon`} className="space-y-1 text-xs text-slate-300">
            <div>{Number(row.reconciledQuantityBottles ?? row.quantityBottles).toFixed(0)} عبوة</div>
            <div>{Number(row.reconciledOutputMl ?? row.actualOutputMl ?? row.sizeMl * row.quantityBottles).toFixed(2)}ml</div>
            <div>Δ مخزون: {Number(row.inventoryAdjustmentQty ?? 0) > 0 ? '+' : ''}{Number(row.inventoryAdjustmentQty ?? 0).toFixed(0)}</div>
          </div>,
          <div key={`${row.id}-loss`} className="space-y-1 text-xs text-slate-300">
            <div>تقديري: {Number(row.lossMl ?? 0).toFixed(2)}ml</div>
            <div>فعلي: {Number(row.reconciledLossMl ?? row.lossMl ?? 0).toFixed(2)}ml</div>
            <div>{formatMoney(Number(row.lossCostTotal ?? 0))}</div>
          </div>,
          <div key={`${row.id}-yield`} className="space-y-1 text-xs text-slate-300">
            <div>{Number(row.reconciledOutputMl ?? row.actualOutputMl ?? row.sizeMl * row.quantityBottles).toFixed(2)}ml</div>
            <div>{Number(row.effectiveYieldPercent ?? 100).toFixed(2)}%</div>
            <div>{row.reconciledAt ?? '-'}</div>
          </div>,
          formatMoney(Number(row.liquidCostTotal ?? 0)),
          formatMoney(Number(row.packagingCostTotal ?? row.bottleCostTotal ?? 0)),
          formatMoney(Number(row.totalCost ?? 0)),
          formatMoney(Number(row.unitCost ?? 0)),
          formatDateTime(row.createdAt)
        ])}
      />
    </div>
  );
}

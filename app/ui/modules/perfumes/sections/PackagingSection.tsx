import type { PerfumeItemRow, PerfumePackagingBatchRow, PerfumePackagingComponentType, PerfumeSizeRow } from '@shared/types/ipc';
import { TableShell, formatMoney } from '../../common/ModuleShell';
import { actionButton } from '../shared';

type Props = {
  editingPackagingBatchId: string;
  packagingSizeId: string;
  setPackagingSizeId: (value: string) => void;
  packagingComponentType: PerfumePackagingComponentType;
  setPackagingComponentType: (value: PerfumePackagingComponentType) => void;
  packagingSupplierName: string;
  setPackagingSupplierName: (value: string) => void;
  packagingBatchNo: string;
  setPackagingBatchNo: (value: string) => void;
  packagingPurchaseDate: string;
  setPackagingPurchaseDate: (value: string) => void;
  packagingUnitCost: string;
  setPackagingUnitCost: (value: string) => void;
  packagingPurchasedUnits: string;
  setPackagingPurchasedUnits: (value: string) => void;
  packagingRemainingUnits: string;
  setPackagingRemainingUnits: (value: string) => void;
  packagingNotes: string;
  setPackagingNotes: (value: string) => void;
  packagingIsActive: boolean;
  setPackagingIsActive: (value: boolean) => void;
  packagingIsDefault: boolean;
  setPackagingIsDefault: (value: boolean) => void;
  resetPackagingBatchForm: () => void;
  savePackagingBatch: { mutate: () => void };
  deletePackagingBatch: { mutate: (batchId: string) => void };
  packagingBatches: PerfumePackagingBatchRow[];
  sizes: PerfumeSizeRow[];
  perfumes: PerfumeItemRow[];
  setEditingPackagingBatchId: (value: string) => void;
};

const componentLabel: Record<PerfumePackagingComponentType, string> = {
  bottle: 'زجاجة',
  sprayer: 'رشاش',
  cap: 'غطاء',
  box: 'علبة خارجية',
  label: 'ملصق'
};

export function PackagingSection(props: Props) {
  const sizeLabel = (sizeId: string) => {
    const size = props.sizes.find((item) => item.id === sizeId);
    if (!size) return '—';
    const perfume = props.perfumes.find((item) => item.id === size.perfumeId);
    return `${perfume?.name ?? '—'} — ${size.sizeMl}ml`;
  };

  return (
    <div className="grid gap-5 xl:grid-cols-[1fr_1.2fr]">
      <div className="space-y-4 rounded-2xl border border-slate-800 bg-slate-950 p-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-lg font-bold">دفعات تغليف العطور</h3>
            <p className="text-sm text-slate-400">اربط تكلفة الزجاجة والرشاش والغطاء والعلبة والملصق بمورد ودفعة فعلية بدل الأرقام اليدوية فقط.</p>
          </div>
          {props.editingPackagingBatchId ? actionButton('إلغاء', props.resetPackagingBatchForm) : null}
        </div>

        <div className="grid gap-3 md:grid-cols-2">
          <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 md:col-span-2" value={props.packagingSizeId} onChange={(e) => props.setPackagingSizeId(e.target.value)}>
            <option value="">اختر حجم العطر</option>
            {props.sizes.map((size) => <option key={size.id} value={size.id}>{sizeLabel(size.id)}</option>)}
          </select>
          <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={props.packagingComponentType} onChange={(e) => props.setPackagingComponentType(e.target.value as PerfumePackagingComponentType)}>
            {Object.entries(componentLabel).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
          <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="اسم المورد" value={props.packagingSupplierName} onChange={(e) => props.setPackagingSupplierName(e.target.value)} />
          <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="رقم التشغيلة" value={props.packagingBatchNo} onChange={(e) => props.setPackagingBatchNo(e.target.value)} />
          <input type="date" className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={props.packagingPurchaseDate} onChange={(e) => props.setPackagingPurchaseDate(e.target.value)} />
          <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="تكلفة الوحدة" value={props.packagingUnitCost} onChange={(e) => props.setPackagingUnitCost(e.target.value)} />
          <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="الكمية المشتراة" value={props.packagingPurchasedUnits} onChange={(e) => props.setPackagingPurchasedUnits(e.target.value)} />
          <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="الرصيد المتبقي (اختياري عند الإنشاء)" value={props.packagingRemainingUnits} onChange={(e) => props.setPackagingRemainingUnits(e.target.value)} />
          <label className="flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2"><input type="checkbox" checked={props.packagingIsActive} onChange={(e) => props.setPackagingIsActive(e.target.checked)} /> نشطة</label>
          <label className="flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2"><input type="checkbox" checked={props.packagingIsDefault} onChange={(e) => props.setPackagingIsDefault(e.target.checked)} /> اجعلها السعر الافتراضي لهذا الحجم</label>
          <textarea className="min-h-[84px] rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 md:col-span-2" placeholder="ملاحظات" value={props.packagingNotes} onChange={(e) => props.setPackagingNotes(e.target.value)} />
        </div>

        <button className="rounded-xl bg-amber-600 px-4 py-2 font-bold text-white" onClick={() => props.savePackagingBatch.mutate()}>
          {props.editingPackagingBatchId ? 'حفظ دفعة التغليف' : 'إضافة دفعة تغليف'}
        </button>
      </div>

      <div className="space-y-4">
        <TableShell
          headers={['الحجم', 'العنصر', 'المورد/التشغيلة', 'التكلفة', 'المتبقي', 'الحالة', 'إجراءات']}
          emptyText="لا توجد دفعات تغليف بعد"
          rows={props.packagingBatches.map((row) => [
            sizeLabel(row.sizeId),
            componentLabel[row.componentType],
            <div key={`${row.id}-supplier`} className="space-y-1"><div>{row.supplierName || '—'}</div><div className="text-xs text-slate-500">{row.batchNo || 'بدون تشغيلة'}{row.purchaseDate ? ` — ${row.purchaseDate}` : ''}</div></div>,
            <div key={`${row.id}-cost`} className="space-y-1"><div>{formatMoney(Number(row.unitCost ?? 0))}</div><div className="text-xs text-slate-500">شراء: {Number(row.purchasedUnits ?? 0)}</div></div>,
            <div key={`${row.id}-remaining`} className="space-y-1"><div>{Number(row.remainingUnits ?? 0)}</div><div className="text-xs text-slate-500">{row.notes || '—'}</div></div>,
            <div key={`${row.id}-state`} className="space-y-1"><div>{row.isActive ? 'نشطة' : 'مؤرشفة'}</div><div className="text-xs text-amber-300">{row.isDefault ? 'افتراضية لهذا الحجم' : 'غير افتراضية'}</div></div>,
            <div key={`${row.id}-actions`} className="flex flex-wrap gap-2">
              {actionButton('تعديل', () => {
                props.setEditingPackagingBatchId(row.id);
                props.setPackagingSizeId(row.sizeId);
                props.setPackagingComponentType(row.componentType);
                props.setPackagingSupplierName(row.supplierName || '');
                props.setPackagingBatchNo(row.batchNo || '');
                props.setPackagingPurchaseDate(row.purchaseDate || '');
                props.setPackagingUnitCost(String(row.unitCost ?? 0));
                props.setPackagingPurchasedUnits(String(row.purchasedUnits ?? 0));
                props.setPackagingRemainingUnits(String(row.remainingUnits ?? 0));
                props.setPackagingNotes(row.notes || '');
                props.setPackagingIsActive(Boolean(row.isActive));
                props.setPackagingIsDefault(Boolean(row.isDefault));
              }, 'primary')}
              {actionButton('حذف', () => props.deletePackagingBatch.mutate(row.id), 'danger')}
            </div>
          ])}
        />
      </div>
    </div>
  );
}

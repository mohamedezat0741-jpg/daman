import type { ProductListRow } from '@shared/types/ipc';
import { TableShell, formatMoney } from '../../common/ModuleShell';
import { ProductMediaPreview } from '../shared';

export function ProductsListSection({
  items,
  isLoading,
  canEdit,
  onEdit,
  onToggleActive,
  onDelete
}: {
  items: ProductListRow[];
  isLoading: boolean;
  canEdit: boolean;
  onEdit: (item: ProductListRow) => void;
  onToggleActive: (item: ProductListRow) => void;
  onDelete: (item: ProductListRow) => void;
}) {
  if (isLoading) {
    return <div className="rounded-2xl border border-slate-800 bg-slate-900 px-4 py-6 text-center text-sm text-slate-400">جارٍ تحميل جدول المنتجات...</div>;
  }

  return (
    <TableShell
      headers={['الصورة', 'المنتج', 'SKU / باركود', 'التصنيف', 'سعر البيع', 'المتاح', 'الحالة', 'إجراءات']}
      emptyText="لا توجد منتجات"
      rows={items.map((item) => [
        item.imagePath ? (
          <div className="h-14 w-14 overflow-hidden rounded-xl border border-slate-700 bg-slate-950">
            <ProductMediaPreview assetPath={item.imagePath} alt={item.name} mediaKind="image" className="h-full w-full rounded-none bg-slate-950 object-contain" />
          </div>
        ) : (
          <span className="text-xs text-slate-500">بدون صورة</span>
        ),
        <div className="space-y-1">
          <div className="font-semibold text-slate-100">{item.name}</div>
          <div className="text-xs text-slate-400">{item.shortName || '—'}</div>
          <div className="text-xs text-slate-500">{item.brandName || 'بدون براند'} / {item.supplierName || 'بدون مورد'}</div>
        </div>,
        <div className="space-y-1 text-xs font-mono">
          <div>SKU: {item.sku}</div>
          <div>BAR: {item.barcode || '—'}</div>
        </div>,
        <div className="text-sm">{item.categoryName || '—'}</div>,
        <div className="text-sm font-semibold">{formatMoney(Number(item.price ?? 0))}</div>,
        <div className="space-y-1 text-sm">
          <div>{Number(item.qtyOnHand ?? 0)}</div>
          {Number(item.unassignedStock ?? 0) > 0 ? <div className="text-xs font-semibold text-amber-300">غير موزع: {Number(item.unassignedStock ?? 0)}</div> : null}
        </div>,
        <span className={`rounded-full border px-2 py-1 text-xs font-semibold ${item.isActive ? 'border-emerald-700 text-emerald-300' : 'border-slate-600 text-slate-400'}`}>{item.isActive ? 'نشط' : 'غير نشط'}</span>,
        canEdit ? (
          <div className="flex flex-wrap gap-2">
            <button className="rounded-xl border border-slate-700 px-3 py-2 text-sm font-semibold hover:bg-slate-800" onClick={() => onEdit(item)}>تعديل</button>
            <button className="rounded-xl border border-amber-700 px-3 py-2 text-sm font-semibold text-amber-200 hover:bg-amber-950/40" onClick={() => onToggleActive(item)}>{item.isActive ? 'أرشفة' : 'تفعيل'}</button>
            <button className="rounded-xl border border-rose-700 px-3 py-2 text-sm font-semibold text-rose-200 hover:bg-rose-950/40" onClick={() => onDelete(item)}>حذف</button>
          </div>
        ) : (
          <span className="text-xs text-slate-500">عرض فقط</span>
        )
      ])}
    />
  );
}

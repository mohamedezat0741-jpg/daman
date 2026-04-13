import type { ProductListRow } from '@shared/types/ipc';
import { TableShell, formatMoney } from '../../common/ModuleShell';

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
      headers={['الصورة', 'المنتج', 'التصنيف', 'الهوية', 'الأسعار', 'المخزون', 'بيانات إضافية', 'إجراءات']}
      emptyText="لا توجد منتجات"
      rows={items.map((item) => [
        item.imagePath ? (
          <img src={item.imagePath} alt={item.name} className="h-14 w-14 rounded-xl border border-slate-700 object-cover" />
        ) : (
          <span className="text-xs text-slate-500">بدون صورة</span>
        ),
        <div className="space-y-1">
          <div className="font-semibold text-slate-100">{item.name}</div>
          <div className="text-xs text-slate-400">{item.shortName || '—'}</div>
          <div className="text-xs text-slate-500">{item.brandName || 'بدون براند'} / {item.supplierName || 'بدون مورد'}</div>
        </div>,
        <div className="space-y-1 text-xs">
          <div>{item.categoryName || '—'}</div>
          <div className="text-slate-400">{item.productType || 'standard'}</div>
          <div className="text-slate-500">{item.isActive ? 'نشط' : 'غير نشط'}</div>
        </div>,
        <div className="space-y-1 text-xs font-mono">
          <div>SKU: {item.sku}</div>
          <div>BAR: {item.barcode || '—'}</div>
          <div>ALT: {item.alternateBarcode || '—'}</div>
        </div>,
        <div className="space-y-1 text-xs">
          <div>بيع: {formatMoney(Number(item.price ?? 0))}</div>
          <div>جملة: {formatMoney(Number(item.wholesalePrice ?? 0))}</div>
          <div>تكلفة: {formatMoney(Number(item.costPrice ?? 0))}</div>
          <div className="text-slate-400">ضريبة: {Number(item.taxRate ?? 0)}%</div>
        </div>,
        <div className="space-y-1 text-xs">
          <div>متاح: {Number(item.qtyOnHand ?? 0)}</div>
          <div>حد أدنى: {Number(item.minStock ?? 0)}</div>
          <div>إعادة طلب: {Number(item.reorderQty ?? 0)}</div>
          <div className="text-slate-400">الرف: {item.shelfCode || '—'}</div>
        </div>,
        <div className="space-y-1 text-xs">
          <div>{item.unitName || '—'} / {item.saleUnitName || '—'}</div>
          <div>{Number(item.unitSizeValue ?? 0) > 0 ? `${item.unitSizeValue} ${item.unitSizeUnit || ''}` : 'بدون حجم مسجل'}</div>
          <div>المنشأ: {item.originCountry || '—'}</div>
          <div className="text-slate-400">{item.requiresExpiry ? 'صلاحية' : '—'} {item.requiresBatchNo ? '/ باتش' : ''}</div>
        </div>,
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

import { TableShell, formatMoney } from '../../common/ModuleShell';
import type { PurchaseRow } from '../shared';

type PurchasesListSectionProps = {
  purchases: PurchaseRow[];
  isLoading: boolean;
  onSelectPurchase: (purchaseId: string) => void;
  onOpenDraft: (purchaseId: string) => void;
  onPostDraft: (purchaseId: string) => void;
  onCancelDraft: (purchaseId: string) => void;
};

export function PurchasesListSection({ purchases, isLoading, onSelectPurchase, onOpenDraft, onPostDraft, onCancelDraft }: PurchasesListSectionProps) {
  return (
    <div className="mb-5">
      <h3 className="mb-3 text-lg font-bold">فواتير الشراء</h3>
      <TableShell
        headers={['رقم الفاتورة', 'المورد', 'الحالة', 'الإجمالي', 'عدد الأصناف', 'التاريخ', 'إجراءات']}
        emptyText={isLoading ? 'جارٍ التحميل...' : 'لا توجد فواتير شراء'}
        rows={purchases.map((row) => [
          <button key={`${row.id}-view`} onClick={() => onSelectPurchase(row.id)} className="font-bold text-emerald-300 hover:underline">{row.purchaseNo}</button>,
          row.supplierName,
          row.status,
          formatMoney(row.total),
          row.itemsCount,
          new Date(row.createdAt).toLocaleString('ar-EG'),
          <div key={`${row.id}-actions`} className="flex flex-wrap gap-2">
            {row.status === 'draft' ? <button onClick={() => onOpenDraft(row.id)} className="rounded-xl border border-slate-700 px-3 py-1 text-xs">فتح</button> : null}
            {row.status === 'draft' ? <button onClick={() => onPostDraft(row.id)} className="rounded-xl border border-emerald-700 px-3 py-1 text-xs text-emerald-200">ترحيل</button> : null}
            {row.status === 'draft' ? <button onClick={() => onCancelDraft(row.id)} className="rounded-xl border border-rose-700 px-3 py-1 text-xs text-rose-200">إلغاء</button> : null}
            <button onClick={() => onSelectPurchase(row.id)} className="rounded-xl border border-sky-700 px-3 py-1 text-xs text-sky-200">تفاصيل</button>
          </div>
        ])}
      />
    </div>
  );
}

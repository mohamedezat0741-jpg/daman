import type { PurchaseDetailsPayment, PurchasePaymentMethod, SupplierReturnRefundMethod } from '@shared/types/ipc';
import { TableShell } from '../../common/ModuleShell';
import type { PurchaseDetails } from '../shared';

type PurchaseDetailsSidebarSectionProps = {
  details: PurchaseDetails;
  latePaymentAmount: string;
  latePaymentMethod: PurchasePaymentMethod;
  refundMethod: SupplierReturnRefundMethod;
  returnQtyMap: Record<string, string>;
  isAddingLatePayment: boolean;
  isCreatingReturn: boolean;
  onPrint: () => void;
  onAddLatePayment: () => void;
  onCreateReturn: () => void;
  setLatePaymentAmount: (value: string) => void;
  setLatePaymentMethod: (value: PurchasePaymentMethod) => void;
  setRefundMethod: (value: SupplierReturnRefundMethod) => void;
  setReturnQty: (lineId: string, value: string) => void;
};

export function PurchaseDetailsSidebarSection(props: PurchaseDetailsSidebarSectionProps) {
  const {
    details,
    latePaymentAmount,
    latePaymentMethod,
    refundMethod,
    returnQtyMap,
    isAddingLatePayment,
    isCreatingReturn,
    onPrint,
    onAddLatePayment,
    onCreateReturn,
    setLatePaymentAmount,
    setLatePaymentMethod,
    setRefundMethod,
    setReturnQty
  } = props;

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-lg font-bold">تفاصيل الفاتورة</h3>
          <button onClick={onPrint} className="rounded-xl border border-slate-700 px-3 py-2 text-sm">طباعة</button>
        </div>
        <div className="space-y-2 text-sm text-slate-300">
          <div><span className="text-slate-500">الرقم:</span> {details.header.docNo}</div>
          <div><span className="text-slate-500">المورد:</span> {details.header.partyName}</div>
          <div><span className="text-slate-500">الحالة:</span> {details.header.status}</div>
          <div><span className="text-slate-500">الإجمالي:</span> {new Intl.NumberFormat('ar-EG', { style: 'currency', currency: 'EGP' }).format(Number(details.header.total || 0))}</div>
          <div><span className="text-slate-500">أنشئت:</span> {new Date(details.header.createdAt).toLocaleString('ar-EG')}</div>
          {details.header.postedAt ? <div><span className="text-slate-500">رُحلت:</span> {new Date(details.header.postedAt).toLocaleString('ar-EG')}</div> : null}
        </div>
      </div>

      {details.header.status === 'posted' ? (
        <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4">
          <h3 className="mb-3 text-lg font-bold">سداد لاحق</h3>
          <div className="grid gap-3 md:grid-cols-2">
            <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" type="number" min="0" step="0.01" value={latePaymentAmount} onChange={(e) => setLatePaymentAmount(e.target.value)} placeholder="قيمة السداد" />
            <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={latePaymentMethod} onChange={(e) => setLatePaymentMethod(e.target.value as PurchasePaymentMethod)}>
              <option value="cash">نقدي</option>
              <option value="wallet">محفظة</option>
              <option value="card">بطاقة</option>
              <option value="credit">تخفيض مديونية</option>
            </select>
          </div>
          <button disabled={Number(latePaymentAmount || 0) <= 0 || isAddingLatePayment} onClick={onAddLatePayment} className="mt-3 rounded-xl bg-emerald-600 px-4 py-2 font-bold text-white disabled:opacity-50">إضافة السداد</button>
        </div>
      ) : null}

      {details.header.status === 'posted' ? (
        <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4">
          <h3 className="mb-3 text-lg font-bold">مرتجع مورد</h3>
          <div className="mb-3">
            <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={refundMethod} onChange={(e) => setRefundMethod(e.target.value as SupplierReturnRefundMethod)}>
              <option value="cash">استرداد نقدي</option>
              <option value="wallet">استرداد إلى محفظة</option>
              <option value="credit">تخفيض مديونية المورد</option>
            </select>
          </div>
          <TableShell
            headers={['الصنف', 'الكمية الأصلية', 'كمية المرتجع']}
            emptyText="لا توجد أصناف"
            rows={(details.lines ?? []).map((line) => [
              `${line.name} · ${line.sku}`,
              line.qty,
              <input key={line.id} className="w-24 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" type="number" min="0" max={line.qty} step="0.01" value={returnQtyMap[line.id] ?? ''} onChange={(e) => setReturnQty(line.id, e.target.value)} />
            ])}
          />
          <button disabled={isCreatingReturn || !(details.lines ?? []).some((line) => Number(returnQtyMap[line.id] || 0) > 0)} onClick={onCreateReturn} className="mt-3 rounded-xl bg-amber-600 px-4 py-2 font-bold text-white disabled:opacity-50">إنشاء مرتجع المورد</button>
        </div>
      ) : null}
    </div>
  );
}

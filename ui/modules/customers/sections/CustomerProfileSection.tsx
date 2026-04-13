import { formatMoney } from '../../common/ModuleShell';
import type { CustomerDetailsPayload } from '@shared/types/ipc';
import type { CustomerRow } from '../shared';

export type CustomerProfileSectionProps = {
  details?: CustomerDetailsPayload;
  selectedCustomer: CustomerRow;
  selectedCustomerId: string;
  actorUserId: string;
  paymentAmount: string;
  paymentMethod: 'cash' | 'wallet' | 'card';
  loyaltyDelta: string;
  loyaltyReason: string;
  messageDraft: string;
  isAddingPayment: boolean;
  isAdjustingLoyalty: boolean;
  isSendingStatement: boolean;
  isSendingMessage: boolean;
  setPaymentAmount: (value: string) => void;
  setPaymentMethod: (value: 'cash' | 'wallet' | 'card') => void;
  setLoyaltyDelta: (value: string) => void;
  setLoyaltyReason: (value: string) => void;
  setMessageDraft: (value: string) => void;
  onAddPayment: () => void;
  onAdjustLoyalty: () => void;
  onSendStatement: () => void;
  onSendMessage: () => void;
  onSetStatus: (value: { tone: 'success' | 'warning' | 'error' | 'neutral'; text: string }) => void;
};

export function CustomerProfileSection(props: CustomerProfileSectionProps) {
  const customer = props.details?.customer;
  const balance = Number(customer?.balance ?? props.selectedCustomer.balance ?? 0);
  const loyaltyPoints = Number(customer?.loyaltyPoints ?? props.selectedCustomer.loyaltyPoints ?? 0);

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4">
        <div className="mb-3 flex items-center justify-between"><h3 className="text-lg font-bold">بطاقة العميل</h3><button onClick={async () => { const result = await window.daman.exportCustomerStatementPdf(props.selectedCustomerId, props.actorUserId); props.onSetStatus(result.ok ? { tone: 'success', text: 'تم استخراج كشف الحساب PDF' } : { tone: 'error', text: result.error || 'فشل استخراج PDF' }); }} className="rounded-xl border border-slate-700 px-3 py-2 text-sm">PDF كشف الحساب</button></div>
        <div className="space-y-2 text-sm text-slate-300">
          <div><span className="text-slate-500">الاسم:</span> {customer?.name ?? props.selectedCustomer.name}</div>
          <div><span className="text-slate-500">الكود:</span> {customer?.code ?? props.selectedCustomer.code}</div>
          <div><span className="text-slate-500">الهاتف:</span> {customer?.phone || '-'}</div>
          <div><span className="text-slate-500">واتساب:</span> {customer?.whatsapp || '-'}</div>
          <div><span className="text-slate-500">التصنيف:</span> {customer?.customerType || 'retail'}</div>
          <div><span className="text-slate-500">الحد الائتماني:</span> {formatMoney(Number(customer?.creditLimit ?? 0))}</div>
          <div><span className="text-slate-500">الرصيد:</span> {formatMoney(balance)}</div>
          <div><span className="text-slate-500">نقاط الولاء:</span> {loyaltyPoints}</div>
          <div><span className="text-slate-500">ملاحظات:</span> {customer?.notes || '-'}</div>
          <div><span className="text-slate-500">تذكير المديونية:</span> {balance > 0 ? 'العميل عليه رصيد مستحق ويحتاج متابعة.' : 'لا توجد مديونية حالية.'}</div>
        </div>
        <div className="mt-4 grid gap-3 md:grid-cols-2">
          <div className="rounded-xl border border-slate-800 bg-slate-900 p-3 text-sm"><div className="text-slate-400">عدد الفواتير</div><div className="text-lg font-bold">{props.details?.stats?.salesCount ?? 0}</div></div>
          <div className="rounded-xl border border-slate-800 bg-slate-900 p-3 text-sm"><div className="text-slate-400">إجمالي المبيعات</div><div className="text-lg font-bold">{formatMoney(Number(props.details?.stats?.salesTotal ?? 0))}</div></div>
          <div className="rounded-xl border border-slate-800 bg-slate-900 p-3 text-sm"><div className="text-slate-400">متوسط الفاتورة</div><div className="text-lg font-bold">{formatMoney(Number(props.details?.stats?.averageTicket ?? 0))}</div></div>
          <div className="rounded-xl border border-slate-800 bg-slate-900 p-3 text-sm"><div className="text-slate-400">آخر شراء</div><div className="text-sm font-bold">{props.details?.stats?.lastSaleAt ? new Date(props.details.stats.lastSaleAt).toLocaleString('ar-EG') : '-'}</div></div>
        </div>
        <div className="mt-4">
          <h4 className="mb-2 text-sm font-bold">تقادم المديونية</h4>
          <div className="grid gap-3 md:grid-cols-2">
            <div className="rounded-xl border border-slate-800 bg-slate-900 p-3 text-sm">حالي حتى 30 يوم: <strong>{formatMoney(Number(props.details?.aging?.current ?? 0))}</strong></div>
            <div className="rounded-xl border border-slate-800 bg-slate-900 p-3 text-sm">31-60 يوم: <strong>{formatMoney(Number(props.details?.aging?.days30 ?? 0))}</strong></div>
            <div className="rounded-xl border border-slate-800 bg-slate-900 p-3 text-sm">61-90 يوم: <strong>{formatMoney(Number(props.details?.aging?.days60 ?? 0))}</strong></div>
            <div className="rounded-xl border border-slate-800 bg-slate-900 p-3 text-sm">أكثر من 90 يوم: <strong>{formatMoney(Number(props.details?.aging?.days90Plus ?? 0))}</strong></div>
          </div>
        </div>
      </div>

      <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4">
        <h3 className="mb-3 text-lg font-bold">تسجيل سداد</h3>
        <div className="grid gap-3 md:grid-cols-2">
          <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" type="number" min="0" step="0.01" value={props.paymentAmount} onChange={(event) => props.setPaymentAmount(event.target.value)} placeholder="المبلغ" />
          <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={props.paymentMethod} onChange={(event) => props.setPaymentMethod(event.target.value as 'cash' | 'wallet' | 'card')}>
            <option value="cash">نقدي</option>
            <option value="wallet">محفظة</option>
            <option value="card">بطاقة</option>
          </select>
        </div>
        <button disabled={props.isAddingPayment || Number(props.paymentAmount || 0) <= 0} onClick={props.onAddPayment} className="mt-3 rounded-xl bg-emerald-600 px-4 py-2 font-bold text-white disabled:opacity-50">تسجيل السداد</button>
      </div>

      <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4">
        <h3 className="mb-3 text-lg font-bold">تعديل نقاط الولاء</h3>
        <div className="grid gap-3 md:grid-cols-2">
          <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" type="number" value={props.loyaltyDelta} onChange={(event) => props.setLoyaltyDelta(event.target.value)} placeholder="فرق النقاط (+/-)" />
          <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={props.loyaltyReason} onChange={(event) => props.setLoyaltyReason(event.target.value)} placeholder="سبب التعديل" />
        </div>
        <button disabled={props.isAdjustingLoyalty || Number(props.loyaltyDelta || 0) === 0 || !props.loyaltyReason.trim()} onClick={props.onAdjustLoyalty} className="mt-3 rounded-xl bg-violet-600 px-4 py-2 font-bold text-white disabled:opacity-50">تنفيذ التعديل</button>
      </div>

      <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4">
        <h3 className="mb-3 text-lg font-bold">واتساب</h3>
        <div className="mb-3 flex flex-wrap gap-2">
          <button disabled={props.isSendingStatement || !props.actorUserId} onClick={props.onSendStatement} className="rounded-xl bg-emerald-700 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">إرسال كشف الحساب</button>
          <button disabled={props.isSendingMessage || !props.actorUserId} onClick={() => props.setMessageDraft(`تذكير ودّي بالسداد للعميل ${customer?.name || props.selectedCustomer.name}، الرصيد الحالي ${formatMoney(balance)}، ونقاط الولاء ${loyaltyPoints}.`)} className="rounded-xl border border-amber-700 px-4 py-2 text-sm font-bold text-amber-200 disabled:opacity-50">تذكير مديونية</button>
          <button onClick={async () => { const result = await window.daman.exportCustomerStatementPdf(props.selectedCustomerId, props.actorUserId); props.onSetStatus(result.ok ? { tone: 'success', text: 'تم استخراج كشف الحساب PDF' } : { tone: 'error', text: result.error || 'فشل استخراج PDF' }); }} className="rounded-xl border border-slate-700 px-4 py-2 text-sm font-bold text-slate-200">PDF كشف الحساب</button>
        </div>
        <textarea className="min-h-28 w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={props.messageDraft} onChange={(event) => props.setMessageDraft(event.target.value)} placeholder="رسالة واتساب مخصصة" />
        <button disabled={props.isSendingMessage || !props.messageDraft.trim()} onClick={props.onSendMessage} className="mt-3 rounded-xl border border-slate-700 px-4 py-2 font-bold text-slate-200 disabled:opacity-50">إرسال رسالة</button>
      </div>
    </div>
  );
}

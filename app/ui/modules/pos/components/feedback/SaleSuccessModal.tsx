import { formatMoney } from '../../shared';

type Props = {
  open: boolean;
  invoiceNo: string;
  total: number;
  customerName: string;
  canSendInvoice: boolean;
  sending?: boolean;
  onClose: () => void;
  onNewSale: () => void;
  onSendInvoice: () => void;
};

export function SaleSuccessModal({ open, invoiceNo, total, customerName, canSendInvoice, sending = false, onClose, onNewSale, onSendInvoice }: Props) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm pos-soft-enter">
      <div className="w-full max-w-xl rounded-[28px] border border-emerald-800/50 bg-slate-950 p-6 shadow-2xl shadow-black/50">
        <div className="mb-5 flex items-center gap-3 rounded-3xl border border-emerald-800/40 bg-emerald-950/20 px-4 py-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-emerald-500/15 text-xl text-emerald-200">✓</span>
          <div>
            <div className="text-sm font-bold text-white">اكتملت العملية بنجاح</div>
            <div className="text-xs text-slate-400">اختر الإجراء التالي بسرعة بدون الرجوع للشاشة السابقة.</div>
          </div>
        </div>
        <div className="mb-5 flex items-start justify-between gap-4">
          <div>
            <div className="text-xs font-semibold tracking-[0.22em] text-emerald-300/80">SALE COMPLETED</div>
            <h3 className="mt-2 text-2xl font-bold text-white">تم اعتماد الفاتورة بنجاح</h3>
            <p className="mt-2 text-sm text-slate-400">{invoiceNo} • {customerName} • {formatMoney(total)}</p>
          </div>
          <button type="button" onClick={onClose} className="rounded-2xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-300 hover:border-slate-600">إغلاق</button>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <button
            type="button"
            onClick={onSendInvoice}
            disabled={!canSendInvoice || sending}
            className="rounded-2xl border border-emerald-700 bg-emerald-950/20 px-4 py-4 text-sm font-semibold text-emerald-100 transition hover:scale-[1.01] hover:border-emerald-500 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {sending ? 'جارٍ إرسال الفاتورة...' : canSendInvoice ? 'إرسال الفاتورة واتساب' : 'العميل النقدي لا يرسل له تلقائيًا'}
          </button>
          <button type="button" onClick={onNewSale} className="rounded-2xl bg-amber-600 px-4 py-4 text-sm font-semibold text-white transition hover:scale-[1.01] hover:bg-amber-500 active:scale-[0.98]">فتح فاتورة جديدة</button>
        </div>
      </div>
    </div>
  );
}

import { AlertPanel } from '../../common/ModuleShell';
import type { CartLine, PaymentMethod, StatusTone } from '../shared';
import { denominations, formatMoney, paymentMethodLabel } from '../shared';

type Props = {
  cart: CartLine[];
  totalItems: number;
  mutationPending: boolean;
  clearCart: () => void;
  removeLine: (lineId: string) => void;
  updateLineQty: (lineId: string, nextQty: number) => void;
  updateLineDiscount: (lineId: string, nextDiscount: number) => void;
  quickLineDiscount: (lineId: string, amount: number) => void;
  lastCompletedSale: { saleId: string; invoiceNo: string; total: number; customerName: string; canSendInvoice: boolean } | null;
  sendInvoicePending: boolean;
  sendLastInvoice: (saleId: string) => void;
  cashCounter: Record<string, number>;
  setDenominationCount: (denomination: number, count: number) => void;
  countedCashTotal: number;
  cashVariance: number;
  paymentMethod: PaymentMethod;
  calculatorExpression: string;
  setCalculatorExpression: (value: string) => void;
  appendCalculator: (value: string) => void;
  loyaltyEnabled: boolean;
  isCashCustomer: boolean;
  redeemPoints: string;
  setRedeemPoints: (value: string) => void;
  quickRedeem: (points: number) => void;
  redeemAmount: number;
  subtotal: number;
  discountTotal: number;
  grandTotal: number;
  paymentIssue: string | null;
  submitSale: () => void;
  status: { tone: StatusTone; message: string } | null;
};

export function PosCartSection(props: Props) {
  const {
    cart,
    totalItems,
    mutationPending,
    clearCart,
    removeLine,
    updateLineQty,
    updateLineDiscount,
    quickLineDiscount,
    lastCompletedSale,
    sendInvoicePending,
    sendLastInvoice,
    cashCounter,
    setDenominationCount,
    countedCashTotal,
    cashVariance,
    paymentMethod,
    calculatorExpression,
    setCalculatorExpression,
    appendCalculator,
    loyaltyEnabled,
    isCashCustomer,
    redeemPoints,
    setRedeemPoints,
    quickRedeem,
    redeemAmount,
    subtotal,
    discountTotal,
    grandTotal,
    paymentIssue,
    submitSale,
    status
  } = props;

  const calculatorResult = (() => {
    const normalized = calculatorExpression.replace(/[^0-9+\-*/(). ]/g, '').trim();
    if (!normalized) return 0;
    try {
      // eslint-disable-next-line no-new-func
      const result = Function(`"use strict"; return (${normalized});`)();
      return Number.isFinite(Number(result)) ? Number(result) : 0;
    } catch {
      return 0;
    }
  })();

  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-xl font-bold">سلة البيع</h3>
        <button
          onClick={clearCart}
          disabled={!cart.length || mutationPending}
          className="rounded-xl border border-slate-700 px-3 py-2 text-sm text-slate-300 transition hover:border-rose-500 hover:text-rose-200 disabled:cursor-not-allowed disabled:opacity-50"
        >
          مسح السلة
        </button>
      </div>
      <div className="mt-2 text-xs text-slate-500">عدد الأصناف: {cart.length} · عدد القطع: {totalItems}</div>

      <div className="mt-4 space-y-3">
        {cart.map((line) => (
          <div key={line.id} className="rounded-xl border border-slate-800 bg-slate-950 p-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="font-medium">{line.name}</div>
                <div className="text-xs text-slate-500">{line.sku}</div>
              </div>
              <div className="text-left">
                <div className="text-sm">{formatMoney(line.qty * line.price - line.discount)}</div>
                <button onClick={() => removeLine(line.id)} className="mt-2 text-xs text-rose-300 hover:text-rose-200">حذف من السلة</button>
              </div>
            </div>
            <div className="mt-3 grid gap-2 md:grid-cols-[1fr_auto_auto_auto_auto]">
              <input type="number" min="1" max={line.qtyOnHand} value={line.qty} onChange={(e) => updateLineQty(line.id, Number(e.target.value || 1))} className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" />
              <button onClick={() => updateLineQty(line.id, Math.max(1, line.qty - 1))} className="rounded-xl border border-slate-700 px-3 py-2 text-xs">-1</button>
              <button onClick={() => updateLineQty(line.id, line.qty + 1)} className="rounded-xl border border-slate-700 px-3 py-2 text-xs">+1</button>
              <button onClick={() => updateLineQty(line.id, line.qty + 2)} className="rounded-xl border border-slate-700 px-3 py-2 text-xs">+2</button>
              <button onClick={() => updateLineQty(line.id, line.qty + 5)} className="rounded-xl border border-slate-700 px-3 py-2 text-xs">+5</button>
              <input type="number" min="0" value={line.discount} onChange={(e) => updateLineDiscount(line.id, Number(e.target.value || 0))} className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 md:col-span-5" />
            </div>
            <div className="mt-2 flex flex-wrap gap-2">
              {[5, 10, 20, 50].map((amount) => <button key={amount} onClick={() => quickLineDiscount(line.id, amount)} className="rounded-lg border border-slate-700 px-2 py-1 text-xs text-slate-300">خصم +{amount}</button>)}
              <button onClick={() => updateLineDiscount(line.id, 0)} className="rounded-lg border border-rose-700 px-2 py-1 text-xs text-rose-200">تصفير الخصم</button>
            </div>
            <div className="mt-2 text-xs text-slate-500">الحد المتاح: {line.qtyOnHand} · قيمة السطر قبل الخصم: {formatMoney(line.qty * line.price)}</div>
          </div>
        ))}
        {!cart.length && <div className="rounded-xl border border-dashed border-slate-700 bg-slate-950 p-6 text-center text-slate-500">السلة فارغة. اختر منتجًا من القائمة.</div>}
      </div>

      {lastCompletedSale && (
        <div className="mt-5 rounded-2xl border border-emerald-700/40 bg-emerald-950/10 p-4">
          <div className="text-sm text-slate-300">آخر فاتورة معتمدة: <span className="font-bold text-white">{lastCompletedSale.invoiceNo}</span> للعميل {lastCompletedSale.customerName}</div>
          <div className="mt-1 text-xs text-slate-400">القيمة: {formatMoney(lastCompletedSale.total)}</div>
          <button
            onClick={() => sendLastInvoice(lastCompletedSale.saleId)}
            disabled={!lastCompletedSale.canSendInvoice || sendInvoicePending}
            className="mt-3 w-full rounded-xl border border-emerald-700/50 bg-slate-950 px-4 py-3 text-sm font-bold text-emerald-300 transition hover:border-emerald-500 hover:text-emerald-200 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {sendInvoicePending ? 'جارٍ إرسال الفاتورة...' : lastCompletedSale.canSendInvoice ? 'إرسال الفاتورة الأخيرة عبر واتساب' : 'البيع النقدي بدون عميل محدد - الإرسال غير متاح'}
          </button>
        </div>
      )}

      <div className="mt-5 grid gap-4 border-t border-slate-800 pt-4 xl:grid-cols-2">
        <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4">
          <div className="mb-3 flex items-center justify-between"><h4 className="font-bold">عداد النقدية</h4><span className="text-xs text-slate-500">يساعد الكاشير على مراجعة المقبوض</span></div>
          <div className="grid gap-2 md:grid-cols-3">
            {denominations.map((value) => (
              <label key={value} className="rounded-xl border border-slate-800 bg-slate-900 p-2 text-sm">
                <div className="mb-1 text-slate-400">{formatMoney(Number(value))}</div>
                <input type="number" min="0" value={cashCounter[String(value)] ?? 0} onChange={(e) => setDenominationCount(Number(value), Number(e.target.value || 0))} className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1" />
              </label>
            ))}
          </div>
          <div className="mt-3 grid gap-3 md:grid-cols-2">
            <div className="rounded-xl border border-slate-800 bg-slate-900 p-3 text-sm"><div className="text-slate-400">إجمالي النقد المعدود</div><div className="mt-2 text-lg font-bold text-emerald-300">{formatMoney(countedCashTotal)}</div></div>
            <div className="rounded-xl border border-slate-800 bg-slate-900 p-3 text-sm"><div className="text-slate-400">الفرق عن الصافي</div><div className={`mt-2 text-lg font-bold ${cashVariance === 0 ? 'text-emerald-300' : cashVariance > 0 ? 'text-amber-300' : 'text-rose-300'}`}>{paymentMethod === 'cash' ? formatMoney(cashVariance) : 'غير مطبق إلا على النقدي'}</div></div>
          </div>
        </div>
        <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4">
          <div className="mb-3 flex items-center justify-between"><h4 className="font-bold">الآلة الحاسبة السريعة</h4><button onClick={() => setCalculatorExpression('')} className="rounded-lg border border-slate-700 px-2 py-1 text-xs">مسح</button></div>
          <input value={calculatorExpression} onChange={(e) => setCalculatorExpression(e.target.value)} className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-left" dir="ltr" placeholder="0+0*0" />
          <div className="mt-3 rounded-xl border border-slate-800 bg-slate-900 p-3 text-sm"><div className="text-slate-400">الناتج</div><div className="mt-1 text-2xl font-bold text-emerald-300">{formatMoney(calculatorResult)}</div></div>
          <div className="mt-3 grid grid-cols-4 gap-2">
            {['7','8','9','/','4','5','6','*','1','2','3','-','0','.','+','()'].map((token, idx) => (
              <button key={`${token}-${idx}`} onClick={() => appendCalculator(token === '()' ? '()' : token)} className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm font-bold hover:border-emerald-600">{token}</button>
            ))}
          </div>
        </div>
      </div>

      <div className="mt-5 space-y-2 border-t border-slate-800 pt-4 text-sm">
        {loyaltyEnabled && !isCashCustomer && (
          <div className="rounded-xl border border-slate-800 bg-slate-950 p-3">
            <div className="mb-2 text-xs text-slate-500">استهلاك نقاط الولاء</div>
            <div className="flex flex-wrap items-center gap-2">
              <input type="number" min="0" value={redeemPoints} onChange={(e) => setRedeemPoints(e.target.value)} className="w-32 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" />
              <div className="flex flex-wrap gap-1">
                {[10, 25, 50, 100].map((step) => <button key={step} onClick={() => quickRedeem(step)} className="rounded-lg border border-slate-700 px-2 py-1 text-xs">+{step} نقطة</button>)}
                <button onClick={() => setRedeemPoints('0')} className="rounded-lg border border-rose-700 px-2 py-1 text-xs text-rose-200">تصفير</button>
              </div>
              <div className="text-xs text-slate-400">القيمة المخصومة: {formatMoney(redeemAmount)}</div>
            </div>
          </div>
        )}
        <div className="flex justify-between"><span>طريقة الدفع</span><span>{paymentMethodLabel(paymentMethod)}</span></div>
        <div className="flex justify-between"><span>الإجمالي قبل الخصم</span><span>{formatMoney(subtotal)}</span></div>
        <div className="flex justify-between"><span>الخصم</span><span>{formatMoney(discountTotal)}</span></div>
        <div className="flex justify-between"><span>خصم نقاط الولاء</span><span>{formatMoney(redeemAmount)}</span></div>
        <div className="flex justify-between text-lg font-bold"><span>الصافي</span><span>{formatMoney(grandTotal)}</span></div>
        {paymentIssue && <AlertPanel tone="warning">{paymentIssue}</AlertPanel>}
        <button onClick={submitSale} disabled={Boolean(paymentIssue) || mutationPending} className="mt-4 w-full rounded-xl bg-emerald-600 px-4 py-3 font-bold transition hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-60">{mutationPending ? 'جارٍ الاعتماد...' : 'اعتماد البيع'}</button>
        {status && <AlertPanel tone={status.tone}>{status.message}</AlertPanel>}
      </div>
    </section>
  );
}

import { useMemo, useRef, useState } from 'react';
import type { PosPaymentMethod, PosPaymentRuntime } from '../../../../../shared/types/pos';
import type { MarketingPersistedCoupon } from '../../../../../shared/types/marketing';
import type { Customer, StatusTone, Terminal, Wallet } from '../../shared';
import { formatMoney } from '../../shared';
import type { SplitPaymentRow } from '../payment/PaymentPanel';

type CheckoutStep = 'customer' | 'payment' | 'review';

type Props = {
  customers: Customer[];
  customer?: Customer;
  onCustomerChange: (customerId: string | null) => void;
  onQuickCreateCustomer: (input: { code?: string; name: string; phone?: string }) => Promise<void>;
  totalItems: number;
  subtotal: number;
  discountTotal: number;
  orderDiscountTotal: number;
  couponDiscountTotal: number;
  setOrderDiscountTotal: (value: number) => void;
  activeCoupon?: MarketingPersistedCoupon | null;
  couponPreview?: {
    discountAmount: number;
    marginAfterDiscount: number;
    usable: boolean;
    reason: string;
  } | null;
  appliedCoupon?: MarketingPersistedCoupon | null;
  onApplyCoupon: () => void;
  onClearCoupon: () => void;
  redeemAmount: number;
  grandTotal: number;
  loyaltyEnabled: boolean;
  loyaltyPointValue?: number;
  isCashCustomer: boolean;
  redeemPoints: string;
  setRedeemPoints: (value: string) => void;
  quickRedeem: (points: number) => void;
  paymentMethod: PosPaymentMethod;
  setPaymentMethod: (method: PosPaymentMethod) => void;
  paymentRuntime: PosPaymentRuntime;
  prepareInlinePayment: () => void;
  resetPaymentRuntime: () => void;
  wallets: Wallet[];
  terminals: Terminal[];
  splitEnabled: boolean;
  splitRows: SplitPaymentRow[];
  splitSummary: { allocated: number; remaining: number; issue: string | null; pending?: number; failed?: number; overPaid?: number };
  onSplitToggle: (value: boolean) => void;
  onSplitRowsChange: (rows: SplitPaymentRow[]) => void;
  readinessMessage: string;
  canSubmit: boolean;
  submitSale: () => void;
  clearCart: () => void;
  status: { tone: StatusTone; message: string } | null;
  mutationPending: boolean;
  lastCompletedSale?: { saleId: string; invoiceNo: string; total: number; customerName: string; canSendInvoice: boolean } | null;
  onSendInvoice?: (saleId: string) => void;
  sendInvoicePending?: boolean;
  onOpenExecution: (request?: { tab?: 'wallet' | 'machine' | 'terminal'; amount?: number; rowId?: string }) => void;
};

const methods: Array<{ key: PosPaymentMethod; label: string; icon: string; hint: string }> = [
  { key: 'cash', label: 'نقدي', icon: '▰', hint: 'تحصيل فوري من الخزنة' },
  { key: 'wallet', label: 'محفظة', icon: '▣', hint: 'محفظة إلكترونية' },
  { key: 'card', label: 'بطاقة', icon: '▤', hint: 'ترمينال أو بطاقة بنكية' },
  { key: 'machine', label: 'ماكينة', icon: '▥', hint: 'تنفيذ عبر ماكينة' },
  { key: 'credit', label: 'آجل', icon: '⌁', hint: 'تسجيل على حساب العميل' }
];

const statusLabel = { draft: 'مسودة', pending: 'ينتظر', confirmed: 'مؤكد', failed: 'فشل' } as const;

const statusToneClass = {
  draft: 'border-slate-700 bg-slate-900/70 text-slate-300',
  pending: 'border-amber-400/30 bg-amber-500/10 text-amber-200',
  confirmed: 'border-emerald-400/30 bg-emerald-500/10 text-emerald-200',
  failed: 'border-rose-400/30 bg-rose-500/10 text-rose-200'
} as const;

function cx(...classes: Array<string | false | null | undefined>) {
  return classes.filter(Boolean).join(' ');
}

function flag(value: number | boolean | null | undefined) {
  return value === true || Number(value ?? 0) === 1;
}

function normalizePhone(value?: string | null) {
  const arabicDigits: Record<string, string> = {
    '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4', '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9',
    '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4', '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9'
  };
  const normalized = String(value ?? '')
    .replace(/[٠-٩۰-۹]/g, (digit) => arabicDigits[digit] ?? digit)
    .replace(/[^\d]/g, '');
  return normalized || '';
}

function isAnonymousCustomer(customer?: Customer | null) {
  if (!customer) return true;
  const mode = String(customer.customerMode ?? '').trim();
  if (mode === 'anonymous') return true;
  if (flag(customer.isAnonymous)) return true;
  if (customer.id === 'cust-cash' || String(customer.code ?? '').toUpperCase() === 'CASH') return true;
  return false;
}

function StepButton({ step, current, done, label, onClick }: { step: CheckoutStep; current: CheckoutStep; done?: boolean; label: string; onClick: () => void }) {
  const active = step === current;
  return (
    <button
      type="button"
      onClick={onClick}
      className={cx(
        'h-11 rounded-2xl border px-3 text-sm font-black transition',
        active
          ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-100 shadow-[0_0_28px_rgba(16,185,129,0.12)]'
          : done
            ? 'border-cyan-400/25 bg-cyan-500/10 text-cyan-200 hover:bg-cyan-500/15'
            : 'border-slate-800 bg-slate-900/55 text-slate-400 hover:bg-slate-900'
      )}
    >
      {done && !active ? '✓ ' : ''}{label}
    </button>
  );
}

function StatLine({ label, value, tone = 'default' }: { label: string; value: React.ReactNode; tone?: 'default' | 'good' | 'warn' | 'bad' }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-950/55 px-3 py-2">
      <span className="text-xs text-slate-500">{label}</span>
      <strong className={cx('text-sm font-black', tone === 'good' ? 'text-emerald-300' : tone === 'warn' ? 'text-amber-300' : tone === 'bad' ? 'text-rose-300' : 'text-slate-100')}>{value}</strong>
    </div>
  );
}

function MiniCard({ label, value, tone = 'default' }: { label: string; value: React.ReactNode; tone?: 'default' | 'good' | 'warn' | 'bad' }) {
  return (
    <div className="rounded-2xl border border-slate-800 bg-white/[0.03] p-3">
      <div className="text-xs text-slate-500">{label}</div>
      <div className={cx('mt-1 text-lg font-black', tone === 'good' ? 'text-emerald-300' : tone === 'warn' ? 'text-amber-300' : tone === 'bad' ? 'text-rose-300' : 'text-white')}>{value}</div>
    </div>
  );
}

function MoneySummary({ subtotal, discountTotal, orderDiscountTotal, couponDiscountTotal, redeemAmount, grandTotal, remaining }: {
  subtotal: number;
  discountTotal: number;
  orderDiscountTotal: number;
  couponDiscountTotal: number;
  redeemAmount: number;
  grandTotal: number;
  remaining: number;
}) {
  const totalDiscounts = discountTotal + orderDiscountTotal + couponDiscountTotal;
  return (
    <div className="overflow-hidden rounded-[28px] border border-slate-800 bg-slate-950/80">
      <div className="border-b border-slate-800 bg-slate-900/60 px-4 py-3">
        <div className="text-xs text-slate-500">ملخص المبلغ</div>
        <div className="mt-1 text-sm text-slate-300">الإجمالي ← الخصومات ← النقاط ← المطلوب</div>
      </div>
      <div className="space-y-2 p-4">
        <div className="flex items-center justify-between rounded-2xl border border-slate-800 bg-slate-900/55 px-4 py-3">
          <span className="text-sm text-slate-400">الإجمالي قبل الخصم</span>
          <strong className="text-base font-black text-white">{formatMoney(subtotal)}</strong>
        </div>
        <div className="flex items-center justify-between rounded-2xl border border-amber-500/20 bg-amber-500/10 px-4 py-3">
          <span className="text-sm text-amber-100/80">إجمالي الخصومات</span>
          <strong className="text-base font-black text-amber-300">- {formatMoney(totalDiscounts)}</strong>
        </div>
        {couponDiscountTotal > 0 ? (
          <div className="flex items-center justify-between rounded-2xl border border-cyan-500/20 bg-cyan-500/10 px-4 py-3">
            <span className="text-sm text-cyan-100/80">كوبون تسويقي</span>
            <strong className="text-base font-black text-cyan-300">- {formatMoney(couponDiscountTotal)}</strong>
          </div>
        ) : null}
        <div className="flex items-center justify-between rounded-2xl border border-emerald-500/20 bg-emerald-500/10 px-4 py-3">
          <span className="text-sm text-emerald-100/80">خصم نقاط الولاء</span>
          <strong className="text-base font-black text-emerald-300">- {formatMoney(redeemAmount)}</strong>
        </div>
        <div className="my-2 h-px bg-slate-800" />
        <div className="rounded-[24px] border border-cyan-400/25 bg-cyan-500/10 p-4">
          <div className="flex items-center justify-between gap-3">
            <span className="text-sm font-bold text-cyan-100/80">المبلغ المطلوب للدفع</span>
            <strong className="text-3xl font-black tracking-tight text-white">{formatMoney(grandTotal)}</strong>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <StatLine label="المدفوع" value={formatMoney(Math.max(0, grandTotal - remaining))} tone="good" />
            <StatLine label="المتبقي" value={formatMoney(remaining)} tone={remaining > 0 ? 'warn' : 'good'} />
          </div>
        </div>
      </div>
    </div>
  );
}

export function PosCheckoutWorkspace(props: Props) {
  const [step, setStep] = useState<CheckoutStep>('customer');
  const [loyaltyOpen, setLoyaltyOpen] = useState(false);
  const [discountOpen, setDiscountOpen] = useState(false);
  const [discountInput, setDiscountInput] = useState(String(props.orderDiscountTotal || ''));
  const [customerSearch, setCustomerSearch] = useState('');
  const [customerMode, setCustomerMode] = useState<'active' | 'recent' | 'all'>('active');
  const [quickFormOpen, setQuickFormOpen] = useState(false);
  const [quickName, setQuickName] = useState('');
  const [quickPhone, setQuickPhone] = useState('');
  const [quickSaving, setQuickSaving] = useState(false);
  const customerSearchRef = useRef<HTMLInputElement | null>(null);

  const isAnonymousSale = props.isCashCustomer || isAnonymousCustomer(props.customer);
  const pointValue = Number(props.loyaltyPointValue ?? 0.05);
  const availablePoints = props.loyaltyEnabled && !isAnonymousSale ? Number(props.customer?.loyaltyPoints ?? 0) : 0;
  const usedPoints = Math.max(0, Number(props.redeemPoints || 0));
  const maxDiscount = Math.max(0, props.subtotal - props.discountTotal);
  const maxRedeemPoints = pointValue > 0 ? Math.floor(Math.min(availablePoints, Math.max(0, props.subtotal - props.discountTotal - props.orderDiscountTotal) / pointValue)) : 0;
  const loyaltyAvailable = props.loyaltyEnabled && !isAnonymousSale && availablePoints > 0 && maxRedeemPoints > 0;
  const selectedMethod = methods.find((method) => method.key === props.paymentMethod) ?? methods[0];

  const singlePaymentConfirmed = props.paymentRuntime?.status === 'prepared' && props.paymentRuntime.method === props.paymentMethod;
  const paidAmount = props.splitEnabled ? props.splitSummary.allocated : (singlePaymentConfirmed ? props.paymentRuntime.amount : 0);
  const remaining = props.splitEnabled ? Math.max(0, props.splitSummary.remaining) : Math.max(0, props.grandTotal - paidAmount);
  const hasCart = props.totalItems > 0 && props.subtotal > 0;
  const customerBlocked = props.paymentMethod === 'credit' && isAnonymousSale;
  const canInlinePrepare = props.paymentMethod === 'cash' || props.paymentMethod === 'credit';
  const paymentReady = props.splitEnabled
    ? props.canSubmit && !props.splitSummary.issue && remaining <= 0
    : props.canSubmit && singlePaymentConfirmed && remaining <= 0;
  const stepIndex = step === 'customer' ? 1 : step === 'payment' ? 2 : 3;
  const progressWidth = `${Math.max(10, Math.min(100, stepIndex * 33.3))}%`;

  const customerName = isAnonymousSale ? 'بيع سريع' : props.customer?.name ?? 'بيع سريع';
  const customerPhone = isAnonymousSale ? 'الفاتورة لن ترتبط بعميل أو نقاط.' : props.customer?.phone ?? 'بدون رقم';
  const customerBalance = Number(props.customer?.balance ?? 0);

  const visibleCustomers = useMemo(() => {
    const q = customerSearch.trim().toLowerCase();
    const sorted = props.customers
      .filter((customer) => !isAnonymousCustomer(customer))
      .sort((a, b) => a.name.localeCompare(b.name, 'ar'));
    if (q) return sorted.filter((customer) => `${customer.name} ${customer.phone ?? ''} ${customer.code ?? ''}`.toLowerCase().includes(q)).slice(0, 8);
    if (customerMode === 'active') return sorted.filter((customer) => customer.id === props.customer?.id || Math.abs(Number(customer.balance || 0)) > 0).slice(0, 6);
    if (customerMode === 'recent') return sorted.slice(0, 6);
    return sorted.slice(0, 10);
  }, [customerMode, customerSearch, props.customer?.id, props.customers]);

  const searchedPhone = normalizePhone(customerSearch);
  const existingCustomerByPhone = useMemo(() => {
    if (searchedPhone.length < 5) return null;
    return props.customers.find((customer) => !isAnonymousCustomer(customer) && normalizePhone(customer.normalizedPhone || customer.phone || customer.whatsapp) === searchedPhone) ?? null;
  }, [props.customers, searchedPhone]);
  const shouldShowQuickForm = quickFormOpen || (searchedPhone.length >= 7 && !existingCustomerByPhone);

  const loyaltyIssue = isAnonymousSale
    ? 'اختيار عميل محفوظ مطلوب لاستخدام النقاط.'
    : !props.loyaltyEnabled
      ? 'نظام النقاط غير مفعل.'
      : availablePoints <= 0
        ? 'لا توجد نقاط متاحة لهذا العميل.'
        : maxRedeemPoints <= 0
          ? 'لا توجد قيمة قابلة للاستبدال في هذه الفاتورة.'
          : null;

  const setPoints = (points: number) => props.setRedeemPoints(String(Math.max(0, Math.min(maxRedeemPoints, Math.floor(points || 0)))));
  const applyDiscount = (value: number) => {
    const safe = Math.max(0, Math.min(maxDiscount, Number(value || 0)));
    props.setOrderDiscountTotal(safe);
    setDiscountInput(String(safe || ''));
  };
  const addSplitRow = (method: PosPaymentMethod = 'cash') => {
    props.onSplitRowsChange([
      ...props.splitRows,
      { id: crypto.randomUUID(), method, amount: String(Math.max(0, props.splitSummary.remaining || props.grandTotal)), reference: '', status: method === 'cash' || method === 'credit' ? 'confirmed' : 'pending', source: 'checkout' }
    ]);
  };
  const updateSplitRow = (id: string, patch: Partial<SplitPaymentRow>) => {
    props.onSplitRowsChange(props.splitRows.map((row) => row.id === id ? { ...row, ...patch } : row));
  };
  const removeSplitRow = (id: string) => props.onSplitRowsChange(props.splitRows.filter((row) => row.id !== id));
  const saveQuickCustomer = async () => {
    const phone = (quickPhone.trim() || (searchedPhone ? customerSearch.trim() : '')).trim();
    const name = quickName.trim();
    const normalized = normalizePhone(phone);
    const existing = normalized
      ? props.customers.find((customer) => !isAnonymousCustomer(customer) && normalizePhone(customer.normalizedPhone || customer.phone || customer.whatsapp) === normalized)
      : null;
    if (existing) {
      props.onCustomerChange(existing.id);
      setQuickFormOpen(false);
      setQuickName('');
      setQuickPhone('');
      return;
    }
    if (!name && !phone) return;
    setQuickSaving(true);
    try {
      await props.onQuickCreateCustomer({ name: name || phone, phone: phone || undefined });
      setQuickFormOpen(false);
      setQuickName('');
      setQuickPhone('');
      setCustomerSearch('');
    } finally {
      setQuickSaving(false);
    }
  };

  const next = () => {
    if (step === 'customer') setStep('payment');
    else if (step === 'payment') setStep('review');
  };
  const back = () => {
    if (step === 'review') setStep('payment');
    else if (step === 'payment') setStep('customer');
  };

  const warnings = [
    !hasCart ? 'السلة فارغة.' : null,
    customerBlocked ? 'الدفع الآجل يحتاج عميل محفوظ.' : null,
    props.splitSummary.issue,
    !props.canSubmit && step !== 'customer' ? props.readinessMessage || 'الدفع غير مثبت.' : null
  ].filter(Boolean) as string[];

  const channelLabel = props.paymentMethod === 'cash'
    ? 'الخزنة الحالية'
    : props.paymentMethod === 'wallet'
      ? 'محفظة مختارة'
      : props.paymentMethod === 'card'
        ? 'ترمينال بطاقة'
        : props.paymentMethod === 'machine'
          ? 'ماكينة خدمات'
          : 'حساب العميل';

  return (
    <section className="flex min-h-[650px] flex-col overflow-hidden rounded-[30px] border border-slate-800 bg-slate-950/95 shadow-2xl shadow-black/25 xl:sticky xl:top-4">
      <div className="p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="text-[11px] font-black tracking-[0.28em] text-cyan-300">CHECKOUT RAIL</div>
            <h2 className="mt-2 text-3xl font-black text-white">{step === 'customer' ? 'العميل' : step === 'payment' ? 'الدفع' : 'المراجعة'}</h2>
            <p className="mt-2 max-w-[300px] text-sm leading-6 text-slate-400">عميل، خصومات، نقاط، دفع، ثم مراجعة نهائية قبل اعتماد الفاتورة.</p>
          </div>
          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 px-4 py-3 text-right">
            <div className="text-xs text-slate-500">المطلوب</div>
            <div className="mt-1 text-lg font-black text-emerald-300">{formatMoney(props.grandTotal)}</div>
          </div>
        </div>

        <div className="mt-5 h-2 overflow-hidden rounded-full bg-slate-900">
          <div className="h-full rounded-full bg-gradient-to-l from-emerald-400 via-cyan-400 to-sky-500 transition-all" style={{ width: progressWidth }} />
        </div>

        <div className="mt-5 grid grid-cols-3 gap-2">
          <StepButton step="customer" current={step} done={step !== 'customer'} label="1 العميل" onClick={() => setStep('customer')} />
          <StepButton step="payment" current={step} done={step === 'review'} label="2 الدفع" onClick={() => setStep('payment')} />
          <StepButton step="review" current={step} label="3 المراجعة" onClick={() => setStep('review')} />
        </div>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto border-t border-slate-800 p-5">
        {step === 'customer' ? (
          <div className="space-y-4">
            <div className="rounded-[28px] border border-slate-800 bg-slate-900/65 p-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-xs text-slate-500">العميل الحالي</div>
                  <h3 className="mt-1 text-2xl font-black text-white">{customerName}</h3>
                  <p className="mt-1 text-sm text-slate-400">{customerPhone}</p>
                </div>
                <span className={cx('rounded-full border px-3 py-1 text-xs font-bold', isAnonymousSale ? 'border-amber-400/30 bg-amber-500/10 text-amber-100' : 'border-emerald-400/30 bg-emerald-500/10 text-emerald-200')}>{isAnonymousSale ? 'بدون عميل' : flag(props.customer?.isQuickCustomer) || props.customer?.customerMode === 'quick' ? 'سريع' : 'محفوظ'}</span>
              </div>
              {isAnonymousSale ? (
                <div className="mt-4 grid grid-cols-2 gap-2">
                  <button type="button" onClick={() => { setQuickFormOpen(true); customerSearchRef.current?.focus(); }} className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-3 text-sm font-black text-emerald-100">إضافة عميل سريع</button>
                  <button type="button" onClick={() => customerSearchRef.current?.focus()} className="rounded-2xl border border-cyan-500/30 bg-cyan-500/10 px-3 py-3 text-sm font-black text-cyan-100">بحث عميل</button>
                </div>
              ) : (
                <>
                  <div className="mt-4 grid grid-cols-3 gap-2">
                    <StatLine label="الرصيد" value={formatMoney(customerBalance)} tone={customerBalance > 0 ? 'warn' : customerBalance < 0 ? 'good' : 'default'} />
                    <StatLine label="النقاط" value={Number(props.customer?.loyaltyPoints ?? 0).toLocaleString('ar-EG')} tone={Number(props.customer?.loyaltyPoints ?? 0) > 0 ? 'good' : 'default'} />
                    <StatLine label="الأصناف" value={props.totalItems} />
                  </div>
                  <button type="button" onClick={() => { props.onCustomerChange(null); props.setRedeemPoints('0'); }} className="mt-3 w-full rounded-2xl border border-slate-700 bg-slate-950/70 px-3 py-2 text-sm font-bold text-slate-200 hover:bg-slate-900">إزالة العميل والرجوع للبيع السريع</button>
                </>
              )}
            </div>

            <div className="rounded-[28px] border border-slate-800 bg-slate-900/55 p-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h4 className="text-lg font-black text-white">اختيار العميل</h4>
                  <p className="mt-1 text-xs text-slate-500">ابحث بالاسم أو الهاتف. البيع السريع لا يدخل في النقاط أو التسويق.</p>
                </div>
                <button type="button" onClick={() => { setQuickFormOpen((value) => !value); customerSearchRef.current?.focus(); }} className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs font-bold text-emerald-100">إضافة عميل سريع</button>
              </div>
              <input
                ref={customerSearchRef}
                value={customerSearch}
                onChange={(event) => setCustomerSearch(event.target.value)}
                placeholder="ابحث بالاسم / الهاتف / الكود"
                className="mt-3 h-11 w-full rounded-2xl border border-slate-800 bg-slate-950 px-4 text-sm text-white outline-none focus:border-cyan-500/60"
              />
              {existingCustomerByPhone ? (
                <button type="button" onClick={() => props.onCustomerChange(existingCustomerByPhone.id)} className="mt-3 w-full rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-right text-sm text-emerald-100">
                  الرقم موجود بالفعل: <b>{existingCustomerByPhone.name}</b>
                </button>
              ) : null}
              {shouldShowQuickForm ? (
                <div className="mt-3 rounded-2xl border border-emerald-500/20 bg-emerald-500/10 p-3">
                  <div className="grid gap-2 sm:grid-cols-2">
                    <input value={quickName} onChange={(event) => setQuickName(event.target.value)} placeholder="اسم العميل" className="h-10 rounded-xl border border-slate-700 bg-slate-950 px-3 text-sm text-white outline-none focus:border-emerald-500/60" />
                    <input value={quickPhone || (searchedPhone ? customerSearch : '')} onChange={(event) => setQuickPhone(event.target.value)} placeholder="الهاتف" className="h-10 rounded-xl border border-slate-700 bg-slate-950 px-3 text-sm text-white outline-none focus:border-emerald-500/60" />
                  </div>
                  <div className="mt-2 flex gap-2">
                    <button type="button" onClick={saveQuickCustomer} disabled={quickSaving || (!quickName.trim() && !(quickPhone.trim() || searchedPhone))} className="flex-1 rounded-xl bg-emerald-600 px-3 py-2 text-sm font-black text-white disabled:cursor-not-allowed disabled:opacity-45">{quickSaving ? 'جارٍ الحفظ...' : 'حفظ وربط بالفاتورة'}</button>
                    <button type="button" onClick={() => { setQuickFormOpen(false); setQuickName(''); setQuickPhone(''); }} className="rounded-xl border border-slate-700 px-3 py-2 text-sm font-bold text-slate-300">إغلاق</button>
                  </div>
                </div>
              ) : null}
              <div className="mt-3 flex gap-2">
                {(['active', 'recent', 'all'] as const).map((mode) => (
                  <button key={mode} type="button" onClick={() => setCustomerMode(mode)} className={cx('rounded-xl px-3 py-2 text-xs font-bold', customerMode === mode ? 'bg-emerald-600 text-white' : 'border border-slate-800 bg-slate-950/60 text-slate-300')}>
                    {mode === 'active' ? 'نشطين' : mode === 'recent' ? 'آخر استخدام' : 'الكل'}
                  </button>
                ))}
              </div>
              <div className="mt-3 space-y-2">
                {visibleCustomers.map((customer) => (
                  <button key={customer.id} type="button" onClick={() => props.onCustomerChange(customer.id)} className={cx('grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-2xl border p-3 text-right', customer.id === props.customer?.id ? 'border-emerald-400/40 bg-emerald-500/10' : 'border-slate-800 bg-slate-950/55 hover:bg-slate-900/80')}>
                    <span className="min-w-0">
                      <b className="block truncate text-sm text-white">{customer.name}</b>
                      <span className="block truncate text-xs text-slate-500">{customer.phone || customer.code || 'بدون بيانات'}</span>
                    </span>
                    <span className="text-xs font-bold text-slate-300">{formatMoney(customer.balance)}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className={cx('rounded-2xl border p-4 text-sm leading-7', customerBlocked ? 'border-rose-400/20 bg-rose-500/10 text-rose-100' : 'border-emerald-400/20 bg-emerald-500/10 text-emerald-100')}>
              {customerBlocked ? 'لا يمكن استخدام الآجل في البيع السريع. اختر عميل محفوظ أو غيّر طريقة الدفع.' : isAnonymousSale ? 'أضف عميلًا لحفظ النقاط أو استخدام كوبون.' : 'العميل جاهز. النقاط تظهر هنا كبيان فقط، واستخدامها يتم داخل مرحلة الدفع.'}
            </div>
          </div>
        ) : null}

        {step === 'payment' ? (
          <div className="space-y-4">
            <div className="rounded-[28px] border border-slate-800 bg-slate-900/65 p-4">
              <button type="button" onClick={() => setDiscountOpen((value) => !value)} className="flex w-full items-center justify-between gap-3">
                <div className="text-right">
                  <div className="text-sm font-black text-white">خصم العميل</div>
                  <div className="mt-1 text-xs text-slate-400">خصم على كامل الفاتورة قبل النقاط والدفع.</div>
                </div>
                <span className="rounded-full border border-amber-400/30 bg-amber-500/10 px-3 py-1 text-xs font-bold text-amber-200">{formatMoney(props.orderDiscountTotal + props.couponDiscountTotal)}</span>
              </button>
              {isAnonymousSale ? (
                <div className="mt-3 rounded-2xl border border-amber-500/20 bg-amber-500/10 p-3 text-sm font-bold text-amber-100">
                  أضف عميلًا لحفظ النقاط أو استخدام كوبون.
                </div>
              ) : props.activeCoupon ? (
                <div className="mt-3 rounded-2xl border border-cyan-500/20 bg-cyan-500/10 p-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-xs font-black text-cyan-200">كوبون نشط لهذا العميل</div>
                      <div className="mt-1 text-sm font-bold text-white">{props.activeCoupon.couponCode} • خصم {props.activeCoupon.discountValue}%</div>
                      <div className={cx('mt-1 text-xs leading-5', props.couponPreview?.usable ? 'text-cyan-100/75' : 'text-amber-200')}>
                        {props.couponPreview?.reason ?? props.activeCoupon.reason}
                      </div>
                    </div>
                    {props.appliedCoupon ? (
                      <button type="button" onClick={props.onClearCoupon} className="shrink-0 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs font-bold text-rose-100">إلغاء</button>
                    ) : (
                      <button type="button" onClick={props.onApplyCoupon} disabled={!props.couponPreview?.usable} className="shrink-0 rounded-xl border border-cyan-400/40 bg-cyan-500/15 px-3 py-2 text-xs font-bold text-cyan-100 disabled:cursor-not-allowed disabled:opacity-45">استخدام الكوبون</button>
                    )}
                  </div>
                </div>
              ) : null}
              {discountOpen ? (
                <div className="mt-3 space-y-3 border-t border-slate-800 pt-3">
                  <input value={discountInput} onChange={(event) => { setDiscountInput(event.target.value); applyDiscount(Number(event.target.value || 0)); }} placeholder="قيمة الخصم" className="h-11 w-full rounded-2xl border border-slate-800 bg-slate-950 px-4 text-right text-sm font-bold text-white outline-none focus:border-amber-400/50" />
                  <div className="grid grid-cols-4 gap-2">
                    {[10, 25, 50].map((value) => <button key={value} type="button" onClick={() => applyDiscount(value)} className="h-10 rounded-xl border border-slate-700 bg-slate-900/70 text-xs font-bold text-slate-300">{value}</button>)}
                    <button type="button" onClick={() => applyDiscount(0)} className="h-10 rounded-xl border border-rose-900/50 bg-rose-950/20 text-xs font-bold text-rose-200">مسح</button>
                  </div>
                </div>
              ) : null}
            </div>

            <div className="rounded-[28px] border border-slate-800 bg-slate-900/65 p-4">
              <button type="button" onClick={() => setLoyaltyOpen((value) => !value)} className="flex w-full items-center justify-between gap-3">
                <div className="text-right">
                  <div className="text-sm font-black text-white">نقاط الولاء</div>
                  <div className="mt-1 text-xs text-slate-400">{loyaltyIssue ?? `${availablePoints.toLocaleString('ar-EG')} نقطة متاحة • أقصى خصم ${formatMoney(maxRedeemPoints * pointValue)}`}</div>
                </div>
                <span className={cx('rounded-full border px-3 py-1 text-xs font-bold', props.redeemAmount > 0 ? 'border-emerald-400/30 bg-emerald-500/10 text-emerald-200' : 'border-slate-700 bg-slate-900/70 text-slate-400')}>{props.redeemAmount > 0 ? 'مستخدمة' : loyaltyOpen ? 'إخفاء' : 'اختياري'}</span>
              </button>
              {loyaltyOpen ? (
                <div className="mt-3 space-y-3 border-t border-slate-800 pt-3">
                  <div className="grid grid-cols-3 gap-2"><StatLine label="المتاح" value={`${availablePoints.toLocaleString('ar-EG')} نقطة`} /><StatLine label="المستخدم" value={`${usedPoints.toLocaleString('ar-EG')} نقطة`} tone={usedPoints > 0 ? 'good' : 'default'} /><StatLine label="خصم" value={formatMoney(props.redeemAmount)} tone={props.redeemAmount > 0 ? 'good' : 'default'} /></div>
                  <div className="grid grid-cols-4 gap-2"><button type="button" disabled={!loyaltyAvailable} onClick={() => setPoints(maxRedeemPoints)} className="h-10 rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-xs font-bold text-emerald-200 disabled:opacity-40">الكل</button><button type="button" disabled={!loyaltyAvailable} onClick={() => setPoints(Math.floor(maxRedeemPoints / 2))} className="h-10 rounded-xl border border-slate-700 bg-slate-900/70 text-xs font-bold text-slate-300 disabled:opacity-40">50%</button><button type="button" disabled={!loyaltyAvailable} onClick={() => setPoints(Math.min(maxRedeemPoints, usedPoints + 50))} className="h-10 rounded-xl border border-slate-700 bg-slate-900/70 text-xs font-bold text-slate-300 disabled:opacity-40">+50</button><button type="button" onClick={() => props.setRedeemPoints('0')} className="h-10 rounded-xl border border-rose-900/50 bg-rose-950/20 text-xs font-bold text-rose-200">مسح</button></div>
                </div>
              ) : null}
            </div>

            <div className="rounded-[28px] border border-slate-800 bg-slate-900/65 p-4">
              <div className="mb-4 flex items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-950/60 p-3">
                <div><div className="text-sm font-black text-white">تقسيم الدفع</div><div className="mt-1 text-xs text-slate-400">أضف أكثر من وسيلة دفع لنفس الفاتورة.</div></div>
                <button type="button" onClick={() => props.onSplitToggle(!props.splitEnabled)} className={cx('h-10 rounded-xl border px-4 text-sm font-bold transition', props.splitEnabled ? 'border-cyan-400/40 bg-cyan-500/15 text-cyan-200' : 'border-slate-700 bg-slate-900/70 text-slate-300 hover:bg-slate-800/80')}>{props.splitEnabled ? 'مفعل' : 'تفعيل'}</button>
              </div>

              {!props.splitEnabled ? (
                <div className="grid grid-cols-5 gap-2">
                  {methods.map((method) => {
                    const active = props.paymentMethod === method.key;
                    return <button key={method.key} type="button" onClick={() => props.setPaymentMethod(method.key)} className={cx('group rounded-2xl border p-3 text-center transition', active ? 'border-emerald-400/50 bg-emerald-500/15 text-white shadow-[0_0_26px_rgba(16,185,129,0.1)]' : 'border-slate-800 bg-slate-950/55 text-slate-300 hover:border-cyan-400/30 hover:bg-slate-900/90')}><div className="mx-auto flex h-8 w-8 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] text-lg">{method.icon}</div><div className="mt-2 text-xs font-black">{method.label}</div></button>;
                  })}
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="space-y-2">
                    <div className="text-xs font-black text-cyan-200">طرق الدفع الموزعة</div>
                    {props.splitRows.map((row) => {
                      const status = row.status ?? 'confirmed';
                      const source = row.source ?? 'checkout';
                      const methodMeta = methods.find((method) => method.key === row.method);
                      return (
                        <div key={row.id} className="rounded-2xl border border-slate-800 bg-slate-950/70 p-2">
                          <div className="grid grid-cols-[1fr_1fr_auto] gap-2">
                            <select
                              value={row.method}
                              onChange={(event) => {
                                const nextMethod = event.target.value as PosPaymentMethod;
                                updateSplitRow(row.id, { method: nextMethod, status: nextMethod === 'cash' || nextMethod === 'credit' ? 'confirmed' : 'pending', source: row.source ?? 'checkout' });
                              }}
                              className="rounded-xl border border-slate-800 bg-slate-900 px-2 text-sm text-white outline-none"
                            >
                              {methods.map((method) => <option key={method.key} value={method.key}>{method.label}</option>)}
                            </select>
                            <input value={row.amount} onChange={(event) => updateSplitRow(row.id, { amount: event.target.value })} className="rounded-xl border border-slate-800 bg-slate-900 px-3 text-right text-sm font-bold text-white outline-none" />
                            <button type="button" onClick={() => removeSplitRow(row.id)} className="h-10 w-10 rounded-xl border border-rose-900/50 bg-rose-950/20 text-rose-200">×</button>
                          </div>
                          <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px]">
                            <span className={cx('rounded-full border px-2 py-1 font-bold', statusToneClass[status])}>{statusLabel[status]}</span>
                            <span className="rounded-full border border-slate-700 bg-slate-900/80 px-2 py-1 text-slate-300">{source === 'operation_sheet' ? 'ورقة العمليات' : 'لوحة الدفع'}</span>
                            <span className="rounded-full border border-slate-700 bg-slate-900/80 px-2 py-1 text-slate-300">{row.channelName || methodMeta?.hint || 'بدون قناة'}</span>
                            {row.reference ? <span className="rounded-full border border-cyan-500/30 bg-cyan-500/10 px-2 py-1 text-cyan-200">REF: {row.reference}</span> : null}
                            {(row.method === 'wallet' || row.method === 'card' || row.method === 'machine') && source !== 'operation_sheet' ? <button type="button" onClick={() => props.onOpenExecution({ tab: row.method === 'wallet' ? 'wallet' : row.method === 'machine' ? 'machine' : 'terminal', amount: Number(row.amount || 0), rowId: row.id })} className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-1 font-bold text-amber-200 hover:bg-amber-500/20">نفذ هذا المبلغ فقط</button> : null}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  <button type="button" onClick={() => addSplitRow()} className="h-11 w-full rounded-2xl border border-cyan-400/30 bg-cyan-500/10 text-sm font-bold text-cyan-200">+ إضافة طريقة</button>
                  <div className="rounded-2xl border border-purple-400/20 bg-purple-500/10 px-3 py-2 text-center text-xs font-bold text-purple-100">افتح التنفيذ من زر "نفذ هذا المبلغ فقط" داخل كل صف حتى لا يتم إرسال إجمالي الفاتورة بالخطأ.</div>
                  <div className={cx('rounded-2xl border p-3 text-xs font-bold', props.splitSummary.issue ? 'border-amber-400/20 bg-amber-500/10 text-amber-200' : 'border-emerald-400/20 bg-emerald-500/10 text-emerald-200')}>
                    المدفوع المؤكد {formatMoney(props.splitSummary.allocated)} • المتبقي {formatMoney(props.splitSummary.remaining)}
                    {props.splitSummary.pending ? ' • ينتظر ' + props.splitSummary.pending : ''}
                    {props.splitSummary.failed ? ' • فشل ' + props.splitSummary.failed : ''}
                    {props.splitSummary.issue ? ' • ' + props.splitSummary.issue : ''}
                  </div>
                </div>
              )}
            </div>

            <MoneySummary subtotal={props.subtotal} discountTotal={props.discountTotal} orderDiscountTotal={props.orderDiscountTotal} couponDiscountTotal={props.couponDiscountTotal} redeemAmount={props.redeemAmount} grandTotal={props.grandTotal} remaining={remaining} />

            <div className={cx('rounded-2xl border p-4', paymentReady ? 'border-emerald-400/20 bg-emerald-500/10' : 'border-amber-400/20 bg-amber-500/10')}>
              <div className="flex items-start justify-between gap-3"><div><h4 className="text-lg font-black text-white">حالة الدفع</h4><p className={cx('mt-1 text-sm leading-6', paymentReady ? 'text-emerald-100/80' : 'text-amber-100/80')}>{paymentReady ? 'الدفع مكتمل وجاهز للمراجعة.' : props.readinessMessage || 'ثبّت الدفع قبل المتابعة.'}</p></div><span className={cx('rounded-full border px-3 py-1 text-xs font-bold', paymentReady ? 'border-emerald-300/30 text-emerald-200' : 'border-amber-300/30 text-amber-200')}>{paymentReady ? 'جاهز' : 'ينتظر'}</span></div>
              <div className={cx('mt-3 grid grid-cols-1 gap-2 text-xs sm:grid-cols-2', paymentReady ? 'text-emerald-100/80' : 'text-amber-100/80')}><div>القناة: {channelLabel}</div><div>المرجع: {singlePaymentConfirmed ? (props.paymentRuntime.reference ?? 'بدون مرجع') : 'لم يتم التثبيت'}</div></div>
            </div>
          </div>
        ) : null}

        {step === 'review' ? (
          <div className="space-y-4">
            <div className="rounded-[28px] border border-slate-800 bg-slate-900/65 p-4"><h3 className="text-2xl font-black text-white">مراجعة البيع</h3><p className="mt-1 text-sm text-slate-400">راجع آخر ملخص قبل اعتماد الفاتورة.</p><div className="mt-4 grid grid-cols-2 gap-2"><MiniCard label="العميل" value={customerName} /><MiniCard label="الأصناف" value={props.totalItems} /><MiniCard label="الإجمالي" value={formatMoney(props.subtotal)} /><MiniCard label="المطلوب" value={formatMoney(props.grandTotal)} tone="good" /><MiniCard label="خصم العميل" value={formatMoney(props.orderDiscountTotal)} tone={props.orderDiscountTotal > 0 ? 'warn' : 'default'} /><MiniCard label="الكوبون" value={props.appliedCoupon ? `${props.appliedCoupon.couponCode} / ${formatMoney(props.couponDiscountTotal)}` : 'غير مستخدم'} tone={props.appliedCoupon ? 'good' : 'default'} /><MiniCard label="نقاط الولاء" value={formatMoney(props.redeemAmount)} tone={props.redeemAmount > 0 ? 'good' : 'default'} /><MiniCard label="طريقة الدفع" value={props.splitEnabled ? 'تقسيم' : selectedMethod.label} /><MiniCard label="المتبقي" value={formatMoney(remaining)} tone={remaining > 0 ? 'bad' : 'good'} /></div></div>
            {!props.splitEnabled ? (
              <div className="rounded-[28px] border border-slate-800 bg-slate-900/65 p-4">
                <h4 className="text-lg font-black text-white">الدفع المؤكد قبل الاعتماد</h4>
                <div className="mt-3 flex items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-950/55 px-3 py-2 text-sm">
                  <div><b className="text-white">{selectedMethod.label}</b><div className="text-xs text-slate-500">{props.paymentRuntime.providerLabel ?? channelLabel}</div></div>
                  <div className="text-left"><b className={singlePaymentConfirmed ? 'text-emerald-300' : 'text-amber-300'}>{formatMoney(paidAmount)}</b><div className={cx('text-[11px]', singlePaymentConfirmed ? 'text-emerald-300' : 'text-amber-300')}>{singlePaymentConfirmed ? 'مؤكد' : 'غير مثبت'}</div></div>
                </div>
                {props.paymentRuntime.reference ? <div className="mt-2 rounded-2xl border border-cyan-500/20 bg-cyan-500/10 px-3 py-2 text-xs text-cyan-200">REF: {props.paymentRuntime.reference}</div> : null}
              </div>
            ) : (
              <div className="rounded-[28px] border border-slate-800 bg-slate-900/65 p-4">
                <h4 className="text-lg font-black text-white">طرق الدفع قبل الاعتماد</h4>
                <div className="mt-3 space-y-2">
                  {props.splitRows.map((row) => {
                    const meta = methods.find((method) => method.key === row.method);
                    const status = row.status ?? 'confirmed';
                    return (
                      <div key={row.id} className="flex items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-950/55 px-3 py-2 text-sm">
                        <div><b className="text-white">{meta?.label}</b><div className="text-xs text-slate-500">{row.channelName || (row.source === 'operation_sheet' ? 'من ورقة العمليات' : 'من لوحة الدفع')}</div></div>
                        <div className="text-left"><b className="text-emerald-300">{formatMoney(Number(row.amount || 0))}</b><div className={cx('text-[11px]', status === 'confirmed' ? 'text-emerald-300' : status === 'pending' ? 'text-amber-300' : status === 'failed' ? 'text-rose-300' : 'text-slate-400')}>{statusLabel[status]}</div></div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
            {warnings.length ? <div className="rounded-2xl border border-amber-400/20 bg-amber-500/10 p-4 text-sm leading-7 text-amber-100">{warnings.map((warning) => <div key={warning}>• {warning}</div>)}</div> : <div className="rounded-2xl border border-emerald-400/20 bg-emerald-500/10 p-4 text-sm font-bold text-emerald-100">جاهز للاعتماد.</div>}
          </div>
        ) : null}
      </div>

      <div className="mt-auto border-t border-slate-800 p-5">
        {props.status ? <div className="mb-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm font-bold text-amber-100">{props.status.message}</div> : null}
        <div className="grid grid-cols-2 gap-3">
          {step !== 'customer' ? <button type="button" onClick={back} className="h-14 rounded-2xl border border-slate-800 bg-slate-900/70 text-sm font-black text-slate-200 hover:bg-slate-900">رجوع</button> : <button type="button" onClick={props.clearCart} className="h-14 rounded-2xl border border-rose-900/50 bg-rose-950/25 text-sm font-black text-rose-200 hover:bg-rose-900/30">مسح السلة</button>}
          {step !== 'review' ? <button type="button" onClick={next} disabled={!hasCart || (step === 'payment' && !paymentReady)} className="h-14 rounded-2xl bg-emerald-600 text-sm font-black text-white hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-45">التالي</button> : <button type="button" onClick={props.submitSale} disabled={!props.canSubmit || props.mutationPending || warnings.length > 0} className="h-14 rounded-2xl bg-emerald-600 text-lg font-black text-white hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-45">{props.mutationPending ? 'جارٍ تنفيذ البيع...' : 'إتمام البيع F9'}</button>}
        </div>
        {step === 'payment' ? <div className="mt-3 grid grid-cols-2 gap-2"><button type="button" onClick={props.resetPaymentRuntime} className="h-12 rounded-2xl border border-slate-800 bg-slate-900/70 text-sm font-bold text-slate-300">إعادة ضبط الدفع</button><button type="button" onClick={canInlinePrepare ? props.prepareInlinePayment : props.splitEnabled ? undefined : () => props.onOpenExecution()} disabled={!canInlinePrepare && props.splitEnabled} className="h-12 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 text-sm font-bold text-emerald-200 disabled:cursor-not-allowed disabled:opacity-50">{canInlinePrepare ? 'تثبيت الدفع' : props.splitEnabled ? 'نفذ من صف الدفع' : 'فتح ورقة التنفيذ'}</button></div> : null}
      </div>
    </section>
  );
}

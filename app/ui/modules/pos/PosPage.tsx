import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@ui/auth/AuthContext';
import {
  type Customer,
  type Product,
  type SalesStaff,
  type StatusTone,
  PosSectionFallback
} from './shared';
import { PosTopBar } from './components/layout/PosTopBar';
import { PosWorkspaceLayout } from './components/layout/PosWorkspaceLayout';
import { PosCatalogPanel } from './components/catalog/PosCatalogPanel';
import { PosCompatibilityHelper } from './components/PosCompatibilityHelper';
import { CartPanel } from './components/cart/CartPanel';
import { PosCheckoutWorkspace } from './components/checkout/PosCheckoutWorkspace';
import { PosReturnsWorkspace } from './components/returns/PosReturnsWorkspace';
import { SaleSuccessModal } from './components/feedback/SaleSuccessModal';
import { StaffSessionHeader } from '../common/StaffSessionHeader';
import type { SplitPaymentRow } from './components/payment/PaymentPanel';
import { usePosStore } from './application/pos.store';
import { executeMachinePOSOperation, executeWalletPOSOperation } from './services/pos-operations.service';
import type { SaleDraft } from '../../../shared/types/pos';
import { ExecutionChannelsSheet } from './execution/ExecutionChannelsSheet';
import type { ExecutionPayload } from './execution/types';
import { resolveMachineAction } from './execution/channel-map';
import { buildSaleSubmissionPayload } from './execution/sale-payload';
import { computeSplitSummary, mergePaymentAllocation, type SplitSummary } from './execution/split-allocation';
import { buildCheckoutFingerprint, isDuplicateInFlight, resolveCheckoutIntent } from './execution/checkout-intent';
import type { MarketingPersistedCoupon } from '../../../shared/types/marketing';
import type { CompatibilitySaleRuntimeCheck } from '../../../shared/types/domain';

type QuickOpEntry = {
  id: string;
  channel: 'wallet' | 'machine';
  tone: StatusTone;
  title: string;
  message: string;
  amount?: number;
  reference?: string | null;
  createdAt?: string;
};

type ExecutionOpenRequest = { tab?: 'wallet' | 'machine' | 'terminal'; amount?: number; rowId?: string };
type PosCouponPreview = {
  coupon: MarketingPersistedCoupon;
  discountAmount: number;
  marginAfterDiscount: number;
  usable: boolean;
  reason: string;
};

function isCouponActiveForCustomer(coupon: MarketingPersistedCoupon, customerId: string | null) {
  if (coupon.status !== 'active') return false;
  if (coupon.expiresAt && Date.parse(coupon.expiresAt) <= Date.now()) return false;
  const couponCustomerId = String(coupon.customerId ?? '').trim();
  return !couponCustomerId || (!!customerId && couponCustomerId === customerId);
}

function previewPosCoupon(
  coupon: MarketingPersistedCoupon | null,
  draft: SaleDraft | null,
  products: Product[],
  minimumMarginPct = 8
): PosCouponPreview | null {
  if (!coupon || !draft || !draft.lines.length) return null;
  const productById = new Map(products.map((product) => [product.id, product]));
  const discountBase = Math.max(0, draft.pricing.subtotal - draft.pricing.lineDiscountTotal - draft.pricing.orderDiscountTotal);
  const rawDiscount = coupon.discountType === 'fixed_amount'
    ? Number(coupon.discountValue || 0)
    : discountBase * (Number(coupon.discountValue || 0) / 100);
  const discountAmount = Math.round(Math.max(0, Math.min(rawDiscount, discountBase)) * 100) / 100;
  const costTotal = draft.lines.reduce((sum, line) => {
    const product = productById.get(line.productId);
    return sum + (Number(product?.costPrice ?? 0) * line.qty);
  }, 0);
  const revenueAfterDiscount = Math.max(0, discountBase - discountAmount);
  const marginAfterDiscount = revenueAfterDiscount > 0 ? Math.round(((revenueAfterDiscount - costTotal) / revenueAfterDiscount) * 1000) / 10 : -100;
  const usable = discountAmount > 0 && marginAfterDiscount >= minimumMarginPct;
  return {
    coupon,
    discountAmount,
    marginAfterDiscount,
    usable,
    reason: usable
      ? `خصم ${coupon.discountValue}% مع هامش متوقع ${marginAfterDiscount}%`
      : 'لا يمكن استخدام الكوبون لأن الهامش بعد الخصم غير آمن.'
  };
}

function flag(value: number | boolean | null | undefined) {
  return value === true || Number(value ?? 0) === 1;
}

function isAnonymousPosCustomer(customer?: Customer | null) {
  if (!customer) return true;
  const mode = String(customer.customerMode ?? '').trim();
  if (mode === 'anonymous') return true;
  if (flag(customer.isAnonymous)) return true;
  if (customer.id === 'cust-cash' || String(customer.code ?? '').toUpperCase() === 'CASH') return true;
  return false;
}

export function PosPage() {
  const queryClient = useQueryClient();
  const { session } = useAuth();
  const actorUserId = session?.user.id ?? '';
  const checkoutLifecycleRef = useRef<{ fingerprint: string; startedAt: number; idempotencyKey: string } | null>(null);
  const checkoutIntentRef = useRef<{ fingerprint: string; idempotencyKey: string } | null>(null);
  const bootstrapPos = usePosStore((s) => s.bootstrapPos);
  const context = usePosStore((s) => s.context);
  const data = usePosStore((s) => s.bootstrap);
  const draft = usePosStore((s) => s.draft);
  const isLoading = usePosStore((s) => s.isBootstrapping);
  const payment = usePosStore((s) => s.payment);
  const addProductToDraft = usePosStore((s) => s.addProduct);
  const updateDraftQty = usePosStore((s) => s.updateQty);
  const updateDraftLineDiscount = usePosStore((s) => s.updateLineDiscount);
  const removeDraftLine = usePosStore((s) => s.removeLine);
  const clearDraft = usePosStore((s) => s.clearDraft);
  const setCustomer = usePosStore((s) => s.setCustomer);
  const setSalesStaff = usePosStore((s) => s.setSalesStaff);
  const setPaymentMethod = usePosStore((s) => s.setPaymentMethod);
  const setWallet = usePosStore((s) => s.setWallet);
  const setTerminal = usePosStore((s) => s.setTerminal);
  const setRedeemPoints = usePosStore((s) => s.setRedeemPoints);
  const setOrderDiscountTotal = usePosStore((s) => s.setOrderDiscountTotal);
  const setMarketingCoupon = usePosStore((s) => s.setMarketingCoupon);
  const preparePayment = usePosStore((s) => s.preparePayment);
  const beginPaymentPreparation = usePosStore((s) => s.beginPaymentPreparation);
  const markPaymentPrepared = usePosStore((s) => s.markPaymentPrepared);
  const markPaymentFailed = usePosStore((s) => s.markPaymentFailed);
  const resetPayment = usePosStore((s) => s.resetPayment);

  const [search, setSearch] = useState('');
  const searchRef = useRef<HTMLInputElement | null>(null);
  const [status, setStatus] = useState<{ tone: StatusTone; message: string } | null>(null);
  const [lastCompletedSale, setLastCompletedSale] = useState<{ saleId: string; invoiceNo: string; total: number; customerName: string; canSendInvoice: boolean } | null>(null);
  const [opsStatus, setOpsStatus] = useState<{ tone: StatusTone; title: string; message: string } | null>(null);
  const [recentOperations, setRecentOperations] = useState<QuickOpEntry[]>([]);
  const [splitPaymentsEnabled, setSplitPaymentsEnabled] = useState(false);
  const [splitRows, setSplitRows] = useState<SplitPaymentRow[]>([{ id: crypto.randomUUID(), method: 'cash', amount: '', status: 'confirmed', source: 'checkout' }]);
  const [operationMode, setOperationMode] = useState<'sale' | 'return'>('sale');
  const [saleSuccessOpen, setSaleSuccessOpen] = useState(false);
  const [executionOpen, setExecutionOpen] = useState(false);
  const [preferredExecutionTab, setPreferredExecutionTab] = useState<'wallet' | 'machine' | 'terminal' | null>(null);
  const [executionTarget, setExecutionTarget] = useState<ExecutionOpenRequest | null>(null);

  const openExecutionSheet = (request?: ExecutionOpenRequest) => {
    const requestedRow = request?.rowId ? splitRows.find((row) => row.id === request.rowId) : null;
    const rowAmount = requestedRow ? Number(requestedRow.amount || 0) : undefined;
    const explicitAmount = Number(request?.amount ?? rowAmount ?? 0);
    const normalizedRequest = request
      ? { ...request, amount: explicitAmount > 0 ? explicitAmount : undefined }
      : undefined;
    setPreferredExecutionTab(normalizedRequest?.tab ?? null);
    setExecutionTarget(normalizedRequest ?? null);
    setExecutionOpen(true);
  };

  useEffect(() => {
    void bootstrapPos().catch((error: Error) => setStatus({ tone: 'error', message: error.message }));
  }, [bootstrapPos]);

  useEffect(() => {
    if (!splitPaymentsEnabled) {
      setSplitRows([{
        id: crypto.randomUUID(),
        method: draft?.paymentMethod ?? 'cash',
        amount: String(draft?.pricing.grandTotal ?? 0),
        walletId: draft?.walletId ?? undefined,
        terminalId: draft?.terminalId ?? undefined,
        reference: payment?.reference ?? '',
        status: 'confirmed',
        source: 'checkout',
        channelName: draft?.paymentMethod === 'wallet' ? 'محفظة مختارة' : (draft?.paymentMethod === 'card' || draft?.paymentMethod === 'machine') ? 'ترمينال مختار' : undefined
      }]);
    }
  }, [draft?.paymentMethod, draft?.pricing.grandTotal, draft?.walletId, draft?.terminalId, payment?.reference, splitPaymentsEnabled]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return data?.products ?? [];
    return (data?.products ?? []).filter((product) => [product.name, product.sku, product.barcode].some((value) => value?.toLowerCase().includes(q)));
  }, [data?.products, search]);

  const customerId = draft?.customerId ?? '';
  const paymentMethod = draft?.paymentMethod ?? 'cash';
  const salesStaffId = draft?.salesStaffId ?? '';
  const redeemPoints = String(draft?.redeemPoints ?? 0);
  const cart = useMemo(() => (draft?.lines ?? []).map((line) => ({
    id: line.lineId,
    sku: line.sku,
    name: line.name,
    price: line.unitPrice,
    qtyOnHand: line.qtyOnHand,
    barcode: line.barcode ?? '',
    qty: line.qty,
    discount: line.lineDiscount
  })), [draft?.lines]);

  const cartProductIds = useMemo(() => (draft?.lines ?? []).map((line) => line.productId).sort(), [draft?.lines]);

  const compatibilityRuntimeQuery = useQuery({
    queryKey: ['pos-compatibility-runtime', cartProductIds.join('|')],
    enabled: cartProductIds.length > 1,
    staleTime: 30000,
    queryFn: async () => {
      const result = await window.daman.validateCompatibilitySaleRuntime({ productIds: cartProductIds });
      if (!result.ok) throw new Error(result.error);
      return result.data as CompatibilitySaleRuntimeCheck;
    }
  });

  const selectedCustomer = (data?.customers ?? []).find((customer) => customer.id === draft?.customerId);
  const isAnonymousSale = !draft?.customerId || isAnonymousPosCustomer(selectedCustomer);
  const selectedStaff = (data?.salesStaff ?? []).find((staff) => staff.id === draft?.salesStaffId);
  const totalItems = (draft?.lines ?? []).reduce((sum, line) => sum + line.qty, 0);
  const loyaltyConfig = data?.loyaltyConfig ?? { enabled: true, amountPerPoint: 10, pointValue: 0.05 };
  const subtotal = draft?.pricing.subtotal ?? 0;
  const discountTotal = draft?.pricing.lineDiscountTotal ?? 0;
  const orderDiscountTotal = draft?.pricing.orderDiscountTotal ?? 0;
  const couponDiscountTotal = draft?.pricing.couponDiscountTotal ?? 0;
  const redeemAmount = draft?.pricing.loyaltyRedeemAmount ?? 0;
  const grandTotal = draft?.pricing.grandTotal ?? 0;
  const paymentIssue = draft?.validationIssues.find((issue) => issue.code !== 'payment_not_prepared')?.message
    ?? (payment?.status !== 'prepared' ? 'الدفع لم يُثبت بعد.' : null);

  const compatibilityBlock = compatibilityRuntimeQuery.data?.blocking[0] ?? null;
  const compatibilityWarning = compatibilityRuntimeQuery.data?.warnings[0] ?? null;
  const compatibilityIssue = compatibilityBlock
    ? `Compatibility blocked: ${compatibilityBlock.sourceName ?? compatibilityBlock.sourceProductId} / ${compatibilityBlock.targetName ?? compatibilityBlock.targetProductId}`
    : compatibilityWarning
      ? `Compatibility warning: ${compatibilityWarning.sourceName ?? compatibilityWarning.sourceProductId} / ${compatibilityWarning.targetName ?? compatibilityWarning.targetProductId}`
      : null;

  const activeCouponsQuery = useQuery({
    queryKey: ['pos-marketing-coupons', draft?.customerId],
    enabled: Boolean(draft?.customerId && selectedCustomer && !isAnonymousSale),
    queryFn: async () => {
      const result = await window.daman.getMarketingCustomerCoupons(draft!.customerId!);
      if (!result.ok) throw new Error(result.error);
      return result.data as MarketingPersistedCoupon[];
    }
  });

  const activeCoupon = useMemo(() => {
    const customerIdValue = draft?.customerId ?? null;
    return (activeCouponsQuery.data ?? []).find((coupon) => isCouponActiveForCustomer(coupon, customerIdValue)) ?? null;
  }, [activeCouponsQuery.data, draft?.customerId]);

  const couponPreview = useMemo(
    () => previewPosCoupon(activeCoupon, draft ?? null, data?.products ?? []),
    [activeCoupon, data?.products, draft]
  );

  const appliedCoupon = draft?.marketingCouponId && activeCoupon?.id === draft.marketingCouponId ? activeCoupon : null;

  const splitSummary = useMemo<SplitSummary>(
    () => computeSplitSummary(splitRows, grandTotal, context?.cashboxId, splitPaymentsEnabled),
    [context?.cashboxId, grandTotal, splitPaymentsEnabled, splitRows]
  );

  const quickRedeem = (points: number) => setRedeemPoints((draft?.redeemPoints ?? 0) + points);

  const pushRecentOperation = (entry: Omit<QuickOpEntry, 'id' | 'createdAt'>) => {
    setRecentOperations((current) => [{ ...entry, id: crypto.randomUUID(), createdAt: new Date().toISOString() }, ...current].slice(0, 8));
  };

  const addPaymentAllocation = (entry: Omit<SplitPaymentRow, 'id'>) => {
    setSplitPaymentsEnabled(true);
    setSplitRows((current) => mergePaymentAllocation(current, entry, crypto.randomUUID(), executionTarget?.rowId ?? null));
  };


  const handleExecutionPayload = async (payload: ExecutionPayload) => {
    if (payload.mode === 'payment') {
      if (payload.operationType === 'cash') {
        setPaymentMethod('cash');
        handlePrepareInlinePayment();
        return;
      }
      if (payload.operationType === 'wallet_prepare') {
        const ok = await handleWalletOperation({
          action: 'prepare_payment',
          walletId: payload.channelId,
          amount: payload.amount,
          phone: payload.reference ?? '',
          note: payload.notes ?? '',
          actorUserId,
        } as any);
        if (!ok) throw new Error('فشل تسجيل دفعة المحفظة.');
        return;
      }
      const ok = await handleMachineOperation({
        action: 'prepare_payment',
        terminalId: payload.channelId,
        amount: payload.amount,
        targetPhone: payload.reference ?? '',
        note: payload.notes ?? '',
      });
      if (!ok) throw new Error('فشل تسجيل دفعة البطاقة.');
      return;
    }

    if (payload.mode === 'wallet_operation') {
      const ok = await handleWalletOperation({
        action: payload.operationType,
        walletId: payload.channelId,
        amount: payload.amount,
        phone: payload.phoneOrAccount ?? '',
        note: payload.notes ?? '',
        commissionAmount: payload.commission,
        actorUserId,
      } as any);
      if (!ok) throw new Error('فشل تنفيذ عملية المحفظة.');
      return;
    }

    const machineAction = resolveMachineAction(payload.operationType);

    const ok = await handleMachineOperation({
      action: machineAction,
      terminalId: payload.channelId,
      amount: payload.amount,
      targetPhone: payload.reference ?? '',
      note: payload.notes ?? (payload.operationType === 'settlement' && payload.actualBalance !== undefined && payload.systemBalance !== undefined
        ? `Settlement actual=${payload.actualBalance} system=${payload.systemBalance} diff=${payload.difference ?? 0} commission=${payload.commission}`
        : ''),
      commissionAmount: payload.commission,
    });
    if (!ok) throw new Error('فشل تنفيذ خدمة الماكينة.');
  };

  const updateLineQty = (lineId: string, qty: number) => updateDraftQty(lineId, qty);
  const quickLineDiscount = (lineId: string, amount: number) => {
    const line = draft?.lines.find((entry) => entry.lineId === lineId);
    if (!line) return;
    updateDraftLineDiscount(lineId, Number(line.lineDiscount || 0) + amount);
  };
  const removeLine = (lineId: string) => {
    const removed = draft?.lines.find((line) => line.lineId === lineId);
    removeDraftLine(lineId);
    if (removed) setStatus({ tone: 'warning', message: `تم حذف ${removed.name} من السلة.` });
  };
  const clearCart = () => {
    clearDraft();
    resetPayment();
    setStatus({ tone: 'warning', message: 'تم مسح السلة بالكامل.' });
  };

  const applyActiveCoupon = () => {
    if (isAnonymousSale) {
      setStatus({ tone: 'warning', message: 'أضف عميلًا محفوظًا قبل استخدام كوبون.' });
      return;
    }
    if (!couponPreview) {
      setStatus({ tone: 'warning', message: 'لا يوجد كوبون نشط صالح لهذا العميل.' });
      return;
    }
    if (!couponPreview.usable) {
      setStatus({ tone: 'warning', message: couponPreview.reason });
      return;
    }
    setMarketingCoupon({
      couponId: couponPreview.coupon.id,
      couponCode: couponPreview.coupon.couponCode,
      discount: couponPreview.discountAmount
    });
    setStatus({ tone: 'success', message: `تم تجهيز الكوبون ${couponPreview.coupon.couponCode} كتوصية على الفاتورة. لن يطبق إلا عند اعتماد البيع.` });
  };

  const clearActiveCoupon = () => {
    setMarketingCoupon(null);
    setStatus({ tone: 'warning', message: 'تم إلغاء استخدام الكوبون من الفاتورة الحالية.' });
  };

  const handleCustomerChange = (value: string | null) => {
    setCustomer(value);
    if (!value) setRedeemPoints(0);
  };

  const handleQuickCreateCustomer = async (input: { code?: string; name: string; phone?: string }) => {
    const code = input.code?.trim() || `CUST-${Date.now().toString().slice(-6)}`;
    const result = await window.daman.createCustomer({
      code,
      name: input.name,
      phone: input.phone,
      customerMode: 'quick',
      isQuickCustomer: true,
      createdFrom: 'pos_quick_add',
      actorUserId
    });
    if (!result.ok) throw new Error(result.error);
    await bootstrapPos();
    setCustomer(result.data.customerId);
    setStatus({ tone: 'success', message: result.data?.deduped ? 'الرقم موجود بالفعل، وتم ربط العميل بالفاتورة.' : `تم إنشاء العميل ${input.name || input.phone} واختياره.` });
  };

  const handlePrepareInlinePayment = () => {
    const prepared = preparePayment();
    if (!prepared) {
      setStatus({ tone: 'error', message: 'تعذر تجهيز الدفع لأن مسودة البيع غير مكتملة.' });
      return;
    }
    setStatus({ tone: 'success', message: `تم تثبيت ${prepared.method === 'cash' ? 'الدفع النقدي' : 'الدفع الآجل'} على الفاتورة الحالية.` });
  };

  const addToCart = (product: Product) => {
    if (product.qtyOnHand <= 0) {
      setStatus({ tone: 'error', message: `الصنف ${product.name} غير متاح بالمخزون حاليًا.` });
      return;
    }
    const existing = draft?.lines.find((item) => item.productId === product.id);
    if (existing && existing.qty >= product.qtyOnHand) {
      setStatus({ tone: 'warning', message: `لا يمكن إضافة كمية أكبر من المتاح للصنف ${product.name}.` });
      return;
    }
    addProductToDraft(product);
    setStatus({ tone: 'success', message: `تمت إضافة ${product.name} إلى السلة.` });
  };

  const handleWalletOperation = async (input: { action: 'collect' | 'withdraw' | 'inquiry' | 'prepare_payment'; walletId: string; amount: number; phone: string; note: string; commissionAmount?: number; commissionMode?: 'added' | 'deducted' }): Promise<boolean> => {
    const wallet = (data?.wallets ?? []).find((item) => item.id === input.walletId);
    if (!wallet) {
      markPaymentFailed('المحفظة المختارة غير متاحة.');
      setOpsStatus({ tone: 'error', title: 'عملية محفظة', message: 'المحفظة المختارة غير متاحة.' });
      pushRecentOperation({ channel: 'wallet', tone: 'error', title: 'عملية محفظة', message: 'المحفظة المختارة غير متاحة.', amount: input.amount });
      return false;
    }

    if (input.action === 'prepare_payment') {
      setPaymentMethod('wallet');
      setWallet(input.walletId);
      beginPaymentPreparation();
    }

    const result = await executeWalletPOSOperation({ ...input, amount: input.amount, actorUserId });
    if (!result.ok) {
      setOpsStatus({ tone: 'error', title: result.title, message: result.message });
      setStatus({ tone: 'error', message: result.message });
      pushRecentOperation({ channel: 'wallet', tone: 'error', title: result.title, message: result.message, amount: input.amount, reference: result.reference ?? null });
      return false;
    }

    if (input.action === 'prepare_payment') {
      markPaymentPrepared({ reference: result.reference ?? null, providerLabel: wallet.name });
      addPaymentAllocation({
        method: 'wallet',
        amount: String(input.amount),
        status: 'confirmed',
        source: 'operation_sheet',
        walletId: input.walletId,
        channelId: input.walletId,
        channelName: wallet.name,
        reference: result.reference ?? undefined,
        note: result.message
      });
    }

    const tone: StatusTone = input.action === 'inquiry' ? 'neutral' : 'success';
    setOpsStatus({ tone, title: result.title, message: result.message });
    setStatus({ tone: 'success', message: result.message });
    pushRecentOperation({ channel: 'wallet', tone, title: result.title, message: result.message, amount: input.amount, reference: result.reference ?? null });
    void bootstrapPos();
    return true;
  };

  const handleMachineOperation = async (input: { action: 'sell_balance' | 'cash_in' | 'cash_out' | 'prepare_payment'; terminalId: string; amount: number; targetPhone: string; note: string; commissionAmount?: number }): Promise<boolean> => {
    if (input.action === 'prepare_payment') {
      setPaymentMethod('card');
      setTerminal(input.terminalId);
      beginPaymentPreparation();
    }
    const result = await executeMachinePOSOperation({ ...input, amount: input.amount, actorUserId });
    if (!result.ok) {
      setOpsStatus({ tone: 'error', title: result.title, message: result.message });
      setStatus({ tone: 'error', message: result.message });
      pushRecentOperation({ channel: 'machine', tone: 'error', title: result.title, message: result.message, amount: input.amount, reference: result.reference ?? null });
      throw new Error(result.message);
    }
    if (input.action === 'prepare_payment') {
      const terminal = (data?.terminals ?? []).find((item) => item.id === input.terminalId);
      markPaymentPrepared({ reference: result.reference ?? null, providerLabel: terminal?.name ?? 'ترمينال بطاقات' });
      addPaymentAllocation({
        method: 'card',
        amount: String(input.amount),
        status: 'confirmed',
        source: 'operation_sheet',
        terminalId: input.terminalId,
        channelId: input.terminalId,
        channelName: terminal?.name ?? 'ترمينال بطاقات',
        reference: result.reference ?? undefined,
        note: result.message
      });
    }
    if (input.action === 'sell_balance') {
      const serviceMachine = (data?.terminals ?? []).find((item) => item.id === input.terminalId);
      addPaymentAllocation({
        method: 'machine',
        amount: String(input.amount),
        status: 'confirmed',
        source: 'operation_sheet',
        terminalId: input.terminalId,
        channelId: input.terminalId,
        channelName: serviceMachine?.name ?? 'خدمة ماكينة',
        reference: result.reference ?? undefined,
        note: result.message
      });
    }
    setOpsStatus({ tone: 'success', title: result.title, message: result.message });
    setStatus({ tone: 'success', message: result.message });
    pushRecentOperation({ channel: 'machine', tone: 'success', title: result.title, message: result.message, amount: input.amount, reference: result.reference ?? null });
    void bootstrapPos();
    return true;
  };

  const getCheckoutIdempotencyKey = (fingerprint: string) => {
    checkoutIntentRef.current = resolveCheckoutIntent(checkoutIntentRef.current, fingerprint, () => crypto.randomUUID());
    return checkoutIntentRef.current.idempotencyKey;
  };

  const releaseCheckoutLifecycle = () => {
    checkoutLifecycleRef.current = null;
  };

  const clearCheckoutIntent = () => {
    checkoutIntentRef.current = null;
  };

  const sendInvoiceMutation = useMutation({
    mutationFn: async (saleId: string) => {
      const result = await window.daman.sendInvoiceWhatsApp(saleId, actorUserId);
      if (!result.ok) throw new Error(result.error);
      return saleId;
    },
    onSuccess: () => setStatus({ tone: 'success', message: 'تم إرسال الفاتورة الأخيرة عبر واتساب.' }),
    onError: (mutationError) => setStatus({ tone: 'error', message: (mutationError as Error).message })
  });

  const mutation = useMutation({
    mutationFn: async () => {
      if (!draft || !context) throw new Error('تعذر تحميل مسودة البيع أو سياق الجلسة.');
      const fingerprint = buildCheckoutFingerprint({ draft, context, payment, splitEnabled: splitPaymentsEnabled, splitRows });
      if (isDuplicateInFlight(checkoutLifecycleRef.current, fingerprint, Date.now())) {
        throw new Error('طلب البيع نفسه قيد التنفيذ بالفعل. انتظر نتيجة العملية بدل تكرار الضغط.');
      }
      const idempotencyKey = getCheckoutIdempotencyKey(fingerprint);
      checkoutLifecycleRef.current = { fingerprint, startedAt: Date.now(), idempotencyKey };
      if (!splitPaymentsEnabled) {
        if (paymentIssue) throw new Error(paymentIssue);
        if (!payment || payment.status !== 'prepared' || payment.method !== draft.paymentMethod) {
          throw new Error('لا يمكن اعتماد البيع قبل تثبيت وسيلة الدفع الحالية.');
        }
      }
      if (splitPaymentsEnabled && splitSummary.issue) throw new Error(splitSummary.issue);
      const payload = buildSaleSubmissionPayload(draft, payment, context, actorUserId, idempotencyKey, splitPaymentsEnabled ? splitRows : undefined);
      const result = await window.daman.createSale(payload);
      if (!result.ok) throw new Error(result.error);
      return result.data;
    },
    onSuccess: async (result) => {
      const completedCustomerName = isAnonymousSale ? 'بيع سريع' : selectedCustomer?.name ?? 'بيع سريع';
      const canSendInvoice = Boolean(draft?.customerId && !isAnonymousSale);

      clearDraft();
      clearCheckoutIntent();
      resetPayment();
      setSplitPaymentsEnabled(false);
      setSplitRows([{ id: crypto.randomUUID(), method: 'cash', amount: '', status: 'confirmed', source: 'checkout' }]);
      setSearch('');
      releaseCheckoutLifecycle();

      setLastCompletedSale({ saleId: result.saleId, invoiceNo: result.invoiceNo, total: result.total, customerName: completedCustomerName, canSendInvoice });
      setSaleSuccessOpen(true);
      setStatus({ tone: 'success', message: `تم اعتماد البيع ${result.invoiceNo} بنجاح. تم تصفير السلة وفتح فاتورة جديدة.` });

      if (result.printRequest) {
        const printResult = await window.daman.printDocument(result.printRequest);
        if (!printResult.ok) {
          setStatus({ tone: 'warning', message: `تم اعتماد البيع ${result.invoiceNo} وتصفير السلة، لكن الطباعة فشلت: ${printResult.error}` });
        }
      }

      await bootstrapPos();
      void queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] });
      void queryClient.invalidateQueries({ queryKey: ['sales-staff'] });
      void queryClient.invalidateQueries({ queryKey: ['invoice-archive'] });
    },
    onError: (mutationError) => {
      releaseCheckoutLifecycle();
      setStatus({ tone: 'error', message: (mutationError as Error).message });
    },
    onSettled: () => {
      releaseCheckoutLifecycle();
    }
  });

  const canSubmit = !mutation.isPending
    && cart.length > 0
    && !compatibilityBlock
    && (splitPaymentsEnabled ? !splitSummary.issue : (!paymentIssue && payment.status === 'prepared' && payment.method === paymentMethod));

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'F2') {
        event.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
      }
      if (event.key === 'F3') {
        event.preventDefault();
        setPaymentMethod('wallet');
      }
      if (event.key === 'F4') {
        event.preventDefault();
        setPaymentMethod('cash');
      }
      if (event.key === 'F5') {
        event.preventDefault();
        setPaymentMethod('card');
      }
      if (((event.ctrlKey || event.metaKey) && event.key === 'Enter') || event.key === 'F9') {
        if (canSubmit && !checkoutLifecycleRef.current) {
          event.preventDefault();
          mutation.mutate();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [canSubmit, mutation, setPaymentMethod]);

  if (isLoading || !data || !draft || !context || !payment) {
    return <PosSectionFallback>جارٍ تحميل شاشة البيع...</PosSectionFallback>;
  }

  const readinessMessage = splitPaymentsEnabled
    ? (compatibilityIssue ?? splitSummary.issue ?? 'التقسيم متوازن والفاتورة جاهزة للاعتماد.')
    : (compatibilityIssue ?? paymentIssue ?? (payment.status === 'prepared' ? 'الدفع مثبت والفاتورة جاهزة للاعتماد.' : 'أكمل تهيئة الدفع قبل الاعتماد.'));

  return (
    <div className="space-y-4">
      <StaffSessionHeader mode="sale" cashboxId={context.cashboxId || undefined} compact />
      <PosTopBar
        customers={(data.customers ?? []) as Customer[]}
        salesStaff={data.salesStaff ?? []}
        selectedCustomerId={customerId}
        onCustomerChange={handleCustomerChange}
        selectedSalesStaffId={salesStaffId}
        onSalesStaffChange={setSalesStaff}
        selectedCustomer={selectedCustomer}
        selectedStaff={selectedStaff as SalesStaff | undefined}
        sessionLabel={context.blockedReasons.length ? 'يحتاج انتباه' : 'جاهزة'}
        sessionContext={context}
        operationMode={operationMode}
        onOperationModeChange={setOperationMode}
        onQuickCreateCustomer={handleQuickCreateCustomer}
        onOpenExecution={openExecutionSheet}
        onOpenReturns={() => setOperationMode('return')}
      />

      {operationMode === 'sale' ? (
        <PosWorkspaceLayout
          productWorkspace={
            <div className="space-y-3">
              <PosCompatibilityHelper />
              <PosCatalogPanel
              isLoading={isLoading}
              isError={false}
              errorMessage={status?.tone === 'error' ? status.message : 'تعذر تحميل البيانات'}
              products={filteredProducts as Product[]}
              cart={cart.map((line) => ({ id: line.id, qty: line.qty }))}
              mutationPending={mutation.isPending}
              searchValue={search}
              onSearchChange={setSearch}
              onClearSearch={() => setSearch('')}
              searchRef={searchRef}
              addToCart={addToCart}
            />
            </div>
          }
          cartWorkspace={
            <CartPanel
              lines={cart}
              totalItems={totalItems}
              onQtyChange={updateLineQty}
              onDiscountChange={updateDraftLineDiscount}
              onQuickDiscount={quickLineDiscount}
              onRemove={removeLine}
            />
          }
          controlRail={<>
            <PosCheckoutWorkspace
              customers={data.customers}
              customer={selectedCustomer}
              onCustomerChange={handleCustomerChange}
              onQuickCreateCustomer={handleQuickCreateCustomer}
              totalItems={totalItems}
              subtotal={subtotal}
              discountTotal={discountTotal}
              orderDiscountTotal={orderDiscountTotal}
              couponDiscountTotal={couponDiscountTotal}
              setOrderDiscountTotal={setOrderDiscountTotal}
              activeCoupon={activeCoupon}
              couponPreview={couponPreview}
              appliedCoupon={appliedCoupon}
              onApplyCoupon={applyActiveCoupon}
              onClearCoupon={clearActiveCoupon}
              redeemAmount={redeemAmount}
              grandTotal={grandTotal}
              loyaltyEnabled={loyaltyConfig.enabled}
              loyaltyPointValue={Number(loyaltyConfig.pointValue ?? 0.05)}
              isCashCustomer={isAnonymousSale}
              redeemPoints={redeemPoints}
              setRedeemPoints={(value) => setRedeemPoints(Number(value || 0))}
              quickRedeem={quickRedeem}
              paymentMethod={paymentMethod}
              setPaymentMethod={setPaymentMethod}
              paymentRuntime={payment}
              prepareInlinePayment={handlePrepareInlinePayment}
              resetPaymentRuntime={resetPayment}
              wallets={data.wallets}
              terminals={data.terminals}
              splitEnabled={splitPaymentsEnabled}
              splitRows={splitRows}
              splitSummary={splitSummary}
              onSplitToggle={setSplitPaymentsEnabled}
              onSplitRowsChange={setSplitRows}
              readinessMessage={readinessMessage}
              canSubmit={canSubmit}
              submitSale={() => mutation.mutate()}
              clearCart={clearCart}
              status={status}
              mutationPending={mutation.isPending}
              lastCompletedSale={lastCompletedSale}
              onSendInvoice={(saleId) => sendInvoiceMutation.mutate(saleId)}
              sendInvoicePending={sendInvoiceMutation.isPending}
              onOpenExecution={openExecutionSheet}
            />
          </>}
        />
      ) : (
        <PosReturnsWorkspace actorUserId={actorUserId} onStatus={setStatus} />
      )}


      <ExecutionChannelsSheet
        open={executionOpen}
        onClose={() => { setExecutionOpen(false); setExecutionTarget(null); }}
        wallets={data.wallets}
        terminals={data.terminals}
        grandTotal={grandTotal}
        preferredTab={preferredExecutionTab}
        targetAmount={executionTarget?.amount ?? null}
        onExecute={handleExecutionPayload}
      />

      <SaleSuccessModal
        open={saleSuccessOpen && !!lastCompletedSale}
        sale={lastCompletedSale}
        onClose={() => setSaleSuccessOpen(false)}
        onSendInvoice={(saleId) => sendInvoiceMutation.mutate(saleId)}
        sending={sendInvoiceMutation.isPending}
        onStartNewSale={() => {
          setSaleSuccessOpen(false);
          setOperationMode('sale');
        }}
      />
    </div>
  );
}

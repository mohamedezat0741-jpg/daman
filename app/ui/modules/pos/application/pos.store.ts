import { create } from 'zustand';
import type { PosPaymentMethod, PosPaymentRuntime, PosSessionContext, SaleDraft } from '../../../../shared/types/pos';
import { createEmptyDraft } from '../domain/draft.factory';
import { calculateDraftPricing } from '../domain/pricing';
import { validateDraft } from '../domain/validation';
import { fetchPosBootstrap, fetchPosContext } from './pos.api';
import type { Customer, Product, SalesStaff, Terminal, Wallet } from '../shared';

type LoyaltyConfig = { enabled: boolean; amountPerPoint: number; pointValue: number };

type PosBootstrapData = {
  products: Product[];
  customers: Customer[];
  wallets: Wallet[];
  terminals: Terminal[];
  salesStaff: SalesStaff[];
  loyaltyConfig: LoyaltyConfig;
};

type PosStore = {
  context: PosSessionContext | null;
  bootstrap: PosBootstrapData | null;
  draft: SaleDraft | null;
  payment: PosPaymentRuntime | null;
  isBootstrapping: boolean;

  bootstrapPos: () => Promise<void>;
  createDraft: () => void;
  addProduct: (product: Product) => SaleDraft | null;
  updateQty: (lineId: string, qty: number) => SaleDraft | null;
  updateLineDiscount: (lineId: string, discount: number) => SaleDraft | null;
  removeLine: (lineId: string) => SaleDraft | null;
  clearDraft: () => void;
  setCustomer: (customerId: string | null) => void;
  setSalesStaff: (salesStaffId: string | null) => void;
  setPaymentMethod: (paymentMethod: SaleDraft['paymentMethod']) => void;
  setWallet: (walletId: string | null) => void;
  setTerminal: (terminalId: string | null) => void;
  setRedeemPoints: (redeemPoints: number) => void;
  setOrderDiscountTotal: (discount: number) => void;
  setMarketingCoupon: (input: { couponId: string; couponCode: string; discount: number } | null) => void;
  preparePayment: () => PosPaymentRuntime | null;
  beginPaymentPreparation: () => void;
  markPaymentPrepared: (input?: { reference?: string | null; providerLabel?: string | null }) => void;
  markPaymentFailed: (error: string) => void;
  resetPayment: () => void;
};

function makePaymentState(method: PosPaymentMethod, amount: number): PosPaymentRuntime {
  return {
    status: method === 'cash' || method === 'credit' ? 'requires_preparation' : 'idle',
    method,
    amount,
    reference: null,
    providerLabel: null,
    preparedAt: null,
    error: null
  };
}

function recalculateDraft(draft: SaleDraft, bootstrap: PosBootstrapData, context: PosSessionContext, payment?: PosPaymentRuntime | null): SaleDraft {
  const selectedCustomer = bootstrap.customers.find((customer) => customer.id === draft.customerId);
  const pricing = calculateDraftPricing(
    draft.lines,
    draft.redeemPoints,
    bootstrap.loyaltyConfig,
    draft.customerId,
    draft.orderDiscountTotal ?? 0,
    draft.marketingCouponDiscount ?? 0
  );
  const validationIssues = validateDraft({ ...draft, pricing }, context, Number(selectedCustomer?.loyaltyPoints ?? 0), payment);
  const status = validationIssues.length ? 'invalid' : draft.lines.length ? 'ready_for_payment' : 'draft';
  return {
    ...draft,
    pricing,
    validationIssues,
    status,
    updatedAt: new Date().toISOString()
  };
}

function syncPayment(payment: PosPaymentRuntime | null, draft: SaleDraft): PosPaymentRuntime {
  if (!payment || payment.method !== draft.paymentMethod) {
    return makePaymentState(draft.paymentMethod, draft.pricing.grandTotal);
  }
  return {
    ...payment,
    amount: draft.pricing.grandTotal,
    status: payment.status === 'prepared' && payment.amount !== draft.pricing.grandTotal ? 'requires_preparation' : payment.status
  };
}

function withoutMarketingCoupon(draft: SaleDraft): SaleDraft {
  if (!draft.marketingCouponId && !draft.marketingCouponDiscount) return draft;
  return {
    ...draft,
    marketingCouponId: null,
    marketingCouponCode: null,
    marketingCouponDiscount: 0
  };
}

export const usePosStore = create<PosStore>((set, get) => ({
  context: null,
  bootstrap: null,
  draft: null,
  payment: null,
  isBootstrapping: false,

  bootstrapPos: async () => {
    set({ isBootstrapping: true });
    const [context, bootstrap] = await Promise.all([fetchPosContext(), fetchPosBootstrap()]);
    const current = get();
    const nextContext = context as PosSessionContext;
    const nextBootstrap = bootstrap as PosBootstrapData;
    const currentDraft = current.draft;
    const shouldKeepDraft = !!currentDraft && currentDraft.lines.length > 0;
    const draftSource = shouldKeepDraft ? currentDraft : createEmptyDraft();
    const draft = recalculateDraft(draftSource, nextBootstrap, nextContext, current.payment);
    set({
      context: nextContext,
      bootstrap: nextBootstrap,
      draft,
      payment: shouldKeepDraft ? syncPayment(current.payment, draft) : makePaymentState(draft.paymentMethod, draft.pricing.grandTotal),
      isBootstrapping: false
    });
  },

  createDraft: () => {
    const state = get();
    if (!state.bootstrap || !state.context) return;
    const draft = recalculateDraft(createEmptyDraft(), state.bootstrap, state.context, null);
    set({ draft, payment: makePaymentState(draft.paymentMethod, draft.pricing.grandTotal) });
  },

  addProduct: (product) => {
    const state = get();
    if (!state.draft || !state.bootstrap || !state.context) return null;
    const existing = state.draft.lines.find((line) => line.productId === product.id);
    const lines = existing
      ? state.draft.lines.map((line) => line.productId === product.id ? { ...line, qty: Math.min(line.qty + 1, line.qtyOnHand) } : line)
      : [...state.draft.lines, {
          lineId: crypto.randomUUID(),
          productId: product.id,
          sku: product.sku,
          name: product.name,
          barcode: product.barcode,
          qty: 1,
          unitPrice: product.price,
          qtyOnHand: product.qtyOnHand,
          lineDiscount: 0,
          maxDiscount: product.price,
          bestPickLocationCode: product.bestPickLocationCode ?? null,
          bestPickLocationName: product.bestPickLocationName ?? null
        }];
    const draft = recalculateDraft({ ...withoutMarketingCoupon(state.draft), lines }, state.bootstrap, state.context);
    set({ draft, payment: syncPayment(state.payment, draft) });
    return draft;
  },

  updateQty: (lineId, qty) => {
    const state = get();
    if (!state.draft || !state.bootstrap || !state.context) return null;
    const lines = state.draft.lines
      .map((line) => line.lineId === lineId ? { ...line, qty: Math.max(0, Math.min(qty, line.qtyOnHand)) } : line)
      .filter((line) => line.qty > 0);
    const draft = recalculateDraft({ ...withoutMarketingCoupon(state.draft), lines }, state.bootstrap, state.context);
    set({ draft, payment: syncPayment(state.payment, draft) });
    return draft;
  },

  updateLineDiscount: (lineId, discount) => {
    const state = get();
    if (!state.draft || !state.bootstrap || !state.context) return null;
    const lines = state.draft.lines.map((line) => line.lineId === lineId
      ? { ...line, lineDiscount: Math.max(0, Math.min(discount, line.qty * line.unitPrice)) }
      : line);
    const draft = recalculateDraft({ ...withoutMarketingCoupon(state.draft), lines }, state.bootstrap, state.context);
    set({ draft, payment: syncPayment(state.payment, draft) });
    return draft;
  },

  removeLine: (lineId) => {
    const state = get();
    if (!state.draft || !state.bootstrap || !state.context) return null;
    const lines = state.draft.lines.filter((line) => line.lineId !== lineId);
    const draft = recalculateDraft({ ...withoutMarketingCoupon(state.draft), lines }, state.bootstrap, state.context);
    set({ draft, payment: syncPayment(state.payment, draft) });
    return draft;
  },

  clearDraft: () => get().createDraft(),

  setCustomer: (customerId) => {
    const state = get();
    if (!state.draft || !state.bootstrap || !state.context) return;
    const draft = recalculateDraft({ ...withoutMarketingCoupon(state.draft), customerId }, state.bootstrap, state.context);
    set({ draft, payment: syncPayment(state.payment, draft) });
  },

  setSalesStaff: (salesStaffId) => {
    const state = get();
    if (!state.draft) return;
    set({ draft: { ...state.draft, salesStaffId, updatedAt: new Date().toISOString() } });
  },

  setPaymentMethod: (paymentMethod) => {
    const state = get();
    if (!state.draft || !state.bootstrap || !state.context) return;
    const draft = recalculateDraft({ ...state.draft, paymentMethod }, state.bootstrap, state.context);
    set({ draft, payment: makePaymentState(paymentMethod, draft.pricing.grandTotal) });
  },

  setWallet: (walletId) => {
    const state = get();
    if (!state.draft || !state.bootstrap || !state.context) return;
    const draft = recalculateDraft({ ...state.draft, walletId }, state.bootstrap, state.context);
    set({ draft, payment: syncPayment(state.payment, draft) });
  },

  setTerminal: (terminalId) => {
    const state = get();
    if (!state.draft || !state.bootstrap || !state.context) return;
    const draft = recalculateDraft({ ...state.draft, terminalId }, state.bootstrap, state.context);
    set({ draft, payment: syncPayment(state.payment, draft) });
  },

  setRedeemPoints: (redeemPoints) => {
    const state = get();
    if (!state.draft || !state.bootstrap || !state.context) return;
    const draft = recalculateDraft({ ...state.draft, redeemPoints: Math.max(0, redeemPoints) }, state.bootstrap, state.context);
    set({ draft, payment: syncPayment(state.payment, draft) });
  },

  setOrderDiscountTotal: (discount) => {
    const state = get();
    if (!state.draft || !state.bootstrap || !state.context) return;
    const draft = recalculateDraft({ ...withoutMarketingCoupon(state.draft), orderDiscountTotal: Math.max(0, Number(discount || 0)) }, state.bootstrap, state.context);
    set({ draft, payment: syncPayment(state.payment, draft) });
  },

  setMarketingCoupon: (input) => {
    const state = get();
    if (!state.draft || !state.bootstrap || !state.context) return;
    const draft = recalculateDraft({
      ...state.draft,
      marketingCouponId: input?.couponId ?? null,
      marketingCouponCode: input?.couponCode ?? null,
      marketingCouponDiscount: Math.max(0, Number(input?.discount ?? 0))
    }, state.bootstrap, state.context);
    set({ draft, payment: syncPayment(state.payment, draft) });
  },

  preparePayment: () => {
    const state = get();
    if (!state.draft) return null;
    const amount = state.draft.pricing.grandTotal;
    const now = new Date().toISOString();

    if (state.draft.paymentMethod === 'cash') {
      const payment = {
        status: 'prepared',
        method: 'cash',
        amount,
        reference: `CASH-${Date.now()}`,
        providerLabel: state.context?.cashboxName ?? 'الخزنة الحالية',
        preparedAt: now,
        error: null
      } satisfies PosPaymentRuntime;
      set({ payment });
      return payment;
    }

    if (state.draft.paymentMethod === 'credit') {
      const payment = {
        status: 'prepared',
        method: 'credit',
        amount,
        reference: `CREDIT-${Date.now()}`,
        providerLabel: 'ذمة العميل',
        preparedAt: now,
        error: null
      } satisfies PosPaymentRuntime;
      set({ payment });
      return payment;
    }

    const payment = { ...syncPayment(state.payment, state.draft), status: 'requires_preparation', error: null } satisfies PosPaymentRuntime;
    set({ payment });
    return payment;
  },

  beginPaymentPreparation: () => {
    const state = get();
    if (!state.draft) return;
    set({ payment: { ...syncPayment(state.payment, state.draft), status: 'preparing', error: null } });
  },

  markPaymentPrepared: (input) => {
    const state = get();
    if (!state.draft) return;
    set({
      payment: {
        ...syncPayment(state.payment, state.draft),
        status: 'prepared',
        preparedAt: new Date().toISOString(),
        reference: input?.reference ?? `POS-${Date.now()}`,
        providerLabel: input?.providerLabel ?? null,
        error: null
      }
    });
  },

  markPaymentFailed: (error) => {
    const state = get();
    if (!state.draft) return;
    set({ payment: { ...syncPayment(state.payment, state.draft), status: 'failed', error } });
  },

  resetPayment: () => {
    const state = get();
    if (!state.draft) return;
    set({ payment: makePaymentState(state.draft.paymentMethod, state.draft.pricing.grandTotal) });
  }
}));

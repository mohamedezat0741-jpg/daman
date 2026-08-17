import type { PosPaymentRuntime, PosSessionContext, SaleDraft, SaleDraftLine, SaleDraftPricing } from '../../../../../shared/types/pos';
import type { SplitPaymentRow } from '../../components/payment/PaymentPanel';

export function makePricing(overrides: Partial<SaleDraftPricing> = {}): SaleDraftPricing {
  return {
    subtotal: 0,
    lineDiscountTotal: 0,
    orderDiscountTotal: 0,
    couponDiscountTotal: 0,
    loyaltyRedeemAmount: 0,
    taxTotal: 0,
    grandTotal: 0,
    ...overrides
  };
}

export function makeLine(overrides: Partial<SaleDraftLine> = {}): SaleDraftLine {
  return {
    lineId: 'line-1',
    productId: 'prod-1',
    sku: 'SKU-1',
    name: 'Item',
    barcode: null,
    qty: 1,
    unitPrice: 100,
    qtyOnHand: 10,
    lineDiscount: 0,
    maxDiscount: 100,
    bestPickLocationCode: null,
    bestPickLocationName: null,
    ...overrides
  };
}

export function makeDraft(overrides: Partial<SaleDraft> = {}): SaleDraft {
  return {
    id: 'draft-1',
    status: 'ready_for_payment',
    customerId: null,
    salesStaffId: null,
    paymentMethod: 'cash',
    walletId: null,
    terminalId: null,
    redeemPoints: 0,
    orderDiscountTotal: 0,
    marketingCouponId: null,
    marketingCouponCode: null,
    marketingCouponDiscount: 0,
    lines: [],
    pricing: makePricing(),
    validationIssues: [],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides
  };
}

export function makeContext(overrides: Partial<PosSessionContext> = {}): PosSessionContext {
  return {
    userId: 'user-1',
    cashierName: 'Cashier',
    storeId: 'store-1',
    storeName: 'Main',
    warehouseId: 'wh-1',
    warehouseName: 'WH',
    cashboxId: 'cashbox-1',
    cashboxName: 'Box',
    drawerSessionId: 'drawer-1',
    drawerStatus: 'open',
    allowedChannels: { cash: true, card: true, wallet: true, machine: true, credit: true },
    blockedReasons: [],
    canSell: true,
    ...overrides
  };
}

export function makePayment(overrides: Partial<PosPaymentRuntime> = {}): PosPaymentRuntime {
  return {
    status: 'prepared',
    method: 'cash',
    amount: 0,
    reference: null,
    providerLabel: null,
    preparedAt: null,
    error: null,
    ...overrides
  };
}

export function makeRow(overrides: Partial<SplitPaymentRow> = {}): SplitPaymentRow {
  return {
    id: 'row-1',
    method: 'cash',
    amount: '0',
    ...overrides
  };
}

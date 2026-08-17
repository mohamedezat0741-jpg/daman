import type { SaleDraft } from '../../../../shared/types/pos';

export function createEmptyDraft(): SaleDraft {
  const now = new Date().toISOString();
  return {
    id: crypto.randomUUID(),
    status: 'draft',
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
    pricing: {
      subtotal: 0,
      lineDiscountTotal: 0,
      orderDiscountTotal: 0,
      couponDiscountTotal: 0,
      loyaltyRedeemAmount: 0,
      taxTotal: 0,
      grandTotal: 0
    },
    validationIssues: [],
    createdAt: now,
    updatedAt: now
  };
}

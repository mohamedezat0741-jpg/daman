import type { SaleDraftLine, SaleDraftPricing } from '../../../../shared/types/pos';

export function calculateDraftPricing(
  lines: SaleDraftLine[],
  redeemPoints: number,
  loyaltyConfig: { enabled?: boolean; pointValue?: number } | undefined,
  customerId: string | null,
  orderDiscountTotal = 0,
  couponDiscountTotal = 0
): SaleDraftPricing {
  const subtotal = lines.reduce((sum, line) => sum + line.qty * line.unitPrice, 0);
  const lineDiscountTotal = lines.reduce((sum, line) => sum + line.lineDiscount, 0);
  const discountBase = Math.max(0, subtotal - lineDiscountTotal);
  const safeOrderDiscount = Math.max(0, Math.min(Number(orderDiscountTotal || 0), discountBase));
  const couponBase = Math.max(0, discountBase - safeOrderDiscount);
  const safeCouponDiscount = Math.max(0, Math.min(Number(couponDiscountTotal || 0), couponBase));
  const pointValue = Number(loyaltyConfig?.pointValue ?? 0);
  const loyaltyBase = Math.max(0, subtotal - lineDiscountTotal - safeOrderDiscount - safeCouponDiscount);
  const loyaltyRedeemAmount = loyaltyConfig?.enabled && customerId
    ? Math.max(0, Math.min(redeemPoints * pointValue, loyaltyBase))
    : 0;
  const taxTotal = 0;
  const grandTotal = Math.max(0, subtotal - lineDiscountTotal - safeOrderDiscount - safeCouponDiscount - loyaltyRedeemAmount + taxTotal);

  return {
    subtotal,
    lineDiscountTotal,
    orderDiscountTotal: safeOrderDiscount,
    couponDiscountTotal: safeCouponDiscount,
    loyaltyRedeemAmount,
    taxTotal,
    grandTotal
  };
}

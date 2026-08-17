import type { PosPaymentRuntime, SaleDraft } from '../../../../shared/types/pos';
import type { SplitPaymentRow } from '../components/payment/PaymentPanel';
import { mapPaymentMethodToServer } from './channel-map';
import { normalizeAllocation } from './split-allocation';

export function buildSaleSubmissionPayload(
  draft: SaleDraft,
  payment: PosPaymentRuntime,
  context: { storeId: string | null; warehouseId: string | null; cashboxId: string | null },
  actorUserId: string,
  idempotencyKey: string,
  splitRows?: SplitPaymentRow[]
) {
  if (!actorUserId) throw new Error('الجلسة الحالية غير صالحة. أعد تسجيل الدخول.');
  if (!context.storeId || !context.warehouseId) throw new Error('السياق التشغيلي غير مكتمل: الفرع أو المخزن غير معروفين.');

  const subtotal = draft.pricing.subtotal;
  const redeemAmount = draft.pricing.loyaltyRedeemAmount;
  const paymentAmount = draft.pricing.grandTotal;
  const confirmedSplitRows = splitRows?.map(normalizeAllocation).filter((row) => row.status === 'confirmed' && Number(row.amount || 0) > 0) ?? [];
  const payments = splitRows
    ? confirmedSplitRows.map((row) => ({
        method: mapPaymentMethodToServer(row.method),
        amount: Number(row.amount || 0),
        walletId: row.method === 'wallet' ? row.walletId ?? row.channelId ?? undefined : undefined,
        terminalId: row.method === 'card' || row.method === 'machine' ? row.terminalId ?? row.channelId ?? undefined : undefined,
        reference: row.reference || undefined
      }))
    : [draft.paymentMethod === 'wallet'
      ? { method: 'wallet', amount: paymentAmount, walletId: draft.walletId ?? undefined, reference: payment.reference ?? undefined }
      : draft.paymentMethod === 'card' || draft.paymentMethod === 'machine'
        ? { method: 'card', amount: paymentAmount, terminalId: draft.terminalId ?? undefined, reference: payment.reference ?? undefined }
        : draft.paymentMethod === 'credit'
          ? { method: 'credit', amount: paymentAmount, reference: payment.reference ?? undefined }
          : { method: 'cash', amount: paymentAmount, reference: payment.reference ?? undefined }];

  if (!payments.length) throw new Error('لا توجد دفعات مؤكدة صالحة للاعتماد. لا يتم إرسال الدفعات المعلقة أو الفاشلة.');

  if (payments.some((entry) => entry.method === 'cash') && !context.cashboxId) throw new Error('لا يمكن تنفيذ جزء نقدي بدون خزنة مرتبطة بجلسة درج مفتوحة.');

  return {
    storeId: context.storeId,
    warehouseId: context.warehouseId,
    cashboxId: context.cashboxId ?? undefined,
    customerId: draft.customerId ?? undefined,
    userId: actorUserId,
    salesStaffId: draft.salesStaffId ?? undefined,
    terminalId: draft.paymentMethod === 'card' || draft.paymentMethod === 'machine' ? draft.terminalId ?? undefined : undefined,
    idempotencyKey,
    lines: draft.lines.map((line) => {
      const lineBaseTotal = line.qty * line.unitPrice;
      const lineShare = subtotal > 0 ? lineBaseTotal / subtotal : 0;
      const loyaltyShare = Math.round(redeemAmount * lineShare * 100) / 100;
      const orderDiscountShare = Math.round((draft.pricing.orderDiscountTotal ?? 0) * lineShare * 100) / 100;
      const couponDiscountShare = Math.round((draft.pricing.couponDiscountTotal ?? 0) * lineShare * 100) / 100;
      return {
        productId: line.productId,
        sku: line.sku,
        name: line.name,
        qty: line.qty,
        price: line.unitPrice,
        discount: line.lineDiscount + orderDiscountShare + couponDiscountShare + loyaltyShare
      };
    }),
    payments,
    redeemPoints: draft.redeemPoints,
    marketingCouponId: draft.marketingCouponId ?? undefined,
    marketingCouponDiscount: draft.pricing.couponDiscountTotal || undefined
  };
}

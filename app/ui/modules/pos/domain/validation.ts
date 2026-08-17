import type { PosPaymentRuntime, PosSessionContext, SaleDraft, SaleDraftValidationIssue } from '../../../../shared/types/pos';

export function validateDraft(
  draft: SaleDraft,
  context: PosSessionContext,
  customerLoyaltyPoints = 0,
  payment?: PosPaymentRuntime | null
): SaleDraftValidationIssue[] {
  const issues: SaleDraftValidationIssue[] = [];

  if (!draft.lines.length) {
    issues.push({ code: 'cart_empty', message: 'السلة فارغة' });
  }

  if (draft.pricing.grandTotal <= 0) {
    issues.push({ code: 'grand_total_invalid', message: 'الصافي النهائي يجب أن يكون أكبر من صفر' });
  }

  for (const line of draft.lines) {
    if (line.qty > line.qtyOnHand) {
      issues.push({
        code: 'stock_exceeded',
        message: `الكمية المطلوبة للصنف ${line.name} أكبر من الرصيد المتاح`,
        lineId: line.lineId
      });
    }
    if (line.lineDiscount > line.qty * line.unitPrice) {
      issues.push({
        code: 'discount_exceeded',
        message: `خصم الصنف ${line.name} أكبر من قيمة السطر`,
        lineId: line.lineId
      });
    }
  }

  if (!context.allowedChannels[draft.paymentMethod]) {
    issues.push({ code: 'payment_method_blocked', message: 'وسيلة الدفع المختارة غير متاحة في الجلسة الحالية' });
  }

  if (draft.paymentMethod === 'credit' && !draft.customerId) {
    issues.push({ code: 'customer_required_for_credit', message: 'البيع الآجل يحتاج عميلًا حقيقيًا وليس بيعًا سريعًا' });
  }
  if (draft.paymentMethod === 'wallet' && !draft.walletId) {
    issues.push({ code: 'wallet_required', message: 'اختر المحفظة قبل اعتماد البيع' });
  }
  if ((draft.paymentMethod === 'card' || draft.paymentMethod === 'machine') && !draft.terminalId) {
    issues.push({ code: 'terminal_required', message: 'اختر ماكينة الدفع قبل اعتماد البيع' });
  }
  if (draft.paymentMethod === 'cash' && context.drawerStatus !== 'open') {
    issues.push({ code: 'drawer_required_for_cash', message: 'لا يمكن البيع النقدي بدون درج مفتوح' });
  }
  if (draft.redeemPoints > customerLoyaltyPoints) {
    issues.push({ code: 'grand_total_invalid', message: 'نقاط الولاء المطلوبة أكبر من رصيد العميل' });
  }
  if (draft.lines.length && (!payment || payment.method !== draft.paymentMethod || payment.status !== 'prepared' || payment.amount !== draft.pricing.grandTotal)) {
    issues.push({ code: 'payment_not_prepared', message: 'الدفع لم يُجهّز بعد. ثبّت وسيلة الدفع أولًا قبل اعتماد البيع.' });
  }

  return issues;
}

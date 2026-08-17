import type { PosPaymentRuntime, PosSessionContext, SaleDraft } from '../../../../shared/types/pos';
import type { SplitPaymentRow } from '../components/payment/PaymentPanel';

export type CheckoutIntent = { fingerprint: string; idempotencyKey: string };
export type CheckoutLifecycle = { fingerprint: string; startedAt: number; idempotencyKey: string };

export const CHECKOUT_IN_FLIGHT_WINDOW_MS = 30000;

export function buildCheckoutFingerprint(input: {
  draft: SaleDraft | null;
  context: PosSessionContext | null;
  payment: PosPaymentRuntime | null;
  splitEnabled: boolean;
  splitRows: SplitPaymentRow[];
}): string {
  const { draft, context, payment, splitEnabled, splitRows } = input;
  if (!draft || !context) return '';
  const paymentFingerprint = splitEnabled
    ? splitRows
        .map((row) => `${row.method}:${row.amount}:${row.status ?? 'confirmed'}:${row.reference ?? ''}:${row.channelId ?? row.terminalId ?? row.walletId ?? ''}`)
        .join('|')
    : `${draft.paymentMethod}:${payment?.amount ?? 0}:${payment?.reference ?? ''}:${draft.walletId ?? ''}:${draft.terminalId ?? ''}`;
  const linesFingerprint = draft.lines
    .map((line) => `${line.productId}:${line.qty}:${line.unitPrice}:${line.lineDiscount}`)
    .join('|');
  return [context.storeId, context.warehouseId, context.cashboxId, draft.customerId ?? 'cash', draft.salesStaffId ?? 'auto', draft.pricing.grandTotal, linesFingerprint, paymentFingerprint].join('::');
}

export function resolveCheckoutIntent(
  prev: CheckoutIntent | null,
  fingerprint: string,
  makeId: () => string
): CheckoutIntent {
  if (prev?.fingerprint !== fingerprint) return { fingerprint, idempotencyKey: makeId() };
  return prev;
}

export function isDuplicateInFlight(
  active: CheckoutLifecycle | null,
  fingerprint: string,
  now: number
): boolean {
  return !!active && active.fingerprint === fingerprint && now - active.startedAt < CHECKOUT_IN_FLIGHT_WINDOW_MS;
}

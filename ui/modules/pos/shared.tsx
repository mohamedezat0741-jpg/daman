import type { ReactNode } from 'react';

export type Product = { id: string; sku: string; name: string; price: number; qtyOnHand: number; barcode: string; imagePath?: string };
export type Customer = { id: string; code: string; name: string; balance: number; loyaltyPoints?: number; phone?: string | null; whatsapp?: string | null };
export type Wallet = { id: string; name: string; provider: string };
export type Terminal = { id: string; name: string; provider: string };
export type SalesStaff = { id: string; code: string; fullName: string; commissionRate: number };
export type CartLine = Product & { qty: number; discount: number };
export type StatusTone = 'neutral' | 'success' | 'warning' | 'error';
export type PaymentMethod = 'cash' | 'wallet' | 'card' | 'credit';

export const denominations = [200, 100, 50, 20, 10, 5, 1, 0.5, 0.25] as const;

export function formatMoney(value: number) {
  return new Intl.NumberFormat('ar-EG', { style: 'currency', currency: 'EGP', maximumFractionDigits: 2 }).format(value);
}

export function paymentMethodLabel(method: PaymentMethod) {
  return {
    cash: 'نقدي',
    wallet: 'محفظة',
    card: 'بطاقة',
    credit: 'آجل'
  }[method];
}

export function safeCalcExpression(expression: string) {
  const normalized = expression.replace(/[^0-9+\-*/(). ]/g, '').trim();
  if (!normalized) return 0;
  try {
    // eslint-disable-next-line no-new-func
    const result = Function(`"use strict"; return (${normalized});`)();
    return Number.isFinite(Number(result)) ? Number(result) : 0;
  } catch {
    return 0;
  }
}

export function PosSectionFallback({ children }: { children?: ReactNode }) {
  return (
    <div className="rounded-2xl border border-dashed border-slate-700 bg-slate-950/80 p-6 text-sm text-slate-400">
      {children ?? 'جارٍ تحميل جزء من شاشة البيع...'}
    </div>
  );
}

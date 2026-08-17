import type { ReactNode } from 'react';
import type { CustomerRuntimeMode, ProductCompatibilitySuggestion } from '../../../shared/types/domain';

export type POSPaymentMethod = 'cash' | 'card' | 'wallet' | 'machine' | 'credit';
export type WalletProvider = 'vodafone_cash' | 'orange_cash' | 'etisalat_cash' | 'instapay';
export type MachineProvider = 'aman' | 'fawry' | 'meeza' | 'manual_terminal';

export const POS_PAYMENT_METHOD_LABELS: Record<POSPaymentMethod, string> = {
  cash: 'نقدي',
  card: 'بطاقة',
  wallet: 'محفظة',
  machine: 'ماكينة',
  credit: 'آجل',
};

export const WALLET_PROVIDER_LABELS: Record<WalletProvider, string> = {
  vodafone_cash: 'Vodafone Cash',
  orange_cash: 'Orange Cash',
  etisalat_cash: 'Etisalat Cash',
  instapay: 'InstaPay',
};

export const MACHINE_PROVIDER_LABELS: Record<MachineProvider, string> = {
  aman: 'Aman',
  fawry: 'Fawry',
  meeza: 'Meeza',
  manual_terminal: 'يدوي',
};

export type ProductMediaAsset = {
  id?: string;
  url?: string;
  assetPath?: string;
  mediaKind?: 'image' | 'video' | string;
  isPrimary?: boolean | number;
  caption?: string | null;
  marketingNote?: string | null;
  variantType?: string | null;
  variantValue?: string | null;
};

export type Product = {
  id: string;
  sku: string;
  name: string;
  price: number;
  qtyOnHand: number;
  barcode: string;
  imagePath?: string;
  categoryName?: string | null;
  description?: string | null;
  shortDescription?: string | null;
  unitName?: string | null;
  productType?: string | null;
  minStock?: number | null;
  wholesalePrice?: number | null;
  costPrice?: number | null;
  media?: ProductMediaAsset[];
  images?: ProductMediaAsset[];
  marketing?: { highlights?: string[]; tags?: string[] };
  bestPickLocationCode?: string | null;
  bestPickLocationName?: string | null;
  compatibleProducts?: ProductCompatibilitySuggestion[];
};
export type Customer = {
  id: string;
  code: string;
  name: string;
  balance: number;
  loyaltyPoints?: number;
  phone?: string | null;
  whatsapp?: string | null;
  customerMode?: CustomerRuntimeMode | string | null;
  isAnonymous?: number | boolean;
  isQuickCustomer?: number | boolean;
  marketingOptIn?: number | boolean;
  createdFrom?: string | null;
  normalizedPhone?: string | null;
};
export type Wallet = { id: string; name: string; provider: string };
export type Terminal = { id: string; name: string; provider: string };
export type SalesStaff = { id: string; code: string; fullName: string; commissionRate: number };
export type CartLine = Product & { productId?: string; qty: number; discount: number };
export type StatusTone = 'neutral' | 'success' | 'warning' | 'error';
export type PaymentMethod = POSPaymentMethod;

export const denominations = [200, 100, 50, 20, 10, 5, 1, 0.5, 0.25] as const;

export function formatMoney(value: number) {
  return new Intl.NumberFormat('ar-EG', { style: 'currency', currency: 'EGP', maximumFractionDigits: 2 }).format(value || 0);
}

export function paymentMethodLabel(method: PaymentMethod) {
  return {
    cash: 'نقدي',
    wallet: 'محفظة إلكترونية',
    card: 'بطاقة / كارت',
    machine: 'ماكينة تحصيل',
    credit: 'آجل'
  }[method];
}

export function paymentMethodHint(method: PaymentMethod) {
  return {
    cash: 'تحصيل نقدي فوري ويتطلب درجًا مفتوحًا.',
    wallet: 'تحصيل عبر محفظة إلكترونية مع متابعة الحالة.',
    card: 'تحصيل بطاقة مباشر عبر نقطة قبول مرتبطة.',
    machine: 'تنفيذ عملية ماكينة وتحويل حالتها بشكل حي.',
    credit: 'تحميل الرصيد على العميل بدون تحصيل فوري.'
  }[method];
}

export function safeCalcExpression(expression: string) {
  const normalized = expression.replace(/[^0-9+\-*/(). ]/g, '').trim();
  if (!normalized) return 0;
  try {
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


export type WalletOpAction = 'collect' | 'withdraw' | 'inquiry' | 'prepare_payment';
export type MachineServiceAction = 'sell_balance' | 'cash_in' | 'cash_out' | 'prepare_payment';

export function providerDisplayName(kind: 'wallet' | 'machine', value?: string | null) {
  if (!value) return '—';
  if (kind === 'wallet') return WALLET_PROVIDER_LABELS[value as WalletProvider] ?? value;
  return MACHINE_PROVIDER_LABELS[value as MachineProvider] ?? value;
}

export type CustomerLedgerEntryType = 'debit' | 'credit';

export type CustomerLedgerRefType =
  | 'sale'
  | 'sale-card'
  | 'return'
  | 'customer_payment'
  | 'customer_payment_card'
  | 'repair'
  | 'repair_charge'
  | 'repair_payment'
  | 'repair-card'
  | 'financial_adjustment'
  | 'partner_balance_adjustment'
  | 'unknown';

type LedgerRefMeta = {
  label: string;
  category: 'charge' | 'payment' | 'credit_note' | 'adjustment' | 'other';
};

const LEDGER_REF_TYPE_META: Record<string, LedgerRefMeta> = {
  sale: { label: 'فاتورة بيع آجلة', category: 'charge' },
  'sale-card': { label: 'فاتورة بيع عبر بطاقة', category: 'charge' },
  return: { label: 'مرتجع بيع', category: 'credit_note' },
  customer_payment: { label: 'سداد عميل', category: 'payment' },
  customer_payment_card: { label: 'سداد عميل عبر بطاقة', category: 'payment' },
  repair: { label: 'تحميل تكلفة صيانة', category: 'charge' },
  repair_charge: { label: 'تحميل تكلفة صيانة عند التسليم', category: 'charge' },
  repair_payment: { label: 'عربون أو دفعة صيانة', category: 'payment' },
  'repair-card': { label: 'دفعة صيانة عبر بطاقة', category: 'payment' },
  financial_adjustment: { label: 'تسوية مالية', category: 'adjustment' },
  partner_balance_adjustment: { label: 'تسوية رصيد', category: 'adjustment' },
  unknown: { label: 'حركة غير معروفة', category: 'other' }
};

export function normalizeCustomerLedgerRefType(refType?: string | null): CustomerLedgerRefType {
  const normalized = String(refType ?? '').trim();
  if (!normalized) return 'unknown';
  return (normalized in LEDGER_REF_TYPE_META ? normalized : 'unknown') as CustomerLedgerRefType;
}

export function getCustomerLedgerRefTypeMeta(refType?: string | null): LedgerRefMeta {
  return LEDGER_REF_TYPE_META[normalizeCustomerLedgerRefType(refType)];
}

export function getCustomerLedgerEntryTypeLabel(entryType?: string | null): string {
  return String(entryType ?? '').trim() === 'credit' ? 'دائن' : 'مدين';
}

export function getCustomerLedgerEffectLabel(entryType?: string | null): string {
  return String(entryType ?? '').trim() === 'credit' ? 'يخفض المديونية' : 'يزيد المديونية';
}

export function getCustomerLedgerDisplayTitle(entryType?: string | null, refType?: string | null): string {
  const normalizedRefType = normalizeCustomerLedgerRefType(refType);
  if (normalizedRefType === 'repair_payment') {
    return 'عربون صيانة قبل التسليم • دائن';
  }
  if (normalizedRefType === 'repair_charge') {
    return 'تحميل تكلفة صيانة عند التسليم • مدين';
  }
  const refMeta = getCustomerLedgerRefTypeMeta(normalizedRefType);
  return `${refMeta.label} • ${getCustomerLedgerEntryTypeLabel(entryType)}`;
}

export function isCustomerLedgerPaymentRefType(refType?: string | null): boolean {
  return getCustomerLedgerRefTypeMeta(refType).category === 'payment';
}

export function getCustomerLedgerReferenceDescription(entryType?: string | null, refType?: string | null): string {
  const normalizedRefType = normalizeCustomerLedgerRefType(refType);
  if (normalizedRefType === 'repair_payment') {
    return 'دفعة مسجلة لحساب أمر صيانة قبل التسليم النهائي';
  }
  if (normalizedRefType === 'repair_charge') {
    return 'تحميل نهائي لتكلفة أمر الصيانة عند التسليم';
  }
  return `${getCustomerLedgerEffectLabel(entryType)} • ${getCustomerLedgerRefTypeMeta(normalizedRefType).label}`;
}

export function getCustomerBalanceHeadline(balance?: number | null): string {
  const numeric = Number(balance ?? 0);
  if (numeric > 0) return 'على العميل مديونية مستحقة';
  if (numeric < 0) return 'للعميل رصيد دائن أو عربون متبقٍ';
  return 'الحساب متوازن حاليًا';
}

export function getCustomerBalanceDescription(balance?: number | null): string {
  const numeric = Number(balance ?? 0);
  if (numeric > 0) {
    return `يوجد رصيد مستحق على العميل بقيمة ${numeric.toLocaleString('ar-EG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ج.م. ويجب المتابعة والتحصيل.`;
  }
  if (numeric < 0) {
    return `يوجد للعميل رصيد دائن أو عربون متبقٍ بقيمة ${Math.abs(numeric).toLocaleString('ar-EG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ج.م. حتى إقفال المعاملة أو استخدامه لاحقًا.`;
  }
  return 'لا توجد مديونية مستحقة أو أرصدة دائنة معلقة حاليًا.';
}

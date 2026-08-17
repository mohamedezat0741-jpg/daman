import { getFinanceRefDefinition } from './finance-contract.js';

export function getSupplierBalanceHeadline(balance?: number | null): string {
  const numeric = Number(balance ?? 0);
  if (numeric > 0) return 'عليك مستحقات للمورد';
  if (numeric < 0) return 'للمحل رصيد عند المورد';
  return 'الحساب متوازن حاليًا';
}

export function getSupplierBalanceDescription(balance?: number | null): string {
  const numeric = Number(balance ?? 0);
  if (numeric > 0) return `يوجد مبلغ مستحق للمورد بقيمة ${numeric.toLocaleString('ar-EG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ج.م. ويجب تسويته.`;
  if (numeric < 0) return `يوجد رصيد لصالح المحل لدى المورد بقيمة ${Math.abs(numeric).toLocaleString('ar-EG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ج.م.`;
  return 'لا توجد مستحقات أو أرصدة معلقة حاليًا.';
}

export function getSupplierLedgerDisplayTitle(refType?: string | null): string {
  const def = getFinanceRefDefinition(refType);
  return def.labelAr;
}

export function getSupplierLedgerReferenceDescription(refType?: string | null): string {
  return getFinanceRefDefinition(refType).descriptionAr;
}

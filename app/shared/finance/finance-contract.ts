export type LedgerSide = 'debit' | 'credit';
export type LedgerOwner = 'customer' | 'supplier';

export type CustomerRefType =
  | 'sale'
  | 'sale-card'
  | 'sale_charge'
  | 'return'
  | 'sale_return_credit'
  | 'customer_payment'
  | 'customer_payment_card'
  | 'customer_refund_payout'
  | 'repair'
  | 'repair_deposit'
  | 'repair_charge'
  | 'repair_payment'
  | 'repair-card'
  | 'repair_deposit_refund'
  | 'repair_charge_reversal'
  | 'financial_adjustment'
  | 'partner_balance_adjustment'
  | 'customer_adjustment_increase'
  | 'customer_adjustment_decrease'
  | 'unknown';

export type SupplierRefType =
  | 'purchase'
  | 'purchase_charge'
  | 'purchase_payment'
  | 'supplier_payment'
  | 'supplier_return'
  | 'purchase_return_decrease'
  | 'supplier_adjustment_increase'
  | 'supplier_adjustment_decrease'
  | 'financial_adjustment'
  | 'partner_balance_adjustment'
  | 'unknown';

export type FinanceRefType = CustomerRefType | SupplierRefType;

export type FinanceRefDefinition = {
  refType: FinanceRefType;
  owner: LedgerOwner;
  side: LedgerSide;
  affectsTreasury: boolean;
  labelAr: string;
  descriptionAr: string;
};

export const FINANCE_REF_REGISTRY: Record<FinanceRefType, FinanceRefDefinition> = {
  sale: { refType: 'sale', owner: 'customer', side: 'debit', affectsTreasury: false, labelAr: 'فاتورة بيع آجلة', descriptionAr: 'تحميل قيمة فاتورة بيع على العميل' },
  'sale-card': { refType: 'sale-card', owner: 'customer', side: 'debit', affectsTreasury: false, labelAr: 'فاتورة بيع عبر بطاقة', descriptionAr: 'تحميل قيمة فاتورة بيع على العميل عبر بطاقة' },
  sale_charge: { refType: 'sale_charge', owner: 'customer', side: 'debit', affectsTreasury: false, labelAr: 'فاتورة بيع آجلة', descriptionAr: 'تحميل قيمة فاتورة بيع على العميل' },
  return: { refType: 'return', owner: 'customer', side: 'credit', affectsTreasury: false, labelAr: 'مرتجع بيع كرصيد عميل', descriptionAr: 'إضافة قيمة المرتجع كرصيد دائن للعميل' },
  sale_return_credit: { refType: 'sale_return_credit', owner: 'customer', side: 'credit', affectsTreasury: false, labelAr: 'مرتجع بيع كرصيد عميل', descriptionAr: 'إضافة قيمة المرتجع كرصيد دائن للعميل' },
  customer_payment: { refType: 'customer_payment', owner: 'customer', side: 'credit', affectsTreasury: true, labelAr: 'سداد عميل', descriptionAr: 'سداد من العميل يقلل المديونية' },
  customer_payment_card: { refType: 'customer_payment_card', owner: 'customer', side: 'credit', affectsTreasury: true, labelAr: 'سداد عميل عبر بطاقة', descriptionAr: 'سداد من العميل عبر بطاقة يقلل المديونية' },
  customer_refund_payout: { refType: 'customer_refund_payout', owner: 'customer', side: 'debit', affectsTreasury: true, labelAr: 'رد رصيد للعميل', descriptionAr: 'صرف رصيد العميل من الخزنة أو وسيلة دفع' },
  repair: { refType: 'repair', owner: 'customer', side: 'debit', affectsTreasury: false, labelAr: 'تحميل تكلفة صيانة', descriptionAr: 'تحميل تكلفة صيانة على العميل' },
  repair_deposit: { refType: 'repair_deposit', owner: 'customer', side: 'credit', affectsTreasury: true, labelAr: 'عربون صيانة', descriptionAr: 'دفعة صيانة قبل التسليم النهائي' },
  repair_charge: { refType: 'repair_charge', owner: 'customer', side: 'debit', affectsTreasury: false, labelAr: 'تحميل تكلفة صيانة', descriptionAr: 'تحميل نهائي لتكلفة أمر الصيانة عند التسليم' },
  repair_payment: { refType: 'repair_payment', owner: 'customer', side: 'credit', affectsTreasury: true, labelAr: 'عربون صيانة', descriptionAr: 'دفعة صيانة قبل التسليم النهائي' },
  'repair-card': { refType: 'repair-card', owner: 'customer', side: 'credit', affectsTreasury: true, labelAr: 'دفعة صيانة عبر بطاقة', descriptionAr: 'دفعة صيانة عبر بطاقة قبل التسليم النهائي' },
  repair_deposit_refund: { refType: 'repair_deposit_refund', owner: 'customer', side: 'debit', affectsTreasury: true, labelAr: 'رد عربون صيانة', descriptionAr: 'رد دفعة صيانة للعميل' },
  repair_charge_reversal: { refType: 'repair_charge_reversal', owner: 'customer', side: 'credit', affectsTreasury: false, labelAr: 'عكس تحميل صيانة', descriptionAr: 'إلغاء تحميل تكلفة الصيانة' },
  financial_adjustment: { refType: 'financial_adjustment', owner: 'customer', side: 'debit', affectsTreasury: false, labelAr: 'تسوية مالية', descriptionAr: 'تسوية مالية يدوية' },
  partner_balance_adjustment: { refType: 'partner_balance_adjustment', owner: 'customer', side: 'debit', affectsTreasury: false, labelAr: 'تسوية رصيد', descriptionAr: 'تعديل يدوي على رصيد الشريك' },
  customer_adjustment_increase: { refType: 'customer_adjustment_increase', owner: 'customer', side: 'debit', affectsTreasury: false, labelAr: 'زيادة مديونية عميل', descriptionAr: 'تحميل يدوي يزيد مديونية العميل' },
  customer_adjustment_decrease: { refType: 'customer_adjustment_decrease', owner: 'customer', side: 'credit', affectsTreasury: false, labelAr: 'تخفيض مديونية عميل', descriptionAr: 'تخفيض يدوي يقلل مديونية العميل' },
  purchase: { refType: 'purchase', owner: 'supplier', side: 'credit', affectsTreasury: false, labelAr: 'فاتورة شراء', descriptionAr: 'تحميل قيمة شراء على المورد' },
  purchase_charge: { refType: 'purchase_charge', owner: 'supplier', side: 'credit', affectsTreasury: false, labelAr: 'فاتورة شراء', descriptionAr: 'تحميل قيمة شراء على المورد' },
  purchase_payment: { refType: 'purchase_payment', owner: 'supplier', side: 'debit', affectsTreasury: true, labelAr: 'سداد مورد', descriptionAr: 'سداد للمورد يقلل المستحق عليه' },
  supplier_payment: { refType: 'supplier_payment', owner: 'supplier', side: 'debit', affectsTreasury: true, labelAr: 'سداد مورد', descriptionAr: 'سداد للمورد يقلل المستحق عليه' },
  supplier_return: { refType: 'supplier_return', owner: 'supplier', side: 'debit', affectsTreasury: true, labelAr: 'مرتجع شراء', descriptionAr: 'مرتجع شراء يقلل المستحق للمورد' },
  purchase_return_decrease: { refType: 'purchase_return_decrease', owner: 'supplier', side: 'debit', affectsTreasury: true, labelAr: 'مرتجع شراء', descriptionAr: 'مرتجع شراء يقلل المستحق للمورد' },
  supplier_adjustment_increase: { refType: 'supplier_adjustment_increase', owner: 'supplier', side: 'credit', affectsTreasury: false, labelAr: 'زيادة مستحق مورد', descriptionAr: 'زيادة يدوية في مستحق المورد' },
  supplier_adjustment_decrease: { refType: 'supplier_adjustment_decrease', owner: 'supplier', side: 'debit', affectsTreasury: false, labelAr: 'تخفيض مستحق مورد', descriptionAr: 'تخفيض يدوي في مستحق المورد' },
  unknown: { refType: 'unknown', owner: 'customer', side: 'debit', affectsTreasury: false, labelAr: 'حركة غير معروفة', descriptionAr: 'حركة غير معروفة' },
};

export function getFinanceRefDefinition(refType?: string | null): FinanceRefDefinition {
  const normalized = String(refType ?? '').trim() as FinanceRefType;
  return FINANCE_REF_REGISTRY[normalized] ?? FINANCE_REF_REGISTRY.unknown;
}

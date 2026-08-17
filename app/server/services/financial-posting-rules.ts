export type PostingMethod = 'cash' | 'wallet' | 'card' | 'credit';

export type PostingRuleKey =
  | 'sale_payment'
  | 'purchase_payment'
  | 'repair_payment'
  | 'expense'
  | 'customer_payment'
  | 'return_refund'
  | 'supplier_return_refund';

export type PostingFlow = 'inbound' | 'outbound';
export type TreasuryImpact = 'cashbox_in' | 'cashbox_out' | 'wallet_in' | 'wallet_out' | 'transfer_between_treasury_accounts' | 'cashbox_adjustment';
export type PartnerLedgerSide = 'customer' | 'supplier' | 'none';
export type ReversalMode = 'none' | 'counter_entry' | 'dedicated_reversal';

export type AccountingMapEntry = {
  key: string;
  entityTypes: string[];
  refTypes: string[];
  sourceDocumentType: string;
  treasuryImpact: TreasuryImpact[];
  partnerLedger: {
    side: PartnerLedgerSide;
    effect: 'settlement' | 'refund' | 'issue' | 'none';
  };
  reversal: {
    mode: ReversalMode;
    description: string;
    refTypes?: string[];
  };
};

export type FinancialPostingRule = {
  key: PostingRuleKey;
  entityType: string;
  flow: PostingFlow;
  labels: {
    ar: string;
    account: string;
  };
  byMethod: Partial<Record<Exclude<PostingMethod, 'credit'>, {
    refType: string;
    note?: string | ((args: { terminalId?: string | null }) => string);
  }>>;
  forceMethod?: Exclude<PostingMethod, 'credit'>;
  buildMetadata?: (input: { categoryId?: string | null }) => Record<string, unknown>;
};

const cardNote = (base: string) => ({ terminalId }: { terminalId?: string | null }) =>
  `${base}${terminalId ? ` عبر ${terminalId}` : ''}`;

export const FINANCIAL_POSTING_RULES: Record<PostingRuleKey, FinancialPostingRule> = {
  sale_payment: {
    key: 'sale_payment',
    entityType: 'sale_payment',
    flow: 'inbound',
    labels: { ar: 'تحصيل بيع', account: 'sales' },
    byMethod: {
      cash: { refType: 'sale', note: 'تحصيل نقدي من بيع' },
      card: { refType: 'sale-card', note: cardNote('تحصيل بطاقة') },
      wallet: { refType: 'sale', note: 'تحصيل بيع عبر محفظة' }
    }
  },
  purchase_payment: {
    key: 'purchase_payment',
    entityType: 'purchase_payment',
    flow: 'outbound',
    labels: { ar: 'سداد شراء', account: 'purchases' },
    byMethod: {
      cash: { refType: 'purchase_payment', note: 'سداد فاتورة شراء' },
      card: { refType: 'purchase_payment_card', note: 'سداد بطاقة لفاتورة شراء' },
      wallet: { refType: 'purchase_payment', note: 'سداد شراء عبر محفظة' }
    }
  },
  repair_payment: {
    key: 'repair_payment',
    entityType: 'repair_payment',
    flow: 'inbound',
    labels: { ar: 'تحصيل صيانة', account: 'repairs' },
    byMethod: {
      cash: { refType: 'repair_payment', note: 'تحصيل نقدي من صيانة' },
      card: { refType: 'repair-card', note: cardNote('تحصيل صيانة بطاقة') },
      wallet: { refType: 'repair_payment', note: 'تحصيل صيانة عبر محفظة' }
    }
  },
  expense: {
    key: 'expense',
    entityType: 'expense',
    flow: 'outbound',
    labels: { ar: 'مصروف', account: 'expenses' },
    forceMethod: 'cash',
    byMethod: {
      cash: { refType: 'expense', note: 'صرف مصروف' }
    },
    buildMetadata: ({ categoryId }) => ({ categoryId: categoryId ?? null })
  },
  customer_payment: {
    key: 'customer_payment',
    entityType: 'customer_payment',
    flow: 'inbound',
    labels: { ar: 'سداد عميل', account: 'customers' },
    byMethod: {
      cash: { refType: 'customer_payment', note: 'سداد عميل' },
      card: { refType: 'customer_payment_card', note: cardNote('سداد عميل عبر ماكينة') },
      wallet: { refType: 'customer_payment', note: 'سداد عميل عبر محفظة' }
    }
  },
  return_refund: {
    key: 'return_refund',
    entityType: 'return',
    flow: 'outbound',
    labels: { ar: 'مرتجع بيع', account: 'returns' },
    byMethod: {
      cash: { refType: 'return', note: 'رد نقدي لمرتجع بيع' },
      card: { refType: 'return', note: 'رد مرتجع بيع عبر بطاقة' },
      wallet: { refType: 'return', note: 'رد مرتجع بيع إلى محفظة' }
    }
  },
  supplier_return_refund: {
    key: 'supplier_return_refund',
    entityType: 'supplier_return',
    flow: 'inbound',
    labels: { ar: 'مرتجع مورد', account: 'suppliers' },
    byMethod: {
      cash: { refType: 'supplier_return', note: 'تحصيل نقدي من مرتجع مورد' },
      card: { refType: 'supplier_return', note: 'تحصيل مرتجع مورد عبر بطاقة' },
      wallet: { refType: 'supplier_return', note: 'تحصيل مرتجع مورد عبر محفظة' }
    }
  }
};

export const ACCOUNTING_POSTING_MAP: AccountingMapEntry[] = [

  {
    key: 'financial_adjustment_cashbox',
    entityTypes: ['financial_adjustment'],
    refTypes: ['financial_adjustment'],
    sourceDocumentType: 'financial_adjustment',
    treasuryImpact: ['cashbox_in', 'cashbox_out'],
    partnerLedger: { side: 'none', effect: 'none' },
    reversal: { mode: 'counter_entry', description: 'يعالج عبر قيد تصحيحي مقابل على نفس الحساب' }
  },
  {
    key: 'financial_adjustment_wallet',
    entityTypes: ['financial_adjustment'],
    refTypes: ['financial_adjustment'],
    sourceDocumentType: 'financial_adjustment',
    treasuryImpact: ['wallet_in', 'wallet_out'],
    partnerLedger: { side: 'none', effect: 'none' },
    reversal: { mode: 'counter_entry', description: 'يعالج عبر قيد تصحيحي مقابل على نفس المحفظة' }
  },
  {
    key: 'partner_balance_adjustment',
    entityTypes: ['partner_balance_adjustment'],
    refTypes: ['partner_balance_adjustment'],
    sourceDocumentType: 'partner_balance_adjustment',
    treasuryImpact: [],
    partnerLedger: { side: 'none', effect: 'issue' },
    reversal: { mode: 'counter_entry', description: 'يعالج عبر قيد عميل/مورد معاكس' }
  },
  {
    key: 'sale_payment',
    entityTypes: ['sale_payment'],
    refTypes: ['sale', 'sale-card'],
    sourceDocumentType: 'sale_payment',
    treasuryImpact: ['cashbox_in', 'wallet_in'],
    partnerLedger: { side: 'customer', effect: 'settlement' },
    reversal: { mode: 'counter_entry', description: 'يعالج عبر مرتجع البيع أو تسوية عكسية عند الحاجة' }
  },
  {
    key: 'purchase_payment',
    entityTypes: ['purchase_payment'],
    refTypes: ['purchase_payment', 'purchase_payment_card'],
    sourceDocumentType: 'purchase_payment',
    treasuryImpact: ['cashbox_out', 'wallet_out'],
    partnerLedger: { side: 'supplier', effect: 'settlement' },
    reversal: { mode: 'counter_entry', description: 'يعالج عبر مرتجع مورد أو قيد عكسي على المورد' }
  },
  {
    key: 'repair_payment',
    entityTypes: ['repair_payment'],
    refTypes: ['repair_payment', 'repair-card'],
    sourceDocumentType: 'repair_payment',
    treasuryImpact: ['cashbox_in', 'wallet_in'],
    partnerLedger: { side: 'none', effect: 'none' },
    reversal: { mode: 'counter_entry', description: 'يعالج عبر تسوية صيانة عكسية أو رد مقابل' }
  },
  {
    key: 'expense',
    entityTypes: ['expense'],
    refTypes: ['expense'],
    sourceDocumentType: 'expense',
    treasuryImpact: ['cashbox_out'],
    partnerLedger: { side: 'none', effect: 'none' },
    reversal: { mode: 'counter_entry', description: 'يعالج عبر قيد عكسي لمصروف مصحح' }
  },
  {
    key: 'customer_payment',
    entityTypes: ['customer_payment'],
    refTypes: ['customer_payment', 'customer_payment_card'],
    sourceDocumentType: 'customer_payment',
    treasuryImpact: ['cashbox_in', 'wallet_in'],
    partnerLedger: { side: 'customer', effect: 'settlement' },
    reversal: { mode: 'counter_entry', description: 'يعالج عبر سداد عكسي أو تسوية مدينة على العميل' }
  },
  {
    key: 'return_refund',
    entityTypes: ['return'],
    refTypes: ['return'],
    sourceDocumentType: 'sale_return',
    treasuryImpact: ['cashbox_out', 'wallet_out'],
    partnerLedger: { side: 'customer', effect: 'refund' },
    reversal: { mode: 'counter_entry', description: 'يعاكسه إلغاء مرتجع أو إعادة بيع مصححة' }
  },
  {
    key: 'supplier_return_refund',
    entityTypes: ['supplier_return'],
    refTypes: ['supplier_return'],
    sourceDocumentType: 'supplier_return',
    treasuryImpact: ['cashbox_in', 'wallet_in'],
    partnerLedger: { side: 'supplier', effect: 'refund' },
    reversal: { mode: 'counter_entry', description: 'يعاكسه إلغاء مرتجع مورد أو قيد شراء تصحيحي' }
  },
  {
    key: 'service_machine_sale',
    entityTypes: ['service_machine_transaction'],
    refTypes: ['service_machine_sale'],
    sourceDocumentType: 'service_machine_transaction',
    treasuryImpact: ['cashbox_in', 'cashbox_out'],
    partnerLedger: { side: 'none', effect: 'none' },
    reversal: { mode: 'counter_entry', description: 'يعالج بعكس حركة بيع خدمة من نفس الماكينة' }
  },
  {
    key: 'service_machine_topup',
    entityTypes: ['service_machine_transaction'],
    refTypes: ['service_machine_topup'],
    sourceDocumentType: 'service_machine_transaction',
    treasuryImpact: ['cashbox_in', 'cashbox_out'],
    partnerLedger: { side: 'none', effect: 'none' },
    reversal: { mode: 'counter_entry', description: 'يعالج بعكس شحن الماكينة على نفس الخزنة' }
  },
  {
    key: 'service_machine_settlement',
    entityTypes: ['service_machine_settlement'],
    refTypes: ['service_machine_settlement'],
    sourceDocumentType: 'service_machine_settlement',
    treasuryImpact: ['cashbox_in', 'cashbox_out'],
    partnerLedger: { side: 'none', effect: 'none' },
    reversal: { mode: 'counter_entry', description: 'يعالج بعكس تسوية مندوب الماكينة على نفس الخزنة' }
  },
  {
    key: 'service_machine_reconciliation',
    entityTypes: ['service_machine_reconciliation'],
    refTypes: ['service_machine_reconciliation'],
    sourceDocumentType: 'service_machine_reconciliation',
    treasuryImpact: ['cashbox_adjustment'],
    partnerLedger: { side: 'none', effect: 'none' },
    reversal: { mode: 'counter_entry', description: 'تسوية ماكينة خدمات معتمدة؛ الزيادة تقيد كإيراد والعجز كمصروف بدون تحريك خزنة نقدية' }
  },
  {
    key: 'seed_opening_balance',
    entityTypes: ['seed_opening_balance'],
    refTypes: ['seed_opening_balance'],
    sourceDocumentType: 'seed_opening_balance',
    treasuryImpact: ['cashbox_in', 'wallet_in'],
    partnerLedger: { side: 'none', effect: 'none' },
    reversal: { mode: 'none', description: 'قيد تهيئة افتتاحي لا يعكس إلا بإعادة تهيئة البيانات' }
  },
  {
    key: 'cashbox_transfer',
    entityTypes: ['cashbox_transfer'],
    refTypes: ['cashbox_transfer'],
    sourceDocumentType: 'cashbox_transfer',
    treasuryImpact: ['transfer_between_treasury_accounts'],
    partnerLedger: { side: 'none', effect: 'none' },
    reversal: { mode: 'counter_entry', description: 'تحويل مباشر بين خزنتين؛ يعالج بتحويل عكسي بنفس المرجع التشغيلي' }
  },
  {
    key: 'cashbox_transfer_cashbox_leg',
    entityTypes: ['cashbox_transaction'],
    refTypes: ['cashbox_transfer'],
    sourceDocumentType: 'cashbox_transfer',
    treasuryImpact: ['cashbox_in', 'cashbox_out'],
    partnerLedger: { side: 'none', effect: 'none' },
    reversal: { mode: 'counter_entry', description: 'يمثل رجل الخزنة في تحويل بين الخزن داخل سجل cashbox_transactions' }
  },
  {
    key: 'cashbox_reconciliation',
    entityTypes: ['cashbox_reconciliation'],
    refTypes: ['cashbox_reconciliation'],
    sourceDocumentType: 'cashbox_reconciliation',
    treasuryImpact: ['cashbox_adjustment'],
    partnerLedger: { side: 'none', effect: 'none' },
    reversal: { mode: 'counter_entry', description: 'تسوية نقدية مثبتة بقيد Journal؛ الزيادة تقيد كإيراد آخر والعجز كمصروف عجز' }
  },
  {
    key: 'cashbox_reconciliation_cashbox_leg',
    entityTypes: ['cashbox_transaction'],
    refTypes: ['cashbox_reconciliation'],
    sourceDocumentType: 'cashbox_reconciliation',
    treasuryImpact: ['cashbox_in', 'cashbox_out'],
    partnerLedger: { side: 'none', effect: 'none' },
    reversal: { mode: 'counter_entry', description: 'يمثل أثر التسوية على سجل حركة الخزنة فقط ولا يسمح بتعديل صامت للرصيد' }
  },
  {
    key: 'main_cashbox_transfer',
    entityTypes: ['main_cashbox_transfer'],
    refTypes: ['main_cashbox_transfer'],
    sourceDocumentType: 'main_cashbox_transfer',
    treasuryImpact: ['transfer_between_treasury_accounts'],
    partnerLedger: { side: 'none', effect: 'none' },
    reversal: { mode: 'counter_entry', description: 'يعالج بتحويل مقابل من الخزنة الرئيسية أو تسوية عكسية' }
  },
  {
    key: 'main_cashbox_transfer_cashbox_leg',
    entityTypes: ['cashbox_transaction'],
    refTypes: ['main_cashbox_transfer'],
    sourceDocumentType: 'main_cashbox_transfer',
    treasuryImpact: ['cashbox_out'],
    partnerLedger: { side: 'none', effect: 'none' },
    reversal: { mode: 'counter_entry', description: 'يمثل رجل الخزنة الفرعية في تحويل الخزنة الرئيسية' }
  },
  {
    key: 'wallet_transfer',
    entityTypes: ['wallet_transfer'],
    refTypes: ['wallet_cash_transfer'],
    sourceDocumentType: 'wallet_transfer',
    treasuryImpact: ['transfer_between_treasury_accounts'],
    partnerLedger: { side: 'none', effect: 'none' },
    reversal: { mode: 'dedicated_reversal', description: 'له عملية عكس مخصصة', refTypes: ['wallet_cash_transfer_reversal'] }
  },
  {
    key: 'wallet_transfer_wallet_leg',
    entityTypes: ['wallet_transaction'],
    refTypes: ['wallet_transfer'],
    sourceDocumentType: 'wallet_transfer',
    treasuryImpact: ['wallet_out'],
    partnerLedger: { side: 'none', effect: 'none' },
    reversal: { mode: 'dedicated_reversal', description: 'يمثل رجل المحفظة في تحويل بين المحافظ أو السحب النقدي' }
  },
  {
    key: 'wallet_transfer_reversal',
    entityTypes: ['wallet_transfer_reversal'],
    refTypes: ['wallet_cash_transfer_reversal'],
    sourceDocumentType: 'wallet_transfer_reversal',
    treasuryImpact: ['transfer_between_treasury_accounts'],
    partnerLedger: { side: 'none', effect: 'none' },
    reversal: { mode: 'none', description: 'هو نفسه قيد العكس النهائي' }
  }
];

export function getAccountingMapEntry(key: string) {
  return ACCOUNTING_POSTING_MAP.find((entry) => entry.key === key) ?? null;
}

export function hasAccountingMapEntry(entityType: string, refType: string) {
  return ACCOUNTING_POSTING_MAP.some((entry) =>
    entry.entityTypes.includes(entityType) && entry.refTypes.includes(refType)
  );
}

export function assertAccountingMapEntry(entityType: string, refType: string) {
  if (!hasAccountingMapEntry(entityType, refType)) {
    throw new Error(`الحركة المالية ${entityType}:${refType} غير معرفة داخل accounting map`);
  }
  return true;
}

export function resolvePostingRule(key: PostingRuleKey, method: PostingMethod, extra: { terminalId?: string | null; categoryId?: string | null } = {}) {
  const rule = FINANCIAL_POSTING_RULES[key];
  const effectiveMethod = rule.forceMethod ?? method;
  if (effectiveMethod === 'credit') return null;
  const methodConfig = rule.byMethod[effectiveMethod];
  if (!methodConfig) throw new Error(`لا توجد قاعدة ترحيل معرفة لـ ${key} عبر ${effectiveMethod}`);
  const note = typeof methodConfig.note === 'function' ? methodConfig.note({ terminalId: extra.terminalId ?? null }) : methodConfig.note;
  return {
    rule,
    accountingMap: getAccountingMapEntry(key),
    effectiveMethod,
    refType: methodConfig.refType,
    note,
    metadata: rule.buildMetadata ? rule.buildMetadata({ categoryId: extra.categoryId ?? null }) : {}
  };
}

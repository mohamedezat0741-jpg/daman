import { db } from '../../db/database.js';
import type {
  FinancialConsistencyBucketDetail,
  FinancialConsistencyIssue
} from '../../../shared/types/ipc.js';
import { buildConsistencyBucket, roundMoney, buildReportDateFilter, type DateRangeFilter } from './shared.js';
import { getAccountingMapSnapshot, getCoveredLegacyTreasuryBalances, getLedgerCoverageSnapshot, getLedgerTreasuryBalances, getLegacyOperationalLedgerTotals, getLedgerOperationalTotals, getOperationalLedgerCoverageSnapshot, getLegacyPartnerLedgerTotals, getActualPartnerLedgerTotals, getPartnerLedgerCoverageSnapshot, getFinancialControlSnapshot } from './ledger-overview.js';

type FinancialMismatchRow = {
  id: string;
  name: string;
  storedBalance: number;
  ledgerBalance: number;
  lastLedgerAt: string;
};

type CustomerPaymentMismatchRow = {
  referenceId: string;
  customerName: string;
  ledgerAmount: number;
  movementAmount: number;
  createdAt: string;
};

type PurchasePaymentMismatchRow = {
  referenceId: string;
  supplierName: string;
  createdAt: string;
  paymentAmount: number;
  matchedAmount: number;
};


type PaymentMethodTotals = {
  cash: number;
  card: number;
  wallet: number;
  credit: number;
};

type RefundMethodTotals = {
  cash: number;
  card: number;
  wallet: number;
};

type DirectionalTotals = {
  inAmount: number;
  outAmount: number;
  inNetAmount: number;
  outNetAmount: number;
};

function emptyPaymentMethodTotals(): PaymentMethodTotals {
  return { cash: 0, card: 0, wallet: 0, credit: 0 };
}

function emptyRefundMethodTotals(): RefundMethodTotals {
  return { cash: 0, card: 0, wallet: 0 };
}

function emptyDirectionalTotals(): DirectionalTotals {
  return { inAmount: 0, outAmount: 0, inNetAmount: 0, outNetAmount: 0 };
}

function getPaymentMethodTotals(tableName: 'sale_payments' | 'repair_payments' | 'purchase_payments', filters: DateRangeFilter = {}): PaymentMethodTotals {
  if (tableName === 'sale_payments') {
    const salesDateFilter = buildReportDateFilter({ reportName: 'financial_consistency', tableName: 'sales', alias: 's', filters });
    const rows = db.prepare(`
      SELECT sp.method as method,
             COALESCE(SUM(sp.amount), 0) as total
      FROM sale_payments sp
      JOIN sales s ON s.id = sp.sale_id
      WHERE s.status = 'posted'${salesDateFilter.clause}
      GROUP BY sp.method
    `).all(...salesDateFilter.params) as Array<{ method: string; total: number }>;
    const totals = emptyPaymentMethodTotals();
    for (const row of rows) {
      const method = String(row.method ?? '') as keyof PaymentMethodTotals;
      if (method in totals) totals[method] = Number(row.total ?? 0);
    }
    return totals;
  }

  const dateFilter = buildReportDateFilter({ reportName: 'financial_consistency', tableName, filters });
  const rows = db.prepare(`
    SELECT method,
           COALESCE(SUM(amount), 0) as total
    FROM ${tableName}
    WHERE 1 = 1${dateFilter.clause}
    GROUP BY method
  `).all(...dateFilter.params) as Array<{ method: string; total: number }>;
  const totals = emptyPaymentMethodTotals();
  for (const row of rows) {
    const method = String(row.method ?? '') as keyof PaymentMethodTotals;
    if (method in totals) totals[method] = Number(row.total ?? 0);
  }
  return totals;
}

function getRefundMethodTotals(tableName: 'returns' | 'supplier_returns', columnName: 'refund_method', filters: DateRangeFilter = {}): RefundMethodTotals {
  const dateFilter = buildReportDateFilter({ reportName: 'financial_consistency', tableName, filters });
  const rows = db.prepare(`
    SELECT ${columnName} as method,
           COALESCE(SUM(total), 0) as total
    FROM ${tableName}
    WHERE 1 = 1${dateFilter.clause}
    GROUP BY ${columnName}
  `).all(...dateFilter.params) as Array<{ method: string; total: number }>;
  const totals = emptyRefundMethodTotals();
  for (const row of rows) {
    const method = String(row.method ?? '') as keyof RefundMethodTotals;
    if (method in totals) totals[method] = Number(row.total ?? 0);
  }
  return totals;
}

function getCashboxRefTotals(filters: DateRangeFilter = {}): Record<string, DirectionalTotals> {
  const dateFilter = buildReportDateFilter({ reportName: 'financial_consistency', tableName: 'cashbox_transactions', filters });
  const rows = db.prepare(`
    SELECT ref_type as refType,
           COALESCE(SUM(CASE WHEN direction = 'in' THEN amount ELSE 0 END), 0) as inAmount,
           COALESCE(SUM(CASE WHEN direction = 'out' THEN amount ELSE 0 END), 0) as outAmount
    FROM cashbox_transactions
    WHERE 1 = 1${dateFilter.clause}
    GROUP BY ref_type
  `).all(...dateFilter.params) as Array<{ refType: string; inAmount: number; outAmount: number }>;
  const totals: Record<string, DirectionalTotals> = {};
  for (const row of rows) {
    totals[String(row.refType ?? '')] = {
      inAmount: Number(row.inAmount ?? 0),
      outAmount: Number(row.outAmount ?? 0),
      inNetAmount: 0,
      outNetAmount: 0
    };
  }
  return totals;
}

function getWalletRefTotals(filters: DateRangeFilter = {}): Record<string, DirectionalTotals> {
  const dateFilter = buildReportDateFilter({ reportName: 'financial_consistency', tableName: 'wallet_transactions', filters });
  const rows = db.prepare(`
    SELECT ref_type as refType,
           COALESCE(SUM(CASE WHEN direction = 'in' THEN net_amount ELSE 0 END), 0) as inNetAmount,
           COALESCE(SUM(CASE WHEN direction = 'out' THEN net_amount ELSE 0 END), 0) as outNetAmount
    FROM wallet_transactions
    WHERE 1 = 1${dateFilter.clause}
    GROUP BY ref_type
  `).all(...dateFilter.params) as Array<{ refType: string; inNetAmount: number; outNetAmount: number }>;
  const totals: Record<string, DirectionalTotals> = {};
  for (const row of rows) {
    totals[String(row.refType ?? '')] = {
      inAmount: 0,
      outAmount: 0,
      inNetAmount: Number(row.inNetAmount ?? 0),
      outNetAmount: Number(row.outNetAmount ?? 0)
    };
  }
  return totals;
}

function getDirectionalTotalsValue(map: Record<string, DirectionalTotals>, refType: string): DirectionalTotals {
  return map[refType] ?? emptyDirectionalTotals();
}

export function buildFinancialConsistencyReview(filters: DateRangeFilter = {}) {
  const salePaymentTotals = getPaymentMethodTotals('sale_payments', filters);
  const repairPaymentTotals = getPaymentMethodTotals('repair_payments', filters);
  const purchasePaymentTotals = getPaymentMethodTotals('purchase_payments', filters);
  const salesReturnTotals = getRefundMethodTotals('returns', 'refund_method', filters);
  const supplierReturnTotals = getRefundMethodTotals('supplier_returns', 'refund_method', filters);
  const cashboxRefTotals = getCashboxRefTotals(filters);
  const walletRefTotals = getWalletRefTotals(filters);

  const cashboxExpectedParts = [
    { label: 'مبيعات نقدي', amount: salePaymentTotals.cash },
    { label: 'مبيعات بطاقة', amount: salePaymentTotals.card },
    { label: 'تحصيل صيانة نقدي', amount: repairPaymentTotals.cash },
    { label: 'تحصيل صيانة بطاقة', amount: repairPaymentTotals.card },
    { label: 'سداد عملاء نقدي', amount: getDirectionalTotalsValue(cashboxRefTotals, 'customer_payment').inAmount },
    { label: 'سداد عملاء بطاقة', amount: getDirectionalTotalsValue(cashboxRefTotals, 'customer_payment_card').inAmount },
    { label: 'مدفوعات شراء نقدي', amount: -purchasePaymentTotals.cash },
    { label: 'مدفوعات شراء بطاقة', amount: -purchasePaymentTotals.card },
    { label: 'مرتجعات بيع نقدية', amount: -salesReturnTotals.cash },
    { label: 'مرتجعات بيع بطاقة', amount: -salesReturnTotals.card },
    { label: 'تحصيل مرتجع مورد نقدي', amount: supplierReturnTotals.cash },
    { label: 'تحصيل مرتجع مورد بطاقة', amount: supplierReturnTotals.card },
    {
      label: 'تحويلات المحافظ نقدًا',
      amount: roundMoney(
        getDirectionalTotalsValue(cashboxRefTotals, 'wallet_cash_transfer').inAmount
        - getDirectionalTotalsValue(cashboxRefTotals, 'wallet_cash_transfer').outAmount
        + getDirectionalTotalsValue(cashboxRefTotals, 'wallet_cash_transfer_reversal').inAmount
        - getDirectionalTotalsValue(cashboxRefTotals, 'wallet_cash_transfer_reversal').outAmount
      )
    },
    {
      label: 'حركة ماكينة الخدمات',
      amount: roundMoney(
        getDirectionalTotalsValue(cashboxRefTotals, 'service_machine_sale').inAmount
        - getDirectionalTotalsValue(cashboxRefTotals, 'service_machine_sale').outAmount
        + getDirectionalTotalsValue(cashboxRefTotals, 'service_machine_topup').inAmount
        - getDirectionalTotalsValue(cashboxRefTotals, 'service_machine_topup').outAmount
      )
    },
    {
      label: 'سداد مندوب الماكينة',
      amount: roundMoney(
        getDirectionalTotalsValue(cashboxRefTotals, 'service_machine_settlement').inAmount
        - getDirectionalTotalsValue(cashboxRefTotals, 'service_machine_settlement').outAmount
      )
    },
    { label: 'مصروفات', amount: -Number((() => {
      const dateFilter = buildReportDateFilter({ reportName: 'financial_consistency', tableName: 'expenses', filters });
      return db.prepare(`SELECT COALESCE(SUM(amount), 0) as total FROM expenses WHERE 1 = 1${dateFilter.clause}`).get(...dateFilter.params) as { total: number };
    })().total ?? 0) },
    { label: 'تحويل للخزنة الرئيسية', amount: -getDirectionalTotalsValue(cashboxRefTotals, 'main_cashbox_transfer').outAmount },
    { label: 'تسويات الخزنة', amount: roundMoney(
        getDirectionalTotalsValue(cashboxRefTotals, 'financial_adjustment').inAmount
        - getDirectionalTotalsValue(cashboxRefTotals, 'financial_adjustment').outAmount
      ) }
  ];
  const cashboxActualParts = [
    { label: 'رصيد دفتر الخزن', amount: (() => {
      const dateFilter = buildReportDateFilter({ reportName: 'financial_consistency', tableName: 'cashbox_transactions', filters });
      return Number((db.prepare(`SELECT COALESCE(SUM(CASE direction WHEN 'in' THEN amount ELSE -amount END), 0) as total FROM cashbox_transactions WHERE cashbox_id NOT IN (SELECT id FROM cashboxes WHERE cashbox_kind = 'main')${dateFilter.clause}`).get(...dateFilter.params) as { total: number }).total ?? 0);
    })() }
  ];

  const walletExpectedParts = [
    { label: 'أرصدة افتتاحية للمحافظ', amount: getDirectionalTotalsValue(walletRefTotals, 'seed_opening_balance').inNetAmount },
    { label: 'مبيعات عبر المحافظ', amount: salePaymentTotals.wallet },
    { label: 'تحصيل صيانة عبر المحافظ', amount: repairPaymentTotals.wallet },
    { label: 'سداد عملاء عبر المحافظ', amount: getDirectionalTotalsValue(walletRefTotals, 'customer_payment').inNetAmount },
    { label: 'مدفوعات شراء عبر المحافظ', amount: -purchasePaymentTotals.wallet },
    { label: 'مرتجعات بيع للمحافظ', amount: -salesReturnTotals.wallet },
    { label: 'تحصيل مرتجع مورد عبر المحافظ', amount: supplierReturnTotals.wallet },
    { label: 'تحويلات نقدية للمحافظ', amount: roundMoney(getDirectionalTotalsValue(walletRefTotals, 'wallet_cash_transfer').inNetAmount - getDirectionalTotalsValue(walletRefTotals, 'wallet_cash_transfer').outNetAmount) },
    { label: 'أثر تحويلات المحافظ', amount: roundMoney(getDirectionalTotalsValue(walletRefTotals, 'wallet_transfer').inNetAmount - getDirectionalTotalsValue(walletRefTotals, 'wallet_transfer').outNetAmount) },
    { label: 'تسويات المحفظة', amount: roundMoney(getDirectionalTotalsValue(walletRefTotals, 'financial_adjustment').inNetAmount - getDirectionalTotalsValue(walletRefTotals, 'financial_adjustment').outNetAmount) }
  ];
  const walletActualParts = [
    { label: 'رصيد دفتر المحافظ', amount: (() => {
      const dateFilter = buildReportDateFilter({ reportName: 'financial_consistency', tableName: 'wallet_transactions', filters });
      return Number((db.prepare(`SELECT COALESCE(SUM(CASE direction WHEN 'in' THEN net_amount ELSE -net_amount END), 0) as total FROM wallet_transactions WHERE 1 = 1${dateFilter.clause}`).get(...dateFilter.params) as { total: number }).total ?? 0);
    })() }
  ];

  const customerExpectedParts = [
    { label: 'دفتر العملاء', amount: (() => {
      const dateFilter = buildReportDateFilter({ reportName: 'financial_consistency', tableName: 'customer_ledgers', filters });
      return Number((db.prepare(`SELECT COALESCE(SUM(CASE WHEN entry_type = 'debit' THEN amount ELSE -amount END), 0) as total FROM customer_ledgers WHERE 1 = 1${dateFilter.clause}`).get(...dateFilter.params) as { total: number }).total ?? 0);
    })() }
  ];
  const customerActualParts = [
    { label: 'أرصدة بطاقات العملاء', amount: Number((db.prepare(`SELECT COALESCE(SUM(balance), 0) as total FROM customers`).get() as { total: number }).total ?? 0) }
  ];

  const supplierExpectedParts = [
    { label: 'دفتر الموردين', amount: (() => {
      const dateFilter = buildReportDateFilter({ reportName: 'financial_consistency', tableName: 'supplier_ledgers', filters });
      return Number((db.prepare(`SELECT COALESCE(SUM(CASE WHEN entry_type = 'credit' THEN amount ELSE -amount END), 0) as total FROM supplier_ledgers WHERE 1 = 1${dateFilter.clause}`).get(...dateFilter.params) as { total: number }).total ?? 0);
    })() }
  ];
  const supplierActualParts = [
    { label: 'أرصدة بطاقات الموردين', amount: Number((db.prepare(`SELECT COALESCE(SUM(balance), 0) as total FROM suppliers`).get() as { total: number }).total ?? 0) }
  ];

  const mainCashboxExpectedParts = [
    { label: 'تحويلات داخلة من الخزن', amount: getDirectionalTotalsValue(cashboxRefTotals, 'main_cashbox_transfer').outAmount }
  ];
  const mainCashboxActualParts = [
    { label: 'رصيد دفتر الخزنة الرئيسية', amount: (() => {
      const dateFilter = buildReportDateFilter({ reportName: 'financial_consistency', tableName: 'main_cashbox_transactions', filters });
      return Number((db.prepare(`SELECT COALESCE(SUM(CASE direction WHEN 'in' THEN amount ELSE -amount END), 0) as total FROM main_cashbox_transactions WHERE 1 = 1${dateFilter.clause}`).get(...dateFilter.params) as { total: number }).total ?? 0);
    })() }
  ];

  const legacyTreasuryBalances = getCoveredLegacyTreasuryBalances();
  const ledgerTreasuryBalances = getLedgerTreasuryBalances();
  const ledgerCoverage = getLedgerCoverageSnapshot();
  const legacyOperationalTotals = getLegacyOperationalLedgerTotals();
  const ledgerOperationalTotals = getLedgerOperationalTotals();
  const operationalLedgerCoverage = getOperationalLedgerCoverageSnapshot();
  const legacyPartnerTotals = getLegacyPartnerLedgerTotals();
  const actualPartnerTotals = getActualPartnerLedgerTotals();
  const partnerLedgerCoverage = getPartnerLedgerCoverageSnapshot();
  const accountingMapSnapshot = getAccountingMapSnapshot();
  const financialControlSnapshot = getFinancialControlSnapshot();

  const bucketDefs = [
    { key: 'cashbox', label: 'الخزن', expectedParts: cashboxExpectedParts, actualParts: cashboxActualParts },
    { key: 'wallets', label: 'المحافظ', expectedParts: walletExpectedParts, actualParts: walletActualParts },
    { key: 'customers', label: 'أرصدة العملاء', expectedParts: customerExpectedParts, actualParts: customerActualParts },
    { key: 'suppliers', label: 'أرصدة الموردين', expectedParts: supplierExpectedParts, actualParts: supplierActualParts },
    { key: 'main_cashbox', label: 'الخزنة الرئيسية', expectedParts: mainCashboxExpectedParts, actualParts: mainCashboxActualParts },
    {
      key: 'cashbox_ledger_sync',
      label: 'اتساق الخزن مع الدفتر المركزي',
      expectedParts: [{ label: 'إجمالي دفتر الخزن', amount: legacyTreasuryBalances.cashboxBalanceTotal }],
      actualParts: [{ label: 'إجمالي الخزن بالدفتر المركزي', amount: ledgerTreasuryBalances.cashboxBalanceTotal }]
    },
    {
      key: 'wallet_ledger_sync',
      label: 'اتساق المحافظ مع الدفتر المركزي',
      expectedParts: [{ label: 'إجمالي دفتر المحافظ', amount: legacyTreasuryBalances.walletBalanceTotal }],
      actualParts: [{ label: 'إجمالي المحافظ بالدفتر المركزي', amount: ledgerTreasuryBalances.walletBalanceTotal }]
    },
    {
      key: 'main_cashbox_ledger_sync',
      label: 'اتساق الخزنة الرئيسية مع الدفتر المركزي',
      expectedParts: [{ label: 'إجمالي دفتر الخزنة الرئيسية', amount: legacyTreasuryBalances.mainCashboxBalanceTotal }],
      actualParts: [{ label: 'إجمالي الخزنة الرئيسية بالدفتر المركزي', amount: ledgerTreasuryBalances.mainCashboxBalanceTotal }]
    },
    {
      key: 'accounting_map_coverage',
      label: 'تغطية خريطة القيود المالية',
      expectedParts: [{ label: 'قيود يجب أن تكون معرّفة', amount: 0 }],
      actualParts: [{ label: 'قيود غير معرّفة في الخريطة', amount: accountingMapSnapshot.unmappedEntryCount }]
    },

    {
      key: 'sale_payments_ledger_sync',
      label: 'اتساق تحصيلات البيع مع الدفتر المركزي',
      expectedParts: [
        { label: 'مبيعات نقدي', amount: legacyOperationalTotals.saleCashTotal },
        { label: 'مبيعات بطاقة', amount: legacyOperationalTotals.saleCardTotal },
        { label: 'مبيعات محافظ', amount: legacyOperationalTotals.saleWalletTotal }
      ],
      actualParts: [
        { label: 'دفتر البيع نقدي', amount: ledgerOperationalTotals.saleCashTotal },
        { label: 'دفتر البيع بطاقة', amount: ledgerOperationalTotals.saleCardTotal },
        { label: 'دفتر البيع محافظ', amount: ledgerOperationalTotals.saleWalletTotal }
      ]
    },
    {
      key: 'repair_payments_ledger_sync',
      label: 'اتساق تحصيلات الصيانة مع الدفتر المركزي',
      expectedParts: [
        { label: 'صيانة نقدي', amount: legacyOperationalTotals.repairCashTotal },
        { label: 'صيانة بطاقة', amount: legacyOperationalTotals.repairCardTotal },
        { label: 'صيانة محافظ', amount: legacyOperationalTotals.repairWalletTotal }
      ],
      actualParts: [
        { label: 'دفتر الصيانة نقدي', amount: ledgerOperationalTotals.repairCashTotal },
        { label: 'دفتر الصيانة بطاقة', amount: ledgerOperationalTotals.repairCardTotal },
        { label: 'دفتر الصيانة محافظ', amount: ledgerOperationalTotals.repairWalletTotal }
      ]
    },
    {
      key: 'purchase_payments_ledger_sync',
      label: 'اتساق مدفوعات الشراء مع الدفتر المركزي',
      expectedParts: [
        { label: 'شراء نقدي', amount: legacyOperationalTotals.purchaseCashTotal },
        { label: 'شراء بطاقة', amount: legacyOperationalTotals.purchaseCardTotal },
        { label: 'شراء محافظ', amount: legacyOperationalTotals.purchaseWalletTotal }
      ],
      actualParts: [
        { label: 'دفتر الشراء نقدي', amount: ledgerOperationalTotals.purchaseCashTotal },
        { label: 'دفتر الشراء بطاقة', amount: ledgerOperationalTotals.purchaseCardTotal },
        { label: 'دفتر الشراء محافظ', amount: ledgerOperationalTotals.purchaseWalletTotal }
      ]
    },
    {
      key: 'expenses_ledger_sync',
      label: 'اتساق المصروفات مع الدفتر المركزي',
      expectedParts: [{ label: 'إجمالي المصروفات', amount: legacyOperationalTotals.expenseTotal }],
      actualParts: [{ label: 'إجمالي المصروفات بالدفتر المركزي', amount: ledgerOperationalTotals.expenseTotal }]
    },
  ];

  const buckets = bucketDefs.map((bucket) => buildConsistencyBucket(
    bucket.label,
    bucket.expectedParts.reduce((sum, item) => sum + Number(item.amount ?? 0), 0),
    bucket.actualParts.reduce((sum, item) => sum + Number(item.amount ?? 0), 0)
  )).map((bucket, index) => ({ key: bucketDefs[index].key, ...bucket }));

  const bucketDetails: FinancialConsistencyBucketDetail[] = bucketDefs.flatMap((bucket) => [
    ...bucket.expectedParts.map((item) => ({ bucketKey: bucket.key, label: item.label, amount: roundMoney(item.amount), side: 'expected' as const })),
    ...bucket.actualParts.map((item) => ({ bucketKey: bucket.key, label: item.label, amount: roundMoney(item.amount), side: 'actual' as const }))
  ]);

  const issues: FinancialConsistencyIssue[] = [];
  const customerMismatches = db.prepare(`
    SELECT c.id, c.name, c.balance as storedBalance,
           COALESCE(SUM(CASE WHEN cl.entry_type = 'debit' THEN cl.amount ELSE -cl.amount END), 0) as ledgerBalance,
           MAX(cl.created_at) as lastLedgerAt
    FROM customers c
    LEFT JOIN customer_ledgers cl ON cl.customer_id = c.id
    GROUP BY c.id, c.name, c.balance
    HAVING ABS(COALESCE(SUM(CASE WHEN cl.entry_type = 'debit' THEN cl.amount ELSE -cl.amount END), 0) - c.balance) >= 0.01
    ORDER BY ABS(COALESCE(SUM(CASE WHEN cl.entry_type = 'debit' THEN cl.amount ELSE -cl.amount END), 0) - c.balance) DESC, c.name ASC
    LIMIT 150
  `).all() as FinancialMismatchRow[];
  for (const row of customerMismatches) {
    const expected = roundMoney(row.ledgerBalance ?? 0);
    const actual = roundMoney(row.storedBalance ?? 0);
    const difference = roundMoney(actual - expected);
    issues.push({
      id: `customer:${row.id}`,
      severity: Math.abs(difference) >= 50 ? 'high' : 'medium',
      domain: 'customers',
      title: 'رصيد عميل مخزن لا يطابق دفتره',
      referenceType: 'customer',
      referenceId: row.id,
      partyName: String(row.name ?? ''),
      expected,
      actual,
      difference,
      createdAt: row.lastLedgerAt ?? '',
      actionType: 'sync_customer_balance',
      actionLabel: 'مزامنة رصيد العميل من الدفتر',
      actionable: true
    });
  }

  const supplierMismatches = db.prepare(`
    SELECT s.id, s.name, s.balance as storedBalance,
           COALESCE(SUM(CASE WHEN sl.entry_type = 'credit' THEN sl.amount ELSE -sl.amount END), 0) as ledgerBalance,
           MAX(sl.created_at) as lastLedgerAt
    FROM suppliers s
    LEFT JOIN supplier_ledgers sl ON sl.supplier_id = s.id
    GROUP BY s.id, s.name, s.balance
    HAVING ABS(COALESCE(SUM(CASE WHEN sl.entry_type = 'credit' THEN sl.amount ELSE -sl.amount END), 0) - s.balance) >= 0.01
    ORDER BY ABS(COALESCE(SUM(CASE WHEN sl.entry_type = 'credit' THEN sl.amount ELSE -sl.amount END), 0) - s.balance) DESC, s.name ASC
    LIMIT 150
  `).all() as FinancialMismatchRow[];
  for (const row of supplierMismatches) {
    const expected = roundMoney(row.ledgerBalance ?? 0);
    const actual = roundMoney(row.storedBalance ?? 0);
    const difference = roundMoney(actual - expected);
    issues.push({
      id: `supplier:${row.id}`,
      severity: Math.abs(difference) >= 50 ? 'high' : 'medium',
      domain: 'suppliers',
      title: 'رصيد مورد مخزن لا يطابق دفتره',
      referenceType: 'supplier',
      referenceId: row.id,
      partyName: String(row.name ?? ''),
      expected,
      actual,
      difference,
      createdAt: row.lastLedgerAt ?? '',
      actionType: 'sync_supplier_balance',
      actionLabel: 'مزامنة رصيد المورد من الدفتر',
      actionable: true
    });
  }

  const customerPaymentMismatches = db.prepare(`
    WITH customer_payment_ledger AS (
      SELECT cl.ref_id as referenceId,
             MAX(c.name) as customerName,
             COALESCE(SUM(cl.amount), 0) as ledgerAmount,
             MAX(cl.created_at) as createdAt
      FROM customer_ledgers cl
      LEFT JOIN customers c ON c.id = cl.customer_id
      WHERE cl.ref_type = 'customer_payment' AND cl.entry_type = 'credit'
      GROUP BY cl.ref_id
    ),
    cashbox_movements AS (
      SELECT ref_id as referenceId,
             COALESCE(SUM(amount), 0) as amount
      FROM cashbox_transactions
      WHERE ref_type IN ('customer_payment', 'customer_payment_card') AND direction = 'in'
      GROUP BY ref_id
    ),
    wallet_movements AS (
      SELECT ref_id as referenceId,
             COALESCE(SUM(net_amount), 0) as amount
      FROM wallet_transactions
      WHERE ref_type = 'customer_payment' AND direction = 'in'
      GROUP BY ref_id
    )
    SELECT cpl.referenceId,
           cpl.customerName,
           cpl.ledgerAmount,
           COALESCE(cm.amount, 0) + COALESCE(wm.amount, 0) as movementAmount,
           cpl.createdAt
    FROM customer_payment_ledger cpl
    LEFT JOIN cashbox_movements cm ON cm.referenceId = cpl.referenceId
    LEFT JOIN wallet_movements wm ON wm.referenceId = cpl.referenceId
    WHERE ABS(cpl.ledgerAmount - (COALESCE(cm.amount, 0) + COALESCE(wm.amount, 0))) >= 0.01
    ORDER BY ABS(cpl.ledgerAmount - (COALESCE(cm.amount, 0) + COALESCE(wm.amount, 0))) DESC
    LIMIT 120
  `).all() as CustomerPaymentMismatchRow[];
  for (const row of customerPaymentMismatches) {
    const expected = roundMoney(row.ledgerAmount ?? 0);
    const actual = roundMoney(row.movementAmount ?? 0);
    issues.push({
      id: `customer-payment:${row.referenceId}`,
      severity: 'high',
      domain: 'customer_payments',
      title: 'سداد عميل غير متوازن بين الدفتر وقنوات التحصيل',
      referenceType: 'customer_payment',
      referenceId: row.referenceId,
      partyName: String(row.customerName ?? ''),
      expected,
      actual,
      difference: roundMoney(actual - expected),
      createdAt: row.createdAt ?? '',
      actionType: null,
      actionLabel: null,
      actionable: false
    });
  }

  const purchasePaymentMismatches = db.prepare(`
    WITH purchase_payment_base AS (
      SELECT pp.id as referenceId,
             pp.method,
             MAX(s.name) as supplierName,
             MAX(pp.created_at) as createdAt,
             COALESCE(SUM(pp.amount), 0) as paymentAmount
      FROM purchase_payments pp
      LEFT JOIN purchases p ON p.id = pp.purchase_id
      LEFT JOIN suppliers s ON s.id = p.supplier_id
      GROUP BY pp.id, pp.method
    ),
    supplier_ledger_totals AS (
      SELECT ref_id as referenceId,
             COALESCE(SUM(amount), 0) as ledgerAmount
      FROM supplier_ledgers
      WHERE ref_type = 'purchase_payment' AND entry_type = 'debit'
      GROUP BY ref_id
    ),
    cashbox_movements AS (
      SELECT ref_id as referenceId,
             COALESCE(SUM(amount), 0) as movementAmount
      FROM cashbox_transactions
      WHERE ref_type = 'purchase_payment' AND direction = 'out'
      GROUP BY ref_id
    ),
    wallet_movements AS (
      SELECT ref_id as referenceId,
             COALESCE(SUM(net_amount), 0) as movementAmount
      FROM wallet_transactions
      WHERE ref_type = 'purchase_payment' AND direction = 'out'
      GROUP BY ref_id
    )
    SELECT ppb.referenceId,
           ppb.supplierName,
           ppb.createdAt,
           ppb.paymentAmount,
           COALESCE(slt.ledgerAmount, 0) as ledgerAmount,
           COALESCE(cm.movementAmount, 0) + COALESCE(wm.movementAmount, 0) as movementAmount
    FROM purchase_payment_base ppb
    LEFT JOIN supplier_ledger_totals slt ON slt.referenceId = ppb.referenceId
    LEFT JOIN cashbox_movements cm ON cm.referenceId = ppb.referenceId
    LEFT JOIN wallet_movements wm ON wm.referenceId = ppb.referenceId
    WHERE ABS(ppb.paymentAmount - COALESCE(slt.ledgerAmount, 0)) >= 0.01
       OR (ppb.method != 'credit' AND ABS(ppb.paymentAmount - (COALESCE(cm.movementAmount, 0) + COALESCE(wm.movementAmount, 0))) >= 0.01)
    LIMIT 120
  `).all() as Array<PurchasePaymentMismatchRow & { ledgerAmount: number; movementAmount: number }>;
  for (const row of purchasePaymentMismatches) {
    issues.push({
      id: `purchase-payment:${row.referenceId}`,
      severity: 'high',
      domain: 'purchase_payments',
      title: 'سداد شراء غير متوازن بين الدفعة والدفتر والحركة',
      referenceType: 'purchase_payment',
      referenceId: row.referenceId,
      partyName: String(row.supplierName ?? ''),
      expected: roundMoney(row.ledgerAmount ?? 0),
      actual: roundMoney(row.movementAmount ?? 0),
      difference: roundMoney(Number(row.movementAmount ?? 0) - Number(row.ledgerAmount ?? 0)),
      createdAt: row.createdAt ?? '',
      actionType: null,
      actionLabel: null,
      actionable: false
    });
  }

  const treasuryLedgerIssues = [
    { domain: 'cashboxes', title: 'دفتر الخزن لا يطابق الدفتر المالي المركزي', difference: ledgerCoverage.mismatchTotals.cashboxBalanceTotal, expected: legacyTreasuryBalances.cashboxBalanceTotal, actual: ledgerTreasuryBalances.cashboxBalanceTotal, referenceType: 'cashbox_ledger_sync' },
    { domain: 'wallets', title: 'دفتر المحافظ لا يطابق الدفتر المالي المركزي', difference: ledgerCoverage.mismatchTotals.walletBalanceTotal, expected: legacyTreasuryBalances.walletBalanceTotal, actual: ledgerTreasuryBalances.walletBalanceTotal, referenceType: 'wallet_ledger_sync' },
    { domain: 'main_cashbox', title: 'دفتر الخزنة الرئيسية لا يطابق الدفتر المالي المركزي', difference: ledgerCoverage.mismatchTotals.mainCashboxBalanceTotal, expected: legacyTreasuryBalances.mainCashboxBalanceTotal, actual: ledgerTreasuryBalances.mainCashboxBalanceTotal, referenceType: 'main_cashbox_ledger_sync' }
  ].filter((item) => Math.abs(item.difference) >= 0.01);


  const partnerLedgerIssues = [
    { domain: 'customers', title: 'أرصدة العملاء لا تطابق دفتر العملاء', difference: partnerLedgerCoverage.mismatchTotals.customerBalanceTotal, expected: legacyPartnerTotals.customerBalanceTotal, actual: actualPartnerTotals.customerBalanceTotal, referenceType: 'customer_balance_sync' },
    { domain: 'sales', title: 'مبيعات الآجل لا تطابق دفتر العملاء', difference: partnerLedgerCoverage.mismatchTotals.saleCreditTotal, expected: legacyPartnerTotals.saleCreditTotal, actual: actualPartnerTotals.saleCreditTotal, referenceType: 'customer_credit_sales_sync' },
    { domain: 'customer_payments', title: 'سداد العملاء لا يطابق بين الدفترين', difference: partnerLedgerCoverage.mismatchTotals.customerPaymentTotal, expected: legacyPartnerTotals.customerPaymentTotal, actual: actualPartnerTotals.customerPaymentTotal, referenceType: 'customer_payments_sync' },
    { domain: 'suppliers', title: 'أرصدة الموردين لا تطابق دفتر الموردين', difference: partnerLedgerCoverage.mismatchTotals.supplierBalanceTotal, expected: legacyPartnerTotals.supplierBalanceTotal, actual: actualPartnerTotals.supplierBalanceTotal, referenceType: 'supplier_balance_sync' },
    { domain: 'purchases', title: 'فواتير الشراء لا تطابق دفتر الموردين', difference: partnerLedgerCoverage.mismatchTotals.purchaseCreditTotal, expected: legacyPartnerTotals.purchaseCreditTotal, actual: actualPartnerTotals.purchaseCreditTotal, referenceType: 'supplier_purchase_sync' },
    { domain: 'purchase_payments', title: 'مدفوعات الشراء لا تطابق دفتر الموردين', difference: partnerLedgerCoverage.mismatchTotals.purchasePaymentTotal, expected: legacyPartnerTotals.purchasePaymentTotal, actual: actualPartnerTotals.purchasePaymentTotal, referenceType: 'supplier_payments_sync' },
    { domain: 'supplier_returns', title: 'مرتجعات الموردين لا تطابق دفتر الموردين', difference: partnerLedgerCoverage.mismatchTotals.supplierReturnTotal, expected: legacyPartnerTotals.supplierReturnTotal, actual: actualPartnerTotals.supplierReturnTotal, referenceType: 'supplier_returns_sync' }
  ].filter((item) => Math.abs(item.difference) >= 0.01);

  const operationalLedgerIssues = [
    { domain: 'sales', title: 'تحصيلات البيع لا تطابق الدفتر المالي المركزي', difference: roundMoney(ledgerOperationalTotals.saleCashTotal + ledgerOperationalTotals.saleCardTotal + ledgerOperationalTotals.saleWalletTotal - (legacyOperationalTotals.saleCashTotal + legacyOperationalTotals.saleCardTotal + legacyOperationalTotals.saleWalletTotal)), expected: roundMoney(legacyOperationalTotals.saleCashTotal + legacyOperationalTotals.saleCardTotal + legacyOperationalTotals.saleWalletTotal), actual: roundMoney(ledgerOperationalTotals.saleCashTotal + ledgerOperationalTotals.saleCardTotal + ledgerOperationalTotals.saleWalletTotal), referenceType: 'sale_payments_ledger_sync' },
    { domain: 'repairs', title: 'تحصيلات الصيانة لا تطابق الدفتر المالي المركزي', difference: roundMoney(ledgerOperationalTotals.repairCashTotal + ledgerOperationalTotals.repairCardTotal + ledgerOperationalTotals.repairWalletTotal - (legacyOperationalTotals.repairCashTotal + legacyOperationalTotals.repairCardTotal + legacyOperationalTotals.repairWalletTotal)), expected: roundMoney(legacyOperationalTotals.repairCashTotal + legacyOperationalTotals.repairCardTotal + legacyOperationalTotals.repairWalletTotal), actual: roundMoney(ledgerOperationalTotals.repairCashTotal + ledgerOperationalTotals.repairCardTotal + ledgerOperationalTotals.repairWalletTotal), referenceType: 'repair_payments_ledger_sync' },
    { domain: 'purchases', title: 'مدفوعات الشراء لا تطابق الدفتر المالي المركزي', difference: roundMoney(ledgerOperationalTotals.purchaseCashTotal + ledgerOperationalTotals.purchaseCardTotal + ledgerOperationalTotals.purchaseWalletTotal - (legacyOperationalTotals.purchaseCashTotal + legacyOperationalTotals.purchaseCardTotal + legacyOperationalTotals.purchaseWalletTotal)), expected: roundMoney(legacyOperationalTotals.purchaseCashTotal + legacyOperationalTotals.purchaseCardTotal + legacyOperationalTotals.purchaseWalletTotal), actual: roundMoney(ledgerOperationalTotals.purchaseCashTotal + ledgerOperationalTotals.purchaseCardTotal + ledgerOperationalTotals.purchaseWalletTotal), referenceType: 'purchase_payments_ledger_sync' },
    { domain: 'expenses', title: 'المصروفات لا تطابق الدفتر المالي المركزي', difference: operationalLedgerCoverage.mismatchTotals.expenseTotal, expected: legacyOperationalTotals.expenseTotal, actual: ledgerOperationalTotals.expenseTotal, referenceType: 'expenses_ledger_sync' }
  ].filter((item) => Math.abs(item.difference) >= 0.01);

  const accountingMapIssues = accountingMapSnapshot.unmappedEntries.map((item, index) => ({
    id: `accounting-map:${item.entityType}:${item.refType}:${index}`,
    severity: 'medium' as const,
    domain: 'accounting',
    title: 'قيد مالي غير معرّف في خريطة القيود',
    referenceType: 'accounting_map_coverage',
    referenceId: `${item.entityType}:${item.refType}`,
    partyName: `${item.entityType} / ${item.refType}`,
    expected: 0,
    actual: roundMoney(item.count),
    difference: roundMoney(item.count),
    createdAt: new Date().toISOString(),
    actionType: null,
    actionLabel: null,
    actionable: false
  }));

  for (const item of treasuryLedgerIssues) {
    issues.push({
      id: `${item.referenceType}:global`,
      severity: Math.abs(item.difference) >= 50 ? 'high' : 'medium',
      domain: item.domain,
      title: item.title,
      referenceType: item.referenceType,
      referenceId: 'global',
      partyName: 'global',
      expected: roundMoney(item.expected),
      actual: roundMoney(item.actual),
      difference: roundMoney(item.difference),
      createdAt: new Date().toISOString(),
      actionType: null,
      actionLabel: null,
      actionable: false
    });
  }

  for (const item of partnerLedgerIssues) {
    issues.push({
      id: `${item.referenceType}:global`,
      severity: Math.abs(item.difference) >= 50 ? 'high' : 'medium',
      domain: item.domain,
      title: item.title,
      referenceType: item.referenceType,
      referenceId: 'global',
      partyName: 'global',
      expected: roundMoney(item.expected),
      actual: roundMoney(item.actual),
      difference: roundMoney(item.difference),
      createdAt: new Date().toISOString(),
      actionType: null,
      actionLabel: null,
      actionable: false
    });
  }

  for (const item of operationalLedgerIssues) {
    issues.push({
      id: `${item.referenceType}:global`,
      severity: Math.abs(item.difference) >= 50 ? 'high' : 'medium',
      domain: item.domain,
      title: item.title,
      referenceType: item.referenceType,
      referenceId: 'global',
      partyName: 'global',
      expected: roundMoney(item.expected),
      actual: roundMoney(item.actual),
      difference: roundMoney(item.difference),
      createdAt: new Date().toISOString(),
      actionType: null,
      actionLabel: null,
      actionable: false
    });
  }

  for (const item of accountingMapIssues) {
    issues.push(item);
  }

  const mismatchCount = buckets.filter((bucket) => !bucket.ok).length;
  const severitySummary = {
    high: issues.filter((issue) => issue.severity === 'high').length,
    medium: issues.filter((issue) => issue.severity === 'medium').length,
    low: issues.filter((issue) => issue.severity === 'low').length
  };

  return {
    buckets,
    bucketDetails,
    issues,
    mismatchCount,
    issueCount: issues.length,
    actionableIssueCount: issues.filter((issue) => issue.actionable).length,
    severitySummary,
    actionGroups: [
      { key: 'sync_customer_balance', label: 'مزامنة أرصدة العملاء', count: issues.filter((issue) => issue.actionType === 'sync_customer_balance').length },
      { key: 'sync_supplier_balance', label: 'مزامنة أرصدة الموردين', count: issues.filter((issue) => issue.actionType === 'sync_supplier_balance').length }
    ].filter((group) => group.count > 0),
    generatedAt: new Date().toISOString(),
    allConsistent: mismatchCount === 0 && issues.length === 0,
    ledgerCoverage: { ...ledgerCoverage, operational: operationalLedgerCoverage, partners: partnerLedgerCoverage },
    financialControlSnapshot
  };
}

export function getFinancialConsistencyOverview(filters: DateRangeFilter = {}) {
  const review = buildFinancialConsistencyReview(filters) as typeof buildFinancialConsistencyReview extends (...args: never[]) => infer R ? R : never;
  const operationalBuckets = review.buckets.filter((bucket: { key: string }) => !String(bucket.key).endsWith('_ledger_sync'));
  const ledgerBuckets = review.buckets.filter((bucket: { key: string }) => String(bucket.key).endsWith('_ledger_sync'));
  return {
    buckets: operationalBuckets,
    mismatchCount: operationalBuckets.filter((bucket: { ok: boolean }) => !bucket.ok).length,
    allConsistent: operationalBuckets.every((bucket: { ok: boolean }) => bucket.ok),
    ledgerAligned: ledgerBuckets.every((bucket: { ok: boolean }) => bucket.ok),
    ledgerCoverage: review.ledgerCoverage
  };
}

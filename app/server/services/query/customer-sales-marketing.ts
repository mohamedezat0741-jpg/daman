import { db } from '../../db/database.js';
import { clampPositiveInt, parseJsonSafely, type SqlParam } from '../query/shared.js';
import { getCustomerLedgerDisplayTitle, getCustomerLedgerEffectLabel, getCustomerLedgerRefTypeMeta, isCustomerLedgerPaymentRefType } from '../../../shared/finance/customer-ledger.js';
import { customerMarketingEligibleWhere } from '../customer-runtime.service.js';

type CustomerListFilters = {
  search?: string;
  customerType?: string;
  balanceState?: 'all' | 'debt' | 'credit' | 'zero';
  activity?: 'all' | 'active' | 'inactive';
  loyaltyState?: 'all' | 'has_points' | 'no_points';
  page?: number;
  pageSize?: number;
  paginated?: boolean;
};

type CustomerListRow = {
  id: string;
  code: string;
  name: string;
  phone: string | null;
  whatsapp: string | null;
  loyaltyPoints: number;
  balance: number;
  isActive: number;
  customerType: string;
  creditLimit: number | null;
  autoBlockOnLimit: number;
  notes: string | null;
  tagsJson: string;
  customerMode: string | null;
  isAnonymous: number;
  isQuickCustomer: number;
  marketingOptIn: number;
  createdFrom: string | null;
  normalizedPhone: string | null;
};

type CustomerListSummaryRow = {
  customersCount: number;
  activeCount: number;
  balanceTotal: number;
  loyaltyPointsTotal: number;
};

type CampaignSegment = {
  customerType?: string;
  type?: string;
  tag?: string;
  minBalance?: number;
  minPoints?: number;
  onlyPositiveBalance?: number | boolean;
  couponGoal?: string;
  customerIds?: string[];
};

type CampaignAudienceRow = {
  id: string;
  name: string;
  customerType: string;
  balance: number;
  loyaltyPoints: number;
  whatsapp: string;
  tagsJson: string;
  isActive: number;
  customerMode?: string | null;
  isAnonymous?: number;
  marketingOptIn?: number;
};

type SaleItemDetailRow = {
  id: string;
  productId: string;
  sku: string;
  name: string;
  qty: number;
  price: number;
  discountTotal: number;
  lineTotal: number;
  returnedQty: number;
};

type CustomerDetailsRow = {
  id: string;
  code: string;
  name: string;
  phone: string | null;
  whatsapp: string | null;
  loyaltyPoints: number;
  balance: number;
  isActive: number;
  createdAt: string;
  customerType: string;
  creditLimit: number | null;
  autoBlockOnLimit: number;
  notes: string | null;
  tagsJson: string;
  customerMode: string | null;
  isAnonymous: number;
  isQuickCustomer: number;
  marketingOptIn: number;
  createdFrom: string | null;
  normalizedPhone: string | null;
};

type CustomerLedgerRow = {
  id: string;
  entryType: string;
  amount: number;
  balanceAfter: number;
  refType: string | null;
  refId: string | null;
  createdAt: string;
};

type LoyaltyLedgerRow = {
  id: string;
  entryType: string;
  pointsDelta: number;
  pointsAfter: number;
  reason: string | null;
  refType: string | null;
  createdAt: string;
};

type CustomerSaleRow = {
  id: string;
  invoiceNo: string;
  total: number;
  createdAt: string;
};

type CustomerSalesStatsRow = {
  salesCount: number;
  salesTotal: number;
  averageTicket: number;
  lastSaleAt: string;
};

export function listCustomersQuery(filters: string | CustomerListFilters = '') {
  const normalized = typeof filters === 'string' ? { search: filters } : (filters ?? {});
  const search = String(normalized.search ?? '').trim();
  const customerType = String(normalized.customerType ?? '').trim();
  const balanceState = String(normalized.balanceState ?? 'all').trim();
  const activity = String(normalized.activity ?? 'all').trim();
  const loyaltyState = String(normalized.loyaltyState ?? 'all').trim();
  const page = clampPositiveInt((normalized as CustomerListFilters).page, 1, 1, 9999);
  const pageSize = clampPositiveInt((normalized as CustomerListFilters).pageSize, 25, 10, 100);
  const paginated = Boolean((normalized as CustomerListFilters).paginated ?? typeof filters !== 'string');
  const like = `%${search}%`;

  const where: string[] = [`(name LIKE ? OR code LIKE ? OR COALESCE(phone, '') LIKE ? OR COALESCE(whatsapp, '') LIKE ?)`];
  const params: SqlParam[] = [like, like, like, like];

  if (customerType && customerType !== 'all') {
    where.push(`customer_type = ?`);
    params.push(customerType);
  }
  if (activity === 'active') where.push(`COALESCE(is_active, 0) = 1`);
  else if (activity === 'inactive') where.push(`COALESCE(is_active, 0) = 0`);
  if (balanceState === 'debt') where.push(`COALESCE(balance, 0) > 0`);
  else if (balanceState === 'credit') where.push(`COALESCE(balance, 0) < 0`);
  else if (balanceState === 'zero') where.push(`ABS(COALESCE(balance, 0)) < 0.01`);
  if (loyaltyState === 'has_points') where.push(`COALESCE(loyalty_points, 0) > 0`);
  else if (loyaltyState === 'no_points') where.push(`COALESCE(loyalty_points, 0) <= 0`);

  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const selectSql = `
    SELECT id, code, name, phone, whatsapp, loyalty_points as loyaltyPoints, balance, is_active as isActive,
           customer_type as customerType, credit_limit as creditLimit, auto_block_on_limit as autoBlockOnLimit,
           notes, COALESCE(tags_json, '[]') as tagsJson,
           customer_mode as customerMode, is_anonymous as isAnonymous, is_quick_customer as isQuickCustomer,
           marketing_opt_in as marketingOptIn, created_from as createdFrom, normalized_phone as normalizedPhone
    FROM customers
    ${whereSql}
    ORDER BY name ASC
  `;

  if (!paginated) {
    return db.prepare(`${selectSql} LIMIT 500`).all(...params) as CustomerListRow[];
  }

  const total = Number((db.prepare(`SELECT COUNT(*) as count FROM customers ${whereSql}`).get(...params) as { count: number }).count ?? 0);
  const offset = (page - 1) * pageSize;
  const items = db.prepare(`${selectSql} LIMIT ? OFFSET ?`).all(...params, pageSize, offset) as CustomerListRow[];
  const summary = db.prepare(`
    SELECT
      COUNT(*) as customersCount,
      COALESCE(SUM(CASE WHEN COALESCE(is_active, 0) = 1 THEN 1 ELSE 0 END), 0) as activeCount,
      COALESCE(SUM(COALESCE(balance, 0)), 0) as balanceTotal,
      COALESCE(SUM(COALESCE(loyalty_points, 0)), 0) as loyaltyPointsTotal
    FROM customers
    ${whereSql}
  `).get(...params) as CustomerListSummaryRow;

  return {
    items,
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
    summary: {
      customersCount: Number(summary.customersCount ?? 0),
      activeCount: Number(summary.activeCount ?? 0),
      balanceTotal: Number(summary.balanceTotal ?? 0),
      loyaltyPointsTotal: Number(summary.loyaltyPointsTotal ?? 0)
    }
  };
}

export function estimateCampaignAudienceQuery(segmentJson = '{}') {
  const segment = parseJsonSafely<CampaignSegment>(segmentJson, {});
  const customerType = String(segment.customerType || segment.type || '').trim();
  const tag = String(segment.tag || '').trim();
  const tagIsCouponGoal = ['winback', 'basket_expansion', 'inventory_flush', 'premium_upgrade', 'margin_safe', 'time_limited'].includes(tag);
  const minBalance = Number(segment.minBalance || 0);
  const minPoints = Number(segment.minPoints || 0);
  const onlyPositiveBalance = Number(segment.onlyPositiveBalance || 0) === 1;
  const explicitCustomerIds = Array.isArray(segment.customerIds)
    ? new Set(segment.customerIds.map((value) => String(value)).filter(Boolean))
    : null;
  const rows = db.prepare(`
    SELECT id, name, customer_type as customerType, balance, loyalty_points as loyaltyPoints,
           COALESCE(whatsapp, phone, '') as whatsapp, COALESCE(tags_json, '[]') as tagsJson, is_active as isActive,
           customer_mode as customerMode, is_anonymous as isAnonymous, marketing_opt_in as marketingOptIn
    FROM customers c
    WHERE ${customerMarketingEligibleWhere('c')}
    ORDER BY created_at DESC
  `).all() as CampaignAudienceRow[];
  const customers = rows
    .filter((row) => Number(row.isActive ?? 1) === 1)
    .filter((row) => Boolean(String(row.whatsapp || '').trim()))
    .filter((row) => !explicitCustomerIds || explicitCustomerIds.has(row.id))
    .filter((row) => !customerType || row.customerType === customerType)
    .filter((row) => Number(row.balance ?? 0) >= minBalance)
    .filter((row) => Number(row.loyaltyPoints ?? 0) >= minPoints)
    .filter((row) => !onlyPositiveBalance || Number(row.balance ?? 0) > 0)
    .filter((row) => {
      if (!tag || tagIsCouponGoal) return true;
      return parseJsonSafely<string[]>(row.tagsJson, []).includes(tag);
    });
  return {
    audienceCount: customers.length,
    sample: customers.slice(0, 5).map((row) => ({
      id: row.id,
      name: row.name,
      balance: Number(row.balance ?? 0),
      loyaltyPoints: Number(row.loyaltyPoints ?? 0),
      whatsapp: row.whatsapp
    }))
  };
}

export function listCampaignsQuery() {
  const campaigns = db.prepare(`
    SELECT mc.id, mc.name, mc.status, mc.segment_json as segmentJson, mc.created_at as createdAt,
           mt.name as templateName,
           SUM(CASE WHEN ml.send_status IN ('queued','retrying') THEN 1 ELSE 0 END) as queuedCount,
           SUM(CASE WHEN ml.send_status = 'sent' THEN 1 ELSE 0 END) as sentCount,
           SUM(CASE WHEN ml.send_status = 'failed' THEN 1 ELSE 0 END) as failedCount,
           COUNT(ml.id) as logsCount
    FROM marketing_campaigns mc
    LEFT JOIN message_templates mt ON mt.id = mc.template_id
    LEFT JOIN marketing_logs ml ON ml.campaign_id = mc.id
    GROUP BY mc.id, mc.name, mc.status, mc.segment_json, mc.created_at, mt.name
    ORDER BY mc.created_at DESC
    LIMIT 100
  `).all();

  const templates = db.prepare(`
    SELECT id, code, name, body_text as bodyText
    FROM message_templates
    ORDER BY name ASC
  `).all();

  return { campaigns, templates };
}

export function listSalesStaffQuery() {
  return db.prepare(`
    SELECT s.id, s.name, s.phone, s.role, s.user_id as userId, s.base_salary as baseSalary,
           s.commission_scheme_id as commissionSchemeId, s.status, s.created_at as createdAt, s.updated_at as updatedAt,
           u.username as username,
           cba.cashbox_id as activeCashboxId, cb.name as activeCashboxName,
           ssa.shift_id as activeShiftId,
           COALESCE(SUM(sa.total), 0) as salesTotal,
           COUNT(DISTINCT sa.id) as salesCount
    FROM staff s
    LEFT JOIN users u ON u.id = s.user_id
    LEFT JOIN staff_cashbox_assignments cba ON cba.staff_id = s.id AND cba.released_at IS NULL
    LEFT JOIN cashboxes cb ON cb.id = cba.cashbox_id
    LEFT JOIN staff_shift_assignments ssa ON ssa.staff_id = s.id AND ssa.released_at IS NULL
    LEFT JOIN sales sa ON sa.staff_id = s.id
    GROUP BY s.id, s.name, s.phone, s.role, s.user_id, s.base_salary, s.commission_scheme_id, s.status, s.created_at, s.updated_at, u.username, cba.cashbox_id, cb.name, ssa.shift_id
    ORDER BY CASE s.status WHEN 'active' THEN 0 WHEN 'suspended' THEN 1 ELSE 2 END, s.name ASC
  `).all();
}

export function listSalesQuery(search = '') {
  const like = `%${search.trim()}%`;
  return db.prepare(`
    SELECT s.id, s.invoice_no as invoiceNo, s.total, s.created_at as createdAt,
           CASE WHEN c.id IS NULL OR COALESCE(c.is_anonymous, 0) = 1 OR COALESCE(c.customer_mode, 'registered') = 'anonymous' THEN 'بيع سريع' ELSE c.name END as customerName,
           st.name as staffName
    FROM sales s
    LEFT JOIN customers c ON c.id = s.customer_id
    LEFT JOIN staff st ON st.id = s.staff_id
    WHERE s.invoice_no LIKE ? OR COALESCE(c.name, '') LIKE ?
    ORDER BY s.created_at DESC
    LIMIT 100
  `).all(like, like);
}

export function getSaleDetailsQuery(saleId: string) {
  const sale = db.prepare(`
    SELECT s.id, s.invoice_no as invoiceNo, s.total, s.created_at as createdAt,
           s.customer_id as customerId,
           CASE WHEN c.id IS NULL OR COALESCE(c.is_anonymous, 0) = 1 OR COALESCE(c.customer_mode, 'registered') = 'anonymous' THEN 'بيع سريع' ELSE c.name END as customerName,
           st.name as staffName
    FROM sales s
    LEFT JOIN customers c ON c.id = s.customer_id
    LEFT JOIN staff st ON st.id = s.staff_id
    WHERE s.id = ?
  `).get(saleId);

  const items = db.prepare(`
    WITH returned_qty AS (
      SELECT ri.sale_item_id as saleItemId, COALESCE(SUM(ri.qty), 0) as returnedQty
      FROM return_items ri
      GROUP BY ri.sale_item_id
    )
    SELECT si.id, si.product_id as productId, si.sku_snapshot as sku, si.name_snapshot as name,
           si.qty, si.price, si.discount_total as discountTotal, si.line_total as lineTotal,
           COALESCE(rq.returnedQty, 0) as returnedQty
    FROM sale_items si
    LEFT JOIN returned_qty rq ON rq.saleItemId = si.id
    WHERE si.sale_id = ?
    ORDER BY rowid ASC
  `).all(saleId).map((item) => ({ ...item, returnableQty: Number(item.qty ?? 0) - Number(item.returnedQty ?? 0) })) as Array<SaleItemDetailRow & { returnableQty: number }>;

  return { sale, items };
}

export function getCustomerDetailsQuery(customerId: string) {
  const customer = db.prepare(`
    SELECT id, code, name, phone, whatsapp, loyalty_points as loyaltyPoints, balance, is_active as isActive, created_at as createdAt,
           customer_type as customerType, credit_limit as creditLimit, auto_block_on_limit as autoBlockOnLimit,
           notes, COALESCE(tags_json, '[]') as tagsJson,
           customer_mode as customerMode, is_anonymous as isAnonymous, is_quick_customer as isQuickCustomer,
           marketing_opt_in as marketingOptIn, created_from as createdFrom, normalized_phone as normalizedPhone
    FROM customers WHERE id = ?
  `).get(customerId) as CustomerDetailsRow | undefined;
  if (!customer) throw new Error('العميل غير موجود');
  const ledger = db.prepare(`
    SELECT id, entry_type as entryType, amount, balance_after as balanceAfter, ref_type as refType, ref_id as refId, created_at as createdAt
    FROM customer_ledgers WHERE customer_id = ? ORDER BY created_at DESC LIMIT 200
  `).all(customerId) as CustomerLedgerRow[];
  const loyaltyLedger = db.prepare(`
    SELECT id, entry_type as entryType, points_delta as pointsDelta, points_after as pointsAfter, reason, ref_type as refType, created_at as createdAt
    FROM loyalty_ledgers WHERE customer_id = ? ORDER BY created_at DESC LIMIT 200
  `).all(customerId) as LoyaltyLedgerRow[];
  const sales = db.prepare(`
    SELECT id, invoice_no as invoiceNo, total, created_at as createdAt
    FROM sales WHERE customer_id = ? ORDER BY created_at DESC LIMIT 100
  `).all(customerId) as CustomerSaleRow[];
  const stats = db.prepare(`
    SELECT 
      COALESCE(COUNT(*), 0) as salesCount,
      COALESCE(SUM(total), 0) as salesTotal,
      COALESCE(AVG(total), 0) as averageTicket,
      COALESCE(MAX(created_at), '') as lastSaleAt
    FROM sales WHERE customer_id = ?
  `).get(customerId) as CustomerSalesStatsRow;
  const paymentsTotal = ledger
    .filter((row) => String(row.entryType) === 'credit' && isCustomerLedgerPaymentRefType(row.refType))
    .reduce((sum, row) => sum + Number(row.amount ?? 0), 0);
  const aging = {
    current: 0,
    days30: 0,
    days60: 0,
    days90Plus: 0
  };
  for (const row of ledger) {
    if (String(row.entryType) !== 'debit') continue;
    const amount = Number(row.amount ?? 0);
    const ageDays = Math.max(0, Math.floor((Date.now() - new Date(row.createdAt).getTime()) / 86400000));
    if (ageDays <= 30) aging.current += amount;
    else if (ageDays <= 60) aging.days30 += amount;
    else if (ageDays <= 90) aging.days60 += amount;
    else aging.days90Plus += amount;
  }
  const timeline = [
    ...ledger.map((row) => ({
      at: row.createdAt,
      kind: 'ledger',
      title: getCustomerLedgerDisplayTitle(row.entryType, row.refType),
      subtitle: `${getCustomerLedgerEffectLabel(row.entryType)} • ${getCustomerLedgerRefTypeMeta(row.refType).label}${row.refId ? ` / ${row.refId}` : ''}`,
      amount: row.amount
    })),
    ...loyaltyLedger.map((row) => ({ at: row.createdAt, kind: 'loyalty', title: `ولاء ${row.entryType}`, subtitle: row.reason || row.refType || '-', amount: row.pointsDelta })),
    ...sales.map((row) => ({ at: row.createdAt, kind: 'sale', title: `فاتورة ${row.invoiceNo}`, subtitle: 'بيع', amount: row.total }))
  ].sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 150);
  return { customer, ledger, loyaltyLedger, sales, stats: { ...stats, paymentsTotal }, aging, timeline };
}

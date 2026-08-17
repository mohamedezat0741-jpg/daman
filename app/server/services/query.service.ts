import { db } from '../db/database.js';
import type {
  ArchiveDocumentHeader,
  DashboardRecentSale,
  DashboardSummary
} from '../../shared/types/ipc.js';
import { buildFinancialConsistencyReview, getFinancialConsistencyOverview } from './query/financial-consistency.js';
import { getFinanceOverviewData, getReportsOverviewData, getReportDrilldownData, getSummaryOverviewData } from './query/finance-overview.js';
import { getFinancialControlSnapshot } from './query/ledger-overview.js';
import { getCashboxOverviewData, getDrawerSettlementOverviewData, getMainCashboxOverviewData, getWalletTransferSettlementData, getWalletTransfersOverviewData } from './query/cashbox-wallet-read.js';
import { getServiceMachinesOverviewData, getServiceMachinesReportData, type ServiceMachineReportFilters } from './query/service-machine-read.js';
import { getPurchaseDetailsData, getPurchasesOverviewData, getStockCountSessionDetailsData, getSupplierStatementData, listCategoriesData, listProductsData, listSuppliersData } from './query/inventory-supplier-read.js';
import { clampPositiveInt, parseJsonSafely, type SqlParam } from './query/shared.js';
import { estimateCampaignAudienceQuery, getCustomerDetailsQuery, getSaleDetailsQuery, listCampaignsQuery, listCustomersQuery, listSalesQuery, listSalesStaffQuery } from './query/customer-sales-marketing.js';
import { PermissionService } from './permission.service.js';
import { customerRealWhere } from './customer-runtime.service.js';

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

type AuditListFilters = {
  search?: string;
  moduleKey?: string;
  actionType?: string;
  actorUserId?: string;
  entityType?: string;
  from?: string;
  to?: string;
  page?: number;
  pageSize?: number;
};

type InvoiceArchiveFilters = {
  search?: string;
  docType?: string;
  status?: string;
  from?: string;
  to?: string;
  party?: string;
  page?: number;
  pageSize?: number;
};

type ProductMediaRow = {
  id: string;
  assetPath: string;
  mediaKind: string;
  isPrimary: number;
  sortOrder?: number | null;
  variantType?: string | null;
  variantValue?: string | null;
  caption?: string | null;
  marketingNote?: string | null;
};

type FinancialControlFilters = {
  search?: string;
  actionKind?: 'all' | 'reversal' | 'reconciliation' | 'adjustment';
  status?: 'all' | 'executed' | 'skipped' | 'failed';
  ruleKey?: string;
  targetEntityType?: string;
  page?: number;
  pageSize?: number;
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

type DocumentOutputLogRow = {
  id: string;
  docType: string;
  entityId: string;
  outputKind: string;
  actorUserId: string;
  fileName: string;
  filePath: string;
  metadataJson: string | null;
  createdAt: string;
};

type InvoiceArchiveDocumentRow = {
  docType: string;
  id: string;
  docNo: string;
  partyName: string;
  staffId?: string | null;
  staffName?: string | null;
  total: number;
  status: string;
  createdAt: string;
  linesCount: number;
};

type InvoiceArchiveSummaryRow = {
  documentsCount: number;
  salesTotal: number;
  purchasesTotal: number;
  returnsTotal: number;
};

type AuditLogListRow = {
  id: string;
  moduleKey: string;
  actionType: string;
  entityType: string;
  entityId: string;
  metadataJson: string | null;
  beforeJson: string | null;
  afterJson: string | null;
  createdAt: string;
  actorUserId: string;
  actorName: string;
  actorUsername: string;
};

type AuditSummaryRow = {
  totalLogs: number;
  actorsCount: number;
  modulesCount: number;
  entityTypesCount: number;
  changedRowsCount: number;
};

type FinancialControlRelatedAuditRow = {
  id: string;
  actionType: string;
  moduleKey: string;
  entityType: string;
  entityId: string;
  createdAt: string;
  actorName: string;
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

type TopSellingPerfumeRow = {
  perfumeName: string;
  sizeMl: number;
  qtySold: number;
  revenue: number;
  estimatedCost: number;
  profit: number;
};

type UserListRow = {
  id: string;
  username: string;
  fullName: string;
  isActive: number;
  roles: string | null;
  roleIds: string | null;
};

type FinancialControlActionDbRow = {
  id: string;
  actionKind: 'reversal' | 'reconciliation' | 'adjustment';
  ruleKey: string;
  targetEntityType: string;
  targetEntityId: string;
  targetRefType: string | null;
  targetReferenceId: string | null;
  status: 'executed' | 'skipped' | 'failed';
  note: string | null;
  createdAt: string;
  createdBy: string;
  createdByName: string | null;
  adjustmentAmount: number | null;
  adjustmentMetadataJson: string | null;
  metadataJson: string | null;
  correlationId: string | null;
};


function cleanProductText(value: unknown): string {
  if (value === undefined || value === null) return '';
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return String(value).trim();
  if (Array.isArray(value)) return value.map(cleanProductText).filter(Boolean).join('، ');
  if (typeof value === 'object') {
    const row = value as Record<string, unknown>;
    return cleanProductText(row.text ?? row.title ?? row.label ?? row.value ?? row.note ?? row.caption ?? row.marketingNote ?? row.description ?? row.name);
  }
  return '';
}

function mapFinancialControlActionRow(row: FinancialControlActionDbRow) {
  const metadata = parseJsonSafely<Record<string, unknown>>(row.metadataJson, {});
  const adjustmentMetadata = parseJsonSafely<Record<string, unknown>>(row.adjustmentMetadataJson, {});
  const rawAmount = row.adjustmentAmount ?? metadata.amount ?? adjustmentMetadata.amount ?? null;
  const rawReasonCode = metadata.reasonCode ?? adjustmentMetadata.reasonCode ?? null;
  return {
    id: row.id,
    actionKind: row.actionKind,
    ruleKey: row.ruleKey,
    targetEntityType: row.targetEntityType,
    targetEntityId: row.targetEntityId,
    targetRefType: row.targetRefType,
    targetReferenceId: row.targetReferenceId,
    status: row.status,
    note: row.note,
    amount: rawAmount === null ? null : Number(rawAmount),
    reasonCode: typeof rawReasonCode === 'string' ? rawReasonCode : null,
    correlationId: row.correlationId,
    createdAt: row.createdAt,
    createdBy: row.createdBy,
    createdByName: row.createdByName,
    metadata,
    adjustmentMetadata
  };
}

export class QueryService {
  private readonly permissionService = new PermissionService();

  getDashboardSummary(): DashboardSummary {
    const today = new Date().toISOString().slice(0, 10);
    const sales = db.prepare(`
      SELECT COALESCE(SUM(total), 0) as total, COUNT(*) as count
      FROM sales
      WHERE substr(created_at, 1, 10) = ?
    `).get(today) as { total: number; count: number };

    const returnsSummary = db.prepare(`
      SELECT COALESCE(SUM(total), 0) as total
      FROM returns
      WHERE substr(created_at, 1, 10) = ?
    `).get(today) as { total: number };

    const expensesSummary = db.prepare(`
      SELECT COALESCE(SUM(amount), 0) as total
      FROM expenses
      WHERE substr(created_at, 1, 10) = ?
    `).get(today) as { total: number };

    const lowStock = db.prepare(`
      SELECT COUNT(*) as count
      FROM inventory_balances ib
      JOIN products p ON p.id = ib.product_id
      WHERE ib.qty_on_hand <= p.min_stock
    `).get() as { count: number };

    const walletBalance = db.prepare(`
      SELECT COALESCE(SUM(CASE direction WHEN 'in' THEN net_amount ELSE -net_amount END), 0) as total
      FROM wallet_transactions
    `).get() as { total: number };

    const cashboxBalance = db.prepare(`
      SELECT COALESCE(SUM(CASE direction WHEN 'in' THEN amount ELSE -amount END), 0) as total
      FROM cashbox_transactions
    `).get() as { total: number };

    const mainCashboxBalance = db.prepare(`
      SELECT COALESCE(SUM(CASE direction WHEN 'in' THEN amount ELSE -amount END), 0) as total
      FROM main_cashbox_transactions
    `).get() as { total: number };

    const customerBalance = db.prepare(`
      SELECT COALESCE(SUM(balance), 0) as total
      FROM customers
    `).get() as { total: number };

    const recentSales = db.prepare(`
      SELECT invoice_no as invoiceNo, total, created_at as createdAt
      FROM sales
      ORDER BY created_at DESC
      LIMIT 5
    `).all() as unknown as DashboardRecentSale[];

    const todaySalesTotal = sales.total ?? 0;
    const todayReturnsTotal = returnsSummary.total ?? 0;
    const todayExpensesTotal = expensesSummary.total ?? 0;

    return {
      todaySalesTotal,
      todayReturnsTotal,
      todayExpensesTotal,
      todayNetOperational: todaySalesTotal - todayReturnsTotal - todayExpensesTotal,
      todayInvoicesCount: sales.count ?? 0,
      lowStockCount: lowStock.count ?? 0,
      walletBalanceTotal: walletBalance.total ?? 0,
      cashboxBalanceTotal: cashboxBalance.total ?? 0,
      mainCashboxBalanceTotal: mainCashboxBalance.total ?? 0,
      customerBalanceTotal: customerBalance.total ?? 0,
      recentSales
    };
  }

  getPosBootstrap() {
    const productRows = db.prepare(`
      SELECT
        p.id,
        p.sku,
        p.name,
        p.price_retail as price,
        p.price_wholesale as wholesalePrice,
        p.cost_price as costPrice,
        p.min_stock as minStock,
        p.unit_name as unitName,
        p.product_type as productType,
        p.notes as description,
        c.name as categoryName,
        COALESCE(ib.qty_on_hand, 0) as qtyOnHand,
        COALESCE(pb.code, '') as barcode,
        COALESCE((SELECT pma.asset_path FROM product_marketing_assets pma WHERE pma.product_id = p.id AND pma.asset_kind = 'image' AND pma.is_primary = 1 ORDER BY pma.sort_order ASC, pma.created_at DESC LIMIT 1), (SELECT pma.asset_path FROM product_marketing_assets pma WHERE pma.product_id = p.id AND pma.asset_kind = 'image' ORDER BY pma.sort_order ASC, pma.created_at ASC LIMIT 1), (SELECT pi.file_path FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.sort_order ASC, rowid ASC LIMIT 1), '') as imagePath,
        COALESCE((
          SELECT sl.code
          FROM product_locations pl
          JOIN storage_locations sl ON sl.id = pl.location_id
          WHERE pl.product_id = p.id
            AND sl.status = 'active'
            AND (pl.quantity - pl.reserved_quantity - pl.damaged_quantity) >= 1
          ORDER BY pl.is_primary DESC, pl.pick_priority ASC, (pl.quantity - pl.reserved_quantity - pl.damaged_quantity) DESC, sl.sort_order ASC, sl.code ASC
          LIMIT 1
        ), '') as bestPickLocationCode,
        COALESCE((
          SELECT sl.name
          FROM product_locations pl
          JOIN storage_locations sl ON sl.id = pl.location_id
          WHERE pl.product_id = p.id
            AND sl.status = 'active'
            AND (pl.quantity - pl.reserved_quantity - pl.damaged_quantity) >= 1
          ORDER BY pl.is_primary DESC, pl.pick_priority ASC, (pl.quantity - pl.reserved_quantity - pl.damaged_quantity) DESC, sl.sort_order ASC, sl.code ASC
          LIMIT 1
        ), '') as bestPickLocationName
      FROM products p
      LEFT JOIN categories c ON c.id = p.category_id
      LEFT JOIN (
        SELECT product_id, COALESCE(SUM(qty_on_hand), 0) as qty_on_hand
        FROM inventory_balances
        GROUP BY product_id
      ) ib ON ib.product_id = p.id
      LEFT JOIN product_barcodes pb ON pb.product_id = p.id AND pb.is_primary = 1
      WHERE p.is_active = 1
      ORDER BY p.name ASC
      LIMIT 200
    `).all() as Array<Record<string, unknown>>;

    const marketingAssetsStmt = db.prepare(`
      SELECT id, asset_path as assetPath, asset_kind as mediaKind, is_primary as isPrimary,
             sort_order as sortOrder, variant_type as variantType, variant_value as variantValue,
             caption, marketing_note as marketingNote
      FROM product_marketing_assets
      WHERE product_id = ?
      ORDER BY is_primary DESC, sort_order ASC, created_at ASC
    `);

    const legacyImagesStmt = db.prepare(`
      SELECT id, file_path as assetPath, sort_order as sortOrder
      FROM product_images
      WHERE product_id = ?
      ORDER BY sort_order ASC, rowid ASC
    `);

    const compatibleProductsStmt = db.prepare(`
      WITH profile_suggestions AS (
        SELECT
          p.id as productId,
          p.sku,
          p.name,
          p.price_retail as price,
          target.relation_type as relationType,
          cp.id as compatibilityProfileId,
          cp.name as compatibilityProfileName,
          MIN(source.confidence_score, target.confidence_score, cp.confidence_score) as confidenceScore,
          target.notes as reason
        FROM product_profile_links source
        JOIN compatibility_profiles cp ON cp.id = source.compatibility_profile_id AND cp.status = 'active'
        JOIN product_profile_links target ON target.compatibility_profile_id = source.compatibility_profile_id
        JOIN products p ON p.id = target.product_id AND COALESCE(p.is_active, 1) = 1
        WHERE source.product_id = ?
          AND target.product_id <> source.product_id
          AND source.relation_type <> 'incompatible'
          AND target.relation_type <> 'incompatible'
      ),
      direct_suggestions AS (
        SELECT
          p.id as productId,
          p.sku,
          p.name,
          p.price_retail as price,
          r.relation_type as relationType,
          cp.id as compatibilityProfileId,
          cp.name as compatibilityProfileName,
          r.confidence_score as confidenceScore,
          r.reason
        FROM product_compatibility_rules r
        JOIN products p ON p.id = r.target_product_id AND COALESCE(p.is_active, 1) = 1
        LEFT JOIN compatibility_profiles cp ON cp.id = r.compatibility_profile_id
        WHERE r.source_product_id = ?
          AND r.status = 'active'
          AND r.relation_type <> 'incompatible'
      ),
      blocked AS (
        SELECT target_product_id as productId
        FROM product_compatibility_rules
        WHERE source_product_id = ?
          AND status = 'active'
          AND relation_type = 'incompatible'
      )
      SELECT *
      FROM (
        SELECT * FROM direct_suggestions
        UNION ALL
        SELECT * FROM profile_suggestions
      ) suggestions
      WHERE productId NOT IN (SELECT productId FROM blocked)
      ORDER BY confidenceScore DESC, name ASC
      LIMIT 8
    `);

    const products = productRows.map((product) => {
      const productId = String(product.id);
      const marketingAssets = marketingAssetsStmt.all(productId) as ProductMediaRow[];
      const legacyImages = legacyImagesStmt.all(productId) as Array<{
        id: string;
        assetPath: string;
        sortOrder?: number | null;
      }>;
      const hasPrimary = marketingAssets.some((asset) => Number(asset.isPrimary) === 1);
      const normalizedLegacyImages: ProductMediaRow[] = legacyImages.map((image, index) => ({
        id: String(image.id),
        assetPath: String(image.assetPath || ''),
        mediaKind: 'image',
        isPrimary: !hasPrimary && index === 0 ? 1 : 0,
        sortOrder: image.sortOrder ?? null,
        caption: null,
        marketingNote: null,
        variantType: null,
        variantValue: null
      }));
      const media: ProductMediaRow[] = [...marketingAssets, ...normalizedLegacyImages];
      const images = media
        .filter((asset) => String(asset.mediaKind || 'image') === 'image')
        .map((asset) => ({
          id: asset.id,
          url: asset.assetPath,
          assetPath: asset.assetPath,
          isPrimary: Number(asset.isPrimary) === 1,
          caption: asset.caption,
          marketingNote: asset.marketingNote,
          variantType: asset.variantType,
          variantValue: asset.variantValue
        }));
      return {
        ...product,
        media,
        images,
        compatibleProducts: compatibleProductsStmt.all(productId, productId, productId),
        specs: {
          sku: String(product.sku || ''),
          barcode: String(product.barcode || ''),
          categoryName: String(product.categoryName || ''),
          qtyOnHand: Number(product.qtyOnHand || 0),
          unitName: String(product.unitName || ''),
          productType: String(product.productType || ''),
          bestPickLocationCode: String(product.bestPickLocationCode || ''),
          bestPickLocationName: String(product.bestPickLocationName || ''),
          costPrice: Number(product.costPrice || 0),
          wholesalePrice: Number(product.wholesalePrice || 0),
          minStock: Number(product.minStock || 0)
        },
        marketing: {
          highlights: Array.from(new Set(media.map((asset) => cleanProductText(asset.marketingNote || asset.caption)).filter(Boolean))).slice(0, 8),
          tags: [product.categoryName, product.productType, product.unitName].map((value) => String(value || '').trim()).filter(Boolean)
        }
      };
    });

    const customers = db.prepare(`
      SELECT id, code, name, phone, whatsapp, loyalty_points as loyaltyPoints, balance,
             customer_mode as customerMode, is_anonymous as isAnonymous,
             is_quick_customer as isQuickCustomer, marketing_opt_in as marketingOptIn,
             created_from as createdFrom, normalized_phone as normalizedPhone
      FROM customers c
      WHERE is_active = 1
        AND ${customerRealWhere('c')}
      ORDER BY name ASC
      LIMIT 200
    `).all();

    const wallets = db.prepare(`
      SELECT id, code, name, provider
      FROM wallets
      WHERE is_active = 1
      ORDER BY name ASC
    `).all();

    const terminals = db.prepare(`
      SELECT id, code, name, provider
      FROM terminals
      WHERE is_active = 1
      ORDER BY name ASC
    `).all();

    const salesStaff = db.prepare(`
      SELECT id, role as code, name as fullName, 0 as commissionRate
      FROM staff
      WHERE status = 'active'
      ORDER BY name ASC
    `).all();

    const loyaltySetting = db.prepare(`SELECT value_json as valueJson FROM app_settings WHERE key = 'loyalty.config'`).get() as { valueJson?: string } | undefined;
    const loyaltyConfig = loyaltySetting?.valueJson ? JSON.parse(loyaltySetting.valueJson) : { enabled: true, amountPerPoint: 10, pointValue: 0.05 };

    return { products, customers, wallets, terminals, salesStaff, loyaltyConfig };
  }

  listProducts(search = '') {
    return listProductsData(search);
  }

  listCustomers(filters: string | CustomerListFilters = '') {
    return listCustomersQuery(filters);
  }

  listCategories() {
    return listCategoriesData();
  }

  listSuppliers() {
    return listSuppliersData();
  }

  listWallets() {
    const wallets = db.prepare(`
      SELECT w.id, w.code, w.name, w.provider, w.phone, w.is_active as isActive, w.max_transfer_limit as maxTransferLimit,
             COALESCE(SUM(CASE wt.direction WHEN 'in' THEN wt.net_amount ELSE -wt.net_amount END), 0) as balance,
             COUNT(wt.id) as transactionsCount
      FROM wallets w
      LEFT JOIN wallet_transactions wt ON wt.wallet_id = w.id
      GROUP BY w.id, w.code, w.name, w.provider, w.phone, w.is_active, w.max_transfer_limit
      ORDER BY w.is_active DESC, w.name ASC
    `).all();

    const transfers = db.prepare(`
      SELECT wt.id, w.name as walletName, wt.direction, wt.amount, wt.fee_amount as feeAmount, wt.net_amount as netAmount, wt.ref_type as refType, wt.reference_code as referenceCode, wt.created_at as createdAt
      FROM wallet_transactions wt
      LEFT JOIN wallets w ON w.id = wt.wallet_id
      ORDER BY wt.created_at DESC
      LIMIT 100
    `).all();

    return { wallets, transfers };
  }

  listTerminals() {
    return db.prepare(`
      SELECT t.id, t.code, t.name, t.provider, t.is_active as isActive,
             COUNT(sp.id) as paymentsCount,
             COALESCE(SUM(sp.amount), 0) as paymentsTotal
      FROM terminals t
      LEFT JOIN sale_payments sp ON sp.terminal_id = t.id
      GROUP BY t.id, t.code, t.name, t.provider, t.is_active
      ORDER BY t.name ASC
    `).all();
  }

  listExpenses(actorUserId: string) {
    this.permissionService.ensure(actorUserId, 'Expenses', 'view', 'ليس لديك صلاحية الاطلاع على قسم المصروفات');
    const categories = db.prepare(`SELECT id, name FROM expense_categories ORDER BY name ASC`).all();
    const items = db.prepare(`
      SELECT e.id, ec.name as categoryName, cb.name as cashboxName, e.amount, e.note, e.created_at as createdAt
      FROM expenses e
      LEFT JOIN expense_categories ec ON ec.id = e.category_id
      LEFT JOIN cashboxes cb ON cb.id = e.cashbox_id
      ORDER BY e.created_at DESC
      LIMIT 100
    `).all();
    const summary = db.prepare(`SELECT COUNT(*) as count, COALESCE(SUM(amount), 0) as total FROM expenses`).get() as { count: number; total: number };
    return { categories, items, summary };
  }

  getCashboxOverview() {
    return getCashboxOverviewData();
  }

  getMainCashboxOverview() {
    return getMainCashboxOverviewData();
  }

  getDrawerSettlementOverview() {
    return getDrawerSettlementOverviewData();
  }

  getPerfumeOverview(actorUserId = '') {
    this.permissionService.ensure(actorUserId, 'Perfumes', 'view', 'ليس لديك صلاحية الاطلاع على قسم العطور');
    const brands = db.prepare(`
      SELECT id, code, name, origin_country as originCountry, notes, is_active as isActive, created_at as createdAt
      FROM perfume_brands
      ORDER BY COALESCE(is_active, 1) DESC, name ASC
    `).all();

    const perfumes = db.prepare(`
      SELECT pi.id, pi.code, pi.name, pi.category, pi.fragrance_family as fragranceFamily,
             pi.concentration_type as concentrationType, pi.gender_target as genderTarget, pi.launch_year as launchYear,
             pi.brand_id as brandId, COALESCE(pb.name, 'بدون براند') as brandName,
             pi.notes, pi.is_active as isActive, pi.created_at as createdAt
      FROM perfume_items pi
      LEFT JOIN perfume_brands pb ON pb.id = pi.brand_id
      ORDER BY COALESCE(pi.is_active, 1) DESC, pi.name ASC
    `).all();

    const sizes = db.prepare(`
      SELECT ps.id, ps.perfume_id as perfumeId, ps.size_ml as sizeMl, ps.barcode, ps.price,
             ps.bottle_cost as bottleCost, ps.sprayer_cost as sprayerCost, ps.cap_cost as capCost,
             ps.box_cost as boxCost, ps.label_cost as labelCost,
             bottleBatch.id as bottleBatchId, sprayerBatch.id as sprayerBatchId, capBatch.id as capBatchId,
             boxBatch.id as boxBatchId, labelBatch.id as labelBatchId,
             (COALESCE(ps.bottle_cost, 0) + COALESCE(ps.sprayer_cost, 0) + COALESCE(ps.cap_cost, 0) + COALESCE(ps.box_cost, 0) + COALESCE(ps.label_cost, 0)) as packagingCostPerUnit,
             ps.product_id as productId, COALESCE(ib.qty_on_hand, 0) as stock,
             p.cost_price as unitCost, p.name as productName
      FROM perfume_sizes ps
      LEFT JOIN products p ON p.id = ps.product_id
      LEFT JOIN inventory_balances ib ON ib.product_id = ps.product_id AND ib.warehouse_id = 'wh-main'
      LEFT JOIN perfume_packaging_batches bottleBatch ON bottleBatch.size_id = ps.id AND bottleBatch.component_type = 'bottle' AND bottleBatch.is_active = 1 AND bottleBatch.is_default = 1
      LEFT JOIN perfume_packaging_batches sprayerBatch ON sprayerBatch.size_id = ps.id AND sprayerBatch.component_type = 'sprayer' AND sprayerBatch.is_active = 1 AND sprayerBatch.is_default = 1
      LEFT JOIN perfume_packaging_batches capBatch ON capBatch.size_id = ps.id AND capBatch.component_type = 'cap' AND capBatch.is_active = 1 AND capBatch.is_default = 1
      LEFT JOIN perfume_packaging_batches boxBatch ON boxBatch.size_id = ps.id AND boxBatch.component_type = 'box' AND boxBatch.is_active = 1 AND boxBatch.is_default = 1
      LEFT JOIN perfume_packaging_batches labelBatch ON labelBatch.size_id = ps.id AND labelBatch.component_type = 'label' AND labelBatch.is_active = 1 AND labelBatch.is_default = 1
      ORDER BY ps.size_ml ASC
    `).all();

    const rawMaterials = db.prepare(`
      SELECT id, name, material_type as materialType, unit_name as unitName,
             internal_code as internalCode, supplier_name as supplierName,
             origin_country as originCountry, batch_no as batchNo,
             cost_per_ml as costPerMl, stock_ml as stockMl, min_stock_ml as minStockMl, notes
      FROM perfume_raw_materials_v2
      ORDER BY material_type ASC, name ASC
    `).all();


    const packagingBatches = db.prepare(`
      SELECT pb.id, pb.size_id as sizeId, ps.perfume_id as perfumeId, pi.name as perfumeName, ps.size_ml as sizeMl,
             pb.component_type as componentType, pb.supplier_name as supplierName, pb.batch_no as batchNo,
             pb.purchase_date as purchaseDate, pb.unit_cost as unitCost, pb.purchased_units as purchasedUnits,
             pb.remaining_units as remainingUnits, pb.notes, pb.is_active as isActive, pb.is_default as isDefault,
             pb.created_at as createdAt
      FROM perfume_packaging_batches pb
      INNER JOIN perfume_sizes ps ON ps.id = pb.size_id
      INNER JOIN perfume_items pi ON pi.id = ps.perfume_id
      ORDER BY pb.created_at DESC
    `).all();

    const supplyDocuments = db.prepare(`
      SELECT id, supplier_name as supplierName, purchase_date as purchaseDate, notes, status,
             created_at as createdAt, updated_at as updatedAt, posted_at as postedAt
      FROM perfume_supply_documents
      ORDER BY created_at DESC
    `).all();

    const supplyDocumentLines = db.prepare(`
      SELECT l.id, l.document_id as documentId, l.line_type as lineType,
             l.existing_material_id as existingMaterialId,
             l.raw_name as rawName, l.material_type as materialType, l.internal_code as internalCode,
             l.origin_country as originCountry, l.batch_no as batchNo, l.raw_cost_per_ml as rawCostPerMl,
             l.raw_quantity_ml as rawQuantityMl, l.raw_min_stock_ml as rawMinStockMl,
             l.size_id as sizeId,
             CASE WHEN l.size_id IS NOT NULL THEN pi.name || ' — ' || CAST(ps.size_ml AS TEXT) || 'ml' ELSE NULL END as sizeLabel,
             l.component_type as componentType, l.packaging_unit_cost as packagingUnitCost,
             l.packaging_quantity_units as packagingQuantityUnits, l.make_default as makeDefault,
             l.notes, l.created_at as createdAt
      FROM perfume_supply_document_lines l
      LEFT JOIN perfume_sizes ps ON ps.id = l.size_id
      LEFT JOIN perfume_items pi ON pi.id = ps.perfume_id
      ORDER BY l.created_at ASC
    `).all();

    const formulas = db.prepare(`
      SELECT pf.id, pf.perfume_id as perfumeId, pf.cost_per_ml as costPerMl, pf.updated_at as updatedAt
      FROM perfume_formulas_v2 pf
      ORDER BY pf.updated_at DESC
    `).all();

    const formulaLines = db.prepare(`
      SELECT pfl.formula_id as formulaId, pfl.material_id as materialId, prm.name as materialName,
             prm.material_type as materialType, pfl.percentage
      FROM perfume_formula_lines_v2 pfl
      LEFT JOIN perfume_raw_materials_v2 prm ON prm.id = pfl.material_id
      ORDER BY pfl.formula_id ASC, pfl.sort_order ASC
    `).all();

    const productions = db.prepare(`
      SELECT pp.id, pp.batch_no as batchNo, pp.perfume_id as perfumeId, pi.name as perfumeName,
             pp.size_id as sizeId, ps.size_ml as sizeMl, pp.quantity_bottles as quantityBottles,
             pp.target_output_ml as targetOutputMl, pp.actual_output_ml as actualOutputMl,
             pp.loss_percent as lossPercent, pp.loss_ml as lossMl, pp.loss_cost_total as lossCostTotal,
             pp.consumed_liquid_ml as consumedLiquidMl, pp.effective_yield_percent as effectiveYieldPercent,
             pp.notes, pp.total_cost as totalCost, pp.liquid_cost_total as liquidCostTotal,
             pp.bottle_cost_per_unit as bottleCostPerUnit, pp.bottle_cost_total as bottleCostTotal,
             pp.packaging_cost_per_unit as packagingCostPerUnit, pp.packaging_cost_total as packagingCostTotal,
             pp.sprayer_cost_total as sprayerCostTotal, pp.cap_cost_total as capCostTotal,
             pp.box_cost_total as boxCostTotal, pp.label_cost_total as labelCostTotal,
             pp.bottle_batch_id as bottleBatchId, pp.sprayer_batch_id as sprayerBatchId,
             pp.cap_batch_id as capBatchId, pp.box_batch_id as boxBatchId, pp.label_batch_id as labelBatchId,
             pp.cost_per_ml as costPerMl, pp.unit_cost as unitCost,
             pr.actual_quantity_bottles as reconciledQuantityBottles,
             pr.actual_output_ml as reconciledOutputMl,
             pr.actual_loss_ml as reconciledLossMl,
             pr.inventory_adjustment_qty as inventoryAdjustmentQty,
             pr.updated_at as reconciledAt,
             pr.notes as reconciliationNotes,
             pp.created_at as createdAt
      FROM perfume_production_batches_v2 pp
      LEFT JOIN perfume_items pi ON pi.id = pp.perfume_id
      LEFT JOIN perfume_sizes ps ON ps.id = pp.size_id
      LEFT JOIN perfume_production_reconciliations pr ON pr.production_id = pp.id
      ORDER BY pp.created_at DESC
      LIMIT 100
    `).all();

    const recommendations = db.prepare(`
      SELECT pr.id, pr.perfume_id as perfumeId, source.name as perfumeName,
             pr.recommended_perfume_id as recommendedPerfumeId, target.name as recommendedPerfumeName,
             pr.score, pr.reason
      FROM perfume_recommendations_v2 pr
      LEFT JOIN perfume_items source ON source.id = pr.perfume_id
      LEFT JOIN perfume_items target ON target.id = pr.recommended_perfume_id
      ORDER BY source.name ASC, pr.score DESC
    `).all();

    const topSelling = db.prepare(`
      SELECT pi.name as perfumeName, ps.size_ml as sizeMl,
             COALESCE(SUM(si.qty), 0) as qtySold,
             COALESCE(SUM(si.line_total), 0) as revenue,
             COALESCE(SUM(si.qty * p.cost_price), 0) as estimatedCost,
             COALESCE(SUM(si.line_total - (si.qty * p.cost_price)), 0) as profit
      FROM perfume_sizes ps
      INNER JOIN perfume_items pi ON pi.id = ps.perfume_id
      INNER JOIN products p ON p.id = ps.product_id
      LEFT JOIN sale_items si ON si.product_id = ps.product_id
      GROUP BY ps.id
      ORDER BY qtySold DESC, revenue DESC
      LIMIT 10
    `).all() as TopSellingPerfumeRow[];

    const productionSummary = db.prepare(`
      SELECT COALESCE(COUNT(pp.id), 0) as batches,
             COALESCE(SUM(pp.total_cost), 0) as productionCost,
             COALESCE(SUM(pp.quantity_bottles), 0) as producedBottles,
             COALESCE(SUM(COALESCE(pr.actual_loss_ml, pp.loss_ml)), 0) as totalLossMl,
             COALESCE(SUM(pp.loss_cost_total), 0) as totalLossCost
      FROM perfume_production_batches_v2 pp
      LEFT JOIN perfume_production_reconciliations pr ON pr.production_id = pp.id
    `).get() as { batches: number; productionCost: number; producedBottles: number; totalLossMl: number; totalLossCost: number };

    const rawStockAlerts = db.prepare(`
      SELECT COUNT(*) as count
      FROM perfume_raw_materials_v2
      WHERE stock_ml <= min_stock_ml
    `).get() as { count: number };

    return {
      brands,
      perfumes,
      sizes,
      packagingBatches,
      rawMaterials,
      supplyDocuments,
      supplyDocumentLines,
      formulas,
      formulaLines,
      productions,
      recommendations,
      reports: {
        topSelling,
        productionCost: productionSummary.productionCost,
        producedBottles: productionSummary.producedBottles,
        totalLossMl: productionSummary.totalLossMl,
        totalLossCost: productionSummary.totalLossCost,
        batches: productionSummary.batches,
        rawStockAlerts: rawStockAlerts.count,
        totalProfit: topSelling.reduce((sum, row) => sum + Number(row.profit ?? 0), 0)
      }
    };
  }

  listRepairs() {
    const items = db.prepare(`
      WITH payment_totals AS (
        SELECT repair_id, COALESCE(SUM(amount), 0) as paidAmount
        FROM repair_payments
        GROUP BY repair_id
      )
      SELECT r.id, r.repair_no as repairNo, r.public_tracking_code as publicTrackingCode, r.customer_id as customerId, COALESCE(c.name, 'عميل غير معروف') as customerName,
             r.device_name as deviceName, r.issue_description as issueDescription, r.status, r.estimated_cost as estimatedCost,
             COALESCE(pt.paidAmount, 0) as paidAmount,
             MAX(0, r.estimated_cost - COALESCE(pt.paidAmount, 0)) as remainingAmount,
             r.created_at as createdAt, r.delivered_at as deliveredAt
      FROM repairs r
      LEFT JOIN customers c ON c.id = r.customer_id
      LEFT JOIN payment_totals pt ON pt.repair_id = r.id
      ORDER BY r.created_at DESC
      LIMIT 100
    `).all();

    const history = db.prepare(`
      SELECT rsh.id, rsh.repair_id as repairId, rsh.old_status as oldStatus, rsh.new_status as newStatus, rsh.note, rsh.changed_at as changedAt
      FROM repair_status_history rsh
      ORDER BY rsh.changed_at DESC
      LIMIT 100
    `).all();

    const payments = db.prepare(`
      SELECT rp.id, rp.repair_id as repairId, rp.amount, rp.method, rp.note, rp.created_at as createdAt,
             rp.cashbox_id as cashboxId, rp.wallet_id as walletId, rp.terminal_id as terminalId,
             u.full_name as createdByName, r.repair_no as repairNo,
             cb.name as cashboxName, w.name as walletName, t.name as terminalName
      FROM repair_payments rp
      LEFT JOIN users u ON u.id = rp.created_by
      LEFT JOIN repairs r ON r.id = rp.repair_id
      LEFT JOIN cashboxes cb ON cb.id = rp.cashbox_id
      LEFT JOIN wallets w ON w.id = rp.wallet_id
      LEFT JOIN terminals t ON t.id = rp.terminal_id
      ORDER BY rp.created_at DESC
      LIMIT 100
    `).all();

    return { items, history, payments };
  }


  estimateCampaignAudience(segmentJson = '{}') {
    return estimateCampaignAudienceQuery(segmentJson);
  }

  listCampaigns() {
    return listCampaignsQuery();
  }

  listSalesStaff() {
    return listSalesStaffQuery();
  }

  listSales(search = '') {
    return listSalesQuery(search);
  }

  getSaleDetails(saleId: string) {
    return getSaleDetailsQuery(saleId);
  }


  private buildFinancialConsistencyReview(filters?: unknown) {
    return buildFinancialConsistencyReview(filters as any);
  }

  private getFinancialConsistencyOverview(filters?: unknown) {
    return getFinancialConsistencyOverview(filters as any);
  }

  getFinancialConsistencyReview(filters?: unknown) {
    return this.buildFinancialConsistencyReview(filters as any);
  }


  getPurchasesOverview() {
    return getPurchasesOverviewData();
  }

  getDocumentOutputLogs(docType: string, entityId: string) {
    return db.prepare(`
      SELECT id, doc_type as docType, entity_id as entityId, output_kind as outputKind, actor_user_id as actorUserId,
             file_name as fileName, file_path as filePath, metadata_json as metadataJson, created_at as createdAt
      FROM document_output_logs
      WHERE doc_type = ? AND entity_id = ?
      ORDER BY created_at DESC
      LIMIT 50
    `).all(docType, entityId).map((row) => ({
      ...(row as DocumentOutputLogRow),
      metadata: parseJsonSafely<Record<string, unknown> | null>((row as DocumentOutputLogRow).metadataJson, null)
    })) as Array<DocumentOutputLogRow & { metadata: Record<string, unknown> | null }>;
  }

  getInvoiceArchiveOverview(input: InvoiceArchiveFilters | string = '') {
    const normalized = typeof input === 'string' ? { search: input } : (input ?? {});
    const search = String(normalized.search ?? '').trim();
    const docType = String(normalized.docType ?? '').trim();
    const status = String(normalized.status ?? '').trim();
    const from = String(normalized.from ?? '').trim();
    const to = String(normalized.to ?? '').trim();
    const party = String(normalized.party ?? '').trim();
    const page = clampPositiveInt((normalized as InvoiceArchiveFilters).page, 1, 1, 9999);
    const pageSize = clampPositiveInt((normalized as InvoiceArchiveFilters).pageSize, 30, 10, 100);
    const like = `%${search}%`;

    const baseSql = `
      SELECT * FROM (
        SELECT 'sale' as docType, s.id, s.invoice_no as docNo,
               CASE WHEN c.id IS NULL OR COALESCE(c.is_anonymous, 0) = 1 OR COALESCE(c.customer_mode, 'registered') = 'anonymous' THEN 'بيع سريع' ELSE c.name END as partyName,
               st.id as staffId, st.name as staffName,
               s.total, s.status, s.created_at as createdAt, COUNT(si.id) as linesCount
        FROM sales s
        LEFT JOIN customers c ON c.id = s.customer_id
        LEFT JOIN staff st ON st.id = s.staff_id
        LEFT JOIN sale_items si ON si.sale_id = s.id
        WHERE (s.invoice_no LIKE ? OR COALESCE(c.name, '') LIKE ? OR COALESCE(st.name, '') LIKE ?)
        GROUP BY s.id, s.invoice_no, c.name, st.id, st.name, s.total, s.status, s.created_at
        UNION ALL
        SELECT 'return' as docType, r.id, r.return_no as docNo,
               CASE WHEN c.id IS NULL OR COALESCE(c.is_anonymous, 0) = 1 OR COALESCE(c.customer_mode, 'registered') = 'anonymous' THEN 'بيع سريع' ELSE c.name END as partyName,
               NULL as staffId, NULL as staffName,
               r.total, 'posted' as status, r.created_at as createdAt, COUNT(ri.id) as linesCount
        FROM returns r
        LEFT JOIN customers c ON c.id = r.customer_id
        LEFT JOIN return_items ri ON ri.return_id = r.id
        WHERE (r.return_no LIKE ? OR COALESCE(c.name, '') LIKE ?)
        GROUP BY r.id, r.return_no, c.name, r.total, r.created_at
        UNION ALL
        SELECT 'purchase' as docType, p.id, p.purchase_no as docNo, COALESCE(s.name, '') as partyName,
               NULL as staffId, NULL as staffName,
               p.total, p.status, p.posted_at as createdAt, COUNT(pi.id) as linesCount
        FROM purchases p
        LEFT JOIN suppliers s ON s.id = p.supplier_id
        LEFT JOIN purchase_items pi ON pi.purchase_id = p.id
        WHERE (p.purchase_no LIKE ? OR COALESCE(s.name, '') LIKE ?)
        GROUP BY p.id, p.purchase_no, s.name, p.total, p.status, p.posted_at
        UNION ALL
        SELECT 'supplier_return' as docType, sr.id, sr.return_no as docNo, COALESCE(s.name, '') as partyName,
               NULL as staffId, NULL as staffName,
               sr.total, 'posted' as status, sr.created_at as createdAt, COUNT(sri.id) as linesCount
        FROM supplier_returns sr
        LEFT JOIN suppliers s ON s.id = sr.supplier_id
        LEFT JOIN supplier_return_items sri ON sri.supplier_return_id = sr.id
        WHERE (sr.return_no LIKE ? OR COALESCE(s.name, '') LIKE ?)
        GROUP BY sr.id, sr.return_no, s.name, sr.total, sr.created_at
      ) docs
    `;
    const baseParams: SqlParam[] = [like, like, like, like, like, like, like, like, like];
    const where: string[] = [];
    const whereParams: SqlParam[] = [];
    if (docType) { where.push(`docType = ?`); whereParams.push(docType); }
    if (status) { where.push(`status = ?`); whereParams.push(status); }
    if (party) { where.push(`COALESCE(partyName, '') LIKE ?`); whereParams.push(`%${party}%`); }
    if (from) { where.push(`substr(createdAt, 1, 10) >= ?`); whereParams.push(from); }
    if (to) { where.push(`substr(createdAt, 1, 10) <= ?`); whereParams.push(to); }
    const whereSql = where.length ? ` WHERE ${where.join(' AND ')}` : '';
    const aggregate = db.prepare(`
      SELECT
        COUNT(*) as documentsCount,
        COALESCE(SUM(CASE WHEN docType = 'sale' THEN total ELSE 0 END), 0) as salesTotal,
        COALESCE(SUM(CASE WHEN docType = 'purchase' THEN total ELSE 0 END), 0) as purchasesTotal,
        COALESCE(SUM(CASE WHEN docType IN ('return', 'supplier_return') THEN total ELSE 0 END), 0) as returnsTotal
      FROM (${baseSql}${whereSql})
    `).get(...baseParams, ...whereParams) as InvoiceArchiveSummaryRow;
    const offset = (page - 1) * pageSize;
    const documents = db.prepare(`${baseSql}${whereSql} ORDER BY createdAt DESC LIMIT ? OFFSET ?`).all(...baseParams, ...whereParams, pageSize, offset) as InvoiceArchiveDocumentRow[];
    const total = Number(aggregate.documentsCount ?? 0);
    return {
      documents,
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
      summary: {
        documentsCount: total,
        salesTotal: Number(aggregate.salesTotal ?? 0),
        purchasesTotal: Number(aggregate.purchasesTotal ?? 0),
        returnsTotal: Number(aggregate.returnsTotal ?? 0)
      }
    };
  }

  getArchiveDocument(docType: string, entityId: string, options: { includeOutputLogs?: boolean } = {}) {
    if (docType === 'sale') {
      const sale = db.prepare(`
        SELECT s.id, s.invoice_no as docNo, s.total, s.status, s.created_at as createdAt,
               CASE WHEN c.id IS NULL OR COALESCE(c.is_anonymous, 0) = 1 OR COALESCE(c.customer_mode, 'registered') = 'anonymous' THEN 'بيع سريع' ELSE c.name END as partyName,
               COALESCE(c.phone, '') as phone,
               COALESCE(c.whatsapp, '') as whatsapp, st.id as staffId, st.name as staffName
        FROM sales s
        LEFT JOIN customers c ON c.id = s.customer_id
        LEFT JOIN staff st ON st.id = s.staff_id
        WHERE s.id = ?
      `).get(entityId) as ArchiveDocumentHeader | undefined;
      const lines = db.prepare(`
        SELECT sku_snapshot as sku, name_snapshot as name, qty, price, discount_total as discountTotal, line_total as lineTotal
        FROM sale_items WHERE sale_id = ? ORDER BY rowid ASC
      `).all(entityId);
      const payments = db.prepare(`SELECT method, amount, wallet_id as walletId, terminal_id as terminalId, NULL as cashboxId, reference_code as referenceCode FROM sale_payments WHERE sale_id = ? ORDER BY rowid ASC`).all(entityId);
      return { header: sale, lines, payments, outputLogs: options.includeOutputLogs === false ? [] : this.getDocumentOutputLogs('sale', entityId) };
    }
    if (docType === 'return') {
      const header = db.prepare(`
        SELECT r.id, r.return_no as docNo, r.total, 'posted' as status, r.created_at as createdAt,
               CASE WHEN c.id IS NULL OR COALESCE(c.is_anonymous, 0) = 1 OR COALESCE(c.customer_mode, 'registered') = 'anonymous' THEN 'بيع سريع' ELSE c.name END as partyName,
               r.refund_method as refundMethod
        FROM returns r LEFT JOIN customers c ON c.id = r.customer_id WHERE r.id = ?
      `).get(entityId) as ArchiveDocumentHeader | undefined;
      const lines = db.prepare(`
        SELECT si.sku_snapshot as sku, si.name_snapshot as name, ri.qty, ri.refund_total as lineTotal
        FROM return_items ri JOIN sale_items si ON si.id = ri.sale_item_id
        WHERE ri.return_id = ? ORDER BY ri.rowid ASC
      `).all(entityId);
      return { header, lines, payments: [], outputLogs: options.includeOutputLogs === false ? [] : this.getDocumentOutputLogs('return', entityId) };
    }
    if (docType === 'purchase') { const payload = this.getPurchaseDetails(entityId); return { ...payload, outputLogs: options.includeOutputLogs === false ? [] : this.getDocumentOutputLogs('purchase', entityId) }; }
    if (docType === 'supplier_return') {
      const header = db.prepare(`
        SELECT sr.id, sr.return_no as docNo, sr.total, 'posted' as status, sr.created_at as createdAt,
               s.name as partyName, sr.refund_method as refundMethod, p.purchase_no as purchaseNo
        FROM supplier_returns sr
        LEFT JOIN suppliers s ON s.id = sr.supplier_id
        LEFT JOIN purchases p ON p.id = sr.purchase_id
        WHERE sr.id = ?
      `).get(entityId) as ArchiveDocumentHeader | undefined;
      const lines = db.prepare(`
        SELECT pi.sku_snapshot as sku, pi.name_snapshot as name, sri.qty, sri.refund_total as lineTotal
        FROM supplier_return_items sri JOIN purchase_items pi ON pi.id = sri.purchase_item_id
        WHERE sri.supplier_return_id = ? ORDER BY sri.rowid ASC
      `).all(entityId);
      return { header, lines, payments: [], outputLogs: options.includeOutputLogs === false ? [] : this.getDocumentOutputLogs('supplier_return', entityId) };
    }
    throw new Error('نوع المستند غير مدعوم');
  }

  getStockCountOverview() {
    const products = db.prepare(`
      SELECT p.id, p.sku, p.name, COALESCE(ib.qty_on_hand, 0) as qtyOnHand
      FROM products p
      LEFT JOIN inventory_balances ib ON ib.product_id = p.id AND ib.warehouse_id = 'wh-main'
      ORDER BY p.name ASC
      LIMIT 400
    `).all();
    const sessions = db.prepare(`
      SELECT scs.id, scs.session_no as sessionNo, scs.status, scs.note, scs.created_at as createdAt, scs.posted_at as postedAt,
             COUNT(scl.id) as linesCount,
             COALESCE(SUM(CASE WHEN scl.variance_qty != 0 THEN 1 ELSE 0 END), 0) as varianceLines,
             COALESCE(SUM(scl.variance_qty), 0) as totalVariance
      FROM stock_count_sessions scs
      LEFT JOIN stock_count_lines scl ON scl.session_id = scs.id
      GROUP BY scs.id, scs.session_no, scs.status, scs.note, scs.created_at, scs.posted_at
      ORDER BY scs.created_at DESC
      LIMIT 80
    `).all();
    return { products, sessions };
  }

  getBarcodeOverview(search = '') {
    const configRow = db.prepare(`SELECT value_json as valueJson FROM app_settings WHERE key = 'barcode.config'`).get() as { valueJson?: string } | undefined;
    const config = configRow?.valueJson ? JSON.parse(configRow.valueJson) : { prefix: '6223000', next: 1, paperType: 'A4', defaultQty: 1 };
    const like = `%${search.trim()}%`;
    const products = db.prepare(`
      SELECT p.id, p.sku, p.name, p.price_retail as price, COALESCE(pb.code, '') as barcode,
        COALESCE((SELECT pma.asset_path FROM product_marketing_assets pma WHERE pma.product_id = p.id AND pma.asset_kind = 'image' AND pma.is_primary = 1 ORDER BY pma.sort_order ASC, pma.created_at DESC LIMIT 1), (SELECT pma.asset_path FROM product_marketing_assets pma WHERE pma.product_id = p.id AND pma.asset_kind = 'image' ORDER BY pma.sort_order ASC, pma.created_at ASC LIMIT 1), (SELECT pi.file_path FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.sort_order ASC, rowid ASC LIMIT 1), '') as imagePath
      FROM products p
      LEFT JOIN product_barcodes pb ON pb.product_id = p.id AND pb.is_primary = 1
      WHERE p.name LIKE ? OR p.sku LIKE ? OR COALESCE(pb.code, '') LIKE ?
      ORDER BY p.name ASC
      LIMIT 250
    `).all(like, like, like);
    const missingCount = db.prepare(`
      SELECT COUNT(*) as count
      FROM products p
      LEFT JOIN product_barcodes pb ON pb.product_id = p.id AND pb.is_primary = 1
      WHERE pb.id IS NULL
    `).get() as { count: number };
    return { config, products, missingCount: missingCount.count ?? 0 };
  }

  getLoyaltyOverview() {
    const setting = db.prepare(`SELECT value_json as valueJson FROM app_settings WHERE key = 'loyalty.config'`).get() as { valueJson?: string } | undefined;
    const config = setting?.valueJson ? JSON.parse(setting.valueJson) : { amountPerPoint: 10, pointValue: 0.05, enabled: false };
    const topCustomers = db.prepare(`
      SELECT id, name, loyalty_points as loyaltyPoints, balance
      FROM customers
      ORDER BY loyalty_points DESC, name ASC
      LIMIT 20
    `).all();
    const recentLedger = db.prepare(`
      SELECT ll.id, c.name as customerName, ll.entry_type as entryType, ll.points_delta as pointsDelta,
             ll.points_after as pointsAfter, ll.reason, ll.ref_type as refType, ll.created_at as createdAt
      FROM loyalty_ledgers ll
      JOIN customers c ON c.id = ll.customer_id
      ORDER BY ll.created_at DESC
      LIMIT 120
    `).all();
    const totals = db.prepare(`
      SELECT COALESCE(SUM(CASE WHEN points_delta > 0 THEN points_delta ELSE 0 END), 0) as earned,
             COALESCE(SUM(CASE WHEN points_delta < 0 THEN ABS(points_delta) ELSE 0 END), 0) as redeemed
      FROM loyalty_ledgers
    `).get() as { earned: number; redeemed: number };
    return { config, topCustomers, recentLedger, totals };
  }


  getFinanceOverview(filters?: unknown) {
    return getFinanceOverviewData(filters as any);
  }

  getReportsOverview(filters?: unknown) {
    const consistency = this.getFinancialConsistencyOverview(filters as any);
    return getReportsOverviewData(consistency, filters as any);
  }

  getReportDrilldown(metricKey: string, filters?: unknown) {
    return getReportDrilldownData(metricKey, filters as any);
  }

  getSummaryOverview() {
    const consistency = this.getFinancialConsistencyOverview();
    return getSummaryOverviewData(consistency);
  }

  listAuditLogs(filters?: AuditListFilters) {
    const page = clampPositiveInt(filters?.page, 1, 1, 100000);
    const pageSize = clampPositiveInt(filters?.pageSize, 50, 10, 200);
    const search = String(filters?.search ?? '').trim();
    const moduleKey = String(filters?.moduleKey ?? '').trim();
    const actionType = String(filters?.actionType ?? '').trim();
    const actorUserId = String(filters?.actorUserId ?? '').trim();
    const entityType = String(filters?.entityType ?? '').trim();
    const from = String(filters?.from ?? '').trim();
    const to = String(filters?.to ?? '').trim();

    const where: string[] = [];
    const params: SqlParam[] = [];

    if (moduleKey) {
      where.push('a.module_key = ?');
      params.push(moduleKey);
    }
    if (actionType) {
      where.push('a.action_type = ?');
      params.push(actionType);
    }
    if (actorUserId) {
      where.push('a.actor_user_id = ?');
      params.push(actorUserId);
    }
    if (entityType) {
      where.push('a.entity_type = ?');
      params.push(entityType);
    }
    if (from) {
      where.push('substr(a.created_at, 1, 10) >= ?');
      params.push(from);
    }
    if (to) {
      where.push('substr(a.created_at, 1, 10) <= ?');
      params.push(to);
    }
    if (search) {
      where.push(`(
        a.module_key LIKE ? OR
        a.action_type LIKE ? OR
        a.entity_type LIKE ? OR
        a.entity_id LIKE ? OR
        COALESCE(a.metadata_json, '') LIKE ? OR
        COALESCE(a.before_json, '') LIKE ? OR
        COALESCE(a.after_json, '') LIKE ? OR
        COALESCE(u.full_name, '') LIKE ? OR
        COALESCE(u.username, '') LIKE ?
      )`);
      const like = `%${search}%`;
      params.push(like, like, like, like, like, like, like, like, like);
    }

    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const baseFrom = `
      FROM audit_logs a
      LEFT JOIN users u ON u.id = a.actor_user_id
      ${whereSql}
    `;

    const summary = (db.prepare(`
      SELECT
        COUNT(*) as totalLogs,
        COUNT(DISTINCT a.actor_user_id) as actorsCount,
        COUNT(DISTINCT a.module_key) as modulesCount,
        COUNT(DISTINCT a.entity_type) as entityTypesCount,
        SUM(CASE WHEN a.before_json IS NOT NULL AND a.before_json <> '' AND a.after_json IS NOT NULL AND a.after_json <> '' THEN 1 ELSE 0 END) as changedRowsCount
      ${baseFrom}
    `).get(...params) as AuditSummaryRow) ?? { totalLogs: 0, actorsCount: 0, modulesCount: 0, entityTypesCount: 0, changedRowsCount: 0 };

    const total = Number(summary.totalLogs ?? 0);
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const safePage = Math.min(page, totalPages);
    const offset = (safePage - 1) * pageSize;

    const items = db.prepare(`
      SELECT a.id, a.module_key as moduleKey, a.action_type as actionType, a.entity_type as entityType,
             a.entity_id as entityId, a.metadata_json as metadataJson, a.before_json as beforeJson, a.after_json as afterJson,
             a.created_at as createdAt, a.actor_user_id as actorUserId,
             COALESCE(u.full_name, u.username, a.actor_user_id) as actorName,
             COALESCE(u.username, a.actor_user_id) as actorUsername
      ${baseFrom}
      ORDER BY a.created_at DESC, a.rowid DESC
      LIMIT ? OFFSET ?
    `).all(...params, pageSize, offset) as AuditLogListRow[];

    const facetRows = db.prepare(`
      WITH filtered AS (
        SELECT a.module_key as moduleKey,
               a.action_type as actionType,
               a.entity_type as entityType,
               a.actor_user_id as actorUserId,
               COALESCE(u.full_name, u.username, a.actor_user_id) as actorLabel
        ${baseFrom}
      )
      SELECT 'module' as facetKind, moduleKey as value, moduleKey as label, COUNT(*) as count
      FROM filtered
      GROUP BY moduleKey
      UNION ALL
      SELECT 'action' as facetKind, actionType as value, actionType as label, COUNT(*) as count
      FROM filtered
      GROUP BY actionType
      UNION ALL
      SELECT 'actor' as facetKind, actorUserId as value, actorLabel as label, COUNT(*) as count
      FROM filtered
      GROUP BY actorUserId, actorLabel
      UNION ALL
      SELECT 'entityType' as facetKind, entityType as value, entityType as label, COUNT(*) as count
      FROM filtered
      GROUP BY entityType
    `).all(...params) as Array<{ facetKind: 'module' | 'action' | 'actor' | 'entityType'; value: string; label: string; count: number }>;

    const modules = facetRows.filter((row) => row.facetKind === 'module' && row.value)
      .sort((a, b) => (Number(b.count) - Number(a.count)) || String(a.value).localeCompare(String(b.value)))
      .slice(0, 20)
      .map((row) => ({ value: row.value, count: Number(row.count ?? 0) }));

    const actions = facetRows.filter((row) => row.facetKind === 'action' && row.value)
      .sort((a, b) => (Number(b.count) - Number(a.count)) || String(a.value).localeCompare(String(b.value)))
      .slice(0, 20)
      .map((row) => ({ value: row.value, count: Number(row.count ?? 0) }));

    const actors = facetRows.filter((row) => row.facetKind === 'actor' && row.value)
      .sort((a, b) => (Number(b.count) - Number(a.count)) || String(a.label).localeCompare(String(b.label)))
      .slice(0, 20)
      .map((row) => ({ value: row.value, label: row.label, count: Number(row.count ?? 0) }));

    const entityTypes = facetRows.filter((row) => row.facetKind === 'entityType' && row.value)
      .sort((a, b) => (Number(b.count) - Number(a.count)) || String(a.value).localeCompare(String(b.value)))
      .slice(0, 20)
      .map((row) => ({ value: row.value, count: Number(row.count ?? 0) }));

    return {
      items,
      total,
      page: safePage,
      pageSize,
      totalPages,
      summary: {
        totalLogs: Number(summary.totalLogs ?? 0),
        actorsCount: Number(summary.actorsCount ?? 0),
        modulesCount: Number(summary.modulesCount ?? 0),
        entityTypesCount: Number(summary.entityTypesCount ?? 0),
        changedRowsCount: Number(summary.changedRowsCount ?? 0)
      },
      facets: { modules, actions, actors, entityTypes }
    };
  }

  getAuditLogDetails(auditLogId: string) {
    const row = db.prepare(`
      SELECT a.id, a.module_key as moduleKey, a.action_type as actionType, a.entity_type as entityType,
             a.entity_id as entityId, a.metadata_json as metadataJson, a.before_json as beforeJson, a.after_json as afterJson,
             a.created_at as createdAt, a.actor_user_id as actorUserId,
             COALESCE(u.full_name, u.username, a.actor_user_id) as actorName,
             COALESCE(u.username, a.actor_user_id) as actorUsername
      FROM audit_logs a
      LEFT JOIN users u ON u.id = a.actor_user_id
      WHERE a.id = ?
    `).get(auditLogId) as AuditLogListRow | undefined;
    if (!row) throw new Error('سجل التدقيق غير موجود');

    const related = db.prepare(`
      SELECT id, action_type as actionType, created_at as createdAt
      FROM audit_logs
      WHERE entity_type = ? AND entity_id = ? AND id <> ?
      ORDER BY created_at DESC, rowid DESC
      LIMIT 12
    `).all(row.entityType, row.entityId, row.id) as Array<{ id: string; actionType: string; createdAt: string }>;

    const parseJson = (value?: string | null) => {
      if (!value) return null;
      try {
        return parseJsonSafely<unknown>(value, null);
      } catch {
        return null;
      }
    };

    const beforeObj = parseJson(row.beforeJson);
    const afterObj = parseJson(row.afterJson);
    const beforeRecord = beforeObj && typeof beforeObj === 'object' ? (beforeObj as Record<string, unknown>) : {};
    const afterRecord = afterObj && typeof afterObj === 'object' ? (afterObj as Record<string, unknown>) : {};
    const changedKeys = Array.from(new Set([
      ...Object.keys(beforeRecord),
      ...Object.keys(afterRecord)
    ])).filter((key) => JSON.stringify(beforeRecord[key]) !== JSON.stringify(afterRecord[key]));

    return {
      ...row,
      changedKeys,
      related,
      hasStructuredDiff: Boolean(beforeObj && afterObj),
      diffCount: changedKeys.length
    };
  }

  getPurchaseDetails(purchaseId: string) {
    return getPurchaseDetailsData(purchaseId);
  }

  getStockCountSessionDetails(sessionId: string, options: { includeOutputLogs?: boolean } = {}) {
    return getStockCountSessionDetailsData(sessionId, (docType, entityId) => this.getDocumentOutputLogs(docType, entityId), options);
  }

  getCustomerDetails(customerId: string) {
    return getCustomerDetailsQuery(customerId);
  }



  getSupplierStatement(supplierId: string) {
    return getSupplierStatementData(supplierId);
  }

  getWalletTransfersOverview(actorUserId = '') {
    return getWalletTransfersOverviewData(this.permissionService, actorUserId);
  }

  getWalletTransferSettlement(filters: { from?: string; to?: string; walletId?: string; cashboxId?: string; status?: 'all' | 'posted' | 'reversed' } = {}, actorUserId = '') {
    return getWalletTransferSettlementData(this.permissionService, filters, actorUserId);
  }


  getServiceMachinesReport(filters: ServiceMachineReportFilters = {}, actorUserId = '') {
    return getServiceMachinesReportData(this.permissionService, filters, actorUserId);
  }

  getServiceMachinesOverview(actorUserId = '') {
    return getServiceMachinesOverviewData(this.permissionService, actorUserId);
  }


  getSettings() {
    const rows = db.prepare(`SELECT key, value_json as valueJson, updated_at as updatedAt FROM app_settings ORDER BY key ASC`).all() as Array<{ key: string; valueJson: string; updatedAt: string }>;
    return rows.map((row) => ({ ...row, value: parseJsonSafely<unknown>(row.valueJson, null) }));
  }

  listUsersAndRoles() {
    this.permissionService.getPermissionMatrix();
    const users = db.prepare(`
      SELECT u.id, u.username, u.full_name as fullName, u.is_active as isActive,
             GROUP_CONCAT(r.name_ar, '، ') as roles,
             GROUP_CONCAT(r.id, ',') as roleIds
      FROM users u
      LEFT JOIN user_roles ur ON ur.user_id = u.id
      LEFT JOIN roles r ON r.id = ur.role_id
      GROUP BY u.id, u.username, u.full_name, u.is_active
      ORDER BY u.username ASC
    `).all() as UserListRow[];

    const roles = db.prepare(`
      SELECT r.id, r.code, r.name_ar as nameAr, COUNT(rp.permission_id) as permissionsCount
      FROM roles r
      LEFT JOIN role_permissions rp ON rp.role_id = r.id
      GROUP BY r.id, r.code, r.name_ar
      ORDER BY r.code ASC
    `).all();

    const recentFinancialControlActions = db.prepare(`
      SELECT fca.id, fca.action_kind as actionKind, fca.rule_key as ruleKey,
             fca.target_entity_type as targetEntityType, fca.target_entity_id as targetEntityId,
             fca.target_ref_type as targetRefType, fca.target_reference_id as targetReferenceId,
             fca.status, fca.note, fca.created_at as createdAt, fca.created_by as createdBy,
             u.full_name as createdByName,
             fa.amount as adjustmentAmount,
             fa.metadata_json as adjustmentMetadataJson,
             fca.metadata_json as metadataJson,
             fca.correlation_id as correlationId
      FROM financial_control_actions fca
      LEFT JOIN users u ON u.id = fca.created_by
      LEFT JOIN financial_adjustments fa ON fa.id = fca.target_reference_id
      ORDER BY fca.created_at DESC
      LIMIT 20
    `).all() as FinancialControlActionDbRow[];

    return {
      users: users.map((row) => ({ ...row, roleIds: typeof row.roleIds === 'string' && row.roleIds.length ? row.roleIds.split(',') : [] })),
      roles,
      financialControlSnapshot: getFinancialControlSnapshot(),
      recentFinancialControlActions: recentFinancialControlActions.map((row) => {
        const mapped = mapFinancialControlActionRow(row);
        return {
          id: mapped.id,
          actionKind: mapped.actionKind,
          ruleKey: mapped.ruleKey,
          targetEntityType: mapped.targetEntityType,
          targetEntityId: mapped.targetEntityId,
          targetRefType: mapped.targetRefType,
          targetReferenceId: mapped.targetReferenceId,
          status: mapped.status,
          note: mapped.note,
          amount: mapped.amount,
          reasonCode: mapped.reasonCode,
          correlationId: mapped.correlationId,
          createdAt: mapped.createdAt,
          createdBy: mapped.createdBy,
          createdByName: mapped.createdByName
        };
      })
    };
  }

  listFinancialControlActions(filters: FinancialControlFilters = {}) {
    const page = clampPositiveInt(filters.page, 1, 1);
    const pageSize = clampPositiveInt(filters.pageSize, 20, 20, 100);
    const search = String(filters.search ?? '').trim();
    const where: string[] = [];
    const params: SqlParam[] = [];

    if (search) {
      const like = `%${search}%`;
      where.push(`(
        fca.rule_key LIKE ? OR fca.target_entity_type LIKE ? OR fca.target_entity_id LIKE ? OR
        COALESCE(fca.target_ref_type, '') LIKE ? OR COALESCE(fca.target_reference_id, '') LIKE ? OR
        COALESCE(fca.note, '') LIKE ? OR COALESCE(u.full_name, '') LIKE ? OR COALESCE(fca.created_by, '') LIKE ?
      )`);
      params.push(like, like, like, like, like, like, like, like);
    }
    if (filters.actionKind && filters.actionKind !== 'all') {
      where.push('fca.action_kind = ?');
      params.push(filters.actionKind);
    }
    if (filters.status && filters.status !== 'all') {
      where.push('fca.status = ?');
      params.push(filters.status);
    }
    if (filters.ruleKey) {
      where.push('fca.rule_key = ?');
      params.push(filters.ruleKey);
    }
    if (filters.targetEntityType) {
      where.push('fca.target_entity_type = ?');
      params.push(filters.targetEntityType);
    }

    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const totalRow = db.prepare(`
      SELECT COUNT(*) as count
      FROM financial_control_actions fca
      LEFT JOIN users u ON u.id = fca.created_by
      ${whereSql}
    `).get(...params) as { count: number } | undefined;

    const rows = db.prepare(`
      SELECT fca.id, fca.action_kind as actionKind, fca.rule_key as ruleKey,
             fca.target_entity_type as targetEntityType, fca.target_entity_id as targetEntityId,
             fca.target_ref_type as targetRefType, fca.target_reference_id as targetReferenceId,
             fca.status, fca.note, fca.created_at as createdAt, fca.created_by as createdBy,
             u.full_name as createdByName,
             fa.amount as adjustmentAmount,
             fa.metadata_json as adjustmentMetadataJson,
             fca.metadata_json as metadataJson,
             fca.correlation_id as correlationId
      FROM financial_control_actions fca
      LEFT JOIN users u ON u.id = fca.created_by
      LEFT JOIN financial_adjustments fa ON fa.id = fca.target_reference_id
      ${whereSql}
      ORDER BY fca.created_at DESC
      LIMIT ? OFFSET ?
    `).all(...params, pageSize, (page - 1) * pageSize) as FinancialControlActionDbRow[];

    const items = rows.map((row) => {
      const mapped = mapFinancialControlActionRow(row);
      return {
        id: mapped.id,
        actionKind: mapped.actionKind,
        ruleKey: mapped.ruleKey,
        targetEntityType: mapped.targetEntityType,
        targetEntityId: mapped.targetEntityId,
        targetRefType: mapped.targetRefType,
        targetReferenceId: mapped.targetReferenceId,
        status: mapped.status,
        note: mapped.note,
        amount: mapped.amount,
        reasonCode: mapped.reasonCode,
        correlationId: mapped.correlationId,
        createdAt: mapped.createdAt,
        createdBy: mapped.createdBy,
        createdByName: mapped.createdByName
      };
    });
    const total = Number(totalRow?.count ?? 0);
    return { items, total, page, pageSize, totalPages: Math.max(1, Math.ceil(total / pageSize)) };
  }

  getFinancialControlActionDetails(actionId: string) {
    const row = db.prepare(`
      SELECT fca.id, fca.action_kind as actionKind, fca.rule_key as ruleKey,
             fca.target_entity_type as targetEntityType, fca.target_entity_id as targetEntityId,
             fca.target_ref_type as targetRefType, fca.target_reference_id as targetReferenceId,
             fca.status, fca.note, fca.created_at as createdAt, fca.created_by as createdBy,
             u.full_name as createdByName,
             fa.amount as adjustmentAmount,
             fa.metadata_json as adjustmentMetadataJson,
             fca.metadata_json as metadataJson,
             fca.correlation_id as correlationId
      FROM financial_control_actions fca
      LEFT JOIN users u ON u.id = fca.created_by
      LEFT JOIN financial_adjustments fa ON fa.id = fca.target_reference_id
      WHERE fca.id = ?
      LIMIT 1
    `).get(actionId) as FinancialControlActionDbRow | undefined;
    if (!row) throw new Error('عملية التحكم المالي غير موجودة');
    const mapped = mapFinancialControlActionRow(row);
    const relatedAuditLogs = db.prepare(`
      SELECT a.id, a.action_type as actionType, a.module_key as moduleKey,
             a.entity_type as entityType, a.entity_id as entityId,
             a.created_at as createdAt,
             COALESCE(u.full_name, u.username, a.actor_user_id) as actorName,
             a.correlation_id as correlationId
      FROM audit_logs a
      LEFT JOIN users u ON u.id = a.actor_user_id
      WHERE (
        a.entity_type = ? AND a.entity_id = ?
      ) OR (
        a.correlation_id = ?
      ) OR (
        COALESCE(a.metadata_json, '') LIKE ?
      ) OR (
        ? IS NOT NULL AND COALESCE(a.metadata_json, '') LIKE ?
      )
      ORDER BY a.created_at DESC, a.rowid DESC
      LIMIT 12
    `).all(
      mapped.targetEntityType,
      mapped.targetEntityId,
      mapped.correlationId ?? null,
      `%${mapped.id}%`,
      mapped.targetReferenceId,
      mapped.targetReferenceId ? `%${mapped.targetReferenceId}%` : ''
    ) as FinancialControlRelatedAuditRow[];
    return { ...mapped, relatedAuditLogs };
  }

  getPermissionMatrix() {
    return new PermissionService().getPermissionMatrix();
  }


}

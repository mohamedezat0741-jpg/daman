import { db } from '../../db/database.js';
import { parseJsonSafely, buildReportDateFilter, type DateRangeFilter } from './shared.js';

type PurchaseDetailsHeaderRow = {
  id: string;
  docNo: string;
  status: string;
  total: number;
  subtotal: number;
  discountTotal: number;
  taxTotal: number;
  notes: string | null;
  createdAt: string;
  postedAt: string | null;
  supplierId: string | null;
  partyName: string | null;
  phone: string | null;
  whatsapp: string | null;
};

type PurchaseDetailsLineRow = {
  id: string;
  productId: string;
  sku: string;
  name: string;
  qty: number;
  cost: number;
  lineTotal: number;
};

type PurchasePaymentDetailsRow = {
  id: string;
  method: string;
  amount: number;
  cashboxId: string | null;
  walletId: string | null;
  referenceCode: string | null;
  createdAt: string;
};

type SupplierReturnDetailsRow = {
  id: string;
  returnNo: string;
  total: number;
  refundMethod: string;
  createdAt: string;
};

type StockCountSessionDetailsRow = {
  id: string;
  sessionNo: string;
  warehouseId: string | null;
  status: string;
  note: string | null;
  createdAt: string;
  postedAt: string | null;
};

type StockCountSessionLineRow = {
  id: string;
  productId: string;
  sku: string;
  name: string;
  expectedQty: number;
  countedQty: number;
  varianceQty: number;
};

type SupplierStatementRow = {
  id: string;
  code: string;
  name: string;
  phone: string | null;
  whatsapp: string | null;
  balance: number;
  notes: string | null;
  tagsJson: string;
  createdAt: string;
};

type SupplierLedgerRow = {
  id: string;
  entryType: string;
  amount: number;
  balanceAfter: number;
  refType: string | null;
  refId: string | null;
  createdAt: string;
};

type SupplierPurchaseRow = {
  id: string;
  purchaseNo: string;
  status: string;
  total: number;
  createdAt: string;
};

type DocumentOutputLogRow = {
  id: string;
  docType: string;
  entityId: string;
  outputKind: string;
  actorUserId: string | null;
  fileName: string | null;
  filePath: string | null;
  metadataJson: string | null;
  createdAt: string;
};

export function listProductsData(search = '') {
  const like = `%${search.trim()}%`;
  return db.prepare(`
    WITH inventory_totals AS (
      SELECT product_id, COALESCE(SUM(qty_on_hand), 0) as qtyOnHand
      FROM inventory_balances
      GROUP BY product_id
    ),
    location_totals AS (
      SELECT
        pl.product_id,
        COALESCE(SUM(pl.quantity), 0) as assignedQty,
        GROUP_CONCAT(sl.code, ', ') as productLocationCodes,
        MAX(CASE WHEN pl.is_primary = 1 THEN sl.code ELSE NULL END) as primaryLocationCode,
        MAX(CASE WHEN pl.is_primary = 1 THEN sl.name ELSE NULL END) as primaryLocationName
      FROM product_locations pl
      JOIN storage_locations sl ON sl.id = pl.location_id
      WHERE sl.status <> 'archived'
      GROUP BY pl.product_id
    )
    SELECT
      p.id, p.sku, p.name, p.short_name as shortName, p.category_id as categoryId, c.name as categoryName,
      p.product_type as productType, p.unit_name as unitName, p.purchase_unit_name as purchaseUnitName,
      p.sale_unit_name as saleUnitName, p.brand_name as brandName, p.supplier_name as supplierName,
      p.price_retail as price, p.price_wholesale as wholesalePrice, p.cost_price as costPrice,
      p.tax_rate as taxRate, p.min_stock as minStock, p.reorder_qty as reorderQty, COALESCE(inv.qtyOnHand, 0) as qtyOnHand,
      COALESCE(pb.code, '') as barcode, p.alternate_barcode as alternateBarcode, p.shelf_code as shelfCode,
      p.origin_country as originCountry, p.unit_size_value as unitSizeValue, p.unit_size_unit as unitSizeUnit,
      p.package_units_count as packageUnitsCount, p.requires_expiry as requiresExpiry, p.requires_batch_no as requiresBatchNo,
      p.allow_price_override as allowPriceOverride, p.is_featured as isFeatured, p.is_active as isActive, p.notes,
      lt.primaryLocationCode, lt.primaryLocationName, lt.productLocationCodes,
      COALESCE(inv.qtyOnHand, 0) - COALESCE(lt.assignedQty, 0) as unassignedStock,
      COALESCE((SELECT pma.asset_path FROM product_marketing_assets pma WHERE pma.product_id = p.id AND pma.asset_kind = 'image' AND pma.is_primary = 1 ORDER BY pma.sort_order ASC, pma.created_at DESC LIMIT 1),
               (SELECT pma.asset_path FROM product_marketing_assets pma WHERE pma.product_id = p.id AND pma.asset_kind = 'image' ORDER BY pma.sort_order ASC, pma.created_at ASC LIMIT 1),
               (SELECT pi.file_path FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.sort_order ASC, rowid ASC LIMIT 1), '') as imagePath
    FROM products p
    LEFT JOIN categories c ON c.id = p.category_id
    LEFT JOIN inventory_totals inv ON inv.product_id = p.id
    LEFT JOIN location_totals lt ON lt.product_id = p.id
    LEFT JOIN product_barcodes pb ON pb.product_id = p.id AND pb.is_primary = 1
    WHERE p.name LIKE ? OR p.sku LIKE ? OR COALESCE(p.short_name, '') LIKE ? OR COALESCE(pb.code, '') LIKE ? OR COALESCE(p.alternate_barcode, '') LIKE ?
    ORDER BY COALESCE(p.is_active, 1) DESC, p.name ASC
    LIMIT 250
  `).all(like, like, like, like, like);
}

export function listCategoriesData() {
  return db.prepare(`
    SELECT c.id, c.name, c.slug, c.parent_id as parentId, cp.name as parentName, COUNT(p.id) as productsCount
    FROM categories c
    LEFT JOIN categories cp ON cp.id = c.parent_id
    LEFT JOIN products p ON p.category_id = c.id
    GROUP BY c.id, c.name, c.slug, c.parent_id, cp.name
    ORDER BY c.name ASC
  `).all();
}

export function listSuppliersData() {
  const items = db.prepare(`
    SELECT s.id, s.code, s.name, s.phone, s.whatsapp, s.balance, s.notes, COALESCE(s.tags_json, '[]') as tagsJson,
           COUNT(sl.id) as ledgerEntries
    FROM suppliers s
    LEFT JOIN supplier_ledgers sl ON sl.supplier_id = s.id
    GROUP BY s.id, s.code, s.name, s.phone, s.whatsapp, s.balance
    ORDER BY s.name ASC
  `).all();
  const ledgers = db.prepare(`
    SELECT sl.id, sl.supplier_id as supplierId, s.name as supplierName, sl.entry_type as entryType, sl.amount, sl.balance_after as balanceAfter, sl.ref_type as refType, sl.created_at as createdAt
    FROM supplier_ledgers sl
    LEFT JOIN suppliers s ON s.id = sl.supplier_id
    ORDER BY sl.created_at DESC
    LIMIT 100
  `).all();
  return { items, ledgers };
}

export function getPurchasesOverviewData(filters: DateRangeFilter = {}) {
  const purchasesDateFilter = buildReportDateFilter({ reportName: 'purchases_overview', tableName: 'purchases', alias: 'p', filters });
  const suppliers = db.prepare(`SELECT id, code, name, balance FROM suppliers ORDER BY name ASC`).all();
  const products = db.prepare(`SELECT id, sku, name, cost_price as costPrice, price_retail as priceRetail FROM products ORDER BY name ASC LIMIT 400`).all();
  const purchases = db.prepare(`
    SELECT p.id, p.purchase_no as purchaseNo, p.status, p.total, p.created_at as createdAt, p.posted_at as postedAt,
           s.name as supplierName, COUNT(pi.id) as itemsCount
    FROM purchases p
    LEFT JOIN suppliers s ON s.id = p.supplier_id
    LEFT JOIN purchase_items pi ON pi.purchase_id = p.id
    WHERE 1 = 1${purchasesDateFilter.clause}
    GROUP BY p.id, p.purchase_no, p.status, p.total, p.created_at, p.posted_at, s.name
    ORDER BY p.created_at DESC
    LIMIT 120
  `).all(...purchasesDateFilter.params);
  const supplierReturns = db.prepare(`
    SELECT sr.id, sr.return_no as returnNo, sr.total, sr.refund_method as refundMethod, sr.created_at as createdAt,
           s.name as supplierName, p.purchase_no as purchaseNo
    FROM supplier_returns sr
    LEFT JOIN suppliers s ON s.id = sr.supplier_id
    LEFT JOIN purchases p ON p.id = sr.purchase_id
    ORDER BY sr.created_at DESC
    LIMIT 120
  `).all();
  return { suppliers, products, purchases, supplierReturns };
}

export function getPurchaseDetailsData(purchaseId: string) {
  const header = db.prepare(`
    SELECT p.id, p.purchase_no as docNo, p.status, p.total, p.subtotal, p.discount_total as discountTotal,
           p.tax_total as taxTotal, p.notes, p.created_at as createdAt, p.posted_at as postedAt,
           s.id as supplierId, s.name as partyName, s.phone, s.whatsapp
    FROM purchases p
    LEFT JOIN suppliers s ON s.id = p.supplier_id
    WHERE p.id = ?
  `).get(purchaseId) as PurchaseDetailsHeaderRow | undefined;
  if (!header) throw new Error('فاتورة الشراء غير موجودة');
  const lines = db.prepare(`
    SELECT id, product_id as productId, sku_snapshot as sku, name_snapshot as name, qty, cost, line_total as lineTotal
    FROM purchase_items WHERE purchase_id = ? ORDER BY rowid ASC
  `).all(purchaseId) as PurchaseDetailsLineRow[];
  const payments = db.prepare(`
    SELECT id, method, amount, cashbox_id as cashboxId, wallet_id as walletId, reference_code as referenceCode, created_at as createdAt
    FROM purchase_payments WHERE purchase_id = ? ORDER BY created_at ASC, rowid ASC
  `).all(purchaseId) as PurchasePaymentDetailsRow[];
  const supplierReturns = db.prepare(`
    SELECT sr.id, sr.return_no as returnNo, sr.total, sr.refund_method as refundMethod, sr.created_at as createdAt
    FROM supplier_returns sr WHERE sr.purchase_id = ? ORDER BY sr.created_at DESC
  `).all(purchaseId) as SupplierReturnDetailsRow[];
  return { header, lines, payments, supplierReturns };
}

export function getStockCountSessionDetailsData(
  sessionId: string,
  getDocumentOutputLogs: (docType: string, entityId: string) => Array<DocumentOutputLogRow & { metadata: Record<string, unknown> | null }>,
  options: { includeOutputLogs?: boolean } = {}
) {
  const session = db.prepare(`
    SELECT id, session_no as sessionNo, warehouse_id as warehouseId, status, note, created_at as createdAt, posted_at as postedAt
    FROM stock_count_sessions WHERE id = ?
  `).get(sessionId) as StockCountSessionDetailsRow | undefined;
  if (!session) throw new Error('جلسة الجرد غير موجودة');
  const lines = db.prepare(`
    SELECT scl.id, scl.product_id as productId, p.sku, p.name, scl.expected_qty as expectedQty,
           scl.counted_qty as countedQty, scl.variance_qty as varianceQty
    FROM stock_count_lines scl
    JOIN products p ON p.id = scl.product_id
    WHERE scl.session_id = ?
    ORDER BY p.name ASC
  `).all(sessionId) as StockCountSessionLineRow[];
  const outputLogs = options.includeOutputLogs === false ? [] : getDocumentOutputLogs('stock_count', sessionId).map((row) => ({
    ...row,
    metadata: parseJsonSafely<Record<string, unknown> | null>(row.metadataJson, row.metadata ?? null)
  }));
  return { session, lines, outputLogs };
}

export function getSupplierStatementData(supplierId: string) {
  const supplier = db.prepare(`
    SELECT id, code, name, phone, whatsapp, balance, notes, COALESCE(tags_json, '[]') as tagsJson, created_at as createdAt
    FROM suppliers WHERE id = ?
  `).get(supplierId) as SupplierStatementRow | undefined;
  if (!supplier) throw new Error('المورد غير موجود');
  const ledger = db.prepare(`
    SELECT id, entry_type as entryType, amount, balance_after as balanceAfter, ref_type as refType, ref_id as refId, created_at as createdAt
    FROM supplier_ledgers WHERE supplier_id = ? ORDER BY created_at DESC LIMIT 200
  `).all(supplierId) as SupplierLedgerRow[];
  const purchases = db.prepare(`
    SELECT id, purchase_no as purchaseNo, status, total, created_at as createdAt
    FROM purchases WHERE supplier_id = ? ORDER BY created_at DESC LIMIT 100
  `).all(supplierId) as SupplierPurchaseRow[];
  return { supplier, ledger, purchases };
}

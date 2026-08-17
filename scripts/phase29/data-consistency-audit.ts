import fs from 'node:fs';
import path from 'node:path';
import { getDataDir, db, closeDb } from '../../app/server/db/database.js';
import { MasterDataService } from '../../app/server/services/master-data.service.js';
import { ProductMediaService } from '../../app/server/services/product-media.service.js';
import { SystemService } from '../../app/server/services/system.service.js';
import { QueryService } from '../../app/server/services/query.service.js';
import { bootstrapIsolatedEnv, assert, assertApprox, assertEqual, initCore, printSuccess } from './_helpers.js';

type AuditIssue = {
  code: string;
  message: string;
  count?: number;
  details?: Array<Record<string, unknown>>;
};

type AuditReport = {
  issueCount: number;
  issues: AuditIssue[];
  scanned: Record<string, number>;
};

function pushIssue(issues: AuditIssue[], issue: AuditIssue) {
  issues.push(issue);
}

function tableCount(table: string) {
  const row = db.prepare(`SELECT COUNT(*) as count FROM ${table}`).get() as { count?: number } | undefined;
  return Number(row?.count ?? 0);
}

function resolvePortablePath(filePath: string) {
  const raw = String(filePath ?? '').trim();
  if (!raw) return '';
  if (path.isAbsolute(raw)) return raw;
  return path.join(getDataDir(), ...raw.split('/').filter(Boolean));
}

function collectFileIssues(table: string, column: string, code: string, label: string, nullable = false) {
  const rows = db.prepare(`SELECT id, ${column} as filePath FROM ${table}`).all() as Array<{ id: string; filePath: string | null }>;
  const issues: AuditIssue[] = [];
  const missing = rows.filter((row) => {
    const value = String(row.filePath ?? '').trim();
    if (!value) return !nullable;
    return !fs.existsSync(resolvePortablePath(value));
  });
  if (missing.length > 0) {
    issues.push({
      code,
      message: `${label}: missing files detected`,
      count: missing.length,
      details: missing.slice(0, 20).map((row) => ({ id: row.id, filePath: row.filePath }))
    });
  }
  return { issues, scanned: rows.length };
}

function collectSqlIssues(sql: string, code: string, message: string) {
  const rows = db.prepare(sql).all() as Array<Record<string, unknown>>;
  if (rows.length === 0) return { issues: [] as AuditIssue[], scanned: 0 };
  return {
    issues: [{ code, message, count: rows.length, details: rows.slice(0, 20) }],
    scanned: rows.length
  };
}

function buildAuditReport(): AuditReport {
  const issues: AuditIssue[] = [];
  const scanned: Record<string, number> = {};

  const integrityRows = db.prepare('PRAGMA integrity_check;').all() as Array<Record<string, unknown>>;
  const integrityBad = integrityRows.filter((row) => String(Object.values(row)[0] ?? '').toLowerCase() !== 'ok');
  scanned.integrityRows = integrityRows.length;
  if (integrityBad.length > 0) {
    pushIssue(issues, { code: 'sqlite_integrity', message: 'SQLite integrity_check failed', count: integrityBad.length, details: integrityBad });
  }

  const fkRows = db.prepare('PRAGMA foreign_key_check;').all() as Array<Record<string, unknown>>;
  scanned.foreignKeyRows = fkRows.length;
  if (fkRows.length > 0) {
    pushIssue(issues, { code: 'foreign_key_violation', message: 'SQLite foreign_key_check reported violations', count: fkRows.length, details: fkRows.slice(0, 20) });
  }

  const sqlChecks = [
    {
      key: 'orphanSaleItems',
      code: 'orphan_sale_items',
      message: 'sale_items contains rows without parent sale or product',
      sql: `SELECT si.id, si.sale_id as saleId, si.product_id as productId
            FROM sale_items si
            LEFT JOIN sales s ON s.id = si.sale_id
            LEFT JOIN products p ON p.id = si.product_id
            WHERE s.id IS NULL OR p.id IS NULL`
    },
    {
      key: 'orphanReturnItems',
      code: 'orphan_return_items',
      message: 'return_items contains rows without parent return or sale item',
      sql: `SELECT ri.id, ri.return_id as returnId, ri.sale_item_id as saleItemId
            FROM return_items ri
            LEFT JOIN returns r ON r.id = ri.return_id
            LEFT JOIN sale_items si ON si.id = ri.sale_item_id
            WHERE r.id IS NULL OR si.id IS NULL`
    },
    {
      key: 'orphanPurchaseItems',
      code: 'orphan_purchase_items',
      message: 'purchase_items contains rows without parent purchase or product',
      sql: `SELECT pi.id, pi.purchase_id as purchaseId, pi.product_id as productId
            FROM purchase_items pi
            LEFT JOIN purchases p ON p.id = pi.purchase_id
            LEFT JOIN products pr ON pr.id = pi.product_id
            WHERE p.id IS NULL OR pr.id IS NULL`
    },
    {
      key: 'orphanInventoryBalances',
      code: 'orphan_inventory_balances',
      message: 'inventory_balances contains rows without warehouse or product',
      sql: `SELECT ib.id, ib.warehouse_id as warehouseId, ib.product_id as productId
            FROM inventory_balances ib
            LEFT JOIN warehouses w ON w.id = ib.warehouse_id
            LEFT JOIN products p ON p.id = ib.product_id
            WHERE w.id IS NULL OR p.id IS NULL`
    },
    {
      key: 'orphanProductImages',
      code: 'orphan_product_images',
      message: 'product_images contains rows without product',
      sql: `SELECT pi.id, pi.product_id as productId, pi.file_path as filePath
            FROM product_images pi
            LEFT JOIN products p ON p.id = pi.product_id
            WHERE p.id IS NULL`
    },
    {
      key: 'orphanProductMarketingAssets',
      code: 'orphan_product_marketing_assets',
      message: 'product_marketing_assets contains rows without product or creator',
      sql: `SELECT pma.id, pma.product_id as productId, pma.created_by as createdBy
            FROM product_marketing_assets pma
            LEFT JOIN products p ON p.id = pma.product_id
            LEFT JOIN users u ON u.id = pma.created_by
            WHERE p.id IS NULL OR u.id IS NULL`
    },
    {
      key: 'missingServiceMachineReversals',
      code: 'missing_service_machine_reversals',
      message: 'service_machine_transactions has reversed_from_id pointing to missing transaction',
      sql: `SELECT smt.id, smt.reversed_from_id as reversedFromId
            FROM service_machine_transactions smt
            LEFT JOIN service_machine_transactions parent ON parent.id = smt.reversed_from_id
            WHERE smt.reversed_from_id IS NOT NULL AND parent.id IS NULL`
    },
    {
      key: 'missingServiceMachineSettlementReversals',
      code: 'missing_service_machine_settlement_reversals',
      message: 'service_machine_settlements has reversed_from_id pointing to missing settlement',
      sql: `SELECT sms.id, sms.reversed_from_id as reversedFromId
            FROM service_machine_settlements sms
            LEFT JOIN service_machine_settlements parent ON parent.id = sms.reversed_from_id
            WHERE sms.reversed_from_id IS NOT NULL AND parent.id IS NULL`
    },
    {
      key: 'duplicatePrimaryAssets',
      code: 'duplicate_primary_assets',
      message: 'product_marketing_assets has multiple primary assets for a single product',
      sql: `SELECT product_id as productId, COUNT(*) as primaryCount
            FROM product_marketing_assets
            WHERE is_primary = 1
            GROUP BY product_id
            HAVING COUNT(*) > 1`
    },
    {
      key: 'backupsMissingFile',
      code: 'backups_missing_file',
      message: 'backups table contains records whose database file is missing',
      sql: `SELECT id, file_path as filePath, file_name as fileName FROM backups`
    }
  ];

  for (const check of sqlChecks) {
    if (check.key === 'backupsMissingFile') {
      const rows = db.prepare(check.sql).all() as Array<{ id: string; filePath: string; fileName: string | null }>;
      scanned[check.key] = rows.length;
      const bad = rows.filter((row) => !fs.existsSync(resolvePortablePath(row.filePath)));
      if (bad.length > 0) {
        pushIssue(issues, { code: check.code, message: check.message, count: bad.length, details: bad.slice(0, 20) });
      }
      continue;
    }
    const result = collectSqlIssues(check.sql, check.code, check.message);
    scanned[check.key] = result.scanned;
    issues.push(...result.issues);
  }

  const productImages = collectFileIssues('product_images', 'file_path', 'product_image_missing_file', 'product_images file_path');
  scanned.productImageFiles = productImages.scanned;
  issues.push(...productImages.issues);

  const marketingAssets = collectFileIssues('product_marketing_assets', 'asset_path', 'product_marketing_asset_missing_file', 'product_marketing_assets asset_path');
  scanned.productMarketingAssetFiles = marketingAssets.scanned;
  issues.push(...marketingAssets.issues);

  const marketingThumbs = collectFileIssues('product_marketing_assets', 'thumbnail_path', 'product_marketing_thumbnail_missing_file', 'product_marketing_assets thumbnail_path', true);
  scanned.productMarketingThumbFiles = marketingThumbs.scanned;
  issues.push(...marketingThumbs.issues);

  const documentFiles = collectFileIssues('document_output_logs', 'file_path', 'document_output_missing_file', 'document_output_logs file_path', true);
  scanned.documentOutputFiles = documentFiles.scanned;
  issues.push(...documentFiles.issues);

  const consistency = new QueryService().getReportsOverview().consistency;
  scanned.consistencyMismatches = Number(consistency.mismatchCount ?? 0);
  if (!consistency.allConsistent || Number(consistency.mismatchCount ?? 0) > 0) {
    pushIssue(issues, {
      code: 'financial_consistency_mismatch',
      message: 'financial consistency overview is not green',
      count: Number(consistency.mismatchCount ?? 0),
      details: Array.isArray(consistency.buckets) ? consistency.buckets.slice(0, 20).map((bucket) => ({ bucket })) : []
    });
  }

  return { issueCount: issues.length, issues, scanned };
}

async function seedAuditFixtures() {
  const productService = new MasterDataService();
  const mediaService = new ProductMediaService();
  const systemService = new SystemService();
  const actorUserId = 'user-admin';
  const warehouseRow = db.prepare(`SELECT id FROM warehouses ORDER BY rowid ASC LIMIT 1`).get() as { id: string } | undefined;
  const categoryRow = db.prepare(`SELECT id FROM categories ORDER BY rowid ASC LIMIT 1`).get() as { id: string } | undefined;
  assert(warehouseRow?.id, 'warehouse seed missing');
  assert(categoryRow?.id, 'category seed missing');

  const product = productService.createProduct({
    sku: `AUD-${Date.now()}`,
    barcode: null,
    name: 'Phase 29 Audit Product',
    categoryId: categoryRow.id,
    costPrice: 12,
    priceRetail: 18,
    priceWholesale: 15,
    minStock: 1,
    unitName: 'pcs',
    isActive: true,
    openingQty: 3,
    actorUserId
  });

  const mediaSource = path.join(getDataDir(), 'audit-media-source.png');
  fs.writeFileSync(mediaSource, Buffer.from('89504e470d0a1a0a', 'hex'));
  mediaService.addProductMedia({ productId: product.productId, assetPaths: [mediaSource], actorUserId });

  const generatedDir = path.join(getDataDir(), 'generated-documents');
  fs.mkdirSync(generatedDir, { recursive: true });
  const docPath = path.join(generatedDir, 'phase29-audit-note.txt');
  fs.writeFileSync(docPath, 'audit-ok');
  db.prepare(`
    INSERT INTO document_output_logs (id, doc_type, entity_id, output_kind, actor_user_id, file_name, file_path, metadata_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(`audit-doc-log-${Date.now()}`, 'audit_note', product.productId, 'txt', actorUserId, path.basename(docPath), docPath, JSON.stringify({ phase: 29 }), new Date().toISOString());

  const backup = systemService.createBackup(actorUserId);
  assert(backup.fileName, 'backup fixture was not created');

  return { productId: product.productId, backupFileName: backup.fileName };
}

async function main() {
  bootstrapIsolatedEnv('phase29-audit');
  await initCore();
  await seedAuditFixtures();
  const report = buildAuditReport();

  assertEqual(report.issueCount, 0, 'data consistency audit must return zero issues');
  assertApprox(Number(report.scanned.foreignKeyRows ?? 0), 0, 'foreign key violation count must be zero');

  printSuccess('phase29 data consistency audit', {
    issueCount: report.issueCount,
    scanned: report.scanned,
    backupCount: tableCount('backups'),
    productMediaCount: tableCount('product_marketing_assets'),
    documentOutputCount: tableCount('document_output_logs')
  });
  closeDb();
}

main().catch((error) => {
  try {
    closeDb();
  } catch {
    // ignore close failures on error path
  }
  console.error('phase29 data consistency audit failed', error);
  process.exitCode = 1;
});

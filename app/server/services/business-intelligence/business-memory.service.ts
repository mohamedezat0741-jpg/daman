import crypto from 'node:crypto';
import { db, withTransaction } from '../../db/database.js';
import { RuntimeEventService } from '../runtime/runtime-event.service.js';

export interface BusinessMemorySummary {
  totalSnapshots: number;
  totalEvents: number;
  latestSnapshotAt: string | null;
  latestEventAt: string | null;
  snapshotsBySource: Record<string, number>;
}

export interface BusinessMemoryRebuildResult {
  rowCount: number;
  snapshotId: string | null;
  snapshotAt: string | null;
  summary: string;
}

export interface BusinessMemoryDiagnostics {
  productMemoryCount: number;
  supplierMemoryCount: number;
  customerMemoryCount: number;
  staffMemoryCount: number;
  criticalStockExamples: Array<Record<string, unknown>>;
  deadStockExamples: Array<Record<string, unknown>>;
  dormantCustomerExamples: Array<Record<string, unknown>>;
  supplierRiskExamples: Array<Record<string, unknown>>;
}

export class BusinessMemoryService {
  constructor(private readonly runtimeEventService: RuntimeEventService) {}

  recordSnapshot(input: {
    source: string;
    module?: string;
    title: string;
    summary: string;
    payload?: Record<string, unknown>;
    createdBy?: string | null;
    contextId?: string | null;
    contextType?: string | null;
  }) {
    const id = crypto.randomUUID();
    const createdAt = new Date().toISOString();
    db.prepare(
      `INSERT INTO business_memory_snapshots
        (id, source, module, title, summary, payload_json, created_by, context_id, context_type, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      input.source,
      input.module ?? 'business',
      input.title,
      input.summary,
      JSON.stringify(input.payload ?? {}),
      input.createdBy ?? null,
      input.contextId ?? null,
      input.contextType ?? null,
      createdAt
    );

    this.runtimeEventService.emitEvent({
      type: 'business.memory_snapshot_recorded',
      payload: { snapshotId: id, source: input.source, module: input.module ?? 'business', title: input.title },
      sourceModule: 'business.memory',
      severity: 'info'
    });

    return { id, createdAt };
  }

  recordEvent(input: {
    snapshotId?: string | null;
    eventType: string;
    details?: Record<string, unknown>;
    createdBy?: string | null;
    contextId?: string | null;
    contextType?: string | null;
  }) {
    const id = crypto.randomUUID();
    const createdAt = new Date().toISOString();
    db.prepare(
      `INSERT INTO business_memory_events
        (id, snapshot_id, event_type, details_json, created_by, context_id, context_type, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      input.snapshotId ?? null,
      input.eventType,
      JSON.stringify(input.details ?? {}),
      input.createdBy ?? null,
      input.contextId ?? null,
      input.contextType ?? null,
      createdAt
    );

    this.runtimeEventService.emitEvent({
      type: input.eventType,
      payload: { eventId: id, snapshotId: input.snapshotId, ...input.details },
      sourceModule: 'business.memory',
      severity: 'info'
    });

    return { id, createdAt };
  }

  getSummary(): BusinessMemorySummary {
    const totalSnapshots = this.scalar('SELECT COUNT(1) as value FROM business_memory_snapshots');
    const totalEvents = this.scalar('SELECT COUNT(1) as value FROM business_memory_events');
    const latestSnapshotAt = this.stringValue('SELECT MAX(created_at) as value FROM business_memory_snapshots');
    const latestEventAt = this.stringValue('SELECT MAX(created_at) as value FROM business_memory_events');
    const snapshotRows = db.prepare(`SELECT source, COUNT(1) as value FROM business_memory_snapshots GROUP BY source`).all() as Array<Record<string, unknown>>;
    const snapshotsBySource: Record<string, number> = {};
    for (const row of snapshotRows) {
      const source = String(row.source ?? 'unknown');
      const value = Number(row.value ?? 0);
      snapshotsBySource[source] = Number.isFinite(value) ? value : 0;
    }

    return {
      totalSnapshots,
      totalEvents,
      latestSnapshotAt: latestSnapshotAt || null,
      latestEventAt: latestEventAt || null,
      snapshotsBySource
    };
  }

  rebuildProductMemory(source = 'system'): BusinessMemoryRebuildResult {
    const createdAt = new Date().toISOString();

    if (!this.tableExists('products')) {
      return { rowCount: 0, snapshotId: null, snapshotAt: null, summary: 'Product memory rebuild skipped because products are unavailable.' };
    }

    return withTransaction(() => {
      db.prepare('DELETE FROM business_product_memory').run();

      db.prepare(
        `INSERT INTO business_product_memory (
          id, product_id, sku, name, current_qty, min_stock, reorder_qty,
          average_daily_sales_30, stock_days_remaining, stockout_risk, movement_class,
          supplier_name, last_sale_at, payload_json, created_at
        )
        SELECT
          lower(hex(randomblob(16))), p.id, p.sku, p.name,
          COALESCE(SUM(ib.qty_on_hand), 0) as currentQty,
          COALESCE(p.min_stock, 0) as minStock,
          COALESCE(p.reorder_qty, 0) as reorderQty,
          COALESCE(avg30.avg_daily_sales_30, 0) as averageDailySales30,
          CASE
            WHEN COALESCE(avg30.avg_daily_sales_30, 0) > 0 THEN ROUND(COALESCE(SUM(ib.qty_on_hand), 0) / avg30.avg_daily_sales_30, 2)
            ELSE NULL
          END as stockDaysRemaining,
          CASE
            WHEN COALESCE(SUM(ib.qty_on_hand), 0) <= 0 THEN 'critical'
            WHEN COALESCE(SUM(ib.qty_on_hand), 0) <= COALESCE(p.min_stock, 0) THEN 'high'
            WHEN avg30.avg_daily_sales_30 > 0 AND (COALESCE(SUM(ib.qty_on_hand), 0) / avg30.avg_daily_sales_30) <= 7 THEN 'high'
            WHEN avg30.avg_daily_sales_30 > 0 AND (COALESCE(SUM(ib.qty_on_hand), 0) / avg30.avg_daily_sales_30) <= 14 THEN 'medium'
            ELSE 'low'
          END as stockoutRisk,
          CASE
            WHEN COALESCE(totalQty90.total_qty_90, 0) = 0 THEN 'dead'
            WHEN COALESCE(avg30.avg_daily_sales_30, 0) >= 2 THEN 'fast'
            WHEN COALESCE(avg30.avg_daily_sales_30, 0) >= 0.5 THEN 'medium'
            ELSE 'slow'
          END as movementClass,
          p.supplier_name as supplierName,
          recent.last_sale_at as lastSaleAt,
          json('{}') as payloadJson,
          ?
        FROM products p
        LEFT JOIN inventory_balances ib ON ib.product_id = p.id
        LEFT JOIN (
          SELECT si.product_id, MAX(s.created_at) as last_sale_at
          FROM sale_items si
          JOIN sales s ON s.id = si.sale_id AND s.status = 'posted'
          GROUP BY si.product_id
        ) recent ON recent.product_id = p.id
        LEFT JOIN (
          SELECT si.product_id,
                 COALESCE(SUM(si.qty), 0) / 30.0 as avg_daily_sales_30
          FROM sale_items si
          JOIN sales s ON s.id = si.sale_id AND s.status = 'posted' AND s.created_at >= datetime('now', '-90 days')
          GROUP BY si.product_id
        ) avg30 ON avg30.product_id = p.id
        LEFT JOIN (
          SELECT si.product_id,
                 COALESCE(SUM(si.qty), 0) as total_qty_90
          FROM sale_items si
          JOIN sales s ON s.id = si.sale_id AND s.status = 'posted' AND s.created_at >= datetime('now', '-90 days')
          GROUP BY si.product_id
        ) totalQty90 ON totalQty90.product_id = p.id
        GROUP BY p.id, p.sku, p.name, p.min_stock, p.reorder_qty, p.supplier_name, recent.last_sale_at, avg30.avg_daily_sales_30, totalQty90.total_qty_90
        ORDER BY p.name`)
      .run(createdAt);

      const rowCount = this.scalar('SELECT COUNT(1) as value FROM business_product_memory');
      const snapshotMeta = this.recordSnapshot({
        source,
        module: 'products',
        title: 'Rebuild product memory',
        summary: `Rebuilt product memory for ${rowCount} products.`,
        payload: { rowCount }
      });

      return { rowCount, snapshotId: snapshotMeta.id, snapshotAt: snapshotMeta.createdAt, summary: `Rebuilt product memory for ${rowCount} products.` };
    });
  }

  rebuildSupplierMemory(source = 'system'): BusinessMemoryRebuildResult {
    const createdAt = new Date().toISOString();

    if (!this.tableExists('suppliers')) {
      return { rowCount: 0, snapshotId: null, snapshotAt: null, summary: 'Supplier memory rebuild skipped because suppliers are unavailable.' };
    }

    return withTransaction(() => {
      db.prepare('DELETE FROM business_supplier_memory').run();

      db.prepare(
        `INSERT INTO business_supplier_memory (
          id, supplier_id, code, name, phone, balance,
          last_purchase_at, pending_purchases, risk_score, risk_level,
          payload_json, created_at
        )
        SELECT
          lower(hex(randomblob(16))), s.id, s.code, s.name, s.phone, COALESCE(s.balance, 0) as balance,
          recent.last_purchase_at as lastPurchaseAt,
          COALESCE(pending.pending_count, 0) as pendingPurchases,
          (
            CASE WHEN ABS(COALESCE(s.balance,0)) >= 10000 THEN 2 ELSE 0 END
            + CASE WHEN TRIM(COALESCE(s.phone, '')) = '' THEN 1 ELSE 0 END
            + CASE WHEN recent.last_purchase_at IS NULL OR recent.last_purchase_at <= datetime('now', '-90 days') THEN 1 ELSE 0 END
          ) as riskScore,
          CASE
            WHEN ABS(COALESCE(s.balance,0)) >= 10000 OR (TRIM(COALESCE(s.phone, '')) = '' AND (recent.last_purchase_at IS NULL OR recent.last_purchase_at <= datetime('now', '-90 days'))) THEN 'critical'
            WHEN ABS(COALESCE(s.balance,0)) >= 5000 OR recent.last_purchase_at <= datetime('now', '-90 days') THEN 'high'
            WHEN TRIM(COALESCE(s.phone, '')) = '' THEN 'medium'
            ELSE 'low'
          END as riskLevel,
          json('{}') as payloadJson,
          ?
        FROM suppliers s
        LEFT JOIN (
          SELECT supplier_id, MAX(created_at) as last_purchase_at
          FROM purchases
          GROUP BY supplier_id
        ) recent ON recent.supplier_id = s.id
        LEFT JOIN (
          SELECT supplier_id, COUNT(1) as pending_count
          FROM purchases
          WHERE status NOT IN ('received','completed')
          GROUP BY supplier_id
        ) pending ON pending.supplier_id = s.id
        ORDER BY s.name`)
      .run(createdAt);

      const rowCount = this.scalar('SELECT COUNT(1) as value FROM business_supplier_memory');
      const snapshotMeta = this.recordSnapshot({
        source,
        module: 'suppliers',
        title: 'Rebuild supplier memory',
        summary: `Rebuilt supplier memory for ${rowCount} suppliers.`,
        payload: { rowCount }
      });

      return { rowCount, snapshotId: snapshotMeta.id, snapshotAt: snapshotMeta.createdAt, summary: `Rebuilt supplier memory for ${rowCount} suppliers.` };
    });
  }

  rebuildCustomerMemory(source = 'system'): BusinessMemoryRebuildResult {
    const createdAt = new Date().toISOString();

    if (!this.tableExists('customers')) {
      return { rowCount: 0, snapshotId: null, snapshotAt: null, summary: 'Customer memory rebuild skipped because customers are unavailable.' };
    }

    return withTransaction(() => {
      db.prepare('DELETE FROM business_customer_memory').run();

      db.prepare(
        `INSERT INTO business_customer_memory (
          id, customer_id, code, name, phone, last_purchase_at,
          dormant_days, total_sales, status, payload_json, created_at
        )
        SELECT
          lower(hex(randomblob(16))), c.id, c.code, c.name, c.phone,
          recent.last_purchase_at as lastPurchaseAt,
          CASE
            WHEN recent.last_purchase_at IS NULL THEN CAST(ROUND(julianday('now') - julianday(c.created_at)) AS INTEGER)
            ELSE CAST(ROUND(julianday('now') - julianday(recent.last_purchase_at)) AS INTEGER)
          END as dormantDays,
          COALESCE(recent.total_sales, 0) as totalSales,
          CASE
            WHEN recent.last_purchase_at IS NULL OR recent.last_purchase_at <= datetime('now', '-90 days') THEN 'dormant'
            ELSE 'active'
          END as status,
          json('{}') as payloadJson,
          ?
        FROM customers c
        LEFT JOIN (
          SELECT customer_id,
                 MAX(created_at) as last_purchase_at,
                 COALESCE(SUM(total), 0) as total_sales
          FROM sales
          WHERE status = 'posted'
          GROUP BY customer_id
        ) recent ON recent.customer_id = c.id
        ORDER BY c.name`)
      .run(createdAt);

      const rowCount = this.scalar('SELECT COUNT(1) as value FROM business_customer_memory');
      const snapshotMeta = this.recordSnapshot({
        source,
        module: 'customers',
        title: 'Rebuild customer memory',
        summary: `Rebuilt customer memory for ${rowCount} customers.`,
        payload: { rowCount }
      });

      return { rowCount, snapshotId: snapshotMeta.id, snapshotAt: snapshotMeta.createdAt, summary: `Rebuilt customer memory for ${rowCount} customers.` };
    });
  }

  rebuildStaffMemory(source = 'system'): BusinessMemoryRebuildResult {
    const createdAt = new Date().toISOString();

    if (!this.tableExists('sales')) {
      return { rowCount: 0, snapshotId: null, snapshotAt: null, summary: 'Staff memory rebuild skipped because sales data is unavailable.' };
    }

    return withTransaction(() => {
      db.prepare('DELETE FROM business_staff_memory').run();

      db.prepare(
        `INSERT INTO business_staff_memory (
          id, staff_id, name, role, status, sales_count_30d,
          total_sales_30d, performance_rank, payload_json, created_at
        )
        SELECT
          lower(hex(randomblob(16))), st.id, COALESCE(st.name, ss.full_name, '') as name,
          COALESCE(st.role, '') as role,
          COALESCE(st.status, 'active') as status,
          COALESCE(perf.sales_count, 0) as salesCount30d,
          COALESCE(perf.total_sales, 0) as totalSales30d,
          perf.rank as performanceRank,
          json('{}') as payloadJson,
          ?
        FROM (
          SELECT DISTINCT s.staff_id
          FROM sales s
          WHERE s.status = 'posted'
        ) staff_ids
        LEFT JOIN staff st ON st.id = staff_ids.staff_id
        LEFT JOIN sales_staff ss ON ss.id = staff_ids.staff_id
        LEFT JOIN (
          SELECT
            s.staff_id,
            COUNT(1) as sales_count,
            COALESCE(SUM(s.total), 0) as total_sales,
            RANK() OVER (ORDER BY COALESCE(SUM(s.total), 0) DESC) as rank
          FROM sales s
          WHERE s.status = 'posted'
            AND s.created_at >= datetime('now', '-30 days')
          GROUP BY s.staff_id
        ) perf ON perf.staff_id = staff_ids.staff_id
        ORDER BY perf.rank NULLS LAST, st.name`)
      .run(createdAt);

      const rowCount = this.scalar('SELECT COUNT(1) as value FROM business_staff_memory');
      const snapshotMeta = this.recordSnapshot({
        source,
        module: 'staff',
        title: 'Rebuild staff memory',
        summary: `Rebuilt staff memory for ${rowCount} staff records.`,
        payload: { rowCount }
      });

      return { rowCount, snapshotId: snapshotMeta.id, snapshotAt: snapshotMeta.createdAt, summary: `Rebuilt staff memory for ${rowCount} staff records.` };
    });
  }

  rebuildAllMemory(source = 'system') {
    return withTransaction(() => {
      const productResult = this.rebuildProductMemory(source);
      const supplierResult = this.rebuildSupplierMemory(source);
      const customerResult = this.rebuildCustomerMemory(source);
      const staffResult = this.rebuildStaffMemory(source);
      const totalRows = productResult.rowCount + supplierResult.rowCount + customerResult.rowCount + staffResult.rowCount;

      this.recordSnapshot({
        source,
        module: 'business',
        title: 'Rebuild all business memory',
        summary: `Rebuilt all business memory tables with ${totalRows} total rows.`,
        payload: {
          productRowCount: productResult.rowCount,
          supplierRowCount: supplierResult.rowCount,
          customerRowCount: customerResult.rowCount,
          staffRowCount: staffResult.rowCount
        }
      });

      return {
        productResult,
        supplierResult,
        customerResult,
        staffResult,
        totalRows
      };
    });
  }

  getDiagnostics(): BusinessMemoryDiagnostics {
    return {
      productMemoryCount: this.scalar('SELECT COUNT(1) as value FROM business_product_memory'),
      supplierMemoryCount: this.scalar('SELECT COUNT(1) as value FROM business_supplier_memory'),
      customerMemoryCount: this.scalar('SELECT COUNT(1) as value FROM business_customer_memory'),
      staffMemoryCount: this.scalar('SELECT COUNT(1) as value FROM business_staff_memory'),
      criticalStockExamples: db.prepare(
        `SELECT product_id as productId, sku, name, current_qty as currentQty, min_stock as minStock, stockout_risk as stockoutRisk
         FROM business_product_memory
         WHERE stockout_risk = 'critical'
         ORDER BY current_qty ASC
         LIMIT 5`
      ).all() as Array<Record<string, unknown>>,
      deadStockExamples: db.prepare(
        `SELECT product_id as productId, sku, name, movement_class as movementClass, last_sale_at as lastSaleAt
         FROM business_product_memory
         WHERE movement_class = 'dead'
         ORDER BY last_sale_at ASC
         LIMIT 5`
      ).all() as Array<Record<string, unknown>>,
      dormantCustomerExamples: db.prepare(
        `SELECT customer_id as customerId, code, name, phone, last_purchase_at as lastPurchaseAt, dormant_days as dormantDays
         FROM business_customer_memory
         WHERE status = 'dormant'
         ORDER BY dormant_days DESC
         LIMIT 5`
      ).all() as Array<Record<string, unknown>>,
      supplierRiskExamples: db.prepare(
        `SELECT supplier_id as supplierId, code, name, phone, balance, risk_level as riskLevel, pending_purchases as pendingPurchases
         FROM business_supplier_memory
         WHERE risk_level IN ('critical','high')
         ORDER BY risk_score DESC
         LIMIT 5`
      ).all() as Array<Record<string, unknown>>
    };
  }

  listSnapshots(limit = 20, offset = 0) {
    return db.prepare(
      `SELECT id, source, module, title, summary, payload_json as payloadJson, created_by as createdBy, context_id as contextId, context_type as contextType, created_at as createdAt
       FROM business_memory_snapshots
       ORDER BY created_at DESC
       LIMIT ? OFFSET ?`
    ).all(limit, offset) as Array<Record<string, unknown>>;
  }

  listEvents(limit = 20, offset = 0) {
    return db.prepare(
      `SELECT id, snapshot_id as snapshotId, event_type as eventType, details_json as detailsJson, created_by as createdBy, context_id as contextId, context_type as contextType, created_at as createdAt
       FROM business_memory_events
       ORDER BY created_at DESC
       LIMIT ? OFFSET ?`
    ).all(limit, offset) as Array<Record<string, unknown>>;
  }

  getSnapshotByIdPrefix(prefix: string) {
    const row = db.prepare(
      `SELECT id, source, module, title, summary, payload_json as payloadJson, created_by as createdBy, context_id as contextId, context_type as contextType, created_at as createdAt
       FROM business_memory_snapshots
       WHERE id LIKE ?
       ORDER BY created_at DESC
       LIMIT 1`
    ).get(`${prefix}%`);
    return row as Record<string, unknown> | null;
  }

  private tableExists(tableName: string) {
    try {
      const row = db.prepare(`SELECT name FROM sqlite_master WHERE type IN ('table','view') AND name = ? LIMIT 1`).get(tableName) as { name?: unknown } | undefined;
      return Boolean(row?.name);
    } catch {
      return false;
    }
  }

  private scalar(sql: string, fallback = 0, ...params: unknown[]) {
    try {
      const row = db.prepare(sql).get(...(params as any[])) as { value?: unknown } | undefined;
      const value = Number(row?.value ?? fallback);
      return Number.isFinite(value) ? value : fallback;
    } catch {
      return fallback;
    }
  }

  private stringValue(sql: string, ...params: unknown[]) {
    try {
      const row = db.prepare(sql).get(...(params as any[])) as { value?: unknown } | undefined;
      return row?.value === undefined || row.value === null ? '' : String(row.value);
    } catch {
      return '';
    }
  }
}

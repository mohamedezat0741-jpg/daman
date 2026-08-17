import crypto from 'node:crypto';
import { db, withTransaction } from '../../db/database.js';
import { RuntimeEventService } from '../runtime/runtime-event.service.js';

export interface BusinessForecastRebuildResult {
  productForecasts: number;
  customerForecasts: number;
  supplierForecasts: number;
  staffForecasts: number;
  snapshotId: string | null;
  snapshotAt: string | null;
}

export interface ProductForecastRecord {
  productId: string;
  productName: string | null;
  stockQty: number;
  avgDailyQty30d: number;
  forecastQty7d: number;
  forecastQty14d: number;
  forecastQty30d: number;
  daysToStockout: number | null;
  reorderRecommendedAt: string | null;
  reorderQtySuggested: number;
  deadStockProbability: number;
  stockoutProbability: number;
  forecastConfidence: number;
  forecastReason: string | null;
  updatedAt: string;
}

export interface CustomerForecastRecord {
  customerId: string;
  customerName: string | null;
  segment: string | null;
  lastSaleAt: string | null;
  churnRisk: number;
  expectedNextPurchaseAt: string | null;
  expectedSpend30d: number;
  customerHealthScore: number;
  forecastConfidence: number;
  forecastReason: string | null;
  updatedAt: string;
}

export interface SupplierForecastRecord {
  supplierId: string;
  supplierName: string | null;
  riskLevel: string | null;
  dependencyScore: number;
  purchaseRecommendationScore: number;
  forecastConfidence: number;
  forecastReason: string | null;
  updatedAt: string;
}

export interface StaffForecastRecord {
  staffId: string;
  staffName: string | null;
  sales30d: number;
  performanceTrend: string | null;
  targetProbability: number;
  commissionForecast: number | null;
  performanceRisk: number;
  forecastConfidence: number;
  forecastReason: string | null;
  updatedAt: string;
}

export interface BusinessForecastSummary {
  updatedAt: string | null;
  productForecastCount: number;
  customerForecastCount: number;
  supplierForecastCount: number;
  staffForecastCount: number;
  stockoutLikelyCount: number;
  deadStockHighCount: number;
  customerChurnHighCount: number;
  supplierRecommendedCount: number;
  staffRiskCount: number;
  topStockout: ProductForecastRecord[];
  topDeadStock: ProductForecastRecord[];
  topCustomerChurn: CustomerForecastRecord[];
  topSuppliers: SupplierForecastRecord[];
  topStaffRisk: StaffForecastRecord[];
}

export interface ProductForecastFilters {
  search?: string | null;
  limit?: number;
  offset?: number;
}

type ProductMemoryRow = {
  productId: string;
  productName: string | null;
  stockQty: number;
  avgDailyQty30d: number;
  movementClass: string | null;
  stockoutRisk: string | null;
  minStock: number;
  reorderQty: number;
  lastSaleAt: string | null;
};

type CustomerMemoryRow = {
  customerId: string;
  customerName: string | null;
  lastSaleAt: string | null;
  dormantDays: number | null;
  totalSales: number;
  status: string | null;
};

type SupplierMemoryRow = {
  supplierId: string;
  supplierName: string | null;
  balance: number;
  lastPurchaseAt: string | null;
  pendingPurchases: number;
  riskScore: number;
  riskLevel: string | null;
};

type StaffMemoryRow = {
  staffId: string;
  staffName: string | null;
  salesCount30d: number;
  sales30d: number;
  performanceRank: number | null;
};

function clamp(value: number, min = 0, max = 1) {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function round(value: number, digits = 2) {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function normalizeLimit(value: unknown, fallback = 10, max = 100) {
  const numeric = Number(value ?? fallback);
  if (!Number.isFinite(numeric) || numeric <= 0) return fallback;
  return Math.min(Math.floor(numeric), max);
}

function addDaysIso(days: number) {
  const date = new Date();
  date.setDate(date.getDate() + Math.max(0, Math.ceil(days)));
  return date.toISOString();
}

function parseMaybeDate(value: string | null) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export class BusinessForecastService {
  constructor(private readonly runtimeEventService: RuntimeEventService) {}

  rebuildAllForecasts(): BusinessForecastRebuildResult {
    this.emitRuntimeEvent('business_forecast.rebuild_started', 'info', { scope: 'all' });
    try {
      const result = withTransaction(() => {
        const productForecasts = this.rebuildProductForecasts();
        const customerForecasts = this.rebuildCustomerForecasts();
        const supplierForecasts = this.rebuildSupplierForecasts();
        const staffForecasts = this.rebuildStaffForecasts();
        const summary = this.getForecastSummary();
        const snapshot = this.recordSnapshot('all', {
          productForecasts,
          customerForecasts,
          supplierForecasts,
          staffForecasts,
          stockoutLikelyCount: summary.stockoutLikelyCount,
          deadStockHighCount: summary.deadStockHighCount,
          customerChurnHighCount: summary.customerChurnHighCount,
          supplierRecommendedCount: summary.supplierRecommendedCount,
          staffRiskCount: summary.staffRiskCount
        });

        return {
          productForecasts,
          customerForecasts,
          supplierForecasts,
          staffForecasts,
          snapshotId: snapshot.id,
          snapshotAt: snapshot.createdAt
        };
      });

      this.emitRuntimeEvent('business_forecast.rebuild_completed', 'info', result);
      return result;
    } catch (error) {
      this.emitRuntimeEvent('business_forecast.rebuild_failed', 'warning', {
        scope: 'all',
        error: error instanceof Error ? error.message : String(error)
      });
      throw error;
    }
  }

  rebuildProductForecasts(): number {
    if (!this.tableExists('business_product_memory') || !this.tableExists('business_product_forecasts')) return 0;
    const now = new Date().toISOString();
    const rows = db.prepare(`
      SELECT
        product_id as productId,
        name as productName,
        current_qty as stockQty,
        COALESCE(average_daily_sales_30, 0) as avgDailyQty30d,
        movement_class as movementClass,
        stockout_risk as stockoutRisk,
        COALESCE(min_stock, 0) as minStock,
        COALESCE(reorder_qty, 0) as reorderQty,
        last_sale_at as lastSaleAt
      FROM business_product_memory
    `).all() as ProductMemoryRow[];

    const statement = db.prepare(`
      INSERT INTO business_product_forecasts (
        product_id, product_name, stock_qty, avg_daily_qty_30d,
        forecast_qty_7d, forecast_qty_14d, forecast_qty_30d,
        days_to_stockout, reorder_recommended_at, reorder_qty_suggested,
        dead_stock_probability, stockout_probability, forecast_confidence,
        forecast_reason, updated_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(product_id) DO UPDATE SET
        product_name = excluded.product_name,
        stock_qty = excluded.stock_qty,
        avg_daily_qty_30d = excluded.avg_daily_qty_30d,
        forecast_qty_7d = excluded.forecast_qty_7d,
        forecast_qty_14d = excluded.forecast_qty_14d,
        forecast_qty_30d = excluded.forecast_qty_30d,
        days_to_stockout = excluded.days_to_stockout,
        reorder_recommended_at = excluded.reorder_recommended_at,
        reorder_qty_suggested = excluded.reorder_qty_suggested,
        dead_stock_probability = excluded.dead_stock_probability,
        stockout_probability = excluded.stockout_probability,
        forecast_confidence = excluded.forecast_confidence,
        forecast_reason = excluded.forecast_reason,
        updated_at = excluded.updated_at
    `);

    for (const row of rows) {
      const stockQty = Number(row.stockQty ?? 0);
      const avgDaily = Math.max(0, Number(row.avgDailyQty30d ?? 0));
      const forecast7 = round(avgDaily * 7);
      const forecast14 = round(avgDaily * 14);
      const forecast30 = round(avgDaily * 30);
      const daysToStockout = avgDaily > 0 ? round(stockQty / avgDaily) : null;
      const reorderQtySuggested = Math.max(0, Math.ceil(forecast30 - stockQty));
      const reorderRecommendedAt = reorderQtySuggested > 0
        ? daysToStockout === null
          ? null
          : addDaysIso(Math.max(0, daysToStockout - 7))
        : null;
      const deadStockProbability = this.deadStockProbability(row.movementClass);
      const stockoutProbability = this.stockoutProbability(stockQty, daysToStockout);
      const forecastConfidence = this.productConfidence(row.movementClass, avgDaily);
      const reason = [
        `avg_daily_qty_30d=${round(avgDaily)}`,
        `movement_class=${row.movementClass ?? 'unknown'}`,
        `stockout_risk=${row.stockoutRisk ?? 'unknown'}`
      ].join('; ');

      statement.run(
        row.productId,
        row.productName ?? null,
        round(stockQty),
        round(avgDaily),
        forecast7,
        forecast14,
        forecast30,
        daysToStockout,
        reorderRecommendedAt,
        reorderQtySuggested,
        deadStockProbability,
        stockoutProbability,
        forecastConfidence,
        reason,
        now
      );
    }

    return rows.length;
  }

  rebuildCustomerForecasts(): number {
    if (!this.tableExists('business_customer_memory') || !this.tableExists('business_customer_forecasts')) return 0;
    const now = new Date().toISOString();
    const rows = db.prepare(`
      SELECT
        customer_id as customerId,
        name as customerName,
        last_purchase_at as lastSaleAt,
        dormant_days as dormantDays,
        COALESCE(total_sales, 0) as totalSales,
        status
      FROM business_customer_memory
    `).all() as CustomerMemoryRow[];

    const statement = db.prepare(`
      INSERT INTO business_customer_forecasts (
        customer_id, customer_name, segment, last_sale_at, churn_risk,
        expected_next_purchase_at, expected_spend_30d, customer_health_score,
        forecast_confidence, forecast_reason, updated_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(customer_id) DO UPDATE SET
        customer_name = excluded.customer_name,
        segment = excluded.segment,
        last_sale_at = excluded.last_sale_at,
        churn_risk = excluded.churn_risk,
        expected_next_purchase_at = excluded.expected_next_purchase_at,
        expected_spend_30d = excluded.expected_spend_30d,
        customer_health_score = excluded.customer_health_score,
        forecast_confidence = excluded.forecast_confidence,
        forecast_reason = excluded.forecast_reason,
        updated_at = excluded.updated_at
    `);

    for (const row of rows) {
      const totalSales = Number(row.totalSales ?? 0);
      const dormantDays = row.dormantDays === null || row.dormantDays === undefined ? null : Number(row.dormantDays);
      const segment = this.customerSegment(row.customerName, row.status, totalSales);
      const churnRisk = this.customerChurnRisk(segment, row.status, dormantDays, totalSales);
      const expectedNextPurchaseAt = this.expectedNextPurchaseAt(row.lastSaleAt, row.status, dormantDays);
      const expectedSpend30d = row.status === 'active' ? round(Math.max(0, totalSales) * 0.1) : 0;
      const healthScore = Math.round(clamp(1 - churnRisk, 0, 1) * 100);
      const confidence = row.lastSaleAt ? 0.72 : 0.38;
      const reason = [
        `segment=${segment}`,
        `status=${row.status ?? 'unknown'}`,
        `dormant_days=${dormantDays ?? 'unknown'}`
      ].join('; ');

      statement.run(
        row.customerId,
        row.customerName ?? null,
        segment,
        row.lastSaleAt ?? null,
        churnRisk,
        expectedNextPurchaseAt,
        expectedSpend30d,
        healthScore,
        confidence,
        reason,
        now
      );
    }

    return rows.length;
  }

  rebuildSupplierForecasts(): number {
    if (!this.tableExists('business_supplier_memory') || !this.tableExists('business_supplier_forecasts')) return 0;
    const now = new Date().toISOString();
    const rows = db.prepare(`
      SELECT
        supplier_id as supplierId,
        name as supplierName,
        COALESCE(balance, 0) as balance,
        last_purchase_at as lastPurchaseAt,
        COALESCE(pending_purchases, 0) as pendingPurchases,
        COALESCE(risk_score, 0) as riskScore,
        risk_level as riskLevel
      FROM business_supplier_memory
    `).all() as SupplierMemoryRow[];

    const supplierCount = Math.max(1, rows.length);
    const statement = db.prepare(`
      INSERT INTO business_supplier_forecasts (
        supplier_id, supplier_name, risk_level, dependency_score,
        purchase_recommendation_score, forecast_confidence, forecast_reason, updated_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(supplier_id) DO UPDATE SET
        supplier_name = excluded.supplier_name,
        risk_level = excluded.risk_level,
        dependency_score = excluded.dependency_score,
        purchase_recommendation_score = excluded.purchase_recommendation_score,
        forecast_confidence = excluded.forecast_confidence,
        forecast_reason = excluded.forecast_reason,
        updated_at = excluded.updated_at
    `);

    for (const row of rows) {
      const balance = Math.abs(Number(row.balance ?? 0));
      const pending = Number(row.pendingPurchases ?? 0);
      const dependencyScore = supplierCount <= 1
        ? 1
        : clamp(0.18 + Math.min(0.45, balance / 20000) + Math.min(0.25, pending * 0.08));
      const riskLevel = String(row.riskLevel ?? 'unknown');
      const riskAdjustment = riskLevel === 'low' ? 0.45 : riskLevel === 'medium' ? 0.28 : riskLevel === 'high' ? 0.14 : 0.06;
      const activePurchaseSignal = row.lastPurchaseAt ? 0.18 : 0;
      const purchaseRecommendationScore = clamp(0.15 + riskAdjustment + activePurchaseSignal + Math.min(0.12, pending * 0.03));
      const confidence = row.lastPurchaseAt ? 0.74 : 0.48;
      const reason = [
        `risk_level=${riskLevel}`,
        `pending_purchases=${pending}`,
        `last_purchase_at=${row.lastPurchaseAt ?? 'unknown'}`
      ].join('; ');

      statement.run(
        row.supplierId,
        row.supplierName ?? null,
        row.riskLevel ?? null,
        round(dependencyScore),
        round(purchaseRecommendationScore),
        confidence,
        reason,
        now
      );
    }

    return rows.length;
  }

  rebuildStaffForecasts(): number {
    if (!this.tableExists('business_staff_memory') || !this.tableExists('business_staff_forecasts')) return 0;
    const now = new Date().toISOString();
    const rows = db.prepare(`
      SELECT
        staff_id as staffId,
        name as staffName,
        COALESCE(sales_count_30d, 0) as salesCount30d,
        COALESCE(total_sales_30d, 0) as sales30d,
        performance_rank as performanceRank
      FROM business_staff_memory
    `).all() as StaffMemoryRow[];

    const maxSales = Math.max(0, ...rows.map((row) => Number(row.sales30d ?? 0)));
    const statement = db.prepare(`
      INSERT INTO business_staff_forecasts (
        staff_id, staff_name, sales_30d, performance_trend, target_probability,
        commission_forecast, performance_risk, forecast_confidence, forecast_reason, updated_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(staff_id) DO UPDATE SET
        staff_name = excluded.staff_name,
        sales_30d = excluded.sales_30d,
        performance_trend = excluded.performance_trend,
        target_probability = excluded.target_probability,
        commission_forecast = excluded.commission_forecast,
        performance_risk = excluded.performance_risk,
        forecast_confidence = excluded.forecast_confidence,
        forecast_reason = excluded.forecast_reason,
        updated_at = excluded.updated_at
    `);

    for (const row of rows) {
      const sales30d = Number(row.sales30d ?? 0);
      const salesCount30d = Number(row.salesCount30d ?? 0);
      const trend = this.staffPerformanceTrend(row.performanceRank, sales30d, salesCount30d);
      const targetProbability = maxSales > 0 ? round(clamp(sales30d / maxSales) * 0.85) : 0;
      const performanceRisk = round(clamp(1 - targetProbability));
      const confidence = salesCount30d > 0 ? 0.7 : 0.35;
      const reason = [
        `sales_30d=${round(sales30d)}`,
        `sales_count_30d=${salesCount30d}`,
        `performance_rank=${row.performanceRank ?? 'unknown'}`
      ].join('; ');

      statement.run(
        row.staffId,
        row.staffName ?? null,
        round(sales30d),
        trend,
        targetProbability,
        null,
        performanceRisk,
        confidence,
        reason,
        now
      );
    }

    return rows.length;
  }

  getForecastSummary(): BusinessForecastSummary {
    return {
      updatedAt: this.stringValue(`
        SELECT MAX(updated_at) as value FROM (
          SELECT updated_at FROM business_product_forecasts
          UNION ALL SELECT updated_at FROM business_customer_forecasts
          UNION ALL SELECT updated_at FROM business_supplier_forecasts
          UNION ALL SELECT updated_at FROM business_staff_forecasts
        )
      `),
      productForecastCount: this.scalar('SELECT COUNT(1) as value FROM business_product_forecasts'),
      customerForecastCount: this.scalar('SELECT COUNT(1) as value FROM business_customer_forecasts'),
      supplierForecastCount: this.scalar('SELECT COUNT(1) as value FROM business_supplier_forecasts'),
      staffForecastCount: this.scalar('SELECT COUNT(1) as value FROM business_staff_forecasts'),
      stockoutLikelyCount: this.scalar('SELECT COUNT(1) as value FROM business_product_forecasts WHERE stockout_probability >= 0.7'),
      deadStockHighCount: this.scalar('SELECT COUNT(1) as value FROM business_product_forecasts WHERE dead_stock_probability >= 0.65'),
      customerChurnHighCount: this.scalar('SELECT COUNT(1) as value FROM business_customer_forecasts WHERE churn_risk >= 0.7'),
      supplierRecommendedCount: this.scalar('SELECT COUNT(1) as value FROM business_supplier_forecasts WHERE purchase_recommendation_score >= 0.6'),
      staffRiskCount: this.scalar('SELECT COUNT(1) as value FROM business_staff_forecasts WHERE performance_risk >= 0.6'),
      topStockout: this.listStockoutForecasts({ limit: 5 }),
      topDeadStock: this.listDeadStockForecasts({ limit: 5 }),
      topCustomerChurn: this.listCustomerChurnForecasts({ limit: 5 }),
      topSuppliers: this.listSupplierForecasts({ limit: 5 }),
      topStaffRisk: this.listStaffForecasts({ limit: 5 })
    };
  }

  listProductForecasts(filters: ProductForecastFilters = {}): ProductForecastRecord[] {
    const limit = normalizeLimit(filters.limit, 20);
    const offset = Math.max(0, Number(filters.offset ?? 0));
    const search = String(filters.search ?? '').trim();
    if (search) {
      return this.productRows(`
        SELECT ${this.productForecastColumns()}
        FROM business_product_forecasts
        WHERE product_name LIKE ? OR product_id LIKE ?
        ORDER BY updated_at DESC, product_name ASC
        LIMIT ? OFFSET ?
      `, `%${search}%`, `%${search}%`, limit, offset);
    }
    return this.productRows(`
      SELECT ${this.productForecastColumns()}
      FROM business_product_forecasts
      ORDER BY updated_at DESC, product_name ASC
      LIMIT ? OFFSET ?
    `, limit, offset);
  }

  listStockoutForecasts(input: { limit?: number; offset?: number } = {}): ProductForecastRecord[] {
    const limit = normalizeLimit(input.limit, 10);
    const offset = Math.max(0, Number(input.offset ?? 0));
    return this.productRows(`
      SELECT ${this.productForecastColumns()}
      FROM business_product_forecasts
      ORDER BY stockout_probability DESC, COALESCE(days_to_stockout, 999999) ASC, stock_qty ASC
      LIMIT ? OFFSET ?
    `, limit, offset);
  }

  listDeadStockForecasts(input: { limit?: number; offset?: number } = {}): ProductForecastRecord[] {
    const limit = normalizeLimit(input.limit, 10);
    const offset = Math.max(0, Number(input.offset ?? 0));
    return this.productRows(`
      SELECT ${this.productForecastColumns()}
      FROM business_product_forecasts
      ORDER BY dead_stock_probability DESC, avg_daily_qty_30d ASC, product_name ASC
      LIMIT ? OFFSET ?
    `, limit, offset);
  }

  listCustomerChurnForecasts(input: { limit?: number; offset?: number } = {}): CustomerForecastRecord[] {
    const limit = normalizeLimit(input.limit, 10);
    const offset = Math.max(0, Number(input.offset ?? 0));
    return this.customerRows(`
      SELECT ${this.customerForecastColumns()}
      FROM business_customer_forecasts
      ORDER BY churn_risk DESC, customer_health_score ASC, customer_name ASC
      LIMIT ? OFFSET ?
    `, limit, offset);
  }

  listSupplierForecasts(input: { limit?: number; offset?: number } = {}): SupplierForecastRecord[] {
    const limit = normalizeLimit(input.limit, 10);
    const offset = Math.max(0, Number(input.offset ?? 0));
    return this.supplierRows(`
      SELECT ${this.supplierForecastColumns()}
      FROM business_supplier_forecasts
      ORDER BY purchase_recommendation_score DESC, dependency_score DESC, supplier_name ASC
      LIMIT ? OFFSET ?
    `, limit, offset);
  }

  listStaffForecasts(input: { limit?: number; offset?: number } = {}): StaffForecastRecord[] {
    const limit = normalizeLimit(input.limit, 10);
    const offset = Math.max(0, Number(input.offset ?? 0));
    return this.staffRows(`
      SELECT ${this.staffForecastColumns()}
      FROM business_staff_forecasts
      ORDER BY performance_risk DESC, target_probability ASC, staff_name ASC
      LIMIT ? OFFSET ?
    `, limit, offset);
  }

  private deadStockProbability(movementClass: string | null) {
    const movement = String(movementClass ?? '').toLowerCase();
    if (movement === 'dead') return 0.95;
    if (movement === 'slow') return 0.65;
    if (movement === 'fast') return 0.05;
    return 0.25;
  }

  private stockoutProbability(stockQty: number, daysToStockout: number | null) {
    if (stockQty <= 0) return 1;
    if (daysToStockout !== null && daysToStockout <= 7) return 0.85;
    if (daysToStockout !== null && daysToStockout <= 14) return 0.58;
    if (daysToStockout !== null && daysToStockout <= 30) return 0.35;
    return 0.08;
  }

  private productConfidence(movementClass: string | null, avgDaily: number) {
    const movement = String(movementClass ?? '').toLowerCase();
    if (avgDaily <= 0 || movement === 'dead') return 0.35;
    if (movement === 'slow') return 0.55;
    if (movement === 'fast' || movement === 'medium' || movement === 'normal') return 0.82;
    return 0.6;
  }

  private customerSegment(name: string | null, status: string | null, totalSales: number) {
    const normalizedName = String(name ?? '').trim().toLowerCase();
    if (!normalizedName || normalizedName.includes('anonymous') || normalizedName.includes('walk') || normalizedName.includes('نقدي')) return 'anonymous';
    if (totalSales >= 10000) return 'vip';
    if (String(status ?? '') === 'dormant') return 'dormant';
    return 'active';
  }

  private customerChurnRisk(segment: string, status: string | null, dormantDays: number | null, totalSales: number) {
    if (segment === 'anonymous') return 0;
    const inactiveDays = dormantDays ?? 0;
    let risk = 0.25;
    if (String(status ?? '') === 'dormant') risk = inactiveDays >= 180 ? 0.95 : 0.82;
    else if (inactiveDays >= 60) risk = 0.65;
    else if (inactiveDays >= 30) risk = 0.4;
    else risk = 0.2;
    if (segment === 'vip' && risk < 0.8) risk -= 0.12;
    if (totalSales <= 0 && segment !== 'anonymous') risk += 0.1;
    return round(clamp(risk));
  }

  private expectedNextPurchaseAt(lastSaleAt: string | null, status: string | null, dormantDays: number | null) {
    const lastSale = parseMaybeDate(lastSaleAt);
    if (!lastSale || String(status ?? '') !== 'active') return null;
    const visitInterval = Math.max(7, Math.min(60, dormantDays && dormantDays > 0 ? dormantDays : 30));
    const expected = new Date(lastSale);
    expected.setDate(expected.getDate() + visitInterval);
    return expected.toISOString();
  }

  private staffPerformanceTrend(rank: number | null, sales30d: number, salesCount30d: number) {
    if (salesCount30d <= 0) return 'unknown';
    if (rank !== null && rank <= 2 && sales30d > 0) return 'high';
    if (sales30d <= 0) return 'low';
    return 'stable';
  }

  private productForecastColumns() {
    return `
      product_id as productId,
      product_name as productName,
      stock_qty as stockQty,
      avg_daily_qty_30d as avgDailyQty30d,
      forecast_qty_7d as forecastQty7d,
      forecast_qty_14d as forecastQty14d,
      forecast_qty_30d as forecastQty30d,
      days_to_stockout as daysToStockout,
      reorder_recommended_at as reorderRecommendedAt,
      reorder_qty_suggested as reorderQtySuggested,
      dead_stock_probability as deadStockProbability,
      stockout_probability as stockoutProbability,
      forecast_confidence as forecastConfidence,
      forecast_reason as forecastReason,
      updated_at as updatedAt
    `;
  }

  private customerForecastColumns() {
    return `
      customer_id as customerId,
      customer_name as customerName,
      segment,
      last_sale_at as lastSaleAt,
      churn_risk as churnRisk,
      expected_next_purchase_at as expectedNextPurchaseAt,
      expected_spend_30d as expectedSpend30d,
      customer_health_score as customerHealthScore,
      forecast_confidence as forecastConfidence,
      forecast_reason as forecastReason,
      updated_at as updatedAt
    `;
  }

  private supplierForecastColumns() {
    return `
      supplier_id as supplierId,
      supplier_name as supplierName,
      risk_level as riskLevel,
      dependency_score as dependencyScore,
      purchase_recommendation_score as purchaseRecommendationScore,
      forecast_confidence as forecastConfidence,
      forecast_reason as forecastReason,
      updated_at as updatedAt
    `;
  }

  private staffForecastColumns() {
    return `
      staff_id as staffId,
      staff_name as staffName,
      sales_30d as sales30d,
      performance_trend as performanceTrend,
      target_probability as targetProbability,
      commission_forecast as commissionForecast,
      performance_risk as performanceRisk,
      forecast_confidence as forecastConfidence,
      forecast_reason as forecastReason,
      updated_at as updatedAt
    `;
  }

  private productRows(sql: string, ...params: unknown[]) {
    if (!this.tableExists('business_product_forecasts')) return [];
    return (db.prepare(sql).all(...(params as any[])) as unknown as ProductForecastRecord[]).map((row) => ({
      ...row,
      productName: row.productName ?? null,
      daysToStockout: row.daysToStockout === null || row.daysToStockout === undefined ? null : Number(row.daysToStockout),
      reorderRecommendedAt: row.reorderRecommendedAt ?? null,
      forecastReason: row.forecastReason ?? null
    }));
  }

  private customerRows(sql: string, ...params: unknown[]) {
    if (!this.tableExists('business_customer_forecasts')) return [];
    return (db.prepare(sql).all(...(params as any[])) as unknown as CustomerForecastRecord[]).map((row) => ({
      ...row,
      customerName: row.customerName ?? null,
      segment: row.segment ?? null,
      lastSaleAt: row.lastSaleAt ?? null,
      expectedNextPurchaseAt: row.expectedNextPurchaseAt ?? null,
      forecastReason: row.forecastReason ?? null
    }));
  }

  private supplierRows(sql: string, ...params: unknown[]) {
    if (!this.tableExists('business_supplier_forecasts')) return [];
    return (db.prepare(sql).all(...(params as any[])) as unknown as SupplierForecastRecord[]).map((row) => ({
      ...row,
      supplierName: row.supplierName ?? null,
      riskLevel: row.riskLevel ?? null,
      forecastReason: row.forecastReason ?? null
    }));
  }

  private staffRows(sql: string, ...params: unknown[]) {
    if (!this.tableExists('business_staff_forecasts')) return [];
    return (db.prepare(sql).all(...(params as any[])) as unknown as StaffForecastRecord[]).map((row) => ({
      ...row,
      staffName: row.staffName ?? null,
      performanceTrend: row.performanceTrend ?? null,
      commissionForecast: row.commissionForecast === null || row.commissionForecast === undefined ? null : Number(row.commissionForecast),
      forecastReason: row.forecastReason ?? null
    }));
  }

  private recordSnapshot(snapshotType: string, summary: Record<string, unknown>) {
    if (!this.tableExists('business_forecast_snapshots')) return { id: null, createdAt: null };
    const id = crypto.randomUUID();
    const createdAt = new Date().toISOString();
    db.prepare(`
      INSERT INTO business_forecast_snapshots (id, snapshot_type, summary_json, created_at)
      VALUES (?, ?, ?, ?)
    `).run(id, snapshotType, JSON.stringify(summary), createdAt);
    return { id, createdAt };
  }

  private emitRuntimeEvent(type: string, severity: string, payload: Record<string, unknown>) {
    this.runtimeEventService.emitEvent({
      type,
      payload,
      sourceModule: 'business.forecast',
      aggregateType: 'business_forecast',
      severity
    });
  }

  private tableExists(tableName: string) {
    try {
      const row = db.prepare(`SELECT name FROM sqlite_master WHERE type IN ('table','view') AND name = ? LIMIT 1`).get(tableName) as { name?: string } | undefined;
      return Boolean(row?.name);
    } catch {
      return false;
    }
  }

  private scalar(sql: string, fallback = 0) {
    try {
      const row = db.prepare(sql).get() as { value?: unknown } | undefined;
      const value = Number(row?.value ?? fallback);
      return Number.isFinite(value) ? value : fallback;
    } catch {
      return fallback;
    }
  }

  private stringValue(sql: string) {
    try {
      const row = db.prepare(sql).get() as { value?: unknown } | undefined;
      const value = row?.value;
      return value === null || value === undefined || value === '' ? null : String(value);
    } catch {
      return null;
    }
  }
}

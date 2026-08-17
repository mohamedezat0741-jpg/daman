import fs from 'node:fs';
import path from 'node:path';
import { db } from '../../db/database.js';
import type { BackupService } from '../backup/backup.service.js';
import type { CompatibilityService } from '../compatibility.service.js';
import type { RuntimeEventService } from '../runtime/runtime-event.service.js';
import type { RuntimeHealthService } from '../runtime/runtime-health.service.js';
import type { BusinessForecastService } from '../business-intelligence/business-forecast.service.js';
import type { BusinessMemoryService } from '../business-intelligence/business-memory.service.js';
import type { BusinessRecommendationService, BusinessRecommendationRecord } from '../business-intelligence/business-recommendation.service.js';
import type { BusinessAnomalyService, BusinessAnomalyRecord } from '../business-intelligence/business-anomaly.service.js';
import type { CompanyBrainService } from '../business-intelligence/company-brain.service.js';
import type { BusinessAlertingService, BusinessAlertRecord } from '../business-intelligence/business-alerting.service.js';
import type { BusinessAlertPrioritizationService, BusinessAlertGroupRecord } from '../business-intelligence/business-alert-prioritization.service.js';
import type { BusinessRootCauseService, BusinessRootCauseRecord } from '../business-intelligence/business-root-cause.service.js';
import type { BusinessDecisionService, BusinessDecisionDetails } from '../business-intelligence/business-decision.service.js';
import type { BusinessKnowledgeGraphService, BusinessGraphChain, BusinessGraphSubgraph } from '../business-intelligence/business-knowledge-graph.service.js';
import type { ExecutiveCopilotService } from '../business-intelligence/executive-copilot.service.js';
import type { ExecutiveCopilotFinalService } from '../business-intelligence/executive-copilot-final.service.js';
import type { WorkforceIntelligenceService, WorkforceAlertRecord, WorkforceRecommendationRecord } from '../workforce/workforce-intelligence.service.js';
import { formatWorkforceEmployeeForArabic, formatWorkforceDecisionForArabic } from '../workforce/workforce-intelligence.service.js';
import type { CustomerIntelligenceService, CustomerRecommendationRecord } from '../customer/customer-intelligence.service.js';
import { formatCustomerMemoryForArabic, formatCustomerDecisionForArabic } from '../customer/customer-intelligence.service.js';
import type { MarketingIntelligenceService, MarketingAlertRecord, MarketingRecommendationRecord } from '../marketing/marketing-intelligence.service.js';
import { formatMarketingAudienceForArabic, formatMarketingDecisionForArabic, formatMarketingOpportunityForArabic } from '../marketing/marketing-intelligence.service.js';
import type { OllamaGatewayService } from '../ai/ollama-gateway.service.js';
import type { AssistantHandler, AssistantRequest } from './assistant-intent-registry.js';

export interface AssistantHandlerDependencies {
  runtimeHealthService?: RuntimeHealthService;
  runtimeEventService?: RuntimeEventService;
  backupService?: BackupService;
  compatibilityService?: CompatibilityService;
  businessMemoryService?: BusinessMemoryService;
  businessForecastService?: BusinessForecastService;
  businessRecommendationService?: BusinessRecommendationService;
  businessAnomalyService?: BusinessAnomalyService;
  companyBrainService?: CompanyBrainService;
  businessAlertingService?: BusinessAlertingService;
  businessAlertPrioritizationService?: BusinessAlertPrioritizationService;
  businessRootCauseService?: BusinessRootCauseService;
  businessDecisionService?: BusinessDecisionService;
  businessKnowledgeGraphService?: BusinessKnowledgeGraphService;
  executiveCopilotService?: ExecutiveCopilotService;
  executiveCopilotFinalService?: ExecutiveCopilotFinalService;
  workforceIntelligenceService?: WorkforceIntelligenceService;
  customerIntelligenceService?: CustomerIntelligenceService;
  marketingIntelligenceService?: MarketingIntelligenceService;
  ollamaGatewayService?: OllamaGatewayService;
}

export interface AssistantHandlerRegistrar {
  registerHandler(handlerName: string, handler: AssistantHandler): void;
}

type Row = Record<string, unknown>;

function todayPrefix() {
  return new Date().toISOString().slice(0, 10);
}

function formatNumber(value: unknown) {
  const numeric = Number(value ?? 0);
  if (!Number.isFinite(numeric)) return '0';
  return new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 }).format(numeric);
}

function formatMoney(value: unknown) {
  return `${formatNumber(value)} جنيه`;
}

function formatPercent(value: unknown) {
  const numeric = Number(value ?? 0);
  if (!Number.isFinite(numeric)) return '0%';
  return `${formatNumber(numeric * 100)}%`;
}

function formatDate(value: unknown) {
  if (!value) return 'غير متاح';
  const date = new Date(String(value));
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString('ar-EG');
}

function cleanSearchText(request: AssistantRequest) {
  return String(request.text || '')
    .replace(/هات|اعرض|وريني|ابحث|عن|المنتج|منتج|ده|دا|دي|فين|موقع/gi, ' ')
    .replace(/[^\p{L}\p{N}\s-]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

class AssistantReadOnlyHandlers {
  constructor(private readonly deps: AssistantHandlerDependencies) {}

  handleRuntimeHealth = async () => {
    if (!this.deps.runtimeHealthService) return this.unavailable('صحة النظام');
    const health = this.deps.runtimeHealthService.getRuntimeHealthSummary();
    const backup = health.backupSummary ?? {};
    const eventStats = health.eventStats ?? {};

    return [
      'ملخص صحة النظام:',
      `الحالة: ${this.translateStatus(health.status)}`,
      `مشاكل حرجة: ${formatNumber(health.criticalCount)}`,
      `تحذيرات: ${formatNumber(health.warningCount)}`,
      `Runtime events: ${formatNumber((eventStats as any).total ?? 0)}`,
      `آخر نسخة احتياطية: ${(backup as any).latestBackupStatus ?? 'غير متاح'}`,
      `Telegram: ${(health.telegram as any)?.observerStatus ?? 'غير متاح'}`,
      `آخر فحص: ${formatDate(health.lastCheckedAt)}`
    ].join('\n');
  };

  handleRuntimeEvents = async () => {
    if (!this.deps.runtimeEventService) return this.unavailable('أحداث النظام');
    const events = this.deps.runtimeEventService.listEvents({ limit: 10 });
    if (!events.length) return 'لا توجد أحداث runtime حديثة.';

    return [
      'آخر أحداث النظام:',
      ...events.slice(0, 10).map((event) => `- ${event.eventType} (${event.severity}) - ${formatDate(event.createdAt)}`)
    ].join('\n');
  };

  handleRuntimeBackupStatus = async () => {
    if (!this.deps.backupService) return this.unavailable('حالة النسخ الاحتياطي');
    const backups = await this.deps.backupService.listBackups(5);
    if (!backups.length) return 'لا توجد نسخ احتياطية مسجلة حتى الآن.';

    return [
      `حالة النسخ الاحتياطي: ${formatNumber(backups.length)} آخر سجلات`,
      ...backups.map((backup: any) => `- ${backup.status ?? 'unknown'} | ${formatDate(backup.created_at ?? backup.createdAt)} | ${backup.reason ?? 'بدون سبب'}`)
    ].join('\n');
  };

  handleInventoryLowStock = async () => {
    if (!this.tableExists('products') || !this.tableExists('inventory_balances')) return this.unavailable('المخزون الحرج');
    const total = this.scalar(`
      SELECT COUNT(1) as value
      FROM (
        SELECT p.id, COALESCE(SUM(ib.qty_on_hand), 0) as qty, COALESCE(p.min_stock, 0) as minStock
        FROM products p
        LEFT JOIN inventory_balances ib ON ib.product_id = p.id
        WHERE p.is_active = 1
        GROUP BY p.id
        HAVING minStock > 0 AND qty <= minStock
      )
    `);
    const rows = this.rows<{ sku: string; name: string; qty: number; minStock: number }>(`
      SELECT p.sku, p.name, COALESCE(SUM(ib.qty_on_hand), 0) as qty, COALESCE(p.min_stock, 0) as minStock
      FROM products p
      LEFT JOIN inventory_balances ib ON ib.product_id = p.id
      WHERE p.is_active = 1
      GROUP BY p.id, p.sku, p.name, p.min_stock
      HAVING minStock > 0 AND qty <= minStock
      ORDER BY qty ASC, p.name ASC
      LIMIT 5
    `);

    if (total === 0) return 'لا توجد منتجات تحت حد المخزون الحرج حاليًا.';
    return [
      `المخزون الحرج: ${formatNumber(total)} منتج.`,
      ...rows.map((row) => `- ${row.name} (${row.sku}): المتاح ${formatNumber(row.qty)} / الحد ${formatNumber(row.minStock)}`)
    ].join('\n');
  };

  handleInventoryProductLocation = async (request: AssistantRequest) => {
    if (!this.tableExists('product_locations') || !this.tableExists('storage_locations')) return this.unavailable('مواقع المنتجات');
    const query = cleanSearchText(request);
    const params: unknown[] = [];
    let filter = '';
    if (query) {
      filter = 'AND (p.name LIKE ? OR p.sku LIKE ?)';
      params.push(`%${query}%`, `%${query}%`);
    }
    const rows = this.rows<{ sku: string; name: string; locationName: string; locationCode: string; quantity: number }>(`
      SELECT p.sku, p.name, sl.name as locationName, sl.code as locationCode, pl.quantity
      FROM product_locations pl
      JOIN products p ON p.id = pl.product_id
      JOIN storage_locations sl ON sl.id = pl.location_id
      WHERE p.is_active = 1 ${filter}
      ORDER BY pl.is_primary DESC, pl.pick_priority ASC, p.name ASC
      LIMIT 5
    `, ...params);

    if (!rows.length) return query ? 'لم أجد موقعًا مطابقًا لهذا المنتج.' : 'اكتب اسم المنتج بعد /ask لعرض موقعه.';
    return [
      'مواقع المنتجات:',
      ...rows.map((row) => `- ${row.name} (${row.sku}): ${row.locationName} / ${row.locationCode} - كمية ${formatNumber(row.quantity)}`)
    ].join('\n');
  };

  handleInventoryDeadStock = async () => {
    if (!this.tableExists('products') || !this.tableExists('sale_items') || !this.tableExists('sales')) return this.unavailable('المخزون الراكد');
    const total = this.scalar(`
      SELECT COUNT(1) as value
      FROM products p
      WHERE p.is_active = 1
        AND NOT EXISTS (
          SELECT 1
          FROM sale_items si
          JOIN sales s ON s.id = si.sale_id
          WHERE si.product_id = p.id
            AND s.status = 'posted'
            AND s.created_at >= datetime('now', '-90 days')
        )
    `);
    return `المخزون الراكد المحتمل خلال آخر 90 يوم: ${formatNumber(total)} منتج.`;
  };

  handleInventoryLatestMovements = async () => {
    if (this.tableExists('inventory_location_movements')) {
      const rows = this.rows<{ name: string; movementType: string; quantity: number; createdAt: string }>(`
        SELECT p.name, m.movement_type as movementType, m.quantity, m.created_at as createdAt
        FROM inventory_location_movements m
        JOIN products p ON p.id = m.product_id
        ORDER BY m.created_at DESC
        LIMIT 5
      `);
      if (rows.length) {
        return ['آخر تحركات المخزون:', ...rows.map((row) => `- ${row.name}: ${row.movementType} (${formatNumber(row.quantity)}) - ${formatDate(row.createdAt)}`)].join('\n');
      }
    }

    if (!this.tableExists('inventory_movements')) return this.unavailable('تحركات المخزون');
    const rows = this.rows<{ name: string; movementType: string; qtyDelta: number; createdAt: string }>(`
      SELECT p.name, m.movement_type as movementType, m.qty_delta as qtyDelta, m.created_at as createdAt
      FROM inventory_movements m
      JOIN products p ON p.id = m.product_id
      ORDER BY m.created_at DESC
      LIMIT 5
    `);
    if (!rows.length) return 'لا توجد تحركات مخزون حديثة.';
    return ['آخر تحركات المخزون:', ...rows.map((row) => `- ${row.name}: ${row.movementType} (${formatNumber(row.qtyDelta)}) - ${formatDate(row.createdAt)}`)].join('\n');
  };

  handleMarketingActiveCampaigns = async () => {
    if (!this.tableExists('marketing_campaigns')) return this.unavailable('الحملات التسويقية');
    const active = this.scalar("SELECT COUNT(1) as value FROM marketing_campaigns WHERE status IN ('active','running','scheduled')");
    const total = this.scalar('SELECT COUNT(1) as value FROM marketing_campaigns');
    return `الحملات التسويقية: ${formatNumber(active)} نشطة من إجمالي ${formatNumber(total)}.`;
  };

  handleMarketingCouponSummary = async () => {
    if (!this.tableExists('marketing_coupons')) return this.unavailable('ملخص الكوبونات');
    const active = this.scalar("SELECT COUNT(1) as value FROM marketing_coupons WHERE status = 'active'");
    const suggested = this.scalar("SELECT COUNT(1) as value FROM marketing_coupons WHERE status = 'suggested'");
    const used = this.columnExists('marketing_coupons', 'used_at')
      ? this.scalar("SELECT COUNT(1) as value FROM marketing_coupons WHERE status = 'used' AND substr(COALESCE(used_at,''),1,10) = ?", 0, todayPrefix())
      : this.scalar("SELECT COUNT(1) as value FROM marketing_coupons WHERE status = 'used'");
    return `ملخص الكوبونات: ${formatNumber(active)} نشط، ${formatNumber(suggested)} مقترح، ${formatNumber(used)} مستخدم اليوم.`;
  };

  handleMarketingFailedMessages = async () => {
    if (!this.tableExists('whatsapp_queue')) return this.unavailable('ملخص الرسائل الفاشلة');
    const sourceFilter = this.columnExists('whatsapp_queue', 'source_module') ? "AND source_module = 'marketing'" : '';
    const failed = this.scalar(`SELECT COUNT(1) as value FROM whatsapp_queue WHERE status = 'failed' ${sourceFilter}`);
    const pending = this.scalar(`SELECT COUNT(1) as value FROM whatsapp_queue WHERE status IN ('pending','scheduled','retrying') ${sourceFilter}`);
    return `رسائل التسويق: ${formatNumber(failed)} فاشلة، ${formatNumber(pending)} في الانتظار أو إعادة المحاولة.`;
  };

  handleProductsSearch = async (request: AssistantRequest) => {
    if (!this.tableExists('products')) return this.unavailable('بحث المنتجات');
    const query = cleanSearchText(request);
    const params: unknown[] = [];
    let filter = 'WHERE p.is_active = 1';
    if (query) {
      filter += ' AND (p.name LIKE ? OR p.sku LIKE ?)';
      params.push(`%${query}%`, `%${query}%`);
    }
    const rows = this.rows<{ sku: string; name: string; priceRetail: number; costPrice: number }>(`
      SELECT p.sku, p.name, p.price_retail as priceRetail, p.cost_price as costPrice
      FROM products p
      ${filter}
      ORDER BY p.name ASC
      LIMIT 5
    `, ...params);
    if (!rows.length) return 'لم أجد منتجات مطابقة.';
    return ['نتائج المنتجات:', ...rows.map((row) => `- ${row.name} (${row.sku}) - سعر ${formatMoney(row.priceRetail)}`)].join('\n');
  };

  handleProductsProfitability = async () => {
    if (!this.tableExists('products')) return this.unavailable('ربحية المنتجات');
    const rows = this.rows<{ sku: string; name: string; margin: number }>(`
      SELECT sku, name, (price_retail - cost_price) as margin
      FROM products
      WHERE is_active = 1
      ORDER BY margin DESC
      LIMIT 5
    `);
    if (!rows.length) return 'لا توجد بيانات منتجات كافية لعرض الربحية.';
    return ['أعلى هوامش ربح تقديرية:', ...rows.map((row) => `- ${row.name} (${row.sku}): ${formatMoney(row.margin)}`)].join('\n');
  };

  handleProductsCompatibility = async () => {
    if (!this.deps.compatibilityService) return this.unavailable('توافق المنتجات');
    const stats = this.deps.compatibilityService.getGraphStats();
    return [
      'ملخص توافق المنتجات:',
      `المنتجات: ${formatNumber(stats.nodeCount)}`,
      `العلاقات النشطة: ${formatNumber(stats.edgeCount)}`,
      `التعارضات المفتوحة: ${formatNumber(stats.conflictCount)}`,
      `العلاقات القديمة: ${formatNumber(stats.staleEdgeCount)}`
    ].join('\n');
  };

  handleProductsAlternatives = async () => {
    if (!this.tableExists('product_graph_edges')) return this.unavailable('بدائل المنتجات');
    const count = this.scalar("SELECT COUNT(1) as value FROM product_graph_edges WHERE status = 'active' AND edge_type IN ('replacement_for','alternative_to','compatible_with')");
    return `علاقات البدائل/التوافق المتاحة للقراءة: ${formatNumber(count)} علاقة.`;
  };

  handleBusinessMemoryOverview = async () => {
    if (!this.deps.businessMemoryService) return this.unavailable('ذاكرة الأعمال');
    const summary = this.deps.businessMemoryService.getSummary();
    this.deps.businessMemoryService.recordSnapshot({
      source: 'assistant',
      module: 'business',
      title: 'Business memory overview',
      summary: 'Assistant requested business memory overview',
      payload: {
        totalSnapshots: summary.totalSnapshots,
        totalEvents: summary.totalEvents
      }
    });

    const sources = Object.entries(summary.snapshotsBySource)
      .map(([source, count]) => `${source}: ${formatNumber(count)}`)
      .join(', ') || 'غير متوفر';

    return [
      'ملخص ذاكرة الأعمال:',
      `إجمالي اللقطات: ${formatNumber(summary.totalSnapshots)}.`,
      `إجمالي الأحداث: ${formatNumber(summary.totalEvents)}.`,
      `آخر لقطة: ${formatDate(summary.latestSnapshotAt)}`,
      `آخر حدث: ${formatDate(summary.latestEventAt)}`,
      `مصادر اللقطات: ${sources}`
    ].join('\n');
  };

  handleBusinessProductsMemory = async () => {
    if (!this.tableExists('products')) return this.unavailable('ذاكرة المنتجات');
    const rows = this.rows<{ sku: string; name: string; qty: number; lastSale: string | null }>(`
      SELECT p.sku, p.name, COALESCE(SUM(ib.qty_on_hand), 0) as qty, MAX(s.created_at) as lastSale
      FROM products p
      LEFT JOIN inventory_balances ib ON ib.product_id = p.id
      LEFT JOIN sale_items si ON si.product_id = p.id
      LEFT JOIN sales s ON s.id = si.sale_id AND s.status = 'posted'
      WHERE p.is_active = 1
      GROUP BY p.id, p.sku, p.name
      ORDER BY qty ASC, p.name ASC
      LIMIT 5
    `);

    if (!rows.length) return 'لا توجد بيانات كافية لعرض ذاكرة المنتجات.';
    this.deps.businessMemoryService?.recordSnapshot({
      source: 'assistant',
      module: 'products',
      title: 'Products memory overview',
      summary: `Read ${rows.length} products from business memory query`,
      payload: {
        products: rows.map((row) => ({ sku: row.sku, name: row.name, qty: row.qty, lastSale: row.lastSale }))
      }
    });

    return [
      'ذاكرة المنتجات (أقل 5 منتجات حسب الكمية المتاحة):',
      ...rows.map((row) => `- ${row.name} (${row.sku}): كمية ${formatNumber(row.qty)}${row.lastSale ? `، آخر بيع ${formatDate(row.lastSale)}` : ''}`)
    ].join('\n');
  };

  handleBusinessStockRisk = async () => {
    if (!this.tableExists('products') || !this.tableExists('inventory_balances') || !this.tableExists('sales') || !this.tableExists('sale_items')) return this.unavailable('مخاطر المخزون');
    const lowStockCount = this.scalar(`
      SELECT COUNT(1) as value
      FROM (
        SELECT p.id, COALESCE(SUM(ib.qty_on_hand), 0) as qty, COALESCE(p.min_stock, 0) as minStock
        FROM products p
        LEFT JOIN inventory_balances ib ON ib.product_id = p.id
        WHERE p.is_active = 1
        GROUP BY p.id
        HAVING minStock > 0 AND qty <= minStock
      )
    `);
    const deadStockCount = this.scalar(`
      SELECT COUNT(1) as value
      FROM products p
      WHERE p.is_active = 1
        AND NOT EXISTS (
          SELECT 1
          FROM sale_items si
          JOIN sales s ON s.id = si.sale_id
          WHERE si.product_id = p.id
            AND s.status = 'posted'
            AND s.created_at >= datetime('now', '-90 days')
        )
    `);
    const rows = this.rows<{ name: string; sku: string; qty: number; minStock: number }>(`
      SELECT p.name, p.sku, COALESCE(SUM(ib.qty_on_hand), 0) as qty, COALESCE(p.min_stock, 0) as minStock
      FROM products p
      LEFT JOIN inventory_balances ib ON ib.product_id = p.id
      WHERE p.is_active = 1
      GROUP BY p.id, p.name, p.sku, p.min_stock
      HAVING minStock > 0 AND qty <= minStock
      ORDER BY qty ASC
      LIMIT 5
    `);

    this.deps.businessMemoryService?.recordSnapshot({
      source: 'assistant',
      module: 'inventory',
      title: 'Inventory stock risk overview',
      summary: `Low stock ${lowStockCount}, dead stock ${deadStockCount}.`,
      payload: { lowStockCount, deadStockCount }
    });

    return [
      'ملخص مخاطر المخزون:',
      `منتجات منخفضة المخزون: ${formatNumber(lowStockCount)}.`,
      `منتجات راكدة محتملة: ${formatNumber(deadStockCount)}.`,
      'أعلى 5 منتجات منخفضة:',
      ...rows.map((row) => `- ${row.name} (${row.sku}): ${formatNumber(row.qty)} / الحد ${formatNumber(row.minStock)}`)
    ].join('\n');
  };

  handleBusinessDormantCustomers = async () => {
    if (!this.tableExists('customers') || !this.tableExists('sales')) return this.unavailable('العملاء الخاملين');
    const rows = this.rows<{ name: string; phone: string | null; lastPurchase: string | null }>(`
      SELECT c.name, c.phone, MAX(s.created_at) as lastPurchase
      FROM customers c
      LEFT JOIN sales s ON s.customer_id = c.id AND s.status = 'posted'
      GROUP BY c.id, c.name, c.phone
      HAVING lastPurchase IS NULL OR lastPurchase <= datetime('now', '-90 days')
      ORDER BY lastPurchase ASC
      LIMIT 5
    `);

    if (!rows.length) return 'لا توجد بيانات عن العملاء الخاملين في الوقت الحالي.';
    this.deps.businessMemoryService?.recordSnapshot({
      source: 'assistant',
      module: 'sales',
      title: 'Dormant customer memory overview',
      summary: `Found ${rows.length} dormant customers.`,
      payload: { customers: rows.map((row) => ({ name: row.name, phone: row.phone, lastPurchase: row.lastPurchase })) }
    });

    return [
      'العملاء الخاملين المحتملين:',
      ...rows.map((row) => `- ${row.name}${row.phone ? ` (${row.phone})` : ''}: آخر شراء ${row.lastPurchase ? formatDate(row.lastPurchase) : 'لا يوجد'} `)
    ].join('\n');
  };

  handleForecastSummary = async () => {
    if (!this.deps.businessForecastService) return this.unavailable('توقعات الأعمال');
    const summary = this.deps.businessForecastService.getForecastSummary();
    return [
      'ملخص التوقعات:',
      `منتجات متوقع نفادها قريبًا: ${formatNumber(summary.stockoutLikelyCount)}.`,
      `منتجات ذات احتمال ركود مرتفع: ${formatNumber(summary.deadStockHighCount)}.`,
      `عملاء معرضون للتوقف: ${formatNumber(summary.customerChurnHighCount)}.`,
      `موردون مناسبون للشراء القادم: ${formatNumber(summary.supplierRecommendedCount)}.`,
      `مخاطر أداء الموظفين: ${formatNumber(summary.staffRiskCount)}.`,
      `آخر تحديث: ${formatDate(summary.updatedAt)}`,
      'هذه توقعات قراءة فقط، ولم يتم تنفيذ أي إجراء.'
    ].join('\n');
  };

  handleForecastStockout = async () => {
    if (!this.deps.businessForecastService) return this.unavailable('توقعات نفاد المخزون');
    const rows = this.deps.businessForecastService.listStockoutForecasts({ limit: 5 });
    if (!rows.length) return 'لا توجد توقعات نفاد مخزون متاحة حاليًا. شغّل إعادة بناء التوقعات أولًا.';
    return [
      'المنتجات المتوقع نفادها قريبًا:',
      ...rows.map((row) => `- ${row.productName ?? row.productId}: مخزون ${formatNumber(row.stockQty)}، متوسط يومي ${formatNumber(row.avgDailyQty30d)}، أيام للنفاد ${row.daysToStockout === null ? 'غير متاح' : formatNumber(row.daysToStockout)}، احتمال ${formatPercent(row.stockoutProbability)}`),
      'قراءة فقط: لا يوجد طلب شراء أو تعديل مخزون.'
    ].join('\n');
  };

  handleForecastDeadStock = async () => {
    if (!this.deps.businessForecastService) return this.unavailable('توقعات الركود');
    const rows = this.deps.businessForecastService.listDeadStockForecasts({ limit: 5 });
    if (!rows.length) return 'لا توجد توقعات ركود متاحة حاليًا. شغّل إعادة بناء التوقعات أولًا.';
    return [
      'المنتجات المتوقع ركودها:',
      ...rows.map((row) => `- ${row.productName ?? row.productId}: احتمال الركود ${formatPercent(row.deadStockProbability)}، متوسط يومي ${formatNumber(row.avgDailyQty30d)}، الثقة ${formatPercent(row.forecastConfidence)}`),
      'قراءة فقط: لا يتم إنشاء حملة أو خصم أو تعديل سعر.'
    ].join('\n');
  };

  handleForecastCustomerChurn = async () => {
    if (!this.deps.businessForecastService) return this.unavailable('توقع توقف العملاء');
    const rows = this.deps.businessForecastService.listCustomerChurnForecasts({ limit: 10 });
    if (!rows.length) return 'لا توجد توقعات توقف عملاء متاحة حاليًا.';
    return [
      `العملاء المعرضون للتوقف (أعلى ${rows.length}):`,
      ...rows.map((row) => `- ${row.customerName ?? row.customerId}: الشريحة ${row.segment ?? 'غير متاح'}، المخاطر ${formatPercent(row.churnRisk)}، الصحة ${formatNumber(row.customerHealthScore)}`),
      'قراءة فقط: لا يتم إنشاء حملة ولا إرسال WhatsApp.'
    ].join('\n');
  };

  handleForecastSuppliers = async () => {
    if (!this.deps.businessForecastService) return this.unavailable('توقع الموردين');
    const rows = this.deps.businessForecastService.listSupplierForecasts({ limit: 5 });
    if (!rows.length) return 'لا توجد توقعات موردين متاحة حاليًا.';
    return [
      'تقييم الموردين للشراء القادم:',
      ...rows.map((row) => `- ${row.supplierName ?? row.supplierId}: المخاطر ${row.riskLevel ?? 'غير متاح'}، الاعتماد ${formatPercent(row.dependencyScore)}، توصية الشراء ${formatPercent(row.purchaseRecommendationScore)}`),
      'قراءة فقط: لا يتم إنشاء طلب شراء.'
    ].join('\n');
  };

  handleForecastStaff = async () => {
    if (!this.deps.businessForecastService) return this.unavailable('توقع أداء الموظفين');
    const rows = this.deps.businessForecastService.listStaffForecasts({ limit: 5 });
    if (!rows.length) return 'لا توجد توقعات موظفين متاحة حاليًا.';
    return [
      'توقع أداء الموظفين:',
      ...rows.map((row) => `- ${row.staffName ?? row.staffId}: مبيعات 30 يوم ${formatMoney(row.sales30d)}، الاتجاه ${row.performanceTrend ?? 'غير متاح'}، احتمال الهدف ${formatPercent(row.targetProbability)}، مخاطر الأداء ${formatPercent(row.performanceRisk)}`),
      'قراءة فقط: لا يتم تغيير عمولات أو أهداف.'
    ].join('\n');
  };

  handleRecommendationSummary = async () => {
    if (!this.deps.businessRecommendationService) return this.unavailable('توصيات الأعمال');
    const summary = this.deps.businessRecommendationService.getRecommendationSummary();
    const lines = summary.topRecommendations.map((row, index) => `${index + 1}. ${this.formatRecommendationLine(row)}`);
    return [
      'ملخص التوصيات العملية:',
      `إجمالي التوصيات النشطة: ${formatNumber(summary.activeCount)}`,
      `حرجة: ${formatNumber(summary.criticalCount)}`,
      `تأثير مرتفع: ${formatNumber(summary.highImpactCount)}`,
      `استعجال مرتفع: ${formatNumber(summary.highUrgencyCount)}`,
      `قيمة تقديرية: ${formatMoney(summary.estimatedValueTotal)}`,
      '',
      'أهم التوصيات:',
      ...(lines.length ? lines : ['لا توجد توصيات نشطة حاليًا. شغّل إعادة بناء التوصيات أولًا.']),
      '',
      'قراءة فقط: لا يتم تنفيذ شراء أو حملة أو تعديل مخزون أو سعر.'
    ].join('\n');
  };

  handleRecommendationPurchasing = async () => {
    if (!this.deps.businessRecommendationService) return this.unavailable('توصيات الشراء');
    const rows = this.deps.businessRecommendationService.listSupplierRecommendations({ limit: 5 });
    if (!rows.length) return 'لا توجد توصيات شراء أو موردين نشطة حاليًا.';
    return [
      'توصيات الشراء والموردين:',
      ...rows.map((row, index) => `${index + 1}. ${this.formatRecommendationLine(row)}`),
      '',
      'قراءة فقط: لا يتم إنشاء طلب شراء.'
    ].join('\n');
  };

  handleRecommendationRestock = async () => {
    if (!this.deps.businessRecommendationService) return this.unavailable('توصيات إعادة الطلب');
    const rows = this.deps.businessRecommendationService.listRestockRecommendations({ limit: 5 });
    if (!rows.length) return 'لا توجد توصيات إعادة طلب نشطة حاليًا.';
    return [
      'المنتجات المقترح مراجعة إعادة طلبها:',
      ...rows.map((row, index) => `${index + 1}. ${this.formatRecommendationLine(row)}`),
      '',
      'قراءة فقط: لا يتم إنشاء طلب شراء ولا تعديل مخزون.'
    ].join('\n');
  };

  handleRecommendationCustomers = async () => {
    if (!this.deps.businessRecommendationService) return this.unavailable('توصيات العملاء');
    const rows = this.deps.businessRecommendationService.listCustomerRecommendations({ limit: 5 });
    if (!rows.length) return 'لا توجد توصيات تواصل مع العملاء نشطة حاليًا.';
    return [
      'توصيات العملاء:',
      ...rows.map((row, index) => `${index + 1}. ${this.formatRecommendationLine(row)}`),
      '',
      'قراءة فقط: لا يتم إنشاء حملة ولا إرسال WhatsApp.'
    ].join('\n');
  };

  handleRecommendationSuppliers = async () => {
    if (!this.deps.businessRecommendationService) return this.unavailable('توصيات الموردين');
    const rows = this.deps.businessRecommendationService.listSupplierRecommendations({ limit: 5 });
    if (!rows.length) return 'لا توجد توصيات موردين نشطة حاليًا.';
    return [
      'توصيات الموردين:',
      ...rows.map((row, index) => `${index + 1}. ${this.formatRecommendationLine(row)}`),
      '',
      'قراءة فقط: لا يتم إنشاء طلب شراء.'
    ].join('\n');
  };

  handleRecommendationStaff = async () => {
    if (!this.deps.businessRecommendationService) return this.unavailable('توصيات الموظفين');
    const rows = this.deps.businessRecommendationService.listStaffRecommendations({ limit: 5 });
    if (!rows.length) return 'لا توجد توصيات موظفين نشطة حاليًا.';
    return [
      'توصيات الموظفين:',
      ...rows.map((row, index) => `${index + 1}. ${this.formatRecommendationLine(row)}`),
      '',
      'قراءة فقط: لا يتم تغيير أهداف أو عمولات.'
    ].join('\n');
  };

  handleRecommendationMarketing = async () => {
    if (!this.deps.businessRecommendationService) return this.unavailable('الفرص التسويقية');
    const rows = this.deps.businessRecommendationService.listRecommendations({ module: 'marketing', status: 'active', limit: 5 });
    if (!rows.length) return 'لا توجد فرص تسويقية نشطة حاليًا.';
    return [
      'الفرص التسويقية:',
      ...rows.map((row, index) => `${index + 1}. ${this.formatRecommendationLine(row)}`),
      '',
      'قراءة فقط: لا يتم إنشاء حملة ولا كوبون ولا إرسال WhatsApp.'
    ].join('\n');
  };

  handleRecommendationConvertToPlan = async (request: AssistantRequest) => {
    if (!this.deps.businessRecommendationService) return this.unavailable('تحويل التوصية إلى خطة');
    const id = this.extractIdToken(request.text);
    if (!id) {
      return 'اذكر معرف التوصية بعد الطلب. مثال: حوّل التوصية abc12345 إلى خطة.';
    }
    try {
      const result = this.deps.businessRecommendationService.convertRecommendationToAssistantPlan(id);
      return [
        'تم تحويل التوصية إلى خطة آمنة فقط.',
        `التوصية: ${result.recommendation.id.slice(0, 8)}`,
        `الخطة: ${result.plan.id.slice(0, 8)}`,
        `نوع الخطة: ${result.plan.planType}`,
        '',
        'لم يتم إنشاء مسودة أو طلب موافقة أو تنفيذ أي إجراء.'
      ].join('\n');
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message.includes('ambiguous')) return 'المعرف غير كافٍ، استخدم المعرف الكامل.';
      return 'لم أجد توصية بهذا المعرف.';
    }
  };

  handleAlertSummary = async () => {
    if (!this.deps.businessAlertingService) return this.unavailable('تنبيهات الأعمال');
    const summary = this.deps.businessAlertingService.getAlertSummary();
    const lines = summary.topAlerts.map((row, index) => `${index + 1}. ${this.formatAlertLine(row)}`);
    return [
      'ملخص التنبيهات الحالية:',
      `النشطة: ${formatNumber(summary.activeCount)}`,
      `حرجة: ${formatNumber(summary.criticalCount)}`,
      `عالية: ${formatNumber(summary.highCount)}`,
      `متوسطة: ${formatNumber(summary.mediumCount)}`,
      `منخفضة: ${formatNumber(summary.lowCount)}`,
      `تنبيهات المخزون: ${formatNumber(summary.inventoryCount)}`,
      `آخر تنبيه: ${formatDate(summary.latestAlertAt)}`,
      '',
      'أهم التنبيهات:',
      ...(lines.length ? lines : ['لا توجد تنبيهات نشطة حالياً.']),
      '',
      'قراءة فقط: لا يتم تنفيذ أي إجراء تجاري.'
    ].join('\n');
  };

  handleAlertCritical = async () => {
    if (!this.deps.businessAlertingService) return this.unavailable('التنبيهات الحرجة');
    const rows = this.deps.businessAlertingService.listCriticalAlerts({ limit: 5 });
    if (!rows.length) return 'لا توجد تنبيهات حرجة نشطة حالياً.';
    return [
      'التنبيهات الحرجة:',
      ...rows.map((row, index) => `${index + 1}. ${this.formatAlertLine(row)}`),
      '',
      'قراءة فقط: لا يوجد تنفيذ تلقائي.'
    ].join('\n');
  };

  handleAlertTopRisk = async () => {
    if (!this.deps.businessAlertingService) return this.unavailable('أخطر تنبيه');
    const rows = this.deps.businessAlertingService.listAlerts({ status: 'active', limit: 1 });
    if (!rows.length) return 'لا يوجد خطر عاجل نشط حالياً.';
    const alert = rows[0];
    return [
      'أخطر تنبيه الآن:',
      this.formatAlertLine(alert),
      alert.summary,
      '',
      'هذا تنبيه للمراجعة فقط ولا ينفذ أي إجراء.'
    ].join('\n');
  };

  handleAlertInventory = async () => {
    if (!this.deps.businessAlertingService) return this.unavailable('تنبيهات المخزون');
    const rows = this.deps.businessAlertingService.listAlerts({ status: 'active', module: 'inventory', limit: 5 });
    if (!rows.length) return 'لا توجد تنبيهات مخزون نشطة حالياً.';
    return [
      'تنبيهات المخزون:',
      ...rows.map((row, index) => `${index + 1}. ${this.formatAlertLine(row)}`),
      '',
      'قراءة فقط: لا يتم إنشاء طلب شراء أو تعديل مخزون.'
    ].join('\n');
  };

  handleAlertAcknowledge = async (request: AssistantRequest) => {
    if (!this.deps.businessAlertingService) return this.unavailable('الاعتراف بالتنبيه');
    const id = this.extractIdToken(request.text);
    if (!id) return 'اذكر معرف التنبيه. مثال: اعترف بالتنبيه abc12345.';
    try {
      const alert = this.deps.businessAlertingService.acknowledgeAlert(id);
      return [
        'تم الاعتراف بالتنبيه فقط.',
        this.formatAlertLine(alert),
        '',
        'لم يتم تنفيذ أي إجراء تجاري.'
      ].join('\n');
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message.includes('ambiguous')) return 'المعرف غير كافٍ، استخدم المعرف الكامل.';
      return 'لم أجد تنبيه بهذا المعرف.';
    }
  };

  handleAlertDismiss = async (request: AssistantRequest) => {
    if (!this.deps.businessAlertingService) return this.unavailable('تجاهل التنبيه');
    const id = this.extractIdToken(request.text);
    if (!id) return 'اذكر معرف التنبيه. مثال: تجاهل التنبيه abc12345.';
    try {
      const alert = this.deps.businessAlertingService.dismissAlert(id);
      return [
        'تم تجاهل التنبيه فقط.',
        this.formatAlertLine(alert),
        '',
        'لم يتم تنفيذ أي إجراء تجاري.'
      ].join('\n');
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message.includes('ambiguous')) return 'المعرف غير كافٍ، استخدم المعرف الكامل.';
      return 'لم أجد تنبيه بهذا المعرف.';
    }
  };

  handleAlertPrioritySummary = async () => {
    if (!this.deps.businessAlertPrioritizationService) return this.unavailable('alert priorities');
    const summary = this.deps.businessAlertPrioritizationService.getPrioritySummary();
    const lines = summary.topGroups.map((row, index) => `${index + 1}. ${this.formatAlertGroupLine(row)}`);
    return [
      'أهم التنبيهات الآن:',
      `التنبيهات النشطة: ${formatNumber(summary.totalActiveAlerts)}`,
      `مجموعات نشطة: ${formatNumber(summary.activeGroupsCount)}`,
      `تنبيهات مخفية كضوضاء: ${formatNumber(summary.hiddenNoiseCount)}`,
      '',
      ...(lines.length ? lines : ['لا توجد مجموعات تنبيهات نشطة.']),
      '',
      'قراءة فقط: لا يتم تنفيذ أي إجراء تجاري.'
    ].join('\n');
  };

  handleAlertPriorityTopFive = async () => {
    if (!this.deps.businessAlertPrioritizationService) return this.unavailable('top alert groups');
    const groups = this.deps.businessAlertPrioritizationService.listTopAlertGroups(5);
    if (!groups.length) return 'لا توجد مجموعات تنبيهات نشطة حاليًا.';
    return [
      'أول 5 مجموعات تنبيهات مهمة:',
      ...groups.map((group, index) => `${index + 1}. ${this.formatAlertGroupLine(group)}`),
      '',
      'هذا ترتيب للمراجعة فقط ولا ينفذ أي إجراء.'
    ].join('\n');
  };

  handleAlertPriorityNoise = async () => {
    if (!this.deps.businessAlertPrioritizationService) return this.unavailable('hidden noise alerts');
    const rows = this.deps.businessAlertPrioritizationService.listHiddenNoiseAlerts({ limit: 10 });
    if (!rows.length) return 'لا توجد تنبيهات مخفية كضوضاء حاليًا.';
    return [
      `تنبيهات يمكن إخفاؤها خلف المجموعات: ${formatNumber(rows.length)}`,
      ...rows.slice(0, 10).map((row, index) => `${index + 1}. ${row.id.slice(0, 8)} ضمن ${row.groupKey} | ${row.title}`),
      '',
      'لم يتم تغيير حالة التنبيهات الأصلية.'
    ].join('\n');
  };

  handleAlertPriorityInventoryPressure = async () => {
    if (!this.deps.businessAlertPrioritizationService) return this.unavailable('inventory alert pressure');
    const groups = this.deps.businessAlertPrioritizationService.listInventoryAlertGroups().slice(0, 5);
    if (!groups.length) return 'لا توجد مجموعات ضغط مخزون نشطة حاليًا.';
    return [
      'ضغط المخزون الحالي:',
      ...groups.map((group, index) => `${index + 1}. ${this.formatAlertGroupLine(group)}`),
      '',
      'لا يتم إنشاء طلب شراء أو تعديل مخزون.'
    ].join('\n');
  };

  handleAlertGroupAcknowledge = async (request: AssistantRequest) => {
    if (!this.deps.businessAlertPrioritizationService) return this.unavailable('acknowledge alert group');
    const id = this.extractIdToken(request.text);
    if (!id) return 'اذكر معرف مجموعة التنبيهات.';
    try {
      const group = this.deps.businessAlertPrioritizationService.acknowledgeGroup(id);
      return [
        'تم الاعتراف بمجموعة التنبيهات فقط.',
        this.formatAlertGroupLine(group),
        '',
        'لم يتم تغيير حالة التنبيهات الأصلية ولا تنفيذ أي إجراء.'
      ].join('\n');
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message.includes('ambiguous')) return 'المعرف غير كافٍ، استخدم المعرف الكامل.';
      return 'لم أجد مجموعة تنبيهات بهذا المعرف.';
    }
  };

  handleAlertGroupDismiss = async (request: AssistantRequest) => {
    if (!this.deps.businessAlertPrioritizationService) return this.unavailable('dismiss alert group');
    const id = this.extractIdToken(request.text);
    if (!id) return 'اذكر معرف مجموعة التنبيهات.';
    try {
      const group = this.deps.businessAlertPrioritizationService.dismissGroup(id);
      return [
        'تم تجاهل مجموعة التنبيهات فقط.',
        this.formatAlertGroupLine(group),
        '',
        'لم يتم تغيير حالة التنبيهات الأصلية ولا تنفيذ أي إجراء.'
      ].join('\n');
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message.includes('ambiguous')) return 'المعرف غير كافٍ، استخدم المعرف الكامل.';
      return 'لم أجد مجموعة تنبيهات بهذا المعرف.';
    }
  };

  handleRootCauseSummary = async () => {
    if (!this.deps.businessRootCauseService) return this.unavailable('root cause analysis');
    const summary = this.deps.businessRootCauseService.getRootCauseSummary();
    const lines = summary.topRootCauses.map((row, index) => `${index + 1}. ${this.formatRootCauseLine(row)}`);
    return [
      'تحليل أسباب المشاكل:',
      `الأسباب النشطة: ${formatNumber(summary.activeCount)}`,
      `حرجة: ${formatNumber(summary.criticalCount)}`,
      `عالية: ${formatNumber(summary.highCount)}`,
      `المخزون: ${formatNumber(summary.inventoryCount)}`,
      `الشركة: ${formatNumber(summary.companyCount)}`,
      `الموردين: ${formatNumber(summary.supplierCount)}`,
      '',
      ...(lines.length ? lines : ['لا توجد أسباب جذرية نشطة مدعومة ببيانات كافية.']),
      '',
      'قراءة فقط: لا يتم تنفيذ أي إجراء تجاري.'
    ].join('\n');
  };

  handleRootCauseInventory = async () => {
    if (!this.deps.businessRootCauseService) return this.unavailable('inventory root causes');
    const rows = this.deps.businessRootCauseService.listInventoryCauses();
    if (!rows.length) return 'لا توجد أسباب مخزون مدعومة ببيانات كافية حاليًا.';
    return [
      'لماذا المخزون سيء:',
      ...rows.slice(0, 5).map((row, index) => `${index + 1}. ${this.formatRootCauseLine(row)}\n   السبب الرئيسي: ${row.primaryCause}`),
      '',
      'لا يتم إنشاء طلب شراء أو تعديل مخزون.'
    ].join('\n');
  };

  handleRootCauseCompany = async () => {
    if (!this.deps.businessRootCauseService) return this.unavailable('company root causes');
    const rows = this.deps.businessRootCauseService.listCompanyCauses();
    if (!rows.length) return 'لا توجد أسباب لانخفاض الصحة العامة مدعومة ببيانات كافية حاليًا.';
    return [
      'سبب انخفاض الصحة العامة:',
      ...rows.slice(0, 5).map((row, index) => `${index + 1}. ${this.formatRootCauseLine(row)}\n   ${row.summary}`),
      '',
      'قراءة فقط: لا يوجد تنفيذ تلقائي.'
    ].join('\n');
  };

  handleRootCauseRisks = async () => {
    if (!this.deps.businessRootCauseService) return this.unavailable('risk root causes');
    const rows = this.deps.businessRootCauseService.listRootCauses({ status: 'active', limit: 5 });
    if (!rows.length) return 'لا توجد أسباب مخاطر نشطة مدعومة ببيانات كافية حاليًا.';
    const root = rows[0];
    return [
      'السبب الرئيسي للمخاطر:',
      this.formatRootCauseLine(root),
      `السبب الرئيسي: ${root.primaryCause}`,
      `الملخص: ${root.summary}`,
      '',
      'هذه قراءة تحليلية فقط ولا تنفذ أي إجراء.'
    ].join('\n');
  };

  handleRootCauseAlertVolume = async () => {
    if (!this.deps.businessRootCauseService) return this.unavailable('alert root causes');
    const rows = this.deps.businessRootCauseService.listRootCauses({ status: 'active', limit: 5 });
    const alertRelated = rows.filter((row) => row.sourceAlertGroupId || row.rootCauseType.includes('stockout') || row.rootCauseType.includes('dead_stock') || row.rootCauseType.includes('company'));
    if (!alertRelated.length) return 'لا توجد أسباب واضحة لكثرة التنبيهات مدعومة ببيانات كافية حاليًا.';
    return [
      'لماذا توجد تنبيهات كثيرة:',
      ...alertRelated.slice(0, 5).map((row, index) => `${index + 1}. ${this.formatRootCauseLine(row)}\n   ${row.summary}`),
      '',
      'لم يتم حذف أو تغيير التنبيهات الأصلية.'
    ].join('\n');
  };

  handleExecutiveCopilotSummary = async () => {
    if (!this.deps.executiveCopilotService) return this.unavailable('Executive Copilot');
    return this.deps.executiveCopilotService.getExecutiveSummary().text;
  };

  handleExecutiveCopilotNextAction = async () => {
    if (!this.deps.executiveCopilotService) return this.unavailable('Executive Copilot');
    return this.deps.executiveCopilotService.answerExecutiveQuestion('ماذا أفعل الآن');
  };

  handleExecutiveCopilotTopRisk = async () => {
    if (!this.deps.executiveCopilotService) return this.unavailable('Executive Copilot');
    return this.deps.executiveCopilotService.answerExecutiveQuestion('ما أخطر مشكلة');
  };

  handleExecutiveCopilotConcern = async () => {
    if (!this.deps.executiveCopilotService) return this.unavailable('Executive Copilot');
    return this.deps.executiveCopilotService.answerExecutiveQuestion('لماذا النظام قلق');
  };

  handleExecutiveCopilotBestDecision = async () => {
    if (!this.deps.executiveCopilotService) return this.unavailable('Executive Copilot');
    return this.deps.executiveCopilotService.answerExecutiveQuestion('ما القرار الأفضل');
  };

  handleExecutiveCopilotExplainDecision = async (request: AssistantRequest) => {
    if (!this.deps.executiveCopilotService) return this.unavailable('Executive Copilot');
    return this.deps.executiveCopilotService.answerExecutiveQuestion(request.text || 'اشرح لي القرار');
  };

  handleExecutiveCopilotAttention = async () => {
    if (!this.deps.executiveCopilotService) return this.unavailable('Executive Copilot');
    return this.deps.executiveCopilotService.answerExecutiveQuestion('ما الذي يحتاج انتباهي');
  };

  handleExecutiveFinalCompanyStatus = async () => {
    if (!this.deps.executiveCopilotFinalService) return this.unavailable('Executive Copilot Final');
    return this.deps.executiveCopilotFinalService.answerExecutiveQuestion('كيف حال الشركة');
  };

  handleExecutiveFinalNextAction = async () => {
    if (!this.deps.executiveCopilotFinalService) return this.unavailable('Executive Copilot Final');
    return this.deps.executiveCopilotFinalService.answerExecutiveQuestion('ماذا أفعل الآن');
  };

  handleExecutiveFinalTopRisks = async () => {
    if (!this.deps.executiveCopilotFinalService) return this.unavailable('Executive Copilot Final');
    return this.deps.executiveCopilotFinalService.answerExecutiveQuestion('ما أهم 3 مخاطر');
  };

  handleExecutiveFinalTopOpportunities = async () => {
    if (!this.deps.executiveCopilotFinalService) return this.unavailable('Executive Copilot Final');
    return this.deps.executiveCopilotFinalService.answerExecutiveQuestion('ما أهم 3 فرص');
  };

  handleExecutiveFinalBestDecision = async () => {
    if (!this.deps.executiveCopilotFinalService) return this.unavailable('Executive Copilot Final');
    return this.deps.executiveCopilotFinalService.answerExecutiveQuestion('ما القرار الأفضل الآن');
  };

  handleExecutiveFinalSummary = async () => {
    if (!this.deps.executiveCopilotFinalService) return this.unavailable('Executive Copilot Final');
    return this.deps.executiveCopilotFinalService.answerExecutiveQuestion('اعطني ملخص تنفيذي');
  };

  handleExecutiveFinalAttention = async () => {
    if (!this.deps.executiveCopilotFinalService) return this.unavailable('Executive Copilot Final');
    return this.deps.executiveCopilotFinalService.answerExecutiveQuestion('ما الذي يحتاج انتباهي اليوم');
  };

  handleAiExecutiveReport = async (request: AssistantRequest) => {
    return this.generateLocalAiDraft(request, 'executive_summary_rewrite', 'Local AI executive narrative');
  };

  handleAiMarketingCopy = async (request: AssistantRequest) => {
    if (!this.deps.ollamaGatewayService) return this.unavailable('Local AI');
    const result = await this.deps.ollamaGatewayService.generateMarketingDraft(this.aiDraftInput(request));
    return this.formatAiDraftResult(result.responseText);
  };

  handleAiDeveloperPrompt = async (request: AssistantRequest) => {
    if (!this.deps.ollamaGatewayService) return this.unavailable('Local AI');
    const result = await this.deps.ollamaGatewayService.generateDeveloperDraft(this.aiDraftInput(request));
    return this.formatAiDraftResult(result.responseText);
  };

  handleAiDecisionExplanation = async (request: AssistantRequest) => {
    return this.generateLocalAiDraft(request, 'decision_explanation', 'Local AI decision explanation');
  };

  handleAiRiskNarrative = async (request: AssistantRequest) => {
    return this.generateLocalAiDraft(request, 'risk_narrative', 'Local AI risk narrative');
  };

  handleAiWorkforceReview = async (request: AssistantRequest) => {
    return this.generateLocalAiDraft(request, 'workforce_review_draft', 'Local AI workforce review');
  };

  private async generateLocalAiDraft(request: AssistantRequest, purpose: string, label: string) {
    if (!this.deps.ollamaGatewayService) return this.unavailable(label);
    const result = await this.deps.ollamaGatewayService.generateText({
      ...this.aiDraftInput(request),
      purpose
    });
    return this.formatAiDraftResult(result.responseText);
  }

  private aiDraftInput(request: AssistantRequest) {
    return {
      prompt: request.text,
      userId: request.userId ?? null,
      role: request.channel,
      context: { focus: request.text }
    };
  }

  private formatAiDraftResult(text: string) {
    return [
      text,
      '',
      'صياغة نصية فقط: لم يتم تنفيذ شراء أو بيع أو حملة أو WhatsApp أو تعديل مخزون أو رواتب أو موافقة.'
    ].join('\n');
  }

  handleDecisionSummary = async () => {
    if (!this.deps.businessDecisionService) return this.unavailable('strategic decisions');
    const summary = this.deps.businessDecisionService.getDecisionSummary();
    const lines = summary.topDecisions.map((row, index) => `${index + 1}. ${this.formatDecisionLine(row)}`);
    return [
      'أفضل القرارات الآن:',
      `القرارات الموصى بها: ${formatNumber(summary.recommendedCount)}`,
      `المخزون: ${formatNumber(summary.inventoryCount)}`,
      `الموردين: ${formatNumber(summary.supplierCount)}`,
      `الشركة: ${formatNumber(summary.companyCount)}`,
      '',
      ...(lines.length ? lines : ['لا توجد قرارات استراتيجية مدعومة ببيانات كافية حاليًا.']),
      '',
      'قراءة فقط: لا يتم تنفيذ شراء أو حملة أو تعديل مخزون/سعر.'
    ].join('\n');
  };

  handleDecisionInventory = async () => {
    if (!this.deps.businessDecisionService) return this.unavailable('inventory decisions');
    const rows = this.deps.businessDecisionService.listInventoryDecisions();
    if (!rows.length) return 'لا توجد قرارات مخزون استراتيجية مدعومة ببيانات كافية حاليًا.';
    return [
      'أفضل قرارات المخزون:',
      ...rows.slice(0, 5).map((row, index) => `${index + 1}. ${this.formatDecisionLine(row)}`),
      '',
      'لا يتم إنشاء طلب شراء أو تعديل مخزون.'
    ].join('\n');
  };

  handleDecisionSuppliers = async () => {
    if (!this.deps.businessDecisionService) return this.unavailable('supplier decisions');
    const rows = this.deps.businessDecisionService.listSupplierDecisions();
    if (!rows.length) return 'لا توجد قرارات موردين مدعومة ببيانات كافية حاليًا.';
    return [
      'أفضل قرارات الموردين:',
      ...rows.slice(0, 5).map((row, index) => `${index + 1}. ${this.formatDecisionLine(row)}`),
      '',
      'لا يتم إنشاء طلب شراء.'
    ].join('\n');
  };

  handleDecisionImpact = async () => {
    if (!this.deps.businessDecisionService) return this.unavailable('impact decisions');
    const rows = this.deps.businessDecisionService.listTopDecisions(5);
    if (!rows.length) return 'لا توجد قرارات عالية التأثير حاليًا.';
    const top = rows[0];
    return [
      'القرار الأعلى تأثيرًا:',
      this.formatDecisionLine(top),
      `الملخص: ${top.problemSummary}`,
      '',
      'هذا عرض قرار فقط ولا ينفذ أي إجراء.'
    ].join('\n');
  };

  handleDecisionAlternatives = async (request: AssistantRequest) => {
    if (!this.deps.businessDecisionService) return this.unavailable('decision alternatives');
    const id = this.extractIdToken(request.text);
    const decision = id ? this.deps.businessDecisionService.getDecision(id) : this.deps.businessDecisionService.listTopDecisions(1)[0] ?? null;
    if (!decision) return 'لم أجد قرارًا بهذا المعرف، أو لا توجد قرارات استراتيجية حاليًا.';
    return [
      `البدائل المتاحة للقرار ${decision.id.slice(0, 8)}:`,
      decision.title,
      '',
      ...decision.options.map((option, index) => [
        `${index + 1}. ${option.optionName}${option.recommended ? ' (موصى به)' : ''}`,
        `   المخاطر: ${formatNumber(option.riskScore)} | التأثير: ${formatNumber(option.impactScore)} | الثقة: ${formatNumber(option.confidenceScore)}`,
        `   ${option.summary}`
      ].join('\n')),
      '',
      'لا يتم تنفيذ أي بديل تلقائيًا.'
    ].join('\n');
  };

  handleDecisionConvertToPlan = async (request: AssistantRequest) => {
    if (!this.deps.businessDecisionService) return this.unavailable('decision to plan');
    const id = this.extractIdToken(request.text);
    if (!id) return 'اذكر معرف القرار لتحويله إلى خطة. مثال: حوّل القرار abc12345 إلى خطة';
    try {
      const result = this.deps.businessDecisionService.convertDecisionToAssistantPlan(id);
      return [
        'تم تحويل القرار إلى خطة مراجعة فقط.',
        `decision: ${result.decision.id.slice(0, 8)}`,
        `plan: ${result.plan.id.slice(0, 8)}`,
        '',
        'لم يتم إنشاء مسودة أو طلب موافقة أو تنفيذ أي إجراء تجاري.'
      ].join('\n');
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message.includes('ambiguous')) return 'المعرف غير كافٍ، استخدم المعرف الكامل.';
      return 'لم أجد قرارًا بهذا المعرف.';
    }
  };

  handleGraphFullProblem = async () => {
    if (!this.deps.businessKnowledgeGraphService) return this.unavailable('business knowledge graph');
    const summary = this.deps.businessKnowledgeGraphService.getGraphSummary();
    const chains = summary.topRiskChains;
    return [
      'شرح المشكلة بالكامل من Knowledge Graph:',
      `Entities: ${formatNumber(summary.entitiesCount)} | Relationships: ${formatNumber(summary.relationshipsCount)}`,
      `Connected: ${formatNumber(summary.graphHealth.connectedEntities)} | Isolated: ${formatNumber(summary.graphHealth.isolatedEntities)}`,
      '',
      ...(chains.length ? chains.slice(0, 3).map((chain, index) => `${index + 1}. ${this.formatGraphChainLine(chain)}`) : ['لا توجد سلاسل مخاطر كافية حاليًا.']),
      '',
      'قراءة فقط: لا يتم تنفيذ شراء أو حملة أو واتساب أو تعديل مخزون/سعر.'
    ].join('\n');
  };

  handleGraphCauseChain = async () => {
    if (!this.deps.businessKnowledgeGraphService) return this.unavailable('business knowledge graph');
    const chains = this.deps.businessKnowledgeGraphService.getTopRiskChains(5);
    if (!chains.length) return 'لا توجد سلسلة أسباب مدعومة بعلاقات كافية حاليًا.';
    return [
      'سلسلة الأسباب:',
      ...chains.map((chain, index) => `${index + 1}. ${this.formatGraphChainLine(chain)}`),
      '',
      'هذه قراءة علاقات فقط ولا تنفذ أي إجراء.'
    ].join('\n');
  };

  handleGraphSupplierProblem = async (request: AssistantRequest) => {
    if (!this.deps.businessKnowledgeGraphService) return this.unavailable('supplier graph');
    const id = this.extractIdToken(request.text);
    const graph = id ? this.deps.businessKnowledgeGraphService.getSupplierGraph(id) : null;
    if (graph?.center) return this.formatGraphSubgraph('Graph المورد', graph);
    const suppliers = this.deps.businessKnowledgeGraphService.getTopConnectedEntities(100).filter((entity) => entity.entityType === 'supplier');
    if (!suppliers.length) {
      const row = db.prepare("SELECT entity_id as entityId FROM business_graph_entities WHERE entity_type = 'supplier' ORDER BY updated_at DESC LIMIT 1").get() as { entityId?: string } | undefined;
      if (row?.entityId) {
        const fallbackGraph = this.deps.businessKnowledgeGraphService.getSupplierGraph(String(row.entityId));
        if (fallbackGraph.center) return this.formatGraphSubgraph('Graph المورد', fallbackGraph);
      }
      return 'لا توجد علاقات موردين كافية داخل Knowledge Graph حاليًا.';
    }
    return [
      'علاقة الموردين بالمشكلة:',
      ...suppliers.slice(0, 5).map((entity, index) => `${index + 1}. ${entity.id.slice(0, 8)} | ${entity.title} | علاقات ${formatNumber(entity.connectionCount)}`),
      '',
      'استخدم معرف المورد لعرض Graph تفصيلي. قراءة فقط.'
    ].join('\n');
  };

  handleGraphDecisionPath = async (request: AssistantRequest) => {
    if (!this.deps.businessKnowledgeGraphService) return this.unavailable('decision graph');
    const id = this.extractIdToken(request.text);
    if (id) {
      const graph = this.deps.businessKnowledgeGraphService.getDecisionGraph(id);
      if (graph.center) return this.formatGraphSubgraph('كيف وصلنا لهذا القرار', graph);
    }
    const chains = this.deps.businessKnowledgeGraphService.getTopDecisionChains(5);
    if (!chains.length) return 'لا توجد سلاسل قرارات كافية حاليًا.';
    return [
      'كيف وصلنا للقرارات:',
      ...chains.map((chain, index) => `${index + 1}. ${this.formatGraphChainLine(chain)}`),
      '',
      'لا يتم تحويل القرار أو تنفيذ أي إجراء من هذه القراءة.'
    ].join('\n');
  };

  handleGraphProduct = async (request: AssistantRequest) => {
    if (!this.deps.businessKnowledgeGraphService) return this.unavailable('product graph');
    const id = this.extractIdToken(request.text);
    if (!id) return 'اذكر معرف المنتج لعرض Graph المنتج.';
    const graph = this.deps.businessKnowledgeGraphService.getProductGraph(id);
    if (!graph.center) return 'لم أجد Graph لهذا المنتج.';
    return this.formatGraphSubgraph('Graph المنتج', graph);
  };

  handleGraphSupplier = async (request: AssistantRequest) => {
    if (!this.deps.businessKnowledgeGraphService) return this.unavailable('supplier graph');
    const id = this.extractIdToken(request.text);
    if (!id) return 'اذكر معرف المورد لعرض Graph المورد.';
    const graph = this.deps.businessKnowledgeGraphService.getSupplierGraph(id);
    if (!graph.center) return 'لم أجد Graph لهذا المورد.';
    return this.formatGraphSubgraph('Graph المورد', graph);
  };

  handleCompanyBrainHealth = async () => {
    if (!this.deps.companyBrainService) return this.unavailable('Company Brain');
    const health = this.deps.companyBrainService.getCompanyHealth();
    return [
      'حالة الشركة:',
      `الحالة العامة: ${health.statusLabel}`,
      `المؤشر العام: ${formatNumber(health.overallScore)}/100`,
      `المخزون: ${formatNumber(health.departmentScores.inventory)}/100`,
      `المبيعات: ${formatNumber(health.departmentScores.sales)}/100`,
      `العملاء: ${formatNumber(health.departmentScores.customer)}/100`,
      `الموردون: ${formatNumber(health.departmentScores.supplier)}/100`,
      `الفريق: ${formatNumber(health.departmentScores.staff)}/100`,
      `مخاطر التشغيل: ${formatNumber(health.operationsRiskScore)}/100`,
      '',
      'قراءة فقط: لا يتم تنفيذ أي إجراء تجاري.'
    ].join('\n');
  };

  handleCompanyBrainRisks = async () => {
    if (!this.deps.companyBrainService) return this.unavailable('مخاطر الشركة');
    const risks = this.deps.companyBrainService.getTopRisks();
    if (!risks.length) return 'لا توجد مخاطر تنفيذية نشطة حالياً.';
    return [
      'أهم المخاطر:',
      ...risks.slice(0, 3).map((risk, index) => `${index + 1}. ${risk.title} | ${risk.module} | ${risk.severity}`),
      '',
      'قراءة فقط: لا يتم تنفيذ أي إجراء.'
    ].join('\n');
  };

  handleCompanyBrainOpportunities = async () => {
    if (!this.deps.companyBrainService) return this.unavailable('فرص الشركة');
    const opportunities = this.deps.companyBrainService.getTopOpportunities();
    if (!opportunities.length) return 'لا توجد فرص تنفيذية بارزة حالياً.';
    return [
      'أهم الفرص:',
      ...opportunities.slice(0, 3).map((item, index) => `${index + 1}. ${item.title} | ${item.module} | ${item.priority}`),
      '',
      'قراءة فقط: لا يتم إنشاء حملات أو طلبات شراء.'
    ].join('\n');
  };

  handleCompanyBrainPriority = async () => {
    if (!this.deps.companyBrainService) return this.unavailable('أولويات الشركة');
    const priorities = this.deps.companyBrainService.getPriorityActions();
    if (!priorities.length) return 'الأولوية الحالية: المتابعة اليومية للقراءات بدون تنفيذ تلقائي.';
    return [
      'أول قرار مقترح:',
      `1. ${priorities[0].title}`,
      priorities[0].summary,
      '',
      'هذه أولوية مراجعة فقط ولا تنفذ أي إجراء.'
    ].join('\n');
  };

  handleCompanyBrainExecutiveSummary = async () => {
    if (!this.deps.companyBrainService) return this.unavailable('الملخص التنفيذي');
    return this.deps.companyBrainService.getExecutiveSummary().text;
  };

  handleAnomalySummary = async () => {
    if (!this.deps.businessAnomalyService) return this.unavailable('مشاكل الأعمال غير الطبيعية');
    const summary = this.deps.businessAnomalyService.getAnomalySummary();
    const top = summary.topAnomalies.slice(0, 5);
    return [
      'ملخص الحالات غير الطبيعية:',
      `النشطة: ${formatNumber(summary.activeCount)}`,
      `حرجة: ${formatNumber(summary.criticalCount)}`,
      `عالية: ${formatNumber(summary.highCount)}`,
      `جديدة: ${formatNumber(summary.newCount)}`,
      `آخر رصد: ${formatDate(summary.latestDetectedAt)}`,
      '',
      'أهم الحالات:',
      ...(top.length ? top.map((row, index) => `${index + 1}. ${this.formatAnomalyLine(row)}`) : ['لا توجد حالات غير طبيعية نشطة حالياً.']),
      '',
      'قراءة فقط: لا يتم تنفيذ أي إجراء تجاري.'
    ].join('\n');
  };

  handleAnomalyInventory = async () => {
    if (!this.deps.businessAnomalyService) return this.unavailable('مشاكل المخزون غير الطبيعية');
    const rows = this.deps.businessAnomalyService.listInventoryAnomalies({ limit: 5 });
    if (!rows.length) return 'لا توجد حالات غير طبيعية نشطة في المخزون حالياً.';
    return [
      'حالات المخزون غير الطبيعية:',
      ...rows.map((row, index) => `${index + 1}. ${this.formatAnomalyLine(row)}`),
      '',
      'قراءة فقط: لا يتم إنشاء طلب شراء أو تعديل مخزون.'
    ].join('\n');
  };

  handleAnomalySales = async () => {
    if (!this.deps.businessAnomalyService) return this.unavailable('مشاكل المبيعات غير الطبيعية');
    const rows = this.deps.businessAnomalyService.listSalesAnomalies({ limit: 5 });
    if (!rows.length) return 'لا توجد حالات غير طبيعية نشطة في المبيعات حالياً.';
    return [
      'حالات المبيعات غير الطبيعية:',
      ...rows.map((row, index) => `${index + 1}. ${this.formatAnomalyLine(row)}`),
      '',
      'قراءة فقط: لا يتم إنشاء حملة أو تعديل سعر أو مخزون.'
    ].join('\n');
  };

  handleAnomalyCustomers = async () => {
    if (!this.deps.businessAnomalyService) return this.unavailable('مشاكل العملاء غير الطبيعية');
    const rows = this.deps.businessAnomalyService.listCustomerAnomalies({ limit: 5 });
    if (!rows.length) return 'لا توجد حالات عملاء خطرة نشطة حالياً.';
    return [
      'حالات العملاء الخطرة:',
      ...rows.map((row, index) => `${index + 1}. ${this.formatAnomalyLine(row)}`),
      '',
      'قراءة فقط: لا يتم إنشاء حملة ولا إرسال WhatsApp.'
    ].join('\n');
  };

  handleAnomalySuppliers = async () => {
    if (!this.deps.businessAnomalyService) return this.unavailable('مشاكل الموردين غير الطبيعية');
    const rows = this.deps.businessAnomalyService.listSupplierAnomalies({ limit: 5 });
    if (!rows.length) return 'لا توجد حالات موردين خطرة نشطة حالياً.';
    return [
      'حالات الموردين الخطرة:',
      ...rows.map((row, index) => `${index + 1}. ${this.formatAnomalyLine(row)}`),
      '',
      'قراءة فقط: لا يتم إنشاء طلب شراء.'
    ].join('\n');
  };

  handleAnomalyStaff = async () => {
    if (!this.deps.businessAnomalyService) return this.unavailable('مشاكل أداء الموظفين غير الطبيعية');
    const rows = this.deps.businessAnomalyService.listStaffAnomalies({ limit: 5 });
    if (!rows.length) return 'لا توجد حالات أداء موظفين غير طبيعية نشطة حالياً.';
    return [
      'حالات أداء الموظفين غير الطبيعية:',
      ...rows.map((row, index) => `${index + 1}. ${this.formatAnomalyLine(row)}`),
      '',
      'قراءة فقط: لا يتم تعديل أهداف أو عمولات.'
    ].join('\n');
  };

  handleAnomalyConvertToRecommendation = async (request: AssistantRequest) => {
    if (!this.deps.businessAnomalyService) return this.unavailable('تحويل المشكلة إلى توصية');
    const id = this.extractIdToken(request.text);
    if (!id) {
      return 'اذكر معرف المشكلة بعد الطلب. مثال: حوّل المشكلة abc12345 إلى توصية.';
    }
    try {
      const result = this.deps.businessAnomalyService.convertAnomalyToRecommendation(id);
      return [
        'تم تحويل المشكلة إلى توصية آمنة فقط.',
        `المشكلة: ${result.anomaly.id.slice(0, 8)}`,
        `التوصية: ${result.recommendationId.slice(0, 8)}`,
        '',
        'لم يتم إنشاء خطة أو مسودة أو طلب موافقة أو تنفيذ أي إجراء.'
      ].join('\n');
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message.includes('ambiguous')) return 'المعرف غير كافٍ، استخدم المعرف الكامل.';
      return 'لم أجد مشكلة بهذا المعرف.';
    }
  };

  handleSuppliersBalanceSummary = async () => {
    if (!this.tableExists('suppliers')) return this.unavailable('أرصدة الموردين');
    const total = this.scalar('SELECT COUNT(1) as value FROM suppliers');
    const balance = this.scalar('SELECT COALESCE(SUM(balance),0) as value FROM suppliers');
    const positive = this.scalar('SELECT COUNT(1) as value FROM suppliers WHERE balance > 0');
    return `أرصدة الموردين: ${formatNumber(total)} مورد، إجمالي الرصيد ${formatMoney(balance)}، موردون برصيد موجب ${formatNumber(positive)}.`;
  };

  handleSuppliersLatestPurchases = async () => {
    if (!this.tableExists('purchases')) return this.unavailable('آخر مشتريات الموردين');
    const rows = this.rows<{ purchaseNo: string; supplierName: string; total: number; status: string; createdAt: string }>(`
      SELECT p.purchase_no as purchaseNo, s.name as supplierName, p.total, p.status, p.created_at as createdAt
      FROM purchases p
      JOIN suppliers s ON s.id = p.supplier_id
      ORDER BY p.created_at DESC
      LIMIT 5
    `);
    if (!rows.length) return 'لا توجد مشتريات حديثة.';
    return ['آخر المشتريات:', ...rows.map((row) => `- ${row.purchaseNo} | ${row.supplierName} | ${formatMoney(row.total)} | ${row.status} | ${formatDate(row.createdAt)}`)].join('\n');
  };

  handleSuppliersRiskSummary = async () => {
    if (!this.tableExists('suppliers')) return this.unavailable('مخاطر الموردين');
    const highBalance = this.scalar('SELECT COUNT(1) as value FROM suppliers WHERE ABS(balance) >= 10000');
    const withoutPhone = this.scalar("SELECT COUNT(1) as value FROM suppliers WHERE phone IS NULL OR TRIM(phone) = ''");
    return `مؤشرات الموردين: ${formatNumber(highBalance)} برصيد كبير، ${formatNumber(withoutPhone)} بدون رقم هاتف.`;
  };

  handleSalesTodaySummary = async () => {
    if (!this.tableExists('sales')) return this.unavailable('مبيعات اليوم');
    const today = todayPrefix();
    const row = this.row<{ count: number; total: number }>(`
      SELECT COUNT(1) as count, COALESCE(SUM(total),0) as total
      FROM sales
      WHERE status = 'posted' AND substr(created_at,1,10) = ?
    `, today) ?? { count: 0, total: 0 };
    return `مبيعات اليوم: ${formatNumber(row.count)} فاتورة بإجمالي ${formatMoney(row.total)}.`;
  };

  handleSalesTopProducts = async () => {
    if (!this.tableExists('sale_items') || !this.tableExists('sales')) return this.unavailable('أكثر المنتجات مبيعًا');
    const rows = this.rows<{ name: string; qty: number; total: number }>(`
      SELECT si.name_snapshot as name, COALESCE(SUM(si.qty),0) as qty, COALESCE(SUM(si.line_total),0) as total
      FROM sale_items si
      JOIN sales s ON s.id = si.sale_id
      WHERE s.status = 'posted'
      GROUP BY si.product_id, si.name_snapshot
      ORDER BY qty DESC
      LIMIT 5
    `);
    if (!rows.length) return 'لا توجد مبيعات كافية لحساب أعلى المنتجات.';
    return ['أكثر المنتجات مبيعًا:', ...rows.map((row) => `- ${row.name}: ${formatNumber(row.qty)} قطعة | ${formatMoney(row.total)}`)].join('\n');
  };

  handleSalesTopStaff = async () => {
    if (!this.tableExists('sales') || !this.columnExists('sales', 'staff_id') || !this.tableExists('staff')) return this.unavailable('أداء الموظفين');
    const rows = this.rows<{ name: string; count: number; total: number }>(`
      SELECT st.name, COUNT(1) as count, COALESCE(SUM(s.total),0) as total
      FROM sales s
      JOIN staff st ON st.id = s.staff_id
      WHERE s.status = 'posted'
      GROUP BY st.id, st.name
      ORDER BY total DESC
      LIMIT 5
    `);
    if (!rows.length) return 'لا توجد مبيعات مرتبطة بموظفين بعد.';
    return ['أفضل الموظفين حسب المبيعات:', ...rows.map((row) => `- ${row.name}: ${formatNumber(row.count)} فاتورة | ${formatMoney(row.total)}`)].join('\n');
  };

  handleFinanceTodaySummary = async () => {
    if (!this.tableExists('sales')) return this.unavailable('الملخص المالي');
    const today = todayPrefix();
    const revenue = this.scalar("SELECT COALESCE(SUM(total),0) as value FROM sales WHERE status = 'posted' AND substr(created_at,1,10) = ?", 0, today);
    const expenses = this.tableExists('expenses')
      ? this.scalar("SELECT COALESCE(SUM(amount),0) as value FROM expenses WHERE substr(created_at,1,10) = ?", 0, today)
      : 0;
    return `الملخص المالي اليوم: إيراد ${formatMoney(revenue)}، مصروفات مسجلة ${formatMoney(expenses)}.`;
  };

  handleFinanceCashboxStatus = async () => {
    if (!this.tableExists('cashboxes')) return this.unavailable('حالة الصندوق');
    const active = this.scalar('SELECT COUNT(1) as value FROM cashboxes WHERE is_active = 1');
    const total = this.scalar('SELECT COUNT(1) as value FROM cashboxes');
    const locked = this.columnExists('cashboxes', 'state') ? this.scalar("SELECT COUNT(1) as value FROM cashboxes WHERE state = 'locked'") : 0;
    return `حالة الصناديق: ${formatNumber(active)} نشط من إجمالي ${formatNumber(total)}، مقفلة ${formatNumber(locked)}.`;
  };

  handleDeveloperRuntimeErrors = async () => {
    if (!this.tableExists('runtime_events')) return this.unavailable('أخطاء runtime');
    const rows = this.rows<{ eventType: string; severity: string; createdAt: string }>(`
      SELECT event_type as eventType, severity, created_at as createdAt
      FROM runtime_events
      WHERE severity IN ('error','critical') OR event_type LIKE '%failed%' OR event_type LIKE '%error%'
      ORDER BY created_at DESC
      LIMIT 10
    `);
    if (!rows.length) return 'لا توجد أخطاء runtime حديثة.';
    return ['أحدث أخطاء runtime:', ...rows.map((row) => `- ${row.eventType} (${row.severity}) - ${formatDate(row.createdAt)}`)].join('\n');
  };

  handleDeveloperLatestMigrations = async () => {
    if (!this.tableExists('_migrations')) return this.unavailable('سجل migrations');
    const rows = this.rows<{ fileName: string; appliedAt: string }>(`
      SELECT file_name as fileName, applied_at as appliedAt
      FROM _migrations
      ORDER BY applied_at DESC
      LIMIT 10
    `);
    if (!rows.length) return 'لا توجد migrations مسجلة.';
    return ['آخر migrations مطبقة:', ...rows.map((row) => `- ${row.fileName} | ${formatDate(row.appliedAt)}`)].join('\n');
  };

  handleDeveloperBuildStatus = async () => {
    let version = 'غير متاح';
    try {
      const packageJson = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'package.json'), 'utf8')) as { version?: string };
      version = packageJson.version ?? version;
    } catch {
      version = 'غير متاح';
    }
    return [
      'حالة البناء:',
      `إصدار package.json: ${version}`,
      'لا يتم تشغيل build أو shell من داخل المساعد.',
      'استخدم أوامر التحقق خارج المساعد عند الحاجة.'
    ].join('\n');
  };

  handleDeveloperGenerateCodexPrompt = async (request: AssistantRequest) => {
    const focus = String(request.context?.focus ?? request.text ?? '').slice(0, 220);
    return [
      'Prompt مقترح لـ Codex:',
      '```',
      'نفّذ تغييرًا محدود النطاق داخل DAMAN POS.',
      'اقرأ الأنماط الحالية أولًا، ولا تعدل POS أو WhatsApp إلا إذا كان الطلب صريحًا.',
      'لا تنفذ أوامر خطرة، ولا migrations، ولا حذف بيانات.',
      `السياق المطلوب: ${focus || 'تشخيص وقراءة فقط.'}`,
      'بعد التنفيذ شغّل فحوصات البناء المناسبة واذكر القيود المتبقية.',
      '```'
    ].join('\n');
  };

  handleWorkforceSummary = async () => {
    if (!this.deps.workforceIntelligenceService) return this.unavailable('ذكاء الموظفين');
    const summary = this.deps.workforceIntelligenceService.getWorkforceSummary();
    return [
      'ملخص ذكاء الموظفين:',
      `عدد الموظفين: ${formatNumber(summary.employeeCount)}`,
      `أفضل موظف: ${summary.topPerformer ? formatWorkforceEmployeeForArabic(summary.topPerformer) : 'غير متاح'}`,
      `أضعف موظف: ${summary.lowPerformer ? formatWorkforceEmployeeForArabic(summary.lowPerformer) : 'غير متاح'}`,
      `مخاطر حضور: ${formatNumber(summary.attendanceRiskCount)}`,
      `مخاطر رواتب/سلف: ${formatNumber(summary.payrollRiskCount)}`,
      `تنبيهات نشطة: ${formatNumber(summary.activeAlertsCount)}`,
      `توصيات نشطة: ${formatNumber(summary.activeRecommendationsCount)}`,
      `قرارات مقترحة: ${formatNumber(summary.recommendedDecisionsCount)}`,
      '',
      summary.safetyNote
    ].join('\n');
  };

  handleWorkforceTopPerformer = async () => {
    if (!this.deps.workforceIntelligenceService) return this.unavailable('أفضل موظف');
    const rows = this.deps.workforceIntelligenceService.listTopPerformers(5);
    if (!rows.length) return 'لا توجد بيانات موظفين كافية بعد.';
    return [
      'أفضل الموظفين:',
      ...rows.map((row, index) => `${index + 1}. ${formatWorkforceEmployeeForArabic(row)}`),
      '',
      'قراءة فقط: لا يتم صرف مكافآت تلقائيًا.'
    ].join('\n');
  };

  handleWorkforceLowPerformer = async () => {
    if (!this.deps.workforceIntelligenceService) return this.unavailable('أضعف موظف');
    const rows = this.deps.workforceIntelligenceService.listLowPerformers(5);
    if (!rows.length) return 'لا توجد بيانات موظفين كافية بعد.';
    return [
      'أضعف مؤشرات أداء:',
      ...rows.map((row, index) => `${index + 1}. ${formatWorkforceEmployeeForArabic(row)}`),
      '',
      'قراءة فقط: لا يتم إصدار خصومات أو إنذارات تلقائيًا.'
    ].join('\n');
  };

  handleWorkforceBonus = async () => {
    if (!this.deps.workforceIntelligenceService) return this.unavailable('مراجعة المكافآت');
    const rows = this.deps.workforceIntelligenceService.listRecommendations({ type: 'bonus_review', status: 'active', limit: 5 });
    if (!rows.length) return 'لا توجد توصيات مكافأة نشطة حاليًا.';
    return [
      'موظفون يستحقون مراجعة مكافأة:',
      ...rows.map((row, index) => `${index + 1}. ${this.formatWorkforceRecommendationLine(row)}`),
      '',
      'قراءة فقط: لا يتم صرف مكافأة تلقائيًا.'
    ].join('\n');
  };

  handleWorkforceTraining = async () => {
    if (!this.deps.workforceIntelligenceService) return this.unavailable('مراجعة التدريب');
    const rows = this.deps.workforceIntelligenceService.listRecommendations({ type: 'training_review', status: 'active', limit: 5 });
    if (!rows.length) return 'لا توجد توصيات تدريب نشطة حاليًا.';
    return [
      'موظفون يحتاجون تدريب أو متابعة:',
      ...rows.map((row, index) => `${index + 1}. ${this.formatWorkforceRecommendationLine(row)}`),
      '',
      'قراءة فقط: لا يتم إنشاء إجراء إداري تلقائيًا.'
    ].join('\n');
  };

  handleWorkforceAttendanceRisk = async () => {
    if (!this.deps.workforceIntelligenceService) return this.unavailable('مخاطر الحضور');
    const rows = this.deps.workforceIntelligenceService.listAttendanceRisks(10);
    if (!rows.length) return 'لا توجد مخاطر حضور واضحة حاليًا.';
    return [
      'مخاطر الحضور:',
      ...rows.map((row, index) => `${index + 1}. ${row.employeeName} | غياب: ${row.absenceRisk} | أداء: ${row.performanceDropRisk} | ثقة ${formatNumber(row.forecastConfidence)}%`),
      '',
      'قراءة فقط: لا يتم خصم أو تعديل راتب تلقائيًا.'
    ].join('\n');
  };

  handleWorkforceCashRisk = async () => {
    if (!this.deps.workforceIntelligenceService) return this.unavailable('مخاطر الكاش');
    const rows = this.deps.workforceIntelligenceService.listWorkforceAlerts({ type: 'high_cash_variance', status: 'active', limit: 10 });
    if (!rows.length) return 'لا توجد تنبيهات فرق كاش نشطة حاليًا.';
    return [
      'تنبيهات الكاش وتسليم الشفت:',
      ...rows.map((row, index) => `${index + 1}. ${this.formatWorkforceAlertLine(row)}`),
      '',
      'قراءة فقط: لا يتم إنشاء حركة كاش أو تسوية تلقائيًا.'
    ].join('\n');
  };

  handleWorkforceRecommendations = async () => {
    if (!this.deps.workforceIntelligenceService) return this.unavailable('توصيات الموظفين');
    const rows = this.deps.workforceIntelligenceService.listRecommendations({ status: 'active', limit: 10 });
    if (!rows.length) return 'لا توجد توصيات موظفين نشطة حاليًا.';
    return [
      'توصيات الموظفين:',
      ...rows.map((row, index) => `${index + 1}. ${this.formatWorkforceRecommendationLine(row)}`),
      '',
      'قراءة فقط: لا يتم تنفيذ مكافآت أو خصومات أو عمولات تلقائيًا.'
    ].join('\n');
  };

  handleWorkforceDecisions = async () => {
    if (!this.deps.workforceIntelligenceService) return this.unavailable('قرارات الموظفين');
    const rows = this.deps.workforceIntelligenceService.listWorkforceDecisions({ status: 'recommended', limit: 10 });
    if (!rows.length) return 'لا توجد قرارات موظفين مقترحة حاليًا.';
    return [
      'قرارات الموظفين المقترحة:',
      ...rows.map((row, index) => `${index + 1}. ${formatWorkforceDecisionForArabic(row)}`),
      '',
      'قراءة فقط: استخدم التحويل إلى خطة للمراجعة، ولا يوجد تنفيذ إداري تلقائي.'
    ].join('\n');
  };

  handleWorkforceDecisionConvertToPlan = async (request: AssistantRequest) => {
    if (!this.deps.workforceIntelligenceService) return this.unavailable('تحويل قرار الموظف إلى خطة');
    const id = this.extractIdToken(request.text);
    if (!id) return 'اذكر معرف قرار الموظف. مثال: حوّل قرار الموظف abc12345 إلى خطة.';
    const result = this.deps.workforceIntelligenceService.convertDecisionToAssistantPlan(id);
    return [
      'تم تحويل قرار الموظف إلى خطة آمنة فقط.',
      `decision: ${result.decision.id.slice(0, 8)}`,
      `plan: ${result.plan.id.slice(0, 8)}`,
      'لم يتم إنشاء مسودة أو موافقة أو راتب أو حركة مالية.'
    ].join('\n');
  };

  handleCustomerSummary = async () => {
    if (!this.deps.customerIntelligenceService) return this.unavailable('ذكاء العملاء');
    const summary = this.deps.customerIntelligenceService.getCustomerSummary();
    return [
      'ملخص ذكاء العملاء:',
      `عدد العملاء: ${formatNumber(summary.customerCount)}`,
      `أهم عميل: ${summary.topCustomer ? formatCustomerMemoryForArabic(summary.topCustomer) : 'غير متاح'}`,
      `عملاء VIP: ${formatNumber(summary.vipCustomersCount)}`,
      `مخاطر توقف: ${formatNumber(summary.churnRiskCount)}`,
      `مرشحون لإعادة التنشيط: ${formatNumber(summary.reactivationCandidateCount)}`,
      `توصيات نشطة: ${formatNumber(summary.activeRecommendationsCount)}`,
      `تنبيهات نشطة: ${formatNumber(summary.activeAlertsCount)}`,
      `قرارات مقترحة: ${formatNumber(summary.recommendedDecisionsCount)}`,
      '',
      summary.safetyNote
    ].join('\n');
  };

  handleCustomerTopCustomers = async () => {
    if (!this.deps.customerIntelligenceService) return this.unavailable('أهم العملاء');
    const rows = this.deps.customerIntelligenceService.listTopCustomers(5);
    if (!rows.length) return 'لا توجد بيانات عملاء كافية بعد.';
    return [
      'أهم العملاء:',
      ...rows.map((row, index) => `${index + 1}. ${formatCustomerMemoryForArabic(row)}`),
      '',
      'قراءة فقط: لا يتم إنشاء مبيعات أو تعديل أرصدة العملاء.'
    ].join('\n');
  };

  handleCustomerVipCustomers = async () => {
    if (!this.deps.customerIntelligenceService) return this.unavailable('عملاء VIP');
    const rows = this.deps.customerIntelligenceService.listVipCustomers(5);
    if (!rows.length) return 'لا توجد قائمة VIP كافية حاليًا.';
    return [
      'عملاء VIP:',
      ...rows.map((row, index) => `${index + 1}. ${formatCustomerMemoryForArabic(row)}`),
      '',
      'قراءة فقط: لا يتم إنشاء عروض أو حملات تلقائيًا.'
    ].join('\n');
  };

  handleCustomerChurnRisks = async () => {
    if (!this.deps.customerIntelligenceService) return this.unavailable('مخاطر توقف العملاء');
    const forecasts = this.deps.customerIntelligenceService.listChurnRisks(10);
    if (!forecasts.length) return 'لا توجد مخاطر توقف عملاء واضحة حاليًا.';
    const memory = new Map(this.deps.customerIntelligenceService.listCustomerMemory({ limit: 1000 }).map((row) => [row.customerId, row]));
    return [
      'العملاء المعرضون للتوقف:',
      ...forecasts.map((row, index) => {
        const customer = memory.get(row.customerId);
        return `${index + 1}. ${customer?.customerName ?? row.customerId} | توقف ${formatPercent(row.churnProbability)} | إعادة تنشيط ${formatPercent(row.reactivationProbability)} | ثقة ${formatNumber(row.forecastConfidence)}%`;
      }),
      '',
      'قراءة فقط: لا يتم إرسال WhatsApp أو إنشاء Campaign.'
    ].join('\n');
  };

  handleCustomerFollowup = async () => {
    if (!this.deps.customerIntelligenceService) return this.unavailable('متابعة العملاء');
    const rows = this.deps.customerIntelligenceService.listCustomerRecommendations({ type: 'followup_review', status: 'active', limit: 10 });
    if (!rows.length) return 'لا توجد توصيات متابعة عملاء نشطة حاليًا.';
    return [
      'عملاء يحتاجون متابعة:',
      ...rows.map((row, index) => `${index + 1}. ${this.formatCustomerRecommendationLine(row)}`),
      '',
      'قراءة فقط: المتابعة المقترحة يدوية ولا ترسل رسائل تلقائيًا.'
    ].join('\n');
  };

  handleCustomerRecommendations = async () => {
    if (!this.deps.customerIntelligenceService) return this.unavailable('توصيات العملاء');
    const rows = this.deps.customerIntelligenceService.listCustomerRecommendations({ status: 'active', limit: 10 });
    if (!rows.length) return 'لا توجد توصيات عملاء نشطة حاليًا.';
    return [
      'توصيات العملاء:',
      ...rows.map((row, index) => `${index + 1}. ${this.formatCustomerRecommendationLine(row)}`),
      '',
      'قراءة فقط: لا يتم إنشاء حملة أو إرسال WhatsApp أو تعديل رصيد.'
    ].join('\n');
  };

  handleCustomerDecisions = async () => {
    if (!this.deps.customerIntelligenceService) return this.unavailable('قرارات العملاء');
    const rows = this.deps.customerIntelligenceService.listCustomerDecisions({ status: 'recommended', limit: 10 });
    if (!rows.length) return 'لا توجد قرارات عملاء مقترحة حاليًا.';
    return [
      'قرارات العملاء المقترحة:',
      ...rows.map((row, index) => `${index + 1}. ${formatCustomerDecisionForArabic(row)}`),
      '',
      'قراءة فقط: التحويل إلى خطة ينشئ assistant_plan فقط بدون draft أو approval أو execution.'
    ].join('\n');
  };

  handleCustomerDecisionConvertToPlan = async (request: AssistantRequest) => {
    if (!this.deps.customerIntelligenceService) return this.unavailable('تحويل قرار العميل إلى خطة');
    const id = this.extractIdToken(request.text);
    if (!id) return 'اذكر معرف قرار العميل. مثال: حوّل قرار العميل abc12345 إلى خطة.';
    const result = this.deps.customerIntelligenceService.convertDecisionToAssistantPlan(id);
    return [
      'تم تحويل قرار العميل إلى خطة آمنة فقط.',
      `decision: ${result.decision.id.slice(0, 8)}`,
      `plan: ${result.plan.id.slice(0, 8)}`,
      'لم يتم إنشاء مسودة أو موافقة أو WhatsApp أو Campaign أو Sale.'
    ].join('\n');
  };

  handleMarketingIntelligenceSummary = async () => {
    if (!this.deps.marketingIntelligenceService) return this.unavailable('ذكاء التسويق');
    const summary = this.deps.marketingIntelligenceService.getMarketingSummary();
    return [
      'ملخص ذكاء التسويق:',
      `شرائح الجمهور: ${formatNumber(summary.audienceCount)} من ${formatNumber(summary.audienceSegmentsCount)}`,
      `أفضل جمهور: ${summary.bestAudience ? formatMarketingAudienceForArabic(summary.bestAudience) : 'غير متاح'}`,
      `الخاملون: ${summary.dormantSegment ? formatMarketingAudienceForArabic(summary.dormantSegment) : 'غير متاح'}`,
      `VIP: ${summary.vipSegment ? formatMarketingAudienceForArabic(summary.vipSegment) : 'غير متاح'}`,
      `فرص نشطة: ${formatNumber(summary.opportunitiesCount)}`,
      `توصيات نشطة: ${formatNumber(summary.recommendationsCount)}`,
      `تنبيهات نشطة: ${formatNumber(summary.alertsCount)}`,
      `قرارات مقترحة: ${formatNumber(summary.decisionsCount)}`,
      `جودة البيانات: ${formatNumber(summary.dataQualitySummary.data_quality_score)} | ثقة متوسطة ${formatNumber(summary.dataQualitySummary.average_confidence)} | عملاء ${formatNumber(summary.dataQualitySummary.customer_count)}`,
      summary.dataQualityWarning ? `تحذير: ${summary.dataQualityWarning}` : '',
      '',
      summary.safetyNote
    ].filter(Boolean).join('\n');
  };

  handleMarketingBestCampaign = async () => {
    if (!this.deps.marketingIntelligenceService) return this.unavailable('أفضل حملة تسويقية');
    const summary = this.deps.marketingIntelligenceService.getMarketingSummary();
    const decision = summary.topDecision;
    const opportunity = summary.topOpportunity;
    if (!decision && !opportunity) {
      return [
        'لا توجد فرصة تسويقية موثوقة كفاية الآن.',
        summary.dataQualityWarning ? `تحذير: ${summary.dataQualityWarning}` : 'راجع بناء ذكاء التسويق أولًا.',
        '',
        summary.safetyNote
      ].filter(Boolean).join('\n');
    }
    const shouldDelay = decision?.decisionType === 'delay_campaign' || decision?.decisionType === 'improve_customer_data_first';
    return [
      shouldDelay ? 'القرار الأفضل الآن: لا تطلق حملة واسعة.' : 'أفضل حملة الآن: خطة مراجعة تسويقية آمنة.',
      decision ? formatMarketingDecisionForArabic(decision) : '',
      opportunity ? `الفرصة الأقرب: ${formatMarketingOpportunityForArabic(opportunity)}` : '',
      summary.bestAudience ? `أفضل جمهور: ${formatMarketingAudienceForArabic(summary.bestAudience)}` : '',
      summary.dataQualityWarning ? `تحذير: ${summary.dataQualityWarning}` : '',
      '',
      'لا يتم إنشاء Campaign أو Coupon أو WhatsApp. التحويل المتاح ينشئ assistant_plan فقط.'
    ].filter(Boolean).join('\n');
  };

  handleMarketingBestAudience = async () => {
    if (!this.deps.marketingIntelligenceService) return this.unavailable('جمهور التسويق');
    const summary = this.deps.marketingIntelligenceService.getMarketingSummary();
    const rows = this.deps.marketingIntelligenceService.listAudienceSegments({ limit: 9 });
    if (!rows.length) return 'لا توجد شرائح جمهور تسويقية بعد. شغّل rebuildMarketingIntelligence أولًا.';
    return [
      'أفضل جمهور للتسويق:',
      summary.bestAudience ? formatMarketingAudienceForArabic(summary.bestAudience) : 'غير متاح',
      '',
      'شرائح مناسبة للمراجعة:',
      ...rows.filter((row) => row.customerCount > 0).slice(0, 6).map((row, index) => `${index + 1}. ${formatMarketingAudienceForArabic(row)}`),
      summary.dataQualityWarning ? `تحذير: ${summary.dataQualityWarning}` : '',
      '',
      'قراءة فقط: لا يتم تعديل العملاء أو إنشاء حملة.'
    ].filter(Boolean).join('\n');
  };

  handleMarketingOpportunities = async () => {
    if (!this.deps.marketingIntelligenceService) return this.unavailable('الفرص التسويقية');
    const rows = this.deps.marketingIntelligenceService.listMarketingOpportunities({ status: 'active', limit: 10 });
    if (!rows.length) return 'لا توجد فرص تسويقية نشطة حاليًا.';
    return [
      'الفرص التسويقية:',
      ...rows.map((row, index) => `${index + 1}. ${formatMarketingOpportunityForArabic(row)} | تحويل: حوّل فرصة التسويق ${row.id.slice(0, 8)} إلى خطة`),
      '',
      'قراءة فقط: لا يتم إنشاء Campaign أو Coupon أو WhatsApp.'
    ].join('\n');
  };

  handleMarketingRecommendations = async () => {
    if (!this.deps.marketingIntelligenceService) return this.unavailable('توصيات التسويق');
    const rows = this.deps.marketingIntelligenceService.listMarketingRecommendations({ status: 'active', limit: 10 });
    if (!rows.length) return 'لا توجد توصيات تسويق نشطة حاليًا.';
    return [
      'توصيات التسويق:',
      ...rows.map((row, index) => `${index + 1}. ${this.formatMarketingRecommendationLine(row)}`),
      '',
      'قراءة فقط: لا يتم إنشاء أو إرسال حملة تلقائيًا.'
    ].join('\n');
  };

  handleMarketingAlerts = async () => {
    if (!this.deps.marketingIntelligenceService) return this.unavailable('تنبيهات التسويق');
    const rows = this.deps.marketingIntelligenceService.listMarketingAlerts({ status: 'active', limit: 10 });
    if (!rows.length) return 'لا توجد تنبيهات تسويق نشطة حاليًا.';
    return [
      'تنبيهات التسويق:',
      ...rows.map((row, index) => `${index + 1}. ${this.formatMarketingAlertLine(row)}`),
      '',
      'قراءة فقط: التنبيهات لا تنفذ أي حملة أو كوبون.'
    ].join('\n');
  };

  handleMarketingDecisions = async () => {
    if (!this.deps.marketingIntelligenceService) return this.unavailable('قرارات التسويق');
    const rows = this.deps.marketingIntelligenceService.listMarketingDecisions({ status: 'recommended', limit: 10 });
    if (!rows.length) return 'لا توجد قرارات تسويقية مقترحة حاليًا.';
    return [
      'قرارات التسويق:',
      ...rows.map((row, index) => `${index + 1}. ${formatMarketingDecisionForArabic(row)} | تحويل: حوّل قرار التسويق ${row.id.slice(0, 8)} إلى خطة`),
      '',
      'التحويل ينشئ assistant_plan فقط، بدون draft أو approval أو campaign أو coupon أو WhatsApp.'
    ].join('\n');
  };

  handleMarketingAvoidCampaigns = async () => {
    if (!this.deps.marketingIntelligenceService) return this.unavailable('الحملات التي يجب تجنبها');
    const recommendations = this.deps.marketingIntelligenceService.listMarketingRecommendations({ status: 'active', type: 'avoid_campaign_due_low_data', limit: 5 });
    const decisions = this.deps.marketingIntelligenceService.listMarketingDecisions({ status: 'recommended', type: 'delay_campaign', limit: 5 });
    if (!recommendations.length && !decisions.length) return 'لا توجد حملة محددة يجب تجنبها الآن، لكن أي تنفيذ فعلي يحتاج مراجعة يدوية.';
    return [
      'حملات يجب تجنبها أو تأجيلها:',
      ...decisions.map((row, index) => `${index + 1}. ${formatMarketingDecisionForArabic(row)}`),
      ...recommendations.map((row, index) => `${decisions.length + index + 1}. ${this.formatMarketingRecommendationLine(row)}`),
      '',
      'السبب غالبًا جودة بيانات منخفضة أو مخاطرة جمهور. لا يتم تنفيذ أي حملة تلقائيًا.'
    ].join('\n');
  };

  handleMarketingOpportunityConvertToPlan = async (request: AssistantRequest) => {
    if (!this.deps.marketingIntelligenceService) return this.unavailable('تحويل فرصة التسويق إلى خطة');
    const id = this.extractIdToken(request.text);
    if (!id) return 'اذكر معرف فرصة التسويق. مثال: حوّل فرصة التسويق abc12345 إلى خطة.';
    const result = this.deps.marketingIntelligenceService.convertOpportunityToAssistantPlan(id);
    return [
      'تم تحويل فرصة التسويق إلى خطة آمنة فقط.',
      `opportunity: ${result.opportunity.id.slice(0, 8)}`,
      `plan: ${result.plan.id.slice(0, 8)}`,
      'لم يتم إنشاء draft أو approval أو Campaign أو Coupon أو WhatsApp queue.'
    ].join('\n');
  };

  handleMarketingDecisionConvertToPlan = async (request: AssistantRequest) => {
    if (!this.deps.marketingIntelligenceService) return this.unavailable('تحويل قرار التسويق إلى خطة');
    const id = this.extractIdToken(request.text);
    if (!id) return 'اذكر معرف قرار التسويق. مثال: حوّل قرار التسويق abc12345 إلى خطة.';
    const result = this.deps.marketingIntelligenceService.convertDecisionToAssistantPlan(id);
    return [
      'تم تحويل قرار التسويق إلى خطة آمنة فقط.',
      `decision: ${result.decision.id.slice(0, 8)}`,
      `plan: ${result.plan.id.slice(0, 8)}`,
      'لم يتم إنشاء draft أو approval أو Campaign أو Coupon أو WhatsApp queue.'
    ].join('\n');
  };

  private tableExists(tableName: string) {
    try {
      const row = db.prepare(`SELECT name FROM sqlite_master WHERE type IN ('table','view') AND name = ? LIMIT 1`).get(tableName) as { name?: string } | undefined;
      return Boolean(row?.name);
    } catch {
      return false;
    }
  }

  private columnExists(tableName: string, columnName: string) {
    try {
      const rows = db.prepare(`PRAGMA table_info(${tableName})`).all() as Array<{ name?: string }>;
      return rows.some((row) => row.name === columnName);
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

  private row<T extends Row>(sql: string, ...params: unknown[]): T | null {
    try {
      return (db.prepare(sql).get(...(params as any[])) as T | undefined) ?? null;
    } catch {
      return null;
    }
  }

  private rows<T extends Row>(sql: string, ...params: unknown[]): T[] {
    try {
      return db.prepare(sql).all(...(params as any[])) as T[];
    } catch {
      return [];
    }
  }

  private unavailable(label: string) {
    return `${label} غير متاح حاليًا في Phase A1.`;
  }

  private formatRecommendationLine(row: BusinessRecommendationRecord) {
    return `${row.id.slice(0, 8)} | ${row.recommendationType} | ${row.priority} | ${row.title} | استعجال ${formatNumber(row.urgencyScore)} | ثقة ${formatNumber(row.confidenceScore)}%`;
  }

  private formatAnomalyLine(row: BusinessAnomalyRecord) {
    const entity = row.entityId ? ` | ${row.entityType ?? 'entity'} ${String(row.entityId).slice(0, 8)}` : '';
    return `${row.id.slice(0, 8)} | ${row.anomalyType} | ${row.severity}${entity} | ${row.title} | ثقة ${formatNumber(row.confidenceScore)}%`;
  }

  private formatAlertLine(row: BusinessAlertRecord) {
    const entity = row.entityId ? ` | ${row.entityType ?? 'entity'} ${String(row.entityId).slice(0, 8)}` : '';
    return `${row.id.slice(0, 8)} | ${row.alertType} | ${row.severity}${entity} | ${row.title} | ${row.status}`;
  }

  private formatAlertGroupLine(row: BusinessAlertGroupRecord) {
    return `${row.id.slice(0, 8)} | ${row.groupKey} | ${row.severity} | score ${formatNumber(row.priorityScore)} | alerts ${formatNumber(row.alertCount)} | ${row.title} | ${row.status}`;
  }

  private formatRootCauseLine(row: BusinessRootCauseRecord) {
    return `${row.id.slice(0, 8)} | ${row.rootCauseType} | ${row.module} | ${row.severity} | ${row.title} | ثقة ${formatNumber(row.confidenceScore)}%`;
  }

  private formatDecisionLine(row: BusinessDecisionDetails) {
    const option = row.options.find((item) => item.id === row.recommendedOptionId || item.recommended) ?? row.options[0] ?? null;
    const optionText = option ? ` | الخيار: ${option.optionName}` : '';
    return `${row.id.slice(0, 8)} | ${row.decisionType} | ${row.module} | تأثير ${formatNumber(row.impactScore)} | مخاطر ${formatNumber(row.riskScore)} | ثقة ${formatNumber(row.confidenceScore)}% | ${row.title}${optionText}`;
  }

  private formatWorkforceRecommendationLine(row: WorkforceRecommendationRecord) {
    return `${row.id.slice(0, 8)} | ${row.recommendationType} | ${row.priority} | ${row.title} | تأثير ${formatNumber(row.impactScore)} | استعجال ${formatNumber(row.urgencyScore)} | ثقة ${formatNumber(row.confidenceScore)}%`;
  }

  private formatWorkforceAlertLine(row: WorkforceAlertRecord) {
    return `${row.id.slice(0, 8)} | ${row.alertType} | ${row.severity} | ${row.title} | ${row.status}`;
  }

  private formatCustomerRecommendationLine(row: CustomerRecommendationRecord) {
    return `${row.id.slice(0, 8)} | ${row.recommendationType} | ${row.priority} | ${row.title} | تأثير ${formatNumber(row.impactScore)} | استعجال ${formatNumber(row.urgencyScore)} | ثقة ${formatNumber(row.confidenceScore)}%`;
  }

  private formatMarketingRecommendationLine(row: MarketingRecommendationRecord) {
    return `${row.id.slice(0, 8)} | ${row.recommendationType} | ${row.priority} | ${row.title} | تأثير ${formatNumber(row.impactScore)} | استعجال ${formatNumber(row.urgencyScore)} | ثقة ${formatNumber(row.confidenceScore)}%`;
  }

  private formatMarketingAlertLine(row: MarketingAlertRecord) {
    return `${row.id.slice(0, 8)} | ${row.alertType} | ${row.severity} | ${row.title} | ${row.status}`;
  }

  private formatGraphChainLine(chain: BusinessGraphChain) {
    const path = chain.entities.slice(0, 8).map((entity) => `${entity.entityType}:${entity.entityId.slice(0, 8)}`).join(' -> ');
    return `score ${formatNumber(chain.score)} | ${chain.summary}\n   ${path}`;
  }

  private formatGraphSubgraph(title: string, graph: BusinessGraphSubgraph) {
    const center = graph.center;
    if (!center) return `${title}: not available.`;
    const entities = graph.entities.filter((entity) => entity.id !== center.id).slice(0, 8);
    const relationships = graph.relationships.slice(0, 10);
    return [
      title,
      `${center.entityType}:${center.entityId.slice(0, 8)} | ${center.title}`,
      center.summary,
      '',
      'Relationships:',
      ...(relationships.length
        ? relationships.map((relationship, index) => `${index + 1}. ${relationship.source?.entityType}:${relationship.source?.entityId.slice(0, 8)} ${relationship.relationshipType} ${relationship.target?.entityType}:${relationship.target?.entityId.slice(0, 8)} | strength ${formatNumber(relationship.strengthScore)}`)
        : ['No direct relationships.']),
      '',
      'Linked entities:',
      ...(entities.length ? entities.map((entity, index) => `${index + 1}. ${entity.entityType}:${entity.entityId.slice(0, 8)} | ${entity.title}`) : ['No linked entities.']),
      '',
      'Read only: no business action is executed.'
    ].join('\n');
  }

  private extractIdToken(text: string) {
    const match = String(text || '').match(/[0-9a-fA-F]{8,36}/);
    return match ? match[0] : null;
  }

  private translateStatus(status: unknown) {
    switch (String(status ?? 'unknown')) {
      case 'healthy':
        return 'سليم';
      case 'degraded':
        return 'به تحذيرات';
      case 'critical':
        return 'حرج';
      default:
        return String(status ?? 'غير معروف');
    }
  }
}

export function registerAssistantReadOnlyHandlers(registrar: AssistantHandlerRegistrar, deps: AssistantHandlerDependencies) {
  const handlers = new AssistantReadOnlyHandlers(deps);
  registrar.registerHandler('handleRuntimeHealth', { handle: handlers.handleRuntimeHealth });
  registrar.registerHandler('handleRuntimeEvents', { handle: handlers.handleRuntimeEvents });
  registrar.registerHandler('handleRuntimeBackupStatus', { handle: handlers.handleRuntimeBackupStatus });
  registrar.registerHandler('handleInventoryLowStock', { handle: handlers.handleInventoryLowStock });
  registrar.registerHandler('handleInventoryProductLocation', { handle: handlers.handleInventoryProductLocation });
  registrar.registerHandler('handleInventoryDeadStock', { handle: handlers.handleInventoryDeadStock });
  registrar.registerHandler('handleInventoryLatestMovements', { handle: handlers.handleInventoryLatestMovements });
  registrar.registerHandler('handleMarketingActiveCampaigns', { handle: handlers.handleMarketingActiveCampaigns });
  registrar.registerHandler('handleMarketingCouponSummary', { handle: handlers.handleMarketingCouponSummary });
  registrar.registerHandler('handleMarketingFailedMessages', { handle: handlers.handleMarketingFailedMessages });
  registrar.registerHandler('handleProductsSearch', { handle: handlers.handleProductsSearch });
  registrar.registerHandler('handleProductsProfitability', { handle: handlers.handleProductsProfitability });
  registrar.registerHandler('handleProductsCompatibility', { handle: handlers.handleProductsCompatibility });
  registrar.registerHandler('handleProductsAlternatives', { handle: handlers.handleProductsAlternatives });
  registrar.registerHandler('handleSuppliersBalanceSummary', { handle: handlers.handleSuppliersBalanceSummary });
  registrar.registerHandler('handleSuppliersLatestPurchases', { handle: handlers.handleSuppliersLatestPurchases });
  registrar.registerHandler('handleSuppliersRiskSummary', { handle: handlers.handleSuppliersRiskSummary });
  registrar.registerHandler('handleSalesTodaySummary', { handle: handlers.handleSalesTodaySummary });
  registrar.registerHandler('handleSalesTopProducts', { handle: handlers.handleSalesTopProducts });
  registrar.registerHandler('handleSalesTopStaff', { handle: handlers.handleSalesTopStaff });
  registrar.registerHandler('handleFinanceTodaySummary', { handle: handlers.handleFinanceTodaySummary });
  registrar.registerHandler('handleFinanceCashboxStatus', { handle: handlers.handleFinanceCashboxStatus });
  registrar.registerHandler('handleDeveloperRuntimeErrors', { handle: handlers.handleDeveloperRuntimeErrors });
  registrar.registerHandler('handleDeveloperLatestMigrations', { handle: handlers.handleDeveloperLatestMigrations });
  registrar.registerHandler('handleDeveloperBuildStatus', { handle: handlers.handleDeveloperBuildStatus });
  registrar.registerHandler('handleDeveloperGenerateCodexPrompt', { handle: handlers.handleDeveloperGenerateCodexPrompt });
  registrar.registerHandler('handleWorkforceSummary', { handle: handlers.handleWorkforceSummary });
  registrar.registerHandler('handleWorkforceTopPerformer', { handle: handlers.handleWorkforceTopPerformer });
  registrar.registerHandler('handleWorkforceLowPerformer', { handle: handlers.handleWorkforceLowPerformer });
  registrar.registerHandler('handleWorkforceBonus', { handle: handlers.handleWorkforceBonus });
  registrar.registerHandler('handleWorkforceTraining', { handle: handlers.handleWorkforceTraining });
  registrar.registerHandler('handleWorkforceAttendanceRisk', { handle: handlers.handleWorkforceAttendanceRisk });
  registrar.registerHandler('handleWorkforceCashRisk', { handle: handlers.handleWorkforceCashRisk });
  registrar.registerHandler('handleWorkforceRecommendations', { handle: handlers.handleWorkforceRecommendations });
  registrar.registerHandler('handleWorkforceDecisions', { handle: handlers.handleWorkforceDecisions });
  registrar.registerHandler('handleWorkforceDecisionConvertToPlan', { handle: handlers.handleWorkforceDecisionConvertToPlan });
  registrar.registerHandler('handleCustomerSummary', { handle: handlers.handleCustomerSummary });
  registrar.registerHandler('handleCustomerTopCustomers', { handle: handlers.handleCustomerTopCustomers });
  registrar.registerHandler('handleCustomerVipCustomers', { handle: handlers.handleCustomerVipCustomers });
  registrar.registerHandler('handleCustomerChurnRisks', { handle: handlers.handleCustomerChurnRisks });
  registrar.registerHandler('handleCustomerFollowup', { handle: handlers.handleCustomerFollowup });
  registrar.registerHandler('handleCustomerRecommendations', { handle: handlers.handleCustomerRecommendations });
  registrar.registerHandler('handleCustomerDecisions', { handle: handlers.handleCustomerDecisions });
  registrar.registerHandler('handleCustomerDecisionConvertToPlan', { handle: handlers.handleCustomerDecisionConvertToPlan });
  registrar.registerHandler('handleMarketingIntelligenceSummary', { handle: handlers.handleMarketingIntelligenceSummary });
  registrar.registerHandler('handleMarketingBestCampaign', { handle: handlers.handleMarketingBestCampaign });
  registrar.registerHandler('handleMarketingBestAudience', { handle: handlers.handleMarketingBestAudience });
  registrar.registerHandler('handleMarketingOpportunities', { handle: handlers.handleMarketingOpportunities });
  registrar.registerHandler('handleMarketingRecommendations', { handle: handlers.handleMarketingRecommendations });
  registrar.registerHandler('handleMarketingAlerts', { handle: handlers.handleMarketingAlerts });
  registrar.registerHandler('handleMarketingDecisions', { handle: handlers.handleMarketingDecisions });
  registrar.registerHandler('handleMarketingAvoidCampaigns', { handle: handlers.handleMarketingAvoidCampaigns });
  registrar.registerHandler('handleMarketingOpportunityConvertToPlan', { handle: handlers.handleMarketingOpportunityConvertToPlan });
  registrar.registerHandler('handleMarketingDecisionConvertToPlan', { handle: handlers.handleMarketingDecisionConvertToPlan });
  registrar.registerHandler('handleBusinessMemoryOverview', { handle: handlers.handleBusinessMemoryOverview });
  registrar.registerHandler('handleBusinessProductsMemory', { handle: handlers.handleBusinessProductsMemory });
  registrar.registerHandler('handleBusinessStockRisk', { handle: handlers.handleBusinessStockRisk });
  registrar.registerHandler('handleBusinessDormantCustomers', { handle: handlers.handleBusinessDormantCustomers });
  registrar.registerHandler('handleForecastSummary', { handle: handlers.handleForecastSummary });
  registrar.registerHandler('handleForecastStockout', { handle: handlers.handleForecastStockout });
  registrar.registerHandler('handleForecastDeadStock', { handle: handlers.handleForecastDeadStock });
  registrar.registerHandler('handleForecastCustomerChurn', { handle: handlers.handleForecastCustomerChurn });
  registrar.registerHandler('handleForecastSuppliers', { handle: handlers.handleForecastSuppliers });
  registrar.registerHandler('handleForecastStaff', { handle: handlers.handleForecastStaff });
  registrar.registerHandler('handleRecommendationSummary', { handle: handlers.handleRecommendationSummary });
  registrar.registerHandler('handleRecommendationPurchasing', { handle: handlers.handleRecommendationPurchasing });
  registrar.registerHandler('handleRecommendationRestock', { handle: handlers.handleRecommendationRestock });
  registrar.registerHandler('handleRecommendationCustomers', { handle: handlers.handleRecommendationCustomers });
  registrar.registerHandler('handleRecommendationSuppliers', { handle: handlers.handleRecommendationSuppliers });
  registrar.registerHandler('handleRecommendationStaff', { handle: handlers.handleRecommendationStaff });
  registrar.registerHandler('handleRecommendationMarketing', { handle: handlers.handleRecommendationMarketing });
  registrar.registerHandler('handleRecommendationConvertToPlan', { handle: handlers.handleRecommendationConvertToPlan });
  registrar.registerHandler('handleAlertSummary', { handle: handlers.handleAlertSummary });
  registrar.registerHandler('handleAlertCritical', { handle: handlers.handleAlertCritical });
  registrar.registerHandler('handleAlertTopRisk', { handle: handlers.handleAlertTopRisk });
  registrar.registerHandler('handleAlertInventory', { handle: handlers.handleAlertInventory });
  registrar.registerHandler('handleAlertAcknowledge', { handle: handlers.handleAlertAcknowledge });
  registrar.registerHandler('handleAlertDismiss', { handle: handlers.handleAlertDismiss });
  registrar.registerHandler('handleAlertPrioritySummary', { handle: handlers.handleAlertPrioritySummary });
  registrar.registerHandler('handleAlertPriorityTopFive', { handle: handlers.handleAlertPriorityTopFive });
  registrar.registerHandler('handleAlertPriorityNoise', { handle: handlers.handleAlertPriorityNoise });
  registrar.registerHandler('handleAlertPriorityInventoryPressure', { handle: handlers.handleAlertPriorityInventoryPressure });
  registrar.registerHandler('handleAlertGroupAcknowledge', { handle: handlers.handleAlertGroupAcknowledge });
  registrar.registerHandler('handleAlertGroupDismiss', { handle: handlers.handleAlertGroupDismiss });
  registrar.registerHandler('handleRootCauseSummary', { handle: handlers.handleRootCauseSummary });
  registrar.registerHandler('handleRootCauseInventory', { handle: handlers.handleRootCauseInventory });
  registrar.registerHandler('handleRootCauseCompany', { handle: handlers.handleRootCauseCompany });
  registrar.registerHandler('handleRootCauseRisks', { handle: handlers.handleRootCauseRisks });
  registrar.registerHandler('handleRootCauseAlertVolume', { handle: handlers.handleRootCauseAlertVolume });
  registrar.registerHandler('handleExecutiveFinalCompanyStatus', { handle: handlers.handleExecutiveFinalCompanyStatus });
  registrar.registerHandler('handleExecutiveFinalNextAction', { handle: handlers.handleExecutiveFinalNextAction });
  registrar.registerHandler('handleExecutiveFinalTopRisks', { handle: handlers.handleExecutiveFinalTopRisks });
  registrar.registerHandler('handleExecutiveFinalTopOpportunities', { handle: handlers.handleExecutiveFinalTopOpportunities });
  registrar.registerHandler('handleExecutiveFinalBestDecision', { handle: handlers.handleExecutiveFinalBestDecision });
  registrar.registerHandler('handleExecutiveFinalSummary', { handle: handlers.handleExecutiveFinalSummary });
  registrar.registerHandler('handleExecutiveFinalAttention', { handle: handlers.handleExecutiveFinalAttention });
  registrar.registerHandler('handleAiExecutiveReport', { handle: handlers.handleAiExecutiveReport });
  registrar.registerHandler('handleAiMarketingCopy', { handle: handlers.handleAiMarketingCopy });
  registrar.registerHandler('handleAiDeveloperPrompt', { handle: handlers.handleAiDeveloperPrompt });
  registrar.registerHandler('handleAiDecisionExplanation', { handle: handlers.handleAiDecisionExplanation });
  registrar.registerHandler('handleAiRiskNarrative', { handle: handlers.handleAiRiskNarrative });
  registrar.registerHandler('handleAiWorkforceReview', { handle: handlers.handleAiWorkforceReview });
  registrar.registerHandler('handleExecutiveCopilotSummary', { handle: handlers.handleExecutiveCopilotSummary });
  registrar.registerHandler('handleExecutiveCopilotNextAction', { handle: handlers.handleExecutiveCopilotNextAction });
  registrar.registerHandler('handleExecutiveCopilotTopRisk', { handle: handlers.handleExecutiveCopilotTopRisk });
  registrar.registerHandler('handleExecutiveCopilotConcern', { handle: handlers.handleExecutiveCopilotConcern });
  registrar.registerHandler('handleExecutiveCopilotBestDecision', { handle: handlers.handleExecutiveCopilotBestDecision });
  registrar.registerHandler('handleExecutiveCopilotExplainDecision', { handle: handlers.handleExecutiveCopilotExplainDecision });
  registrar.registerHandler('handleExecutiveCopilotAttention', { handle: handlers.handleExecutiveCopilotAttention });
  registrar.registerHandler('handleDecisionSummary', { handle: handlers.handleDecisionSummary });
  registrar.registerHandler('handleDecisionInventory', { handle: handlers.handleDecisionInventory });
  registrar.registerHandler('handleDecisionSuppliers', { handle: handlers.handleDecisionSuppliers });
  registrar.registerHandler('handleDecisionImpact', { handle: handlers.handleDecisionImpact });
  registrar.registerHandler('handleDecisionAlternatives', { handle: handlers.handleDecisionAlternatives });
  registrar.registerHandler('handleDecisionConvertToPlan', { handle: handlers.handleDecisionConvertToPlan });
  registrar.registerHandler('handleGraphFullProblem', { handle: handlers.handleGraphFullProblem });
  registrar.registerHandler('handleGraphCauseChain', { handle: handlers.handleGraphCauseChain });
  registrar.registerHandler('handleGraphSupplierProblem', { handle: handlers.handleGraphSupplierProblem });
  registrar.registerHandler('handleGraphDecisionPath', { handle: handlers.handleGraphDecisionPath });
  registrar.registerHandler('handleGraphProduct', { handle: handlers.handleGraphProduct });
  registrar.registerHandler('handleGraphSupplier', { handle: handlers.handleGraphSupplier });
  registrar.registerHandler('handleCompanyBrainHealth', { handle: handlers.handleCompanyBrainHealth });
  registrar.registerHandler('handleCompanyBrainRisks', { handle: handlers.handleCompanyBrainRisks });
  registrar.registerHandler('handleCompanyBrainOpportunities', { handle: handlers.handleCompanyBrainOpportunities });
  registrar.registerHandler('handleCompanyBrainPriority', { handle: handlers.handleCompanyBrainPriority });
  registrar.registerHandler('handleCompanyBrainExecutiveSummary', { handle: handlers.handleCompanyBrainExecutiveSummary });
  registrar.registerHandler('handleAnomalySummary', { handle: handlers.handleAnomalySummary });
  registrar.registerHandler('handleAnomalyInventory', { handle: handlers.handleAnomalyInventory });
  registrar.registerHandler('handleAnomalySales', { handle: handlers.handleAnomalySales });
  registrar.registerHandler('handleAnomalyCustomers', { handle: handlers.handleAnomalyCustomers });
  registrar.registerHandler('handleAnomalySuppliers', { handle: handlers.handleAnomalySuppliers });
  registrar.registerHandler('handleAnomalyStaff', { handle: handlers.handleAnomalyStaff });
  registrar.registerHandler('handleAnomalyConvertToRecommendation', { handle: handlers.handleAnomalyConvertToRecommendation });
}

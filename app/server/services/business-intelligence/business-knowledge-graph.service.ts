import crypto from 'node:crypto';
import { db, withTransaction } from '../../db/database.js';
import type { RuntimeEventService } from '../runtime/runtime-event.service.js';

export type BusinessGraphEntityType =
  | 'product'
  | 'supplier'
  | 'customer'
  | 'staff'
  | 'forecast'
  | 'recommendation'
  | 'anomaly'
  | 'alert'
  | 'alert_group'
  | 'root_cause'
  | 'decision'
  | 'assistant_plan';

export type BusinessGraphRelationshipType =
  | 'related_to'
  | 'caused_by'
  | 'causes'
  | 'impacts'
  | 'depends_on'
  | 'generated_by'
  | 'generates'
  | 'recommended_by'
  | 'supports'
  | 'conflicts_with'
  | 'escalates_to'
  | 'converted_to'
  | 'explains'
  | 'decided_by';

export interface BusinessGraphEntityRecord {
  id: string;
  entityType: BusinessGraphEntityType;
  entityId: string;
  title: string;
  summary: string;
  module: string;
  riskLevel: string | null;
  score: number | null;
  metadata: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface BusinessGraphRelationshipRecord {
  id: string;
  sourceEntityGraphId: string;
  targetEntityGraphId: string;
  relationshipType: BusinessGraphRelationshipType | string;
  strengthScore: number;
  confidenceScore: number;
  explanation: string;
  evidence: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
  source?: BusinessGraphEntityRecord;
  target?: BusinessGraphEntityRecord;
}

export interface BusinessGraphSummary {
  updatedAt: string | null;
  entitiesCount: number;
  relationshipsCount: number;
  entityCounts: Record<string, number>;
  relationshipCounts: Record<string, number>;
  graphHealth: {
    connectedEntities: number;
    isolatedEntities: number;
    averageRelationshipsPerEntity: number;
  };
  topConnectedEntities: BusinessGraphConnectedEntity[];
  topRiskChains: BusinessGraphChain[];
  topDecisionChains: BusinessGraphChain[];
}

export interface BusinessGraphRebuildResult {
  entitiesCreated: number;
  relationshipsCreated: number;
  entitiesCount: number;
  relationshipsCount: number;
  snapshotId: string | null;
  snapshotAt: string | null;
}

export interface BusinessGraphConnectedEntity extends BusinessGraphEntityRecord {
  connectionCount: number;
  outgoingCount: number;
  incomingCount: number;
}

export interface BusinessGraphSubgraph {
  center: BusinessGraphEntityRecord | null;
  entities: BusinessGraphEntityRecord[];
  relationships: BusinessGraphRelationshipRecord[];
}

export interface BusinessGraphChain {
  chainId: string;
  chainType: 'risk' | 'decision';
  score: number;
  summary: string;
  entities: BusinessGraphEntityRecord[];
  relationships: BusinessGraphRelationshipRecord[];
}

type EntityInput = {
  entityType: BusinessGraphEntityType;
  entityId: string;
  title: string;
  summary: string;
  module: string;
  riskLevel?: string | null;
  score?: number | null;
  metadata?: Record<string, unknown>;
};

type RelationshipInput = {
  sourceType: BusinessGraphEntityType;
  sourceEntityId: string;
  targetType: BusinessGraphEntityType;
  targetEntityId: string;
  relationshipType: BusinessGraphRelationshipType | 'contains';
  strengthScore: number;
  confidenceScore: number;
  explanation: string;
  evidence?: Record<string, unknown>;
};

const GRAPH_ENTITY_TYPES: BusinessGraphEntityType[] = [
  'product',
  'supplier',
  'customer',
  'staff',
  'forecast',
  'recommendation',
  'anomaly',
  'alert',
  'alert_group',
  'root_cause',
  'decision',
  'assistant_plan'
];

function normalizeLimit(value: unknown, fallback = 20, max = 100) {
  const numeric = Number(value ?? fallback);
  if (!Number.isFinite(numeric) || numeric <= 0) return fallback;
  return Math.min(Math.floor(numeric), max);
}

function clamp(value: number, min = 0, max = 100) {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

function safeNumber(value: unknown, fallback = 0) {
  const numeric = Number(value ?? fallback);
  return Number.isFinite(numeric) ? numeric : fallback;
}

function normalizeProbability(value: unknown) {
  const numeric = safeNumber(value, 0);
  return numeric <= 1 ? numeric * 100 : numeric;
}

function parseRecord(value: unknown): Record<string, unknown> {
  if (!value) return {};
  if (typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>;
  try {
    const parsed = JSON.parse(String(value));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

function parseArray(value: unknown): unknown[] {
  if (!value) return [];
  if (Array.isArray(value)) return value;
  try {
    const parsed = JSON.parse(String(value));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function graphEntityId(entityType: BusinessGraphEntityType, entityId: string) {
  return `${entityType}:${entityId}`;
}

function relationshipId(sourceGraphId: string, targetGraphId: string, relationshipType: string) {
  return crypto.createHash('sha1').update(`${sourceGraphId}|${targetGraphId}|${relationshipType}`).digest('hex');
}

function riskFromSeverity(value: unknown) {
  const severity = String(value ?? '').toLowerCase();
  if (severity === 'critical') return 'critical';
  if (severity === 'high') return 'high';
  if (severity === 'medium') return 'medium';
  if (severity === 'low') return 'low';
  return null;
}

function riskScoreFromSeverity(value: unknown) {
  const severity = String(value ?? '').toLowerCase();
  if (severity === 'critical') return 95;
  if (severity === 'high') return 80;
  if (severity === 'medium') return 55;
  if (severity === 'low') return 30;
  return 0;
}

function riskFromPriority(value: unknown) {
  return riskFromSeverity(value);
}

function sourceTypeToGraphEntity(sourceType: unknown, sourceId: unknown): { type: BusinessGraphEntityType; entityId: string } | null {
  const type = String(sourceType ?? '').trim();
  const id = String(sourceId ?? '').trim();
  if (!type || !id) return null;
  if (type === 'business_anomaly') return { type: 'anomaly', entityId: id };
  if (type === 'business_recommendation') return { type: 'recommendation', entityId: id };
  if (type === 'business_product_forecast') return { type: 'forecast', entityId: `product:${id}` };
  if (type === 'business_supplier_forecast') return { type: 'forecast', entityId: `supplier:${id}` };
  if (type === 'business_customer_forecast') return { type: 'forecast', entityId: `customer:${id}` };
  if (type === 'business_staff_forecast') return { type: 'forecast', entityId: `staff:${id}` };
  if (type === 'business_alert_group') return { type: 'alert_group', entityId: id };
  if (type === 'business_root_cause') return { type: 'root_cause', entityId: id };
  if (type === 'business_decision') return { type: 'decision', entityId: id };
  return null;
}

function normalizeBusinessEntityType(value: unknown): BusinessGraphEntityType | null {
  const type = String(value ?? '').toLowerCase().trim();
  if (['product', 'products', 'inventory_product'].includes(type)) return 'product';
  if (['supplier', 'suppliers', 'vendor'].includes(type)) return 'supplier';
  if (['customer', 'customers', 'client'].includes(type)) return 'customer';
  if (['staff', 'sales_staff', 'employee', 'employees'].includes(type)) return 'staff';
  return null;
}

function toTitle(value: unknown, fallback: string) {
  const text = String(value ?? '').trim();
  return text || fallback;
}

export class BusinessKnowledgeGraphService {
  constructor(private readonly runtimeEventService: RuntimeEventService) {}

  rebuildKnowledgeGraph(): BusinessGraphRebuildResult {
    this.emitRuntimeEvent('business_graph.rebuild_started', 'info', { scope: 'all' });
    this.recordEvent('business_graph.rebuild_started', { scope: 'all' });
    try {
      const result = withTransaction(() => {
        const now = new Date().toISOString();
        const graphIds = new Set<string>();
        let entitiesCreated = 0;
        let relationshipsCreated = 0;

        db.prepare('DELETE FROM business_graph_relationships').run();
        db.prepare('DELETE FROM business_graph_entities').run();

        entitiesCreated += this.createCoreEntities(now, graphIds);
        entitiesCreated += this.createForecastEntities(now, graphIds);
        entitiesCreated += this.createRecommendationEntities(now, graphIds);
        entitiesCreated += this.createAnomalyEntities(now, graphIds);
        entitiesCreated += this.createAlertEntities(now, graphIds);
        entitiesCreated += this.createAlertGroupEntities(now, graphIds);
        entitiesCreated += this.createRootCauseEntities(now, graphIds);
        entitiesCreated += this.createDecisionEntities(now, graphIds);
        entitiesCreated += this.createAssistantPlanEntities(now, graphIds);

        relationshipsCreated += this.createForecastRelationships(now, graphIds);
        relationshipsCreated += this.createRecommendationRelationships(now, graphIds);
        relationshipsCreated += this.createAnomalyRelationships(now, graphIds);
        relationshipsCreated += this.createAlertRelationships(now, graphIds);
        relationshipsCreated += this.createAlertGroupRelationships(now, graphIds);
        relationshipsCreated += this.createRootCauseRelationships(now, graphIds);
        relationshipsCreated += this.createDecisionRelationships(now, graphIds);
        relationshipsCreated += this.createAssistantPlanRelationships(now, graphIds);
        relationshipsCreated += this.createSupplierDependencyRelationships(now, graphIds);

        const summary = this.getGraphSummary();
        const snapshot = this.recordSnapshot('all', {
          entitiesCreated,
          relationshipsCreated,
          entitiesCount: summary.entitiesCount,
          relationshipsCount: summary.relationshipsCount,
          topConnected: summary.topConnectedEntities.slice(0, 5).map((item) => ({
            entityType: item.entityType,
            entityId: item.entityId,
            title: item.title,
            connectionCount: item.connectionCount
          }))
        });

        return {
          entitiesCreated,
          relationshipsCreated,
          entitiesCount: summary.entitiesCount,
          relationshipsCount: summary.relationshipsCount,
          snapshotId: snapshot.id,
          snapshotAt: snapshot.createdAt
        };
      });

      this.emitRuntimeEvent('business_graph.rebuild_completed', 'info', result);
      this.recordEvent('business_graph.rebuild_completed', result);
      return result;
    } catch (error) {
      const payload = { scope: 'all', error: error instanceof Error ? error.message : String(error) };
      this.emitRuntimeEvent('business_graph.rebuild_failed', 'warning', payload);
      this.recordEvent('business_graph.rebuild_failed', payload);
      throw error;
    }
  }

  getGraphSummary(): BusinessGraphSummary {
    const entitiesCount = this.scalar('SELECT COUNT(1) as value FROM business_graph_entities');
    const relationshipsCount = this.scalar('SELECT COUNT(1) as value FROM business_graph_relationships');
    const connectedEntities = this.scalar(`
      SELECT COUNT(DISTINCT id) as value
      FROM (
        SELECT source_entity_graph_id as id FROM business_graph_relationships
        UNION
        SELECT target_entity_graph_id as id FROM business_graph_relationships
      )
    `);
    return {
      updatedAt: this.stringValue('SELECT MAX(updated_at) as value FROM business_graph_entities'),
      entitiesCount,
      relationshipsCount,
      entityCounts: this.countBy('business_graph_entities', 'entity_type'),
      relationshipCounts: this.countBy('business_graph_relationships', 'relationship_type'),
      graphHealth: {
        connectedEntities,
        isolatedEntities: Math.max(0, entitiesCount - connectedEntities),
        averageRelationshipsPerEntity: entitiesCount > 0 ? Number((relationshipsCount / entitiesCount).toFixed(2)) : 0
      },
      topConnectedEntities: this.getTopConnectedEntities(5),
      topRiskChains: this.getTopRiskChains(5),
      topDecisionChains: this.getTopDecisionChains(5)
    };
  }

  getEntity(entityType: BusinessGraphEntityType | string, entityId: string): BusinessGraphEntityRecord | null {
    const type = this.normalizeGraphEntityType(entityType);
    if (!type) return null;
    return this.findGraphEntity(type, entityId);
  }

  getEntityRelationships(entityType: BusinessGraphEntityType | string, entityId: string): BusinessGraphSubgraph {
    const center = this.getEntity(entityType, entityId);
    if (!center) return { center: null, entities: [], relationships: [] };
    const relationships = this.listRelationshipsForGraphId(center.id, 100);
    const entityMap = new Map<string, BusinessGraphEntityRecord>();
    entityMap.set(center.id, center);
    for (const relationship of relationships) {
      if (relationship.source) entityMap.set(relationship.source.id, relationship.source);
      if (relationship.target) entityMap.set(relationship.target.id, relationship.target);
    }
    return { center, entities: [...entityMap.values()], relationships };
  }

  getDecisionGraph(decisionId: string): BusinessGraphSubgraph {
    return this.getEntityRelationships('decision', decisionId);
  }

  getProductGraph(productId: string): BusinessGraphSubgraph {
    return this.getEntityRelationships('product', productId);
  }

  getSupplierGraph(supplierId: string): BusinessGraphSubgraph {
    return this.getEntityRelationships('supplier', supplierId);
  }

  getRootCauseGraph(rootCauseId: string): BusinessGraphSubgraph {
    return this.getEntityRelationships('root_cause', rootCauseId);
  }

  getTopConnectedEntities(limit = 10): BusinessGraphConnectedEntity[] {
    if (!this.tableExists('business_graph_entities')) return [];
    const normalizedLimit = normalizeLimit(limit, 10, 50);
    const rows = db.prepare(`
      SELECT e.*,
             COALESCE(o.c, 0) as outgoingCount,
             COALESCE(i.c, 0) as incomingCount,
             COALESCE(o.c, 0) + COALESCE(i.c, 0) as connectionCount
      FROM business_graph_entities e
      LEFT JOIN (
        SELECT source_entity_graph_id as id, COUNT(1) as c
        FROM business_graph_relationships
        GROUP BY source_entity_graph_id
      ) o ON o.id = e.id
      LEFT JOIN (
        SELECT target_entity_graph_id as id, COUNT(1) as c
        FROM business_graph_relationships
        GROUP BY target_entity_graph_id
      ) i ON i.id = e.id
      ORDER BY connectionCount DESC, COALESCE(e.score, 0) DESC, e.updated_at DESC
      LIMIT ?
    `).all(normalizedLimit) as Array<Record<string, unknown>>;
    return rows.map((row) => ({
      ...this.mapEntityRow(row),
      connectionCount: safeNumber(row.connectionCount),
      outgoingCount: safeNumber(row.outgoingCount),
      incomingCount: safeNumber(row.incomingCount)
    }));
  }

  getTopRiskChains(limit = 5): BusinessGraphChain[] {
    return this.buildDecisionBasedChains('risk', normalizeLimit(limit, 5, 20));
  }

  getTopDecisionChains(limit = 5): BusinessGraphChain[] {
    return this.buildDecisionBasedChains('decision', normalizeLimit(limit, 5, 20));
  }

  private createCoreEntities(now: string, graphIds: Set<string>) {
    let count = 0;
    if (this.tableExists('products')) {
      const rows = this.rows(`
        SELECT id, sku, name, product_type as productType, price_retail as priceRetail,
               cost_price as costPrice, min_stock as minStock, is_active as isActive,
               created_at as createdAt, updated_at as updatedAt
        FROM products
      `);
      for (const row of rows) {
        count += this.upsertEntity({
          entityType: 'product',
          entityId: String(row.id),
          title: toTitle(row.name, `Product ${row.id}`),
          summary: `Product ${row.sku ?? row.id}`,
          module: 'products',
          metadata: {
            sku: row.sku,
            productType: row.productType,
            priceRetail: safeNumber(row.priceRetail),
            costPrice: safeNumber(row.costPrice),
            minStock: safeNumber(row.minStock),
            isActive: Boolean(Number(row.isActive ?? 1))
          }
        }, now, graphIds);
      }
    }

    if (this.tableExists('suppliers')) {
      const rows = this.rows(`SELECT id, code, name, phone, balance, created_at as createdAt FROM suppliers`);
      for (const row of rows) {
        count += this.upsertEntity({
          entityType: 'supplier',
          entityId: String(row.id),
          title: toTitle(row.name, `Supplier ${row.id}`),
          summary: `Supplier ${row.code ?? row.id}`,
          module: 'suppliers',
          score: null,
          metadata: { code: row.code, phone: row.phone, balance: safeNumber(row.balance) }
        }, now, graphIds);
      }
    }

    if (this.tableExists('customers')) {
      const rows = this.rows(`SELECT id, code, name, phone, balance, loyalty_points as loyaltyPoints, is_active as isActive FROM customers`);
      for (const row of rows) {
        count += this.upsertEntity({
          entityType: 'customer',
          entityId: String(row.id),
          title: toTitle(row.name, `Customer ${row.id}`),
          summary: `Customer ${row.code ?? row.id}`,
          module: 'customers',
          metadata: {
            code: row.code,
            phone: row.phone,
            balance: safeNumber(row.balance),
            loyaltyPoints: safeNumber(row.loyaltyPoints),
            isActive: Boolean(Number(row.isActive ?? 1))
          }
        }, now, graphIds);
      }
    }

    if (this.tableExists('staff')) {
      const rows = this.rows(`SELECT id, name, phone, role, status, base_salary as baseSalary FROM staff`);
      for (const row of rows) {
        count += this.upsertEntity({
          entityType: 'staff',
          entityId: String(row.id),
          title: toTitle(row.name, `Staff ${row.id}`),
          summary: `Staff ${row.role ?? 'member'}`,
          module: 'staff',
          metadata: {
            phone: row.phone,
            role: row.role,
            status: row.status,
            baseSalary: safeNumber(row.baseSalary)
          }
        }, now, graphIds);
      }
    }
    return count;
  }

  private createForecastEntities(now: string, graphIds: Set<string>) {
    let count = 0;
    if (this.tableExists('business_product_forecasts')) {
      const rows = this.rows(`
        SELECT product_id as productId, product_name as productName, stock_qty as stockQty,
               avg_daily_qty_30d as avgDailyQty30d, forecast_qty_7d as forecastQty7d,
               forecast_qty_30d as forecastQty30d, days_to_stockout as daysToStockout,
               reorder_qty_suggested as reorderQtySuggested,
               dead_stock_probability as deadStockProbability,
               stockout_probability as stockoutProbability,
               forecast_confidence as forecastConfidence,
               forecast_reason as forecastReason,
               updated_at as updatedAt
        FROM business_product_forecasts
      `);
      for (const row of rows) {
        const stockout = normalizeProbability(row.stockoutProbability);
        const dead = normalizeProbability(row.deadStockProbability);
        count += this.upsertEntity({
          entityType: 'forecast',
          entityId: `product:${row.productId}`,
          title: `Product forecast: ${toTitle(row.productName, String(row.productId))}`,
          summary: String(row.forecastReason ?? 'Product forecast from business memory.'),
          module: 'inventory',
          riskLevel: stockout >= 90 || dead >= 90 ? 'critical' : stockout >= 70 || dead >= 70 ? 'high' : stockout >= 40 || dead >= 40 ? 'medium' : 'low',
          score: clamp(Math.max(stockout, dead, normalizeProbability(row.forecastConfidence))),
          metadata: {
            forecastDomain: 'product',
            productId: row.productId,
            productName: row.productName,
            stockQty: safeNumber(row.stockQty),
            avgDailyQty30d: safeNumber(row.avgDailyQty30d),
            forecastQty7d: safeNumber(row.forecastQty7d),
            forecastQty30d: safeNumber(row.forecastQty30d),
            daysToStockout: row.daysToStockout === null ? null : safeNumber(row.daysToStockout),
            reorderQtySuggested: safeNumber(row.reorderQtySuggested),
            stockoutProbability: safeNumber(row.stockoutProbability),
            deadStockProbability: safeNumber(row.deadStockProbability),
            forecastConfidence: safeNumber(row.forecastConfidence)
          }
        }, now, graphIds);
      }
    }

    if (this.tableExists('business_supplier_forecasts')) {
      const rows = this.rows(`
        SELECT supplier_id as supplierId, supplier_name as supplierName, risk_level as riskLevel,
               dependency_score as dependencyScore, purchase_recommendation_score as purchaseRecommendationScore,
               forecast_confidence as forecastConfidence, forecast_reason as forecastReason
        FROM business_supplier_forecasts
      `);
      for (const row of rows) {
        count += this.upsertEntity({
          entityType: 'forecast',
          entityId: `supplier:${row.supplierId}`,
          title: `Supplier forecast: ${toTitle(row.supplierName, String(row.supplierId))}`,
          summary: String(row.forecastReason ?? 'Supplier forecast from business memory.'),
          module: 'suppliers',
          riskLevel: riskFromSeverity(row.riskLevel) ?? (normalizeProbability(row.dependencyScore) >= 80 ? 'high' : 'low'),
          score: clamp(Math.max(normalizeProbability(row.dependencyScore), normalizeProbability(row.purchaseRecommendationScore))),
          metadata: {
            forecastDomain: 'supplier',
            supplierId: row.supplierId,
            supplierName: row.supplierName,
            dependencyScore: safeNumber(row.dependencyScore),
            purchaseRecommendationScore: safeNumber(row.purchaseRecommendationScore),
            forecastConfidence: safeNumber(row.forecastConfidence)
          }
        }, now, graphIds);
      }
    }

    if (this.tableExists('business_customer_forecasts')) {
      const rows = this.rows(`
        SELECT customer_id as customerId, customer_name as customerName, segment,
               churn_risk as churnRisk, customer_health_score as customerHealthScore,
               expected_spend_30d as expectedSpend30d, forecast_confidence as forecastConfidence,
               forecast_reason as forecastReason
        FROM business_customer_forecasts
      `);
      for (const row of rows) {
        const churn = normalizeProbability(row.churnRisk);
        count += this.upsertEntity({
          entityType: 'forecast',
          entityId: `customer:${row.customerId}`,
          title: `Customer forecast: ${toTitle(row.customerName, String(row.customerId))}`,
          summary: String(row.forecastReason ?? 'Customer forecast from business memory.'),
          module: 'customers',
          riskLevel: churn >= 80 ? 'high' : churn >= 50 ? 'medium' : 'low',
          score: clamp(churn),
          metadata: {
            forecastDomain: 'customer',
            customerId: row.customerId,
            customerName: row.customerName,
            segment: row.segment,
            churnRisk: safeNumber(row.churnRisk),
            customerHealthScore: safeNumber(row.customerHealthScore),
            expectedSpend30d: safeNumber(row.expectedSpend30d),
            forecastConfidence: safeNumber(row.forecastConfidence)
          }
        }, now, graphIds);
      }
    }

    if (this.tableExists('business_staff_forecasts')) {
      const rows = this.rows(`
        SELECT staff_id as staffId, staff_name as staffName, sales_30d as sales30d,
               performance_trend as performanceTrend, target_probability as targetProbability,
               commission_forecast as commissionForecast, performance_risk as performanceRisk,
               forecast_confidence as forecastConfidence, forecast_reason as forecastReason
        FROM business_staff_forecasts
      `);
      for (const row of rows) {
        const risk = normalizeProbability(row.performanceRisk);
        count += this.upsertEntity({
          entityType: 'forecast',
          entityId: `staff:${row.staffId}`,
          title: `Staff forecast: ${toTitle(row.staffName, String(row.staffId))}`,
          summary: String(row.forecastReason ?? 'Staff forecast from business memory.'),
          module: 'staff',
          riskLevel: risk >= 80 ? 'high' : risk >= 50 ? 'medium' : 'low',
          score: clamp(risk),
          metadata: {
            forecastDomain: 'staff',
            staffId: row.staffId,
            staffName: row.staffName,
            sales30d: safeNumber(row.sales30d),
            performanceTrend: row.performanceTrend,
            targetProbability: safeNumber(row.targetProbability),
            commissionForecast: row.commissionForecast === null ? null : safeNumber(row.commissionForecast),
            performanceRisk: safeNumber(row.performanceRisk),
            forecastConfidence: safeNumber(row.forecastConfidence)
          }
        }, now, graphIds);
      }
    }
    return count;
  }

  private createRecommendationEntities(now: string, graphIds: Set<string>) {
    if (!this.tableExists('business_recommendations')) return 0;
    let count = 0;
    const rows = this.rows(`
      SELECT id, recommendation_type as recommendationType, module, title, summary,
             entity_type as entityType, entity_id as entityId, priority,
             impact_score as impactScore, urgency_score as urgencyScore,
             confidence_score as confidenceScore, estimated_value as estimatedValue,
             reason_json as reasonJson, suggested_action_json as suggestedActionJson,
             source_memory_json as sourceMemoryJson, source_forecast_json as sourceForecastJson,
             status, created_at as createdAt, updated_at as updatedAt, expires_at as expiresAt
      FROM business_recommendations
      WHERE status <> 'expired'
    `);
    for (const row of rows) {
      count += this.upsertEntity({
        entityType: 'recommendation',
        entityId: String(row.id),
        title: toTitle(row.title, `Recommendation ${row.id}`),
        summary: String(row.summary ?? ''),
        module: String(row.module ?? 'runtime'),
        riskLevel: riskFromPriority(row.priority),
        score: clamp(Math.max(safeNumber(row.impactScore), safeNumber(row.urgencyScore))),
        metadata: {
          recommendationType: row.recommendationType,
          entityType: row.entityType,
          entityId: row.entityId,
          priority: row.priority,
          impactScore: safeNumber(row.impactScore),
          urgencyScore: safeNumber(row.urgencyScore),
          confidenceScore: safeNumber(row.confidenceScore),
          estimatedValue: row.estimatedValue === null ? null : safeNumber(row.estimatedValue),
          reason: parseRecord(row.reasonJson),
          suggestedAction: parseRecord(row.suggestedActionJson),
          sourceMemory: parseRecord(row.sourceMemoryJson),
          sourceForecast: parseRecord(row.sourceForecastJson),
          status: row.status
        }
      }, now, graphIds);
    }
    return count;
  }

  private createAnomalyEntities(now: string, graphIds: Set<string>) {
    if (!this.tableExists('business_anomalies')) return 0;
    let count = 0;
    const rows = this.rows(`
      SELECT id, anomaly_type as anomalyType, module, severity, entity_type as entityType, entity_id as entityId,
             title, summary, baseline_value as baselineValue, current_value as currentValue,
             delta_percent as deltaPercent, confidence_score as confidenceScore,
             explanation_json as explanationJson, recommended_action_json as recommendedActionJson,
             source_memory_json as sourceMemoryJson, source_forecast_json as sourceForecastJson,
             source_recommendation_json as sourceRecommendationJson, status, updated_at as updatedAt
      FROM business_anomalies
      WHERE status <> 'expired'
    `);
    for (const row of rows) {
      count += this.upsertEntity({
        entityType: 'anomaly',
        entityId: String(row.id),
        title: toTitle(row.title, `Anomaly ${row.id}`),
        summary: String(row.summary ?? ''),
        module: String(row.module ?? 'runtime'),
        riskLevel: riskFromSeverity(row.severity),
        score: riskScoreFromSeverity(row.severity),
        metadata: {
          anomalyType: row.anomalyType,
          severity: row.severity,
          entityType: row.entityType,
          entityId: row.entityId,
          baselineValue: row.baselineValue,
          currentValue: row.currentValue,
          deltaPercent: row.deltaPercent,
          confidenceScore: safeNumber(row.confidenceScore),
          explanation: parseRecord(row.explanationJson),
          recommendedAction: parseRecord(row.recommendedActionJson),
          sourceMemory: parseRecord(row.sourceMemoryJson),
          sourceForecast: parseRecord(row.sourceForecastJson),
          sourceRecommendation: parseRecord(row.sourceRecommendationJson),
          status: row.status
        }
      }, now, graphIds);
    }
    return count;
  }

  private createAlertEntities(now: string, graphIds: Set<string>) {
    if (!this.tableExists('business_alerts')) return 0;
    let count = 0;
    const rows = this.rows(`
      SELECT id, alert_type as alertType, module, severity, title, summary,
             source_type as sourceType, source_id as sourceId, entity_type as entityType,
             entity_id as entityId, trigger_rule as triggerRule,
             trigger_value_json as triggerValueJson, recommended_action_json as recommendedActionJson,
             status, created_at as createdAt, updated_at as updatedAt, expires_at as expiresAt
      FROM business_alerts
      WHERE status <> 'expired'
    `);
    for (const row of rows) {
      count += this.upsertEntity({
        entityType: 'alert',
        entityId: String(row.id),
        title: toTitle(row.title, `Alert ${row.id}`),
        summary: String(row.summary ?? ''),
        module: String(row.module ?? 'runtime'),
        riskLevel: riskFromSeverity(row.severity),
        score: riskScoreFromSeverity(row.severity),
        metadata: {
          alertType: row.alertType,
          severity: row.severity,
          sourceType: row.sourceType,
          sourceId: row.sourceId,
          entityType: row.entityType,
          entityId: row.entityId,
          triggerRule: row.triggerRule,
          triggerValue: parseRecord(row.triggerValueJson),
          recommendedAction: parseRecord(row.recommendedActionJson),
          status: row.status
        }
      }, now, graphIds);
    }
    return count;
  }

  private createAlertGroupEntities(now: string, graphIds: Set<string>) {
    if (!this.tableExists('business_alert_groups')) return 0;
    let count = 0;
    const rows = this.rows(`
      SELECT id, group_key as groupKey, group_type as groupType, module, severity,
             title, summary, alert_count as alertCount, critical_count as criticalCount,
             high_count as highCount, priority_score as priorityScore,
             urgency_score as urgencyScore, impact_score as impactScore,
             confidence_score as confidenceScore, representative_alert_id as representativeAlertId,
             recommended_action_json as recommendedActionJson, status, updated_at as updatedAt
      FROM business_alert_groups
      WHERE status <> 'expired'
    `);
    for (const row of rows) {
      count += this.upsertEntity({
        entityType: 'alert_group',
        entityId: String(row.id),
        title: toTitle(row.title, `Alert group ${row.id}`),
        summary: String(row.summary ?? ''),
        module: String(row.module ?? 'runtime'),
        riskLevel: riskFromSeverity(row.severity),
        score: clamp(safeNumber(row.priorityScore)),
        metadata: {
          groupKey: row.groupKey,
          groupType: row.groupType,
          severity: row.severity,
          alertCount: safeNumber(row.alertCount),
          criticalCount: safeNumber(row.criticalCount),
          highCount: safeNumber(row.highCount),
          priorityScore: safeNumber(row.priorityScore),
          urgencyScore: safeNumber(row.urgencyScore),
          impactScore: safeNumber(row.impactScore),
          confidenceScore: safeNumber(row.confidenceScore),
          representativeAlertId: row.representativeAlertId,
          recommendedAction: parseRecord(row.recommendedActionJson),
          status: row.status
        }
      }, now, graphIds);
    }
    return count;
  }

  private createRootCauseEntities(now: string, graphIds: Set<string>) {
    if (!this.tableExists('business_root_causes')) return 0;
    let count = 0;
    const rows = this.rows(`
      SELECT id, root_cause_type as rootCauseType, module, severity, title, summary,
             primary_cause as primaryCause, contributing_factors_json as contributingFactorsJson,
             evidence_json as evidenceJson, impact_json as impactJson,
             confidence_score as confidenceScore, recommended_action_json as recommendedActionJson,
             source_alert_group_id as sourceAlertGroupId, source_anomaly_id as sourceAnomalyId,
             source_recommendation_id as sourceRecommendationId, status, updated_at as updatedAt
      FROM business_root_causes
      WHERE status <> 'expired'
    `);
    for (const row of rows) {
      count += this.upsertEntity({
        entityType: 'root_cause',
        entityId: String(row.id),
        title: toTitle(row.title, `Root cause ${row.id}`),
        summary: String(row.summary ?? ''),
        module: String(row.module ?? 'runtime'),
        riskLevel: riskFromSeverity(row.severity),
        score: riskScoreFromSeverity(row.severity),
        metadata: {
          rootCauseType: row.rootCauseType,
          severity: row.severity,
          primaryCause: row.primaryCause,
          contributingFactors: parseArray(row.contributingFactorsJson),
          evidence: parseRecord(row.evidenceJson),
          impact: parseRecord(row.impactJson),
          confidenceScore: safeNumber(row.confidenceScore),
          recommendedAction: parseRecord(row.recommendedActionJson),
          sourceAlertGroupId: row.sourceAlertGroupId,
          sourceAnomalyId: row.sourceAnomalyId,
          sourceRecommendationId: row.sourceRecommendationId,
          status: row.status
        }
      }, now, graphIds);
    }
    return count;
  }

  private createDecisionEntities(now: string, graphIds: Set<string>) {
    if (!this.tableExists('business_decisions')) return 0;
    let count = 0;
    const rows = this.rows(`
      SELECT id, decision_type as decisionType, module, entity_type as entityType, entity_id as entityId,
             title, problem_summary as problemSummary, recommended_option_id as recommendedOptionId,
             confidence_score as confidenceScore, risk_score as riskScore,
             impact_score as impactScore, estimated_value as estimatedValue,
             decision_reason_json as decisionReasonJson, source_root_cause_id as sourceRootCauseId,
             source_recommendation_id as sourceRecommendationId, source_alert_group_id as sourceAlertGroupId,
             status, updated_at as updatedAt, expires_at as expiresAt
      FROM business_decisions
      WHERE status <> 'expired'
    `);
    for (const row of rows) {
      count += this.upsertEntity({
        entityType: 'decision',
        entityId: String(row.id),
        title: toTitle(row.title, `Decision ${row.id}`),
        summary: String(row.problemSummary ?? ''),
        module: String(row.module ?? 'runtime'),
        riskLevel: safeNumber(row.riskScore) >= 90 ? 'critical' : safeNumber(row.riskScore) >= 75 ? 'high' : safeNumber(row.riskScore) >= 50 ? 'medium' : 'low',
        score: clamp(safeNumber(row.impactScore)),
        metadata: {
          decisionType: row.decisionType,
          entityType: row.entityType,
          entityId: row.entityId,
          recommendedOptionId: row.recommendedOptionId,
          confidenceScore: safeNumber(row.confidenceScore),
          riskScore: safeNumber(row.riskScore),
          impactScore: safeNumber(row.impactScore),
          estimatedValue: row.estimatedValue === null ? null : safeNumber(row.estimatedValue),
          decisionReason: parseRecord(row.decisionReasonJson),
          sourceRootCauseId: row.sourceRootCauseId,
          sourceRecommendationId: row.sourceRecommendationId,
          sourceAlertGroupId: row.sourceAlertGroupId,
          status: row.status
        }
      }, now, graphIds);
    }
    return count;
  }

  private createAssistantPlanEntities(now: string, graphIds: Set<string>) {
    if (!this.tableExists('assistant_plans')) return 0;
    let count = 0;
    const rows = this.rows(`
      SELECT id, plan_type as planType, module, title, summary,
             estimated_impact_json as estimatedImpactJson, risk_level as riskLevel,
             confidence, requires_approval as requiresApproval,
             draft_payload_json as draftPayloadJson, safety_notes_json as safetyNotesJson,
             linked_draft_id as linkedDraftId, status, created_at as createdAt, expires_at as expiresAt
      FROM assistant_plans
      WHERE status <> 'expired'
      ORDER BY created_at DESC
      LIMIT 500
    `);
    for (const row of rows) {
      count += this.upsertEntity({
        entityType: 'assistant_plan',
        entityId: String(row.id),
        title: toTitle(row.title, `Assistant plan ${row.id}`),
        summary: String(row.summary ?? ''),
        module: String(row.module ?? 'runtime'),
        riskLevel: String(row.riskLevel ?? ''),
        score: clamp(normalizeProbability(row.confidence)),
        metadata: {
          planType: row.planType,
          estimatedImpact: parseRecord(row.estimatedImpactJson),
          riskLevel: row.riskLevel,
          confidence: safeNumber(row.confidence),
          requiresApproval: Boolean(Number(row.requiresApproval ?? 0)),
          draftPayload: parseRecord(row.draftPayloadJson),
          safetyNotes: parseArray(row.safetyNotesJson),
          linkedDraftId: row.linkedDraftId,
          status: row.status
        }
      }, now, graphIds);
    }
    return count;
  }

  private createForecastRelationships(now: string, graphIds: Set<string>) {
    let count = 0;
    if (this.tableExists('business_product_forecasts')) {
      const rows = this.rows(`SELECT product_id as productId, product_name as productName, forecast_confidence as forecastConfidence FROM business_product_forecasts`);
      for (const row of rows) {
        const strength = clamp(normalizeProbability(row.forecastConfidence), 30, 95);
        count += this.upsertRelationship({
          sourceType: 'forecast',
          sourceEntityId: `product:${row.productId}`,
          targetType: 'product',
          targetEntityId: String(row.productId),
          relationshipType: 'generated_by',
          strengthScore: strength,
          confidenceScore: strength,
          explanation: 'Product forecast is generated from the product memory and sales pattern.',
          evidence: { productId: row.productId, productName: row.productName }
        }, now, graphIds);
        count += this.upsertRelationship({
          sourceType: 'product',
          sourceEntityId: String(row.productId),
          targetType: 'forecast',
          targetEntityId: `product:${row.productId}`,
          relationshipType: 'generates',
          strengthScore: strength,
          confidenceScore: strength,
          explanation: 'Product evidence generates this forecast node.',
          evidence: { productId: row.productId, productName: row.productName }
        }, now, graphIds);
      }
    }

    for (const spec of [
      { table: 'business_supplier_forecasts', idColumn: 'supplier_id', nameColumn: 'supplier_name', targetType: 'supplier' as const, prefix: 'supplier' },
      { table: 'business_customer_forecasts', idColumn: 'customer_id', nameColumn: 'customer_name', targetType: 'customer' as const, prefix: 'customer' },
      { table: 'business_staff_forecasts', idColumn: 'staff_id', nameColumn: 'staff_name', targetType: 'staff' as const, prefix: 'staff' }
    ]) {
      if (!this.tableExists(spec.table)) continue;
      const rows = this.rows(`SELECT ${spec.idColumn} as entityId, ${spec.nameColumn} as entityName, forecast_confidence as forecastConfidence FROM ${spec.table}`);
      for (const row of rows) {
        const strength = clamp(normalizeProbability(row.forecastConfidence), 30, 95);
        count += this.upsertRelationship({
          sourceType: 'forecast',
          sourceEntityId: `${spec.prefix}:${row.entityId}`,
          targetType: spec.targetType,
          targetEntityId: String(row.entityId),
          relationshipType: 'generated_by',
          strengthScore: strength,
          confidenceScore: strength,
          explanation: `${spec.prefix} forecast is generated from its business memory.`,
          evidence: { entityId: row.entityId, entityName: row.entityName, forecastTable: spec.table }
        }, now, graphIds);
        count += this.upsertRelationship({
          sourceType: spec.targetType,
          sourceEntityId: String(row.entityId),
          targetType: 'forecast',
          targetEntityId: `${spec.prefix}:${row.entityId}`,
          relationshipType: 'generates',
          strengthScore: strength,
          confidenceScore: strength,
          explanation: `${spec.prefix} evidence generates this forecast node.`,
          evidence: { entityId: row.entityId, entityName: row.entityName, forecastTable: spec.table }
        }, now, graphIds);
      }
    }
    return count;
  }

  private createRecommendationRelationships(now: string, graphIds: Set<string>) {
    if (!this.tableExists('business_recommendations')) return 0;
    let count = 0;
    const rows = this.rows(`
      SELECT id, recommendation_type as recommendationType, entity_type as entityType,
             entity_id as entityId, priority, impact_score as impactScore,
             urgency_score as urgencyScore, confidence_score as confidenceScore,
             source_forecast_json as sourceForecastJson
      FROM business_recommendations
      WHERE status <> 'expired'
    `);
    for (const row of rows) {
      const targetType = normalizeBusinessEntityType(row.entityType);
      if (targetType && row.entityId) {
        count += this.upsertRelationship({
          sourceType: 'recommendation',
          sourceEntityId: String(row.id),
          targetType,
          targetEntityId: String(row.entityId),
          relationshipType: 'related_to',
          strengthScore: clamp(Math.max(safeNumber(row.impactScore), safeNumber(row.urgencyScore))),
          confidenceScore: clamp(safeNumber(row.confidenceScore)),
          explanation: 'Recommendation is related to the referenced business entity.',
          evidence: { recommendationId: row.id, recommendationType: row.recommendationType, entityType: row.entityType, entityId: row.entityId }
        }, now, graphIds);
      }

      const sourceForecast = parseRecord(row.sourceForecastJson);
      const forecastEntity = this.forecastReferenceFromMetadata(sourceForecast);
      if (forecastEntity) {
        count += this.upsertRelationship({
          sourceType: 'recommendation',
          sourceEntityId: String(row.id),
          targetType: 'forecast',
          targetEntityId: forecastEntity,
          relationshipType: 'recommended_by',
          strengthScore: clamp(safeNumber(row.urgencyScore), 20, 95),
          confidenceScore: clamp(safeNumber(row.confidenceScore)),
          explanation: 'Recommendation is supported by forecast evidence.',
          evidence: { recommendationId: row.id, sourceForecast }
        }, now, graphIds);
      }
    }
    return count;
  }

  private createAnomalyRelationships(now: string, graphIds: Set<string>) {
    if (!this.tableExists('business_anomalies')) return 0;
    let count = 0;
    const rows = this.rows(`
      SELECT id, anomaly_type as anomalyType, severity, entity_type as entityType,
             entity_id as entityId, confidence_score as confidenceScore,
             source_forecast_json as sourceForecastJson, source_recommendation_json as sourceRecommendationJson
      FROM business_anomalies
      WHERE status <> 'expired'
    `);
    for (const row of rows) {
      const targetType = normalizeBusinessEntityType(row.entityType);
      if (targetType && row.entityId) {
        count += this.upsertRelationship({
          sourceType: 'anomaly',
          sourceEntityId: String(row.id),
          targetType,
          targetEntityId: String(row.entityId),
          relationshipType: 'impacts',
          strengthScore: riskScoreFromSeverity(row.severity),
          confidenceScore: clamp(safeNumber(row.confidenceScore)),
          explanation: 'Anomaly impacts the referenced business entity.',
          evidence: { anomalyId: row.id, anomalyType: row.anomalyType, entityType: row.entityType, entityId: row.entityId }
        }, now, graphIds);
      }

      const forecastEntity = this.forecastReferenceFromMetadata(parseRecord(row.sourceForecastJson));
      if (forecastEntity) {
        count += this.upsertRelationship({
          sourceType: 'anomaly',
          sourceEntityId: String(row.id),
          targetType: 'forecast',
          targetEntityId: forecastEntity,
          relationshipType: 'caused_by',
          strengthScore: riskScoreFromSeverity(row.severity),
          confidenceScore: clamp(safeNumber(row.confidenceScore)),
          explanation: 'Anomaly was detected from forecast evidence.',
          evidence: { anomalyId: row.id, sourceForecast: parseRecord(row.sourceForecastJson) }
        }, now, graphIds);
      }

      const recommendationReference = this.recommendationReferenceFromMetadata(parseRecord(row.sourceRecommendationJson));
      if (recommendationReference) {
        count += this.upsertRelationship({
          sourceType: 'anomaly',
          sourceEntityId: String(row.id),
          targetType: 'recommendation',
          targetEntityId: recommendationReference,
          relationshipType: 'related_to',
          strengthScore: riskScoreFromSeverity(row.severity),
          confidenceScore: clamp(safeNumber(row.confidenceScore)),
          explanation: 'Anomaly is related to recommendation evidence.',
          evidence: { anomalyId: row.id, sourceRecommendation: parseRecord(row.sourceRecommendationJson) }
        }, now, graphIds);
      }
    }
    return count;
  }

  private createAlertRelationships(now: string, graphIds: Set<string>) {
    if (!this.tableExists('business_alerts')) return 0;
    let count = 0;
    const rows = this.rows(`
      SELECT id, alert_type as alertType, severity, source_type as sourceType,
             source_id as sourceId, entity_type as entityType, entity_id as entityId,
             trigger_rule as triggerRule, trigger_value_json as triggerValueJson
      FROM business_alerts
      WHERE status <> 'expired'
    `);
    for (const row of rows) {
      const source = sourceTypeToGraphEntity(row.sourceType, row.sourceId);
      if (source) {
        const strength = riskScoreFromSeverity(row.severity);
        count += this.upsertRelationship({
          sourceType: 'alert',
          sourceEntityId: String(row.id),
          targetType: source.type,
          targetEntityId: source.entityId,
          relationshipType: 'generated_by',
          strengthScore: strength,
          confidenceScore: strength,
          explanation: 'Alert was generated by this intelligence source.',
          evidence: { alertId: row.id, sourceType: row.sourceType, sourceId: row.sourceId, triggerRule: row.triggerRule }
        }, now, graphIds);
        count += this.upsertRelationship({
          sourceType: source.type,
          sourceEntityId: source.entityId,
          targetType: 'alert',
          targetEntityId: String(row.id),
          relationshipType: 'generates',
          strengthScore: strength,
          confidenceScore: strength,
          explanation: 'Intelligence source generates this alert.',
          evidence: { alertId: row.id, sourceType: row.sourceType, sourceId: row.sourceId, triggerRule: row.triggerRule }
        }, now, graphIds);
      }

      const targetType = normalizeBusinessEntityType(row.entityType);
      if (targetType && row.entityId) {
        count += this.upsertRelationship({
          sourceType: 'alert',
          sourceEntityId: String(row.id),
          targetType,
          targetEntityId: String(row.entityId),
          relationshipType: 'impacts',
          strengthScore: riskScoreFromSeverity(row.severity),
          confidenceScore: riskScoreFromSeverity(row.severity),
          explanation: 'Alert directly impacts the referenced business entity.',
          evidence: { alertId: row.id, alertType: row.alertType, entityType: row.entityType, entityId: row.entityId, triggerValue: parseRecord(row.triggerValueJson) }
        }, now, graphIds);
      }
    }
    return count;
  }

  private createAlertGroupRelationships(now: string, graphIds: Set<string>) {
    if (!this.tableExists('business_alert_group_members')) return 0;
    let count = 0;
    const rows = this.rows(`
      SELECT m.group_id as groupId, m.alert_id as alertId,
             g.group_key as groupKey, g.priority_score as priorityScore,
             g.confidence_score as confidenceScore, g.severity as groupSeverity
      FROM business_alert_group_members m
      JOIN business_alert_groups g ON g.id = m.group_id
      JOIN business_alerts a ON a.id = m.alert_id
      WHERE g.status <> 'expired' AND a.status <> 'expired'
    `);
    for (const row of rows) {
      const strength = clamp(safeNumber(row.priorityScore), 20, 100);
      count += this.upsertRelationship({
        sourceType: 'alert_group',
        sourceEntityId: String(row.groupId),
        targetType: 'alert',
        targetEntityId: String(row.alertId),
        relationshipType: 'supports',
        strengthScore: strength,
        confidenceScore: clamp(safeNumber(row.confidenceScore), 30, 100),
        explanation: 'Alert group contains this alert as supporting evidence.',
        evidence: { groupId: row.groupId, alertId: row.alertId, groupKey: row.groupKey }
      }, now, graphIds);
      count += this.upsertRelationship({
        sourceType: 'alert',
        sourceEntityId: String(row.alertId),
        targetType: 'alert_group',
        targetEntityId: String(row.groupId),
        relationshipType: 'escalates_to',
        strengthScore: strength,
        confidenceScore: clamp(safeNumber(row.confidenceScore), 30, 100),
        explanation: 'Alert escalates into this prioritized alert group.',
        evidence: { groupId: row.groupId, alertId: row.alertId, groupKey: row.groupKey }
      }, now, graphIds);
    }
    return count;
  }

  private createRootCauseRelationships(now: string, graphIds: Set<string>) {
    if (!this.tableExists('business_root_causes')) return 0;
    let count = 0;
    const rows = this.rows(`
      SELECT id, root_cause_type as rootCauseType, severity, confidence_score as confidenceScore,
             source_alert_group_id as sourceAlertGroupId, source_anomaly_id as sourceAnomalyId,
             source_recommendation_id as sourceRecommendationId
      FROM business_root_causes
      WHERE status <> 'expired'
    `);
    for (const row of rows) {
      const strength = riskScoreFromSeverity(row.severity);
      if (row.sourceAlertGroupId) {
        count += this.upsertRelationship({
          sourceType: 'root_cause',
          sourceEntityId: String(row.id),
          targetType: 'alert_group',
          targetEntityId: String(row.sourceAlertGroupId),
          relationshipType: 'explains',
          strengthScore: strength,
          confidenceScore: clamp(safeNumber(row.confidenceScore)),
          explanation: 'Root cause explains the alert group evidence.',
          evidence: { rootCauseId: row.id, rootCauseType: row.rootCauseType, sourceAlertGroupId: row.sourceAlertGroupId }
        }, now, graphIds);
      }
      if (row.sourceAnomalyId) {
        count += this.upsertRelationship({
          sourceType: 'root_cause',
          sourceEntityId: String(row.id),
          targetType: 'anomaly',
          targetEntityId: String(row.sourceAnomalyId),
          relationshipType: 'explains',
          strengthScore: strength,
          confidenceScore: clamp(safeNumber(row.confidenceScore)),
          explanation: 'Root cause explains the anomaly evidence.',
          evidence: { rootCauseId: row.id, rootCauseType: row.rootCauseType, sourceAnomalyId: row.sourceAnomalyId }
        }, now, graphIds);
      }
      if (row.sourceRecommendationId) {
        count += this.upsertRelationship({
          sourceType: 'root_cause',
          sourceEntityId: String(row.id),
          targetType: 'recommendation',
          targetEntityId: String(row.sourceRecommendationId),
          relationshipType: 'explains',
          strengthScore: strength,
          confidenceScore: clamp(safeNumber(row.confidenceScore)),
          explanation: 'Root cause explains the recommendation pressure.',
          evidence: { rootCauseId: row.id, rootCauseType: row.rootCauseType, sourceRecommendationId: row.sourceRecommendationId }
        }, now, graphIds);
      }
    }
    return count;
  }

  private createDecisionRelationships(now: string, graphIds: Set<string>) {
    if (!this.tableExists('business_decisions')) return 0;
    let count = 0;
    const rows = this.rows(`
      SELECT id, decision_type as decisionType, entity_type as entityType, entity_id as entityId,
             impact_score as impactScore, risk_score as riskScore, confidence_score as confidenceScore,
             source_root_cause_id as sourceRootCauseId,
             source_recommendation_id as sourceRecommendationId,
             source_alert_group_id as sourceAlertGroupId
      FROM business_decisions
      WHERE status <> 'expired'
    `);
    for (const row of rows) {
      const strength = clamp(safeNumber(row.impactScore), 20, 100);
      if (row.sourceRootCauseId) {
        count += this.linkDecisionSource(row, 'root_cause', String(row.sourceRootCauseId), strength, now, graphIds);
      }
      if (row.sourceRecommendationId) {
        count += this.linkDecisionSource(row, 'recommendation', String(row.sourceRecommendationId), strength, now, graphIds);
      }
      if (row.sourceAlertGroupId) {
        count += this.linkDecisionSource(row, 'alert_group', String(row.sourceAlertGroupId), strength, now, graphIds);
      }
      const targetType = normalizeBusinessEntityType(row.entityType);
      if (targetType && row.entityId) {
        count += this.upsertRelationship({
          sourceType: 'decision',
          sourceEntityId: String(row.id),
          targetType,
          targetEntityId: String(row.entityId),
          relationshipType: 'impacts',
          strengthScore: strength,
          confidenceScore: clamp(safeNumber(row.confidenceScore)),
          explanation: 'Decision impacts the referenced business entity.',
          evidence: { decisionId: row.id, decisionType: row.decisionType, entityType: row.entityType, entityId: row.entityId }
        }, now, graphIds);
      }
    }
    return count;
  }

  private linkDecisionSource(row: Record<string, unknown>, sourceType: BusinessGraphEntityType, sourceEntityId: string, strength: number, now: string, graphIds: Set<string>) {
    let count = 0;
    count += this.upsertRelationship({
      sourceType: 'decision',
      sourceEntityId: String(row.id),
      targetType: sourceType,
      targetEntityId: sourceEntityId,
      relationshipType: 'generated_by',
      strengthScore: strength,
      confidenceScore: clamp(safeNumber(row.confidenceScore)),
      explanation: 'Strategic decision is generated from this intelligence source.',
      evidence: { decisionId: row.id, decisionType: row.decisionType, sourceType, sourceEntityId }
    }, now, graphIds);
    count += this.upsertRelationship({
      sourceType,
      sourceEntityId,
      targetType: 'decision',
      targetEntityId: String(row.id),
      relationshipType: 'decided_by',
      strengthScore: strength,
      confidenceScore: clamp(safeNumber(row.confidenceScore)),
      explanation: 'Intelligence source leads to this strategic decision.',
      evidence: { decisionId: row.id, decisionType: row.decisionType, sourceType, sourceEntityId }
    }, now, graphIds);
    return count;
  }

  private createAssistantPlanRelationships(now: string, graphIds: Set<string>) {
    if (!this.tableExists('assistant_plans')) return 0;
    let count = 0;
    if (this.tableExists('business_decision_events')) {
      const rows = this.rows(`
        SELECT decision_id as decisionId, details_json as detailsJson
        FROM business_decision_events
        WHERE event_type = 'business_decision.converted_to_plan' AND decision_id IS NOT NULL
      `);
      for (const row of rows) {
        const details = parseRecord(row.detailsJson);
        const planId = String(details.planId ?? '');
        if (!planId) continue;
        count += this.upsertRelationship({
          sourceType: 'assistant_plan',
          sourceEntityId: planId,
          targetType: 'decision',
          targetEntityId: String(row.decisionId),
          relationshipType: 'generated_by',
          strengthScore: 85,
          confidenceScore: 95,
          explanation: 'Assistant plan was created from this strategic decision.',
          evidence: { decisionId: row.decisionId, planId, eventSource: 'business_decision_events' }
        }, now, graphIds);
        count += this.upsertRelationship({
          sourceType: 'decision',
          sourceEntityId: String(row.decisionId),
          targetType: 'assistant_plan',
          targetEntityId: planId,
          relationshipType: 'converted_to',
          strengthScore: 85,
          confidenceScore: 95,
          explanation: 'Strategic decision was converted to an assistant plan only.',
          evidence: { decisionId: row.decisionId, planId, eventSource: 'business_decision_events', noDraftApprovalExecution: true }
        }, now, graphIds);
      }
    }

    if (this.tableExists('business_recommendation_events')) {
      const rows = this.rows(`
        SELECT recommendation_id as recommendationId, details_json as detailsJson
        FROM business_recommendation_events
        WHERE event_type = 'converted_to_plan'
      `);
      for (const row of rows) {
        const details = parseRecord(row.detailsJson);
        const planId = String(details.planId ?? '');
        if (!planId) continue;
        count += this.upsertRelationship({
          sourceType: 'assistant_plan',
          sourceEntityId: planId,
          targetType: 'recommendation',
          targetEntityId: String(row.recommendationId),
          relationshipType: 'generated_by',
          strengthScore: 80,
          confidenceScore: 95,
          explanation: 'Assistant plan was created from this recommendation.',
          evidence: { recommendationId: row.recommendationId, planId, eventSource: 'business_recommendation_events' }
        }, now, graphIds);
        count += this.upsertRelationship({
          sourceType: 'recommendation',
          sourceEntityId: String(row.recommendationId),
          targetType: 'assistant_plan',
          targetEntityId: planId,
          relationshipType: 'converted_to',
          strengthScore: 80,
          confidenceScore: 95,
          explanation: 'Recommendation was converted to an assistant plan only.',
          evidence: { recommendationId: row.recommendationId, planId, eventSource: 'business_recommendation_events', noDraftApprovalExecution: true }
        }, now, graphIds);
      }
    }
    return count;
  }

  private createSupplierDependencyRelationships(now: string, graphIds: Set<string>) {
    if (!this.tableExists('business_root_causes')) return 0;
    let count = 0;
    const supplierCauses = this.rows(`
      SELECT id, root_cause_type as rootCauseType, evidence_json as evidenceJson,
             impact_json as impactJson, severity, confidence_score as confidenceScore
      FROM business_root_causes
      WHERE status = 'active' AND module IN ('supplier', 'suppliers') AND root_cause_type LIKE '%dependency%'
    `);
    for (const cause of supplierCauses) {
      const evidence = parseRecord(cause.evidenceJson);
      const supplierIds = this.extractSupplierIds(evidence, parseRecord(cause.impactJson));
      for (const supplierId of supplierIds) {
        count += this.upsertRelationship({
          sourceType: 'supplier',
          sourceEntityId: supplierId,
          targetType: 'root_cause',
          targetEntityId: String(cause.id),
          relationshipType: 'impacts',
          strengthScore: riskScoreFromSeverity(cause.severity),
          confidenceScore: clamp(safeNumber(cause.confidenceScore)),
          explanation: 'Supplier dependency is evidenced by this root cause.',
          evidence: { supplierId, rootCauseId: cause.id, rootCauseType: cause.rootCauseType }
        }, now, graphIds);
      }
    }
    return count;
  }

  private linkEntityExists(entityType: BusinessGraphEntityType, entityId: string, graphIds: Set<string>) {
    return graphIds.has(graphEntityId(entityType, entityId));
  }

  private upsertEntity(input: EntityInput, now: string, graphIds: Set<string>) {
    const entityId = String(input.entityId ?? '').trim();
    if (!entityId) return 0;
    const id = graphEntityId(input.entityType, entityId);
    db.prepare(`
      INSERT INTO business_graph_entities (
        id, entity_type, entity_id, title, summary, module,
        risk_level, score, metadata_json, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(entity_type, entity_id) DO UPDATE SET
        title = excluded.title,
        summary = excluded.summary,
        module = excluded.module,
        risk_level = excluded.risk_level,
        score = excluded.score,
        metadata_json = excluded.metadata_json,
        updated_at = excluded.updated_at
    `).run(
      id,
      input.entityType,
      entityId,
      input.title,
      input.summary,
      input.module,
      input.riskLevel ?? null,
      input.score ?? null,
      JSON.stringify(input.metadata ?? {}),
      now,
      now
    );
    graphIds.add(id);
    this.recordEvent('business_graph.entity_created', {
      graphEntityId: id,
      entityType: input.entityType,
      entityId,
      module: input.module
    });
    this.emitRuntimeEvent('business_graph.entity_created', input.riskLevel === 'critical' ? 'warning' : 'info', {
      graphEntityId: id,
      entityType: input.entityType,
      entityId,
      module: input.module
    }, id);
    return 1;
  }

  private upsertRelationship(input: RelationshipInput, now: string, graphIds: Set<string>) {
    const sourceEntityId = String(input.sourceEntityId ?? '').trim();
    const targetEntityId = String(input.targetEntityId ?? '').trim();
    if (!sourceEntityId || !targetEntityId) return 0;
    if (!this.linkEntityExists(input.sourceType, sourceEntityId, graphIds)) return 0;
    if (!this.linkEntityExists(input.targetType, targetEntityId, graphIds)) return 0;
    const sourceGraphId = graphEntityId(input.sourceType, sourceEntityId);
    const targetGraphId = graphEntityId(input.targetType, targetEntityId);
    const id = relationshipId(sourceGraphId, targetGraphId, input.relationshipType);
    db.prepare(`
      INSERT INTO business_graph_relationships (
        id, source_entity_graph_id, target_entity_graph_id,
        relationship_type, strength_score, confidence_score,
        explanation, evidence_json, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(source_entity_graph_id, target_entity_graph_id, relationship_type) DO UPDATE SET
        strength_score = excluded.strength_score,
        confidence_score = excluded.confidence_score,
        explanation = excluded.explanation,
        evidence_json = excluded.evidence_json,
        updated_at = excluded.updated_at
    `).run(
      id,
      sourceGraphId,
      targetGraphId,
      input.relationshipType,
      clamp(input.strengthScore),
      clamp(input.confidenceScore),
      input.explanation,
      JSON.stringify(input.evidence ?? {}),
      now,
      now
    );
    this.recordEvent('business_graph.relationship_created', {
      relationshipId: id,
      sourceGraphId,
      targetGraphId,
      relationshipType: input.relationshipType,
      strengthScore: clamp(input.strengthScore),
      confidenceScore: clamp(input.confidenceScore)
    });
    this.emitRuntimeEvent('business_graph.relationship_created', input.strengthScore >= 90 ? 'warning' : 'info', {
      relationshipId: id,
      sourceGraphId,
      targetGraphId,
      relationshipType: input.relationshipType
    }, id);
    return 1;
  }

  private buildDecisionBasedChains(chainType: 'risk' | 'decision', limit: number): BusinessGraphChain[] {
    if (!this.tableExists('business_decisions')) return [];
    const decisions = this.rows(`
      SELECT id, title, decision_type as decisionType, impact_score as impactScore, risk_score as riskScore,
             source_root_cause_id as sourceRootCauseId,
             source_recommendation_id as sourceRecommendationId,
             source_alert_group_id as sourceAlertGroupId
      FROM business_decisions
      WHERE status IN ('recommended', 'converted_to_plan', 'reviewed')
      ORDER BY impact_score DESC, risk_score DESC, updated_at DESC
      LIMIT ?
    `, limit * 4);
    const chains: BusinessGraphChain[] = [];
    for (const decision of decisions) {
      const entityIds = new Set<string>();
      const relationshipIds = new Set<string>();
      const entities: BusinessGraphEntityRecord[] = [];
      const relationships: BusinessGraphRelationshipRecord[] = [];

      const addEntity = (entity: BusinessGraphEntityRecord | null) => {
        if (!entity || entityIds.has(entity.id)) return;
        entityIds.add(entity.id);
        entities.push(entity);
      };
      const addRelationship = (relationship: BusinessGraphRelationshipRecord | null) => {
        if (!relationship || relationshipIds.has(relationship.id)) return;
        relationshipIds.add(relationship.id);
        relationships.push(relationship);
        addEntity(relationship.source ?? null);
        addEntity(relationship.target ?? null);
      };

      const decisionEntity = this.findGraphEntity('decision', String(decision.id));
      addEntity(decisionEntity);

      let sourceEntity: BusinessGraphEntityRecord | null = null;
      if (decision.sourceRootCauseId) sourceEntity = this.findGraphEntity('root_cause', String(decision.sourceRootCauseId));
      if (!sourceEntity && decision.sourceAlertGroupId) sourceEntity = this.findGraphEntity('alert_group', String(decision.sourceAlertGroupId));
      if (!sourceEntity && decision.sourceRecommendationId) sourceEntity = this.findGraphEntity('recommendation', String(decision.sourceRecommendationId));
      addEntity(sourceEntity);

      if (decisionEntity && sourceEntity) {
        for (const rel of this.listRelationshipsBetween(decisionEntity.id, sourceEntity.id)) addRelationship(rel);
        for (const rel of this.listRelationshipsBetween(sourceEntity.id, decisionEntity.id)) addRelationship(rel);
      }

      if (sourceEntity?.entityType === 'root_cause') {
        const linked = this.listRelationshipsForGraphId(sourceEntity.id, 20)
          .filter((rel) => ['explains', 'decided_by'].includes(String(rel.relationshipType)));
        for (const rel of linked) addRelationship(rel);
      }

      const groupEntity = entities.find((entity) => entity.entityType === 'alert_group')
        ?? (decision.sourceAlertGroupId ? this.findGraphEntity('alert_group', String(decision.sourceAlertGroupId)) : null);
      addEntity(groupEntity);
      if (groupEntity) {
        const groupRels = this.listRelationshipsForGraphId(groupEntity.id, 50)
          .filter((rel) => rel.relationshipType === 'supports' || rel.relationshipType === 'escalates_to')
          .slice(0, 10);
        for (const rel of groupRels) addRelationship(rel);
      }

      const alerts = entities.filter((entity) => entity.entityType === 'alert').slice(0, 5);
      for (const alert of alerts) {
        const alertRels = this.listRelationshipsForGraphId(alert.id, 20)
          .filter((rel) => ['generated_by', 'generates', 'impacts'].includes(String(rel.relationshipType)));
        for (const rel of alertRels) addRelationship(rel);
      }

      const forecasts = entities.filter((entity) => entity.entityType === 'forecast').slice(0, 5);
      for (const forecast of forecasts) {
        const forecastRels = this.listRelationshipsForGraphId(forecast.id, 10)
          .filter((rel) => ['generated_by', 'generates'].includes(String(rel.relationshipType)));
        for (const rel of forecastRels) addRelationship(rel);
      }

      const score = clamp(Math.max(safeNumber(decision.impactScore), safeNumber(decision.riskScore), ...entities.map((entity) => safeNumber(entity.score))));
      if (!entities.length) continue;
      chains.push({
        chainId: `${chainType}:${decision.id}`,
        chainType,
        score,
        summary: chainType === 'risk'
          ? this.summarizeRiskChain(entities, decision)
          : this.summarizeDecisionChain(entities, decision),
        entities: chainType === 'risk' ? this.orderRiskChainEntities(entities) : this.orderDecisionChainEntities(entities),
        relationships
      });
    }
    return chains.sort((a, b) => b.score - a.score).slice(0, limit);
  }

  private summarizeRiskChain(entities: BusinessGraphEntityRecord[], decision: Record<string, unknown>) {
    const product = entities.find((entity) => entity.entityType === 'product');
    const supplier = entities.find((entity) => entity.entityType === 'supplier');
    const root = entities.find((entity) => entity.entityType === 'root_cause');
    const group = entities.find((entity) => entity.entityType === 'alert_group');
    const subject = product?.title ?? supplier?.title ?? root?.title ?? group?.title ?? String(decision.title ?? 'risk chain');
    return `${subject} -> ${root?.title ?? group?.title ?? 'intelligence source'} -> ${decision.title ?? 'decision'}`;
  }

  private summarizeDecisionChain(entities: BusinessGraphEntityRecord[], decision: Record<string, unknown>) {
    const root = entities.find((entity) => entity.entityType === 'root_cause');
    const group = entities.find((entity) => entity.entityType === 'alert_group');
    const product = entities.find((entity) => entity.entityType === 'product');
    const supplier = entities.find((entity) => entity.entityType === 'supplier');
    const target = product?.title ?? supplier?.title ?? group?.title ?? root?.title ?? 'source evidence';
    return `${decision.title ?? 'Decision'} <- ${root?.title ?? group?.title ?? target}`;
  }

  private orderRiskChainEntities(entities: BusinessGraphEntityRecord[]) {
    const order: BusinessGraphEntityType[] = ['product', 'supplier', 'customer', 'staff', 'forecast', 'alert', 'alert_group', 'root_cause', 'recommendation', 'decision', 'assistant_plan'];
    return [...entities].sort((a, b) => order.indexOf(a.entityType) - order.indexOf(b.entityType));
  }

  private orderDecisionChainEntities(entities: BusinessGraphEntityRecord[]) {
    const order: BusinessGraphEntityType[] = ['decision', 'assistant_plan', 'root_cause', 'alert_group', 'alert', 'anomaly', 'recommendation', 'forecast', 'product', 'supplier', 'customer', 'staff'];
    return [...entities].sort((a, b) => order.indexOf(a.entityType) - order.indexOf(b.entityType));
  }

  private listRelationshipsForGraphId(graphId: string, limit = 50): BusinessGraphRelationshipRecord[] {
    const rows = this.rows(`
      SELECT r.*,
             s.entity_type as sourceEntityType, s.entity_id as sourceEntityId, s.title as sourceTitle,
             s.summary as sourceSummary, s.module as sourceModule, s.risk_level as sourceRiskLevel,
             s.score as sourceScore, s.metadata_json as sourceMetadataJson,
             s.created_at as sourceCreatedAt, s.updated_at as sourceUpdatedAt,
             t.entity_type as targetEntityType, t.entity_id as targetEntityId, t.title as targetTitle,
             t.summary as targetSummary, t.module as targetModule, t.risk_level as targetRiskLevel,
             t.score as targetScore, t.metadata_json as targetMetadataJson,
             t.created_at as targetCreatedAt, t.updated_at as targetUpdatedAt
      FROM business_graph_relationships r
      JOIN business_graph_entities s ON s.id = r.source_entity_graph_id
      JOIN business_graph_entities t ON t.id = r.target_entity_graph_id
      WHERE r.source_entity_graph_id = ? OR r.target_entity_graph_id = ?
      ORDER BY r.strength_score DESC, r.updated_at DESC
      LIMIT ?
    `, graphId, graphId, normalizeLimit(limit, 50, 200));
    return rows.map((row) => this.mapRelationshipJoinedRow(row));
  }

  private listRelationshipsBetween(sourceGraphId: string, targetGraphId: string): BusinessGraphRelationshipRecord[] {
    const rows = this.rows(`
      SELECT r.*,
             s.entity_type as sourceEntityType, s.entity_id as sourceEntityId, s.title as sourceTitle,
             s.summary as sourceSummary, s.module as sourceModule, s.risk_level as sourceRiskLevel,
             s.score as sourceScore, s.metadata_json as sourceMetadataJson,
             s.created_at as sourceCreatedAt, s.updated_at as sourceUpdatedAt,
             t.entity_type as targetEntityType, t.entity_id as targetEntityId, t.title as targetTitle,
             t.summary as targetSummary, t.module as targetModule, t.risk_level as targetRiskLevel,
             t.score as targetScore, t.metadata_json as targetMetadataJson,
             t.created_at as targetCreatedAt, t.updated_at as targetUpdatedAt
      FROM business_graph_relationships r
      JOIN business_graph_entities s ON s.id = r.source_entity_graph_id
      JOIN business_graph_entities t ON t.id = r.target_entity_graph_id
      WHERE r.source_entity_graph_id = ? AND r.target_entity_graph_id = ?
      ORDER BY r.strength_score DESC
    `, sourceGraphId, targetGraphId);
    return rows.map((row) => this.mapRelationshipJoinedRow(row));
  }

  private findGraphEntity(entityType: BusinessGraphEntityType, entityIdOrPrefix: string): BusinessGraphEntityRecord | null {
    const id = String(entityIdOrPrefix ?? '').trim();
    if (!id) return null;
    const exact = db.prepare(`
      SELECT *
      FROM business_graph_entities
      WHERE entity_type = ? AND entity_id = ?
      LIMIT 1
    `).get(entityType, id) as Record<string, unknown> | undefined;
    if (exact) return this.mapEntityRow(exact);
    const rows = db.prepare(`
      SELECT *
      FROM business_graph_entities
      WHERE entity_type = ? AND entity_id LIKE ?
      ORDER BY updated_at DESC
      LIMIT 2
    `).all(entityType, `${id}%`) as Array<Record<string, unknown>>;
    if (!rows.length) return null;
    if (rows.length > 1) throw new Error(`${entityType} id prefix is ambiguous`);
    return this.mapEntityRow(rows[0]);
  }

  private normalizeGraphEntityType(value: unknown): BusinessGraphEntityType | null {
    const type = String(value ?? '').trim() as BusinessGraphEntityType;
    return GRAPH_ENTITY_TYPES.includes(type) ? type : null;
  }

  private forecastReferenceFromMetadata(value: Record<string, unknown>): string | null {
    const productId = value.productId ?? value.product_id;
    if (productId) return `product:${productId}`;
    const supplierId = value.supplierId ?? value.supplier_id;
    if (supplierId) return `supplier:${supplierId}`;
    const customerId = value.customerId ?? value.customer_id;
    if (customerId) return `customer:${customerId}`;
    const staffId = value.staffId ?? value.staff_id;
    if (staffId) return `staff:${staffId}`;
    return null;
  }

  private recommendationReferenceFromMetadata(value: Record<string, unknown>): string | null {
    const id = value.recommendationId ?? value.recommendation_id ?? value.id;
    return id ? String(id) : null;
  }

  private extractSupplierIds(...records: Record<string, unknown>[]) {
    const ids = new Set<string>();
    const visit = (value: unknown) => {
      if (!value) return;
      if (typeof value === 'string') {
        if (/^[0-9a-fA-F-]{8,}$/.test(value)) ids.add(value);
        return;
      }
      if (Array.isArray(value)) {
        for (const item of value) visit(item);
        return;
      }
      if (typeof value === 'object') {
        const record = value as Record<string, unknown>;
        for (const key of Object.keys(record)) {
          if (key.toLowerCase().includes('supplier') && record[key]) visit(record[key]);
        }
      }
    };
    for (const record of records) visit(record);
    return [...ids].filter((id) => this.linkEntityExists('supplier', id, new Set(this.rows(`SELECT id FROM business_graph_entities WHERE entity_type = 'supplier'`).map((row) => String(row.id)))));
  }

  private mapEntityRow(row: Record<string, unknown>): BusinessGraphEntityRecord {
    return {
      id: String(row.id),
      entityType: String(row.entity_type ?? row.entityType) as BusinessGraphEntityType,
      entityId: String(row.entity_id ?? row.entityId),
      title: String(row.title ?? ''),
      summary: String(row.summary ?? ''),
      module: String(row.module ?? 'runtime'),
      riskLevel: row.risk_level === null || row.riskLevel === null || row.risk_level === undefined && row.riskLevel === undefined ? null : String(row.risk_level ?? row.riskLevel),
      score: row.score === null || row.score === undefined ? null : safeNumber(row.score),
      metadata: parseRecord(row.metadata_json ?? row.metadataJson),
      createdAt: String(row.created_at ?? row.createdAt),
      updatedAt: String(row.updated_at ?? row.updatedAt)
    };
  }

  private mapRelationshipJoinedRow(row: Record<string, unknown>): BusinessGraphRelationshipRecord {
    return {
      id: String(row.id),
      sourceEntityGraphId: String(row.source_entity_graph_id ?? row.sourceEntityGraphId),
      targetEntityGraphId: String(row.target_entity_graph_id ?? row.targetEntityGraphId),
      relationshipType: String(row.relationship_type ?? row.relationshipType),
      strengthScore: safeNumber(row.strength_score ?? row.strengthScore),
      confidenceScore: safeNumber(row.confidence_score ?? row.confidenceScore),
      explanation: String(row.explanation ?? ''),
      evidence: parseRecord(row.evidence_json ?? row.evidenceJson),
      createdAt: String(row.created_at ?? row.createdAt),
      updatedAt: String(row.updated_at ?? row.updatedAt),
      source: this.mapPrefixedEntity(row, 'source'),
      target: this.mapPrefixedEntity(row, 'target')
    };
  }

  private mapPrefixedEntity(row: Record<string, unknown>, prefix: 'source' | 'target'): BusinessGraphEntityRecord | undefined {
    const capital = prefix === 'source' ? 'source' : 'target';
    const idKey = `${capital}EntityType`;
    if (!row[idKey]) return undefined;
    return {
      id: String(row[`${prefix}_entity_graph_id`] ?? row[`${capital}GraphId`] ?? graphEntityId(String(row[idKey]) as BusinessGraphEntityType, String(row[`${capital}EntityId`]))),
      entityType: String(row[idKey]) as BusinessGraphEntityType,
      entityId: String(row[`${capital}EntityId`]),
      title: String(row[`${capital}Title`] ?? ''),
      summary: String(row[`${capital}Summary`] ?? ''),
      module: String(row[`${capital}Module`] ?? 'runtime'),
      riskLevel: row[`${capital}RiskLevel`] === null || row[`${capital}RiskLevel`] === undefined ? null : String(row[`${capital}RiskLevel`]),
      score: row[`${capital}Score`] === null || row[`${capital}Score`] === undefined ? null : safeNumber(row[`${capital}Score`]),
      metadata: parseRecord(row[`${capital}MetadataJson`]),
      createdAt: String(row[`${capital}CreatedAt`] ?? ''),
      updatedAt: String(row[`${capital}UpdatedAt`] ?? '')
    };
  }

  private recordSnapshot(snapshotType: string, summary: Record<string, unknown>) {
    if (!this.tableExists('business_graph_snapshots')) return { id: null as string | null, createdAt: null as string | null };
    const id = crypto.randomUUID();
    const createdAt = new Date().toISOString();
    db.prepare(`
      INSERT INTO business_graph_snapshots (id, snapshot_type, summary_json, created_at)
      VALUES (?, ?, ?, ?)
    `).run(id, snapshotType, JSON.stringify(summary), createdAt);
    return { id, createdAt };
  }

  private recordEvent(eventType: string, payload: Record<string, unknown>) {
    if (!this.tableExists('business_graph_events')) return;
    db.prepare(`
      INSERT INTO business_graph_events (id, event_type, payload_json, created_at)
      VALUES (?, ?, ?, ?)
    `).run(crypto.randomUUID(), eventType, JSON.stringify(payload), new Date().toISOString());
  }

  private emitRuntimeEvent(type: string, severity: string, payload: Record<string, unknown>, aggregateId?: string | null) {
    this.runtimeEventService.emitEvent({
      type,
      payload,
      sourceModule: 'business.graph',
      aggregateType: 'business_graph',
      aggregateId: aggregateId ?? null,
      severity
    });
  }

  private countBy(table: string, column: string) {
    if (!this.tableExists(table)) return {};
    const rows = this.rows(`SELECT ${column} as key, COUNT(1) as value FROM ${table} GROUP BY ${column}`);
    return Object.fromEntries(rows.map((row) => [String(row.key), safeNumber(row.value)]));
  }

  private scalar(sql: string, ...params: unknown[]) {
    try {
      const row = db.prepare(sql).get(...(params as any[])) as { value?: unknown } | undefined;
      return safeNumber(row?.value);
    } catch {
      return 0;
    }
  }

  private stringValue(sql: string, ...params: unknown[]) {
    try {
      const row = db.prepare(sql).get(...(params as any[])) as { value?: unknown } | undefined;
      return row?.value === null || row?.value === undefined ? null : String(row.value);
    } catch {
      return null;
    }
  }

  private rows<T extends Record<string, unknown> = Record<string, unknown>>(sql: string, ...params: unknown[]) {
    try {
      return db.prepare(sql).all(...(params as any[])) as T[];
    } catch {
      return [];
    }
  }

  private tableExists(tableName: string) {
    try {
      const row = db.prepare(`SELECT name FROM sqlite_master WHERE type IN ('table','view') AND name = ? LIMIT 1`).get(tableName) as { name?: string } | undefined;
      return Boolean(row?.name);
    } catch {
      return false;
    }
  }
}

export function formatBusinessGraphChainForArabic(chain: BusinessGraphChain) {
  const entities = chain.entities.slice(0, 8).map((entity, index) => `${index + 1}. ${entity.entityType} ${entity.entityId.slice(0, 8)} | ${entity.title}`).join('\n');
  return [
    `${chain.chainType} chain | score ${Math.round(chain.score)}`,
    chain.summary,
    entities,
    'قراءة فقط: لا يتم تنفيذ أي إجراء تجاري.'
  ].join('\n');
}

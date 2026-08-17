import crypto from 'node:crypto';
import { db, withTransaction } from '../../db/database.js';
import type { RuntimeEventService } from '../runtime/runtime-event.service.js';
import type { BusinessAlertRecord, BusinessAlertSeverity, BusinessAlertStatus } from './business-alerting.service.js';

export type BusinessAlertGroupStatus = 'active' | 'acknowledged' | 'dismissed' | 'resolved' | 'expired';

export interface BusinessAlertGroupRecord {
  id: string;
  groupKey: string;
  groupType: string;
  module: string;
  severity: BusinessAlertSeverity;
  title: string;
  summary: string;
  alertCount: number;
  criticalCount: number;
  highCount: number;
  priorityScore: number;
  urgencyScore: number;
  impactScore: number;
  confidenceScore: number;
  representativeAlertId: string | null;
  recommendedAction: Record<string, unknown>;
  status: BusinessAlertGroupStatus;
  createdAt: string;
  updatedAt: string;
  expiresAt: string | null;
}

export interface BusinessAlertGroupFilters {
  status?: BusinessAlertGroupStatus | null;
  module?: string | null;
  groupType?: string | null;
  severity?: BusinessAlertSeverity | null;
  limit?: number;
  offset?: number;
}

export interface HiddenNoiseAlertRecord extends BusinessAlertRecord {
  groupId: string;
  groupKey: string;
  groupTitle: string;
  groupPriorityScore: number;
  individualPriorityScore: number;
}

export interface BusinessAlertPrioritySummary {
  updatedAt: string | null;
  totalActiveAlerts: number;
  activeGroupsCount: number;
  groupedAlertsCount: number;
  hiddenNoiseCount: number;
  criticalGroupsCount: number;
  highGroupsCount: number;
  topGroups: BusinessAlertGroupRecord[];
}

export interface BusinessAlertPriorityRebuildResult {
  totalActiveAlerts: number;
  groupsCount: number;
  groupedAlertsCount: number;
  hiddenNoiseCount: number;
  snapshotId: string | null;
  snapshotAt: string | null;
}

type AlertGroupBucket = {
  groupKey: string;
  groupType: string;
  module: string;
  alerts: BusinessAlertRecord[];
};

type GroupScores = {
  priorityScore: number;
  urgencyScore: number;
  impactScore: number;
  confidenceScore: number;
};

function normalizeLimit(value: unknown, fallback = 20, max = 100) {
  const numeric = Number(value ?? fallback);
  if (!Number.isFinite(numeric) || numeric <= 0) return fallback;
  return Math.min(Math.floor(numeric), max);
}

function clamp(value: number, min = 0, max = 100) {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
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

function addDaysIso(days: number) {
  const date = new Date();
  date.setDate(date.getDate() + Math.max(1, Math.ceil(days)));
  return date.toISOString();
}

function safeNumber(value: unknown, fallback = 0) {
  const numeric = Number(value ?? fallback);
  return Number.isFinite(numeric) ? numeric : fallback;
}

function normalizeScore(value: unknown) {
  const numeric = safeNumber(value, 0);
  return numeric <= 1 ? numeric * 100 : numeric;
}

function severityRank(severity: string) {
  switch (severity) {
    case 'critical':
      return 4;
    case 'high':
      return 3;
    case 'medium':
      return 2;
    default:
      return 1;
  }
}

function shortId(id: string | null | undefined) {
  return String(id ?? '').slice(0, 8);
}

export class BusinessAlertPrioritizationService {
  constructor(private readonly runtimeEventService: RuntimeEventService) {}

  rebuildAlertPriorities(): BusinessAlertPriorityRebuildResult {
    this.emitRuntimeEvent('alert_prioritization.rebuild_started', 'info', { scope: 'all' });
    this.recordEvent('alert_prioritization.rebuild_started', { scope: 'all' });
    try {
      const result = withTransaction(() => {
        const alerts = this.listActiveSourceAlerts();
        const buckets = this.groupAlerts(alerts);
        const now = new Date().toISOString();
        const touchedGroupIds: string[] = [];
        let groupedAlertsCount = 0;

        db.prepare(`DELETE FROM business_alert_group_members`).run();

        for (const bucket of buckets) {
          const group = this.upsertGroup(bucket, now);
          touchedGroupIds.push(group.id);
          groupedAlertsCount += bucket.alerts.length;
          for (const alert of bucket.alerts) {
            db.prepare(`
              INSERT OR IGNORE INTO business_alert_group_members (id, group_id, alert_id, created_at)
              VALUES (?, ?, ?, ?)
            `).run(crypto.randomUUID(), group.id, alert.id, now);
          }
        }

        if (touchedGroupIds.length > 0) {
          const placeholders = touchedGroupIds.map(() => '?').join(', ');
          db.prepare(`
            UPDATE business_alert_groups
            SET status = 'expired', updated_at = ?
            WHERE status = 'active' AND id NOT IN (${placeholders})
          `).run(now, ...touchedGroupIds);
        } else {
          db.prepare(`UPDATE business_alert_groups SET status = 'expired', updated_at = ? WHERE status = 'active'`).run(now);
        }

        const summary = this.getPrioritySummary();
        const snapshot = this.recordSnapshot('all', {
          totalActiveAlerts: alerts.length,
          groupsCount: summary.activeGroupsCount,
          groupedAlertsCount: summary.groupedAlertsCount,
          hiddenNoiseCount: summary.hiddenNoiseCount,
          criticalGroupsCount: summary.criticalGroupsCount,
          highGroupsCount: summary.highGroupsCount
        });

        return {
          totalActiveAlerts: alerts.length,
          groupsCount: summary.activeGroupsCount,
          groupedAlertsCount: summary.groupedAlertsCount,
          hiddenNoiseCount: summary.hiddenNoiseCount,
          snapshotId: snapshot.id,
          snapshotAt: snapshot.createdAt
        };
      });
      this.emitRuntimeEvent('alert_prioritization.rebuild_completed', 'info', result);
      this.recordEvent('alert_prioritization.rebuild_completed', result);
      return result;
    } catch (error) {
      const payload = {
        scope: 'all',
        error: error instanceof Error ? error.message : String(error)
      };
      this.emitRuntimeEvent('alert_prioritization.rebuild_failed', 'warning', payload);
      this.recordEvent('alert_prioritization.rebuild_failed', payload);
      throw error;
    }
  }

  getPrioritySummary(): BusinessAlertPrioritySummary {
    return {
      updatedAt: this.stringValue(`SELECT MAX(updated_at) as value FROM business_alert_groups`),
      totalActiveAlerts: this.scalar(`SELECT COUNT(1) as value FROM business_alerts WHERE status = 'active'`),
      activeGroupsCount: this.scalar(`SELECT COUNT(1) as value FROM business_alert_groups WHERE status = 'active'`),
      groupedAlertsCount: this.scalar(`
        SELECT COUNT(DISTINCT m.alert_id) as value
        FROM business_alert_group_members m
        JOIN business_alert_groups g ON g.id = m.group_id
        JOIN business_alerts a ON a.id = m.alert_id
        WHERE g.status = 'active' AND a.status = 'active'
      `),
      hiddenNoiseCount: this.listHiddenNoiseAlerts({ limit: 1000 }).length,
      criticalGroupsCount: this.scalar(`SELECT COUNT(1) as value FROM business_alert_groups WHERE status = 'active' AND severity = 'critical'`),
      highGroupsCount: this.scalar(`SELECT COUNT(1) as value FROM business_alert_groups WHERE status = 'active' AND severity = 'high'`),
      topGroups: this.listTopAlertGroups(5)
    };
  }

  listAlertGroups(filters: BusinessAlertGroupFilters = {}): BusinessAlertGroupRecord[] {
    if (!this.tableExists('business_alert_groups')) return [];
    const clauses: string[] = [];
    const params: Array<string | number> = [];
    if (filters.status) {
      clauses.push('status = ?');
      params.push(filters.status);
    }
    if (filters.module) {
      clauses.push('module = ?');
      params.push(filters.module);
    }
    if (filters.groupType) {
      clauses.push('group_type = ?');
      params.push(filters.groupType);
    }
    if (filters.severity) {
      clauses.push('severity = ?');
      params.push(filters.severity);
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const limit = normalizeLimit(filters.limit, 20);
    const offset = Math.max(0, Number(filters.offset ?? 0));
    const rows = db.prepare(`
      SELECT ${this.groupColumns()}
      FROM business_alert_groups
      ${where}
      ORDER BY priority_score DESC, urgency_score DESC, updated_at DESC
      LIMIT ? OFFSET ?
    `).all(...params, limit, offset) as Array<Record<string, unknown>>;
    return rows.map((row) => this.mapGroupRow(row));
  }

  listTopAlertGroups(limit = 5) {
    return this.listAlertGroups({ status: 'active', limit });
  }

  listCriticalAlertGroups() {
    return this.listAlertGroups({ status: 'active', severity: 'critical', limit: 20 });
  }

  listInventoryAlertGroups() {
    return this.listAlertGroups({ status: 'active', module: 'inventory', limit: 20 });
  }

  listHiddenNoiseAlerts(input: { limit?: number; offset?: number } = {}): HiddenNoiseAlertRecord[] {
    if (!this.tableExists('business_alert_group_members')) return [];
    const rows = db.prepare(`
      SELECT ${this.alertColumns('a')},
             g.id as groupId,
             g.group_key as groupKey,
             g.title as groupTitle,
             g.priority_score as groupPriorityScore
      FROM business_alert_group_members m
      JOIN business_alerts a ON a.id = m.alert_id
      JOIN business_alert_groups g ON g.id = m.group_id
      WHERE a.status = 'active'
        AND g.status = 'active'
        AND g.representative_alert_id IS NOT NULL
        AND a.id <> g.representative_alert_id
      ORDER BY g.priority_score DESC, a.updated_at DESC
      LIMIT ? OFFSET ?
    `).all(normalizeLimit(input.limit, 20, 1000), Math.max(0, Number(input.offset ?? 0))) as Array<Record<string, unknown>>;

    return rows
      .map((row) => {
        const alert = this.mapAlertRow(row);
        return {
          ...alert,
          groupId: String(row.groupId),
          groupKey: String(row.groupKey),
          groupTitle: String(row.groupTitle),
          groupPriorityScore: safeNumber(row.groupPriorityScore, 0),
          individualPriorityScore: this.calculateIndividualPriority(alert)
        };
      })
      .filter((row) => row.groupPriorityScore >= row.individualPriorityScore);
  }

  acknowledgeGroup(groupId: string) {
    return this.transitionGroup(groupId, 'acknowledged', 'alert_prioritization.group_acknowledged');
  }

  dismissGroup(groupId: string) {
    return this.transitionGroup(groupId, 'dismissed', 'alert_prioritization.group_dismissed');
  }

  resolveGroup(groupId: string) {
    return this.transitionGroup(groupId, 'resolved', 'alert_prioritization.group_resolved');
  }

  getGroup(id: string): BusinessAlertGroupRecord | null {
    if (!this.tableExists('business_alert_groups')) return null;
    const row = db.prepare(`
      SELECT ${this.groupColumns()}
      FROM business_alert_groups
      WHERE id = ?
      LIMIT 1
    `).get(id) as Record<string, unknown> | undefined;
    return row ? this.mapGroupRow(row) : null;
  }

  findGroupByIdPrefix(prefix: string): BusinessAlertGroupRecord | null {
    if (!this.tableExists('business_alert_groups')) return null;
    const cleaned = String(prefix || '').trim();
    if (!cleaned) return null;
    const rows = db.prepare(`
      SELECT ${this.groupColumns()}
      FROM business_alert_groups
      WHERE id LIKE ?
      ORDER BY updated_at DESC
      LIMIT 2
    `).all(`${cleaned}%`) as Array<Record<string, unknown>>;
    if (rows.length === 0) return null;
    if (rows.length > 1) throw new Error('Alert group ID prefix is ambiguous');
    return this.mapGroupRow(rows[0]);
  }

  listGroupMembers(groupId: string, limit = 20): BusinessAlertRecord[] {
    const group = this.findGroupByIdPrefix(groupId);
    if (!group) return [];
    const rows = db.prepare(`
      SELECT ${this.alertColumns('a')}
      FROM business_alert_group_members m
      JOIN business_alerts a ON a.id = m.alert_id
      WHERE m.group_id = ?
      ORDER BY CASE a.severity WHEN 'critical' THEN 4 WHEN 'high' THEN 3 WHEN 'medium' THEN 2 ELSE 1 END DESC,
               a.updated_at DESC
      LIMIT ?
    `).all(group.id, normalizeLimit(limit, 20)) as Array<Record<string, unknown>>;
    return rows.map((row) => this.mapAlertRow(row));
  }

  private upsertGroup(bucket: AlertGroupBucket, now: string): BusinessAlertGroupRecord {
    const existing = this.getGroupByKey(bucket.groupKey);
    const scores = this.calculateGroupScores(bucket);
    const severity = this.groupSeverity(bucket.alerts);
    const representative = this.pickRepresentativeAlert(bucket.alerts);
    const criticalCount = bucket.alerts.filter((alert) => alert.severity === 'critical').length;
    const highCount = bucket.alerts.filter((alert) => alert.severity === 'high').length;
    const title = this.groupTitle(bucket);
    const summary = this.groupSummary(bucket, criticalCount, highCount);
    const recommendedAction = this.groupRecommendedAction(bucket);
    const expiresAt = this.groupExpiresAt(bucket);

    if (existing) {
      db.prepare(`
        UPDATE business_alert_groups
        SET group_type = ?, module = ?, severity = ?, title = ?, summary = ?,
            alert_count = ?, critical_count = ?, high_count = ?,
            priority_score = ?, urgency_score = ?, impact_score = ?, confidence_score = ?,
            representative_alert_id = ?, recommended_action_json = ?, updated_at = ?, expires_at = ?
        WHERE id = ?
      `).run(
        bucket.groupType,
        bucket.module,
        severity,
        title,
        summary,
        bucket.alerts.length,
        criticalCount,
        highCount,
        scores.priorityScore,
        scores.urgencyScore,
        scores.impactScore,
        scores.confidenceScore,
        representative?.id ?? null,
        JSON.stringify(recommendedAction),
        now,
        expiresAt,
        existing.id
      );
      const updated = this.getGroup(existing.id);
      if (!updated) throw new Error(`Alert group could not be loaded after update: ${existing.id}`);
      return updated;
    }

    const id = crypto.randomUUID();
    db.prepare(`
      INSERT INTO business_alert_groups (
        id, group_key, group_type, module, severity, title, summary,
        alert_count, critical_count, high_count,
        priority_score, urgency_score, impact_score, confidence_score,
        representative_alert_id, recommended_action_json,
        status, created_at, updated_at, expires_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)
    `).run(
      id,
      bucket.groupKey,
      bucket.groupType,
      bucket.module,
      severity,
      title,
      summary,
      bucket.alerts.length,
      criticalCount,
      highCount,
      scores.priorityScore,
      scores.urgencyScore,
      scores.impactScore,
      scores.confidenceScore,
      representative?.id ?? null,
      JSON.stringify(recommendedAction),
      now,
      now,
      expiresAt
    );
    const payload = {
      groupId: id,
      groupKey: bucket.groupKey,
      groupType: bucket.groupType,
      alertCount: bucket.alerts.length,
      priorityScore: scores.priorityScore
    };
    this.recordEvent('alert_prioritization.group_created', payload);
    this.emitRuntimeEvent('alert_prioritization.group_created', severity === 'critical' ? 'warning' : 'info', payload, id);
    const created = this.getGroup(id);
    if (!created) throw new Error(`Alert group could not be loaded after creation: ${id}`);
    return created;
  }

  private groupAlerts(alerts: BusinessAlertRecord[]): AlertGroupBucket[] {
    const buckets = new Map<string, AlertGroupBucket>();
    for (const alert of alerts) {
      const descriptor = this.groupDescriptor(alert);
      const existing = buckets.get(descriptor.groupKey);
      if (existing) {
        existing.alerts.push(alert);
      } else {
        buckets.set(descriptor.groupKey, {
          ...descriptor,
          alerts: [alert]
        });
      }
    }
    return Array.from(buckets.values()).sort((a, b) => b.alerts.length - a.alerts.length);
  }

  private groupDescriptor(alert: BusinessAlertRecord): Omit<AlertGroupBucket, 'alerts'> {
    const alertType = alert.alertType.toLowerCase();
    const triggerRule = alert.triggerRule.toLowerCase();
    const moduleName = alert.module || 'runtime';
    const sourceType = alert.sourceType.toLowerCase();

    if (moduleName === 'inventory' && (alertType.includes('stockout') || triggerRule.includes('stockout'))) {
      return { groupKey: 'inventory.stockout_pressure', groupType: 'inventory_stockout', module: 'inventory' };
    }
    if (alertType.includes('dead_stock') || triggerRule.includes('dead_stock')) {
      return { groupKey: 'inventory.dead_stock_pressure', groupType: 'inventory_dead_stock', module: moduleName === 'products' ? 'products' : 'inventory' };
    }
    if (sourceType === 'company_brain') {
      return { groupKey: 'company_brain.health', groupType: 'company_brain', module: 'runtime' };
    }
    if (moduleName === 'supplier' || moduleName === 'suppliers' || alert.entityType === 'supplier') {
      const supplierKey = alert.entityId || alert.sourceId || moduleName;
      return { groupKey: `supplier.${supplierKey}`, groupType: 'supplier', module: 'supplier' };
    }
    if (alertType.startsWith('anomaly_')) {
      const anomalyType = alertType.replace(/^anomaly_/, '') || 'business';
      return { groupKey: `anomaly.${anomalyType}`, groupType: 'anomaly', module: moduleName };
    }
    if (alertType.includes('recommendation_')) {
      const recommendationType = alertType
        .replace(/^critical_recommendation_/, '')
        .replace(/^high_urgency_recommendation_/, '') || 'review';
      return { groupKey: `recommendation.${recommendationType}`, groupType: 'recommendation', module: moduleName };
    }
    if (sourceType === 'runtime_health' || moduleName === 'runtime') {
      return { groupKey: 'runtime.health', groupType: 'runtime', module: 'runtime' };
    }
    return { groupKey: `single.${alert.id}`, groupType: 'single', module: moduleName };
  }

  private calculateGroupScores(bucket: AlertGroupBucket): GroupScores {
    const criticalCount = bucket.alerts.filter((alert) => alert.severity === 'critical').length;
    const highCount = bucket.alerts.filter((alert) => alert.severity === 'high').length;
    const mediumCount = bucket.alerts.filter((alert) => alert.severity === 'medium').length;
    const base = criticalCount > 0 ? 40 : highCount > 0 ? 25 : mediumCount > 0 ? 10 : 5;
    const volume = Math.min(bucket.alerts.length * 2, 20);
    const sourceImpact = bucket.alerts.some((alert) => alert.sourceType === 'company_brain' || alert.module === 'inventory') ? 20 : 0;
    const stockoutImpact = bucket.alerts.some((alert) => safeNumber(alert.triggerValue.stockoutProbability, 0) >= 1) ? 20 : 0;
    const estimatedValueImpact = Math.min(Math.max(...bucket.alerts.map((alert) => safeNumber((alert.triggerValue as any).estimatedValue ?? (alert.recommendedAction as any).estimatedValue, 0)), 0) / 1000, 15);
    const impactScore = clamp(sourceImpact + stockoutImpact + estimatedValueImpact);
    const urgencyScore = this.calculateUrgencyScore(bucket.alerts);
    const confidenceScore = this.calculateConfidenceScore(bucket.alerts);
    const priorityScore = clamp(base + volume + impactScore + Math.min(urgencyScore, 20));
    return {
      priorityScore,
      urgencyScore,
      impactScore,
      confidenceScore
    };
  }

  private calculateUrgencyScore(alerts: BusinessAlertRecord[]) {
    let score = 0;
    for (const alert of alerts) {
      const stockoutNow = safeNumber(alert.triggerValue.stockoutProbability, 0) >= 1 || safeNumber(alert.triggerValue.stockQty, 1) <= 0;
      if (stockoutNow) score = Math.max(score, 100);
      if (alert.expiresAt) {
        const diffMs = new Date(alert.expiresAt).getTime() - Date.now();
        const diffDays = diffMs / (24 * 60 * 60 * 1000);
        if (Number.isFinite(diffDays)) {
          if (diffDays <= 2) score = Math.max(score, 90);
          else if (diffDays <= 7) score = Math.max(score, 70);
          else if (diffDays <= 14) score = Math.max(score, 50);
        }
      }
      if (alert.severity === 'critical') score = Math.max(score, 80);
      if (alert.severity === 'high') score = Math.max(score, 60);
    }
    return clamp(score);
  }

  private calculateConfidenceScore(alerts: BusinessAlertRecord[]) {
    const values = alerts
      .map((alert) => normalizeScore(
        alert.triggerValue.forecastConfidence ??
        alert.triggerValue.confidenceScore ??
        alert.triggerValue.confidence ??
        alert.recommendedAction.confidenceScore
      ))
      .filter((value) => value > 0);
    if (values.length === 0) return 70;
    return clamp(values.reduce((sum, value) => sum + value, 0) / values.length);
  }

  private calculateIndividualPriority(alert: BusinessAlertRecord) {
    const base = alert.severity === 'critical' ? 40 : alert.severity === 'high' ? 25 : alert.severity === 'medium' ? 10 : 5;
    const impact = (alert.sourceType === 'company_brain' || alert.module === 'inventory' ? 20 : 0) + (safeNumber(alert.triggerValue.stockoutProbability, 0) >= 1 ? 20 : 0);
    const urgency = safeNumber(alert.triggerValue.stockoutProbability, 0) >= 1 || safeNumber(alert.triggerValue.stockQty, 1) <= 0 ? 20 : alert.severity === 'critical' ? 18 : alert.severity === 'high' ? 12 : 5;
    return clamp(base + impact + urgency);
  }

  private groupSeverity(alerts: BusinessAlertRecord[]): BusinessAlertSeverity {
    const sorted = [...alerts].sort((a, b) => severityRank(b.severity) - severityRank(a.severity));
    return sorted[0]?.severity ?? 'low';
  }

  private pickRepresentativeAlert(alerts: BusinessAlertRecord[]) {
    return [...alerts].sort((a, b) => {
      const priorityDiff = this.calculateIndividualPriority(b) - this.calculateIndividualPriority(a);
      if (priorityDiff !== 0) return priorityDiff;
      const severityDiff = severityRank(b.severity) - severityRank(a.severity);
      if (severityDiff !== 0) return severityDiff;
      return String(b.updatedAt).localeCompare(String(a.updatedAt));
    })[0] ?? null;
  }

  private groupTitle(bucket: AlertGroupBucket) {
    if (bucket.groupKey === 'inventory.stockout_pressure') return 'ضغط نفاد المخزون';
    if (bucket.groupKey === 'inventory.dead_stock_pressure') return 'ضغط المخزون الراكد';
    if (bucket.groupKey === 'company_brain.health') return 'صحة الشركة والمخاطر التنفيذية';
    if (bucket.groupKey === 'runtime.health') return 'صحة النظام التشغيلية';
    if (bucket.groupType === 'anomaly') return `مجموعة حالات غير طبيعية: ${bucket.groupKey.replace('anomaly.', '')}`;
    if (bucket.groupType === 'recommendation') return `مجموعة توصيات: ${bucket.groupKey.replace('recommendation.', '')}`;
    if (bucket.groupType === 'supplier') return 'مخاطر وتوصيات الموردين';
    return bucket.alerts[0]?.title ?? 'تنبيه منفرد';
  }

  private groupSummary(bucket: AlertGroupBucket, criticalCount: number, highCount: number) {
    const sample = bucket.alerts.slice(0, 3).map((alert) => alert.title).join(' | ');
    return `تم تجميع ${bucket.alerts.length} تنبيه. حرجة: ${criticalCount}. عالية: ${highCount}. أمثلة: ${sample}. لا يتم تنفيذ أي إجراء تلقائي.`;
  }

  private groupRecommendedAction(bucket: AlertGroupBucket): Record<string, unknown> {
    if (bucket.groupKey === 'inventory.stockout_pressure') {
      return { action: 'review_restock_recommendations', open: 'recommendation_center', create_purchase_plan_allowed: true, noBusinessExecution: true };
    }
    if (bucket.groupKey === 'inventory.dead_stock_pressure') {
      return { action: 'review_dead_stock', consider_discount_campaign: true, noCampaignCreation: true, noBusinessExecution: true };
    }
    if (bucket.groupKey === 'company_brain.health') {
      return { action: 'open_company_brain', review_top_risks: true, noBusinessExecution: true };
    }
    if (bucket.groupType === 'supplier') {
      return { action: 'review_supplier_dependency', noPurchaseCreation: true, noBusinessExecution: true };
    }
    if (bucket.groupType === 'runtime') {
      return { action: 'check_runtime_health', noBusinessExecution: true };
    }
    if (bucket.groupType === 'recommendation') {
      return { action: 'review_recommendation_group', noBusinessExecution: true };
    }
    if (bucket.groupType === 'anomaly') {
      return { action: 'review_anomaly_group', noBusinessExecution: true };
    }
    return { action: 'review_alert', noBusinessExecution: true };
  }

  private groupExpiresAt(bucket: AlertGroupBucket) {
    const timestamps = bucket.alerts
      .map((alert) => alert.expiresAt ? new Date(alert.expiresAt).getTime() : null)
      .filter((value): value is number => value !== null && Number.isFinite(value));
    if (timestamps.length === 0) return addDaysIso(14);
    return new Date(Math.min(...timestamps)).toISOString();
  }

  private getGroupByKey(groupKey: string) {
    const row = db.prepare(`
      SELECT ${this.groupColumns()}
      FROM business_alert_groups
      WHERE group_key = ?
      LIMIT 1
    `).get(groupKey) as Record<string, unknown> | undefined;
    return row ? this.mapGroupRow(row) : null;
  }

  private transitionGroup(groupId: string, status: BusinessAlertGroupStatus, runtimeEventType: string): BusinessAlertGroupRecord {
    const group = this.findGroupByIdPrefix(groupId);
    if (!group) throw new Error(`Alert group not found: ${groupId}`);
    if (group.status === status) return group;
    const now = new Date().toISOString();
    db.prepare(`UPDATE business_alert_groups SET status = ?, updated_at = ? WHERE id = ?`).run(status, now, group.id);
    const payload = { groupId: group.id, groupKey: group.groupKey, previousStatus: group.status, status };
    this.recordEvent(runtimeEventType, payload);
    this.emitRuntimeEvent(runtimeEventType, 'info', payload, group.id);
    const updated = this.getGroup(group.id);
    if (!updated) throw new Error(`Alert group could not be loaded after transition: ${group.id}`);
    return updated;
  }

  private listActiveSourceAlerts(): BusinessAlertRecord[] {
    if (!this.tableExists('business_alerts')) return [];
    const rows = db.prepare(`
      SELECT ${this.alertColumns('business_alerts')}
      FROM business_alerts
      WHERE status = 'active'
      ORDER BY CASE severity WHEN 'critical' THEN 4 WHEN 'high' THEN 3 WHEN 'medium' THEN 2 ELSE 1 END DESC,
               updated_at DESC
    `).all() as Array<Record<string, unknown>>;
    return rows.map((row) => this.mapAlertRow(row));
  }

  private groupColumns() {
    return `
      id,
      group_key as groupKey,
      group_type as groupType,
      module,
      severity,
      title,
      summary,
      alert_count as alertCount,
      critical_count as criticalCount,
      high_count as highCount,
      priority_score as priorityScore,
      urgency_score as urgencyScore,
      impact_score as impactScore,
      confidence_score as confidenceScore,
      representative_alert_id as representativeAlertId,
      recommended_action_json as recommendedActionJson,
      status,
      created_at as createdAt,
      updated_at as updatedAt,
      expires_at as expiresAt
    `;
  }

  private alertColumns(alias: string) {
    const prefix = alias ? `${alias}.` : '';
    return `
      ${prefix}id,
      ${prefix}alert_type as alertType,
      ${prefix}module,
      ${prefix}severity,
      ${prefix}title,
      ${prefix}summary,
      ${prefix}source_type as sourceType,
      ${prefix}source_id as sourceId,
      ${prefix}entity_type as entityType,
      ${prefix}entity_id as entityId,
      ${prefix}trigger_rule as triggerRule,
      ${prefix}trigger_value_json as triggerValueJson,
      ${prefix}recommended_action_json as recommendedActionJson,
      ${prefix}status,
      ${prefix}created_at as createdAt,
      ${prefix}updated_at as updatedAt,
      ${prefix}expires_at as expiresAt
    `;
  }

  private mapGroupRow(row: Record<string, unknown>): BusinessAlertGroupRecord {
    return {
      id: String(row.id),
      groupKey: String(row.groupKey),
      groupType: String(row.groupType),
      module: String(row.module),
      severity: String(row.severity) as BusinessAlertSeverity,
      title: String(row.title),
      summary: String(row.summary),
      alertCount: safeNumber(row.alertCount, 0),
      criticalCount: safeNumber(row.criticalCount, 0),
      highCount: safeNumber(row.highCount, 0),
      priorityScore: safeNumber(row.priorityScore, 0),
      urgencyScore: safeNumber(row.urgencyScore, 0),
      impactScore: safeNumber(row.impactScore, 0),
      confidenceScore: safeNumber(row.confidenceScore, 0),
      representativeAlertId: row.representativeAlertId === null || row.representativeAlertId === undefined ? null : String(row.representativeAlertId),
      recommendedAction: parseRecord(row.recommendedActionJson),
      status: String(row.status) as BusinessAlertGroupStatus,
      createdAt: String(row.createdAt),
      updatedAt: String(row.updatedAt),
      expiresAt: row.expiresAt === null || row.expiresAt === undefined ? null : String(row.expiresAt)
    };
  }

  private mapAlertRow(row: Record<string, unknown>): BusinessAlertRecord {
    return {
      id: String(row.id),
      alertType: String(row.alertType),
      module: String(row.module),
      severity: String(row.severity) as BusinessAlertSeverity,
      title: String(row.title),
      summary: String(row.summary),
      sourceType: String(row.sourceType),
      sourceId: row.sourceId === null || row.sourceId === undefined ? null : String(row.sourceId),
      entityType: row.entityType === null || row.entityType === undefined ? null : String(row.entityType),
      entityId: row.entityId === null || row.entityId === undefined ? null : String(row.entityId),
      triggerRule: String(row.triggerRule),
      triggerValue: parseRecord(row.triggerValueJson),
      recommendedAction: parseRecord(row.recommendedActionJson),
      status: String(row.status) as BusinessAlertStatus,
      createdAt: String(row.createdAt),
      updatedAt: String(row.updatedAt),
      expiresAt: row.expiresAt === null || row.expiresAt === undefined ? null : String(row.expiresAt)
    };
  }

  private recordSnapshot(snapshotType: string, summary: Record<string, unknown>) {
    if (!this.tableExists('business_alert_prioritization_snapshots')) return { id: null as string | null, createdAt: null as string | null };
    const id = crypto.randomUUID();
    const createdAt = new Date().toISOString();
    db.prepare(`
      INSERT INTO business_alert_prioritization_snapshots (id, snapshot_type, summary_json, created_at)
      VALUES (?, ?, ?, ?)
    `).run(id, snapshotType, JSON.stringify(summary), createdAt);
    return { id, createdAt };
  }

  private recordEvent(eventType: string, payload: Record<string, unknown>) {
    if (!this.tableExists('business_alert_prioritization_events')) return;
    db.prepare(`
      INSERT INTO business_alert_prioritization_events (id, event_type, payload_json, created_at)
      VALUES (?, ?, ?, ?)
    `).run(crypto.randomUUID(), eventType, JSON.stringify(payload), new Date().toISOString());
  }

  private emitRuntimeEvent(type: string, severity: string, payload: Record<string, unknown>, aggregateId?: string | null) {
    this.runtimeEventService.emitEvent({
      type,
      payload,
      sourceModule: 'business.alert_prioritization',
      aggregateType: 'business_alert_group',
      aggregateId: aggregateId ?? null,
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

  private scalar(sql: string) {
    try {
      const row = db.prepare(sql).get() as { value?: unknown } | undefined;
      return safeNumber(row?.value, 0);
    } catch {
      return 0;
    }
  }

  private stringValue(sql: string) {
    try {
      const row = db.prepare(sql).get() as { value?: unknown } | undefined;
      return row?.value === null || row?.value === undefined ? null : String(row.value);
    } catch {
      return null;
    }
  }
}

export function formatAlertGroupForArabic(group: BusinessAlertGroupRecord) {
  return `${shortId(group.id)} | ${group.groupKey} | ${group.severity} | score ${Math.round(group.priorityScore)} | ${group.alertCount} alerts | ${group.title}`;
}

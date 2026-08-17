import crypto from 'node:crypto';
import { db } from '../db/database.js';
import { IntelligenceRuntimeService, type SystemEvent } from './intelligence-runtime.service.js';

export type FraudEntityType = 'cashbox' | 'service_machine' | 'service_machine_reconciliation' | 'cashbox_transaction' | 'cashbox_reconciliation' | 'staff' | 'staff_attendance_session' | 'attendance_fraud' | 'staff_identity_card';
export type FraudSeverity = 'low' | 'medium' | 'high' | 'critical';
export type FraudEnforcementAction = 'allow' | 'review' | 'approval_required' | 'block';

const SEVERITY_SCORE: Record<FraudSeverity, number> = { low: 10, medium: 30, high: 60, critical: 100 };

function riskAction(score: number): FraudEnforcementAction {
  if (score >= 90) return 'block';
  if (score >= 60) return 'approval_required';
  if (score >= 30) return 'review';
  return 'allow';
}

function normalizeSeverity(value: unknown): FraudSeverity {
  const severity = String(value ?? 'low');
  return severity === 'critical' || severity === 'high' || severity === 'medium' || severity === 'low' ? severity : 'low';
}

const DAY_MS = 24 * 60 * 60 * 1000;

function nowIso() {
  return new Date().toISOString();
}

function safeNumber(value: unknown, fallback = 0) {
  const parsed = Number(value ?? fallback);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function sinceIso(days = 1) {
  return new Date(Date.now() - days * DAY_MS).toISOString();
}

export class FraudDetectionService {
  constructor(private readonly intelligenceRuntimeService = new IntelligenceRuntimeService()) {}

  private emitIntelligence(event: SystemEvent) {
    try {
      return this.intelligenceRuntimeService.emit(event);
    } catch {
      return null;
    }
  }

  flag(input: {
    entityType: FraudEntityType | string;
    entityId: string;
    ruleKey: string;
    severity: FraudSeverity;
    title: string;
    details?: string;
    metadata?: Record<string, unknown>;
    createdBy?: string | null;
    createdAt?: string;
  }) {
    const entityId = String(input.entityId ?? '').trim();
    const ruleKey = String(input.ruleKey ?? '').trim();
    if (!entityId || !ruleKey) return null;

    const existing = db.prepare(`
      SELECT id
      FROM fraud_flags
      WHERE entity_type = ? AND entity_id = ? AND rule_key = ? AND status = 'open'
      LIMIT 1
    `).get(String(input.entityType), entityId, ruleKey) as { id: string } | undefined;

    const createdAt = input.createdAt || nowIso();
    const severity = normalizeSeverity(input.severity);
    const riskScore = SEVERITY_SCORE[severity];
    const enforcementAction = riskAction(riskScore);
    const metadataJson = JSON.stringify({ ...(input.metadata ?? {}), riskScore, enforcementAction });
    this.emitIntelligence({
      type: `fraud.flag.${ruleKey}`,
      source: 'system',
      actorUserId: input.createdBy ?? null,
      entityType: String(input.entityType),
      entityId,
      amount: safeNumber((input.metadata as any)?.amount ?? (input.metadata as any)?.differenceAmount),
      occurredAt: createdAt,
      staffId: typeof input.metadata?.staffId === 'string' ? input.metadata.staffId : typeof input.metadata?.salesStaffId === 'string' ? input.metadata.salesStaffId : null,
      payload: { ruleKey, severity, title: input.title, details: input.details, ...(input.metadata ?? {}) }
    });
    if (existing) {
      db.prepare(`
        UPDATE fraud_flags
        SET severity = ?, title = ?, details = ?, metadata_json = ?, risk_score = ?, enforcement_action = ?, updated_at = ?
        WHERE id = ?
      `).run(severity, input.title, input.details ?? null, metadataJson, riskScore, enforcementAction, createdAt, existing.id);
      return existing.id;
    }

    const id = crypto.randomUUID();
    db.prepare(`
      INSERT INTO fraud_flags (
        id, entity_type, entity_id, rule_key, severity, title, details,
        status, metadata_json, risk_score, enforcement_action, staff_id, created_at, updated_at, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?, ?, ?, ?, ?)
    `).run(id, String(input.entityType), entityId, ruleKey, severity, input.title, input.details ?? null, metadataJson, riskScore, enforcementAction, typeof input.metadata?.staffId === 'string' ? input.metadata.staffId : typeof input.metadata?.salesStaffId === 'string' ? input.metadata.salesStaffId : null, createdAt, createdAt, input.createdBy ?? null);
    return id;
  }

  resolveFlag(input: { flagId: string; resolutionNote: string; actorUserId: string }) {
    const flagId = String(input.flagId ?? '').trim();
    const resolutionNote = String(input.resolutionNote ?? '').trim();
    if (!flagId) throw new Error('رقم إنذار المخاطر مطلوب');
    if (!resolutionNote) throw new Error('سبب إغلاق إنذار المخاطر مطلوب');
    const existing = db.prepare(`SELECT id FROM fraud_flags WHERE id = ? AND status = 'open' LIMIT 1`).get(flagId) as { id: string } | undefined;
    if (!existing) throw new Error('إنذار المخاطر غير موجود أو مغلق بالفعل');
    const now = nowIso();
    db.prepare(`
      UPDATE fraud_flags
      SET status = 'resolved', resolved_at = ?, resolved_by = ?, resolution_note = ?, updated_at = ?
      WHERE id = ?
    `).run(now, input.actorUserId, resolutionNote, now, flagId);
    return { id: flagId, status: 'resolved', resolvedAt: now };
  }

  listOpenFlags(input: { entityType?: string; entityId?: string; limit?: number } = {}) {
    const where: string[] = [`status = 'open'`];
    const params: Array<string | number> = [];
    if (input.entityType) {
      where.push(`entity_type = ?`);
      params.push(String(input.entityType));
    }
    if (input.entityId) {
      where.push(`entity_id = ?`);
      params.push(String(input.entityId));
    }
    const limit = Math.min(Math.max(Number(input.limit ?? 80), 1), 300);
    params.push(limit);
    return db.prepare(`
      SELECT id, entity_type as entityType, entity_id as entityId, rule_key as ruleKey,
             severity, title, details, status, metadata_json as metadataJson,
             COALESCE(risk_score, CASE severity WHEN 'critical' THEN 100 WHEN 'high' THEN 60 WHEN 'medium' THEN 30 ELSE 10 END) as riskScore,
             COALESCE(enforcement_action, 'review') as enforcementAction,
             created_at as createdAt, updated_at as updatedAt, resolved_at as resolvedAt,
             resolved_by as resolvedBy, resolution_note as resolutionNote
      FROM fraud_flags
      WHERE ${where.join(' AND ')}
      ORDER BY CASE severity WHEN 'critical' THEN 4 WHEN 'high' THEN 3 WHEN 'medium' THEN 2 ELSE 1 END DESC,
               created_at DESC
      LIMIT ?
    `).all(...params);
  }


  scoreOpenFlags(flags: Array<{ severity?: string | null; ruleKey?: string | null }>) {
    let score = 0;
    const rules = new Set<string>();
    for (const flag of flags) {
      score += SEVERITY_SCORE[normalizeSeverity(flag.severity)];
      if (flag.ruleKey) rules.add(String(flag.ruleKey));
    }
    const capped = Math.min(100, score);
    return { score: capped, action: riskAction(capped), rules: Array.from(rules) };
  }

  assessOpenRisk(input: { entities: Array<{ entityType: string; entityId: string }> }) {
    const entities = (input.entities ?? []).filter((item) => item.entityType && item.entityId);
    if (!entities.length) return { score: 0, action: 'allow' as FraudEnforcementAction, flags: [] as any[], rules: [] as string[] };
    const flags: any[] = [];
    const lookup = db.prepare(`
      SELECT id, entity_type as entityType, entity_id as entityId, rule_key as ruleKey,
             severity, title, details, status, metadata_json as metadataJson,
             created_at as createdAt, updated_at as updatedAt,
             COALESCE(risk_score, CASE severity WHEN 'critical' THEN 100 WHEN 'high' THEN 60 WHEN 'medium' THEN 30 ELSE 10 END) as riskScore,
             COALESCE(enforcement_action, 'review') as enforcementAction
      FROM fraud_flags
      WHERE status = 'open' AND entity_type = ? AND entity_id = ?
      ORDER BY CASE severity WHEN 'critical' THEN 4 WHEN 'high' THEN 3 WHEN 'medium' THEN 2 ELSE 1 END DESC, created_at DESC
      LIMIT 20
    `);
    for (const entity of entities) flags.push(...lookup.all(entity.entityType, entity.entityId));
    const scored = this.scoreOpenFlags(flags);
    return { ...scored, flags };
  }

  assertRiskAllowed(input: { context: string; entities: Array<{ entityType: string; entityId: string }>; allowApprovalRequired?: boolean }) {
    const assessment = this.assessOpenRisk({ entities: input.entities });
    if (assessment.action === 'block') throw new Error(`تم منع العملية بسبب مؤشرات خطر حرجة: ${assessment.rules.join(', ') || input.context}`);
    if (assessment.action === 'approval_required' && !input.allowApprovalRequired) throw new Error(`هذه العملية عالية المخاطر وتحتاج اعتماد أعلى قبل التنفيذ: ${assessment.rules.join(', ') || input.context}`);
    return assessment;
  }

  assessMachineReconciliationDraft(input: {
    reconciliationId: string;
    machineId: string;
    differenceAmount: number;
    expectedBalance: number;
    actualBalance: number;
    requestedDecision: string;
    createdBy: string;
    createdAt: string;
  }) {
    this.evaluateMachineReconciliation({
      reconciliationId: input.reconciliationId,
      machineId: input.machineId,
      differenceAmount: input.differenceAmount,
      expectedBalance: input.expectedBalance,
      actualBalance: input.actualBalance,
      reviewStatus: input.requestedDecision === 'apply_difference' ? 'approved' : 'pending',
      decisionStatus: input.requestedDecision,
      createdBy: input.createdBy,
      createdAt: input.createdAt
    });
    return this.assessOpenRisk({ entities: [
      { entityType: 'service_machine_reconciliation', entityId: input.reconciliationId },
      { entityType: 'service_machine', entityId: input.machineId }
    ] });
  }
  evaluateCashboxTransaction(input: {
    cashboxId: string;
    transactionId?: string;
    direction: 'in' | 'out';
    amount: number;
    refType: string;
    createdAt: string;
    createdBy: string;
  }) {
    const amount = safeNumber(input.amount);
    const cashbox = db.prepare(`SELECT id, name, state, allow_negative as allowNegative, max_transaction_amount as maxTransactionAmount FROM cashboxes WHERE id = ? LIMIT 1`).get(input.cashboxId) as any;
    if (!cashbox) return;
    const entityId = input.transactionId || `${input.cashboxId}:${input.refType}:${input.createdAt}`;

    if (String(cashbox.state ?? 'active') !== 'active') {
      this.flag({
        entityType: 'cashbox_transaction',
        entityId,
        ruleKey: 'movement_on_inactive_cashbox',
        severity: 'critical',
        title: 'حركة على خزنة غير نشطة',
        details: `تم تسجيل حركة على خزنة حالتها ${cashbox.state}`,
        metadata: { cashboxId: input.cashboxId, cashboxName: cashbox.name, state: cashbox.state, direction: input.direction, amount, refType: input.refType },
        createdBy: input.createdBy,
        createdAt: input.createdAt
      });
    }

    const maxTransactionAmount = safeNumber(cashbox.maxTransactionAmount);
    if (maxTransactionAmount > 0 && amount > maxTransactionAmount) {
      this.flag({
        entityType: 'cashbox_transaction',
        entityId,
        ruleKey: 'cashbox_transaction_exceeds_limit',
        severity: 'high',
        title: 'حركة خزنة تجاوزت حد السياسة',
        details: `المبلغ ${amount} أكبر من حد الحركة ${maxTransactionAmount}`,
        metadata: { cashboxId: input.cashboxId, amount, maxTransactionAmount, direction: input.direction, refType: input.refType },
        createdBy: input.createdBy,
        createdAt: input.createdAt
      });
    }

    const recentCount = db.prepare(`
      SELECT COUNT(*) as count
      FROM cashbox_transactions
      WHERE cashbox_id = ? AND created_by = ? AND created_at >= ?
    `).get(input.cashboxId, input.createdBy, sinceIso(1)) as { count: number } | undefined;
    if (Number(recentCount?.count ?? 0) >= 20) {
      this.flag({
        entityType: 'cashbox',
        entityId: input.cashboxId,
        ruleKey: 'high_frequency_cashbox_activity',
        severity: 'medium',
        title: 'تكرار عالي لحركات الخزنة',
        details: 'عدد كبير من الحركات لنفس المستخدم خلال آخر 24 ساعة',
        metadata: { cashboxId: input.cashboxId, actorUserId: input.createdBy, count: Number(recentCount?.count ?? 0) },
        createdBy: input.createdBy,
        createdAt: input.createdAt
      });
    }
  }

  evaluateMachineReconciliation(input: {
    reconciliationId: string;
    machineId: string;
    differenceAmount: number;
    expectedBalance: number;
    actualBalance: number;
    reviewStatus?: string | null;
    decisionStatus?: string | null;
    createdBy: string;
    createdAt: string;
  }) {
    const differenceAmount = safeNumber(input.differenceAmount);
    const absDiff = Math.abs(differenceAmount);
    if (absDiff >= 1000) {
      this.flag({
        entityType: 'service_machine_reconciliation',
        entityId: input.reconciliationId,
        ruleKey: 'high_value_machine_reconciliation_difference',
        severity: absDiff >= 5000 ? 'critical' : 'high',
        title: 'فرق تسوية ماكينة كبير',
        details: `فرق التسوية ${differenceAmount}`,
        metadata: { machineId: input.machineId, expectedBalance: input.expectedBalance, actualBalance: input.actualBalance, differenceAmount, reviewStatus: input.reviewStatus, decisionStatus: input.decisionStatus },
        createdBy: input.createdBy,
        createdAt: input.createdAt
      });
    }

    const repeated = db.prepare(`
      SELECT COUNT(*) as count
      FROM service_machine_reconciliations
      WHERE machine_id = ? AND ABS(COALESCE(difference_amount, 0)) >= 0.01 AND created_at >= ?
    `).get(input.machineId, sinceIso(1)) as { count: number } | undefined;
    if (Number(repeated?.count ?? 0) >= 3) {
      this.flag({
        entityType: 'service_machine',
        entityId: input.machineId,
        ruleKey: 'repeated_machine_reconciliation_differences',
        severity: 'medium',
        title: 'تكرار فروق تسوية الماكينة',
        details: 'تكررت فروق التسوية على نفس الماكينة خلال 24 ساعة',
        metadata: { machineId: input.machineId, count: Number(repeated?.count ?? 0) },
        createdBy: input.createdBy,
        createdAt: input.createdAt
      });
    }
  }

  evaluateMachineReconciliationResolution(input: {
    reconciliationId: string;
    createdBy?: string | null;
    resolvedBy: string;
    reviewStatus: 'approved' | 'rejected';
    createdAt: string;
  }) {
    if (input.createdBy && input.createdBy === input.resolvedBy && input.reviewStatus === 'approved') {
      this.flag({
        entityType: 'service_machine_reconciliation',
        entityId: input.reconciliationId,
        ruleKey: 'self_approved_machine_reconciliation',
        severity: 'high',
        title: 'اعتماد ذاتي لتسوية ماكينة',
        details: 'نفس المستخدم أنشأ التسوية واعتمدها',
        metadata: { createdBy: input.createdBy, resolvedBy: input.resolvedBy, reviewStatus: input.reviewStatus },
        createdBy: input.resolvedBy,
        createdAt: input.createdAt
      });
    }
  }

  getRiskDashboard(input: { days?: number; entityType?: string; status?: string; limit?: number } = {}) {
    const days = Math.min(Math.max(Number(input.days ?? 30), 1), 365);
    const since = sinceIso(days);
    const statusFilter = String(input.status ?? 'open').trim();
    const entityTypeFilter = String(input.entityType ?? '').trim();
    const limit = Math.min(Math.max(Number(input.limit ?? 120), 10), 500);

    const where: string[] = [`created_at >= ?`];
    const params: Array<string | number> = [since];
    if (statusFilter && statusFilter !== 'all') {
      where.push(`status = ?`);
      params.push(statusFilter);
    }
    if (entityTypeFilter && entityTypeFilter !== 'all') {
      where.push(`entity_type = ?`);
      params.push(entityTypeFilter);
    }
    const whereSql = where.join(' AND ');

    const totalRow = db.prepare(`
      SELECT
        COUNT(*) as total,
        SUM(CASE WHEN status = 'open' THEN 1 ELSE 0 END) as open,
        SUM(CASE WHEN status != 'open' THEN 1 ELSE 0 END) as resolved,
        SUM(CASE WHEN severity = 'critical' THEN 1 ELSE 0 END) as critical,
        SUM(CASE WHEN severity = 'high' THEN 1 ELSE 0 END) as high,
        SUM(CASE WHEN severity = 'medium' THEN 1 ELSE 0 END) as medium,
        SUM(CASE WHEN severity = 'low' THEN 1 ELSE 0 END) as low,
        MAX(COALESCE(risk_score, CASE severity WHEN 'critical' THEN 100 WHEN 'high' THEN 60 WHEN 'medium' THEN 30 ELSE 10 END)) as maxRiskScore,
        AVG(COALESCE(risk_score, CASE severity WHEN 'critical' THEN 100 WHEN 'high' THEN 60 WHEN 'medium' THEN 30 ELSE 10 END)) as avgRiskScore
      FROM fraud_flags
      WHERE ${whereSql}
    `).get(...params) as any;

    const severityRows = db.prepare(`
      SELECT severity, COUNT(*) as count,
             AVG(COALESCE(risk_score, CASE severity WHEN 'critical' THEN 100 WHEN 'high' THEN 60 WHEN 'medium' THEN 30 ELSE 10 END)) as avgRiskScore
      FROM fraud_flags
      WHERE ${whereSql}
      GROUP BY severity
      ORDER BY CASE severity WHEN 'critical' THEN 4 WHEN 'high' THEN 3 WHEN 'medium' THEN 2 ELSE 1 END DESC
    `).all(...params);

    const actionRows = db.prepare(`
      SELECT COALESCE(enforcement_action, 'review') as action, COUNT(*) as count
      FROM fraud_flags
      WHERE ${whereSql}
      GROUP BY COALESCE(enforcement_action, 'review')
      ORDER BY count DESC
    `).all(...params);

    const entityRows = db.prepare(`
      SELECT entity_type as entityType, COUNT(*) as count,
             SUM(CASE WHEN status = 'open' THEN 1 ELSE 0 END) as openCount,
             MAX(COALESCE(risk_score, CASE severity WHEN 'critical' THEN 100 WHEN 'high' THEN 60 WHEN 'medium' THEN 30 ELSE 10 END)) as maxRiskScore
      FROM fraud_flags
      WHERE ${whereSql}
      GROUP BY entity_type
      ORDER BY maxRiskScore DESC, count DESC
    `).all(...params);

    const ruleRows = db.prepare(`
      SELECT rule_key as ruleKey, title, severity,
             COUNT(*) as count,
             MAX(COALESCE(risk_score, CASE severity WHEN 'critical' THEN 100 WHEN 'high' THEN 60 WHEN 'medium' THEN 30 ELSE 10 END)) as maxRiskScore
      FROM fraud_flags
      WHERE ${whereSql}
      GROUP BY rule_key, title, severity
      ORDER BY maxRiskScore DESC, count DESC
      LIMIT 20
    `).all(...params);

    const trendRows = db.prepare(`
      SELECT substr(created_at, 1, 10) as day,
             COUNT(*) as total,
             SUM(CASE WHEN severity IN ('critical', 'high') THEN 1 ELSE 0 END) as highRisk,
             SUM(CASE WHEN status = 'open' THEN 1 ELSE 0 END) as openCount
      FROM fraud_flags
      WHERE ${whereSql}
      GROUP BY substr(created_at, 1, 10)
      ORDER BY day DESC
      LIMIT 45
    `).all(...params).reverse();

    const topRiskEntities = db.prepare(`
      SELECT entity_type as entityType, entity_id as entityId,
             COUNT(*) as flagsCount,
             SUM(CASE WHEN status = 'open' THEN 1 ELSE 0 END) as openCount,
             MAX(COALESCE(risk_score, CASE severity WHEN 'critical' THEN 100 WHEN 'high' THEN 60 WHEN 'medium' THEN 30 ELSE 10 END)) as maxRiskScore,
             GROUP_CONCAT(DISTINCT rule_key) as rules
      FROM fraud_flags
      WHERE ${whereSql}
      GROUP BY entity_type, entity_id
      ORDER BY maxRiskScore DESC, openCount DESC, flagsCount DESC
      LIMIT 20
    `).all(...params);

    const recentFlags = db.prepare(`
      SELECT id, entity_type as entityType, entity_id as entityId, rule_key as ruleKey,
             severity, title, details, status, metadata_json as metadataJson,
             COALESCE(risk_score, CASE severity WHEN 'critical' THEN 100 WHEN 'high' THEN 60 WHEN 'medium' THEN 30 ELSE 10 END) as riskScore,
             COALESCE(enforcement_action, 'review') as enforcementAction,
             created_at as createdAt, updated_at as updatedAt, resolved_at as resolvedAt,
             resolved_by as resolvedBy, resolution_note as resolutionNote
      FROM fraud_flags
      WHERE ${whereSql}
      ORDER BY CASE severity WHEN 'critical' THEN 4 WHEN 'high' THEN 3 WHEN 'medium' THEN 2 ELSE 1 END DESC,
               created_at DESC
      LIMIT ?
    `).all(...params, limit);

    const openScoreRow = db.prepare(`
      SELECT SUM(COALESCE(risk_score, CASE severity WHEN 'critical' THEN 100 WHEN 'high' THEN 60 WHEN 'medium' THEN 30 ELSE 10 END)) as score
      FROM fraud_flags
      WHERE status = 'open'
    `).get() as { score?: number | null } | undefined;
    const liveRiskScore = Math.min(100, safeNumber(openScoreRow?.score));

    return {
      filters: { days, status: statusFilter || 'open', entityType: entityTypeFilter || 'all', since },
      summary: {
        total: Number(totalRow?.total ?? 0),
        open: Number(totalRow?.open ?? 0),
        resolved: Number(totalRow?.resolved ?? 0),
        critical: Number(totalRow?.critical ?? 0),
        high: Number(totalRow?.high ?? 0),
        medium: Number(totalRow?.medium ?? 0),
        low: Number(totalRow?.low ?? 0),
        maxRiskScore: safeNumber(totalRow?.maxRiskScore),
        avgRiskScore: Math.round(safeNumber(totalRow?.avgRiskScore)),
        liveRiskScore,
        enforcementAction: riskAction(liveRiskScore)
      },
      severityBuckets: severityRows,
      actionBuckets: actionRows,
      entityBuckets: entityRows,
      ruleBuckets: ruleRows,
      trend: trendRows,
      topRiskEntities,
      recentFlags
    };
  }

}

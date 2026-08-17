import crypto from 'node:crypto';
import { db } from '../db/database.js';
import { buildFinancialConsistencyReview } from './query/financial-consistency.js';
import { getAccountingMapSnapshot, getFinancialControlSnapshot } from './query/ledger-overview.js';

type AnomalySeverity = 'critical' | 'warning';

type FinancialAnomaly = {
  code: string;
  severity: AnomalySeverity;
  message: string;
  count: number;
  details?: Array<Record<string, unknown>>;
};

type FinancialAnomalyReport = {
  generatedAt: string;
  overview: {
    allClear: boolean;
    criticalCount: number;
    warningCount: number;
  };
  metrics: {
    consistencyMismatchCount: number;
    consistencyIssueCount: number;
    unmappedEntryCount: number;
    integrityViolationCount: number;
    missingCorrelationCount: number;
    negativeCashboxCount: number;
    negativeWalletCount: number;
    staleOpenDrawerCount: number;
    skippedFinancialControlCount: number;
  };
  anomalies: FinancialAnomaly[];
};

function isoNow() {
  return new Date().toISOString();
}

function parseJsonSafely<T>(value: string | null | undefined): T | null {
  if (!value) return null;
  try {
    return JSON.parse(value) as T;
  } catch {
    return null;
  }
}

function buildNegativeCashboxDetails(limit = 20) {
  return db.prepare(`
    SELECT
      c.id,
      c.code,
      c.name,
      ROUND(COALESCE(SUM(CASE t.direction WHEN 'in' THEN t.amount ELSE -t.amount END), 0), 2) as balance
    FROM cashboxes c
    LEFT JOIN cashbox_transactions t ON t.cashbox_id = c.id
    GROUP BY c.id, c.code, c.name
    HAVING balance < 0
    ORDER BY balance ASC, c.code ASC
    LIMIT ?
  `).all(limit) as Array<{ id: string; code: string; name: string; balance: number }>;
}

function buildNegativeWalletDetails(limit = 20) {
  return db.prepare(`
    SELECT
      w.id,
      w.code,
      w.name,
      ROUND(COALESCE(SUM(CASE t.direction WHEN 'in' THEN t.net_amount ELSE -t.net_amount END), 0), 2) as balance
    FROM wallets w
    LEFT JOIN wallet_transactions t ON t.wallet_id = w.id
    GROUP BY w.id, w.code, w.name
    HAVING balance < 0
    ORDER BY balance ASC, w.code ASC
    LIMIT ?
  `).all(limit) as Array<{ id: string; code: string; name: string; balance: number }>;
}

function buildMissingCorrelationDetails(limit = 20) {
  return db.prepare(`
    SELECT entity_type as entityType, ref_type as refType, COUNT(*) as count
    FROM financial_ledger_entries
    WHERE (correlation_id IS NULL OR TRIM(correlation_id) = '')
      AND entity_type != 'seed_opening_balance'
    GROUP BY entity_type, ref_type
    ORDER BY count DESC, entityType ASC, refType ASC
    LIMIT ?
  `).all(limit) as Array<{ entityType: string; refType: string; count: number }>;
}

function buildIntegrityViolationDetails(limit = 20) {
  const rows = db.prepare(`
    SELECT scope, entity_type as entityType, entity_id as entityId, ref_type as refType, correlation_id as correlationId,
           message, metadata_json as metadataJson, created_at as createdAt
    FROM financial_integrity_violations
    ORDER BY created_at DESC
    LIMIT ?
  `).all(limit) as Array<{
    scope: string;
    entityType: string | null;
    entityId: string | null;
    refType: string | null;
    correlationId: string | null;
    message: string;
    metadataJson: string | null;
    createdAt: string;
  }>;
  return rows.map((row) => ({
    scope: row.scope,
    entityType: row.entityType,
    entityId: row.entityId,
    refType: row.refType,
    correlationId: row.correlationId,
    message: row.message,
    metadata: parseJsonSafely<Record<string, unknown>>(row.metadataJson),
    createdAt: row.createdAt
  }));
}

function buildStaleOpenDrawerDetails(limit = 20) {
  return db.prepare(`
    SELECT id, cashbox_id as cashboxId, opened_by as userId, opened_at as openedAt, opening_balance as openingAmount
    FROM drawer_sessions
    WHERE status = 'open'
    ORDER BY opened_at ASC
    LIMIT ?
  `).all(limit) as Array<{ id: string; cashboxId: string; userId: string; openedAt: string; openingAmount: number }>;
}

function buildSkippedFinancialControlDetails(limit = 20) {
  const rows = db.prepare(`
    SELECT action_kind as actionKind, status, COUNT(*) as count
    FROM financial_control_actions
    WHERE status = 'skipped'
    GROUP BY action_kind, status
    ORDER BY count DESC, actionKind ASC
    LIMIT ?
  `).all(limit) as Array<{ actionKind: string; status: string; count: number }>;
  return rows;
}

function pushAnomaly(target: FinancialAnomaly[], anomaly: FinancialAnomaly | null) {
  if (anomaly && anomaly.count > 0) target.push(anomaly);
}

export function buildFinancialAnomalyReport(): FinancialAnomalyReport {
  const generatedAt = isoNow();
  const consistency = buildFinancialConsistencyReview();
  const accountingMapSnapshot = getAccountingMapSnapshot();
  const financialControlSnapshot = getFinancialControlSnapshot();
  const integrityViolationCount = Number((db.prepare(`SELECT COUNT(*) as count FROM financial_integrity_violations`).get() as { count: number } | undefined)?.count ?? 0);
  const missingCorrelationCount = Number((db.prepare(`SELECT COUNT(*) as count FROM financial_ledger_entries WHERE (correlation_id IS NULL OR TRIM(correlation_id) = '')
      AND entity_type != 'seed_opening_balance'`).get() as { count: number } | undefined)?.count ?? 0);
  const negativeCashboxCount = Number((db.prepare(`SELECT COUNT(*) as count FROM (SELECT cashbox_id FROM cashbox_transactions GROUP BY cashbox_id HAVING COALESCE(SUM(CASE direction WHEN 'in' THEN amount ELSE -amount END), 0) < 0)`).get() as { count: number } | undefined)?.count ?? 0);
  const negativeWalletCount = Number((db.prepare(`SELECT COUNT(*) as count FROM (SELECT wallet_id FROM wallet_transactions GROUP BY wallet_id HAVING COALESCE(SUM(CASE direction WHEN 'in' THEN net_amount ELSE -net_amount END), 0) < 0)`).get() as { count: number } | undefined)?.count ?? 0);
  const staleOpenDrawerCount = Number((db.prepare(`SELECT COUNT(*) as count FROM drawer_sessions WHERE status = 'open'`).get() as { count: number } | undefined)?.count ?? 0);
  const skippedFinancialControlCount = Number(financialControlSnapshot.skippedReversals ?? 0) + Number(financialControlSnapshot.skippedReconciliations ?? 0);

  const anomalies: FinancialAnomaly[] = [];

  pushAnomaly(anomalies, integrityViolationCount > 0 ? {
    code: 'integrity_violations_present',
    severity: 'critical',
    message: 'تم تسجيل مخالفات داخل طبقة السلامة المالية ويجب التحقيق فيها فورًا.',
    count: integrityViolationCount,
    details: buildIntegrityViolationDetails()
  } : null);

  pushAnomaly(anomalies, missingCorrelationCount > 0 ? {
    code: 'ledger_missing_correlation_ids',
    severity: 'critical',
    message: 'توجد قيود مالية داخل الـ ledger بدون correlation_id.',
    count: missingCorrelationCount,
    details: buildMissingCorrelationDetails()
  } : null);

  pushAnomaly(anomalies, Number(consistency.mismatchCount ?? 0) > 0 ? {
    code: 'consistency_mismatches',
    severity: 'critical',
    message: 'مراجعة الاتساق المالي أظهرت mismatches فعلية بين الواقع والدفاتر.',
    count: Number(consistency.mismatchCount ?? 0),
    details: (consistency.issues ?? []).slice(0, 20).map((issue) => ({
      domain: issue.domain,
      title: issue.title,
      severity: issue.severity,
      expected: issue.expected,
      actual: issue.actual,
      difference: issue.difference,
      referenceType: issue.referenceType,
      referenceId: issue.referenceId,
      actionType: issue.actionType
    }))
  } : null);

  pushAnomaly(anomalies, Number(accountingMapSnapshot.unmappedEntryCount ?? 0) > 0 ? {
    code: 'unmapped_financial_entries',
    severity: 'critical',
    message: 'هناك حركات مالية دخلت الـ ledger بدون تعريف داخل accounting map.',
    count: Number(accountingMapSnapshot.unmappedEntryCount ?? 0),
    details: (accountingMapSnapshot.unmappedEntries ?? []).slice(0, 20).map((entry) => ({
      entityType: entry.entityType,
      refType: entry.refType,
      count: entry.count
    }))
  } : null);

  pushAnomaly(anomalies, negativeCashboxCount > 0 ? {
    code: 'negative_cashbox_balance',
    severity: 'warning',
    message: 'يوجد خزن انتهت إلى رصيد سالب ويجب مراجعة مصدر السحب.',
    count: negativeCashboxCount,
    details: buildNegativeCashboxDetails().map((item) => ({
      id: item.id,
      code: item.code,
      name: item.name,
      balance: item.balance
    }))
  } : null);

  pushAnomaly(anomalies, negativeWalletCount > 0 ? {
    code: 'negative_wallet_balance',
    severity: 'warning',
    message: 'يوجد محافظ انتهت إلى رصيد سالب ويجب مراجعة عمليات التحويل أو العكس.',
    count: negativeWalletCount,
    details: buildNegativeWalletDetails().map((item) => ({
      id: item.id,
      code: item.code,
      name: item.name,
      balance: item.balance
    }))
  } : null);

  pushAnomaly(anomalies, staleOpenDrawerCount > 0 ? {
    code: 'open_drawer_sessions',
    severity: 'warning',
    message: 'هناك جلسات درج ما زالت مفتوحة ويجب إغلاقها أو تسويتها.',
    count: staleOpenDrawerCount,
    details: buildStaleOpenDrawerDetails().map((item) => ({
      id: item.id,
      cashboxId: item.cashboxId,
      userId: item.userId,
      openedAt: item.openedAt,
      openingAmount: item.openingAmount
    }))
  } : null);

  pushAnomaly(anomalies, skippedFinancialControlCount > 0 ? {
    code: 'skipped_financial_controls',
    severity: 'warning',
    message: 'هناك عمليات financial control تم تخطيها وتحتاج مراجعة بشرية.',
    count: skippedFinancialControlCount,
    details: buildSkippedFinancialControlDetails()
  } : null);

  const criticalCount = anomalies.filter((item) => item.severity === 'critical').reduce((sum, item) => sum + item.count, 0);
  const warningCount = anomalies.filter((item) => item.severity === 'warning').reduce((sum, item) => sum + item.count, 0);

  return {
    generatedAt,
    overview: {
      allClear: criticalCount === 0 && warningCount === 0,
      criticalCount,
      warningCount
    },
    metrics: {
      consistencyMismatchCount: Number(consistency.mismatchCount ?? 0),
      consistencyIssueCount: Number(consistency.issueCount ?? 0),
      unmappedEntryCount: Number(accountingMapSnapshot.unmappedEntryCount ?? 0),
      integrityViolationCount,
      missingCorrelationCount,
      negativeCashboxCount,
      negativeWalletCount,
      staleOpenDrawerCount,
      skippedFinancialControlCount
    },
    anomalies
  };
}

export function persistFinancialIntegritySnapshot(actorUserId = 'system') {
  const report = buildFinancialAnomalyReport();
  const snapshotId = crypto.randomUUID();
  db.prepare(`
    INSERT INTO financial_integrity_snapshots (
      id, created_at, created_by,
      critical_count, warning_count,
      mismatch_count, issue_count,
      unmapped_entry_count, integrity_violation_count, missing_correlation_count,
      negative_cashbox_count, negative_wallet_count, open_drawer_count, skipped_financial_control_count,
      report_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    snapshotId,
    report.generatedAt,
    actorUserId,
    report.overview.criticalCount,
    report.overview.warningCount,
    report.metrics.consistencyMismatchCount,
    report.metrics.consistencyIssueCount,
    report.metrics.unmappedEntryCount,
    report.metrics.integrityViolationCount,
    report.metrics.missingCorrelationCount,
    report.metrics.negativeCashboxCount,
    report.metrics.negativeWalletCount,
    report.metrics.staleOpenDrawerCount,
    report.metrics.skippedFinancialControlCount,
    JSON.stringify(report)
  );

  return { snapshotId, report };
}

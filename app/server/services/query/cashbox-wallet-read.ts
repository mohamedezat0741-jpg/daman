import { db } from '../../db/database.js';
import { buildDrawerBreakdown } from '../drawer-reconciliation.js';
import type { SqlParam } from './shared.js';
import { PermissionService } from '../permission.service.js';

function listCashboxAuditLogs(kind: 'main' | 'branch' | 'all' = 'all') {
  const where = kind === 'main' ? "WHERE cb.cashbox_kind = 'main'" : kind === 'branch' ? "WHERE COALESCE(cb.cashbox_kind, '') <> 'main'" : '';
  return db.prepare(`
    SELECT cal.id, cal.cashbox_id as cashboxId, cb.name as cashboxName, cal.action,
           COALESCE(u.full_name, u.username, cal.actor_user_id) as actorName,
           cal.reason, cal.before_json as beforeJson, cal.after_json as afterJson,
           cal.metadata_json as metadataJson, cal.created_at as createdAt
    FROM cashbox_audit_logs cal
    LEFT JOIN cashboxes cb ON cb.id = cal.cashbox_id
    LEFT JOIN users u ON u.id = cal.actor_user_id
    ${where}
    ORDER BY cal.created_at DESC
    LIMIT 80
  `).all();
}

export function getCashboxOverviewData() {
  const cashboxes = db.prepare(`
    WITH operational AS (
      SELECT cashbox_id,
             COALESCE(SUM(CASE direction WHEN 'in' THEN amount ELSE -amount END), 0) as operationalBalance,
             COUNT(id) as transactionsCount
      FROM cashbox_transactions
      WHERE COALESCE(ref_type, '') <> 'cashbox_reconciliation'
      GROUP BY cashbox_id
    ), journal AS (
      SELECT ca.cashbox_id,
             COALESCE(SUM(CASE fjl.side WHEN 'debit' THEN fjl.amount ELSE -fjl.amount END), 0) as journalBalance,
             COUNT(fjl.id) as journalLineCount
      FROM cashbox_accounts ca
      LEFT JOIN financial_journal_lines fjl ON fjl.account_type = ca.account_type AND fjl.account_id = ca.account_id
      GROUP BY ca.cashbox_id
    )
    SELECT c.id, c.code, c.name, c.cashbox_kind as cashboxKind, COALESCE(c.state, 'active') as state, COALESCE(c.allow_negative, 0) as allowNegative, COALESCE(c.max_transaction_amount, 0) as maxTransactionAmount, COALESCE(c.require_approval_above, 0) as requireApprovalAbove, COALESCE(c.currency, 'EGP') as currency,
           COALESCE(o.operationalBalance, 0) as balance,
           COALESCE(o.operationalBalance, 0) as operationalBalance,
           COALESCE(j.journalBalance, 0) as journalBalance,
           'operational' as balanceSource,
           COALESCE(o.transactionsCount, 0) as transactionsCount
    FROM cashboxes c
    LEFT JOIN operational o ON o.cashbox_id = c.id
    LEFT JOIN journal j ON j.cashbox_id = c.id
    WHERE c.cashbox_kind <> 'main'
    ORDER BY c.name ASC
  `).all();

  const movements = db.prepare(`
    SELECT ct.id, cb.name as cashboxName, ct.direction, ct.amount, ct.ref_type as refType, ct.note, ct.created_at as createdAt
    FROM cashbox_transactions ct
    LEFT JOIN cashboxes cb ON cb.id = ct.cashbox_id
    WHERE COALESCE(ct.ref_type, '') <> 'cashbox_reconciliation'
    ORDER BY ct.created_at DESC
    LIMIT 100
  `).all();

  const reconciliations = db.prepare(`
    SELECT cr.id, cr.cashbox_id as cashboxId, cb.name as cashboxName,
           cr.expected_amount as expectedAmount, cr.actual_amount as actualAmount,
           cr.difference_amount as differenceAmount, cr.status, cr.reason,
           cr.journal_id as journalId, cr.movement_id as movementId, cr.correlation_id as correlationId,
           cr.created_at as createdAt, COALESCE(u.full_name, u.username, cr.created_by) as createdByName
    FROM cashbox_reconciliations cr
    LEFT JOIN cashboxes cb ON cb.id = cr.cashbox_id
    LEFT JOIN users u ON u.id = cr.created_by
    WHERE COALESCE(cb.cashbox_kind, '') <> 'main'
    ORDER BY cr.created_at DESC
    LIMIT 80
  `).all();

  return { cashboxes, movements, reconciliations, auditLogs: listCashboxAuditLogs('branch') };
}

export function getMainCashboxOverviewData() {
  const mainCashboxes = db.prepare(`
    WITH operational AS (
      SELECT cashbox_id,
             COALESCE(SUM(CASE direction WHEN 'in' THEN amount ELSE -amount END), 0) as operationalBalance,
             COUNT(id) as transactionsCount
      FROM cashbox_transactions
      WHERE COALESCE(ref_type, '') <> 'cashbox_reconciliation'
      GROUP BY cashbox_id
    ), journal AS (
      SELECT ca.cashbox_id,
             COALESCE(SUM(CASE fjl.side WHEN 'debit' THEN fjl.amount ELSE -fjl.amount END), 0) as journalBalance,
             COUNT(fjl.id) as journalLineCount
      FROM cashbox_accounts ca
      LEFT JOIN financial_journal_lines fjl ON fjl.account_type = ca.account_type AND fjl.account_id = ca.account_id
      GROUP BY ca.cashbox_id
    )
    SELECT c.id, c.code, c.name, c.cashbox_kind as cashboxKind, COALESCE(c.state, 'active') as state, COALESCE(c.allow_negative, 0) as allowNegative, COALESCE(c.max_transaction_amount, 0) as maxTransactionAmount, COALESCE(c.require_approval_above, 0) as requireApprovalAbove, COALESCE(c.currency, 'EGP') as currency,
           COALESCE(o.operationalBalance, 0) as balance,
           COALESCE(o.operationalBalance, 0) as operationalBalance,
           COALESCE(j.journalBalance, 0) as journalBalance,
           'operational' as balanceSource,
           COALESCE(o.transactionsCount, 0) as transactionsCount
    FROM cashboxes c
    LEFT JOIN operational o ON o.cashbox_id = c.id
    LEFT JOIN journal j ON j.cashbox_id = c.id
    WHERE c.cashbox_kind = 'main'
    ORDER BY c.name ASC
  `).all();

  const transfers = db.prepare(`
    SELECT ct.id, c.name as mainCashboxName, ct.direction, ct.amount, ct.ref_type as refType, ct.note, ct.created_at as createdAt
    FROM cashbox_transactions ct
    LEFT JOIN cashboxes c ON c.id = ct.cashbox_id
    WHERE c.cashbox_kind = 'main' AND COALESCE(ct.ref_type, '') <> 'cashbox_reconciliation'
    ORDER BY ct.created_at DESC
    LIMIT 100
  `).all();

  const reconciliations = db.prepare(`
    SELECT cr.id, cr.cashbox_id as cashboxId, cb.name as cashboxName,
           cr.expected_amount as expectedAmount, cr.actual_amount as actualAmount,
           cr.difference_amount as differenceAmount, cr.status, cr.reason,
           cr.journal_id as journalId, cr.movement_id as movementId, cr.correlation_id as correlationId,
           cr.created_at as createdAt, COALESCE(u.full_name, u.username, cr.created_by) as createdByName
    FROM cashbox_reconciliations cr
    LEFT JOIN cashboxes cb ON cb.id = cr.cashbox_id
    LEFT JOIN users u ON u.id = cr.created_by
    WHERE cb.cashbox_kind = 'main'
    ORDER BY cr.created_at DESC
    LIMIT 80
  `).all();

  return { mainCashboxes, transfers, reconciliations, auditLogs: listCashboxAuditLogs('main') };
}

export function getDrawerSettlementOverviewData() {
  const sessions = db.prepare(`
    SELECT ds.id, ds.cashbox_id as cashboxId, cb.name as cashboxName, ds.opening_balance as openingAmount,
           ds.expected_amount as expectedAmount, ds.actual_amount as closingAmount,
           ds.variance_amount as differenceAmount, ds.status, ds.opened_at as openedAt, ds.closed_at as closedAt
    FROM drawer_sessions ds
    LEFT JOIN cashboxes cb ON cb.id = ds.cashbox_id
    ORDER BY ds.opened_at DESC
    LIMIT 100
  `).all() as Array<{ id: string; cashboxId: string; cashboxName: string; openingAmount: number; expectedAmount?: number | null; closingAmount?: number | null; differenceAmount?: number | null; status: string; openedAt: string; closedAt?: string | null }>;

  const movements = db.prepare(`
    SELECT dm.id, dm.session_id as drawerSessionId, dm.movement_type as movementType, dm.amount, NULL as note, dm.created_at as createdAt
    FROM drawer_movements dm
    ORDER BY dm.created_at DESC
    LIMIT 100
  `).all();

  const reconciliations = db.prepare(`
    SELECT dr.id, dr.session_id as sessionId, dr.cashbox_id as cashboxId, cb.name as cashboxName,
           dr.expected_amount as expectedAmount, dr.actual_amount as actualAmount,
           dr.difference_amount as differenceAmount, dr.status, dr.reason,
           dr.adjustment_id as adjustmentId, dr.correlation_id as correlationId,
           dr.created_at as createdAt, COALESCE(u.full_name, u.username, dr.created_by) as createdByName
    FROM drawer_reconciliations dr
    LEFT JOIN cashboxes cb ON cb.id = dr.cashbox_id
    LEFT JOIN users u ON u.id = dr.created_by
    ORDER BY dr.created_at DESC
    LIMIT 50
  `).all();

  const activeSession = sessions.find((row) => row.status === 'open');
  const activeSessionBreakdown = activeSession
    ? buildDrawerBreakdown({
        sessionId: activeSession.id,
        cashboxId: activeSession.cashboxId,
        openingAmount: Number(activeSession.openingAmount ?? 0),
        openedAt: activeSession.openedAt,
        closedAt: activeSession.closedAt ?? null
      })
    : null;

  const normalizedSessions = sessions.map((row) => ({
    ...row,
    expectedAmount: row.status === 'open'
      ? Number(activeSession && activeSession.id === row.id ? activeSessionBreakdown?.expectedAmount ?? row.expectedAmount ?? row.openingAmount : row.expectedAmount ?? row.openingAmount)
      : Number(row.expectedAmount ?? row.openingAmount)
  }));

  return { sessions: normalizedSessions, movements, reconciliations, activeSessionBreakdown };
}

export function getWalletTransfersOverviewData(permissionService: PermissionService, actorUserId = '') {
  permissionService.ensure(actorUserId, 'wallet_transfers', 'view', 'ليس لديك صلاحية الاطلاع على قسم المحافظ الإلكترونية');
  const wallets = db.prepare(`
    SELECT w.id, w.code, w.name, w.provider, w.phone, w.is_active as isActive,
           COALESCE(SUM(CASE wt.direction WHEN 'in' THEN wt.net_amount ELSE -wt.net_amount END), 0) as balance,
           w.max_transfer_limit as maxTransferLimit,
           w.transfer_limit_used as transferLimitUsed,
           w.transfer_limit_is_locked as transferLimitIsLocked,
           CASE
             WHEN COALESCE(w.max_transfer_limit, 0) <= 0 THEN NULL
             ELSE MAX(0, w.max_transfer_limit - COALESCE(w.transfer_limit_used, 0))
           END as remainingLimit
    FROM wallets w
    LEFT JOIN wallet_transactions wt ON wt.wallet_id = w.id
    GROUP BY w.id, w.code, w.name, w.provider, w.phone, w.is_active, w.max_transfer_limit, w.transfer_limit_used, w.transfer_limit_is_locked
    ORDER BY w.is_active DESC, w.name ASC
  `).all();
  const operations = db.prepare(`
    SELECT wto.id, w.name as walletName, cb.name as cashboxName, wto.direction, wto.amount, wto.commission_amount as commissionAmount,
           wto.commission_mode as commissionMode, wto.net_amount as netAmount, wto.status, wto.note, wto.reference_code as referenceCode,
           wto.reversed_from_id as reversedFromId, wto.created_at as createdAt
    FROM wallet_transfer_operations wto
    LEFT JOIN wallets w ON w.id = wto.wallet_id
    LEFT JOIN cashboxes cb ON cb.id = wto.cashbox_id
    ORDER BY wto.created_at DESC LIMIT 200
  `).all();
  const summary = db.prepare(`
    SELECT
      COALESCE(SUM(CASE WHEN status = 'posted' THEN 1 ELSE 0 END), 0) as postedCount,
      COALESCE(SUM(CASE WHEN status = 'reversed' THEN 1 ELSE 0 END), 0) as reversedCount,
      COALESCE(SUM(CASE WHEN status = 'posted' THEN amount ELSE 0 END), 0) as totalAmount,
      COALESCE(SUM(CASE WHEN status = 'posted' THEN commission_amount ELSE 0 END), 0) as totalCommission
    FROM wallet_transfer_operations
  `).get() as { postedCount: number; reversedCount: number; totalAmount: number; totalCommission: number };
  return {
    wallets,
    operations,
    summary: {
      postedCount: Number(summary?.postedCount ?? 0),
      reversedCount: Number(summary?.reversedCount ?? 0),
      totalAmount: Number(summary?.totalAmount ?? 0),
      totalCommission: Number(summary?.totalCommission ?? 0),
      lockedWalletCount: Array.isArray(wallets) ? wallets.filter((row: any) => Number(row.transferLimitIsLocked ?? 0) === 1).length : 0
    }
  };
}

export function getWalletTransferSettlementData(
  permissionService: PermissionService,
  filters: { from?: string; to?: string; walletId?: string; cashboxId?: string; status?: 'all' | 'posted' | 'reversed' } = {},
  actorUserId = ''
) {
  permissionService.ensure(actorUserId, 'wallet_transfers', 'view', 'ليس لديك صلاحية الاطلاع على تسوية المحافظ الإلكترونية');
  const where: string[] = [];
  const params: SqlParam[] = [];
  const from = String(filters.from ?? '').trim();
  const to = String(filters.to ?? '').trim();
  const walletId = String(filters.walletId ?? '').trim();
  const cashboxId = String(filters.cashboxId ?? '').trim();
  const status = filters.status === 'posted' || filters.status === 'reversed' ? filters.status : 'all';

  if (from) {
    where.push('wto.created_at >= ?');
    params.push(from.includes('T') ? from : `${from}T00:00:00.000Z`);
  }
  if (to) {
    where.push('wto.created_at <= ?');
    params.push(to.includes('T') ? to : `${to}T23:59:59.999Z`);
  }
  if (walletId) {
    where.push('wto.wallet_id = ?');
    params.push(walletId);
  }
  if (cashboxId) {
    where.push('wto.cashbox_id = ?');
    params.push(cashboxId);
  }
  if (status !== 'all') {
    where.push('wto.status = ?');
    params.push(status);
  }

  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

  const operations = db.prepare(`
    SELECT wto.id, w.name as walletName, cb.name as cashboxName, wto.direction, wto.amount, wto.commission_amount as commissionAmount,
           wto.commission_mode as commissionMode, wto.net_amount as netAmount, wto.status, wto.note, wto.reference_code as referenceCode,
           wto.reversed_from_id as reversedFromId, wto.created_at as createdAt
    FROM wallet_transfer_operations wto
    LEFT JOIN wallets w ON w.id = wto.wallet_id
    LEFT JOIN cashboxes cb ON cb.id = wto.cashbox_id
    ${whereSql}
    ORDER BY wto.created_at DESC
    LIMIT 500
  `).all(...params).map((row: any) => ({
    ...row,
    amount: Number(row.amount ?? 0),
    commissionAmount: Number(row.commissionAmount ?? 0),
    netAmount: Number(row.netAmount ?? 0)
  }));

  const effectiveOperations = operations.flatMap((row: any) => {
    if (String(row.status ?? '') === 'posted') return [row];
    if (String(row.status ?? '') === 'reversed') return [{ ...row, status: 'posted' }];
    return [];
  });

  const summarize = (rows: any[]) => ({
    operationCount: rows.length,
    totalAmount: rows.reduce((sum, row) => sum + Number(row.amount ?? 0), 0),
    totalCommission: rows.reduce((sum, row) => sum + Number(row.commissionAmount ?? 0), 0),
    netCashboxIn: rows.reduce((sum, row) => sum + (row.direction === 'cash_out' ? Number(row.amount ?? 0) : 0), 0),
    netCashboxOut: rows.reduce((sum, row) => sum + (row.direction === 'cash_in' ? Number(row.amount ?? 0) : 0), 0),
    netWalletIn: rows.reduce((sum, row) => sum + (row.direction === 'cash_in' ? Number(row.netAmount ?? 0) : 0), 0),
    netWalletOut: rows.reduce((sum, row) => sum + (row.direction === 'cash_out' ? Number(row.netAmount ?? 0) : 0), 0)
  });

  const rawSummary = summarize(operations);
  const effectiveSummary = summarize(effectiveOperations);

  const buildBuckets = (rows: any[], dimension: 'wallet' | 'cashbox') => {
    const buckets = new Map<string, any>();
    for (const row of rows) {
      const key = dimension === 'wallet' ? String(row.walletName ?? 'غير معروف') : String(row.cashboxName ?? 'غير معروفة');
      const current = buckets.get(key) ?? {
        [dimension === 'wallet' ? 'walletId' : 'cashboxId']: key,
        [dimension === 'wallet' ? 'walletName' : 'cashboxName']: key,
        operationCount: 0,
        totalAmount: 0,
        totalCommission: 0,
        netWalletIn: 0,
        netWalletOut: 0,
        netCashboxIn: 0,
        netCashboxOut: 0
      };
      current.operationCount += 1;
      current.totalAmount += Number(row.amount ?? 0);
      current.totalCommission += Number(row.commissionAmount ?? 0);
      if (row.direction === 'cash_in') {
        current.netWalletIn += Number(row.netAmount ?? 0);
        current.netCashboxOut += Number(row.amount ?? 0);
      } else {
        current.netWalletOut += Number(row.netAmount ?? 0);
        current.netCashboxIn += Number(row.amount ?? 0);
      }
      buckets.set(key, current);
    }
    return Array.from(buckets.values()).sort((a: any, b: any) => (b.totalAmount - a.totalAmount) || String((a.walletName ?? a.cashboxName) || '').localeCompare(String((b.walletName ?? b.cashboxName) || ''), 'ar'));
  };

  const walletBuckets = buildBuckets(effectiveOperations, 'wallet');
  const cashboxBuckets = buildBuckets(effectiveOperations, 'cashbox');

  return {
    filters: { from, to, walletId, cashboxId, status },
    summary: {
      operationCount: rawSummary.operationCount,
      totalAmount: rawSummary.totalAmount,
      totalCommission: rawSummary.totalCommission,
      netCashboxIn: rawSummary.netCashboxIn,
      netCashboxOut: rawSummary.netCashboxOut,
      netWalletIn: rawSummary.netWalletIn,
      netWalletOut: rawSummary.netWalletOut,
      effectiveOperationCount: effectiveOperations.length,
      reversedSourceCount: operations.filter((row: any) => String(row.status ?? '') === 'reversed').length,
      reversalOperationCount: operations.filter((row: any) => String(row.status ?? '') === 'posted' && row.reversedFromId != null).length,
      effectiveTotalAmount: effectiveSummary.totalAmount,
      effectiveTotalCommission: effectiveSummary.totalCommission,
      effectiveNetCashboxIn: effectiveSummary.netCashboxIn,
      effectiveNetCashboxOut: effectiveSummary.netCashboxOut,
      effectiveNetWalletIn: effectiveSummary.netWalletIn,
      effectiveNetWalletOut: effectiveSummary.netWalletOut
    },
    walletBuckets,
    cashboxBuckets,
    operations,
    effectiveOperations
  };
}

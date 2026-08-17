import { db } from '../../db/database.js';
import { PermissionService } from '../permission.service.js';

export type ServiceMachineReportFilters = {
  from?: string;
  to?: string;
  machineId?: string;
  cashboxId?: string;
  status?: 'all' | 'posted' | 'reversed';
};

function buildServiceMachineReportRows(filters: ServiceMachineReportFilters = {}) {
  const from = String(filters.from ?? '').trim();
  const to = String(filters.to ?? '').trim();
  const machineId = String(filters.machineId ?? '').trim();
  const cashboxId = String(filters.cashboxId ?? '').trim();
  const status = filters.status ?? 'all';

  const txWhere: string[] = [];
  const stWhere: string[] = [];
  const txParams: any[] = [];
  const stParams: any[] = [];

  if (from) {
    txWhere.push('date(smt.created_at) >= date(?)');
    stWhere.push('date(sms.created_at) >= date(?)');
    txParams.push(from);
    stParams.push(from);
  }
  if (to) {
    txWhere.push('date(smt.created_at) <= date(?)');
    stWhere.push('date(sms.created_at) <= date(?)');
    txParams.push(to);
    stParams.push(to);
  }
  if (machineId) {
    txWhere.push('smt.machine_id = ?');
    stWhere.push('sms.machine_id = ?');
    txParams.push(machineId);
    stParams.push(machineId);
  }
  if (cashboxId) {
    txWhere.push('smt.cashbox_id = ?');
    stWhere.push('sms.cashbox_id = ?');
    txParams.push(cashboxId);
    stParams.push(cashboxId);
  }
  if (status !== 'all') {
    txWhere.push('smt.status = ?');
    stWhere.push('sms.status = ?');
    txParams.push(status);
    stParams.push(status);
  }

  const txWhereSql = txWhere.length ? `WHERE ${txWhere.join(' AND ')}` : '';
  const stWhereSql = stWhere.length ? `WHERE ${stWhere.join(' AND ')}` : '';

  const transactions = db.prepare(`
    SELECT
      smt.id,
      'transaction' as rowKind,
      CASE WHEN smt.tx_type IN ('sale', 'reversal_sale') THEN 'sale' ELSE 'recharge' END as sourceType,
      CASE WHEN smt.reversed_from_id IS NOT NULL THEN 1 ELSE 0 END as isReversalEntry,
      smt.reversed_from_id as reversedFromId,
      smt.machine_id as machineId,
      sm.name as machineName,
      sm.provider as provider,
      sm.agent_name as agentName,
      smt.cashbox_id as cashboxId,
      cb.name as cashboxName,
      smt.service_name as serviceName,
      NULL as paymentMethod,
      NULL as settlementKind,
      smt.funding_source as fundingSource,
      smt.amount as amount,
      smt.cash_collected as cashCollected,
      smt.commission_amount as commissionAmount,
      smt.reference_code as referenceCode,
      smt.status,
      smt.note,
      smt.created_at as createdAt,
      CASE
        WHEN smt.tx_type = 'recharge' THEN smt.amount
        WHEN smt.tx_type = 'reversal_recharge' THEN -smt.amount
        WHEN smt.tx_type = 'sale' THEN -smt.amount
        WHEN smt.tx_type = 'reversal_sale' THEN smt.amount
        ELSE 0
      END as machineDelta,
      CASE
        WHEN smt.tx_type = 'sale' THEN smt.cash_collected
        WHEN smt.tx_type = 'reversal_recharge' AND COALESCE(smt.funding_source, 'cashbox') = 'cashbox' THEN smt.amount
        ELSE 0
      END as cashboxIn,
      CASE
        WHEN smt.tx_type = 'recharge' AND COALESCE(smt.funding_source, 'cashbox') = 'cashbox' THEN smt.amount
        WHEN smt.tx_type = 'reversal_sale' THEN smt.cash_collected
        ELSE 0
      END as cashboxOut,
      CASE
        WHEN smt.tx_type = 'sale' THEN smt.cash_collected
        WHEN smt.tx_type = 'reversal_recharge' AND COALESCE(smt.funding_source, 'cashbox') = 'cashbox' THEN smt.amount
        WHEN smt.tx_type = 'recharge' AND COALESCE(smt.funding_source, 'cashbox') = 'cashbox' THEN -smt.amount
        WHEN smt.tx_type = 'reversal_sale' THEN -smt.cash_collected
        ELSE 0
      END as netCashImpact,
      smt.agent_ledger_delta as agentLedgerDelta,
      smt.agent_ledger_delta as outstandingDelta
    FROM service_machine_transactions smt
    LEFT JOIN service_machines sm ON sm.id = smt.machine_id
    LEFT JOIN cashboxes cb ON cb.id = smt.cashbox_id
    ${txWhereSql}
  `).all(...txParams);

  const settlements = db.prepare(`
    SELECT
      sms.id,
      'settlement' as rowKind,
      'settlement' as sourceType,
      CASE WHEN sms.reversed_from_id IS NOT NULL THEN 1 ELSE 0 END as isReversalEntry,
      sms.reversed_from_id as reversedFromId,
      sms.machine_id as machineId,
      sm.name as machineName,
      sms.provider as provider,
      sms.agent_name as agentName,
      sms.cashbox_id as cashboxId,
      cb.name as cashboxName,
      NULL as serviceName,
      sms.payment_method as paymentMethod,
      sms.settlement_kind as settlementKind,
      NULL as fundingSource,
      sms.amount as amount,
      0 as cashCollected,
      0 as commissionAmount,
      sms.reference_code as referenceCode,
      sms.status,
      sms.note,
      sms.created_at as createdAt,
      sms.machine_delta as machineDelta,
      CASE
        WHEN sms.settlement_kind = 'cashbox_payment' AND sms.reversed_from_id IS NOT NULL THEN sms.amount
        WHEN sms.settlement_kind = 'return_to_cashbox' AND sms.reversed_from_id IS NULL THEN sms.amount
        ELSE 0
      END as cashboxIn,
      CASE
        WHEN sms.settlement_kind = 'cashbox_payment' AND sms.reversed_from_id IS NULL THEN sms.amount
        WHEN sms.settlement_kind = 'return_to_cashbox' AND sms.reversed_from_id IS NOT NULL THEN sms.amount
        ELSE 0
      END as cashboxOut,
      CASE
        WHEN sms.settlement_kind = 'cashbox_payment' AND sms.reversed_from_id IS NULL THEN -sms.amount
        WHEN sms.settlement_kind = 'cashbox_payment' AND sms.reversed_from_id IS NOT NULL THEN sms.amount
        WHEN sms.settlement_kind = 'return_to_cashbox' AND sms.reversed_from_id IS NULL THEN sms.amount
        WHEN sms.settlement_kind = 'return_to_cashbox' AND sms.reversed_from_id IS NOT NULL THEN -sms.amount
        ELSE 0
      END as netCashImpact,
      sms.agent_ledger_delta as agentLedgerDelta,
      sms.agent_ledger_delta as outstandingDelta
    FROM service_machine_settlements sms
    LEFT JOIN service_machines sm ON sm.id = sms.machine_id
    LEFT JOIN cashboxes cb ON cb.id = sms.cashbox_id
    ${stWhereSql}
  `).all(...stParams);

  const operations = [...transactions, ...settlements]
    .map((row: any) => ({
      ...row,
      isReversalEntry: Number(row.isReversalEntry ?? 0),
      amount: Number(row.amount ?? 0),
      cashCollected: Number(row.cashCollected ?? 0),
      commissionAmount: Number(row.commissionAmount ?? 0),
      machineDelta: Number(row.machineDelta ?? 0),
      cashboxIn: Number(row.cashboxIn ?? 0),
      cashboxOut: Number(row.cashboxOut ?? 0),
      netCashImpact: Number(row.netCashImpact ?? 0),
      agentLedgerDelta: Number(row.agentLedgerDelta ?? 0),
      outstandingDelta: Number(row.outstandingDelta ?? 0)
    }))
    .sort((a: any, b: any) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? '')));

  return {
    filters: { from: from || undefined, to: to || undefined, machineId: machineId || undefined, cashboxId: cashboxId || undefined, status },
    operations,
    effectiveOperations: operations.filter((row: any) => String(row.status ?? '') === 'posted')
  };
}

export function getServiceMachinesReportData(permissionService: PermissionService, filters: ServiceMachineReportFilters = {}, actorUserId = '') {
  permissionService.ensure(actorUserId, 'service_machines', 'view', 'ليس لديك صلاحية الاطلاع على تقارير ماكينات الخدمات');
  const { filters: normalizedFilters, operations, effectiveOperations } = buildServiceMachineReportRows(filters);
  const machineStateRows = db.prepare(`
    WITH tx AS (
      SELECT
        machine_id,
        COALESCE(SUM(CASE WHEN tx_type = 'recharge' AND status = 'posted' THEN amount ELSE 0 END), 0) as totalRecharged,
        COALESCE(SUM(CASE WHEN tx_type = 'sale' AND status = 'posted' THEN amount ELSE 0 END), 0) as totalConsumed,
        COALESCE(SUM(CASE WHEN status = 'posted' THEN agent_ledger_delta ELSE 0 END), 0) as agentLedgerBalance
      FROM service_machine_transactions
      GROUP BY machine_id
    ),
    st AS (
      SELECT
        machine_id,
        COALESCE(SUM(CASE WHEN status = 'posted' THEN machine_delta ELSE 0 END), 0) as settlementMachineDelta,
        COALESCE(SUM(CASE WHEN status = 'posted' THEN agent_ledger_delta ELSE 0 END), 0) as agentSettlementDelta
      FROM service_machine_settlements
      GROUP BY machine_id
    )
    SELECT
      sm.id as machineId,
      sm.name as machineName,
      sm.provider as provider,
      sm.agent_name as agentName,
      sm.balance as currentBalance,
      sm.allow_negative_balance as allowNegativeBalance,
      (COALESCE(tx.agentLedgerBalance, 0) + COALESCE(st.agentSettlementDelta, 0)) as currentAgentLedgerBalance
    FROM service_machines sm
    LEFT JOIN tx ON tx.machine_id = sm.id
    LEFT JOIN st ON st.machine_id = sm.id
  `).all() as Array<{ machineId: string; machineName: string; provider?: string | null; agentName?: string | null; currentBalance: number; currentAgentLedgerBalance: number; allowNegativeBalance: number }>;
  const machineStateMap = new Map(machineStateRows.map((row) => [String(row.machineId), {
    currentBalance: Number(row.currentBalance ?? 0),
    currentAgentLedgerBalance: Number(row.currentAgentLedgerBalance ?? 0),
    provider: row.provider ?? null,
    agentName: row.agentName ?? null,
    machineName: row.machineName,
    allowNegativeBalance: Number(row.allowNegativeBalance ?? 0)
  }]));

  const makeBreakdown = (key: 'recharge' | 'sale' | 'settlement', label: string) => ({
    key,
    label,
    operationCount: 0,
    reversalEntryCount: 0,
    reversedSourceCount: 0,
    amount: 0,
    cashCollected: 0,
    commissionAmount: 0,
    cashboxIn: 0,
    cashboxOut: 0,
    netCashImpact: 0,
    machineDelta: 0,
    agentLedgerDelta: 0,
    outstandingDelta: 0
  });

  const breakdown = {
    recharge: makeBreakdown('recharge', 'شحن الرصيد'),
    sale: makeBreakdown('sale', 'بيع الخدمات'),
    settlement: makeBreakdown('settlement', 'تسويات المندوب/الرصيد')
  };

  for (const row of operations as any[]) {
    const key = row.sourceType === 'recharge' ? 'recharge' : row.sourceType === 'sale' ? 'sale' : 'settlement';
    if (String(row.status ?? '') === 'reversed') breakdown[key].reversedSourceCount += 1;
  }

  const machineBucketsMap = new Map<string, any>();
  const cashboxBucketsMap = new Map<string, any>();

  for (const row of effectiveOperations as any[]) {
    const key = row.sourceType === 'recharge' ? 'recharge' : row.sourceType === 'sale' ? 'sale' : 'settlement';
    const item = breakdown[key];
    item.operationCount += 1;
    item.reversalEntryCount += Number(row.isReversalEntry ?? 0) === 1 ? 1 : 0;
    item.amount += Number(row.amount ?? 0) * (Number(row.isReversalEntry ?? 0) === 1 ? -1 : 1);
    item.cashCollected += key === 'sale' ? Number(row.cashCollected ?? 0) * (Number(row.isReversalEntry ?? 0) === 1 ? -1 : 1) : 0;
    item.commissionAmount += key === 'sale' ? Number(row.commissionAmount ?? 0) * (Number(row.isReversalEntry ?? 0) === 1 ? -1 : 1) : 0;
    item.cashboxIn += Number(row.cashboxIn ?? 0);
    item.cashboxOut += Number(row.cashboxOut ?? 0);
    item.netCashImpact += Number(row.netCashImpact ?? 0);
    item.machineDelta += Number(row.machineDelta ?? 0);
    item.agentLedgerDelta += Number(row.agentLedgerDelta ?? 0);
    item.outstandingDelta += Number(row.outstandingDelta ?? 0);

    const machineKey = String(row.machineId ?? 'unknown');
    const machineState = machineStateMap.get(machineKey) ?? {
      currentBalance: 0,
      currentAgentLedgerBalance: 0,
      provider: row.provider ?? null,
      agentName: row.agentName ?? null,
      machineName: row.machineName ?? 'غير معروفة',
      allowNegativeBalance: 0
    };
    const machineBucket = machineBucketsMap.get(machineKey) ?? {
      machineId: row.machineId ?? undefined,
      machineName: row.machineName ?? machineState.machineName,
      provider: row.provider ?? machineState.provider ?? null,
      agentName: row.agentName ?? machineState.agentName ?? null,
      operationCount: 0,
      rechargeAmount: 0,
      saleAmount: 0,
      settlementAmount: 0,
      cashCollected: 0,
      commissionAmount: 0,
      machineDelta: 0,
      agentLedgerDelta: 0,
      outstandingDelta: 0,
      currentBalance: Number(machineState.currentBalance ?? 0),
      currentOutstandingPayable: Number(machineState.currentAgentLedgerBalance ?? 0),
      currentAgentLedgerBalance: Number(machineState.currentAgentLedgerBalance ?? 0),
      allowNegativeBalance: Number(machineState.allowNegativeBalance ?? 0)
    };
    machineBucket.operationCount += 1;
    if (key === 'recharge') machineBucket.rechargeAmount += Number(row.amount ?? 0) * (Number(row.isReversalEntry ?? 0) === 1 ? -1 : 1);
    if (key === 'sale') {
      machineBucket.saleAmount += Number(row.amount ?? 0) * (Number(row.isReversalEntry ?? 0) === 1 ? -1 : 1);
      machineBucket.cashCollected += Number(row.cashCollected ?? 0) * (Number(row.isReversalEntry ?? 0) === 1 ? -1 : 1);
      machineBucket.commissionAmount += Number(row.commissionAmount ?? 0) * (Number(row.isReversalEntry ?? 0) === 1 ? -1 : 1);
    }
    if (key === 'settlement') machineBucket.settlementAmount += Number(row.amount ?? 0) * (Number(row.isReversalEntry ?? 0) === 1 ? -1 : 1);
    machineBucket.machineDelta += Number(row.machineDelta ?? 0);
    machineBucket.agentLedgerDelta += Number(row.agentLedgerDelta ?? 0);
    machineBucket.outstandingDelta += Number(row.outstandingDelta ?? 0);
    machineBucketsMap.set(machineKey, machineBucket);

    const cashboxKey = String(row.cashboxId ?? 'unassigned');
    const cashboxBucket = cashboxBucketsMap.get(cashboxKey) ?? {
      cashboxId: row.cashboxId ?? 'unassigned',
      cashboxName: row.cashboxName ?? 'غير محددة',
      operationCount: 0,
      cashboxIn: 0,
      cashboxOut: 0,
      netCashImpact: 0
    };
    cashboxBucket.operationCount += 1;
    cashboxBucket.cashboxIn += Number(row.cashboxIn ?? 0);
    cashboxBucket.cashboxOut += Number(row.cashboxOut ?? 0);
    cashboxBucket.netCashImpact += Number(row.netCashImpact ?? 0);
    cashboxBucketsMap.set(cashboxKey, cashboxBucket);
  }

  const machineBuckets = Array.from(machineBucketsMap.values()).sort((a: any, b: any) => (b.currentAgentLedgerBalance - a.currentAgentLedgerBalance) || String(a.machineName).localeCompare(String(b.machineName), 'ar'));
  const cashboxBuckets = Array.from(cashboxBucketsMap.values()).sort((a: any, b: any) => (b.netCashImpact - a.netCashImpact) || String(a.cashboxName).localeCompare(String(b.cashboxName), 'ar'));

  const summary = {
    operationCount: operations.length,
    effectiveOperationCount: effectiveOperations.length,
    reversedSourceCount: operations.filter((row: any) => String(row.status ?? '') === 'reversed').length,
    reversalEntryCount: effectiveOperations.filter((row: any) => Number(row.isReversalEntry ?? 0) === 1).length,
    totalCommission: Number(breakdown.sale.commissionAmount ?? 0),
    totalCashCollected: Number(breakdown.sale.cashCollected ?? 0),
    totalRechargeAmount: Number(breakdown.recharge.amount ?? 0),
    totalSaleAmount: Number(breakdown.sale.amount ?? 0),
    totalSettlementAmount: Number(breakdown.settlement.amount ?? 0),
    totalAgentFunding: Number(effectiveOperations.filter((row: any) => row.rowKind === 'transaction' && row.sourceType === 'recharge' && row.fundingSource === 'agent').reduce((sum: number, row: any) => sum + (Number(row.isReversalEntry ?? 0) === 1 ? -Number(row.amount ?? 0) : Number(row.amount ?? 0)), 0)),
    totalAgentSettlementFromCashbox: Number(effectiveOperations.filter((row: any) => row.rowKind === 'settlement' && row.settlementKind === 'cashbox_payment').reduce((sum: number, row: any) => sum + (Number(row.isReversalEntry ?? 0) === 1 ? -Number(row.amount ?? 0) : Number(row.amount ?? 0)), 0)),
    totalBalanceReturnedToAgent: Number(effectiveOperations.filter((row: any) => row.rowKind === 'settlement' && row.settlementKind === 'return_to_agent').reduce((sum: number, row: any) => sum + (Number(row.isReversalEntry ?? 0) === 1 ? -Number(row.amount ?? 0) : Number(row.amount ?? 0)), 0)),
    totalBalanceReturnedToCashbox: Number(effectiveOperations.filter((row: any) => row.rowKind === 'settlement' && row.settlementKind === 'return_to_cashbox').reduce((sum: number, row: any) => sum + (Number(row.isReversalEntry ?? 0) === 1 ? -Number(row.amount ?? 0) : Number(row.amount ?? 0)), 0)),
    netCashImpact: Number(effectiveOperations.reduce((sum: number, row: any) => sum + Number(row.netCashImpact ?? 0), 0)),
    netMachineImpact: Number(effectiveOperations.reduce((sum: number, row: any) => sum + Number(row.machineDelta ?? 0), 0)),
    outstandingPayable: Number(effectiveOperations.reduce((sum: number, row: any) => sum + Number(row.outstandingDelta ?? 0), 0)),
    agentLedgerBalance: Number(effectiveOperations.reduce((sum: number, row: any) => sum + Number(row.agentLedgerDelta ?? 0), 0))
  };

  return {
    filters: normalizedFilters,
    summary,
    breakdown,
    machineBuckets,
    cashboxBuckets,
    operations,
    effectiveOperations
  };
}

export function getServiceMachinesOverviewData(permissionService: PermissionService, actorUserId = '') {
  permissionService.ensure(actorUserId, 'service_machines', 'view', 'ليس لديك صلاحية الاطلاع على قسم ماكينات الخدمات');
  const machines = db.prepare(`
    WITH tx AS (
      SELECT
        machine_id,
        COALESCE(SUM(CASE WHEN tx_type = 'recharge' AND status = 'posted' THEN amount ELSE 0 END), 0) as totalRecharged,
        COALESCE(SUM(CASE WHEN tx_type = 'sale' AND status = 'posted' THEN amount ELSE 0 END), 0) as totalConsumed,
        COALESCE(SUM(CASE WHEN status = 'posted' THEN agent_ledger_delta ELSE 0 END), 0) as txAgentLedgerDelta
      FROM service_machine_transactions
      GROUP BY machine_id
    ),
    st AS (
      SELECT
        machine_id,
        COALESCE(SUM(CASE WHEN status = 'posted' THEN amount ELSE 0 END), 0) as totalSettled,
        COALESCE(SUM(CASE WHEN status = 'posted' THEN agent_ledger_delta ELSE 0 END), 0) as settlementAgentLedgerDelta
      FROM service_machine_settlements
      GROUP BY machine_id
    )
    SELECT
      sm.id, sm.code, sm.name, sm.provider, sm.machine_number as machineNumber, sm.agent_name as agentName,
      sm.balance, sm.commission_rate as commissionRate, sm.allow_negative_balance as allowNegativeBalance, sm.is_active as isActive,
      COALESCE(tx.totalRecharged, 0) as totalRecharged,
      COALESCE(tx.totalConsumed, 0) as totalConsumed,
      COALESCE(st.totalSettled, 0) as totalSettled,
      (COALESCE(tx.txAgentLedgerDelta, 0) + COALESCE(st.settlementAgentLedgerDelta, 0)) as outstandingPayable,
      (COALESCE(tx.txAgentLedgerDelta, 0) + COALESCE(st.settlementAgentLedgerDelta, 0)) as agentLedgerBalance,
      sm.created_at as createdAt, sm.updated_at as updatedAt
    FROM service_machines sm
    LEFT JOIN tx ON tx.machine_id = sm.id
    LEFT JOIN st ON st.machine_id = sm.id
    ORDER BY sm.name ASC
  `).all();
  const transactions = db.prepare(`
    SELECT smt.id, smt.machine_id as machineId, sm.name as machineName, sm.provider as provider, cb.name as cashboxName,
           smt.tx_type as txType, smt.service_name as serviceName, smt.amount, smt.cash_collected as cashCollected,
           smt.commission_amount as commissionAmount, smt.reference_code as referenceCode,
           smt.funding_source as fundingSource, smt.agent_ledger_delta as agentLedgerDelta,
           c.name as customerName, smt.status, smt.note, smt.created_at as createdAt
    FROM service_machine_transactions smt
    LEFT JOIN service_machines sm ON sm.id = smt.machine_id
    LEFT JOIN customers c ON c.id = smt.customer_id
    LEFT JOIN cashboxes cb ON cb.id = smt.cashbox_id
    ORDER BY smt.created_at DESC LIMIT 300
  `).all();
  const settlements = db.prepare(`
    SELECT sms.id, sms.machine_id as machineId, sm.name as machineName, sms.provider, sms.agent_name as agentName,
           sms.amount, sms.payment_method as paymentMethod, sms.settlement_kind as settlementKind, sms.reference_code as referenceCode,
           sms.machine_delta as machineDelta, sms.agent_ledger_delta as agentLedgerDelta,
           cb.name as cashboxName, sms.status, sms.note, sms.created_at as createdAt
    FROM service_machine_settlements sms
    LEFT JOIN service_machines sm ON sm.id = sms.machine_id
    LEFT JOIN cashboxes cb ON cb.id = sms.cashbox_id
    ORDER BY sms.created_at DESC LIMIT 300
  `).all();

  const reconciliations = db.prepare(`
    SELECT
      smr.id,
      smr.machine_id as machineId,
      sm.name as machineName,
      sm.provider as provider,
      smr.expected_balance as expectedBalance,
      smr.actual_balance as actualBalance,
      smr.difference_amount as differenceAmount,
      smr.collected_amount as collectedAmount,
      smr.sale_amount as saleAmount,
      smr.sale_count as saleCount,
      smr.commission_mode as commissionMode,
      smr.commission_percentage as commissionPercentage,
      smr.fixed_commission_fee as fixedCommissionFee,
      smr.commission_amount as commissionAmount,
      smr.net_settlement as netSettlement,
      smr.status,
      smr.decision_action as decisionAction,
      smr.decision_status as decisionStatus,
      smr.decision_reason as decisionReason,
      smr.apply_to_system as applyToSystem,
      smr.balance_adjustment_amount as balanceAdjustmentAmount,
      smr.machine_balance_before as machineBalanceBefore,
      smr.machine_balance_after as machineBalanceAfter,
      smr.journal_id as journalId,
      smr.period_start_at as periodStartAt,
      smr.period_end_at as periodEndAt,
      smr.first_sale_at as firstSaleAt,
      smr.last_sale_at as lastSaleAt,
      COALESCE(smr.review_status, CASE WHEN smr.decision_status = 'review_pending' THEN 'pending' ELSE 'closed' END) as reviewStatus,
      smr.resolved_at as resolvedAt,
      smr.resolved_by as resolvedBy,
      smr.resolution_note as resolutionNote,
      smr.resolution_journal_id as resolutionJournalId,
      smr.note,
      smr.created_at as createdAt
    FROM service_machine_reconciliations smr
    LEFT JOIN service_machines sm ON sm.id = smr.machine_id
    ORDER BY smr.created_at DESC LIMIT 300
  `).all();
  const fraudFlags = db.prepare(`
    SELECT id, entity_type as entityType, entity_id as entityId, rule_key as ruleKey,
           severity, title, details, status, metadata_json as metadataJson,
           COALESCE(risk_score, CASE severity WHEN 'critical' THEN 100 WHEN 'high' THEN 60 WHEN 'medium' THEN 30 ELSE 10 END) as riskScore,
           COALESCE(enforcement_action, 'review') as enforcementAction, created_at as createdAt, updated_at as updatedAt
    FROM fraud_flags
    WHERE status = 'open'
      AND entity_type IN ('service_machine', 'service_machine_reconciliation')
    ORDER BY CASE severity WHEN 'critical' THEN 4 WHEN 'high' THEN 3 WHEN 'medium' THEN 2 ELSE 1 END DESC, created_at DESC
    LIMIT 80
  `).all();

  const cashboxes = db.prepare(`
    SELECT
      c.id,
      c.name,
      COALESCE(SUM(CASE ct.direction WHEN 'in' THEN ct.amount ELSE -ct.amount END), 0) as balance
    FROM cashboxes c
    LEFT JOIN cashbox_transactions ct ON ct.cashbox_id = c.id
    GROUP BY c.id, c.name
    ORDER BY c.name ASC
  `).all();
  const report = getServiceMachinesReportData(permissionService, { status: 'all' }, actorUserId);
  return {
    machines,
    transactions,
    settlements,
    reconciliations,
    cashboxes,
    fraudFlags,
    summary: {
      count: Number(report.summary.effectiveOperationCount ?? 0),
      settlementCount: Number(report.breakdown.settlement.operationCount ?? 0),
      totalCommission: Number(report.summary.totalCommission ?? 0),
      totalCash: Number(report.summary.totalCashCollected ?? 0),
      totalRecharged: Number(report.summary.totalRechargeAmount ?? 0),
      totalConsumed: Number(report.summary.totalSaleAmount ?? 0),
      totalSettled: Number(report.summary.totalSettlementAmount ?? 0),
      outstandingPayable: Number(report.summary.outstandingPayable ?? 0),
      agentLedgerBalance: Number(report.summary.agentLedgerBalance ?? 0),
      totalAgentFunding: Number(report.summary.totalAgentFunding ?? 0),
      totalBalanceReturnedToAgent: Number(report.summary.totalBalanceReturnedToAgent ?? 0),
      totalBalanceReturnedToCashbox: Number(report.summary.totalBalanceReturnedToCashbox ?? 0)
    }
  };
}

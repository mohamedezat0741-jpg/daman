import { db } from '../db/database.js';

export function nowIso() {
  return new Date().toISOString();
}

export type MachineLifecycleRow = {
  id: string;
  code: string;
  name: string;
  provider: string;
  machine_number?: string | null;
  agent_name?: string | null;
  balance: number;
  commission_rate: number;
  allow_negative_balance: number;
  is_active: number;
  txCount: number;
  settlementCount: number;
  agentLedgerBalance: number;
};

export function getMachineLifecycleState(machineId: string) {
  const row = db.prepare(`
    WITH tx AS (
      SELECT machine_id,
             COUNT(*) as txCount,
             COALESCE(SUM(CASE WHEN status = 'posted' THEN agent_ledger_delta ELSE 0 END), 0) as txAgentLedger
      FROM service_machine_transactions
      WHERE machine_id = ?
      GROUP BY machine_id
    ),
    st AS (
      SELECT machine_id,
             COUNT(*) as settlementCount,
             COALESCE(SUM(CASE WHEN status = 'posted' THEN agent_ledger_delta ELSE 0 END), 0) as settlementAgentLedger
      FROM service_machine_settlements
      WHERE machine_id = ?
      GROUP BY machine_id
    )
    SELECT sm.*, 
           COALESCE(tx.txCount, 0) as txCount,
           COALESCE(st.settlementCount, 0) as settlementCount,
           (COALESCE(tx.txAgentLedger, 0) + COALESCE(st.settlementAgentLedger, 0)) as agentLedgerBalance
    FROM service_machines sm
    LEFT JOIN tx ON tx.machine_id = sm.id
    LEFT JOIN st ON st.machine_id = sm.id
    WHERE sm.id = ?
    LIMIT 1
  `).get(machineId, machineId, machineId) as MachineLifecycleRow | undefined;
  if (!row) throw new Error('ماكينة الخدمات غير موجودة');
  return row;
}

export function requireMachine(machineId: string) {
  const row = getMachineLifecycleState(machineId);
  if (Number(row.is_active ?? 1) !== 1) throw new Error('الماكينة موقوفة حاليًا ولا يمكن تنفيذ العملية');
  return row;
}

export function requireCashbox(cashboxId: string) {
  const row = db.prepare(`SELECT id, name FROM cashboxes WHERE id = ?`).get(cashboxId) as { id: string; name: string } | undefined;
  if (!row) throw new Error('الخزنة غير موجودة');
  return row;
}

export function getCashboxBalance(cashboxId: string) {
  const row = db.prepare(`
    SELECT COALESCE(SUM(CASE direction WHEN 'in' THEN amount ELSE -amount END), 0) as balance
    FROM cashbox_transactions
    WHERE cashbox_id = ?
  `).get(cashboxId) as { balance: number } | undefined;
  return Number(row?.balance ?? 0);
}

export function getAgentLedgerBalance(machineId: string) {
  const tx = db.prepare(`
    SELECT COALESCE(SUM(agent_ledger_delta), 0) as total
    FROM service_machine_transactions
    WHERE machine_id = ? AND status = 'posted'
  `).get(machineId) as { total: number } | undefined;
  const st = db.prepare(`
    SELECT COALESCE(SUM(agent_ledger_delta), 0) as total
    FROM service_machine_settlements
    WHERE machine_id = ? AND status = 'posted'
  `).get(machineId) as { total: number } | undefined;
  return Number((tx?.total ?? 0)) + Number((st?.total ?? 0));
}

export function buildLedgerMetadata(input: {
  machineId: string;
  txType: 'sale' | 'recharge' | 'settlement';
  cashboxId: string;
  correlationId?: string | null;
  settlementId?: string | null;
  fundingSource?: string | null;
  settlementKind?: string | null;
}) {
  const refType = input.txType === 'sale'
    ? 'service_machine_sale'
    : input.txType === 'recharge'
      ? 'service_machine_topup'
      : 'service_machine_settlement';
  return {
    machineId: input.machineId,
    txType: input.txType,
    cashboxId: input.cashboxId,
    settlementId: input.settlementId ?? null,
    fundingSource: input.fundingSource ?? null,
    settlementKind: input.settlementKind ?? null,
    accountingRuleKey: refType,
    accountingSourceDocumentType: input.txType === 'settlement' ? 'service_machine_settlement' : 'service_machine_transaction',
    accountingPartnerSide: 'none',
    accountingPartnerEffect: 'none',
    accountingTreasuryImpact: ['cashbox_in', 'cashbox_out'],
    accountingReversalMode: 'counter_entry',
    correlationId: input.correlationId ?? null
  };
}

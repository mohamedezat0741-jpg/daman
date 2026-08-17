import crypto from 'node:crypto';
import { db, withTransaction } from '../db/database.js';
import { CashboxRepository } from '../repositories/cashbox.repository.js';
import { AuditService } from './audit.service.js';
import { PermissionService } from './permission.service.js';
import { FinancialJournalService } from './financial-journal.service.js';
import { FraudDetectionService } from './fraud-detection.service.js';
import { IntelligenceRuntimeService } from './intelligence-runtime.service.js';
import {
  buildLedgerMetadata,
  getAgentLedgerBalance,
  getCashboxBalance,
  getMachineLifecycleState,
  nowIso,
  requireCashbox,
  requireMachine
} from './service-machine.shared.js';

export class ServiceMachineService {
  constructor(
    private readonly auditService = new AuditService(),
    private readonly cashboxRepo = new CashboxRepository(),
    private readonly permissionService = new PermissionService(),
    private readonly financialJournalService = new FinancialJournalService(),
    private readonly fraudDetectionService = new FraudDetectionService(),
    private readonly intelligenceRuntimeService = new IntelligenceRuntimeService()
  ) {}

  createMachine(input: { code: string; name: string; provider: string; machineNumber?: string; agentName?: string; commissionRate?: number; allowNegativeBalance?: boolean; actorUserId: string }) {
    this.permissionService.ensure(input.actorUserId, 'service_machines', 'create', 'ليس لديك صلاحية تعريف ماكينات الخدمات');
    const code = String(input.code ?? '').trim();
    const name = String(input.name ?? '').trim();
    const provider = String(input.provider ?? '').trim();
    const machineNumber = String(input.machineNumber ?? '').trim() || null;
    const agentName = String(input.agentName ?? '').trim() || null;
    if (!code || !name || !provider) throw new Error('كود واسم ومزود ماكينة الخدمات مطلوب');
    const existing = db.prepare(`SELECT id FROM service_machines WHERE code = ?`).get(code) as { id: string } | undefined;
    if (existing) throw new Error('كود الماكينة مستخدم بالفعل');
    const id = crypto.randomUUID();
    const now = nowIso();
    db.prepare(`INSERT INTO service_machines (id, code, name, provider, machine_number, agent_name, balance, commission_rate, allow_negative_balance, is_active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, 1, ?, ?)`)
      .run(id, code, name, provider, machineNumber, agentName, Number(input.commissionRate ?? 0), Number(input.allowNegativeBalance ? 1 : 0), now, now);
    return { id };
  }

  recharge(input: { machineId: string; amount: number; cashboxId?: string; referenceCode?: string; fundingSource?: 'cashbox' | 'agent'; actorUserId: string; note?: string }) {
    this.permissionService.ensure(input.actorUserId, 'service_machines', 'recharge', 'ليس لديك صلاحية شحن رصيد الماكينات');
    const amount = Number(input.amount ?? 0);
    if (amount <= 0) throw new Error('قيمة الشحن يجب أن تكون أكبر من صفر');
    const fundingSource = String(input.fundingSource ?? 'cashbox').trim() === 'agent' ? 'agent' : 'cashbox';
    return withTransaction(() => {
      const machine = requireMachine(input.machineId);
      const id = crypto.randomUUID();
      const now = nowIso();
      const cashboxId = String(input.cashboxId ?? 'cashbox-main').trim() || 'cashbox-main';
      let usedCashboxId: string | null = null;
      if (fundingSource === 'cashbox') {
        requireCashbox(cashboxId);
        const cashboxBalance = getCashboxBalance(cashboxId);
        if (cashboxBalance + 0.001 < amount) throw new Error('رصيد الخزنة لا يكفي لشحن رصيد الماكينة');
        usedCashboxId = cashboxId;
      }
      const note = input.note?.trim() || `شحن ماكينة ${machine.name}`;
      db.prepare(`UPDATE service_machines SET balance = balance + ?, updated_at = ? WHERE id = ?`).run(amount, now, input.machineId);
      db.prepare(`INSERT INTO service_machine_transactions (id, machine_id, tx_type, service_name, amount, cash_collected, commission_amount, customer_id, cashbox_id, note, reference_code, funding_source, agent_ledger_delta, status, reversed_from_id, created_at, created_by) VALUES (?, ?, 'recharge', NULL, ?, 0, 0, NULL, ?, ?, ?, ?, ?, 'posted', NULL, ?, ?)`)
        .run(id, input.machineId, amount, usedCashboxId, input.note?.trim() || null, String(input.referenceCode ?? '').trim() || null, fundingSource, fundingSource === 'agent' ? amount : 0, now, input.actorUserId);

      if (fundingSource === 'cashbox' && usedCashboxId) {
        this.cashboxRepo.addTransaction({
          cashboxId: usedCashboxId,
          direction: 'out',
          amount,
          refType: 'service_machine_topup',
          refId: id,
          note,
          createdAt: now,
          createdBy: input.actorUserId,
          ledgerEntityType: 'service_machine_transaction',
          ledgerEntityId: id,
          ledgerMetadata: buildLedgerMetadata({ machineId: input.machineId, txType: 'recharge', cashboxId: usedCashboxId, fundingSource })
        });
      }

      this.auditService.record({
        actorUserId: input.actorUserId,
        actionType: 'service_machine.recharge',
        moduleKey: 'service_machines',
        entityType: 'service_machine_transaction',
        entityId: id,
        metadata: { machineId: input.machineId, amount, machine: machine.name, cashboxId: usedCashboxId, fundingSource, referenceCode: String(input.referenceCode ?? '').trim() || null },
        createdAt: now
      });
      return { id, cashboxId: usedCashboxId, fundingSource };
    });
  }

  sellService(input: { machineId: string; serviceName: string; amount: number; cashboxId?: string; cashCollected?: number; commissionAmount?: number; referenceCode?: string; customerId?: string | null; actorUserId: string; note?: string }) {
    this.permissionService.ensure(input.actorUserId, 'service_machines', 'sell', 'ليس لديك صلاحية بيع خدمات الماكينات');
    const amount = Number(input.amount ?? 0);
    const cashCollected = Number(input.cashCollected ?? input.amount ?? 0);
    const commissionAmount = Number(input.commissionAmount ?? 0);
    if (amount <= 0) throw new Error('قيمة الخدمة يجب أن تكون أكبر من صفر');
    if (!String(input.serviceName ?? '').trim()) throw new Error('اسم الخدمة مطلوب');
    if (cashCollected <= 0) throw new Error('قيمة التحصيل النقدي للخدمة يجب أن تكون أكبر من صفر');
    if (commissionAmount < 0) throw new Error('العمولة لا يمكن أن تكون سالبة');
    if (commissionAmount - cashCollected > 0.001) throw new Error('العمولة لا يمكن أن تتجاوز الكاش المحصل');
    return withTransaction(() => {
      const machine = requireMachine(input.machineId);
      const beforeBalance = Number(machine.balance ?? 0);
      const afterBalance = beforeBalance - amount;
      const allowNegativeBalance = Number(machine.allow_negative_balance ?? 0) === 1;
      if (!allowNegativeBalance && afterBalance < -0.001) throw new Error('رصيد الماكينة لا يكفي');
      const shortfallIncrease = Math.max(0, -afterBalance) - Math.max(0, -beforeBalance);
      const id = crypto.randomUUID();
      const now = nowIso();
      const cashboxId = String(input.cashboxId ?? 'cashbox-main').trim() || 'cashbox-main';
      requireCashbox(cashboxId);
      db.prepare(`UPDATE service_machines SET balance = balance - ?, updated_at = ? WHERE id = ?`).run(amount, now, input.machineId);
      db.prepare(`INSERT INTO service_machine_transactions (id, machine_id, tx_type, service_name, amount, cash_collected, commission_amount, customer_id, cashbox_id, note, reference_code, funding_source, agent_ledger_delta, status, reversed_from_id, created_at, created_by) VALUES (?, ?, 'sale', ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, 'posted', NULL, ?, ?)`)
        .run(id, input.machineId, input.serviceName.trim(), amount, cashCollected, commissionAmount, input.customerId || null, cashboxId, input.note?.trim() || null, String(input.referenceCode ?? '').trim() || null, shortfallIncrease, now, input.actorUserId);

      this.cashboxRepo.addTransaction({
        cashboxId,
        direction: 'in',
        amount: cashCollected,
        refType: 'service_machine_sale',
        refId: id,
        note: input.note?.trim() || `تحصيل خدمة ${input.serviceName}`,
        createdAt: now,
        createdBy: input.actorUserId,
        ledgerEntityType: 'service_machine_transaction',
        ledgerEntityId: id,
        ledgerMetadata: buildLedgerMetadata({ machineId: input.machineId, txType: 'sale', cashboxId })
      });

      this.auditService.record({
        actorUserId: input.actorUserId,
        actionType: 'service_machine.sale',
        moduleKey: 'service_machines',
        entityType: 'service_machine_transaction',
        entityId: id,
        metadata: { machineId: input.machineId, amount, serviceName: input.serviceName, cashCollected, commissionAmount, cashboxId, shortfallIncrease, allowNegativeBalance, referenceCode: String(input.referenceCode ?? '').trim() || null },
        createdAt: now
      });
      return { id, cashboxId, shortfallIncrease, machineBalanceAfter: afterBalance };
    });
  }


  sellServiceForPosPayment(input: { machineId: string; serviceName: string; amount: number; cashboxId?: string; commissionAmount?: number; referenceCode?: string; customerId?: string | null; actorUserId: string; note?: string }) {
    this.permissionService.ensure(input.actorUserId, 'service_machines', 'sell', 'ليس لديك صلاحية بيع خدمات الماكينات');
    const amount = Number(input.amount ?? 0);
    const commissionAmount = Number(input.commissionAmount ?? 0);
    const serviceName = String(input.serviceName ?? '').trim();
    if (amount <= 0) throw new Error('قيمة الخدمة يجب أن تكون أكبر من صفر');
    if (!serviceName) throw new Error('اسم الخدمة مطلوب');
    if (commissionAmount < 0) throw new Error('العمولة لا يمكن أن تكون سالبة');
    return withTransaction(() => {
      const machine = requireMachine(input.machineId);
      const beforeBalance = Number(machine.balance ?? 0);
      const afterBalance = beforeBalance - amount;
      const allowNegativeBalance = Number(machine.allow_negative_balance ?? 0) === 1;
      if (!allowNegativeBalance && afterBalance < -0.001) throw new Error('رصيد الماكينة لا يكفي');
      const shortfallIncrease = Math.max(0, -afterBalance) - Math.max(0, -beforeBalance);
      const id = crypto.randomUUID();
      const now = nowIso();
      const referenceCode = String(input.referenceCode ?? '').trim() || `POS-MCH-${Date.now()}`;
      const note = input.note?.trim() || `POS payment allocation for ${serviceName}`;
      const cashboxId = String(input.cashboxId ?? 'cashbox-main').trim() || 'cashbox-main';
      requireCashbox(cashboxId);

      db.prepare(`UPDATE service_machines SET balance = balance - ?, updated_at = ? WHERE id = ?`).run(amount, now, input.machineId);
      db.prepare(`INSERT INTO service_machine_transactions (id, machine_id, tx_type, service_name, amount, cash_collected, commission_amount, customer_id, cashbox_id, note, reference_code, funding_source, agent_ledger_delta, status, reversed_from_id, created_at, created_by) VALUES (?, ?, 'sale', ?, ?, ?, ?, ?, ?, ?, ?, 'pos_payment_allocation', ?, 'posted', NULL, ?, ?)`)
        .run(id, input.machineId, serviceName, amount, amount, commissionAmount, input.customerId || null, cashboxId, note, referenceCode, shortfallIncrease, now, input.actorUserId);

      this.cashboxRepo.addTransaction({
        cashboxId,
        direction: 'in',
        amount,
        refType: 'service_machine_sale',
        refId: id,
        note: `تحصيل خدمة ماكينة من POS - ${serviceName}`,
        createdAt: now,
        createdBy: input.actorUserId,
        ledgerEntityType: 'service_machine_transaction',
        ledgerEntityId: id,
        ledgerMetadata: buildLedgerMetadata({ machineId: input.machineId, txType: 'sale', cashboxId, correlationId: referenceCode })
      });

      this.auditService.record({
        actorUserId: input.actorUserId,
        actionType: 'service_machine.pos_payment_sale',
        moduleKey: 'service_machines',
        entityType: 'service_machine_transaction',
        entityId: id,
        metadata: { machineId: input.machineId, amount, serviceName, commissionAmount, cashboxId, shortfallIncrease, allowNegativeBalance, referenceCode, source: 'pos_payment_allocation' },
        createdAt: now
      });
      return { id, cashboxId, shortfallIncrease, machineBalanceAfter: afterBalance, referenceCode };
    });
  }

  settleAgent(input: { machineId: string; amount: number; cashboxId?: string; paymentMethod?: string; agentName?: string; referenceCode?: string; note?: string; settlementKind?: 'cashbox_payment' | 'return_to_agent' | 'return_to_cashbox'; actorUserId: string }) {
    this.permissionService.ensure(input.actorUserId, 'service_machines', 'settle', 'ليس لديك صلاحية سداد مندوبي ماكينات الخدمات');
    const amount = Number(input.amount ?? 0);
    if (amount <= 0) throw new Error('قيمة السداد يجب أن تكون أكبر من صفر');
    return withTransaction(() => {
      const machine = requireMachine(input.machineId);
      const settlementKind = String(input.settlementKind ?? 'cashbox_payment').trim() as 'cashbox_payment' | 'return_to_agent' | 'return_to_cashbox';
      const paymentMethod = String(input.paymentMethod ?? 'cash').trim() || 'cash';
      if (paymentMethod !== 'cash') throw new Error('تسويات الماكينات في هذا القسم مسموح نقدًا فقط');
      const cashboxId = String(input.cashboxId ?? 'cashbox-main').trim() || 'cashbox-main';
      const agentBalance = getAgentLedgerBalance(input.machineId);
      const machineBalance = Number(machine.balance ?? 0);
      let machineDelta = 0;
      let agentLedgerDelta = 0;
      let cashDirection: 'in' | 'out' | null = null;
      let note = input.note?.trim() || null;

      if (settlementKind === 'cashbox_payment') {
        requireCashbox(cashboxId);
        if (amount - agentBalance > 0.001) throw new Error(`المبلغ يتجاوز رصيد المندوب الحالي (${agentBalance.toFixed(2)})`);
        const cashboxBalance = getCashboxBalance(cashboxId);
        if (cashboxBalance + 0.001 < amount) throw new Error('رصيد الخزنة لا يكفي لسداد المندوب');
        agentLedgerDelta = -amount;
        cashDirection = 'out';
        note = note || `سداد نقدي للمندوب عن ماكينة ${machine.name}`;
      } else if (settlementKind === 'return_to_agent') {
        if (amount - machineBalance > 0.001) throw new Error(`المبلغ يتجاوز الرصيد الحالي المتبقي على الماكينة (${machineBalance.toFixed(2)})`);
        if (amount - agentBalance > 0.001) throw new Error(`المبلغ يتجاوز رصيد المندوب الحالي (${agentBalance.toFixed(2)})`);
        machineDelta = -amount;
        agentLedgerDelta = -amount;
        note = note || `استرداد رصيد من الماكينة للمندوب ${machine.name}`;
      } else if (settlementKind === 'return_to_cashbox') {
        requireCashbox(cashboxId);
        if (amount - machineBalance > 0.001) throw new Error(`المبلغ يتجاوز الرصيد الحالي المتبقي على الماكينة (${machineBalance.toFixed(2)})`);
        machineDelta = -amount;
        cashDirection = 'in';
        note = note || `تحويل رصيد متبقٍ من الماكينة إلى الخزنة ${machine.name}`;
      } else {
        throw new Error('نوع تسوية الماكينة غير مدعوم');
      }

      const id = crypto.randomUUID();
      const now = nowIso();
      const agentName = String(input.agentName ?? machine.agent_name ?? '').trim() || 'مندوب غير محدد';
      db.prepare(`INSERT INTO service_machine_settlements (id, machine_id, provider, agent_name, amount, payment_method, settlement_kind, reference_code, cashbox_id, note, status, reversed_from_id, machine_delta, agent_ledger_delta, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'posted', NULL, ?, ?, ?, ?)`)
        .run(id, input.machineId, String(machine.provider ?? '').trim(), agentName, amount, paymentMethod, settlementKind, String(input.referenceCode ?? '').trim() || null, cashDirection ? cashboxId : null, note, machineDelta, agentLedgerDelta, now, input.actorUserId);

      if (machineDelta !== 0) {
        db.prepare(`UPDATE service_machines SET balance = balance + ?, updated_at = ? WHERE id = ?`).run(machineDelta, now, input.machineId);
      }

      if (cashDirection) {
        this.cashboxRepo.addTransaction({
          cashboxId,
          direction: cashDirection,
          amount,
          refType: 'service_machine_settlement',
          refId: id,
          note,
          createdAt: now,
          createdBy: input.actorUserId,
          ledgerEntityType: 'service_machine_settlement',
          ledgerEntityId: id,
          ledgerMetadata: buildLedgerMetadata({ machineId: input.machineId, txType: 'settlement', cashboxId, settlementId: id, settlementKind })
        });
      }

      this.auditService.record({
        actorUserId: input.actorUserId,
        actionType: 'service_machine.settlement',
        moduleKey: 'service_machines',
        entityType: 'service_machine_settlement',
        entityId: id,
        metadata: { machineId: input.machineId, amount, cashboxId: cashDirection ? cashboxId : null, provider: machine.provider, agentName, paymentMethod, settlementKind, machineDelta, agentLedgerDelta, referenceCode: String(input.referenceCode ?? '').trim() || null },
        createdAt: now
      });
      return { id, cashboxId: cashDirection ? cashboxId : null, agentBalanceAfter: Number((agentBalance + agentLedgerDelta).toFixed(2)), machineBalanceAfter: Number((machineBalance + machineDelta).toFixed(2)) };
    });
  }

  private postMachineReconciliationJournal(input: {
    reconciliationId: string;
    machineId: string;
    machineName: string;
    expectedBalance: number;
    actualBalance: number;
    differenceAmount: number;
    decisionAction: string;
    decisionStatus: string;
    decisionReason?: string | null;
    actorUserId: string;
    createdAt: string;
  }) {
    const amount = Math.abs(Number(input.differenceAmount || 0));
    if (amount < 0.01) return null;
    const journal = this.financialJournalService.postBalancedEntry({
      entryType: 'service_machine_reconciliation',
      entityType: 'service_machine_reconciliation',
      entityId: input.reconciliationId,
      refType: 'service_machine_reconciliation',
      referenceCode: input.reconciliationId,
      createdAt: input.createdAt,
      createdBy: input.actorUserId,
      metadata: {
        machineId: input.machineId,
        machineName: input.machineName,
        decisionAction: input.decisionAction,
        decisionStatus: input.decisionStatus,
        expectedBalance: input.expectedBalance,
        actualBalance: input.actualBalance,
        differenceAmount: input.differenceAmount,
        decisionReason: input.decisionReason ?? null
      },
      lines: input.differenceAmount > 0 ? [
        { accountType: 'system', accountId: `service_machine:${input.machineId}`, side: 'debit', amount, note: 'زيادة رصيد ماكينة معتمدة' },
        { accountType: 'revenue', accountId: 'service_machine_reconciliation_surplus', side: 'credit', amount, note: 'زيادة ماكينة معتمدة' }
      ] : [
        { accountType: 'expense', accountId: 'service_machine_reconciliation_shortage', side: 'debit', amount, note: 'عجز ماكينة معتمد' },
        { accountType: 'system', accountId: `service_machine:${input.machineId}`, side: 'credit', amount, note: 'تخفيض رصيد ماكينة معتمد' }
      ]
    });
    return journal.journalId;
  }

  createReconciliation(input: {
    machineId: string;
    actualBalance: number;
    commissionMode?: 'percentage' | 'fixed_per_tx' | 'hybrid';
    commissionPercentage?: number;
    fixedCommissionFee?: number;
    decisionAction?: 'review_only' | 'apply_difference';
    decisionReason?: string;
    note?: string;
    actorUserId: string;
    reconciliationId?: string;
    approvedIntelligenceLogId?: string;
    __intelligenceReplayExecutionKey?: string;
  }) {
    this.permissionService.ensure(input.actorUserId, 'service_machines', 'settle', 'ليس لديك صلاحية اعتماد تسويات الماكينات');
    const machineId = String(input.machineId ?? '').trim();
    const actualBalance = Number(input.actualBalance ?? 0);
    if (!machineId) throw new Error('اختيار الماكينة مطلوب لاعتماد التسوية');
    if (!Number.isFinite(actualBalance) || actualBalance < 0) throw new Error('الرصيد الفعلي غير صالح');
    const commissionMode = String(input.commissionMode ?? 'percentage').trim() as 'percentage' | 'fixed_per_tx' | 'hybrid';
    if (!['percentage', 'fixed_per_tx', 'hybrid'].includes(commissionMode)) throw new Error('نوع قاعدة العمولة غير صالح');
    const commissionPercentage = Number(input.commissionPercentage ?? 0);
    const fixedCommissionFee = Number(input.fixedCommissionFee ?? 0);
    if (commissionPercentage < 0 || fixedCommissionFee < 0) throw new Error('قواعد العمولة لا يمكن أن تكون سالبة');

    return withTransaction(() => {
      const machine = requireMachine(machineId);
      const pending = db.prepare(`
        SELECT id FROM service_machine_reconciliations
        WHERE machine_id = ?
          AND COALESCE(review_status, CASE WHEN decision_status = 'review_pending' THEN 'pending' ELSE 'closed' END) = 'pending'
        ORDER BY created_at DESC LIMIT 1
      `).get(machineId) as { id: string } | undefined;
      if (pending) throw new Error('توجد تسوية ماكينة معلقة للمراجعة. اعتمدها أو ارفضها قبل إنشاء تسوية جديدة.');

      const last = db.prepare(`
        SELECT COALESCE(period_end_at, created_at) as cutoffAt
        FROM service_machine_reconciliations
        WHERE machine_id = ?
          AND COALESCE(review_status, 'closed') <> 'rejected'
        ORDER BY datetime(COALESCE(period_end_at, created_at)) DESC
        LIMIT 1
      `).get(machineId) as { cutoffAt?: string } | undefined;
      const periodStartAt = last?.cutoffAt ?? null;
      const now = nowIso();
      const periodEndAt = now;

      const sales = db.prepare(`
        SELECT
          COALESCE(SUM(cash_collected), 0) as collectedAmount,
          COALESCE(SUM(amount), 0) as saleAmount,
          COUNT(*) as saleCount,
          MIN(created_at) as firstSaleAt,
          MAX(created_at) as lastSaleAt
        FROM service_machine_transactions
        WHERE machine_id = ?
          AND tx_type = 'sale'
          AND status = 'posted'
          AND (? IS NULL OR datetime(created_at) > datetime(?))
          AND datetime(created_at) <= datetime(?)
      `).get(machineId, periodStartAt, periodStartAt, periodEndAt) as { collectedAmount: number; saleAmount: number; saleCount: number; firstSaleAt?: string | null; lastSaleAt?: string | null };

      const collectedAmount = Number(sales.collectedAmount ?? 0);
      const saleAmount = Number(sales.saleAmount ?? 0);
      const saleCount = Number(sales.saleCount ?? 0);
      const percentageCommission = collectedAmount * (commissionPercentage / 100);
      const fixedCommission = saleCount * fixedCommissionFee;
      const commissionAmount = commissionMode === 'percentage' ? percentageCommission : commissionMode === 'fixed_per_tx' ? fixedCommission : percentageCommission + fixedCommission;
      const expectedBalance = Number(machine.balance ?? 0);
      const differenceAmount = Number((actualBalance - expectedBalance).toFixed(2));
      const netSettlement = actualBalance - commissionAmount;
      const status = Math.abs(differenceAmount) < 0.01 ? 'matched' : differenceAmount < 0 ? 'shortage' : 'surplus';
      const hasDifference = status !== 'matched';
      if (!hasDifference && saleCount === 0 && periodStartAt) throw new Error('لا توجد عمليات جديدة أو فرق فعلي منذ آخر تسوية. تم منع تسوية مكررة.');
      const requestedDecision = String(input.decisionAction ?? (hasDifference ? 'review_only' : 'review_only')).trim() as 'review_only' | 'apply_difference';
      if (!['review_only', 'apply_difference'].includes(requestedDecision)) throw new Error('قرار تسوية الماكينة غير صالح');
      const decisionReason = String(input.decisionReason ?? input.note ?? '').trim();
      if (hasDifference && !decisionReason) throw new Error('سبب فرق التسوية مطلوب قبل الحفظ');

      const applyToSystem = hasDifference && requestedDecision === 'apply_difference';
      const balanceAdjustmentAmount = applyToSystem ? differenceAmount : 0;
      const machineBalanceBefore = expectedBalance;
      const machineBalanceAfter = applyToSystem ? Number((expectedBalance + differenceAmount).toFixed(2)) : expectedBalance;
      const decisionAction = hasDifference ? requestedDecision : 'matched_no_change';
      const decisionStatus = hasDifference ? (applyToSystem ? (differenceAmount > 0 ? 'surplus_applied' : 'shortage_applied') : 'review_pending') : 'matched';

      const id = String(input.reconciliationId ?? '').trim() || crypto.randomUUID();
      const existingReconciliation = db.prepare(`SELECT id FROM service_machine_reconciliations WHERE id = ? LIMIT 1`).get(id) as { id: string } | undefined;
      if (existingReconciliation) throw new Error('تم منع تنفيذ مكرر: رقم التسوية مستخدم بالفعل.');

      const recentDifferenceCount = Number((db.prepare(`
        SELECT COUNT(*) as count
        FROM service_machine_reconciliations
        WHERE machine_id = ?
          AND ABS(COALESCE(difference_amount, 0)) >= 0.01
          AND datetime(created_at) >= datetime(?, '-24 hours')
          AND COALESCE(review_status, 'closed') <> 'rejected'
      `).get(machineId, now) as { count?: number } | undefined)?.count ?? 0);

      const approvedIntelligenceLogId = String(input.approvedIntelligenceLogId ?? '').trim();
      if (approvedIntelligenceLogId) {
        this.intelligenceRuntimeService.validateApprovedReplay({ logId: approvedIntelligenceLogId, expectedAction: 'service-machines:reconcile' });
      } else {
        const intelligenceDecision = this.intelligenceRuntimeService.enforce({
          type: 'machine.reconciliation.pre_execute',
          source: 'service_machine',
          actorUserId: input.actorUserId,
          machineId,
          entityType: 'service_machine_reconciliation',
          entityId: id,
          amount: Math.abs(differenceAmount),
          payload: {
            machineId,
            actualBalance,
            expectedBalance,
            differenceAmount,
            requestedDecision,
            applyToSystem,
            hasDifference,
            recentDifferenceCount,
            forceApprovalOnReview: applyToSystem
          },
          replay: { action: 'service-machines:reconcile', payload: { ...input, reconciliationId: id } }
        });
        if (applyToSystem && intelligenceDecision.action !== 'allow') {
          throw new Error('فرق الماكينة يحتاج مراجعة/اعتماد قبل تطبيقه على الرصيد.');
        }

        const riskAssessment = this.fraudDetectionService.assessMachineReconciliationDraft({ reconciliationId: id, machineId, differenceAmount, expectedBalance, actualBalance, requestedDecision, createdBy: input.actorUserId, createdAt: now });
        if (applyToSystem && riskAssessment.action !== 'allow') {
          throw new Error(riskAssessment.action === 'block' ? 'تم منع اعتماد فرق الماكينة بسبب مؤشرات خطر حرجة' : 'فرق الماكينة عالي المخاطر. احفظه كمراجعة فقط ثم اعتمده من مسؤول مالي.');
        }
      }
      const reviewStatus = hasDifference ? (applyToSystem ? 'approved' : 'pending') : 'closed';
      let journalId: string | null = null;

      if (applyToSystem) {
        db.prepare(`UPDATE service_machines SET balance = ?, updated_at = ? WHERE id = ?`).run(machineBalanceAfter, now, machineId);
        journalId = this.postMachineReconciliationJournal({ reconciliationId: id, machineId, machineName: machine.name, expectedBalance, actualBalance, differenceAmount, decisionAction, decisionStatus, decisionReason, actorUserId: input.actorUserId, createdAt: now });
      }

      db.prepare(`
        INSERT INTO service_machine_reconciliations (
          id, machine_id, expected_balance, actual_balance, difference_amount,
          collected_amount, sale_amount, sale_count, commission_mode, commission_percentage,
          fixed_commission_fee, commission_amount, net_settlement, status, note, created_at, created_by,
          decision_action, decision_status, decision_reason, apply_to_system, balance_adjustment_amount,
          machine_balance_before, machine_balance_after, journal_id,
          period_start_at, period_end_at, first_sale_at, last_sale_at, review_status, resolved_at, resolved_by, resolution_note, resolution_journal_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        id, machineId, expectedBalance, actualBalance, differenceAmount, collectedAmount, saleAmount, saleCount,
        commissionMode, commissionPercentage, fixedCommissionFee, commissionAmount, netSettlement, status,
        String(input.note ?? '').trim() || null, now, input.actorUserId,
        decisionAction, decisionStatus, decisionReason || null, applyToSystem ? 1 : 0, balanceAdjustmentAmount,
        machineBalanceBefore, machineBalanceAfter, journalId,
        periodStartAt, periodEndAt, sales.firstSaleAt ?? null, sales.lastSaleAt ?? null, reviewStatus, applyToSystem ? now : null, applyToSystem ? input.actorUserId : null, applyToSystem ? (decisionReason || null) : null, journalId
      );

      this.auditService.record({ actorUserId: input.actorUserId, actionType: 'service_machine.reconciliation.decision', moduleKey: 'service_machines', entityType: 'service_machine_reconciliation', entityId: id, metadata: { machineId, expectedBalance, actualBalance, differenceAmount, collectedAmount, saleAmount, saleCount, periodStartAt, periodEndAt, firstSaleAt: sales.firstSaleAt ?? null, lastSaleAt: sales.lastSaleAt ?? null, commissionMode, commissionPercentage, fixedCommissionFee, commissionAmount, netSettlement, status, decisionAction, decisionStatus, reviewStatus, decisionReason: decisionReason || null, applyToSystem, balanceAdjustmentAmount, machineBalanceBefore, machineBalanceAfter, journalId }, createdAt: now });
      this.fraudDetectionService.evaluateMachineReconciliation({
        reconciliationId: id,
        machineId,
        differenceAmount,
        expectedBalance,
        actualBalance,
        reviewStatus,
        decisionStatus,
        createdBy: input.actorUserId,
        createdAt: now
      });
      if (approvedIntelligenceLogId) this.intelligenceRuntimeService.markReplayed({ logId: approvedIntelligenceLogId, executionKey: input.__intelligenceReplayExecutionKey });
      return { id, machineId, expectedBalance, actualBalance, differenceAmount, collectedAmount, saleAmount, saleCount, commissionAmount, netSettlement, status, decisionAction, decisionStatus, reviewStatus, applyToSystem, balanceAdjustmentAmount, machineBalanceBefore, machineBalanceAfter, journalId, periodStartAt, periodEndAt, createdAt: now, approvedIntelligenceLogId: approvedIntelligenceLogId || null };
    });
  }


  replayApprovedIntelligenceAction(input: { logId: string; actorUserId: string }) {
    const logId = String(input.logId ?? '').trim();
    const replay = this.intelligenceRuntimeService.beginApprovedReplay({ logId, expectedAction: 'service-machines:reconcile', actorUserId: input.actorUserId });
    const payload = replay.payload as Record<string, unknown>;
    try {
      return this.createReconciliation({
        ...(payload as any),
        actorUserId: input.actorUserId,
        approvedIntelligenceLogId: replay.id,
        __intelligenceReplayExecutionKey: replay.executionKey
      });
    } catch (error) {
      this.intelligenceRuntimeService.releaseReplayLock({ logId, executionKey: replay.executionKey, error });
      throw error;
    }
  }

  approveMachineReconciliation(input: { reconciliationId: string; resolutionNote?: string; actorUserId: string }) {
    this.permissionService.ensure(input.actorUserId, 'service_machines', 'settle', 'ليس لديك صلاحية اعتماد مراجعات تسويات الماكينات');
    const reconciliationId = String(input.reconciliationId ?? '').trim();
    if (!reconciliationId) throw new Error('رقم التسوية مطلوب');
    const resolutionNote = String(input.resolutionNote ?? '').trim();
    if (!resolutionNote) throw new Error('سبب اعتماد مراجعة التسوية مطلوب');
    return withTransaction(() => {
      const row = db.prepare(`SELECT r.*, m.name as machine_name FROM service_machine_reconciliations r LEFT JOIN service_machines m ON m.id = r.machine_id WHERE r.id = ? LIMIT 1`).get(reconciliationId) as any;
      if (!row) throw new Error('التسوية غير موجودة');
      const currentReviewStatus = String(row.review_status ?? (row.decision_status === 'review_pending' ? 'pending' : 'closed'));
      if (currentReviewStatus !== 'pending') throw new Error('هذه التسوية ليست معلقة للمراجعة');
      const differenceAmount = Number(row.difference_amount ?? 0);
      if (Math.abs(differenceAmount) < 0.01) throw new Error('لا يوجد فرق لاعتماده');
      const machineId = String(row.machine_id ?? '');
      const expectedBalance = Number(row.expected_balance ?? 0);
      const actualBalance = Number(row.actual_balance ?? 0);
      const machineBalanceBefore = Number(row.machine_balance_before ?? expectedBalance);
      const machineBalanceAfter = Number((machineBalanceBefore + differenceAmount).toFixed(2));
      const now = nowIso();
      const sameUserApproval = String(row.created_by ?? "") === input.actorUserId;
      if (sameUserApproval) {
        throw new Error('Strict Approval: لا يمكن لنفس المستخدم اعتماد تسوية ماكينة أنشأها. يجب الاعتماد من مستخدم رقابي مختلف.');
      }
      this.fraudDetectionService.assertRiskAllowed({ context: 'اعتماد تسوية ماكينة من مستخدم مختلف', entities: [{ entityType: 'service_machine_reconciliation', entityId: reconciliationId }, { entityType: 'service_machine', entityId: machineId }], allowApprovalRequired: true });
      db.prepare(`UPDATE service_machines SET balance = ?, updated_at = ? WHERE id = ?`).run(machineBalanceAfter, now, machineId);
      const decisionStatus = differenceAmount > 0 ? 'surplus_applied' : 'shortage_applied';
      const journalId = this.postMachineReconciliationJournal({ reconciliationId, machineId, machineName: String(row.machine_name ?? machineId), expectedBalance, actualBalance, differenceAmount, decisionAction: 'apply_difference', decisionStatus, decisionReason: resolutionNote, actorUserId: input.actorUserId, createdAt: now });
      db.prepare(`UPDATE service_machine_reconciliations SET decision_action = 'apply_difference', decision_status = ?, decision_reason = ?, apply_to_system = 1, balance_adjustment_amount = ?, machine_balance_before = ?, machine_balance_after = ?, journal_id = COALESCE(journal_id, ?), review_status = 'approved', resolved_at = ?, resolved_by = ?, resolution_note = ?, resolution_journal_id = ? WHERE id = ?`)
        .run(decisionStatus, resolutionNote, differenceAmount, machineBalanceBefore, machineBalanceAfter, journalId, now, input.actorUserId, resolutionNote, journalId, reconciliationId);
      this.auditService.record({ actorUserId: input.actorUserId, actionType: 'service_machine.reconciliation.approved', moduleKey: 'service_machines', entityType: 'service_machine_reconciliation', entityId: reconciliationId, metadata: { machineId, differenceAmount, machineBalanceBefore, machineBalanceAfter, journalId, resolutionNote, sameUserApproval, strictApproval: true }, createdAt: now });
      this.fraudDetectionService.evaluateMachineReconciliationResolution({
        reconciliationId,
        createdBy: String(row.created_by ?? ''),
        resolvedBy: input.actorUserId,
        reviewStatus: 'approved',
        createdAt: now
      });
      return { id: reconciliationId, machineId, decisionStatus, reviewStatus: 'approved', journalId, machineBalanceBefore, machineBalanceAfter, resolvedAt: now };
    });
  }

  rejectMachineReconciliation(input: { reconciliationId: string; resolutionNote?: string; actorUserId: string }) {
    this.permissionService.ensure(input.actorUserId, 'service_machines', 'settle', 'ليس لديك صلاحية رفض مراجعات تسويات الماكينات');
    const reconciliationId = String(input.reconciliationId ?? '').trim();
    if (!reconciliationId) throw new Error('رقم التسوية مطلوب');
    const resolutionNote = String(input.resolutionNote ?? '').trim();
    if (!resolutionNote) throw new Error('سبب رفض مراجعة التسوية مطلوب');
    return withTransaction(() => {
      const row = db.prepare(`SELECT * FROM service_machine_reconciliations WHERE id = ? LIMIT 1`).get(reconciliationId) as any;
      if (!row) throw new Error('التسوية غير موجودة');
      const currentReviewStatus = String(row.review_status ?? (row.decision_status === 'review_pending' ? 'pending' : 'closed'));
      if (currentReviewStatus !== 'pending') throw new Error('هذه التسوية ليست معلقة للمراجعة');
      const now = nowIso();
      db.prepare(`UPDATE service_machine_reconciliations SET decision_status = 'review_rejected', review_status = 'rejected', resolved_at = ?, resolved_by = ?, resolution_note = ? WHERE id = ?`).run(now, input.actorUserId, resolutionNote, reconciliationId);
      this.auditService.record({ actorUserId: input.actorUserId, actionType: 'service_machine.reconciliation.rejected', moduleKey: 'service_machines', entityType: 'service_machine_reconciliation', entityId: reconciliationId, metadata: { machineId: row.machine_id, differenceAmount: Number(row.difference_amount ?? 0), resolutionNote }, createdAt: now });
      return { id: reconciliationId, machineId: row.machine_id, decisionStatus: 'review_rejected', reviewStatus: 'rejected', resolvedAt: now };
    });
  }

  updateMachine(input: { machineId: string; code: string; name: string; provider: string; machineNumber?: string | null; agentName?: string | null; allowNegativeBalance?: boolean; actorUserId: string }) {
    this.permissionService.ensure(input.actorUserId, 'service_machines', 'edit', 'ليس لديك صلاحية تعديل بيانات ماكينات الخدمات');
    const code = String(input.code ?? '').trim();
    const name = String(input.name ?? '').trim();
    const provider = String(input.provider ?? '').trim();
    const machineNumber = String(input.machineNumber ?? '').trim() || null;
    const agentName = String(input.agentName ?? '').trim() || null;
    const allowNegativeBalance = input.allowNegativeBalance ? 1 : 0;
    if (!code || !name || !provider) throw new Error('كود واسم ومزود ماكينة الخدمات مطلوب');
    return withTransaction(() => {
      const machine = getMachineLifecycleState(input.machineId);
      const existing = db.prepare(`SELECT id FROM service_machines WHERE code = ? AND id <> ? LIMIT 1`).get(code, input.machineId) as { id: string } | undefined;
      if (existing) throw new Error('كود الماكينة مستخدم بالفعل');
      if (allowNegativeBalance === 0 && Number(machine.balance ?? 0) < -0.001) {
        throw new Error('لا يمكن إيقاف الرصيد السالب بينما الماكينة بالفعل تحت الصفر');
      }
      const now = nowIso();
      db.prepare(`UPDATE service_machines SET code = ?, name = ?, provider = ?, machine_number = ?, agent_name = ?, allow_negative_balance = ?, updated_at = ? WHERE id = ?`)
        .run(code, name, provider, machineNumber, agentName, allowNegativeBalance, now, input.machineId);
      this.auditService.record({
        actorUserId: input.actorUserId,
        actionType: 'service_machine.updated',
        moduleKey: 'service_machines',
        entityType: 'service_machine',
        entityId: input.machineId,
        metadata: {
          before: {
            code: machine.code,
            name: machine.name,
            provider: machine.provider,
            machineNumber: machine.machine_number ?? null,
            agentName: machine.agent_name ?? null,
            allowNegativeBalance: Number(machine.allow_negative_balance ?? 0)
          },
          after: { code, name, provider, machineNumber, agentName, allowNegativeBalance },
          historyCount: Number(machine.txCount ?? 0) + Number(machine.settlementCount ?? 0)
        },
        createdAt: now
      });
      return { id: input.machineId };
    });
  }

  setMachineActive(input: { machineId: string; isActive: boolean; actorUserId: string }) {
    this.permissionService.ensure(input.actorUserId, 'service_machines', 'archive', input.isActive ? 'ليس لديك صلاحية إعادة تفعيل ماكينات الخدمات' : 'ليس لديك صلاحية أرشفة ماكينات الخدمات');
    return withTransaction(() => {
      const machine = getMachineLifecycleState(input.machineId);
      const nextActive = input.isActive ? 1 : 0;
      if (nextActive === 0) {
        if (Math.abs(Number(machine.balance ?? 0)) > 0.001) throw new Error('لا يمكن أرشفة الماكينة بينما رصيدها الحالي ليس صفراً');
        if (Math.abs(Number(machine.agentLedgerBalance ?? 0)) > 0.001) throw new Error('لا يمكن أرشفة الماكينة بينما ذمة المندوب عليها ليست صفراً');
      }
      const now = nowIso();
      db.prepare(`UPDATE service_machines SET is_active = ?, updated_at = ? WHERE id = ?`).run(nextActive, now, input.machineId);
      this.auditService.record({
        actorUserId: input.actorUserId,
        actionType: nextActive === 1 ? 'service_machine.reactivated' : 'service_machine.archived',
        moduleKey: 'service_machines',
        entityType: 'service_machine',
        entityId: input.machineId,
        metadata: { previousIsActive: Number(machine.is_active ?? 1), nextIsActive: nextActive, balance: Number(machine.balance ?? 0), agentLedgerBalance: Number(machine.agentLedgerBalance ?? 0) },
        createdAt: now
      });
      return { id: input.machineId, isActive: nextActive };
    });
  }

  deleteMachine(input: { machineId: string; actorUserId: string }) {
    this.permissionService.ensure(input.actorUserId, 'service_machines', 'delete', 'ليس لديك صلاحية حذف ماكينات الخدمات');
    return withTransaction(() => {
      const machine = getMachineLifecycleState(input.machineId);
      const historyCount = Number(machine.txCount ?? 0) + Number(machine.settlementCount ?? 0);
      if (historyCount > 0) throw new Error('لا يمكن حذف الماكينة بعد تسجيل أي شحن أو بيع أو تسوية عليها. استخدم الأرشفة بدلًا من ذلك');
      if (Math.abs(Number(machine.balance ?? 0)) > 0.001) throw new Error('لا يمكن حذف الماكينة بينما رصيدها الحالي ليس صفراً');
      if (Math.abs(Number(machine.agentLedgerBalance ?? 0)) > 0.001) throw new Error('لا يمكن حذف الماكينة بينما ذمة المندوب عليها ليست صفراً');
      const now = nowIso();
      db.prepare(`DELETE FROM service_machines WHERE id = ?`).run(input.machineId);
      this.auditService.record({
        actorUserId: input.actorUserId,
        actionType: 'service_machine.deleted',
        moduleKey: 'service_machines',
        entityType: 'service_machine',
        entityId: input.machineId,
        metadata: { code: machine.code, name: machine.name, provider: machine.provider },
        createdAt: now
      });
      return { id: input.machineId };
    });
  }

  reverseTransaction(input: { transactionId: string; actorUserId: string; note?: string; correlationId?: string }) {
    this.permissionService.ensure(input.actorUserId, 'service_machines', 'reverse', 'ليس لديك صلاحية عكس حركات ماكينات الخدمات');
    return withTransaction(() => {
      const row = db.prepare(`SELECT * FROM service_machine_transactions WHERE id = ?`).get(input.transactionId) as any;
      if (!row) throw new Error('حركة ماكينة الخدمات غير موجودة');
      if (row.status === 'reversed') throw new Error('تم عكس الحركة بالفعل');
      if (!['sale', 'recharge'].includes(String(row.tx_type ?? ''))) {
        throw new Error('لا يمكن عكس هذه الحركة لأنها ليست عملية أصلية قابلة للعكس');
      }

      const now = nowIso();
      const reverseId = crypto.randomUUID();
      const reverseType = row.tx_type === 'sale' ? 'reversal_sale' : 'reversal_recharge';
      const balanceDelta = row.tx_type === 'sale' ? Number(row.amount ?? 0) : -Number(row.amount ?? 0);
      const cashboxId = String(row.cashbox_id ?? 'cashbox-main').trim() || 'cashbox-main';
      const fundingSource = String(row.funding_source ?? 'cashbox').trim() === 'agent' ? 'agent' : 'cashbox';
      db.prepare(`UPDATE service_machines SET balance = balance + ?, updated_at = ? WHERE id = ?`).run(balanceDelta, now, row.machine_id);
      db.prepare(`INSERT INTO service_machine_transactions (id, machine_id, tx_type, service_name, amount, cash_collected, commission_amount, customer_id, cashbox_id, note, reference_code, funding_source, agent_ledger_delta, status, reversed_from_id, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'posted', ?, ?, ?)`)
        .run(reverseId, row.machine_id, reverseType, row.service_name, row.amount, row.cash_collected, row.commission_amount, row.customer_id, row.cashbox_id ?? null, input.note?.trim() || `عكس الحركة ${row.id}`, row.reference_code ?? null, row.funding_source ?? null, -Number(row.agent_ledger_delta ?? 0), row.id, now, input.actorUserId);

      if (row.tx_type === 'sale' || (row.tx_type === 'recharge' && fundingSource === 'cashbox')) {
        this.cashboxRepo.addTransaction({
          cashboxId,
          direction: row.tx_type === 'sale' ? 'out' : 'in',
          amount: row.tx_type === 'sale' ? Number(row.cash_collected ?? 0) : Number(row.amount ?? 0),
          refType: row.tx_type === 'sale' ? 'service_machine_sale' : 'service_machine_topup',
          refId: reverseId,
          note: input.note?.trim() || `عكس الحركة ${row.id}`,
          createdAt: now,
          createdBy: input.actorUserId,
          ledgerEntityType: 'service_machine_transaction',
          ledgerEntityId: reverseId,
          ledgerMetadata: buildLedgerMetadata({
            machineId: row.machine_id,
            txType: row.tx_type === 'sale' ? 'sale' : 'recharge',
            cashboxId,
            correlationId: input.correlationId ?? null,
            fundingSource
          })
        });
      }

      db.prepare(`UPDATE service_machine_transactions SET status = 'reversed' WHERE id = ?`).run(row.id);
      this.auditService.record({ actorUserId: input.actorUserId, actionType: 'service_machine.reversed', moduleKey: 'service_machines', entityType: 'service_machine_transaction', entityId: row.id, metadata: { reverseId, correlationId: input.correlationId ?? null, cashboxId: row.cashbox_id ?? null, fundingSource }, correlationId: input.correlationId, createdAt: now });
      return { reverseId };
    });
  }

  reverseSettlement(input: { settlementId: string; actorUserId: string; note?: string; correlationId?: string }) {
    this.permissionService.ensure(input.actorUserId, 'service_machines', 'reverse', 'ليس لديك صلاحية عكس تسويات ماكينات الخدمات');
    return withTransaction(() => {
      const row = db.prepare(`SELECT * FROM service_machine_settlements WHERE id = ?`).get(input.settlementId) as any;
      if (!row) throw new Error('حركة تسوية الماكينة غير موجودة');
      if (row.status === 'reversed') throw new Error('تم عكس تسوية الماكينة بالفعل');
      const now = nowIso();
      const reverseId = crypto.randomUUID();
      const cashboxId = String(row.cashbox_id ?? 'cashbox-main').trim() || 'cashbox-main';
      const settlementKind = String(row.settlement_kind ?? 'cashbox_payment').trim();
      const reverseMachineDelta = -Number(row.machine_delta ?? 0);
      const reverseAgentLedgerDelta = -Number(row.agent_ledger_delta ?? 0);
      db.prepare(`INSERT INTO service_machine_settlements (id, machine_id, provider, agent_name, amount, payment_method, settlement_kind, reference_code, cashbox_id, note, status, reversed_from_id, machine_delta, agent_ledger_delta, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'posted', ?, ?, ?, ?, ?)`)
        .run(reverseId, row.machine_id, row.provider, row.agent_name, row.amount, row.payment_method, settlementKind, row.reference_code ?? null, row.cashbox_id ?? null, input.note?.trim() || `عكس تسوية ${row.id}`, row.id, reverseMachineDelta, reverseAgentLedgerDelta, now, input.actorUserId);
      if (reverseMachineDelta !== 0) {
        db.prepare(`UPDATE service_machines SET balance = balance + ?, updated_at = ? WHERE id = ?`).run(reverseMachineDelta, now, row.machine_id);
      }
      if (row.cashbox_id) {
        const direction = settlementKind === 'cashbox_payment' ? 'in' : settlementKind === 'return_to_cashbox' ? 'out' : null;
        if (direction) {
          this.cashboxRepo.addTransaction({
            cashboxId,
            direction,
            amount: Number(row.amount ?? 0),
            refType: 'service_machine_settlement',
            refId: reverseId,
            note: input.note?.trim() || `عكس تسوية ${row.id}`,
            createdAt: now,
            createdBy: input.actorUserId,
            ledgerEntityType: 'service_machine_settlement',
            ledgerEntityId: reverseId,
            ledgerMetadata: buildLedgerMetadata({ machineId: row.machine_id, txType: 'settlement', cashboxId, correlationId: input.correlationId ?? null, settlementId: reverseId, settlementKind })
          });
        }
      }
      db.prepare(`UPDATE service_machine_settlements SET status = 'reversed' WHERE id = ?`).run(row.id);
      this.auditService.record({ actorUserId: input.actorUserId, actionType: 'service_machine.settlement_reversed', moduleKey: 'service_machines', entityType: 'service_machine_settlement', entityId: row.id, metadata: { reverseId, cashboxId: row.cashbox_id ?? null, settlementKind }, correlationId: input.correlationId, createdAt: now });
      return { reverseId };
    });
  }
}

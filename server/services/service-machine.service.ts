import crypto from 'node:crypto';
import { db, withTransaction } from '../db/database.js';
import { CashboxRepository } from '../repositories/cashbox.repository.js';
import { AuditService } from './audit.service.js';
import { PermissionService } from './permission.service.js';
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
    private readonly permissionService = new PermissionService()
  ) {}

  createMachine(input: { code: string; name: string; provider: string; machineNumber?: string; agentName?: string; commissionRate?: number; allowNegativeBalance?: boolean; actorUserId: string }) {
    this.permissionService.ensure(input.actorUserId, 'Service Machines', 'create', 'ليس لديك صلاحية تعريف ماكينات الخدمات');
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
    this.permissionService.ensure(input.actorUserId, 'Service Machines', 'recharge', 'ليس لديك صلاحية شحن رصيد الماكينات');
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
        moduleKey: 'Service Machines',
        entityType: 'service_machine_transaction',
        entityId: id,
        metadata: { machineId: input.machineId, amount, machine: machine.name, cashboxId: usedCashboxId, fundingSource, referenceCode: String(input.referenceCode ?? '').trim() || null },
        createdAt: now
      });
      return { id, cashboxId: usedCashboxId, fundingSource };
    });
  }

  sellService(input: { machineId: string; serviceName: string; amount: number; cashboxId?: string; cashCollected?: number; commissionAmount?: number; referenceCode?: string; customerId?: string | null; actorUserId: string; note?: string }) {
    this.permissionService.ensure(input.actorUserId, 'Service Machines', 'sell', 'ليس لديك صلاحية بيع خدمات الماكينات');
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
        moduleKey: 'Service Machines',
        entityType: 'service_machine_transaction',
        entityId: id,
        metadata: { machineId: input.machineId, amount, serviceName: input.serviceName, cashCollected, commissionAmount, cashboxId, shortfallIncrease, allowNegativeBalance, referenceCode: String(input.referenceCode ?? '').trim() || null },
        createdAt: now
      });
      return { id, cashboxId, shortfallIncrease, machineBalanceAfter: afterBalance };
    });
  }

  settleAgent(input: { machineId: string; amount: number; cashboxId?: string; paymentMethod?: string; agentName?: string; referenceCode?: string; note?: string; settlementKind?: 'cashbox_payment' | 'return_to_agent' | 'return_to_cashbox'; actorUserId: string }) {
    this.permissionService.ensure(input.actorUserId, 'Service Machines', 'settle', 'ليس لديك صلاحية سداد مندوبي ماكينات الخدمات');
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
        moduleKey: 'Service Machines',
        entityType: 'service_machine_settlement',
        entityId: id,
        metadata: { machineId: input.machineId, amount, cashboxId: cashDirection ? cashboxId : null, provider: machine.provider, agentName, paymentMethod, settlementKind, machineDelta, agentLedgerDelta, referenceCode: String(input.referenceCode ?? '').trim() || null },
        createdAt: now
      });
      return { id, cashboxId: cashDirection ? cashboxId : null, agentBalanceAfter: Number((agentBalance + agentLedgerDelta).toFixed(2)), machineBalanceAfter: Number((machineBalance + machineDelta).toFixed(2)) };
    });
  }

  updateMachine(input: { machineId: string; code: string; name: string; provider: string; machineNumber?: string | null; agentName?: string | null; allowNegativeBalance?: boolean; actorUserId: string }) {
    this.permissionService.ensure(input.actorUserId, 'Service Machines', 'edit', 'ليس لديك صلاحية تعديل بيانات ماكينات الخدمات');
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
        moduleKey: 'Service Machines',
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
    this.permissionService.ensure(input.actorUserId, 'Service Machines', 'archive', input.isActive ? 'ليس لديك صلاحية إعادة تفعيل ماكينات الخدمات' : 'ليس لديك صلاحية أرشفة ماكينات الخدمات');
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
        moduleKey: 'Service Machines',
        entityType: 'service_machine',
        entityId: input.machineId,
        metadata: { previousIsActive: Number(machine.is_active ?? 1), nextIsActive: nextActive, balance: Number(machine.balance ?? 0), agentLedgerBalance: Number(machine.agentLedgerBalance ?? 0) },
        createdAt: now
      });
      return { id: input.machineId, isActive: nextActive };
    });
  }

  deleteMachine(input: { machineId: string; actorUserId: string }) {
    this.permissionService.ensure(input.actorUserId, 'Service Machines', 'delete', 'ليس لديك صلاحية حذف ماكينات الخدمات');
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
        moduleKey: 'Service Machines',
        entityType: 'service_machine',
        entityId: input.machineId,
        metadata: { code: machine.code, name: machine.name, provider: machine.provider },
        createdAt: now
      });
      return { id: input.machineId };
    });
  }

  reverseTransaction(input: { transactionId: string; actorUserId: string; note?: string; correlationId?: string }) {
    this.permissionService.ensure(input.actorUserId, 'Service Machines', 'reverse', 'ليس لديك صلاحية عكس حركات ماكينات الخدمات');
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
      this.auditService.record({ actorUserId: input.actorUserId, actionType: 'service_machine.reversed', moduleKey: 'Service Machines', entityType: 'service_machine_transaction', entityId: row.id, metadata: { reverseId, correlationId: input.correlationId ?? null, cashboxId: row.cashbox_id ?? null, fundingSource }, correlationId: input.correlationId, createdAt: now });
      return { reverseId };
    });
  }

  reverseSettlement(input: { settlementId: string; actorUserId: string; note?: string; correlationId?: string }) {
    this.permissionService.ensure(input.actorUserId, 'Service Machines', 'reverse', 'ليس لديك صلاحية عكس تسويات ماكينات الخدمات');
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
      this.auditService.record({ actorUserId: input.actorUserId, actionType: 'service_machine.settlement_reversed', moduleKey: 'Service Machines', entityType: 'service_machine_settlement', entityId: row.id, metadata: { reverseId, cashboxId: row.cashbox_id ?? null, settlementKind }, correlationId: input.correlationId, createdAt: now });
      return { reverseId };
    });
  }
}

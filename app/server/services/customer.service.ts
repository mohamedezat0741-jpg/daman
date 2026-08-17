import crypto from 'node:crypto';
import { db, withTransaction } from '../db/database.js';
import { AuditService } from './audit.service.js';
import { CustomerAccountService } from './customer-account.service.js';
import { CashboxRepository } from '../repositories/cashbox.repository.js';
import { WalletRepository } from '../repositories/wallet.repository.js';
import { BusinessRulesService } from './business-rules.service.js';
import { FinancialPostingService } from './financial-posting.service.js';
import { PermissionService } from './permission.service.js';
import { normalizePhoneForLookup } from './customer-runtime.service.js';

function normalizeOptional(value?: string | null) {
  const normalized = value?.trim();
  return normalized ? normalized : null;
}

function normalizeCustomerMode(value?: string | null) {
  const mode = String(value ?? '').trim();
  if (mode === 'anonymous' || mode === 'quick' || mode === 'registered' || mode === 'business') return mode;
  return 'registered';
}

type CustomerRow = {
  id: string;
  code: string;
  name: string;
  phone: string | null;
  whatsapp: string | null;
  loyalty_points: number;
  balance: number;
  is_active: number;
  customer_type: string;
  credit_limit: number | null;
  auto_block_on_limit: number;
  notes: string | null;
  tags_json: string | null;
  customer_mode: string;
  is_anonymous: number;
  is_quick_customer: number;
  marketing_opt_in: number;
  created_from: string | null;
  normalized_phone: string | null;
};

type CustomerServiceDeps = {
  auditService?: AuditService;
  customerAccountService?: CustomerAccountService;
  cashboxRepo?: CashboxRepository;
  walletRepo?: WalletRepository;
  businessRulesService?: BusinessRulesService;
  financialPostingService?: FinancialPostingService;
  permissionService?: PermissionService;
};

export class CustomerService {
  private readonly auditService: AuditService;
  private readonly customerAccountService: CustomerAccountService;
  private readonly cashboxRepo: CashboxRepository;
  private readonly walletRepo: WalletRepository;
  private readonly businessRulesService: BusinessRulesService;
  private readonly financialPostingService: FinancialPostingService;
  private readonly permissionService: PermissionService;

  constructor(deps: CustomerServiceDeps = {}) {
    this.auditService = deps.auditService ?? new AuditService();
    this.customerAccountService = deps.customerAccountService ?? new CustomerAccountService();
    this.cashboxRepo = deps.cashboxRepo ?? new CashboxRepository();
    this.walletRepo = deps.walletRepo ?? new WalletRepository();
    this.businessRulesService = deps.businessRulesService ?? new BusinessRulesService();
    this.financialPostingService = deps.financialPostingService ?? new FinancialPostingService(this.cashboxRepo, this.walletRepo);
    this.permissionService = deps.permissionService ?? new PermissionService();
  }

  private ensureCustomer(customerId: string) {
    const row = db.prepare(`SELECT * FROM customers WHERE id = ?`).get(customerId) as CustomerRow | undefined;
    if (!row) throw new Error('العميل غير موجود');
    return row;
  }

  createCustomer(input: {
    code?: string;
    name: string;
    phone?: string;
    whatsapp?: string;
    openingBalance?: number;
    loyaltyPoints?: number;
    customerType?: string;
    creditLimit?: number;
    autoBlockOnLimit?: boolean;
    notes?: string;
    tags?: string[];
    customerMode?: string;
    isAnonymous?: boolean;
    isQuickCustomer?: boolean;
    marketingOptIn?: boolean;
    createdFrom?: string;
    actorUserId: string;
  }) {
    this.permissionService.ensure(input.actorUserId, 'Customers', 'create', 'ليس لديك صلاحية إنشاء عميل');
    const createdFrom = normalizeOptional(input.createdFrom);
    const isPosQuickAdd = createdFrom === 'pos_quick_add' || input.customerMode === 'quick' || Boolean(input.isQuickCustomer);
    const normalizedPhone = normalizePhoneForLookup(input.phone);
    const displayName = input.name?.trim() || (isPosQuickAdd && input.phone?.trim() ? `عميل ${input.phone.trim()}` : '');
    const code = input.code?.trim() || (isPosQuickAdd ? `QCK-${Date.now().toString().slice(-6)}` : '');
    if (!code) throw new Error('كود العميل مطلوب');
    if (!displayName) throw new Error(isPosQuickAdd ? 'اكتب اسمًا أو رقم هاتف لحفظ العميل السريع' : 'اسم العميل مطلوب');

    return withTransaction(() => {
      if (isPosQuickAdd && normalizedPhone) {
        const existing = db.prepare(`
          SELECT id
          FROM customers
          WHERE normalized_phone = ?
            AND COALESCE(is_anonymous, 0) = 0
            AND COALESCE(customer_mode, 'registered') <> 'anonymous'
          ORDER BY created_at DESC
          LIMIT 1
        `).get(normalizedPhone) as { id: string } | undefined;
        if (existing?.id) {
          return { customerId: existing.id, createdAt: new Date().toISOString(), deduped: true };
        }
      }

      const customerId = crypto.randomUUID();
      const createdAt = new Date().toISOString();
      const openingBalance = Number(input.openingBalance ?? 0);
      const loyaltyPoints = Math.max(0, Math.floor(Number(input.loyaltyPoints ?? 0)));
      const customerMode = input.isAnonymous ? 'anonymous' : isPosQuickAdd ? 'quick' : normalizeCustomerMode(input.customerMode);
      const isAnonymous = customerMode === 'anonymous' || Boolean(input.isAnonymous);
      const isQuickCustomer = customerMode === 'quick' || Boolean(input.isQuickCustomer);
      const marketingOptIn = isAnonymous ? false : input.marketingOptIn ?? true;
      db.prepare(`
        INSERT INTO customers (
          id, code, name, phone, whatsapp, loyalty_points, balance, is_active, created_at,
          customer_type, credit_limit, auto_block_on_limit, notes, tags_json,
          customer_mode, is_anonymous, is_quick_customer, marketing_opt_in, created_from, normalized_phone
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        customerId,
        code,
        displayName,
        normalizeOptional(input.phone),
        normalizeOptional(input.whatsapp),
        loyaltyPoints,
        openingBalance,
        createdAt,
        customerMode === 'business' ? 'business' : String(input.customerType ?? 'retail').trim() || 'retail',
        Number(input.creditLimit ?? 0),
        input.autoBlockOnLimit ? 1 : 0,
        normalizeOptional(input.notes),
        JSON.stringify(Array.isArray(input.tags) ? input.tags : []),
        customerMode,
        isAnonymous ? 1 : 0,
        isQuickCustomer ? 1 : 0,
        marketingOptIn ? 1 : 0,
        createdFrom,
        normalizedPhone
      );

      if (openingBalance !== 0) {
        db.prepare(`
          INSERT INTO customer_ledgers (id, customer_id, entry_type, amount, balance_after, ref_type, ref_id, created_at, created_by)
          VALUES (?, ?, ?, ?, ?, 'opening_balance', ?, ?, ?)
        `).run(
          crypto.randomUUID(),
          customerId,
          openingBalance >= 0 ? 'debit' : 'credit',
          Math.abs(openingBalance),
          openingBalance,
          customerId,
          createdAt,
          input.actorUserId
        );
      }

      if (loyaltyPoints > 0) {
        db.prepare(`
          INSERT INTO loyalty_ledgers (id, customer_id, entry_type, points_delta, points_after, reason, ref_type, ref_id, created_at, created_by)
          VALUES (?, ?, 'credit', ?, ?, 'رصيد افتتاحي', 'opening_balance', ?, ?, ?)
        `).run(crypto.randomUUID(), customerId, loyaltyPoints, loyaltyPoints, customerId, createdAt, input.actorUserId);
      }

      this.auditService.record({
        actorUserId: input.actorUserId,
        actionType: 'customer.created',
        moduleKey: 'Customers',
        entityType: 'customer',
        entityId: customerId,
        metadata: { code, name: displayName, openingBalance, loyaltyPoints, customerMode, createdFrom },
        createdAt
      });

      return { customerId, createdAt };
    });
  }

  updateCustomer(input: {
    customerId: string;
    code: string;
    name: string;
    phone?: string;
    whatsapp?: string;
    customerType?: string;
    creditLimit?: number;
    autoBlockOnLimit?: boolean;
    notes?: string;
    tags?: string[];
    actorUserId: string;
  }) {
    this.permissionService.ensure(input.actorUserId, 'Customers', 'edit', 'ليس لديك صلاحية تعديل بيانات عميل');
    if (!input.code.trim()) throw new Error('كود العميل مطلوب');
    if (!input.name.trim()) throw new Error('اسم العميل مطلوب');
    return withTransaction(() => {
      const before = this.ensureCustomer(input.customerId);
      db.prepare(`
        UPDATE customers
        SET code = ?, name = ?, phone = ?, whatsapp = ?, customer_type = ?, credit_limit = ?, auto_block_on_limit = ?, notes = ?, tags_json = ?, normalized_phone = ?
        WHERE id = ?
      `).run(
        input.code.trim(),
        input.name.trim(),
        normalizeOptional(input.phone),
        normalizeOptional(input.whatsapp),
        String(input.customerType ?? 'retail').trim() || 'retail',
        Number(input.creditLimit ?? 0),
        input.autoBlockOnLimit ? 1 : 0,
        normalizeOptional(input.notes),
        JSON.stringify(Array.isArray(input.tags) ? input.tags : []),
        normalizePhoneForLookup(input.phone),
        input.customerId
      );
      const after = this.ensureCustomer(input.customerId);
      this.auditService.record({
        actorUserId: input.actorUserId,
        actionType: 'customer.updated',
        moduleKey: 'Customers',
        entityType: 'customer',
        entityId: input.customerId,
        before,
        after,
        createdAt: new Date().toISOString()
      });
      return { customerId: input.customerId };
    });
  }

  setCustomerActive(input: { customerId: string; isActive: boolean; actorUserId: string }) {
    this.permissionService.ensure(input.actorUserId, 'Customers', 'edit', 'ليس لديك صلاحية تعديل حالة العميل');
    return withTransaction(() => {
      const customer = this.ensureCustomer(input.customerId);
      db.prepare(`UPDATE customers SET is_active = ? WHERE id = ?`).run(input.isActive ? 1 : 0, input.customerId);
      this.auditService.record({
        actorUserId: input.actorUserId,
        actionType: input.isActive ? 'customer.activated' : 'customer.deactivated',
        moduleKey: 'Customers',
        entityType: 'customer',
        entityId: input.customerId,
        metadata: { beforeActive: Boolean(customer.is_active), afterActive: input.isActive },
        createdAt: new Date().toISOString()
      });
      return { customerId: input.customerId, isActive: input.isActive };
    });
  }

  addCustomerPayment(input: {
    customerId: string;
    amount: number;
    method: 'cash' | 'wallet' | 'card';
    actorUserId: string;
    note?: string;
    cashboxId?: string;
    walletId?: string;
    terminalId?: string;
  }) {
    this.permissionService.ensure(input.actorUserId, 'Customers', 'add_payment', 'ليس لديك صلاحية تسجيل سداد عميل');
    if (Number(input.amount ?? 0) <= 0) throw new Error('مبلغ السداد يجب أن يكون أكبر من صفر');
    return withTransaction(() => {
      const createdAt = new Date().toISOString();
      const customer = this.ensureCustomer(input.customerId);
      this.businessRulesService.assertCustomerPaymentAllowed(Number(customer.balance ?? 0), Number(input.amount));
      const paymentId = crypto.randomUUID();
      const nextBalance = this.customerAccountService.addEntry({
        customerId: input.customerId,
        entryType: 'credit',
        amount: Number(input.amount),
        refType: 'customer_payment',
        refId: paymentId,
        createdAt,
        createdBy: input.actorUserId
      });

      this.financialPostingService.postCustomerPayment({
        entityType: 'customer_payment',
        entityId: paymentId,
        amount: Number(input.amount),
        method: input.method,
        cashboxId: input.cashboxId || 'cashbox-main',
        walletId: input.walletId ?? null,
        terminalId: input.terminalId ?? null,
        note: input.method === 'cash'
          ? input.note?.trim() || 'سداد عميل'
          : input.note?.trim() || `سداد عميل عبر ماكينة${input.terminalId ? ` ${input.terminalId}` : ''}`,
        metadata: { customerId: input.customerId },
        createdAt,
        createdBy: input.actorUserId
      });

      this.auditService.record({
        actorUserId: input.actorUserId,
        actionType: 'customer.payment_added',
        moduleKey: 'Customers',
        entityType: 'customer',
        entityId: input.customerId,
        metadata: { paymentId, amount: input.amount, method: input.method, nextBalance, customerName: customer.name },
        createdAt
      });

      return { paymentId, nextBalance, createdAt };
    });
  }

  adjustLoyalty(input: { customerId: string; pointsDelta: number; reason: string; actorUserId: string }) {
    this.permissionService.ensure(input.actorUserId, 'Customers', 'adjust_loyalty', 'ليس لديك صلاحية تعديل نقاط الولاء');
    if (!Number.isFinite(Number(input.pointsDelta)) || Number(input.pointsDelta) === 0) throw new Error('فرق النقاط يجب ألا يساوي صفرًا');
    if (!input.reason.trim()) throw new Error('سبب تعديل النقاط مطلوب');
    return withTransaction(() => {
      const customer = this.ensureCustomer(input.customerId);
      const current = Number(customer.loyalty_points ?? 0);
      const delta = Math.trunc(Number(input.pointsDelta));
      const next = current + delta;
      if (next < 0) throw new Error('لا يمكن أن تصبح نقاط الولاء سالبة');
      db.prepare(`UPDATE customers SET loyalty_points = ? WHERE id = ?`).run(next, input.customerId);
      const createdAt = new Date().toISOString();
      db.prepare(`
        INSERT INTO loyalty_ledgers (id, customer_id, entry_type, points_delta, points_after, reason, ref_type, ref_id, created_at, created_by)
        VALUES (?, ?, ?, ?, ?, ?, 'manual_adjustment', ?, ?, ?)
      `).run(
        crypto.randomUUID(),
        input.customerId,
        delta > 0 ? 'credit' : 'debit',
        delta,
        next,
        input.reason.trim(),
        input.customerId,
        createdAt,
        input.actorUserId
      );
      this.auditService.record({
        actorUserId: input.actorUserId,
        actionType: 'customer.loyalty_adjusted',
        moduleKey: 'Customers',
        entityType: 'customer',
        entityId: input.customerId,
        metadata: { pointsDelta: delta, before: current, after: next, reason: input.reason },
        createdAt
      });
      return { customerId: input.customerId, pointsAfter: next };
    });
  }
}

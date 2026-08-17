import crypto from 'node:crypto';
import { db, withTransaction } from '../db/database.js';
import { AuditService } from './audit.service.js';
import { CustomerAccountService } from './customer-account.service.js';
import { WalletService } from './wallet.service.js';
import { RepairService } from './repair.service.js';
import { PermissionService } from './permission.service.js';
import { MessageIntelligenceService } from './marketing/message-intelligence.service.js';
import { MarketingCouponService } from './marketing/marketing-coupon.service.js';
import { WhatsAppService } from './whatsapp.service.js';
import { normalizeSalesPolicy } from './business-rules.service.js';
import type { MarketingCouponGoal, MarketingPersistedCoupon } from '../../shared/types/marketing.js';
import { isCustomerMarketingEligibleRow } from './customer-runtime.service.js';

function normalizeOptional(value?: string | null) {
  const normalized = value?.trim();
  return normalized ? normalized : null;
}

function applyCampaignTemplate(template: string, values: Record<string, unknown>) {
  return String(template ?? '').replace(/{{\s*([a-zA-Z0-9_]+)\s*}}/g, (_, key) => String(values[key] ?? ''));
}

function slugifyCatalog(value: string) {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || crypto.randomUUID().slice(0, 8);
}

function normalizeNumber(value: unknown, fallback = 0) {
  const parsed = Number(value ?? fallback);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function parseCampaignSegment(segmentJson?: string | null) {
  try {
    const parsed = JSON.parse(String(segmentJson || '{}')) as Record<string, unknown>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function normalizeCouponGoal(value: unknown): MarketingCouponGoal | null {
  const goal = String(value ?? '').trim();
  return COUPON_GOALS.includes(goal as MarketingCouponGoal) ? goal as MarketingCouponGoal : null;
}

function normalizeCampaignStatus(value: unknown): CampaignStatus {
  const status = String(value ?? '').trim();
  if (['draft', 'queued', 'sending', 'completed', 'failed', 'cancelled'].includes(status)) return status as CampaignStatus;
  if (status === 'ready') return 'queued';
  throw new Error('حالة الحملة غير مدعومة');
}

type MasterDataServiceDeps = {
  auditService?: AuditService;
  walletService?: WalletService;
  repairService?: RepairService;
  permissionService?: PermissionService;
  customerAccountService?: CustomerAccountService;
  messageIntelligenceService?: MessageIntelligenceService;
  marketingCouponService?: MarketingCouponService;
  whatsAppService?: WhatsAppService;
};

type CampaignStatus = 'draft' | 'queued' | 'sending' | 'completed' | 'failed' | 'cancelled';

type CampaignAudienceCustomer = {
  id: string;
  name: string;
  customerType: string | null;
  balance: number;
  loyaltyPoints: number;
  whatsapp: string;
  tagsJson: string;
  isActive: number;
  customerMode?: string | null;
  isAnonymous?: number;
  isQuickCustomer?: number;
  marketingOptIn?: number;
};

type GeneratedCampaignMessage = {
  customer: CampaignAudienceCustomer;
  text: string;
  tone: string;
  reasonInternal: string;
  confidence: number;
  coupon: MarketingPersistedCoupon | null;
};

const COUPON_GOALS: MarketingCouponGoal[] = ['winback', 'basket_expansion', 'inventory_flush', 'premium_upgrade', 'margin_safe', 'time_limited'];

export class MasterDataService {
  private readonly auditService: AuditService;
  private readonly walletService: WalletService;
  private readonly repairService: RepairService;
  private readonly permissionService: PermissionService;
  private readonly customerAccountService: CustomerAccountService;
  private readonly messageIntelligenceService: MessageIntelligenceService;
  private readonly marketingCouponService: MarketingCouponService;
  private readonly whatsAppService: WhatsAppService;

  constructor(deps: MasterDataServiceDeps = {}) {
    this.auditService = deps.auditService ?? new AuditService();
    this.walletService = deps.walletService ?? new WalletService();
    this.repairService = deps.repairService ?? new RepairService();
    this.permissionService = deps.permissionService ?? new PermissionService();
    this.customerAccountService = deps.customerAccountService ?? new CustomerAccountService();
    this.messageIntelligenceService = deps.messageIntelligenceService ?? new MessageIntelligenceService();
    this.marketingCouponService = deps.marketingCouponService ?? new MarketingCouponService();
    this.whatsAppService = deps.whatsAppService ?? new WhatsAppService(this.auditService);
  }

  createCategory(input: { name: string; slug: string; parentId?: string | null; actorUserId: string }) {
    this.permissionService.ensure(input.actorUserId, 'Categories', 'create', 'ليس لديك صلاحية إنشاء قسم');
    if (!input.name.trim()) throw new Error('اسم القسم مطلوب');
    if (!input.slug.trim()) throw new Error('Slug القسم مطلوب');

    return withTransaction(() => {
      const categoryId = crypto.randomUUID();
      const createdAt = new Date().toISOString();
      db.prepare(`
        INSERT INTO categories (id, parent_id, name, slug, created_at)
        VALUES (?, ?, ?, ?, ?)
      `).run(categoryId, normalizeOptional(input.parentId), input.name.trim(), input.slug.trim(), createdAt);

      this.auditService.record({
        actorUserId: input.actorUserId,
        actionType: 'category.created',
        moduleKey: 'Categories',
        entityType: 'category',
        entityId: categoryId,
        metadata: input,
        createdAt
      });

      return { categoryId, createdAt };
    });
  }

  createSupplier(input: { code: string; name: string; phone?: string; whatsapp?: string; openingBalance?: number; actorUserId: string }) {
    this.permissionService.ensure(input.actorUserId, 'Suppliers', 'create', 'ليس لديك صلاحية إنشاء مورد');
    if (!input.code.trim()) throw new Error('كود المورد مطلوب');
    if (!input.name.trim()) throw new Error('اسم المورد مطلوب');

    return withTransaction(() => {
      const supplierId = crypto.randomUUID();
      const createdAt = new Date().toISOString();
      const openingBalance = Number(input.openingBalance ?? 0);
      db.prepare(`
        INSERT INTO suppliers (id, code, name, phone, whatsapp, balance, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(
        supplierId,
        input.code.trim(),
        input.name.trim(),
        normalizeOptional(input.phone),
        normalizeOptional(input.whatsapp),
        openingBalance,
        createdAt
      );

      if (openingBalance !== 0) {
        db.prepare(`
          INSERT INTO supplier_ledgers (id, supplier_id, entry_type, amount, balance_after, ref_type, ref_id, created_at, created_by)
          VALUES (?, ?, ?, ?, ?, 'opening_balance', ?, ?, ?)
        `).run(
          crypto.randomUUID(),
          supplierId,
          openingBalance >= 0 ? 'credit' : 'debit',
          Math.abs(openingBalance),
          openingBalance,
          supplierId,
          createdAt,
          input.actorUserId
        );
      }

      this.auditService.record({
        actorUserId: input.actorUserId,
        actionType: 'supplier.created',
        moduleKey: 'Suppliers',
        entityType: 'supplier',
        entityId: supplierId,
        metadata: input,
        createdAt
      });

      return { supplierId, createdAt };
    });
  }

  createTerminal(input: { code: string; name: string; provider: string; actorUserId: string }) {
    this.permissionService.ensure(input.actorUserId, 'Terminals', 'create', 'ليس لديك صلاحية إنشاء ماكينة');
    if (!input.code.trim()) throw new Error('كود الماكينة مطلوب');
    if (!input.name.trim()) throw new Error('اسم الماكينة مطلوب');
    if (!input.provider.trim()) throw new Error('مزود الماكينة مطلوب');

    return withTransaction(() => {
      const terminalId = crypto.randomUUID();
      const createdAt = new Date().toISOString();
      db.prepare(`
        INSERT INTO terminals (id, code, name, provider, is_active)
        VALUES (?, ?, ?, ?, 1)
      `).run(terminalId, input.code.trim(), input.name.trim(), input.provider.trim());

      this.auditService.record({
        actorUserId: input.actorUserId,
        actionType: 'terminal.created',
        moduleKey: 'Terminals',
        entityType: 'terminal',
        entityId: terminalId,
        metadata: input,
        createdAt
      });

      return { terminalId, createdAt };
    });
  }

  createRepair(input: {
    customerId?: string | null;
    deviceName: string;
    issueDescription: string;
    estimatedCost: number;
    depositAmount?: number;
    actorUserId: string;
  }) {
    this.permissionService.ensure(input.actorUserId, 'Repairs', 'create', 'ليس لديك صلاحية إنشاء أمر صيانة');
    if (!input.deviceName.trim()) throw new Error('اسم الجهاز مطلوب');
    if (!input.issueDescription.trim()) throw new Error('وصف العطل مطلوب');
    if (Number(input.estimatedCost ?? 0) <= 0) throw new Error('التكلفة التقديرية يجب أن تكون أكبر من صفر');
    if (Number(input.depositAmount ?? 0) < 0) throw new Error('العربون لا يمكن أن يكون سالبًا');
    if (Number(input.depositAmount ?? 0) > Number(input.estimatedCost ?? 0)) throw new Error('العربون لا يمكن أن يتجاوز التكلفة التقديرية');

    return withTransaction(() => {
      const repairId = crypto.randomUUID();
      const createdAt = new Date().toISOString();
      const repairNo = `REP-${Date.now()}`;
      db.prepare(`
        INSERT INTO repairs (
          id, repair_no, customer_id, device_name, issue_description, status, estimated_cost, deposit_amount, created_at
        ) VALUES (?, ?, ?, ?, ?, 'received', ?, ?, ?)
      `).run(
        repairId,
        repairNo,
        normalizeOptional(input.customerId),
        input.deviceName.trim(),
        input.issueDescription.trim(),
        input.estimatedCost,
        Number(input.depositAmount ?? 0),
        createdAt
      );

      db.prepare(`
        INSERT INTO repair_status_history (id, repair_id, old_status, new_status, note, changed_at, changed_by)
        VALUES (?, ?, NULL, 'received', ?, ?, ?)
      `).run(
        crypto.randomUUID(),
        repairId,
        'استلام أمر الصيانة',
        createdAt,
        input.actorUserId
      );
      if (Number(input.depositAmount ?? 0) > 0) {
        this.repairService.addPayment({
          repairId,
          amount: Number(input.depositAmount ?? 0),
          method: 'cash',
          cashboxId: 'cashbox-main',
          userId: input.actorUserId,
          note: 'دفعة عربون أولية'
        });
      }

      this.auditService.record({
        actorUserId: input.actorUserId,
        actionType: 'repair.created',
        moduleKey: 'Repairs',
        entityType: 'repair',
        entityId: repairId,
        metadata: input,
        createdAt
      });

      return { repairId, repairNo, createdAt };
    });
  }

  changeRepairStatus(input: {
    repairId: string;
    newStatus: 'received' | 'diagnosing' | 'repairing' | 'ready' | 'delivered';
    note?: string;
    actorUserId: string;
  }) {
    return withTransaction(() => {
      const repair = db.prepare(`SELECT status FROM repairs WHERE id = ?`).get(input.repairId) as { status: string } | undefined;
      if (!repair) throw new Error('أمر الصيانة غير موجود');
      const changedAt = new Date().toISOString();
      db.prepare(`UPDATE repairs SET status = ? WHERE id = ?`).run(input.newStatus, input.repairId);
      db.prepare(`
        INSERT INTO repair_status_history (id, repair_id, old_status, new_status, note, changed_at, changed_by)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(crypto.randomUUID(), input.repairId, repair.status, input.newStatus, normalizeOptional(input.note), changedAt, input.actorUserId);

      this.repairService.changeStatus({
        repairId: input.repairId,
        oldStatus: repair.status,
        newStatus: input.newStatus,
        note: input.note,
        userId: input.actorUserId
      });

      return { repairId: input.repairId, oldStatus: repair.status, newStatus: input.newStatus, changedAt };
    });
  }


  addRepairPayment(input: {
    repairId: string;
    amount: number;
    method: 'cash' | 'wallet' | 'card';
    note?: string;
    cashboxId?: string;
    walletId?: string;
    terminalId?: string;
    actorUserId: string;
  }) {
    return this.repairService.addPayment({
      repairId: input.repairId,
      amount: Number(input.amount ?? 0),
      method: input.method,
      note: input.note,
      cashboxId: input.cashboxId,
      walletId: input.walletId,
      terminalId: input.terminalId,
      userId: input.actorUserId
    });
  }

  createCampaign(input: {
    name: string;
    templateId: string;
    segmentJson: string;
    couponGoal?: MarketingCouponGoal;
    actorUserId: string;
  }) {
    if (!input.name.trim()) throw new Error('اسم الحملة مطلوب');
    if (!input.templateId.trim()) throw new Error('قالب الرسالة مطلوب');

    return withTransaction(() => {
      const campaignId = crypto.randomUUID();
      const createdAt = new Date().toISOString();
      const segment = parseCampaignSegment(input.segmentJson);
      const couponGoal = normalizeCouponGoal(input.couponGoal ?? segment.couponGoal);
      const segmentJson = JSON.stringify({ ...segment, ...(couponGoal ? { couponGoal } : {}) });
      db.prepare(`
        INSERT INTO marketing_campaigns (id, name, segment_json, template_id, status, created_at)
        VALUES (?, ?, ?, ?, 'draft', ?)
      `).run(campaignId, input.name.trim(), segmentJson, input.templateId.trim(), createdAt);

      this.auditService.record({
        actorUserId: input.actorUserId,
        actionType: 'marketing.campaign_created',
        moduleKey: 'Marketing',
        entityType: 'marketing_campaign',
        entityId: campaignId,
        metadata: input,
        createdAt
      });

      return { campaignId, createdAt };
    });
  }


  updateCampaignStatus(input: { campaignId: string; status: string; actorUserId: string }) {
    this.permissionService.ensure(input.actorUserId, 'Marketing', 'manage', 'ليس لديك صلاحية تعديل حالة الحملات');
    const status = normalizeCampaignStatus(input.status);
    db.prepare(`UPDATE marketing_campaigns SET status = ? WHERE id = ?`).run(status, input.campaignId);
    this.auditService.record({ actorUserId: input.actorUserId, actionType: 'marketing.campaign_status_updated', moduleKey: 'Marketing', entityType: 'marketing_campaign', entityId: input.campaignId, metadata: { status }, createdAt: new Date().toISOString() });
    return { campaignId: input.campaignId, status };
  }

  private async executeCampaignLegacy(input: { campaignId: string; actorUserId: string }) {
    this.permissionService.ensure(input.actorUserId, 'Marketing', 'manage', 'ليس لديك صلاحية تنفيذ الحملات');

    const campaign = db.prepare(`SELECT mc.id, mc.name, mc.segment_json as segmentJson, mc.template_id as templateId, mt.body_text as bodyText FROM marketing_campaigns mc LEFT JOIN message_templates mt ON mt.id = mc.template_id WHERE mc.id = ?`).get(input.campaignId) as any;
    if (!campaign) throw new Error('الحملة غير موجودة');

    const segment = campaign.segmentJson ? JSON.parse(campaign.segmentJson) : {};
    const customerType = String(segment.customerType || segment.type || '').trim();
    const tag = String(segment.tag || '').trim();
    const minBalance = Number(segment.minBalance || 0);
    const minPoints = Number(segment.minPoints || 0);
    const onlyPositiveBalance = Number(segment.onlyPositiveBalance || 0) === 1;
    const products = Array.isArray(segment.productNames) ? segment.productNames.filter(Boolean).map((value: unknown) => String(value).trim()).filter(Boolean) : [];

    const customers = (db.prepare(`
      SELECT id, name, customer_type as customerType, balance, loyalty_points as loyaltyPoints,
             COALESCE(whatsapp, phone, '') as whatsapp, COALESCE(tags_json, '[]') as tagsJson, is_active as isActive,
             customer_mode as customerMode, is_anonymous as isAnonymous, is_quick_customer as isQuickCustomer,
             marketing_opt_in as marketingOptIn
      FROM customers
      ORDER BY created_at DESC
    `).all() as CampaignAudienceCustomer[])
      .filter((row) => isCustomerMarketingEligibleRow(row))
      .filter((row) => Number(row.isActive ?? 1) === 1)
      .filter((row) => Boolean(String(row.whatsapp || '').trim()))
      .filter((row) => !customerType || row.customerType === customerType)
      .filter((row) => Number(row.balance ?? 0) >= minBalance)
      .filter((row) => Number(row.loyaltyPoints ?? 0) >= minPoints)
      .filter((row) => !onlyPositiveBalance || Number(row.balance ?? 0) > 0)
      .filter((row) => {
        if (!tag) return true;
        try { return (JSON.parse(row.tagsJson || '[]') as string[]).includes(tag); } catch { return false; }
      });

    const insertLog = db.prepare(`INSERT INTO marketing_logs (id, campaign_id, customer_id, channel, send_status, created_at) VALUES (?, ?, ?, 'whatsapp', ?, ?)`);
    const createdAt = new Date().toISOString();
    const errors: string[] = [];
    let queuedCount = 0;
    let failedCount = 0;

    const templateBody = String(campaign.bodyText || campaign.name || '');
    const safeCampaignName = String(campaign.name || 'حملة تسويقية');

    for (const customer of customers) {
      try {
        const messageBody = applyCampaignTemplate(templateBody, {
          name: customer.name,
          balance: Number(customer.balance || 0).toFixed(2),
          points: Number(customer.loyaltyPoints || 0),
          campaign: campaign.name,
          products: products.length ? products.join('، ') : ''
        }).trim();

        const couponGoal = String(segment.couponGoal || '').trim() as any;
        const coupon = couponGoal
          ? this.marketingCouponService.suggestCouponForCustomer({
              customerId: customer.id,
              goal: couponGoal,
              campaignId: input.campaignId,
              actorUserId: input.actorUserId
            })
          : null;

        const couponText = coupon
          ? `

رمز الكوبون الخاص بك: ${coupon.couponCode}
خصم ${coupon.discountValue}% على ${coupon.targetReason}
${coupon.reason}`
          : '';

        await this.messageIntelligenceService.queueSmartWhatsAppMessage({
          customerId: customer.id,
          messageType: 'coupon_offer',
          couponGoal: couponGoal || undefined,
          actorUserId: input.actorUserId,
          campaignId: input.campaignId,
          sourceModule: 'marketing.campaign',
          messageOverride: `${messageBody}${couponText}`
        });

        insertLog.run(crypto.randomUUID(), input.campaignId, customer.id, 'whatsapp', 'queued', createdAt);
        queuedCount += 1;
      } catch (error) {
        const reason = error instanceof Error ? error.message : 'خطأ غير معروف أثناء جدولة الرسالة';
        insertLog.run(crypto.randomUUID(), input.campaignId, customer.id, 'whatsapp', 'failed', createdAt);
        failedCount += 1;
        errors.push(reason);
      }
    }

    const campaignStatus = queuedCount > 0 ? 'completed' : 'draft';
    db.prepare(`UPDATE marketing_campaigns SET status = ? WHERE id = ?`).run(campaignStatus, input.campaignId);

    this.auditService.record({
      actorUserId: input.actorUserId,
      actionType: 'marketing.campaign_executed',
      moduleKey: 'Marketing',
      entityType: 'marketing_campaign',
      entityId: input.campaignId,
      metadata: { audience: customers.length, queuedCount, failedCount, products },
      createdAt
    });

    return {
      campaignId: input.campaignId,
      audienceCount: customers.length,
      queuedCount,
      failedCount,
      errors: errors.slice(0, 5)
    };
  }

  private loadCampaign(campaignId: string) {
    const campaign = db.prepare(`
      SELECT mc.id, mc.name, mc.segment_json as segmentJson, mc.template_id as templateId, mt.body_text as bodyText
      FROM marketing_campaigns mc
      LEFT JOIN message_templates mt ON mt.id = mc.template_id
      WHERE mc.id = ?
    `).get(campaignId) as any;
    if (!campaign) throw new Error('الحملة غير موجودة');
    return campaign;
  }

  private resolveAudience(segmentJson: string): CampaignAudienceCustomer[] {
    const segment = parseCampaignSegment(segmentJson);
    const customerType = String(segment.customerType || segment.type || '').trim();
    const tag = String(segment.tag || '').trim();
    const tagIsCouponGoal = Boolean(normalizeCouponGoal(tag));
    const minBalance = Number(segment.minBalance || 0);
    const minPoints = Number(segment.minPoints || 0);
    const onlyPositiveBalance = Number(segment.onlyPositiveBalance || 0) === 1;
    const explicitCustomerIds = Array.isArray(segment.customerIds)
      ? new Set(segment.customerIds.map((value) => String(value)).filter(Boolean))
      : null;

    return (db.prepare(`
      SELECT id, name, customer_type as customerType, balance, loyalty_points as loyaltyPoints,
             COALESCE(whatsapp, phone, '') as whatsapp, COALESCE(tags_json, '[]') as tagsJson, is_active as isActive,
             customer_mode as customerMode, is_anonymous as isAnonymous, is_quick_customer as isQuickCustomer,
             marketing_opt_in as marketingOptIn
      FROM customers
      ORDER BY created_at DESC
    `).all() as CampaignAudienceCustomer[])
      .filter((row) => isCustomerMarketingEligibleRow(row))
      .filter((row) => Number(row.isActive ?? 1) === 1)
      .filter((row) => Boolean(String(row.whatsapp || '').trim()))
      .filter((row) => !explicitCustomerIds || explicitCustomerIds.has(row.id))
      .filter((row) => !customerType || row.customerType === customerType)
      .filter((row) => Number(row.balance ?? 0) >= minBalance)
      .filter((row) => Number(row.loyaltyPoints ?? 0) >= minPoints)
      .filter((row) => !onlyPositiveBalance || Number(row.balance ?? 0) > 0)
      .filter((row) => {
        if (!tag || tagIsCouponGoal) return true;
        try { return (JSON.parse(row.tagsJson || '[]') as string[]).includes(tag); } catch { return false; }
      });
  }

  private messageTypeForGoal(goal: MarketingCouponGoal | null) {
    if (goal === 'winback') return 'winback';
    if (goal === 'premium_upgrade') return 'upsell';
    if (goal === 'inventory_flush') return 'inventory_alert';
    if (goal === 'basket_expansion') return 'reengagement';
    return 'coupon_offer';
  }

  private generateMessageForEachCustomer(input: {
    campaign: { id: string; name: string; segmentJson: string };
    customers: CampaignAudienceCustomer[];
    actorUserId: string;
  }) {
    const segment = parseCampaignSegment(input.campaign.segmentJson);
    const couponGoal = normalizeCouponGoal(segment.couponGoal || segment.tag);
    const messageType = this.messageTypeForGoal(couponGoal);
    const messages: GeneratedCampaignMessage[] = [];
    const failures: Array<{ customerId: string; customerName: string; reason: string }> = [];

    for (const customer of input.customers) {
      try {
        const generated = this.messageIntelligenceService.generateMessageForCustomer({
          customerId: customer.id,
          messageType,
          couponGoal: couponGoal ?? undefined,
          campaignId: input.campaign.id,
          actorUserId: input.actorUserId,
          additionalContext: input.campaign.name
        });
        messages.push({
          customer,
          text: generated.text || generated.body,
          tone: generated.tone,
          reasonInternal: generated.reasonInternal,
          confidence: generated.confidence,
          coupon: generated.couponRecommendation && 'id' in generated.couponRecommendation
            ? generated.couponRecommendation as MarketingPersistedCoupon
            : null
        });
      } catch (error) {
        failures.push({
          customerId: customer.id,
          customerName: customer.name,
          reason: error instanceof Error ? error.message : 'تعذر توليد رسالة العميل'
        });
      }
    }

    return { messages, failures };
  }

  private insertMarketingLog(input: {
    campaignId: string;
    customerId: string;
    status: string;
    createdAt: string;
    queueId?: string | null;
    messageBody?: string | null;
    failureReason?: string | null;
    couponId?: string | null;
    couponCode?: string | null;
  }) {
    db.prepare(`
      INSERT INTO marketing_logs (
        id, campaign_id, customer_id, channel, send_status, created_at,
        queue_id, message_body, failure_reason, coupon_id, coupon_code
      ) VALUES (?, ?, ?, 'whatsapp', ?, ?, ?, ?, ?, ?, ?)
    `).run(
      crypto.randomUUID(),
      input.campaignId,
      input.customerId,
      input.status,
      input.createdAt,
      input.queueId ?? null,
      input.messageBody ?? null,
      input.failureReason ?? null,
      input.couponId ?? null,
      input.couponCode ?? null
    );
  }

  private createQueueJobs(input: {
    campaignId: string;
    actorUserId: string;
    messages: GeneratedCampaignMessage[];
    createdAt: string;
  }) {
    const queueJobs: Array<{ customerId: string; queueId: string; deduped: boolean; couponCode?: string | null }> = [];
    const failures: Array<{ customerId: string; customerName: string; reason: string }> = [];

    for (const item of input.messages) {
      try {
        const result = this.whatsAppService.queueMessage({
          phone: item.customer.whatsapp,
          message: item.text,
          entityType: 'customer',
          entityId: item.customer.id,
          recipientName: item.customer.name,
          actorUserId: input.actorUserId,
          messageType: 'marketing_campaign',
          sourceModule: `marketing.campaign:${input.campaignId}`,
          dedupeKey: `marketing_campaign:${input.campaignId}:${item.customer.id}`
        });
        if (item.coupon) {
          this.marketingCouponService.activateCoupon({ couponId: item.coupon.id, actorUserId: input.actorUserId });
        }
        this.insertMarketingLog({
          campaignId: input.campaignId,
          customerId: item.customer.id,
          status: 'queued',
          createdAt: input.createdAt,
          queueId: result.queueId,
          messageBody: item.text,
          couponId: item.coupon?.id ?? null,
          couponCode: item.coupon?.couponCode ?? null
        });
        queueJobs.push({
          customerId: item.customer.id,
          queueId: result.queueId,
          deduped: Boolean(result.deduped),
          couponCode: item.coupon?.couponCode ?? null
        });
      } catch (error) {
        const reason = error instanceof Error ? error.message : 'تعذر إدخال الرسالة في طابور واتساب';
        this.insertMarketingLog({
          campaignId: input.campaignId,
          customerId: item.customer.id,
          status: 'failed',
          createdAt: input.createdAt,
          messageBody: item.text,
          failureReason: reason,
          couponId: item.coupon?.id ?? null,
          couponCode: item.coupon?.couponCode ?? null
        });
        failures.push({ customerId: item.customer.id, customerName: item.customer.name, reason });
      }
    }

    return { queueJobs, failures };
  }

  async executeCampaign(input: { campaignId: string; actorUserId: string }) {
    this.permissionService.ensure(input.actorUserId, 'Marketing', 'manage', 'ليست لديك صلاحية تنفيذ الحملات');

    const campaign = this.loadCampaign(input.campaignId);
    const customers = this.resolveAudience(campaign.segmentJson);
    const createdAt = new Date().toISOString();
    const status = await this.whatsAppService.getStatus();
    const offlineWarning = 'واتساب غير متصل. تم حفظ الحملة كمسودة ولم تدخل الطابور.';

    if (!status.connected) {
      db.prepare(`UPDATE marketing_campaigns SET status = 'draft' WHERE id = ?`).run(input.campaignId);
      this.auditService.record({
        actorUserId: input.actorUserId,
        actionType: 'marketing.campaign_queue_skipped',
        moduleKey: 'Marketing',
        entityType: 'marketing_campaign',
        entityId: input.campaignId,
        metadata: { audience: customers.length, reason: offlineWarning, whatsappState: status.state },
        createdAt
      });
      return {
        campaignId: input.campaignId,
        campaignStatus: 'draft' as CampaignStatus,
        audienceCount: customers.length,
        generatedCount: 0,
        queuedCount: 0,
        failedCount: customers.length,
        dedupedCount: 0,
        warning: offlineWarning,
        failureReasons: customers.length ? [{ reason: offlineWarning, count: customers.length }] : [{ reason: offlineWarning, count: 0 }],
        errors: [offlineWarning],
        queueJobs: []
      };
    }

    db.prepare(`UPDATE marketing_campaigns SET status = 'sending' WHERE id = ?`).run(input.campaignId);
    const generation = this.generateMessageForEachCustomer({
      campaign,
      customers,
      actorUserId: input.actorUserId
    });

    for (const failure of generation.failures) {
      this.insertMarketingLog({
        campaignId: input.campaignId,
        customerId: failure.customerId,
        status: 'failed',
        createdAt,
        failureReason: failure.reason
      });
    }

    const queueResult = this.createQueueJobs({
      campaignId: input.campaignId,
      actorUserId: input.actorUserId,
      messages: generation.messages,
      createdAt
    });

    const failures = [...generation.failures, ...queueResult.failures];
    const queuedCount = queueResult.queueJobs.length;
    const failedCount = failures.length;
    const dedupedCount = queueResult.queueJobs.filter((job) => job.deduped).length;
    const campaignStatus: CampaignStatus = queuedCount > 0 ? 'queued' : (failedCount > 0 || customers.length === 0 ? 'failed' : 'draft');
    db.prepare(`UPDATE marketing_campaigns SET status = ? WHERE id = ?`).run(campaignStatus, input.campaignId);

    this.auditService.record({
      actorUserId: input.actorUserId,
      actionType: 'marketing.campaign_executed',
      moduleKey: 'Marketing',
      entityType: 'marketing_campaign',
      entityId: input.campaignId,
      metadata: {
        audience: customers.length,
        generatedCount: generation.messages.length,
        queuedCount,
        failedCount,
        dedupedCount,
        queueTable: 'whatsapp_queue'
      },
      createdAt
    });

    return {
      campaignId: input.campaignId,
      campaignStatus,
      audienceCount: customers.length,
      generatedCount: generation.messages.length,
      queuedCount,
      failedCount,
      dedupedCount,
      warning: null,
      failureReasons: failures.slice(0, 10).map((failure) => ({
        customerId: failure.customerId,
        customerName: failure.customerName,
        reason: failure.reason
      })),
      errors: failures.slice(0, 5).map((failure) => failure.reason),
      queueJobs: queueResult.queueJobs,
      sampleMessages: generation.messages.slice(0, 3).map((item) => ({
        customerId: item.customer.id,
        text: item.text,
        couponCode: item.coupon?.couponCode ?? null,
        confidence: item.confidence,
        reasonInternal: item.reasonInternal
      }))
    };
  }

  updateSetting(input: { key: string; value: unknown; actorUserId: string }) {
    if (!input.key.trim()) throw new Error('مفتاح الإعداد مطلوب');
    return withTransaction(() => {
      this.permissionService.ensure(input.actorUserId, 'Settings', 'manage', 'ليس لديك صلاحية تعديل الإعدادات');
      const normalizedKey = input.key.trim();
      const updatedAt = new Date().toISOString();
      let normalizedValue = input.value;
      if (normalizedKey === 'sales.policy') {
        normalizedValue = normalizeSalesPolicy((input.value && typeof input.value === 'object' ? input.value : {}) as Record<string, unknown>);
      }
      db.prepare(`
        INSERT INTO app_settings (key, value_json, updated_at)
        VALUES (?, ?, ?)
        ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at
      `).run(normalizedKey, JSON.stringify(normalizedValue), updatedAt);

      this.auditService.record({
        actorUserId: input.actorUserId,
        actionType: 'settings.updated',
        moduleKey: 'Settings',
        entityType: 'setting',
        entityId: normalizedKey,
        metadata: { value: normalizedValue },
        createdAt: updatedAt
      });

      return { key: normalizedKey, updatedAt };
    });
  }


  createProduct(input: {
    sku: string;
    name: string;
    shortName?: string | null;
    categoryId?: string | null;
    productType?: string | null;
    unitName?: string | null;
    purchaseUnitName?: string | null;
    saleUnitName?: string | null;
    brandName?: string | null;
    supplierName?: string | null;
    priceRetail: number;
    priceWholesale?: number | null;
    costPrice?: number | null;
    taxRate?: number | null;
    minStock?: number | null;
    reorderQty?: number | null;
    openingQty?: number | null;
    barcode?: string | null;
    alternateBarcode?: string | null;
    shelfCode?: string | null;
    originCountry?: string | null;
    unitSizeValue?: number | null;
    unitSizeUnit?: string | null;
    packageUnitsCount?: number | null;
    requiresExpiry?: boolean;
    requiresBatchNo?: boolean;
    allowPriceOverride?: boolean;
    isFeatured?: boolean;
    isActive?: boolean;
    notes?: string | null;
    actorUserId: string;
  }) {
    this.permissionService.ensure(input.actorUserId, 'products', 'create', 'ليس لديك صلاحية إنشاء منتج');
    const sku = String(input.sku ?? '').trim().toUpperCase();
    const name = String(input.name ?? '').trim();
    if (!sku) throw new Error('SKU المنتج مطلوب');
    if (!name) throw new Error('اسم المنتج مطلوب');
    const priceRetail = normalizeNumber(input.priceRetail, 0);
    const priceWholesale = normalizeNumber(input.priceWholesale, priceRetail);
    const costPrice = normalizeNumber(input.costPrice, 0);
    const taxRate = normalizeNumber(input.taxRate, 0);
    const minStock = normalizeNumber(input.minStock, 0);
    const reorderQty = normalizeNumber(input.reorderQty, 0);
    const openingQty = normalizeNumber(input.openingQty, 0);
    const unitSizeValue = input.unitSizeValue == null ? null : normalizeNumber(input.unitSizeValue, 0);
    const packageUnitsCount = normalizeNumber(input.packageUnitsCount, 1);
    if (priceRetail < 0 || priceWholesale < 0 || costPrice < 0 || minStock < 0 || reorderQty < 0 || openingQty < 0) throw new Error('لا يمكن استخدام قيم سالبة في بيانات المنتج');
    if (taxRate < 0 || taxRate > 100) throw new Error('نسبة الضريبة يجب أن تكون بين 0 و100');
    if (packageUnitsCount <= 0) throw new Error('عدد وحدات العبوة يجب أن يكون أكبر من صفر');
    const barcode = normalizeOptional(input.barcode);
    const alternateBarcode = normalizeOptional(input.alternateBarcode);
    return withTransaction(() => {
      const existingSku = db.prepare(`SELECT id FROM products WHERE sku = ? LIMIT 1`).get(sku) as { id: string } | undefined;
      if (existingSku) throw new Error('هذا الـ SKU مستخدم بالفعل');
      if (barcode) {
        const barcodeOwner = db.prepare(`SELECT product_id as productId FROM product_barcodes WHERE code = ? LIMIT 1`).get(barcode) as { productId: string } | undefined;
        if (barcodeOwner) throw new Error('الباركود الأساسي مستخدم بالفعل');
      }
      if (alternateBarcode) {
        const altOwner = db.prepare(`SELECT id FROM products WHERE alternate_barcode = ? LIMIT 1`).get(alternateBarcode) as { id: string } | undefined;
        if (altOwner) throw new Error('الباركود البديل مستخدم بالفعل');
      }
      const ts = new Date().toISOString();
      const productId = crypto.randomUUID();
      let categoryId = normalizeOptional(input.categoryId);
      if (categoryId) {
        const category = db.prepare(`SELECT id FROM categories WHERE id = ? LIMIT 1`).get(categoryId) as { id: string } | undefined;
        if (!category) throw new Error('القسم المحدد غير موجود');
      }
      db.prepare(`
        INSERT INTO products (
          id, sku, name, short_name, category_id, product_type, unit_name, purchase_unit_name, sale_unit_name,
          brand_name, supplier_name, price_retail, price_wholesale, cost_price, tax_rate, min_stock, reorder_qty,
          shelf_code, unit_size_value, unit_size_unit, package_units_count, alternate_barcode, origin_country,
          requires_expiry, requires_batch_no, allow_price_override, is_featured, is_active, notes, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        productId,
        sku,
        name,
        normalizeOptional(input.shortName),
        categoryId,
        normalizeOptional(input.productType) ?? 'standard',
        normalizeOptional(input.unitName) ?? 'قطعة',
        normalizeOptional(input.purchaseUnitName) ?? normalizeOptional(input.unitName) ?? 'قطعة',
        normalizeOptional(input.saleUnitName) ?? normalizeOptional(input.unitName) ?? 'قطعة',
        normalizeOptional(input.brandName),
        normalizeOptional(input.supplierName),
        priceRetail,
        priceWholesale,
        costPrice,
        taxRate,
        minStock,
        reorderQty,
        normalizeOptional(input.shelfCode),
        unitSizeValue,
        normalizeOptional(input.unitSizeUnit),
        packageUnitsCount,
        alternateBarcode,
        normalizeOptional(input.originCountry),
        input.requiresExpiry ? 1 : 0,
        input.requiresBatchNo ? 1 : 0,
        input.allowPriceOverride ? 1 : 0,
        input.isFeatured ? 1 : 0,
        input.isActive === false ? 0 : 1,
        normalizeOptional(input.notes),
        ts,
        ts
      );
      if (barcode) {
        db.prepare(`INSERT INTO product_barcodes (id, product_id, code, code_type, is_primary) VALUES (?, ?, ?, 'CODE128', 1)`)
          .run(crypto.randomUUID(), productId, barcode);
      }
      const warehouse = db.prepare(`SELECT id FROM warehouses WHERE code = 'MAIN' LIMIT 1`).get() as { id: string } | undefined
        ?? db.prepare(`SELECT id FROM warehouses ORDER BY rowid ASC LIMIT 1`).get() as { id: string } | undefined;
      if (!warehouse) throw new Error('لا يوجد مخزن افتراضي لإنشاء المنتج');
      db.prepare(`INSERT INTO inventory_balances (id, warehouse_id, product_id, qty_on_hand, qty_reserved) VALUES (?, ?, ?, ?, 0)`)
        .run(crypto.randomUUID(), warehouse.id, productId, openingQty);
      if (openingQty !== 0) {
        db.prepare(`
          INSERT INTO inventory_movements (id, warehouse_id, product_id, movement_type, qty_delta, ref_type, ref_id, cost_snapshot, created_at, created_by)
          VALUES (?, ?, ?, 'opening_balance', ?, 'product', ?, ?, ?, ?)
        `).run(crypto.randomUUID(), warehouse.id, productId, openingQty, productId, costPrice, ts, input.actorUserId);
      }
      this.auditService.record({
        actorUserId: input.actorUserId,
        actionType: 'product.created',
        moduleKey: 'products',
        entityType: 'product',
        entityId: productId,
        metadata: { sku, name, openingQty, categoryId, barcode },
        createdAt: ts
      });
      return { productId, createdAt: ts };
    });
  }

  updateProduct(input: {
    productId?: string;
    sku: string;
    name: string;
    shortName?: string | null;
    categoryId?: string | null;
    productType?: string | null;
    unitName?: string | null;
    purchaseUnitName?: string | null;
    saleUnitName?: string | null;
    brandName?: string | null;
    supplierName?: string | null;
    priceRetail: number;
    priceWholesale?: number | null;
    costPrice?: number | null;
    taxRate?: number | null;
    minStock?: number | null;
    reorderQty?: number | null;
    barcode?: string | null;
    alternateBarcode?: string | null;
    shelfCode?: string | null;
    originCountry?: string | null;
    unitSizeValue?: number | null;
    unitSizeUnit?: string | null;
    packageUnitsCount?: number | null;
    requiresExpiry?: boolean;
    requiresBatchNo?: boolean;
    allowPriceOverride?: boolean;
    isFeatured?: boolean;
    isActive?: boolean;
    notes?: string | null;
    actorUserId: string;
  }) {
    this.permissionService.ensure(input.actorUserId, 'products', 'edit', 'ليس لديك صلاحية تعديل المنتج');
    const productId = String(input.productId ?? '').trim();
    if (!productId) throw new Error('معرّف المنتج مطلوب');
    const sku = String(input.sku ?? '').trim().toUpperCase();
    const name = String(input.name ?? '').trim();
    if (!sku) throw new Error('SKU المنتج مطلوب');
    if (!name) throw new Error('اسم المنتج مطلوب');
    const priceRetail = normalizeNumber(input.priceRetail, 0);
    const priceWholesale = normalizeNumber(input.priceWholesale, priceRetail);
    const costPrice = normalizeNumber(input.costPrice, 0);
    const taxRate = normalizeNumber(input.taxRate, 0);
    const minStock = normalizeNumber(input.minStock, 0);
    const reorderQty = normalizeNumber(input.reorderQty, 0);
    const unitSizeValue = input.unitSizeValue == null ? null : normalizeNumber(input.unitSizeValue, 0);
    const packageUnitsCount = normalizeNumber(input.packageUnitsCount, 1);
    if (priceRetail < 0 || priceWholesale < 0 || costPrice < 0 || minStock < 0 || reorderQty < 0) throw new Error('لا يمكن استخدام قيم سالبة في بيانات المنتج');
    if (taxRate < 0 || taxRate > 100) throw new Error('نسبة الضريبة يجب أن تكون بين 0 و100');
    if (packageUnitsCount <= 0) throw new Error('عدد وحدات العبوة يجب أن يكون أكبر من صفر');
    const barcode = normalizeOptional(input.barcode);
    const alternateBarcode = normalizeOptional(input.alternateBarcode);
    return withTransaction(() => {
      const existing = db.prepare(`SELECT id, price_retail as oldRetail FROM products WHERE id = ? LIMIT 1`).get(productId) as { id: string; oldRetail: number } | undefined;
      if (!existing) throw new Error('المنتج غير موجود');
      const existingSku = db.prepare(`SELECT id FROM products WHERE sku = ? AND id <> ? LIMIT 1`).get(sku, productId) as { id: string } | undefined;
      if (existingSku) throw new Error('هذا الـ SKU مستخدم بالفعل');
      if (barcode) {
        const barcodeOwner = db.prepare(`SELECT product_id as productId FROM product_barcodes WHERE code = ? AND product_id <> ? LIMIT 1`).get(barcode, productId) as { productId: string } | undefined;
        if (barcodeOwner) throw new Error('الباركود الأساسي مستخدم بالفعل');
      }
      if (alternateBarcode) {
        const altOwner = db.prepare(`SELECT id FROM products WHERE alternate_barcode = ? AND id <> ? LIMIT 1`).get(alternateBarcode, productId) as { id: string } | undefined;
        if (altOwner) throw new Error('الباركود البديل مستخدم بالفعل');
      }
      const ts = new Date().toISOString();
      const categoryId = normalizeOptional(input.categoryId);
      if (categoryId) {
        const category = db.prepare(`SELECT id FROM categories WHERE id = ? LIMIT 1`).get(categoryId) as { id: string } | undefined;
        if (!category) throw new Error('القسم المحدد غير موجود');
      }
      db.prepare(`
        UPDATE products
        SET sku = ?, name = ?, short_name = ?, category_id = ?, product_type = ?, unit_name = ?, purchase_unit_name = ?, sale_unit_name = ?,
            brand_name = ?, supplier_name = ?, price_retail = ?, price_wholesale = ?, cost_price = ?, tax_rate = ?, min_stock = ?, reorder_qty = ?,
            shelf_code = ?, unit_size_value = ?, unit_size_unit = ?, package_units_count = ?, alternate_barcode = ?, origin_country = ?,
            requires_expiry = ?, requires_batch_no = ?, allow_price_override = ?, is_featured = ?, is_active = ?, notes = ?, updated_at = ?
        WHERE id = ?
      `).run(
        sku,
        name,
        normalizeOptional(input.shortName),
        categoryId,
        normalizeOptional(input.productType) ?? 'standard',
        normalizeOptional(input.unitName) ?? 'قطعة',
        normalizeOptional(input.purchaseUnitName) ?? normalizeOptional(input.unitName) ?? 'قطعة',
        normalizeOptional(input.saleUnitName) ?? normalizeOptional(input.unitName) ?? 'قطعة',
        normalizeOptional(input.brandName),
        normalizeOptional(input.supplierName),
        priceRetail,
        priceWholesale,
        costPrice,
        taxRate,
        minStock,
        reorderQty,
        normalizeOptional(input.shelfCode),
        unitSizeValue,
        normalizeOptional(input.unitSizeUnit),
        packageUnitsCount,
        alternateBarcode,
        normalizeOptional(input.originCountry),
        input.requiresExpiry ? 1 : 0,
        input.requiresBatchNo ? 1 : 0,
        input.allowPriceOverride ? 1 : 0,
        input.isFeatured ? 1 : 0,
        input.isActive === false ? 0 : 1,
        normalizeOptional(input.notes),
        ts,
        productId
      );
      db.prepare(`DELETE FROM product_barcodes WHERE product_id = ? AND is_primary = 1`).run(productId);
      if (barcode) {
        db.prepare(`INSERT INTO product_barcodes (id, product_id, code, code_type, is_primary) VALUES (?, ?, ?, 'CODE128', 1)`)
          .run(crypto.randomUUID(), productId, barcode);
      }
      if (Number(existing.oldRetail ?? 0) !== priceRetail) {
        db.prepare(`INSERT INTO product_price_history (id, product_id, old_retail, new_retail, changed_by, changed_at) VALUES (?, ?, ?, ?, ?, ?)`)
          .run(crypto.randomUUID(), productId, Number(existing.oldRetail ?? 0), priceRetail, input.actorUserId, ts);
      }
      this.auditService.record({
        actorUserId: input.actorUserId,
        actionType: 'product.updated',
        moduleKey: 'products',
        entityType: 'product',
        entityId: productId,
        metadata: { sku, name, categoryId, barcode },
        createdAt: ts
      });
      return { productId, updatedAt: ts };
    });
  }


  setProductActive(input: { productId?: string; isActive: boolean; actorUserId: string }) {
    this.permissionService.ensure(input.actorUserId, 'products', 'edit', 'ليس لديك صلاحية تعديل حالة المنتج');
    const productId = String(input.productId ?? '').trim();
    if (!productId) throw new Error('معرّف المنتج مطلوب');
    return withTransaction(() => {
      const existing = db.prepare(`SELECT id, name, COALESCE(is_active, 1) as isActive FROM products WHERE id = ? LIMIT 1`).get(productId) as { id: string; name: string; isActive: number } | undefined;
      if (!existing) throw new Error('المنتج غير موجود');
      if (!input.isActive) {
        const stockRow = db.prepare(`SELECT COALESCE(SUM(qty_on_hand), 0) as qty FROM inventory_balances WHERE product_id = ?`).get(productId) as { qty: number } | undefined;
        if (Math.abs(Number(stockRow?.qty ?? 0)) > 0.0001) throw new Error('لا يمكن أرشفة منتج ما زال له رصيد مخزني');
      }
      const ts = new Date().toISOString();
      db.prepare(`UPDATE products SET is_active = ?, updated_at = ? WHERE id = ?`).run(input.isActive ? 1 : 0, ts, productId);
      this.auditService.record({
        actorUserId: input.actorUserId,
        actionType: input.isActive ? 'product.reactivated' : 'product.archived',
        moduleKey: 'products',
        entityType: 'product',
        entityId: productId,
        metadata: { name: existing.name, isActive: input.isActive },
        createdAt: ts
      });
      return { productId, updatedAt: ts };
    });
  }

  deleteProduct(input: { productId?: string; actorUserId: string }) {
    this.permissionService.ensure(input.actorUserId, 'products', 'edit', 'ليس لديك صلاحية حذف المنتج');
    const productId = String(input.productId ?? '').trim();
    if (!productId) throw new Error('معرّف المنتج مطلوب');
    return withTransaction(() => {
      const existing = db.prepare(`SELECT id, name, sku FROM products WHERE id = ? LIMIT 1`).get(productId) as { id: string; name: string; sku: string } | undefined;
      if (!existing) throw new Error('المنتج غير موجود');
      const stockRow = db.prepare(`SELECT COALESCE(SUM(qty_on_hand), 0) as qty FROM inventory_balances WHERE product_id = ?`).get(productId) as { qty: number } | undefined;
      if (Math.abs(Number(stockRow?.qty ?? 0)) > 0.0001) throw new Error('لا يمكن حذف منتج ما زال له رصيد مخزني');
      const movements = db.prepare(`SELECT COUNT(*) as count FROM inventory_movements WHERE product_id = ?`).get(productId) as { count: number };
      if (Number(movements.count) > 0) throw new Error('لا يمكن حذف منتج له حركة مخزنية أو تاريخ تشغيلي');
      const sales = db.prepare(`SELECT COUNT(*) as count FROM sale_items WHERE product_id = ?`).get(productId) as { count: number };
      if (Number(sales.count) > 0) throw new Error('لا يمكن حذف منتج دخل في مبيعات فعلية');
      const purchaseItems = db.prepare(`SELECT COUNT(*) as count FROM purchase_items WHERE product_id = ?`).get(productId) as { count: number };
      if (Number(purchaseItems.count) > 0) throw new Error('لا يمكن حذف منتج دخل في مشتريات فعلية');
      db.prepare(`DELETE FROM product_marketing_assets WHERE product_id = ?`).run(productId);
      db.prepare(`DELETE FROM product_images WHERE product_id = ?`).run(productId);
      db.prepare(`DELETE FROM product_barcodes WHERE product_id = ?`).run(productId);
      db.prepare(`DELETE FROM inventory_balances WHERE product_id = ?`).run(productId);
      db.prepare(`DELETE FROM products WHERE id = ?`).run(productId);
      const ts = new Date().toISOString();
      this.auditService.record({
        actorUserId: input.actorUserId,
        actionType: 'product.deleted',
        moduleKey: 'products',
        entityType: 'product',
        entityId: productId,
        metadata: { name: existing.name, sku: existing.sku },
        createdAt: ts
      });
      return { productId, deletedAt: ts };
    });
  }

  transferWallet(input: {
    sourceWalletId: string;
    targetWalletId: string;
    amount: number;
    feeAmount?: number;
    referenceCode?: string;
    actorUserId: string;
  }) {
    if (input.sourceWalletId === input.targetWalletId) throw new Error('لا يمكن التحويل لنفس المحفظة');
    if (Number(input.amount) <= 0) throw new Error('قيمة التحويل غير صالحة');
    return this.walletService.transfer({
      sourceWalletId: input.sourceWalletId,
      targetWalletId: input.targetWalletId,
      amount: Number(input.amount),
      feeAmount: Number(input.feeAmount ?? 0),
      referenceCode: normalizeOptional(input.referenceCode) ?? undefined,
      userId: input.actorUserId
    });
  }
}

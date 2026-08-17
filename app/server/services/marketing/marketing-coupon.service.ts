import crypto from 'node:crypto';
import { db } from '../../db/database.js';
import type {
  CustomerMemoryProfile,
  MarketingCouponGoal,
  MarketingCouponRecommendation,
  MarketingPersistedCoupon
} from '../../../shared/types/marketing.js';
import { CouponEngineService } from './coupon-engine.service.js';
import { CustomerMemoryService } from './customer-memory.service.js';
import { MARKETING_CONFIG } from './marketing-config.js';
import { assertRealCustomerForMarketing, getCustomerRuntimeSnapshot } from '../customer-runtime.service.js';

function normalizeOptional(value?: string | null) {
  const normalized = value?.trim();
  return normalized ? normalized : null;
}

function buildCouponCode() {
  return `DMN-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

export class MarketingCouponService {
  constructor(
    private readonly couponEngineService = new CouponEngineService(),
    private readonly customerMemoryService = new CustomerMemoryService()
  ) {}

  private mapCouponRow(coupon: any): MarketingPersistedCoupon {
    return {
      id: coupon.id,
      customerId: coupon.customer_id ?? coupon.customerId,
      campaignId: coupon.campaign_id ?? coupon.campaignId ?? null,
      goal: coupon.goal,
      couponCode: coupon.coupon_code ?? coupon.couponCode,
      couponType: coupon.coupon_type ?? coupon.couponType,
      discountType: coupon.discount_type ?? coupon.discountType,
      discountValue: Number(coupon.discount_value ?? coupon.discountValue ?? 0),
      minBasketValue: Number(coupon.min_basket_value ?? coupon.minBasketValue ?? 0),
      expiresAt: coupon.expires_at ?? coupon.expiresAt ?? null,
      reason: coupon.reason,
      evidence: coupon.evidence_json || coupon.evidenceJson ? JSON.parse(String(coupon.evidence_json ?? coupon.evidenceJson)) : (coupon.evidence ?? []),
      expectedRevenue: Number(coupon.expected_revenue ?? coupon.expectedRevenue ?? 0),
      expectedMargin: Number(coupon.expected_margin ?? coupon.expectedMargin ?? 0),
      expectedProfitImpact: Number(coupon.expected_profit ?? coupon.expectedProfit ?? coupon.expectedProfitImpact ?? 0),
      riskScore: Number(coupon.risk_score ?? coupon.riskScore ?? 0),
      confidenceScore: Number(coupon.confidence_score ?? coupon.confidenceScore ?? 0),
      confidenceLevel: coupon.confidence_level ?? coupon.confidenceLevel,
      safetyLevel: coupon.safety_level ?? coupon.safetyLevel,
      marginSafety: coupon.margin_safety ?? coupon.marginSafety,
      inventoryImpact: coupon.inventory_impact ?? coupon.inventoryImpact,
      targetReason: coupon.target_reason ?? coupon.targetReason,
      recommendedMessage: coupon.recommended_message ?? coupon.recommendedMessage,
      warnings: coupon.warnings_json || coupon.warningsJson ? JSON.parse(String(coupon.warnings_json ?? coupon.warningsJson)) : (coupon.warnings ?? []),
      status: coupon.status,
      createdAt: coupon.created_at ?? coupon.createdAt,
      updatedAt: coupon.updated_at ?? coupon.updatedAt,
      createdBy: coupon.created_by ?? coupon.createdBy,
      usedSaleId: coupon.used_sale_id ?? coupon.usedSaleId ?? null,
      usedAt: coupon.used_at ?? coupon.usedAt ?? null
    };
  }

  private assertSafeRecommendation(recommendation: MarketingCouponRecommendation) {
    const minimumMargin = MARKETING_CONFIG.coupons.marginFloorPct;
    if (Number(recommendation.expectedMargin ?? 0) < minimumMargin || Number(recommendation.discountValue ?? 0) <= 0) {
      throw new Error('تم تقليل الخصم للحفاظ على هامش الربح، ولا يوجد كوبون آمن لهذا العميل حاليًا.');
    }
  }

  private inferGoalFromCustomer(customer: CustomerMemoryProfile, preferredGoal?: MarketingCouponGoal | null): MarketingCouponGoal {
    if (preferredGoal) return preferredGoal;
    if (customer.inactivityRisk.level === 'critical' || customer.inactivityRisk.level === 'high') return 'winback';
    if (customer.discountSensitivity === 'high') return 'time_limited';
    if (customer.averageOrderValue >= 1500 || customer.customerType === 'vip') return 'premium_upgrade';
    if (customer.favoriteProducts.length || customer.favoriteCategories.length) return 'basket_expansion';
    return 'margin_safe';
  }

  suggestCouponForCustomer(input: { customerId: string; goal: MarketingCouponGoal; campaignId?: string | null; actorUserId: string }): MarketingPersistedCoupon {
    assertRealCustomerForMarketing(input.customerId);
    const existing = db.prepare(`
      SELECT
        id,
        customer_id as customerId,
        campaign_id as campaignId,
        goal,
        coupon_code as couponCode,
        coupon_type as couponType,
        discount_type as discountType,
        discount_value as discountValue,
        min_basket_value as minBasketValue,
        expires_at as expiresAt,
        reason,
        evidence_json as evidenceJson,
        expected_revenue as expectedRevenue,
        expected_margin as expectedMargin,
        expected_profit as expectedProfit,
        risk_score as riskScore,
        confidence_score as confidenceScore,
        confidence_level as confidenceLevel,
        safety_level as safetyLevel,
        margin_safety as marginSafety,
        inventory_impact as inventoryImpact,
        target_reason as targetReason,
        recommended_message as recommendedMessage,
        warnings_json as warningsJson,
        status,
        created_at as createdAt,
        updated_at as updatedAt,
        created_by as createdBy
      FROM marketing_coupons
      WHERE customer_id = ?
        AND goal = ?
        AND status IN ('suggested', 'active')
      ORDER BY created_at DESC
      LIMIT 1
    `).get(input.customerId, input.goal) as any | undefined;

    if (existing) {
      if (input.campaignId && !existing.campaignId) {
        const now = new Date().toISOString();
        db.prepare(`UPDATE marketing_coupons SET campaign_id = ?, updated_at = ? WHERE id = ?`).run(input.campaignId, now, existing.id);
        existing.campaignId = input.campaignId;
        existing.updatedAt = now;
      }
      return this.mapCouponRow(existing);
    }

    const recommendation = this.couponEngineService.generateCouponForCustomer({
      customerId: input.customerId,
      goal: input.goal
    });
    this.assertSafeRecommendation(recommendation);
    const now = new Date().toISOString();
    const couponId = crypto.randomUUID();
    const couponCode = buildCouponCode();

    db.prepare(`
      INSERT INTO marketing_coupons (
        id,
        customer_id,
        campaign_id,
        goal,
        coupon_code,
        coupon_type,
        discount_type,
        discount_value,
        min_basket_value,
        expires_at,
        reason,
        evidence_json,
        expected_revenue,
        expected_margin,
        expected_profit,
        risk_score,
        confidence_score,
        confidence_level,
        safety_level,
        margin_safety,
        inventory_impact,
        target_reason,
        recommended_message,
        warnings_json,
        status,
        created_at,
        updated_at,
        created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      couponId,
      input.customerId,
      normalizeOptional(input.campaignId),
      input.goal,
      couponCode,
      recommendation.couponType,
      recommendation.discountType,
      recommendation.discountValue,
      recommendation.minBasketValue,
      recommendation.expiresAt ?? null,
      recommendation.reason,
      JSON.stringify(recommendation.evidence),
      recommendation.expectedRevenue,
      recommendation.expectedMargin,
      recommendation.expectedProfitImpact,
      recommendation.riskScore,
      recommendation.confidenceScore,
      recommendation.confidenceLevel,
      recommendation.safetyLevel,
      recommendation.marginSafety,
      recommendation.inventoryImpact,
      recommendation.targetReason,
      recommendation.recommendedMessage,
      JSON.stringify(recommendation.warnings),
      'suggested',
      now,
      now,
      input.actorUserId
    );

    return {
      id: couponId,
      customerId: input.customerId,
      campaignId: input.campaignId ?? null,
      goal: input.goal,
      couponCode,
      status: 'suggested',
      createdAt: now,
      updatedAt: now,
      createdBy: input.actorUserId,
      ...recommendation
    };
  }

  autoGenerateCouponForCustomer(input: {
    customerId: string;
    context?: {
      campaignId?: string | null;
      goal?: MarketingCouponGoal | null;
      actorUserId?: string | null;
    };
    campaignId?: string | null;
    goal?: MarketingCouponGoal | null;
    actorUserId: string;
  }): MarketingPersistedCoupon & {
    discountPercent: number;
    expectedProfit: number;
    expiryDate: string | null;
    riskLevel: 'low' | 'medium' | 'high';
    confidence: number;
  } {
    assertRealCustomerForMarketing(input.customerId);
    const customer = this.customerMemoryService.getCustomerMemory(input.customerId);
    const goal = this.inferGoalFromCustomer(customer, input.goal ?? input.context?.goal ?? null);
    const coupon = this.suggestCouponForCustomer({
      customerId: input.customerId,
      goal,
      campaignId: input.campaignId ?? input.context?.campaignId ?? null,
      actorUserId: input.actorUserId ?? input.context?.actorUserId ?? 'system-marketing'
    });
    const riskLevel = coupon.riskScore >= 75 ? 'high' : coupon.riskScore >= 45 ? 'medium' : 'low';
    return {
      ...coupon,
      discountPercent: coupon.discountValue,
      expectedProfit: coupon.expectedProfitImpact,
      expiryDate: coupon.expiresAt ?? null,
      riskLevel,
      confidence: coupon.confidenceScore
    };
  }

  activateCoupon(input: { couponId: string; actorUserId: string }): MarketingPersistedCoupon {
    const coupon = db.prepare(`
      SELECT *
      FROM marketing_coupons
      WHERE id = ?
    `).get(input.couponId) as any | undefined;
    if (!coupon) throw new Error('الكوبون غير موجود');
    if (coupon.status === 'used') throw new Error('لا يمكن تفعيل كوبون مستخدم');
    if (coupon.status === 'expired' || coupon.status === 'cancelled') throw new Error('لا يمكن تفعيل كوبون منتهي أو ملغي');

    const now = new Date().toISOString();
    const status = coupon.status === 'active' ? 'active' : 'active';
    db.prepare(`
      UPDATE marketing_coupons
      SET status = ?, updated_at = ?
      WHERE id = ?
    `).run(status, now, input.couponId);

    return this.mapCouponRow({ ...coupon, status, updated_at: now });
  }

  getCustomerCoupons(customerId: string): MarketingPersistedCoupon[] {
    const snapshot = getCustomerRuntimeSnapshot(customerId);
    if (snapshot.isAnonymous || !snapshot.customerId) return [];
    if (!snapshot.isCouponEligible) return [];
    const rows = db.prepare(`
      SELECT *
      FROM marketing_coupons
      WHERE customer_id = ?
      ORDER BY created_at DESC
    `).all(customerId) as any[];

    return rows.map((coupon) => this.mapCouponRow(coupon));
  }

  validateCouponForSale(input: {
    couponId: string;
    customerId?: string | null;
    lines: Array<{ productId: string; qty: number; price: number; discount?: number | null }>;
    couponDiscount: number;
  }) {
    const snapshot = assertRealCustomerForMarketing(input.customerId);
    if (!snapshot.isCouponEligible) throw new Error('هذا العميل غير مؤهل لاستخدام كوبونات تسويقية.');
    const coupon = db.prepare(`SELECT * FROM marketing_coupons WHERE id = ? LIMIT 1`).get(input.couponId) as any | undefined;
    if (!coupon) throw new Error('الكوبون غير موجود');
    const mapped = this.mapCouponRow(coupon);
    if (mapped.status !== 'active') throw new Error('الكوبون غير نشط');
    if (mapped.expiresAt && Date.parse(mapped.expiresAt) <= Date.now()) throw new Error('انتهت صلاحية الكوبون');
    if (mapped.customerId && mapped.customerId !== input.customerId) throw new Error('الكوبون غير مرتبط بهذا العميل');
    if (mapped.usedSaleId || mapped.usedAt) throw new Error('تم استخدام هذا الكوبون من قبل');

    const subtotal = input.lines.reduce((sum, line) => sum + Number(line.qty || 0) * Number(line.price || 0), 0);
    if (subtotal < Number(mapped.minBasketValue || 0)) throw new Error('قيمة الفاتورة أقل من الحد الأدنى للكوبون');

    const couponDiscount = Math.max(0, Number(input.couponDiscount || 0));
    const allowedDiscount = mapped.discountType === 'fixed_amount'
      ? Number(mapped.discountValue || 0)
      : subtotal * (Number(mapped.discountValue || 0) / 100);
    if (couponDiscount <= 0) throw new Error('قيمة خصم الكوبون غير صالحة');
    if (couponDiscount - allowedDiscount > 0.01) throw new Error('قيمة خصم الكوبون أكبر من المسموح');

    const ids = Array.from(new Set(input.lines.map((line) => line.productId).filter(Boolean)));
    const costByProduct = new Map<string, number>();
    const lookupCost = db.prepare(`SELECT cost_price as costPrice FROM products WHERE id = ? LIMIT 1`);
    for (const id of ids) {
      const row = lookupCost.get(id) as { costPrice?: number } | undefined;
      costByProduct.set(id, Number(row?.costPrice ?? 0));
    }

    const totalDiscount = input.lines.reduce((sum, line) => sum + Number(line.discount ?? 0), 0);
    const costTotal = input.lines.reduce((sum, line) => sum + Number(line.qty || 0) * Number(costByProduct.get(line.productId) ?? 0), 0);
    const revenueAfterDiscount = Math.max(0, subtotal - totalDiscount);
    const marginAfterDiscount = revenueAfterDiscount > 0 ? ((revenueAfterDiscount - costTotal) / revenueAfterDiscount) * 100 : -100;
    const minimumMargin = MARKETING_CONFIG.coupons.marginFloorPct;
    if (marginAfterDiscount < minimumMargin) {
      throw new Error('لا يمكن استخدام الكوبون لأنه يسبب خسارة أو يكسر هامش الربح الآمن.');
    }

    return {
      coupon: mapped,
      marginAfterDiscount,
      minimumMargin,
      couponDiscount
    };
  }

  markCouponUsed(input: { couponId: string; saleId: string; actorUserId: string }): MarketingPersistedCoupon {
    const now = new Date().toISOString();
    const coupon = db.prepare(`SELECT * FROM marketing_coupons WHERE id = ? LIMIT 1`).get(input.couponId) as any | undefined;
    if (!coupon) throw new Error('الكوبون غير موجود');
    const mapped = this.mapCouponRow(coupon);
    if (mapped.status !== 'active') throw new Error('لا يمكن استخدام كوبون غير نشط');
    db.prepare(`
      UPDATE marketing_coupons
      SET status = 'used',
          used_sale_id = ?,
          used_at = ?,
          updated_at = ?
      WHERE id = ?
    `).run(input.saleId, now, now, input.couponId);
    return this.mapCouponRow({ ...coupon, status: 'used', used_sale_id: input.saleId, used_at: now, updated_at: now });
  }
}

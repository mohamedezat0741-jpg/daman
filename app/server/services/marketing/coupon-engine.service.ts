import { db } from '../../db/database.js';
import type {
  CustomerMemoryProfile,
  MarketingConfidenceLevel,
  MarketingCouponGoal,
  MarketingCouponRecommendation,
  MarketingCouponRecommendationFilters
} from '../../../shared/types/marketing.js';
import { CustomerMemoryService } from './customer-memory.service.js';
import { MARKETING_CONFIG } from './marketing-config.js';
import { CouponRiskService } from './coupon-risk.service.js';
import { assertRealCustomerForMarketing } from '../customer-runtime.service.js';

type ProductOpportunityRow = {
  productId: string;
  name: string;
  sku: string | null;
  priceRetail: number;
  costPrice: number;
  stockQty: number;
  recentUnitsSold: number;
  lastSaleAt: string | null;
};

function round(value: number, digits = 2) {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** digits;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

function addDaysIso(days: number) {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return date.toISOString();
}

function toConfidenceLevel(score: number): MarketingConfidenceLevel {
  if (score >= 80) return 'high';
  if (score >= 60) return 'medium';
  return 'low';
}

export class CouponEngineService {
  constructor(
    private readonly customerMemoryService = new CustomerMemoryService(),
    private readonly couponRiskService = new CouponRiskService()
  ) {}

  private getProductOpportunities(productIds?: string[]) {
    const where = Array.isArray(productIds) && productIds.length
      ? `WHERE p.id IN (${productIds.map(() => '?').join(', ')})`
      : '';
    const params = Array.isArray(productIds) && productIds.length ? productIds : [];
    return db.prepare(`
      WITH recent_sales AS (
        SELECT
          si.product_id as productId,
          COALESCE(SUM(si.qty), 0) as soldQty,
          MAX(s.created_at) as lastSaleAt
        FROM sale_items si
        JOIN sales s ON s.id = si.sale_id
        WHERE s.created_at >= datetime('now', '-30 days')
        GROUP BY si.product_id
      )
      SELECT
        p.id as productId,
        p.name,
        p.sku,
        COALESCE(p.price_retail, 0) as priceRetail,
        COALESCE(p.cost_price, 0) as costPrice,
        COALESCE(ib.qty_on_hand, 0) as stockQty,
        COALESCE(rs.soldQty, 0) as recentUnitsSold,
        rs.lastSaleAt as lastSaleAt
      FROM products p
      LEFT JOIN inventory_balances ib ON ib.product_id = p.id
      LEFT JOIN recent_sales rs ON rs.productId = p.id
      ${where}
      ORDER BY COALESCE(rs.soldQty, 0) DESC, COALESCE(ib.qty_on_hand, 0) DESC, p.name ASC
    `).all(...params) as ProductOpportunityRow[];
  }

  private coverageDays(product: ProductOpportunityRow) {
    if (product.recentUnitsSold <= 0) return product.stockQty > 0 ? 999 : 0;
    return round(product.stockQty / (product.recentUnitsSold / 30), 1);
  }

  private couponTypeForGoal(goal: MarketingCouponGoal): MarketingCouponRecommendation['couponType'] {
    if (goal === 'winback') return 'winback_coupon';
    if (goal === 'basket_expansion') return 'basket_expansion_coupon';
    if (goal === 'inventory_flush') return 'inventory_flush_coupon';
    if (goal === 'premium_upgrade') return 'premium_upgrade_coupon';
    if (goal === 'time_limited') return 'time_limited_coupon';
    return 'margin_safe_coupon';
  }

  private buildReason(input: {
    goal: MarketingCouponGoal;
    customer?: CustomerMemoryProfile | null;
    product?: ProductOpportunityRow | null;
  }) {
    if (input.goal === 'winback') {
      return `${input.customer?.name ?? 'العميل'} يملك فرصة عودة جيدة لأنه اشترى سابقًا ويمكن استهدافه بخصم محدود.`;
    }
    if (input.goal === 'inventory_flush') {
      return `${input.product?.name ?? 'المنتج'} يملك تغطية مخزون مرتفعة مقارنة بحركته، لذلك الكوبون مناسب للتصريف الحذر.`;
    }
    if (input.goal === 'basket_expansion') {
      return 'متوسط سلة هذا العميل يسمح برفع القيمة دون الاعتماد على خصم عدواني.';
    }
    if (input.goal === 'premium_upgrade') {
      return 'العميل قادر على تحمل عرض أعلى قيمة مع خصم محدود يحافظ على الهامش.';
    }
    if (input.goal === 'time_limited') {
      return 'الفرصة الحالية مناسبة لعرض محدود الوقت لتحفيز قرار أسرع دون فتح خصم دائم.';
    }
    return 'التوصية الحالية تركز على خصم يحافظ على الهامش قبل أي شيء.';
  }

  private buildRecommendation(input: {
    goal: MarketingCouponGoal;
    customer?: CustomerMemoryProfile | null;
    product?: ProductOpportunityRow | null;
  }): MarketingCouponRecommendation {
    const goalConfig = MARKETING_CONFIG.coupons.goals[input.goal];
    const basePrice = Math.max(Number(input.product?.priceRetail ?? 0), Number(input.customer?.averageOrderValue ?? 0), 1);
    const costPrice = Math.max(Number(input.product?.costPrice ?? 0), 0);
    const grossMarginPct = basePrice > 0 ? round(((basePrice - costPrice) / basePrice) * 100, 1) : 0;
    const maxSafeDiscountPct = Math.max(0, round(grossMarginPct - MARKETING_CONFIG.coupons.marginFloorPct, 1));
    const discountValue = round(Math.min(goalConfig.baseDiscountPct, goalConfig.maxDiscountPct, Math.max(0, maxSafeDiscountPct)), 1);
    const discountAdjustedForMargin = discountValue > 0 && discountValue < Math.min(goalConfig.baseDiscountPct, goalConfig.maxDiscountPct);
    const expectedMargin = Math.max(0, round(grossMarginPct - discountValue, 1));
    const expectedRevenue = round(Math.max(basePrice, Number(input.customer?.averageOrderValue ?? 0)));
    const expectedProfitImpact = round(expectedRevenue * (expectedMargin / 100), 2);
    const inventoryCoverage = input.product ? this.coverageDays(input.product) : null;
    const confidenceScore = round(
      Math.min(92, Math.max(input.customer?.confidenceScore ?? 58, input.product && input.product.costPrice > 0 ? 72 : 54)),
      0
    );

    const warnings = [];
    if (discountValue <= 0) {
      warnings.push({
        code: 'margin_tight',
        message: 'الهامش الحالي لا يسمح بخصم آمن، لذلك التوصية محافظة جدًا.',
        severity: 'warning' as const
      });
    }
    if (discountAdjustedForMargin) {
      warnings.push({
        code: 'discount_reduced_for_margin',
        message: 'تم تقليل الخصم للحفاظ على هامش الربح.',
        severity: 'info' as const
      });
    }
    if (!input.product || input.product.costPrice <= 0) {
      warnings.push({
        code: 'missing_cost',
        message: 'تكلفة المنتج غير مكتملة، لذلك ربحية الكوبون أقل يقينًا.',
        severity: 'warning' as const
      });
    }

    const riskScore = this.couponRiskService.evaluate({
      customer: input.customer,
      expectedMargin,
      discountValue,
      costMissing: !input.product || input.product.costPrice <= 0,
      returnRate: Number(input.customer?.returnRate ?? 0),
      inventoryCoverageDays: inventoryCoverage
    });

    const raw: MarketingCouponRecommendation = {
      couponType: this.couponTypeForGoal(input.goal),
      customerId: input.customer?.customerId ?? null,
      productIds: input.product ? [input.product.productId] : [],
      discountType: 'percent',
      discountValue,
      minBasketValue: round(Math.max(basePrice, Number(input.customer?.averageOrderValue ?? 0))),
      expiresAt: addDaysIso(goalConfig.expiryDays),
      reason: `${discountAdjustedForMargin ? 'تم تقليل الخصم للحفاظ على هامش الربح. ' : ''}${this.buildReason(input)}`,
      evidence: [
        { label: 'الهامش الحالي', value: `${grossMarginPct}%` },
        { label: 'الخصم المقترح', value: `${discountValue}%` },
        {
          label: 'التغطية/الحركة',
          value: input.product ? `${inventoryCoverage} يوم` : `${round(input.customer?.averageOrderValue ?? 0, 0)} ج متوسط طلب`
        }
      ],
      expectedRevenue,
      expectedMargin,
      expectedProfitImpact,
      riskScore,
      confidenceScore,
      confidenceLevel: toConfidenceLevel(confidenceScore),
      safetyLevel: 'moderate',
      marginSafety:
        expectedMargin >= MARKETING_CONFIG.coupons.marginFloorPct + 6
          ? 'الخصم يترك هامشًا مريحًا بعد التطبيق.'
          : expectedMargin >= MARKETING_CONFIG.coupons.marginFloorPct
            ? 'الخصم ما زال داخل الحد الآمن لكنه يحتاج متابعة.'
            : 'الهامش بعد الخصم يقترب من الخطر ويحتاج حذرًا.',
      inventoryImpact:
        input.product && inventoryCoverage != null
          ? inventoryCoverage >= 180
            ? 'يساعد على تخفيف مخزون راكد نسبيًا.'
            : inventoryCoverage >= 60
              ? 'يخفف ضغط المخزون بدون مخاطرة نفاد قريبة.'
              : inventoryCoverage > 0
                ? 'الأثر المخزني محدود لأن المنتج يتحرك أصلًا.'
                : 'المخزون الحالي محدود، فلا يفضل الضغط عليه تسويقيًا.'
          : 'الأثر المخزني غير مباشر لأن التوصية مبنية على سلوك العميل.',
      targetReason:
        input.customer
          ? `${input.customer.name} مناسب لأن متوسط طلبه ${round(input.customer.averageOrderValue ?? 0, 0)} والثقة الحالية ${round(input.customer.confidenceScore ?? 0, 0)}%.`
          : input.product
            ? `${input.product.name} مناسب لأن تغطية المخزون ${inventoryCoverage} يوم مع حركة ${input.product.recentUnitsSold} خلال 30 يومًا.`
            : 'تم الاختيار بناءً على الربحية والسلوك الحالي.',
      recommendedMessage: input.product
        ? `عرض خاص على ${input.product.name} بخصم ${discountValue}% لفترة محدودة.`
        : `عرض خاص بخصم ${discountValue}% على سلة تبدأ من ${round(Math.max(basePrice, Number(input.customer?.averageOrderValue ?? 0)), 0)} ج.`,
      warnings
    };

    return this.couponRiskService.annotate(raw);
  }

  generateCouponForCustomer(input: { customerId: string; goal: MarketingCouponGoal }) {
    assertRealCustomerForMarketing(input.customerId);
    const customer = this.customerMemoryService.getCustomerMemory(input.customerId);
    const favoriteProductId = customer.favoriteProducts[0]?.id;
    const product = favoriteProductId ? this.getProductOpportunities([favoriteProductId])[0] ?? null : null;
    return this.buildRecommendation({ goal: input.goal, customer, product });
  }

  generateCouponForBasket(input: { customerId?: string | null; productIds?: string[]; goal: MarketingCouponGoal }) {
    if (input.customerId) assertRealCustomerForMarketing(input.customerId);
    const customer = input.customerId ? this.customerMemoryService.getCustomerMemory(input.customerId) : null;
    const products = this.getProductOpportunities(input.productIds);
    const product = products.sort((a, b) => (b.priceRetail - b.costPrice) - (a.priceRetail - a.costPrice))[0] ?? null;
    return this.buildRecommendation({ goal: input.goal, customer, product });
  }

  evaluateCouponProfitability(input: { customerId?: string | null; productIds?: string[]; goal: MarketingCouponGoal }) {
    return this.generateCouponForBasket(input);
  }

  getCouponRecommendations(filters: MarketingCouponRecommendationFilters = {}) {
    if (filters.customerId) {
      const goals: MarketingCouponGoal[] = filters.goal ? [filters.goal] : ['winback', 'basket_expansion', 'margin_safe'];
      return goals.map((goal) => this.generateCouponForCustomer({ customerId: filters.customerId!, goal }));
    }

    if (filters.goal === 'inventory_flush') {
      const product = this.getProductOpportunities().sort((a, b) => this.coverageDays(b) - this.coverageDays(a))[0] ?? null;
      return product ? [this.buildRecommendation({ goal: 'inventory_flush', product })] : [];
    }

    const customers = this.customerMemoryService.getCustomerMemoryList({ page: 1, pageSize: 10 }).items;
    const target = customers.find((item) => item.inactivityRisk.level === 'high' || item.inactivityRisk.level === 'critical') ?? customers[0];
    if (!target) return [];
    const goal = filters.goal ?? 'winback';
    return [this.generateCouponForCustomer({ customerId: target.customerId, goal })];
  }
}

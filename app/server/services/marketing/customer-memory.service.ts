import { db } from '../../db/database.js';
import type {
  CustomerEngagementStatus,
  CustomerFavoriteCategory,
  CustomerFavoriteItem,
  CustomerInactivityRiskLevel,
  CustomerMemoryListFilters,
  CustomerMemoryListResponse,
  CustomerMemoryProfile,
  CustomerMemoryRefreshResult,
  CustomerPredictedReturnWindow,
  CustomerRiskSnapshot,
  DiscountSensitivityLevel,
  MarketingConfidenceLevel,
  MarketingDataQuality,
  MarketingDataQualityWarning,
  MarketingEligibilityStatus,
  MarketingRecommendation,
  RefundBehaviorLevel
} from '../../../shared/types/marketing.js';
import { MARKETING_CONFIG } from './marketing-config.js';
import { customerMarketingEligibleWhere } from '../customer-runtime.service.js';

type CustomerAggregateRow = {
  customerId: string;
  code: string;
  name: string;
  phone: string | null;
  whatsapp: string | null;
  customerType: string;
  customerMode: string;
  isAnonymous: number;
  isQuickCustomer: number;
  marketingOptIn: number;
  isActive: number;
  createdAt: string;
  firstPurchaseAt: string | null;
  lastPurchaseAt: string | null;
  totalOrders: number;
  totalRevenue: number;
  totalProfit: number;
  totalUnitsSold: number;
  totalReturnedUnits: number;
  totalReturnAmount: number;
  totalDiscount: number;
  discountedOrders: number;
  preferredPaymentMethod: string | null;
  preferredBuyingTime: string | null;
  missingCostLines: number;
  totalLines: number;
};

function round(value: number, digits = 2) {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** digits;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

function diffDays(from: string | null, to = new Date()) {
  if (!from) return null;
  const date = new Date(from);
  if (Number.isNaN(date.getTime())) return null;
  return Math.max(0, Math.floor((to.getTime() - date.getTime()) / 86400000));
}

function addDays(input: string, days: number) {
  const date = new Date(input);
  if (Number.isNaN(date.getTime())) return null;
  date.setDate(date.getDate() + days);
  return date.toISOString();
}

function toConfidenceLevel(score: number): MarketingConfidenceLevel {
  if (score >= MARKETING_CONFIG.confidence.high) return 'high';
  if (score >= MARKETING_CONFIG.confidence.medium) return 'medium';
  return 'low';
}

function toReturnBehavior(rate: number): RefundBehaviorLevel {
  if (!Number.isFinite(rate) || rate <= 0) return 'minimal';
  if (rate >= MARKETING_CONFIG.returns.heavyRatePct) return 'heavy';
  if (rate >= MARKETING_CONFIG.returns.moderateRatePct) return 'moderate';
  return 'minimal';
}

function toDiscountSensitivity(rate: number): DiscountSensitivityLevel {
  if (!Number.isFinite(rate)) return 'unknown';
  if (rate >= MARKETING_CONFIG.discounts.highRatePct) return 'high';
  if (rate >= MARKETING_CONFIG.discounts.mediumRatePct) return 'medium';
  return 'low';
}

function toEngagementStatus(input: {
  totalOrders: number;
  daysSinceLastPurchase: number | null;
  purchaseFrequencyDays: number | null;
}): CustomerEngagementStatus {
  if (input.totalOrders <= 0) return 'new';
  if (input.daysSinceLastPurchase == null) return 'warming';
  if (input.purchaseFrequencyDays && input.daysSinceLastPurchase <= input.purchaseFrequencyDays) return 'active';
  if (input.purchaseFrequencyDays && input.daysSinceLastPurchase <= input.purchaseFrequencyDays * MARKETING_CONFIG.churn.highRatio) return 'warming';
  if (input.purchaseFrequencyDays && input.daysSinceLastPurchase <= input.purchaseFrequencyDays * MARKETING_CONFIG.churn.criticalRatio) return 'at_risk';
  if (input.daysSinceLastPurchase >= MARKETING_CONFIG.churn.defaultInactiveDays) return 'inactive';
  if (input.daysSinceLastPurchase >= MARKETING_CONFIG.churn.defaultAtRiskDays) return 'at_risk';
  if (input.daysSinceLastPurchase >= MARKETING_CONFIG.churn.defaultWarmDays) return 'warming';
  return 'active';
}

function buildInactivityRisk(input: {
  totalOrders: number;
  daysSinceLastPurchase: number | null;
  purchaseFrequencyDays: number | null;
}): CustomerRiskSnapshot {
  if (input.totalOrders <= 0) {
    return { level: 'medium', score: 45, reason: 'لا يوجد تاريخ شراء فعلي بعد، لذلك الاستهداف يحتاج حذرًا.' };
  }
  if (input.daysSinceLastPurchase == null) {
    return { level: 'medium', score: 50, reason: 'تاريخ آخر شراء غير متاح بشكل موثوق.' };
  }
  if (input.purchaseFrequencyDays && input.purchaseFrequencyDays > 0) {
    const ratio = input.daysSinceLastPurchase / input.purchaseFrequencyDays;
    if (ratio >= MARKETING_CONFIG.churn.criticalRatio) {
      return { level: 'critical', score: 92, reason: `تأخر ${round(ratio, 1)}x عن إيقاع الشراء المعتاد.` };
    }
    if (ratio >= MARKETING_CONFIG.churn.highRatio) {
      return { level: 'high', score: 78, reason: `بدأ يتجاوز إيقاع الشراء المعتاد بنسبة ${round((ratio - 1) * 100, 0)}%.` };
    }
    if (ratio >= 1) {
      return { level: 'medium', score: 58, reason: 'وصل تقريبًا إلى موعد الشراء المتوقع التالي.' };
    }
    return { level: 'low', score: 24, reason: 'ما زال داخل دورة الشراء المعتادة.' };
  }
  if (input.daysSinceLastPurchase >= MARKETING_CONFIG.churn.defaultInactiveDays) {
    return { level: 'critical', score: 90, reason: `لم يشترِ منذ ${input.daysSinceLastPurchase} يومًا.` };
  }
  if (input.daysSinceLastPurchase >= MARKETING_CONFIG.churn.defaultAtRiskDays) {
    return { level: 'high', score: 74, reason: `توقف الشراء منذ ${input.daysSinceLastPurchase} يومًا.` };
  }
  if (input.daysSinceLastPurchase >= MARKETING_CONFIG.churn.defaultWarmDays) {
    return { level: 'medium', score: 52, reason: `مر ${input.daysSinceLastPurchase} يومًا على آخر شراء.` };
  }
  return { level: 'low', score: 20, reason: 'نشاطه حديث وما زال قريبًا من آخر عملية شراء.' };
}

function buildPredictedReturnWindow(input: {
  lastPurchaseAt: string | null;
  purchaseFrequencyDays: number | null;
  confidenceScore: number;
}): CustomerPredictedReturnWindow {
  if (!input.lastPurchaseAt || !input.purchaseFrequencyDays || input.purchaseFrequencyDays <= 0) {
    return {
      expectedDate: null,
      daysUntilExpected: null,
      cadenceDays: input.purchaseFrequencyDays ?? null,
      windowSizeDays: null,
      confidenceScore: Math.min(input.confidenceScore, 45),
      confidenceLevel: toConfidenceLevel(Math.min(input.confidenceScore, 45))
    };
  }
  const expectedDate = addDays(input.lastPurchaseAt, Math.round(input.purchaseFrequencyDays));
  const daysUntilExpected = diffDays(new Date().toISOString(), expectedDate ? new Date(expectedDate) : new Date()) as number | null;
  return {
    expectedDate,
    daysUntilExpected: expectedDate ? Math.round((new Date(expectedDate).getTime() - Date.now()) / 86400000) : null,
    cadenceDays: round(input.purchaseFrequencyDays, 1),
    windowSizeDays: MARKETING_CONFIG.cadence.defaultWindowDays,
    confidenceScore: input.confidenceScore,
    confidenceLevel: toConfidenceLevel(input.confidenceScore)
  };
}

function paymentMethodLabel(method: string | null) {
  if (!method) return null;
  if (method === 'cash') return 'نقدي';
  if (method === 'wallet') return 'محفظة';
  if (method === 'card') return 'بطاقة';
  if (method === 'credit') return 'آجل';
  return method;
}

function timeBucketLabel(bucket: string | null) {
  if (bucket === 'morning') return 'صباحًا';
  if (bucket === 'afternoon') return 'ظهرًا';
  if (bucket === 'evening') return 'مساءً';
  if (bucket === 'night') return 'ليلًا';
  return null;
}

export class CustomerMemoryService {
  private queryAggregateRows(search = '') {
    const like = `%${String(search || '').trim()}%`;
    return db.prepare(`
      WITH return_totals AS (
        SELECT ri.sale_item_id as saleItemId,
               COALESCE(SUM(ri.qty), 0) as returnedQty,
               COALESCE(SUM(ri.refund_total), 0) as refundTotal
        FROM return_items ri
        GROUP BY ri.sale_item_id
      ),
      sale_lines AS (
        SELECT
          s.customer_id as customerId,
          s.id as saleId,
          s.created_at as saleCreatedAt,
          si.product_id as productId,
          COALESCE(si.qty, 0) as qty,
          COALESCE(si.discount_total, 0) as discountTotal,
          COALESCE(si.line_total, 0) as lineTotal,
          COALESCE(p.cost_price, 0) as unitCost,
          CASE WHEN COALESCE(p.cost_price, 0) <= 0 THEN 1 ELSE 0 END as missingCostFlag,
          COALESCE(rt.returnedQty, 0) as returnedQty,
          COALESCE(rt.refundTotal, 0) as refundTotal
        FROM sales s
        JOIN sale_items si ON si.sale_id = s.id
        LEFT JOIN products p ON p.id = si.product_id
        LEFT JOIN return_totals rt ON rt.saleItemId = si.id
        WHERE s.customer_id IS NOT NULL
      ),
      sales_agg AS (
        SELECT
          customerId,
          MIN(saleCreatedAt) as firstPurchaseAt,
          MAX(saleCreatedAt) as lastPurchaseAt,
          COUNT(DISTINCT saleId) as totalOrders,
          COALESCE(SUM(CASE WHEN lineTotal - refundTotal > 0 THEN lineTotal - refundTotal ELSE 0 END), 0) as totalRevenue,
          COALESCE(SUM(CASE WHEN qty - returnedQty > 0 THEN (qty - returnedQty) * unitCost ELSE 0 END), 0) as totalCost,
          COALESCE(SUM(CASE WHEN lineTotal - refundTotal > 0 THEN lineTotal - refundTotal ELSE 0 END), 0)
            - COALESCE(SUM(CASE WHEN qty - returnedQty > 0 THEN (qty - returnedQty) * unitCost ELSE 0 END), 0) as totalProfit,
          COALESCE(SUM(CASE WHEN qty - returnedQty > 0 THEN qty - returnedQty ELSE 0 END), 0) as totalUnitsSold,
          COALESCE(SUM(returnedQty), 0) as totalReturnedUnits,
          COALESCE(SUM(refundTotal), 0) as totalReturnAmount,
          COALESCE(SUM(discountTotal), 0) as totalDiscount,
          COUNT(DISTINCT CASE WHEN discountTotal > 0 THEN saleId END) as discountedOrders,
          COALESCE(SUM(missingCostFlag), 0) as missingCostLines,
          COUNT(*) as totalLines
        FROM sale_lines
        GROUP BY customerId
      ),
      payment_pref AS (
        SELECT customerId, method
        FROM (
          SELECT s.customer_id as customerId,
                 sp.method as method,
                 COUNT(*) as usesCount,
                 SUM(COALESCE(sp.amount, 0)) as totalAmount,
                 ROW_NUMBER() OVER (
                   PARTITION BY s.customer_id
                   ORDER BY COUNT(*) DESC, SUM(COALESCE(sp.amount, 0)) DESC, sp.method ASC
                 ) as rn
          FROM sales s
          JOIN sale_payments sp ON sp.sale_id = s.id
          WHERE s.customer_id IS NOT NULL
          GROUP BY s.customer_id, sp.method
        ) ranked
        WHERE rn = 1
      ),
      time_pref AS (
        SELECT customerId, timeBucket
        FROM (
          SELECT s.customer_id as customerId,
                 CASE
                   WHEN CAST(strftime('%H', s.created_at) AS INTEGER) BETWEEN 6 AND 11 THEN 'morning'
                   WHEN CAST(strftime('%H', s.created_at) AS INTEGER) BETWEEN 12 AND 16 THEN 'afternoon'
                   WHEN CAST(strftime('%H', s.created_at) AS INTEGER) BETWEEN 17 AND 21 THEN 'evening'
                   ELSE 'night'
                 END as timeBucket,
                 COUNT(*) as bucketCount,
                 ROW_NUMBER() OVER (
                   PARTITION BY s.customer_id
                   ORDER BY COUNT(*) DESC
                 ) as rn
          FROM sales s
          WHERE s.customer_id IS NOT NULL
          GROUP BY s.customer_id, timeBucket
        ) ranked
        WHERE rn = 1
      )
      SELECT
        c.id as customerId,
        c.code,
        c.name,
        c.phone,
        c.whatsapp,
        COALESCE(c.customer_type, 'retail') as customerType,
        COALESCE(c.customer_mode, 'registered') as customerMode,
        COALESCE(c.is_anonymous, 0) as isAnonymous,
        COALESCE(c.is_quick_customer, 0) as isQuickCustomer,
        COALESCE(c.marketing_opt_in, 1) as marketingOptIn,
        COALESCE(c.is_active, 1) as isActive,
        c.created_at as createdAt,
        sa.firstPurchaseAt,
        sa.lastPurchaseAt,
        COALESCE(sa.totalOrders, 0) as totalOrders,
        COALESCE(sa.totalRevenue, 0) as totalRevenue,
        COALESCE(sa.totalProfit, 0) as totalProfit,
        COALESCE(sa.totalUnitsSold, 0) as totalUnitsSold,
        COALESCE(sa.totalReturnedUnits, 0) as totalReturnedUnits,
        COALESCE(sa.totalReturnAmount, 0) as totalReturnAmount,
        COALESCE(sa.totalDiscount, 0) as totalDiscount,
        COALESCE(sa.discountedOrders, 0) as discountedOrders,
        COALESCE(pp.method, NULL) as preferredPaymentMethod,
        COALESCE(tp.timeBucket, NULL) as preferredBuyingTime,
        COALESCE(sa.missingCostLines, 0) as missingCostLines,
        COALESCE(sa.totalLines, 0) as totalLines
      FROM customers c
      LEFT JOIN sales_agg sa ON sa.customerId = c.id
      LEFT JOIN payment_pref pp ON pp.customerId = c.id
      LEFT JOIN time_pref tp ON tp.customerId = c.id
      WHERE ${customerMarketingEligibleWhere('c')}
        AND (TRIM(COALESCE(c.whatsapp, c.phone, '')) <> '' OR COALESCE(sa.totalOrders, 0) >= 2)
        AND (? = '%%' OR c.name LIKE ? OR c.code LIKE ? OR COALESCE(c.phone, '') LIKE ? OR COALESCE(c.whatsapp, '') LIKE ?)
      ORDER BY COALESCE(sa.lastPurchaseAt, c.created_at) DESC, c.name ASC
    `).all(like, like, like, like, like) as CustomerAggregateRow[];
  }

  private getFavoriteProducts(customerId: string): CustomerFavoriteItem[] {
    const rows = db.prepare(`
      WITH return_totals AS (
        SELECT ri.sale_item_id as saleItemId,
               COALESCE(SUM(ri.qty), 0) as returnedQty,
               COALESCE(SUM(ri.refund_total), 0) as refundTotal
        FROM return_items ri
        GROUP BY ri.sale_item_id
      )
      SELECT
        si.product_id as id,
        si.name_snapshot as name,
        si.sku_snapshot as sku,
        COALESCE(SUM(CASE WHEN si.qty - COALESCE(rt.returnedQty, 0) > 0 THEN si.qty - COALESCE(rt.returnedQty, 0) ELSE 0 END), 0) as quantity,
        COALESCE(SUM(CASE WHEN si.line_total - COALESCE(rt.refundTotal, 0) > 0 THEN si.line_total - COALESCE(rt.refundTotal, 0) ELSE 0 END), 0) as revenue
      FROM sales s
      JOIN sale_items si ON si.sale_id = s.id
      LEFT JOIN return_totals rt ON rt.saleItemId = si.id
      WHERE s.customer_id = ?
      GROUP BY si.product_id, si.name_snapshot, si.sku_snapshot
      ORDER BY quantity DESC, revenue DESC, si.name_snapshot ASC
      LIMIT 5
    `).all(customerId) as Array<Record<string, unknown>>;
    return rows.map((row) => ({
      id: String(row.id ?? ''),
      name: String(row.name ?? ''),
      sku: row.sku == null ? null : String(row.sku),
      quantity: Number(row.quantity ?? 0),
      revenue: Number(row.revenue ?? 0)
    }));
  }

  private getFavoriteCategories(customerId: string): CustomerFavoriteCategory[] {
    const rows = db.prepare(`
      WITH return_totals AS (
        SELECT ri.sale_item_id as saleItemId,
               COALESCE(SUM(ri.qty), 0) as returnedQty,
               COALESCE(SUM(ri.refund_total), 0) as refundTotal
        FROM return_items ri
        GROUP BY ri.sale_item_id
      )
      SELECT
        COALESCE(cat.id, 'uncategorized') as id,
        COALESCE(cat.name, 'غير مصنف') as name,
        COALESCE(SUM(CASE WHEN si.qty - COALESCE(rt.returnedQty, 0) > 0 THEN si.qty - COALESCE(rt.returnedQty, 0) ELSE 0 END), 0) as quantity,
        COALESCE(SUM(CASE WHEN si.line_total - COALESCE(rt.refundTotal, 0) > 0 THEN si.line_total - COALESCE(rt.refundTotal, 0) ELSE 0 END), 0) as revenue
      FROM sales s
      JOIN sale_items si ON si.sale_id = s.id
      LEFT JOIN products p ON p.id = si.product_id
      LEFT JOIN categories cat ON cat.id = p.category_id
      LEFT JOIN return_totals rt ON rt.saleItemId = si.id
      WHERE s.customer_id = ?
      GROUP BY cat.id, cat.name
      ORDER BY quantity DESC, revenue DESC, name ASC
      LIMIT 5
    `).all(customerId) as Array<Record<string, unknown>>;
    return rows.map((row) => ({
      id: String(row.id ?? ''),
      name: String(row.name ?? ''),
      quantity: Number(row.quantity ?? 0),
      revenue: Number(row.revenue ?? 0)
    }));
  }

  private buildDataQuality(row: CustomerAggregateRow, hasWhatsapp: boolean): MarketingDataQuality {
    const warnings: MarketingDataQualityWarning[] = [];
    if (!hasWhatsapp) {
      warnings.push({ code: 'missing_whatsapp', message: 'لا يوجد رقم واتساب صالح لهذا العميل.', severity: 'warning' });
    }
    if (row.totalOrders <= 0) {
      warnings.push({ code: 'no_sales_history', message: 'لا يوجد تاريخ مبيعات كافٍ لبناء سلوك شراء موثوق.', severity: 'warning' });
    }
    if (row.totalLines > 0 && row.missingCostLines > 0) {
      warnings.push({
        code: 'missing_cost_lines',
        message: `تعذر احتساب تكلفة ${row.missingCostLines} سطر بيع، لذلك الربحية أقل دقة.`,
        severity: row.missingCostLines === row.totalLines ? 'critical' : 'warning'
      });
    }
    const lineCoverage = row.totalLines > 0 ? ((row.totalLines - row.missingCostLines) / row.totalLines) * 100 : 35;
    const historyCoverage = row.totalOrders >= 5 ? 100 : row.totalOrders >= 2 ? 75 : row.totalOrders === 1 ? 55 : 25;
    const contactCoverage = hasWhatsapp ? 100 : 35;
    const completenessScore = round((lineCoverage * 0.45) + (historyCoverage * 0.35) + (contactCoverage * 0.2), 0);
    const confidenceScore = Math.max(20, Math.min(100, completenessScore));
    return {
      completenessScore,
      confidenceScore,
      confidenceLevel: toConfidenceLevel(confidenceScore),
      warnings
    };
  }

  private buildRecommendedAction(input: {
    name: string;
    totalOrders: number;
    averageOrderValue: number;
    inactivityRisk: CustomerRiskSnapshot;
    returnRate: number;
    discountSensitivity: DiscountSensitivityLevel;
    marketingEligibility: MarketingEligibilityStatus;
    lastPurchaseAt: string | null;
    daysSinceLastPurchase: number | null;
    favoriteProducts: CustomerFavoriteItem[];
    confidenceScore: number;
  }): MarketingRecommendation {
    if (input.marketingEligibility === 'blocked') {
      return {
        reason: 'العميل غير قابل للاستهداف الآن لأن قناة التواصل أو جودة البيانات لا تسمح بحملة موثوقة.',
        evidence: [
          { label: 'آخر شراء', value: input.lastPurchaseAt ?? 'غير متاح' },
          { label: 'الثقة', value: `${round(input.confidenceScore, 0)}%` }
        ],
        expectedImpact: 'الخطوة الأنسب الآن هي إكمال البيانات قبل أي إرسال.',
        confidenceScore: input.confidenceScore,
        confidenceLevel: toConfidenceLevel(input.confidenceScore),
        recommendedAction: 'استكمال رقم واتساب أو بيانات الشراء أولًا.'
      };
    }

    if (input.totalOrders <= 0) {
      return {
        reason: 'العميل مسجل لكنه لم يُكمل شراء فعلي بعد.',
        evidence: [{ label: 'عدد الطلبات', value: '0' }],
        expectedImpact: 'رسالة تعريف خفيفة قد تحفز أول عملية شراء بدون خصم كبير.',
        confidenceScore: Math.min(input.confidenceScore, 58),
        confidenceLevel: toConfidenceLevel(Math.min(input.confidenceScore, 58)),
        recommendedAction: 'أرسل دعوة أول شراء مع منتج واحد واضح القيمة.'
      };
    }

    if (input.inactivityRisk.level === 'critical' || input.inactivityRisk.level === 'high') {
      return {
        reason: input.inactivityRisk.reason,
        evidence: [
          { label: 'آخر شراء', value: input.lastPurchaseAt ?? 'غير متاح' },
          { label: 'أيام الانقطاع', value: `${input.daysSinceLastPurchase ?? 0} يومًا` }
        ],
        expectedImpact: 'حملة استرجاع صغيرة قد تعيد الإيراد من عميل يعرف المتجر مسبقًا.',
        confidenceScore: input.confidenceScore,
        confidenceLevel: toConfidenceLevel(input.confidenceScore),
        recommendedAction: `أطلق رسالة win-back مرتبطة بـ ${input.favoriteProducts[0]?.name ?? 'منتجه المفضل'} بدل خصم عام.`
      };
    }

    if (input.returnRate >= MARKETING_CONFIG.returns.heavyRatePct) {
      return {
        reason: 'سلوك المرتجعات مرتفع مقارنة بحجم الشراء.',
        evidence: [{ label: 'معدل المرتجعات', value: `${round(input.returnRate, 1)}%` }],
        expectedImpact: 'المراجعة الشخصية أو متابعة جودة المنتج أنسب من تقديم خصم مباشر.',
        confidenceScore: Math.min(input.confidenceScore, 70),
        confidenceLevel: toConfidenceLevel(Math.min(input.confidenceScore, 70)),
        recommendedAction: 'استخدم رسالة خدمة ومتابعة جودة قبل أي عرض تسويقي.'
      };
    }

    if (input.discountSensitivity === 'high') {
      return {
        reason: 'العميل يميل للشراء عند وجود خصم أو تخفيض فعلي.',
        evidence: [{ label: 'حساسية الخصم', value: 'مرتفعة' }],
        expectedImpact: 'عرض محدود بهامش آمن قد يحافظ على الشراء بدون قتل الربحية.',
        confidenceScore: input.confidenceScore,
        confidenceLevel: toConfidenceLevel(input.confidenceScore),
        recommendedAction: 'قدّم عرضًا محدودًا على سلة دنيا بدل خصم مفتوح.'
      };
    }

    return {
      reason: 'العميل نشط نسبيًا وتاريخه الشرائي يسمح بعرض توسعة سلة أو منتج مفضل.',
      evidence: [
        { label: 'متوسط الطلب', value: String(round(input.averageOrderValue, 0)) },
        { label: 'المنتج المفضل', value: input.favoriteProducts[0]?.name ?? 'غير متاح' }
      ],
      expectedImpact: 'رسالة دقيقة حول منتجه المفضل أو فئة قريبة قد ترفع قيمة الشراء التالي.',
      confidenceScore: input.confidenceScore,
      confidenceLevel: toConfidenceLevel(input.confidenceScore),
      recommendedAction: `استهدف ${input.name} برسالة مرتبطة بـ ${input.favoriteProducts[0]?.name ?? 'الفئة الأعلى شراءً'} مع قيمة واضحة بدل خصم عام.`
    };
  }

  private buildProfile(row: CustomerAggregateRow, totalProfitPool: number, extras?: {
    favoriteProducts?: CustomerFavoriteItem[];
    favoriteCategories?: CustomerFavoriteCategory[];
  }): CustomerMemoryProfile {
    const averageOrderValue = row.totalOrders > 0 ? row.totalRevenue / row.totalOrders : 0;
    const purchaseFrequencyDays = row.totalOrders > 1 && row.firstPurchaseAt && row.lastPurchaseAt
      ? round(Math.max(1, (new Date(row.lastPurchaseAt).getTime() - new Date(row.firstPurchaseAt).getTime()) / 86400000 / (row.totalOrders - 1)), 1)
      : null;
    const daysSinceLastPurchase = diffDays(row.lastPurchaseAt);
    const returnRate = row.totalUnitsSold > 0
      ? round((row.totalReturnedUnits / (row.totalUnitsSold + row.totalReturnedUnits)) * 100, 1)
      : 0;
    const discountRate = row.totalRevenue > 0 ? round((row.totalDiscount / (row.totalRevenue + row.totalDiscount)) * 100, 1) : Number.NaN;
    const dataQuality = this.buildDataQuality(row, Boolean(String(row.whatsapp || row.phone || '').trim()));
    const confidenceScore = dataQuality.confidenceScore;
    const inactivityRisk = buildInactivityRisk({
      totalOrders: row.totalOrders,
      daysSinceLastPurchase,
      purchaseFrequencyDays
    });
    const engagementStatus = toEngagementStatus({
      totalOrders: row.totalOrders,
      daysSinceLastPurchase,
      purchaseFrequencyDays
    });
    const marketingEligibility = (() => {
      if (!row.isActive) return { status: 'blocked' as const, reason: 'العميل غير نشط في النظام.' };
      if (!String(row.whatsapp || row.phone || '').trim()) return { status: 'blocked' as const, reason: 'لا توجد قناة تواصل صالحة.' };
      if (confidenceScore < 45) return { status: 'limited' as const, reason: 'البيانات الحالية غير كافية لحملة دقيقة.' };
      if (returnRate >= MARKETING_CONFIG.returns.heavyRatePct) return { status: 'limited' as const, reason: 'معدل المرتجعات مرتفع ويحتاج عرضًا حذرًا.' };
      return { status: 'eligible' as const, reason: 'البيانات وقناة التواصل تسمحان باستهداف مباشر.' };
    })();
    const favoriteProducts = extras?.favoriteProducts ?? [];
    const favoriteCategories = extras?.favoriteCategories ?? [];
    const recommendation = this.buildRecommendedAction({
      name: row.name,
      totalOrders: row.totalOrders,
      averageOrderValue,
      inactivityRisk,
      returnRate,
      discountSensitivity: toDiscountSensitivity(discountRate),
      marketingEligibility: marketingEligibility.status,
      lastPurchaseAt: row.lastPurchaseAt,
      daysSinceLastPurchase,
      favoriteProducts,
      confidenceScore
    });
    return {
      customerId: row.customerId,
      code: row.code,
      name: row.name,
      phone: row.phone,
      whatsapp: row.whatsapp,
      customerType: row.customerType,
      customerMode: row.customerMode as CustomerMemoryProfile['customerMode'],
      isQuickCustomer: Number(row.isQuickCustomer ?? 0) === 1,
      isActive: Boolean(row.isActive),
      createdAt: row.createdAt,
      firstPurchaseAt: row.firstPurchaseAt,
      lastPurchaseAt: row.lastPurchaseAt,
      totalOrders: Number(row.totalOrders ?? 0),
      totalRevenue: round(row.totalRevenue ?? 0),
      totalProfit: round(row.totalProfit ?? 0),
      averageOrderValue: round(averageOrderValue),
      purchaseFrequencyDays,
      daysSinceLastPurchase,
      totalUnitsSold: round(row.totalUnitsSold ?? 0),
      totalReturnedUnits: round(row.totalReturnedUnits ?? 0),
      totalReturnAmount: round(row.totalReturnAmount ?? 0),
      returnRate,
      refundBehavior: toReturnBehavior(returnRate),
      discountSensitivity: toDiscountSensitivity(discountRate),
      lifetimeValue: round(row.totalRevenue ?? 0),
      profitContribution: totalProfitPool > 0 ? round(((row.totalProfit ?? 0) / totalProfitPool) * 100, 2) : 0,
      preferredPaymentMethod: paymentMethodLabel(row.preferredPaymentMethod),
      preferredBuyingTime: timeBucketLabel(row.preferredBuyingTime),
      inactivityRisk,
      predictedReturnWindow: buildPredictedReturnWindow({
        lastPurchaseAt: row.lastPurchaseAt,
        purchaseFrequencyDays,
        confidenceScore
      }),
      favoriteProducts,
      favoriteCategories,
      engagementStatus,
      marketingEligibility,
      dataQuality,
      confidenceScore,
      confidenceLevel: toConfidenceLevel(confidenceScore),
      recommendedAction: recommendation
    };
  }

  buildCustomerBehaviorProfile(customerId: string) {
    return this.getCustomerMemory(customerId);
  }

  getCustomerMemory(customerId: string) {
    const rows = this.queryAggregateRows('');
    const row = rows.find((item) => item.customerId === String(customerId || '').trim());
    if (!row) throw new Error('العميل غير موجود.');
    const totalProfitPool = rows.reduce((sum, item) => sum + Number(item.totalProfit ?? 0), 0);
    return this.buildProfile(row, totalProfitPool, {
      favoriteProducts: this.getFavoriteProducts(row.customerId),
      favoriteCategories: this.getFavoriteCategories(row.customerId)
    });
  }

  getCustomerMemoryList(filters: CustomerMemoryListFilters = {}): CustomerMemoryListResponse {
    const rows = this.queryAggregateRows(filters.search);
    const totalProfitPool = rows.reduce((sum, item) => sum + Number(item.totalProfit ?? 0), 0);
    let items = rows.map((row) => this.buildProfile(row, totalProfitPool));
    if (filters.engagementStatus && filters.engagementStatus !== 'all') {
      items = items.filter((item) => item.engagementStatus === filters.engagementStatus);
    }
    if (filters.inactivityRisk && filters.inactivityRisk !== 'all') {
      items = items.filter((item) => item.inactivityRisk.level === filters.inactivityRisk);
    }
    if (filters.marketingEligibility && filters.marketingEligibility !== 'all') {
      items = items.filter((item) => item.marketingEligibility.status === filters.marketingEligibility);
    }
    items = items.sort((a, b) => {
      const riskDelta = b.inactivityRisk.score - a.inactivityRisk.score;
      if (riskDelta !== 0) return riskDelta;
      const revenueDelta = b.totalRevenue - a.totalRevenue;
      if (revenueDelta !== 0) return revenueDelta;
      return a.name.localeCompare(b.name, 'ar');
    });

    const pageSize = Math.max(10, Math.min(100, Number(filters.pageSize ?? 25)));
    const total = items.length;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const page = Math.max(1, Math.min(Number(filters.page ?? 1), totalPages));
    const offset = (page - 1) * pageSize;

    return {
      items: items.slice(offset, offset + pageSize),
      total,
      page,
      pageSize,
      totalPages,
      summary: {
        customersCount: total,
        activeCustomers: items.filter((item) => item.engagementStatus === 'active').length,
        inactiveCustomers: items.filter((item) => item.engagementStatus === 'inactive').length,
        eligibleCustomers: items.filter((item) => item.marketingEligibility.status === 'eligible').length,
        blockedCustomers: items.filter((item) => item.marketingEligibility.status === 'blocked').length,
        highRiskCustomers: items.filter((item) => item.inactivityRisk.level === 'high' || item.inactivityRisk.level === 'critical').length,
        averageConfidenceScore: total > 0 ? round(items.reduce((sum, item) => sum + item.confidenceScore, 0) / total, 0) : 0
      }
    };
  }

  refreshCustomerMemory(): CustomerMemoryRefreshResult {
    const rows = this.queryAggregateRows('');
    return {
      mode: 'live',
      refreshedCustomers: rows.length,
      generatedAt: new Date().toISOString(),
      warnings: [
        {
          code: 'live_only',
          message: 'Customer Memory يُحتسب مباشرة من الجداول الحالية ولم يُبنَ له snapshot cache بعد.',
          severity: 'info'
        }
      ]
    };
  }
}

import type { AssistantPlanResult, AssistantPlanner, PlannerInput } from './planner-types.js';
import { clampConfidence, NO_EXECUTION_SAFETY_NOTES, rows, safeNumber, scalar, tableExists } from './planner-utils.js';

type PriceCandidate = {
  productId: string;
  sku: string | null;
  name: string;
  priceRetail: number | null;
  costPrice: number | null;
  marginRatio: number | null;
};

type DeadStockCandidate = {
  productId: string;
  sku: string | null;
  name: string;
  qty: number | null;
  lastSaleAt: string | null;
};

export class ProductsPlanner implements AssistantPlanner {
  plan(input: PlannerInput): AssistantPlanResult {
    if (input.planType === 'products.plan_dead_stock') return this.planDeadStock(input);
    return this.planPriceReview(input);
  }

  private planPriceReview(input: PlannerInput): AssistantPlanResult {
    const candidates = tableExists('products')
      ? rows<PriceCandidate>(`
          SELECT id as productId, sku, name,
                 price_retail as priceRetail,
                 cost_price as costPrice,
                 CASE
                   WHEN COALESCE(price_retail, 0) > 0
                   THEN (COALESCE(price_retail, 0) - COALESCE(cost_price, 0)) / COALESCE(price_retail, 1)
                   ELSE NULL
                 END as marginRatio
          FROM products
          WHERE COALESCE(is_active, 1) = 1
            AND COALESCE(cost_price, 0) > 0
            AND (
              COALESCE(price_retail, 0) <= COALESCE(cost_price, 0)
              OR ((COALESCE(price_retail, 0) - COALESCE(cost_price, 0)) / COALESCE(price_retail, 1)) < 0.15
            )
          ORDER BY marginRatio ASC, name ASC
          LIMIT 20
        `)
      : [];
    const totalProducts = tableExists('products') ? scalar('SELECT COUNT(1) as value FROM products WHERE COALESCE(is_active, 1) = 1') : 0;

    return {
      planId: input.planId,
      planType: input.planType,
      module: 'products',
      title: 'خطة مراجعة أسعار المنتجات',
      summary: candidates.length
        ? `تم تحديد ${candidates.length} منتجًا يحتاج مراجعة سعر أو هامش.`
        : 'تمت مراجعة الأسعار ولم تظهر مرشحات واضحة حسب القواعد الآمنة.',
      findings: [
        `عدد المنتجات النشطة المقروءة: ${totalProducts}.`,
        candidates.length ? `أقل هامش مرشح: ${candidates[0].name}.` : 'لا توجد منتجات بهامش منخفض واضح.',
        'لم يتم تعديل أي سعر؛ النتائج للمراجعة فقط.'
      ],
      recommendations: [
        'إنشاء مسودة تغيير سعر للمراجعة اليدوية فقط.',
        'مقارنة السعر المقترح مع السوق وتكلفة آخر شراء قبل الاعتماد.',
        'عدم تطبيق أي تغيير سعر من المساعد مباشرة.'
      ],
      estimatedImpact: {
        candidateProducts: candidates.length,
        reviewedProducts: totalProducts,
        candidates: candidates.slice(0, 10).map((item) => ({
          productId: item.productId,
          sku: item.sku,
          name: item.name,
          priceRetail: safeNumber(item.priceRetail),
          costPrice: safeNumber(item.costPrice),
          marginRatio: item.marginRatio === null ? null : Number(item.marginRatio)
        }))
      },
      riskLevel: 'LEVEL_2_DRAFT',
      confidence: clampConfidence(tableExists('products') ? 0.76 : 0.4),
      requiresApproval: true,
      draftPayload: {
        productScope: candidates.slice(0, 10).map((item) => ({ productId: item.productId, name: item.name })),
        suggestedChange: 'manual_price_review_only',
        requiresManualReview: true,
        sourcePlanType: input.planType,
        originalText: input.text
      },
      safetyNotes: NO_EXECUTION_SAFETY_NOTES
    };
  }

  private planDeadStock(input: PlannerInput): AssistantPlanResult {
    const candidates = tableExists('products')
      ? rows<DeadStockCandidate>(`
          SELECT p.id as productId, p.sku, p.name,
                 COALESCE(SUM(b.qty_on_hand), 0) as qty,
                 MAX(s.created_at) as lastSaleAt
          FROM products p
          LEFT JOIN inventory_balances b ON b.product_id = p.id
          LEFT JOIN sale_items si ON si.product_id = p.id
          LEFT JOIN sales s ON s.id = si.sale_id AND s.status = 'posted'
          WHERE COALESCE(p.is_active, 1) = 1
          GROUP BY p.id, p.sku, p.name
          HAVING COALESCE(SUM(b.qty_on_hand), 0) > 0
             AND (lastSaleAt IS NULL OR lastSaleAt < datetime('now', '-90 days'))
          ORDER BY lastSaleAt ASC, qty DESC
          LIMIT 20
        `)
      : [];

    return {
      planId: input.planId,
      planType: input.planType,
      module: 'products',
      title: 'خطة تحليل المنتجات الراكدة',
      summary: candidates.length
        ? `تم تحديد ${candidates.length} منتجًا بطيء الحركة للمراجعة.`
        : 'لم تظهر منتجات راكدة واضحة حسب البيانات الحالية.',
      findings: [
        candidates.length ? `يوجد ${candidates.length} منتج بمخزون قائم دون بيع حديث.` : 'لا توجد مرشحات ركود واضحة.',
        tableExists('sales') ? 'تمت قراءة آخر مبيعات متاحة للمقارنة.' : 'لا تتوفر بيانات مبيعات كافية.',
        'لم يتم إنشاء خصم أو تغيير سعر أو حملة.'
      ],
      recommendations: [
        'مراجعة المنتجات الراكدة يدويًا قبل أي خصم أو حملة.',
        'تحويل النتائج إلى مسودة مراجعة سعر عند الحاجة.',
        'عدم تنفيذ تخفيض أو نقل مخزون قبل الاعتماد.'
      ],
      estimatedImpact: {
        deadStockCandidates: candidates.length,
        candidates: candidates.slice(0, 10)
      },
      riskLevel: 'LEVEL_2_DRAFT',
      confidence: clampConfidence(tableExists('sales') ? 0.74 : 0.55),
      requiresApproval: true,
      draftPayload: {
        productScope: candidates.slice(0, 10).map((item) => ({ productId: item.productId, name: item.name, qty: safeNumber(item.qty), lastSaleAt: item.lastSaleAt })),
        suggestedChange: 'dead_stock_manual_review',
        requiresManualReview: true,
        sourcePlanType: input.planType,
        originalText: input.text
      },
      safetyNotes: NO_EXECUTION_SAFETY_NOTES
    };
  }
}

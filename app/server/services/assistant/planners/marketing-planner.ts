import type { AssistantPlanResult, AssistantPlanner, PlannerInput } from './planner-types.js';
import { clampConfidence, hasArabicOrEnglish, NO_EXECUTION_SAFETY_NOTES, rows, scalar, tableExists } from './planner-utils.js';

type DormantCustomerRow = {
  id: string;
  name: string;
  phone: string | null;
  whatsapp: string | null;
  lastSaleAt: string | null;
};

export class MarketingPlanner implements AssistantPlanner {
  plan(input: PlannerInput): AssistantPlanResult {
    const hasCustomers = tableExists('customers');
    const hasSales = tableExists('sales');
    const channel = hasArabicOrEnglish(input.text, ['واتساب', 'whatsapp']) ? 'whatsapp_draft_only' : 'review_only';
    const dormantCustomers = hasCustomers
      ? rows<DormantCustomerRow>(`
          SELECT c.id, c.name, c.phone, c.whatsapp, MAX(s.created_at) as lastSaleAt
          FROM customers c
          LEFT JOIN sales s ON s.customer_id = c.id AND s.status = 'posted'
          WHERE COALESCE(c.is_active, 1) = 1
            AND COALESCE(c.marketing_opt_in, 1) = 1
            AND COALESCE(c.is_anonymous, 0) = 0
          GROUP BY c.id, c.name, c.phone, c.whatsapp
          HAVING lastSaleAt IS NULL OR lastSaleAt < datetime('now', '-60 days')
          ORDER BY lastSaleAt ASC
          LIMIT 50
        `)
      : [];
    const totalEligible = hasCustomers
      ? scalar(`
          SELECT COUNT(1) as value
          FROM customers
          WHERE COALESCE(is_active, 1) = 1
            AND COALESCE(marketing_opt_in, 1) = 1
            AND COALESCE(is_anonymous, 0) = 0
        `)
      : 0;
    const activeCampaigns = tableExists('marketing_campaigns')
      ? scalar("SELECT COUNT(1) as value FROM marketing_campaigns WHERE status IN ('active','running','scheduled')")
      : 0;
    const activeCoupons = tableExists('marketing_coupons')
      ? scalar("SELECT COUNT(1) as value FROM marketing_coupons WHERE status = 'active'")
      : 0;

    const findings = [
      hasCustomers
        ? `يوجد ${dormantCustomers.length} عميل خامل مرشح من أصل ${totalEligible} عميل قابل للتواصل.`
        : 'لا تتوفر بيانات عملاء كافية للتقسيم.',
      hasSales
        ? 'تم الاعتماد على آخر تاريخ بيع لتحديد الخمول بشكل آمن.'
        : 'لا تتوفر بيانات مبيعات كافية؛ التقسيم يحتاج مراجعة يدوية.',
      `الحملات النشطة الحالية: ${activeCampaigns}، والكوبونات النشطة: ${activeCoupons}.`
    ];

    return {
      planId: input.planId,
      planType: input.planType,
      module: 'marketing',
      title: 'خطة حملة للعملاء الخاملين',
      summary: dormantCustomers.length
        ? `تم تحديد شريحة أولية تضم ${dormantCustomers.length} عميلًا خاملًا للمراجعة.`
        : 'تم إعداد خطة حملة أولية ولا توجد شريحة خاملة واضحة حاليًا.',
      findings,
      recommendations: [
        'إنشاء مسودة حملة مراجعة فقط قبل أي إرسال.',
        'اختيار نبرة مهنية قصيرة مع عرض بسيط قابل للمراجعة.',
        'عدم إرسال واتساب أو إنشاء حملة فعلية قبل الموافقة.'
      ],
      estimatedImpact: {
        targetSegment: 'dormant_customers',
        estimatedAudience: dormantCustomers.length,
        activeCampaigns,
        activeCoupons,
        sampleCustomers: dormantCustomers.slice(0, 5).map((item) => ({ id: item.id, name: item.name, lastSaleAt: item.lastSaleAt }))
      },
      riskLevel: 'LEVEL_2_DRAFT',
      confidence: clampConfidence(hasCustomers && hasSales ? 0.82 : hasCustomers ? 0.64 : 0.42),
      requiresApproval: true,
      draftPayload: {
        targetSegment: 'dormant_customers',
        channel,
        goal: 'reactivation',
        estimatedAudience: dormantCustomers.length,
        messageTone: 'professional',
        sourcePlanType: input.planType,
        originalText: input.text
      },
      safetyNotes: NO_EXECUTION_SAFETY_NOTES
    };
  }
}

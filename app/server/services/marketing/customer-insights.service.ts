import type { BehavioralScore, CustomerInsight, CustomerIntelligenceProfile, CustomerMemoryListFilters, CustomerMemoryProfile, MarketingConfidenceLevel } from '../../../shared/types/marketing.js';
import { CustomerMemoryService } from './customer-memory.service.js';
import { BehavioralScoringService } from './behavioral-scoring.service.js';
import { MARKETING_CONFIG } from './marketing-config.js';

function round(value: number, digits = 2) {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** digits;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

function toConfidenceLevel(score: number): MarketingConfidenceLevel {
  if (score >= MARKETING_CONFIG.confidence.high) return 'high';
  if (score >= MARKETING_CONFIG.confidence.medium) return 'medium';
  return 'low';
}

function pushInsight(target: CustomerInsight[], insight: CustomerInsight) {
  target.push(insight);
}

function buildInsights(memory: CustomerMemoryProfile, behavioral: BehavioralScore): CustomerInsight[] {
  const insights: CustomerInsight[] = [];

  if (memory.totalOrders <= 0) {
    pushInsight(insights, {
      customerId: memory.customerId,
      title: 'سجل بدون شراء فعلي',
      description: `${memory.name} مسجل في النظام لكن لا يوجد له شراء فعلي بعد، لذلك لا يوجد سلوك شرائي يمكن البناء عليه.`,
      severity: 'warning',
      impact: 'التفعيل الأول',
      expectedImpact: 'دعوة أول شراء واضحة قد تحول السجل إلى عميل فعلي دون تقديم خصم واسع.',
      expectedOutcome: 'زيادة احتمالية أول عملية شراء بدل إرسال حملة عامة.',
      action: 'أرسل رسالة ترحيب مرتبطة بمنتج واحد واضح القيمة.',
      recommendedAction: 'أرسل رسالة ترحيب مرتبطة بمنتج واحد واضح القيمة.',
      confidenceScore: memory.confidenceScore,
      confidenceLevel: memory.confidenceLevel,
      reason: 'لا يوجد تاريخ طلبات فعلي حتى الآن.',
      evidence: ['عدد الطلبات: 0', `الثقة الحالية: ${round(memory.confidenceScore, 0)}%`]
    });
  }

  if (memory.inactivityRisk.level === 'high' || memory.inactivityRisk.level === 'critical') {
    pushInsight(insights, {
      customerId: memory.customerId,
      title: 'خطر انقطاع مرتفع',
      description: `${memory.name} لم يشتر منذ ${memory.daysSinceLastPurchase ?? 0} يومًا، بينما إيقاعه المعتاد يدور حول ${memory.purchaseFrequencyDays ?? 0} يوم.`,
      severity: memory.inactivityRisk.level === 'critical' ? 'critical' : 'warning',
      impact: 'الإيراد المتكرر',
      expectedImpact: 'حملة استرجاع صغيرة وموجهة قد تعيد عميلًا يعرف المتجر مسبقًا بتكلفة أقل من اكتساب عميل جديد.',
      expectedOutcome: 'استعادة جزء من الإيراد المفقود مع مخاطرة أقل من حملة عامة.',
      action: `استهدفه بعرض win-back مرتبط بـ ${memory.favoriteProducts[0]?.name ?? 'آخر فئة اشتراها'}.`,
      recommendedAction: `استهدفه بعرض win-back مرتبط بـ ${memory.favoriteProducts[0]?.name ?? 'آخر فئة اشتراها'}.`,
      confidenceScore: Math.max(memory.confidenceScore, behavioral.confidenceScore),
      confidenceLevel: toConfidenceLevel(Math.max(memory.confidenceScore, behavioral.confidenceScore)),
      reason: memory.inactivityRisk.reason,
      evidence: [
        `آخر شراء: ${memory.lastPurchaseAt ?? 'غير متاح'}`,
        `أيام الانقطاع: ${memory.daysSinceLastPurchase ?? 0}`,
        `مخاطرة الانقطاع: ${memory.inactivityRisk.score}%`
      ]
    });
  }

  if (memory.refundBehavior === 'heavy' || memory.refundBehavior === 'moderate') {
    pushInsight(insights, {
      customerId: memory.customerId,
      title: memory.refundBehavior === 'heavy' ? 'مرتجعات مرتفعة' : 'مرتجعات تحتاج مراجعة',
      description: `${memory.name} لديه معدل مرتجعات ${round(memory.returnRate, 1)}%، وهو أعلى من المتوسط المتوقع لهذا النوع من الحملات.`,
      severity: memory.refundBehavior === 'heavy' ? 'critical' : 'warning',
      impact: 'ربحية الاستهداف',
      expectedImpact: 'رسالة خدمة أو متابعة جودة قد تحسن الاحتفاظ أكثر من خصم مباشر يزيد الضغط على الهامش.',
      expectedOutcome: 'خفض احتمالية تكرار المرتجعات قبل دفع العميل إلى شراء جديد.',
      action: 'ابدأ بمتابعة خدمة وجودة بدل عرض خصم مباشر.',
      recommendedAction: 'ابدأ بمتابعة خدمة وجودة بدل عرض خصم مباشر.',
      confidenceScore: Math.min(90, Math.max(memory.confidenceScore, 62)),
      confidenceLevel: toConfidenceLevel(Math.min(90, Math.max(memory.confidenceScore, 62))),
      reason: 'المرتجعات المرتفعة تقلل جودة الاستهداف التسويقي وتزيد مخاطرة خسارة الهامش.',
      evidence: [
        `معدل المرتجعات: ${round(memory.returnRate, 1)}%`,
        `إجمالي المرتجعات: ${round(memory.totalReturnAmount, 2)}`,
        `إجمالي الإيراد: ${round(memory.totalRevenue, 2)}`
      ]
    });
  }

  if (memory.discountSensitivity === 'high') {
    pushInsight(insights, {
      customerId: memory.customerId,
      title: 'حساسية مرتفعة للخصم',
      description: `${memory.name} يميل للشراء عند وجود خصم، لذلك أي عرض جديد يجب أن يبقى آمنًا على الهامش بدل فتح خصم واسع.`,
      severity: 'warning',
      impact: 'سلامة الهامش',
      expectedImpact: 'عرض محدود مع حد أدنى للسلة قد يحافظ على الشراء دون قتل الربحية.',
      expectedOutcome: 'رفع احتمال الشراء مع ضبط تكلفة التحفيز.',
      action: 'استخدم عرضًا محدودًا على سلة دنيا أو bundle بدل خصم مفتوح.',
      recommendedAction: 'استخدم عرضًا محدودًا على سلة دنيا أو bundle بدل خصم مفتوح.',
      confidenceScore: memory.confidenceScore,
      confidenceLevel: memory.confidenceLevel,
      reason: 'نسبة كبيرة من طلباته تمت مع خصم أو تخفيض فعلي.',
      evidence: [
        `حساسية الخصم: ${memory.discountSensitivity}`,
        `متوسط الطلب: ${round(memory.averageOrderValue, 2)}`,
        `قيمة العمر: ${round(memory.lifetimeValue, 2)}`
      ]
    });
  }

  if (behavioral.segment === 'champion' || behavioral.segment === 'loyal') {
    pushInsight(insights, {
      customerId: memory.customerId,
      title: behavioral.segment === 'champion' ? 'عميل عالي القيمة والولاء' : 'عميل مخلص يمكن توسيع سلته',
      description:
        behavioral.segment === 'champion'
          ? `${memory.name} يقع ضمن أعلى شريحة سلوكية حاليًا بدرجة ${round(behavioral.overallRFMScore, 1)} من 100.`
          : `${memory.name} يشتري بإيقاع جيد ويملك قيمة شراء تدعم عرض توسعة سلة أو ترقية.`,
      severity: 'info',
      impact: 'نمو الإيراد عالي الجودة',
      expectedImpact: 'عروض القيمة أو الترقيات المحدودة قد ترفع الإيراد بدون الاعتماد على خصومات حادة.',
      expectedOutcome: 'تحسين الإيراد من عميل موثوق بدل محاولة إنقاذ عميل منخفض الثقة.',
      action: behavioral.segment === 'champion' ? 'قدّم له عرض VIP أو أولوية إطلاق جديد.' : 'اختبر عليه عرض توسعة سلة أو ترقية منتج.',
      recommendedAction: behavioral.segment === 'champion' ? 'قدّم له عرض VIP أو أولوية إطلاق جديد.' : 'اختبر عليه عرض توسعة سلة أو ترقية منتج.',
      confidenceScore: behavioral.confidenceScore,
      confidenceLevel: toConfidenceLevel(behavioral.confidenceScore),
      reason: 'قيمة العمر والتكرار والحداثة تعمل معًا بشكل إيجابي.',
      evidence: [
        `درجة السلوك: ${round(behavioral.overallRFMScore, 1)}`,
        `الإيراد العمري: ${round(behavioral.lifetimeValue, 2)}`,
        `الشراء الشهري التقريبي: ${round(behavioral.purchaseFrequency, 2)}`
      ]
    });
  }

  if (!insights.length) {
    pushInsight(insights, {
      customerId: memory.customerId,
      title: 'عميل قابل للاستهداف المحافظ',
      description: `${memory.name} لا يحمل إشارة خطر حادة الآن، لكن أفضلية الاستهداف ما زالت مرتبطة بمنتجاته أو فئاته المفضلة بدل رسالة عامة.`,
      severity: 'info',
      impact: 'كفاءة الحملة',
      expectedImpact: 'رسالة مخصصة على المنتج أو الفئة المفضلة ترفع صلة الحملة بالعميل.',
      expectedOutcome: 'تحسين الاستجابة مقارنة برسالة عامة غير مفسرة.',
      action: `ابنِ الرسالة حول ${memory.favoriteProducts[0]?.name ?? memory.favoriteCategories[0]?.name ?? 'الفئة الأقرب له'}.`,
      recommendedAction: `ابنِ الرسالة حول ${memory.favoriteProducts[0]?.name ?? memory.favoriteCategories[0]?.name ?? 'الفئة الأقرب له'}.`,
      confidenceScore: memory.confidenceScore,
      confidenceLevel: memory.confidenceLevel,
      reason: 'لا توجد مخاطر حادة أو فرص استرجاع عاجلة، لذلك التخصيص أهم من شدة العرض.',
      evidence: [
        `الفئة المفضلة: ${memory.favoriteCategories[0]?.name ?? 'غير متاحة'}`,
        `المنتج المفضل: ${memory.favoriteProducts[0]?.name ?? 'غير متاح'}`
      ]
    });
  }

  return insights;
}

function determineNextBestAction(memory: CustomerMemoryProfile, behavioral: BehavioralScore, insights: CustomerInsight[]) {
  const topInsight = insights[0];
  if (topInsight) return topInsight.recommendedAction;
  if (behavioral.segment === 'champion') return 'قدّم عرض VIP محدودًا مرتبطًا بمنتجه المفضل.';
  if (memory.inactivityRisk.level === 'high' || memory.inactivityRisk.level === 'critical') return 'أطلق حملة استرجاع صغيرة بدل خصم عام.';
  return 'استهدفه برسالة مخصصة مرتبطة بأقرب فئة شراء.';
}

function determineValueSegment(memory: CustomerMemoryProfile, behavioral: BehavioralScore): 'low' | 'medium' | 'high' {
  if (behavioral.segment === 'champion' || memory.lifetimeValue >= 5000) return 'high';
  if (behavioral.segment === 'loyal' || memory.lifetimeValue >= 1500) return 'medium';
  return 'low';
}

export class CustomerInsightsService {
  constructor(
    private readonly memoryService = new CustomerMemoryService(),
    private readonly behavioralService = new BehavioralScoringService(memoryService)
  ) {}

  getCustomerIntelligenceProfile(customerId: string): CustomerIntelligenceProfile | null {
    const memory = this.memoryService.getCustomerMemory(customerId);
    const behavioral = this.behavioralService.calculateBehavioralScore(customerId);
    if (!memory || !behavioral) return null;

    const insights = buildInsights(memory, behavioral);
    return {
      customerId,
      memory,
      behavioralScore: behavioral,
      insights,
      nextBestAction: determineNextBestAction(memory, behavioral, insights),
      riskLevel: behavioral.riskLevel,
      valueSegment: determineValueSegment(memory, behavioral)
    };
  }

  getAllCustomerIntelligenceProfiles(filters: CustomerMemoryListFilters = {}): CustomerIntelligenceProfile[] {
    const response = this.memoryService.getCustomerMemoryList(filters);
    const behaviorals = this.behavioralService.calculateAllBehavioralScores();
    const map = new Map(behaviorals.map((item) => [item.customerId, item]));

    return response.items
      .map((memory) => {
        const behavioral = map.get(memory.customerId);
        if (!behavioral) return null;
        const insights = buildInsights(memory, behavioral);
        return {
          customerId: memory.customerId,
          memory,
          behavioralScore: behavioral,
          insights,
          nextBestAction: determineNextBestAction(memory, behavioral, insights),
          riskLevel: behavioral.riskLevel,
          valueSegment: determineValueSegment(memory, behavioral)
        };
      })
      .filter(Boolean) as CustomerIntelligenceProfile[];
  }
}

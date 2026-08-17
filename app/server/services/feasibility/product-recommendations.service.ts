import type {
  FeasibilityProductRow,
  ProductRecommendation
} from '../../../shared/types/ipc.js';

function formatPct(value: number) {
  return `${Math.round(value)}%`;
}

function confidenceLevel(score: number): ProductRecommendation['confidenceLevel'] {
  if (score >= 80) return 'high';
  if (score >= 55) return 'medium';
  return 'low';
}

function safePct(numerator: number, denominator: number) {
  return denominator > 0 ? (numerator / denominator) * 100 : 0;
}

export function generateProductRecommendations(product: FeasibilityProductRow): ProductRecommendation[] {
  const recommendations: ProductRecommendation[] = [];
  const currentMargin = product.profitMarginPct;
  const currentProfit = product.netProfit;
  const cost = product.cost;
  const revenue = product.revenue;
  const stockValue = product.stockCostValue;
  const soldQty = product.netSoldQty;
  const currentCoverage = product.inventoryCoverageDays;
  const costConfidence = product.costAccuracy?.confidenceScore ?? 50;
  const missingCost = product.costSource === 'missing' || product.unitCost <= 0;

  if (missingCost) {
    recommendations.push({
      severity: 'critical',
      impact: 'دقة التكاليف',
      expectedOutcome: 'تحسين جودة التكلفة والتقييم العام للمخزون.',
      action: 'اكد تكلفة المنتج من المورد أو سجل سعر تكلفة شراء معتمد.',
      confidenceScore: 85,
      confidenceLevel: 'high'
    });
  }

  if (product.costAccuracy?.warnings.length) {
    const warningCount = product.costAccuracy.warnings.length;
    recommendations.push({
      severity: warningCount >= 2 ? 'critical' : 'warning',
      impact: 'تكلفة غير مستقرة',
      expectedOutcome: `تقليل المخاطر التشغيلية من خلال تثبيت ${warningCount} تحذير تكلفة.`,
      action: 'راجع تحليلات تكلفة المنتج وحدد المورد أو حالات الأسعار المتغيرة.',
      confidenceScore: costConfidence,
      confidenceLevel: confidenceLevel(costConfidence)
    });
  }

  if (currentMargin < 12 && soldQty > 0 && !missingCost) {
    const targetMargin = 12;
    const price = product.salePrice;
    const costPerUnit = product.unitCost;
    const requiredPrice = costPerUnit / (1 - targetMargin / 100);
    const requiredIncrease = Math.max(0, ((requiredPrice - price) / price) * 100);
    recommendations.push({
      severity: 'warning',
      impact: 'تحسين الهامش',
      expectedOutcome: `رفع الهامش من ${formatPct(currentMargin)} إلى ${formatPct(targetMargin)} عند تسعير ${requiredIncrease.toFixed(1)}% أعلى.`,
      action: `افحص إمكانية رفع السعر نحو ${requiredIncrease.toFixed(1)}% لتحسين الهامش.`,
      confidenceScore: Math.max(60, Math.min(90, costConfidence)),
      confidenceLevel: confidenceLevel(Math.max(60, Math.min(90, costConfidence)))
    });
  }

  if (product.stockQty > 0 && currentCoverage !== null && currentCoverage >= 90) {
    recommendations.push({
      severity: 'warning',
      impact: 'رأس مال مجمد',
      expectedOutcome: `تقليل رأس المال المجمد بقيمة ${Math.round(stockValue)} عند تسريع الدوران.`,
      action: 'راجع خطة الترويج أو خصم المخزون لخفض تغطية المخزون الطويلة.',
      confidenceScore: 78,
      confidenceLevel: 'medium'
    });
  }

  if (product.stockQty > 0 && currentCoverage !== null && currentCoverage <= 10 && soldQty > 0) {
    recommendations.push({
      severity: 'info',
      impact: 'تجنب نفاد المخزون',
      expectedOutcome: `يضمن توفر المنتج في المخزون بدعم المبيعات اليومية.`,
      action: 'استعد إعادة الشراء لأن التغطية الحالية أقل من 10 أيام.',
      confidenceScore: 88,
      confidenceLevel: 'high'
    });
  }

  if (currentProfit < 0 && cost > 0) {
    recommendations.push({
      severity: 'critical',
      impact: 'التدفق النقدي',
      expectedOutcome: `خفض الخسارة الحالية أو تحويل المنتج إلى نقطة التعادل على الأقل.`,
      action: 'درس خفض التكلفة أو تعديل السعر بسرعة للوقف عند نقطة التعادل.',
      confidenceScore: 92,
      confidenceLevel: 'high'
    });
  }

  if (product.profitMarginPct >= 12 && product.stockQty > 0 && currentCoverage !== null && currentCoverage >= 45) {
    const excessDays = Math.max(0, currentCoverage - 45);
    recommendations.push({
      severity: 'warning',
      impact: 'تحسين المخزون',
      expectedOutcome: `تقليل تغطية المخزون بنحو ${Math.round(excessDays)} يوم لتحسين سيولة المخزون.`,
      action: 'راجع نفاد المخزون وفكر في خطة تسويق لخفض المخزون الطويل.',
      confidenceScore: 70,
      confidenceLevel: 'medium'
    });
  }

  if (stockValue > 0 && currentMargin < 0 && currentCoverage !== null) {
    recommendations.push({
      severity: 'critical',
      impact: 'خسارة مخزون',
      expectedOutcome: `خفض المخاطر المرتبطة بخسارة ${Math.round(Math.abs(currentProfit))} من المنتج.`,
      action: 'ضع المنتج ضمن حملة تصفية أو تراجع الشراء وتحقق من تكلفة المورد.',
      confidenceScore: 84,
      confidenceLevel: 'high'
    });
  }

  return recommendations;
}

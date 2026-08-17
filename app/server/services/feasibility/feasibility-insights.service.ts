import type {
  FeasibilityAnalysis,
  FeasibilityProductRow,
  InsightEvidence,
  InsightsReport,
  InventoryHealthSummary,
  ProductHealthScore,
  ProductInventoryIntelligence
} from '../../../shared/types/ipc.js';
import { CostAccuracyAnalysis } from './cost-accuracy.service.js';

type InsightContext = {
  analysis: Pick<FeasibilityAnalysis, 'executiveOverview' | 'breakEvenAnalysis' | 'expenseAnalysis' | 'dataQuality'>;
  products: FeasibilityProductRow[];
  healthRows: ProductHealthScore[];
  inventoryRows: ProductInventoryIntelligence[];
  inventorySummary: InventoryHealthSummary;
};

/**
 * ConfidenceInput - معلومات لحساب مستوى الثقة
 * 
 * كل insight يحتاج معلومات عن جودة البيانات التي بُني عليها الاستنتاج
 */
interface ConfidenceInput {
  sampleSize?: number;           // عدد الفواتير أو المبيعات
  periodDays?: number;           // طول الفترة الزمنية (days)
  hasCostData?: boolean;         // هل البيانات لها تكلفة موثوقة
  costConfidenceScore?: number;  // confidence من cost-accuracy.service (0-100)
  hasAnomalies?: boolean;        // هل يوجد قيم غريبة (outliers)
  missingDataCount?: number;     // عدد القيم الناقصة المؤثرة
  dataCompleteness?: number;     // نسبة اكتمال البيانات (0-100)
}

/**
 * حساب مستوى الثقة في الـ Insight
 * 
 * Rules:
 * - High (80-100): بيانات كاملة، فترة كافية، حجم عينة جيد
 * - Medium (50-79): بيانات مقبولة، عينة صغيرة أو نقص جزئي
 * - Low (0-49): بيانات ناقصة، فترة قصيرة، عينة ضعيفة
 */
function calculateInsightConfidence(input: ConfidenceInput): {
  score: number;
  level: 'high' | 'medium' | 'low';
  notes: string[];
} {
  let score = 100;
  const notes: string[] = [];

  // ===== Sample Size Impact =====
  const sampleSize = input.sampleSize ?? 0;
  if (sampleSize >= 20) {
    // good sample
    notes.push('حجم العينة كافٍ للاستنتاج');
  } else if (sampleSize >= 5) {
    score -= 15;
    notes.push('حجم العينة محدود، الاستنتاج قد يكون متغيرًا');
  } else if (sampleSize >= 1) {
    score -= 35;
    notes.push('عينة صغيرة جدًا، الثقة منخفضة');
  } else {
    score -= 50;
    notes.push('لا توجد بيانات كافية');
  }

  // ===== Period Length Impact =====
  const days = input.periodDays ?? 1;
  if (days >= 30) {
    notes.push('فترة زمنية كافية لاستنتاج موثوق');
  } else if (days >= 7) {
    score -= 10;
    notes.push('فترة قصيرة نسبيًا، قد لا تعكس الاتجاه الحقيقي');
  } else if (days >= 1) {
    score -= 25;
    notes.push('فترة قصيرة جدًا، الاستنتاج قد يكون متأثرًا بتقلبات يومية');
  }

  // ===== Cost Data Impact =====
  if (input.hasCostData === true) {
    if (input.costConfidenceScore !== undefined && input.costConfidenceScore < 60) {
      score -= 20;
      notes.push(`جودة بيانات التكلفة ضعيفة (ثقة ${input.costConfidenceScore}%)`);
    } else {
      notes.push('بيانات التكلفة موجودة وموثوقة');
    }
  } else if (input.hasCostData === false) {
    score -= 40;
    notes.push('بيانات التكلفة ناقصة أو غير موثوقة');
  }

  // ===== Data Completeness Impact =====
  if (input.dataCompleteness !== undefined) {
    if (input.dataCompleteness < 70) {
      score -= Math.max(0, 30 * ((100 - input.dataCompleteness) / 100));
      notes.push(`اكتمال البيانات ${input.dataCompleteness}% فقط`);
    }
  }

  // ===== Anomalies Impact =====
  if (input.hasAnomalies === true) {
    score -= 15;
    notes.push('يوجد قيم غريبة قد تؤثر على الاستنتاج');
  }

  // ===== Missing Data Points Impact =====
  if ((input.missingDataCount ?? 0) > 0) {
    score -= Math.min(20, (input.missingDataCount ?? 0) * 5);
    notes.push(`${input.missingDataCount} نقاط بيانات ناقصة`);
  }

  // ===== Normalize Score =====
  const finalScore = Math.max(0, Math.min(100, Math.round(score)));

  // ===== Determine Level =====
  let level: 'high' | 'medium' | 'low';
  if (finalScore >= 80) {
    level = 'high';
  } else if (finalScore >= 50) {
    level = 'medium';
  } else {
    level = 'low';
  }

  return { score: finalScore, level, notes };
}

function pct(value: number, total: number) {
  return total > 0 ? Number(((value / total) * 100).toFixed(1)) : 0;
}

export class FeasibilityInsightsService {
  static generate(input: InsightContext): InsightsReport {
    const insights: InsightsReport['insights'] = [];
    const candidates = [
      this.lowMarginHeavySeller(input),
      this.highMarginWeakMover(input),
      this.expensePressure(input),
      this.breakEvenPressure(input),
      this.frozenCapital(input),
      this.fastMoverNearStockout(input)
    ];
    for (const candidate of candidates) {
      if (candidate) insights.push(candidate);
    }

    const avgConfidence = insights.length > 0
      ? Math.round(insights.reduce((sum, item) => sum + item.confidenceScore, 0) / insights.length)
      : 100;

    const summary = {
      criticalCount: insights.filter((item) => item.severity === 'critical').length,
      warningCount: insights.filter((item) => item.severity === 'warning').length,
      infoCount: insights.filter((item) => item.severity === 'info').length,
      totalScore: Math.max(0, 100 - (insights.filter((item) => item.severity === 'critical').length * 18) - (insights.filter((item) => item.severity === 'warning').length * 8)),
      averageConfidenceScore: avgConfidence
    };

    return { insights, summary };
  }

  private static lowMarginHeavySeller(input: InsightContext) {
    const target = [...input.products]
      .filter((product) => product.revenue > 0 && product.profitMarginPct > 0 && product.profitMarginPct < 12)
      .sort((a, b) => b.revenue - a.revenue)[0];
    if (!target) return null;
    
    const revenueShare = pct(target.revenue, input.analysis.executiveOverview.revenue);
    const sampleSize = target.soldQty;
    const periodDays = input.analysis.executiveOverview.revenue > 0 ? 30 : 1; // estimate
    const costConfidence = target.costAccuracy?.confidenceScore ?? 75;
    
    const confidence = calculateInsightConfidence({
      sampleSize,
      periodDays,
      hasCostData: target.costSource !== 'missing',
      costConfidenceScore: costConfidence,
      hasAnomalies: false,
      missingDataCount: target.costSource === 'missing' ? 1 : 0
    });

    return {
      id: `low-margin-heavy-seller:${target.productId}`,
      severity: revenueShare >= 20 ? ('warning' as const) : ('info' as const),
      title: `${target.name} يضغط على الربحية`,
      description: `${target.name} يمثل ${revenueShare}% من الإيراد لكنه يحقق هامش ربح ${target.profitMarginPct.toFixed(1)}% فقط.`,
      metric: target.profitMarginPct,
      reason: `الإيراد مرتفع مقارنة بالهامش، لذلك أي نمو في المبيعات لا يترجم إلى صافي ربح كافٍ.`,
      recommendation: 'راجع سعر البيع أو تكلفة الشراء لهذا المنتج.',
      productId: target.productId,
      confidenceScore: confidence.score,
      confidenceLevel: confidence.level,
      evidence: {
        productName: target.name,
        revenueShare: `${revenueShare}%`,
        margin: `${target.profitMarginPct.toFixed(1)}%`,
        soldQty: target.soldQty,
        revenue: target.revenue.toFixed(0),
        netProfit: target.netProfit.toFixed(0)
      },
      dataQualityNotes: confidence.notes
    };
  }

  private static highMarginWeakMover(input: InsightContext) {
    const target = [...input.products]
      .filter((product) => product.profitMarginPct >= 20 && product.stockQty > 0 && product.averageDailySales > 0 && product.averageDailySales < 1)
      .sort((a, b) => b.profitMarginPct - a.profitMarginPct)[0];
    if (!target) return null;
    
    const sampleSize = target.soldQty;
    const costConfidence = target.costAccuracy?.confidenceScore ?? 75;
    
    const confidence = calculateInsightConfidence({
      sampleSize,
      periodDays: 30,
      hasCostData: target.costSource !== 'missing',
      costConfidenceScore: costConfidence,
      hasAnomalies: false,
      missingDataCount: 0
    });

    return {
      id: `high-margin-weak-mover:${target.productId}`,
      severity: 'info' as const,
      title: `${target.name} ربحه جيد لكن حركته ضعيفة`,
      description: `${target.name} يحقق هامش ${target.profitMarginPct.toFixed(1)}% لكن معدل استهلاكه اليومي ${target.averageDailySales.toFixed(2)} فقط.`,
      metric: target.averageDailySales,
      reason: 'العرض الربحي جيد لكن الطلب لا يستفيد منه بما يكفي.',
      recommendation: 'ادفع هذا المنتج ترويجيًا أو راجع مكانه في العرض.',
      productId: target.productId,
      confidenceScore: confidence.score,
      confidenceLevel: confidence.level,
      evidence: {
        productName: target.name,
        margin: `${target.profitMarginPct.toFixed(1)}%`,
        dailySalesRate: `${target.averageDailySales.toFixed(2)} وحدة/يوم`,
        soldQty: target.soldQty,
        revenue: target.revenue.toFixed(0),
        stockQty: target.stockQty
      },
      dataQualityNotes: confidence.notes
    };
  }

  private static expensePressure(input: InsightContext) {
    const ratio = input.analysis.expenseAnalysis.ratioToRevenuePct;
    if (ratio <= 20) return null;
    
    const revenue = input.analysis.executiveOverview.revenue;
    const expenses = input.analysis.expenseAnalysis.totalExpenses;
    const expenseCount = input.analysis.dataQuality?.expenseRows ?? 0;
    
    const confidence = calculateInsightConfidence({
      sampleSize: expenseCount,
      periodDays: 30,
      hasCostData: true,
      hasAnomalies: false,
      missingDataCount: 0
    });

    return {
      id: 'expense-pressure',
      severity: ratio >= input.analysis.executiveOverview.profitMarginPct ? ('critical' as const) : ('warning' as const),
      title: 'المصروفات تقلص الهامش',
      description: `المصروفات تمثل ${ratio.toFixed(1)}% من الإيراد مقابل هامش صافي ${input.analysis.executiveOverview.profitMarginPct.toFixed(1)}%.`,
      metric: ratio,
      reason: 'أي تراجع بسيط في المبيعات سيؤثر مباشرة على صافي الربح.',
      recommendation: 'راجع بنود المصروفات الثابتة والمتكررة أولًا.',
      confidenceScore: confidence.score,
      confidenceLevel: confidence.level,
      evidence: {
        totalExpenses: expenses.toFixed(0),
        revenue: revenue.toFixed(0),
        expenseRatio: `${ratio.toFixed(1)}%`,
        netMargin: `${input.analysis.executiveOverview.profitMarginPct.toFixed(1)}%`,
        expenseLineItems: expenseCount
      },
      dataQualityNotes: confidence.notes
    };
  }

  private static breakEvenPressure(input: InsightContext) {
    const gap = input.analysis.breakEvenAnalysis.safetyGap;
    if (gap === null || gap > input.analysis.executiveOverview.revenue * 0.1) return null;
    const severity: 'critical' | 'warning' = gap < 0 ? 'critical' : 'warning';
    
    const invoiceCount = input.analysis.dataQuality?.salesRows ?? 0;
    
    const confidence = calculateInsightConfidence({
      sampleSize: invoiceCount,
      periodDays: 30,
      hasCostData: true,
      hasAnomalies: false,
      missingDataCount: 0
    });

    return {
      id: 'break-even-pressure',
      severity,
      title: gap < 0 ? 'المشروع تحت نقطة التعادل' : 'المشروع قريب من نقطة التعادل',
      description: gap < 0
        ? `ينقص المشروع ${Math.abs(gap).toFixed(0)} للوصول إلى تغطية المصروفات بالكامل.`
        : `فائض الأمان فوق نقطة التعادل محدود عند ${gap.toFixed(0)} فقط.`,
      metric: gap,
      reason: 'فائض الأمان الحالي لا يكفي لامتصاص تقلبات المبيعات أو التكاليف.',
      recommendation: 'رفع الهامش أو خفض المصروفات سيكون أسرع من زيادة الحجم وحده.',
      confidenceScore: confidence.score,
      confidenceLevel: confidence.level,
      evidence: {
        safetyGap: gap.toFixed(0),
        breakEvenSales: input.analysis.breakEvenAnalysis.breakEvenSales?.toFixed(0) ?? 'N/A',
        actualRevenue: input.analysis.executiveOverview.revenue.toFixed(0),
        expenses: input.analysis.executiveOverview.expenses.toFixed(0),
        grossMargin: `${input.analysis.breakEvenAnalysis.averageMarginPct.toFixed(1)}%`,
        invoiceCount
      },
      dataQualityNotes: confidence.notes
    };
  }

  private static frozenCapital(input: InsightContext) {
    const target = [...input.products]
      .filter((product) => (product.inventory?.isFrozenCapital || false) && product.stockCostValue > 0)
      .sort((a, b) => b.stockCostValue - a.stockCostValue)[0];
    if (!target) return null;
    
    const sampleSize = Math.max(target.soldQty, target.daysSinceLastSale ?? 0);
    const costConfidence = target.costAccuracy?.confidenceScore ?? 75;
    
    const confidence = calculateInsightConfidence({
      sampleSize,
      periodDays: 45,
      hasCostData: target.costSource !== 'missing',
      costConfidenceScore: costConfidence,
      hasAnomalies: false,
      missingDataCount: 0
    });

    return {
      id: `frozen-capital:${target.productId}`,
      severity: 'warning' as const,
      title: `${target.name} يجمّد رأس المال`,
      description: `${target.name} يحتفظ بمخزون قيمته ${target.stockCostValue.toFixed(0)} دون حركة كافية منذ ${target.daysSinceLastSale ?? 'فترة طويلة'} يوم.`,
      metric: target.stockCostValue,
      reason: 'رأس المال متوقف داخل المخزون بدل أن يدور في منتجات أسرع.',
      recommendation: 'راجع قرار إعادة الشراء وابدأ خطة تصريف تدريجي.',
      productId: target.productId,
      confidenceScore: confidence.score,
      confidenceLevel: confidence.level,
      evidence: {
        productName: target.name,
        stockValue: target.stockCostValue.toFixed(0),
        stockQty: target.stockQty,
        daysSinceLastSale: target.daysSinceLastSale ?? 999,
        averageDailySales: `${target.averageDailySales.toFixed(2)} وحدة/يوم`,
        coverageDays: target.inventoryCoverageDays?.toFixed(1) ?? 'N/A'
      },
      dataQualityNotes: confidence.notes
    };
  }

  private static fastMoverNearStockout(input: InsightContext) {
    const target = [...input.products]
      .filter((product) => product.inventory?.isNearDepletion && product.averageDailySales > 0)
      .sort((a, b) => a.inventory!.coverageDays! - b.inventory!.coverageDays!)[0];
    if (!target || !target.inventory?.coverageDays) return null;
    
    const sampleSize = target.soldQty;
    const costConfidence = target.costAccuracy?.confidenceScore ?? 75;
    
    const confidence = calculateInsightConfidence({
      sampleSize,
      periodDays: 30,
      hasCostData: target.costSource !== 'missing',
      costConfidenceScore: costConfidence,
      hasAnomalies: false,
      missingDataCount: 0
    });

    return {
      id: `fast-near-stockout:${target.productId}`,
      severity: 'warning' as const,
      title: `${target.name} قريب من النفاد`,
      description: `المخزون الحالي يغطي ${target.inventory.coverageDays.toFixed(1)} يوم فقط مع استهلاك يومي ${target.averageDailySales.toFixed(2)} وحدة.`,
      metric: target.inventory.coverageDays,
      reason: 'المنتج يتحرك جيدًا لكن التغطية قصيرة مقارنة بسرعة الاستهلاك.',
      recommendation: 'جهز إعادة شراء قبل حدوث انقطاع بيع.',
      productId: target.productId,
      confidenceScore: confidence.score,
      confidenceLevel: confidence.level,
      evidence: {
        productName: target.name,
        coverageDays: `${target.inventory.coverageDays.toFixed(1)} يوم`,
        dailyConsumption: `${target.averageDailySales.toFixed(2)} وحدة/يوم`,
        currentStock: target.stockQty,
        minStock: target.minStock,
        soldQty: target.soldQty
      },
      dataQualityNotes: confidence.notes
    };
  }
}

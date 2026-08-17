import type {
  FeasibilityProductRow,
  FeasibilityCostSource
} from '../../../shared/types/ipc.js';

/**
 * Cost Accuracy Engine
 * 
 * تقيّم جودة بيانات التكاليف و تحسب مستوى الثقة
 * في الأرقام الحسابية المشتقة منها.
 * 
 * لا تصحح البيانات، فقط تحذر و تحدد الثقة.
 */

export interface CostAccuracyWarning {
  type: 'missing_cost' | 'cost_variance' | 'zero_cost_with_sales' | 'no_purchase_history' | 'high_margin_unverified';
  severity: 'critical' | 'high' | 'medium' | 'low';
  message: string;
  reason?: string;
}

export interface CostAccuracyAnalysis {
  productId: string;
  sku: string;
  name: string;
  
  // Data sources
  costSource: FeasibilityCostSource;
  productCost: number | null;
  avgPurchaseCost: number | null;
  
  // Quality indicators
  hasPurchaseHistory: boolean;
  costVariancePct: number | null;
  
  // Confidence
  warnings: CostAccuracyWarning[];
  confidenceLevel: 'high' | 'medium' | 'low' | 'critical'; // critical = unusable
  confidenceScore: number; // 0-100
  
  // Impact on metrics
  marginConfidenceScore: number; // 0-100, affects margin display
  marginWarning?: string;
}

/**
 * THRESHOLDS FOR COST ACCURACY
 * تجنب الأرقام العشوائية - كل threshold موثق
 */

// إذا كان الفرق بين productCost و avgPurchaseCost >20%، هناك variance
const COST_VARIANCE_THRESHOLD_PCT = 20;

// إذا كان لدينا فقط product_cost و لم نشتري المنتج أبدًا
const UNVERIFIED_COST_CONFIDENCE_HIT = 25; // ننقص الثقة 25 نقطة

// إذا كان margin >50% و بدون actual purchase cost، نشكك فيه
const SUSPICIOUS_HIGH_MARGIN_PCT = 50;

// إذا كان لدينا sales لكن لا cost محددة، خطير جدًا
const CRITICAL_THRESHOLD_NO_COST = 0;

export function calculateCostAccuracy(product: FeasibilityProductRow): CostAccuracyAnalysis {
  const warnings: CostAccuracyWarning[] = [];
  let confidenceScore = 100; // نبدأ بثقة كاملة
  
  // ===== 1. MISSING COST - الحالة الأسوأ =====
  if (product.costSource === 'missing') {
    // لا توجد تكلفة على الإطلاق
    const hasSales = product.netSoldQty > 0;
    
    if (hasSales) {
      // مبيعات لكن بدون تكلفة؟ خطير جدًا
      warnings.push({
        type: 'missing_cost',
        severity: 'critical',
        message: `المنتج بلا تكلفة محددة رغم وجود ${product.netSoldQty} وحدة مباعة.`,
        reason: 'لا يمكن حساب الربح أو الهامش بدقة. يجب إضافة تكلفة فورًا.'
      });
      confidenceScore = 0;
    } else {
      // بدون مبيعات، أقل خطورة لكن لازم تكلفة
      warnings.push({
        type: 'missing_cost',
        severity: 'high',
        message: 'المنتج بلا تكلفة محددة.',
        reason: 'عند البيع الأول، قد تكون الحسابات غير دقيقة.'
      });
      confidenceScore = 20;
    }
    
    return {
      productId: product.productId,
      sku: product.sku,
      name: product.name,
      costSource: product.costSource,
      productCost: product.productCost,
      avgPurchaseCost: product.avgPurchaseCost,
      hasPurchaseHistory: false,
      costVariancePct: null,
      warnings,
      confidenceLevel: 'critical',
      confidenceScore,
      marginConfidenceScore: 0,
      marginWarning: 'لا يمكن الثقة في أرقام الربح - بيانات تكلفة ناقصة.'
    };
  }
  
  // ===== 2. ACTUAL PURCHASE - الحالة الأفضل =====
  if (product.costSource === 'actual_purchase') {
    // لدينا actual cost من الشراء الفعلي
    const hasPurchaseHistory = product.avgPurchaseCost !== null && product.avgPurchaseCost > 0;
    
    if (!hasPurchaseHistory) {
      // هذا غريب - يقول costSource='actual_purchase' لكن بدون avgPurchaseCost
      warnings.push({
        type: 'no_purchase_history',
        severity: 'high',
        message: 'مصدر التكلفة معلم كـ "شراء فعلي" لكن لا يوجد سجل شراء.',
        reason: 'قد يكون خطأ في البيانات.'
      });
      confidenceScore = 60;
    }
    
    // Check if we have productCost too, for variance comparison
    if (product.productCost && product.productCost > 0 && product.avgPurchaseCost && product.avgPurchaseCost > 0) {
      const variance = Math.abs((product.productCost - product.avgPurchaseCost) / product.avgPurchaseCost) * 100;
      
      if (variance > COST_VARIANCE_THRESHOLD_PCT) {
        warnings.push({
          type: 'cost_variance',
          severity: 'medium',
          message: `تباين ${variance.toFixed(1)}% بين التكلفة المسجلة و متوسط الشراء.`,
          reason: `التكلفة المسجلة: ${product.productCost.toFixed(2)}, متوسط الشراء: ${product.avgPurchaseCost.toFixed(2)}. استخدام متوسط الشراء أدق.`
        });
        confidenceScore = Math.max(70, confidenceScore - 15);
      }
    }
    
    // Apply confidence based on purchase verification
    if (confidenceScore === 100) {
      // كل شيء نظيف
      return {
        productId: product.productId,
        sku: product.sku,
        name: product.name,
        costSource: product.costSource,
        productCost: product.productCost,
        avgPurchaseCost: product.avgPurchaseCost,
        hasPurchaseHistory: true,
        costVariancePct: product.costVariancePct,
        warnings,
        confidenceLevel: 'high',
        confidenceScore: 95, // 95 ليس 100، دائمًا يوجد حالة عدم يقين صغيرة
        marginConfidenceScore: 95,
        marginWarning: undefined
      };
    }
    
    return {
      productId: product.productId,
      sku: product.sku,
      name: product.name,
      costSource: product.costSource,
      productCost: product.productCost,
      avgPurchaseCost: product.avgPurchaseCost,
      hasPurchaseHistory,
      costVariancePct: product.costVariancePct,
      warnings,
      confidenceLevel: confidenceScore >= 70 ? 'high' : 'medium',
      confidenceScore,
      marginConfidenceScore: confidenceScore,
      marginWarning: warnings.length > 0 ? `${warnings.length} تحذير(ات) على جودة التكلفة` : undefined
    };
  }
  
  // ===== 3. PRODUCT COST - Fallback =====
  if (product.costSource === 'product_cost') {
    // استخدام التكلفة المسجلة في بيانات المنتج
    // هذا أقل دقة من actual_purchase
    
    // نتحقق: هل كان لدينا شراء قبلًا؟
    const hasPurchaseHistory = product.avgPurchaseCost !== null && product.avgPurchaseCost > 0;
    
    if (!hasPurchaseHistory) {
      // لم نشتر هذا المنتج أبدًا
      warnings.push({
        type: 'no_purchase_history',
        severity: 'medium',
        message: 'التكلفة مسجلة يدويًا لكن بدون سجل شراء فعلي.',
        reason: 'التكلفة المسجلة قد تكون تقديرية وليست مؤكدة.'
      });
      confidenceScore -= UNVERIFIED_COST_CONFIDENCE_HIT;
    }
    
    // هل هناك variance بين التكاليف المختلفة؟
    if (hasPurchaseHistory && product.avgPurchaseCost && product.avgPurchaseCost > 0 && product.productCost && product.productCost > 0) {
      const variance = Math.abs((product.productCost - product.avgPurchaseCost) / product.avgPurchaseCost) * 100;
      if (variance > COST_VARIANCE_THRESHOLD_PCT) {
        warnings.push({
          type: 'cost_variance',
          severity: 'medium',
          message: `تباين ${variance.toFixed(1)}% بين التكلفة المسجلة و متوسط الشراء.`,
          reason: `اعتمد على متوسط الشراء (${product.avgPurchaseCost.toFixed(2)}) بدل التكلفة المسجلة (${product.productCost.toFixed(2)}).`
        });
        confidenceScore -= 15;
      }
    }
    
    // تحقق من الهامش المريب (قد يشير لخطأ في التكلفة)
    if (product.profitMarginPct > SUSPICIOUS_HIGH_MARGIN_PCT && !hasPurchaseHistory) {
      warnings.push({
        type: 'high_margin_unverified',
        severity: 'low',
        message: `هامش ${product.profitMarginPct.toFixed(1)}% مرتفع جدًا بدون تحقق من الشراء.`,
        reason: 'قد تكون التكلفة المسجلة منخفضة جدًا.'
      });
      confidenceScore -= 10;
    }
    
    // هل يوجد مبيعات مع هذه التكلفة؟
    if (product.netSoldQty > 0 && product.productCost && product.productCost <= 0) {
      warnings.push({
        type: 'zero_cost_with_sales',
        severity: 'critical',
        message: `مبيعات بدون تكلفة موجودة (${product.netSoldQty} وحدة).`,
        reason: 'الأرباح لا يمكن أن تكون دقيقة.'
      });
      confidenceScore = Math.min(confidenceScore, 20);
    }
    
    return {
      productId: product.productId,
      sku: product.sku,
      name: product.name,
      costSource: product.costSource,
      productCost: product.productCost,
      avgPurchaseCost: product.avgPurchaseCost,
      hasPurchaseHistory,
      costVariancePct: product.costVariancePct,
      warnings,
      confidenceLevel: confidenceScore >= 70 ? 'high' : confidenceScore >= 50 ? 'medium' : 'low',
      confidenceScore: Math.max(0, confidenceScore),
      marginConfidenceScore: Math.max(0, confidenceScore - 10), // margin أقل ثقة قليلًا
      marginWarning: warnings.length > 0 ? `${warnings.length} تحذير(ات) قد تؤثر على دقة الأرقام` : undefined
    };
  }
  
  // لا يجب أن نصل لهنا - كل scenarios مغطاة
  return {
    productId: product.productId,
    sku: product.sku,
    name: product.name,
    costSource: product.costSource,
    productCost: product.productCost,
    avgPurchaseCost: product.avgPurchaseCost,
    hasPurchaseHistory: false,
    costVariancePct: product.costVariancePct,
    warnings: [
      {
        type: 'missing_cost',
        severity: 'critical',
        message: 'حالة غير متوقعة في بيانات التكلفة.',
        reason: 'الرجاء التحقق من البيانات.'
      }
    ],
    confidenceLevel: 'critical',
    confidenceScore: 0,
    marginConfidenceScore: 0,
    marginWarning: 'بيانات غير موثوقة تمامًا.'
  };
}

/**
 * احسب ملخص صحة التكاليف لمجموعة منتجات
 */
export function summarizeCostAccuracy(analyses: CostAccuracyAnalysis[]) {
  const critical = analyses.filter((a) => a.confidenceLevel === 'critical').length;
  const low = analyses.filter((a) => a.confidenceLevel === 'low').length;
  const medium = analyses.filter((a) => a.confidenceLevel === 'medium').length;
  const high = analyses.filter((a) => a.confidenceLevel === 'high').length;
  
  const avgConfidence = analyses.length > 0
    ? analyses.reduce((sum, a) => sum + a.confidenceScore, 0) / analyses.length
    : 0;
  
  return {
    totalProducts: analyses.length,
    criticalCount: critical,
    lowCount: low,
    mediumCount: medium,
    highCount: high,
    averageConfidenceScore: Math.round(avgConfidence),
    dataQualityWarnings: analyses.filter((a) => a.warnings.length > 0).length,
    needsAttention: critical + low
  };
}

/**
 * تحديد ما إذا كان يمكننا الوثوق في الأرقام الحسابية
 */
export function isMarginTrustworthy(analysis: CostAccuracyAnalysis): boolean {
  return analysis.confidenceLevel !== 'critical' && analysis.marginConfidenceScore >= 50;
}

export function isProfitTrustworthy(analysis: CostAccuracyAnalysis): boolean {
  return analysis.confidenceLevel !== 'critical' && analysis.confidenceScore >= 60;
}

import type {
  FeasibilityProductRow,
  InventoryHealthSummary,
  ProductInventoryIntelligence
} from '../../../shared/types/ipc.js';

export interface InventoryIntelligenceConfig {
  nearDepletionCoverageDays: number;
  fastMovingCoverageDays: number;
  balancedCoverageDays: number;
  slowCoverageDays: number;
  stagnantCoverageDays: number;
  frozenCapitalDays: number;
}

export const DEFAULT_INVENTORY_INTELLIGENCE_CONFIG: InventoryIntelligenceConfig = {
  nearDepletionCoverageDays: 7,
  fastMovingCoverageDays: 14,
  balancedCoverageDays: 45,
  slowCoverageDays: 90,
  stagnantCoverageDays: 120,
  frozenCapitalDays: 45
};

function velocityLabel(category: ProductInventoryIntelligence['velocityCategory']) {
  const labels: Record<ProductInventoryIntelligence['velocityCategory'], string> = {
    fast: 'سريع الحركة',
    balanced: 'متوازن',
    slow: 'بطيء الحركة',
    stagnant: 'راكد'
  };
  return labels[category];
}

export function calculateProductInventoryIntelligence(
  product: FeasibilityProductRow,
  config: InventoryIntelligenceConfig = DEFAULT_INVENTORY_INTELLIGENCE_CONFIG
): ProductInventoryIntelligence {
  const dailyConsumptionRate = Number(product.averageDailySales ?? 0);
  const coverageDays = dailyConsumptionRate > 0 ? Number((product.stockQty / dailyConsumptionRate).toFixed(1)) : null;
  const daysSinceLastSale = product.daysSinceLastSale ?? null;
  const isNearDepletion = coverageDays !== null && coverageDays <= config.nearDepletionCoverageDays && dailyConsumptionRate > 0;
  const isFrozenCapital = product.stockQty > 0 && (
    dailyConsumptionRate <= 0 ||
    (daysSinceLastSale !== null && daysSinceLastSale >= config.frozenCapitalDays) ||
    (coverageDays !== null && coverageDays >= config.stagnantCoverageDays)
  );

  let velocityCategory: ProductInventoryIntelligence['velocityCategory'] = 'balanced';
  if (dailyConsumptionRate <= 0 || (coverageDays !== null && coverageDays >= config.stagnantCoverageDays)) {
    velocityCategory = 'stagnant';
  } else if (coverageDays !== null && coverageDays <= config.fastMovingCoverageDays) {
    velocityCategory = 'fast';
  } else if (coverageDays !== null && coverageDays <= config.balancedCoverageDays) {
    velocityCategory = 'balanced';
  } else {
    velocityCategory = 'slow';
  }

  const recommendations: string[] = [];
  if (isNearDepletion) {
    recommendations.push(`المخزون يغطي ${coverageDays} يوم فقط مع استهلاك ${dailyConsumptionRate.toFixed(2)} وحدة يوميًا.`);
  }
  if (velocityCategory === 'slow') {
    recommendations.push(`تغطية المخزون ${coverageDays} يوم أعلى من النطاق الصحي للتشغيل.`);
  }
  if (isFrozenCapital) {
    recommendations.push(`رأس مال مجمد بقيمة ${product.stockCostValue.toFixed(0)} بسبب بطء الحركة أو غياب البيع.`);
  }

  return {
    productId: product.productId,
    sku: product.sku,
    name: product.name,
    stockQty: product.stockQty,
    stockValue: product.stockCostValue,
    dailyConsumptionRate: Number(dailyConsumptionRate.toFixed(2)),
    coverageDays,
    velocityCategory,
    velocityLabel: velocityLabel(velocityCategory),
    isNearDepletion,
    isFrozenCapital,
    isFastMoving: velocityCategory === 'fast',
    isSlowMoving: velocityCategory === 'slow' || velocityCategory === 'stagnant',
    daysSinceLastSale,
    frozenCapitalValue: isFrozenCapital ? product.stockCostValue : 0,
    recommendations
  };
}

export function summarizeInventoryIntelligence(rows: ProductInventoryIntelligence[]): InventoryHealthSummary {
  const coverageRows = rows.filter((row) => row.coverageDays !== null);
  const avgInventoryCoverageDays = coverageRows.length
    ? Number((coverageRows.reduce((sum, row) => sum + Number(row.coverageDays ?? 0), 0) / coverageRows.length).toFixed(1))
    : null;

  const nearDepletionCount = rows.filter((row) => row.isNearDepletion).length;
  const fastMovingCount = rows.filter((row) => row.velocityCategory === 'fast').length;
  const slowMovingCount = rows.filter((row) => row.velocityCategory === 'slow').length;
  const stagnantCount = rows.filter((row) => row.velocityCategory === 'stagnant').length;
  const frozenCapitalCount = rows.filter((row) => row.isFrozenCapital).length;
  const frozenCapitalValue = Number(rows.reduce((sum, row) => sum + row.frozenCapitalValue, 0).toFixed(2));

  return {
    totalInventoryValue: Number(rows.reduce((sum, row) => sum + row.stockValue, 0).toFixed(2)),
    avgInventoryCoverageDays,
    nearDepletionCount,
    fastMovingCount,
    slowMovingCount,
    stagnantCount,
    frozenCapitalCount,
    frozenCapitalValue,
    productsNeedingAttention: rows.filter((row) =>
      row.isNearDepletion || row.velocityCategory === 'slow' || row.velocityCategory === 'stagnant' || row.isFrozenCapital
    ).length
  };
}

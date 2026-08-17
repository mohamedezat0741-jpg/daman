import type { AssistantPlanResult, AssistantPlanner, PlannerInput } from './planner-types.js';
import { clampConfidence, hasArabicOrEnglish, NO_EXECUTION_SAFETY_NOTES, rows, safeNumber, scalar, tableExists } from './planner-utils.js';

type LowStockRow = {
  id: string;
  sku: string | null;
  name: string;
  minStock: number | null;
  reorderQty: number | null;
  qty: number | null;
  supplierName: string | null;
};

function estimateReorderQty(item: LowStockRow) {
  const qty = safeNumber(item.qty);
  const minStock = Math.max(0, safeNumber(item.minStock));
  const configured = safeNumber(item.reorderQty);
  if (configured > 0) return configured;
  if (minStock > 0) return Math.max(1, Math.ceil(minStock * 2 - qty));
  return qty <= 0 ? 1 : 0;
}

function buildLowStockRows() {
  if (!tableExists('products')) return [] as LowStockRow[];
  return rows<LowStockRow>(`
    SELECT p.id, p.sku, p.name,
           p.min_stock as minStock,
           p.reorder_qty as reorderQty,
           COALESCE(SUM(b.qty_on_hand), 0) as qty,
           p.supplier_name as supplierName
    FROM products p
    LEFT JOIN inventory_balances b ON b.product_id = p.id
    WHERE COALESCE(p.is_active, 1) = 1
    GROUP BY p.id, p.sku, p.name, p.min_stock, p.reorder_qty, p.supplier_name
    HAVING COALESCE(SUM(b.qty_on_hand), 0) <= COALESCE(p.min_stock, 0)
    ORDER BY (COALESCE(p.min_stock, 0) - COALESCE(SUM(b.qty_on_hand), 0)) DESC, p.name ASC
    LIMIT 25
  `);
}

export class InventoryPlanner implements AssistantPlanner {
  plan(input: PlannerInput): AssistantPlanResult {
    if (input.planType === 'inventory.plan_transfer') return this.planTransfer(input);
    return this.planReorder(input);
  }

  private planReorder(input: PlannerInput): AssistantPlanResult {
    const lowStock = buildLowStockRows();
    const totalProducts = tableExists('products') ? scalar('SELECT COUNT(1) as value FROM products WHERE COALESCE(is_active, 1) = 1') : 0;
    const outOfStockCount = lowStock.filter((item) => safeNumber(item.qty) <= 0).length;
    const estimatedItems = lowStock.slice(0, 10).map((item) => ({
      productId: item.id,
      sku: item.sku,
      name: item.name,
      currentQty: safeNumber(item.qty),
      minStock: safeNumber(item.minStock),
      suggestedQty: estimateReorderQty(item),
      supplierName: item.supplierName
    }));
    const totalEstimatedQty = estimatedItems.reduce((sum, item) => sum + safeNumber(item.suggestedQty), 0);

    const findings = [
      lowStock.length
        ? `يوجد ${lowStock.length} منتج تحت الحد الأدنى من أصل ${totalProducts} منتج نشط.`
        : 'لا توجد منتجات تحت الحد الأدنى حسب البيانات الحالية.',
      outOfStockCount
        ? `يوجد ${outOfStockCount} منتج نفد بالكامل ضمن عينة التخطيط.`
        : 'لا توجد منتجات نفدت بالكامل ضمن عينة التخطيط.',
      estimatedItems[0]
        ? `أعلى أولوية: ${estimatedItems[0].name} بكمية حالية ${estimatedItems[0].currentQty}.`
        : 'لا توجد عناصر كافية لتكوين طلب شراء مقترح.'
    ];

    const recommendations = [
      'إنشاء مسودة طلب شراء مبدئية للمنتجات ذات العجز الأعلى.',
      'مراجعة المورد والكميات يدويًا قبل طلب الموافقة.',
      'عدم إنشاء أي طلب شراء فعلي قبل اعتماد المدير.'
    ];

    return {
      planId: input.planId,
      planType: input.planType,
      module: 'inventory',
      title: 'خطة إعادة طلب للمنتجات الناقصة',
      summary: lowStock.length
        ? `تم تحليل المخزون وتحديد ${lowStock.length} منتج يحتاج إعادة طلب.`
        : 'تم تحليل المخزون ولم تظهر منتجات ناقصة حاليًا.',
      findings,
      recommendations,
      estimatedImpact: {
        totalProducts,
        lowStockCount: lowStock.length,
        outOfStockCount,
        totalEstimatedQty,
        estimatedItems: estimatedItems.length
      },
      riskLevel: 'LEVEL_2_DRAFT',
      confidence: clampConfidence(tableExists('inventory_balances') ? (lowStock.length ? 0.84 : 0.72) : 0.52),
      requiresApproval: true,
      draftPayload: {
        basis: 'low_stock_plan',
        estimatedItems,
        supplierStrategy: 'review_supplier_per_item',
        sourcePlanType: input.planType,
        originalText: input.text
      },
      safetyNotes: NO_EXECUTION_SAFETY_NOTES
    };
  }

  private planTransfer(input: PlannerInput): AssistantPlanResult {
    const hasLocations = tableExists('product_locations');
    const candidates = hasLocations
      ? rows<Record<string, unknown>>(`
          SELECT p.id as productId, p.name as productName,
                 SUM(pl.quantity) as totalQty,
                 COUNT(DISTINCT pl.location_id) as locationCount
          FROM product_locations pl
          JOIN products p ON p.id = pl.product_id
          GROUP BY p.id, p.name
          HAVING SUM(pl.quantity) > 0 AND COUNT(DISTINCT pl.location_id) > 1
          ORDER BY SUM(pl.quantity) DESC
          LIMIT 10
        `)
      : [];

    const wantsBranchTransfer = hasArabicOrEnglish(input.text, ['فرع', 'branch', 'المخزن']);
    const findings = [
      hasLocations ? `تم العثور على ${candidates.length} منتج يمكن مراجعته للتحويل بين المواقع.` : 'لا تتوفر بيانات مواقع مخزون كافية.',
      wantsBranchTransfer ? 'الطلب يشير إلى تحويل من المخزن إلى فرع.' : 'لم يتم تحديد فرع أو موقع هدف في الطلب.',
      'لا توجد أي حركة مخزون تم تنفيذها؛ هذا تخطيط فقط.'
    ];

    return {
      planId: input.planId,
      planType: input.planType,
      module: 'inventory',
      title: 'خطة تحويل مخزون آمنة',
      summary: 'تم إعداد تصور أولي لتحويل مخزون دون تنفيذ أي حركة.',
      findings,
      recommendations: [
        'تحديد موقع المصدر والفرع الهدف قبل إنشاء طلب موافقة.',
        'مراجعة الكميات يدويًا لتجنب سحب مخزون حرج من موقع آخر.',
        'استخدام المسودة للمراجعة فقط وعدم تنفيذ تحويل مباشر.'
      ],
      estimatedImpact: {
        candidateProducts: candidates.length,
        requiresLocationSelection: true
      },
      riskLevel: 'LEVEL_2_DRAFT',
      confidence: clampConfidence(hasLocations ? 0.68 : 0.45),
      requiresApproval: true,
      draftPayload: {
        fromLocation: null,
        toLocation: null,
        estimatedItems: candidates.slice(0, 5),
        sourcePlanType: input.planType,
        originalText: input.text
      },
      safetyNotes: NO_EXECUTION_SAFETY_NOTES
    };
  }
}

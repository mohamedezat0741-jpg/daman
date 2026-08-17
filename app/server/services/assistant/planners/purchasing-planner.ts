import type { AssistantPlanResult, AssistantPlanner, PlannerInput } from './planner-types.js';
import { clampConfidence, NO_EXECUTION_SAFETY_NOTES, rows, safeNumber, scalar, tableExists } from './planner-utils.js';

type SupplierOrderRow = {
  productId: string;
  sku: string | null;
  productName: string;
  supplierName: string | null;
  minStock: number | null;
  reorderQty: number | null;
  qty: number | null;
};

function suggestedQty(row: SupplierOrderRow) {
  const configured = safeNumber(row.reorderQty);
  if (configured > 0) return configured;
  const minStock = Math.max(0, safeNumber(row.minStock));
  const current = safeNumber(row.qty);
  return Math.max(1, Math.ceil((minStock * 2 || 1) - current));
}

export class PurchasingPlanner implements AssistantPlanner {
  plan(input: PlannerInput): AssistantPlanResult {
    const items = tableExists('products')
      ? rows<SupplierOrderRow>(`
          SELECT p.id as productId, p.sku, p.name as productName,
                 p.supplier_name as supplierName,
                 p.min_stock as minStock,
                 p.reorder_qty as reorderQty,
                 COALESCE(SUM(b.qty_on_hand), 0) as qty
          FROM products p
          LEFT JOIN inventory_balances b ON b.product_id = p.id
          WHERE COALESCE(p.is_active, 1) = 1
          GROUP BY p.id, p.sku, p.name, p.supplier_name, p.min_stock, p.reorder_qty
          HAVING COALESCE(SUM(b.qty_on_hand), 0) <= COALESCE(p.min_stock, 0)
          ORDER BY COALESCE(p.supplier_name, 'بدون مورد') ASC,
                   (COALESCE(p.min_stock, 0) - COALESCE(SUM(b.qty_on_hand), 0)) DESC
          LIMIT 30
        `)
      : [];

    const supplierGroups = new Map<string, SupplierOrderRow[]>();
    for (const item of items) {
      const key = item.supplierName || 'بدون مورد محدد';
      supplierGroups.set(key, [...(supplierGroups.get(key) ?? []), item]);
    }
    const topSupplier = Array.from(supplierGroups.entries()).sort((a, b) => b[1].length - a[1].length)[0] ?? null;
    const estimatedItems = items.slice(0, 12).map((item) => ({
      productId: item.productId,
      sku: item.sku,
      name: item.productName,
      supplierName: item.supplierName,
      currentQty: safeNumber(item.qty),
      minStock: safeNumber(item.minStock),
      suggestedQty: suggestedQty(item)
    }));

    const findings = [
      items.length
        ? `يوجد ${items.length} منتج مرشح لطلب شراء حسب حدود المخزون.`
        : 'لا توجد منتجات مرشحة لطلب شراء حسب البيانات الحالية.',
      topSupplier
        ? `أكبر مجموعة مرتبطة بالمورد: ${topSupplier[0]} بعدد ${topSupplier[1].length} منتج.`
        : 'لا توجد بيانات مورد كافية لتجميع الطلب.',
      `عدد الموردين المقترحين للمراجعة: ${supplierGroups.size}.`
    ];

    return {
      planId: input.planId,
      planType: input.planType,
      module: 'suppliers',
      title: 'خطة شراء حسب الموردين',
      summary: items.length
        ? `تم إعداد خطة شراء أولية تضم ${items.length} منتجًا مرشحًا.`
        : 'تم إعداد خطة شراء أولية ولا توجد منتجات ناقصة حاليًا.',
      findings,
      recommendations: [
        'تقسيم المسودة حسب المورد قبل طلب الاعتماد.',
        'مراجعة آخر أسعار الشراء يدويًا قبل إنشاء أي أمر شراء فعلي.',
        'استخدام المسودة كطلب مراجعة فقط دون إنشاء مشتريات.'
      ],
      estimatedImpact: {
        candidateItems: items.length,
        supplierGroups: supplierGroups.size,
        totalSuggestedQty: estimatedItems.reduce((sum, item) => sum + safeNumber(item.suggestedQty), 0),
        existingPurchases: tableExists('purchases') ? scalar('SELECT COUNT(1) as value FROM purchases') : null
      },
      riskLevel: 'LEVEL_2_DRAFT',
      confidence: clampConfidence(items.length ? 0.82 : 0.7),
      requiresApproval: true,
      draftPayload: {
        basis: 'supplier_low_stock_plan',
        estimatedItems,
        supplierStrategy: 'group_by_supplier_then_manual_review',
        sourcePlanType: input.planType,
        originalText: input.text
      },
      safetyNotes: NO_EXECUTION_SAFETY_NOTES
    };
  }
}

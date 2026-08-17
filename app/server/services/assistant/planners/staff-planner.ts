import type { AssistantPlanResult, AssistantPlanner, PlannerInput } from './planner-types.js';
import { clampConfidence, NO_EXECUTION_SAFETY_NOTES, rows, scalar, tableExists } from './planner-utils.js';

type StaffPerformanceRow = {
  staffId: string | null;
  staffName: string | null;
  salesCount: number | null;
  totalSales: number | null;
};

export class StaffPlanner implements AssistantPlanner {
  plan(input: PlannerInput): AssistantPlanResult {
    const hasSales = tableExists('sales');
    const hasStaff = tableExists('staff');
    const performance = hasSales
      ? rows<StaffPerformanceRow>(`
          SELECT s.staff_id as staffId,
                 COALESCE(st.name, ss.full_name, 'غير محدد') as staffName,
                 COUNT(1) as salesCount,
                 COALESCE(SUM(s.total), 0) as totalSales
          FROM sales s
          LEFT JOIN staff st ON st.id = s.staff_id
          LEFT JOIN sales_staff ss ON ss.id = s.staff_id
          WHERE s.status = 'posted'
            AND s.created_at >= datetime('now', '-30 days')
          GROUP BY s.staff_id, staffName
          ORDER BY totalSales DESC
          LIMIT 10
        `)
      : [];
    const activeStaff = hasStaff
      ? scalar("SELECT COUNT(1) as value FROM staff WHERE status IN ('active','enabled') OR status IS NULL")
      : tableExists('sales_staff')
        ? scalar('SELECT COUNT(1) as value FROM sales_staff WHERE COALESCE(is_active, 1) = 1')
        : 0;

    return {
      planId: input.planId,
      planType: input.planType,
      module: 'staff',
      title: 'خطة أداء الموظفين',
      summary: performance.length
        ? `تم تحليل أداء آخر 30 يومًا لعدد ${performance.length} موظف/مسؤول بيع.`
        : 'لا توجد بيانات أداء موظفين كافية للتخطيط التفصيلي.',
      findings: [
        `عدد الموظفين النشطين المقروءين: ${activeStaff}.`,
        performance[0] ? `الأعلى في آخر 30 يومًا: ${performance[0].staffName} بإجمالي ${Number(performance[0].totalSales ?? 0).toFixed(2)}.` : 'لا توجد مبيعات مرتبطة بموظفين في آخر 30 يومًا.',
        'لم يتم تعديل تارجت أو عمولات أو رواتب.'
      ],
      recommendations: [
        'مراجعة الأداء مع المدير قبل تحديد أي تارجت جديد.',
        'استخدام الخطة كمسودة مراجعة لا كقرار إداري.',
        'عدم تعديل عمولات أو رواتب من المساعد.'
      ],
      estimatedImpact: {
        activeStaff,
        periodDays: 30,
        performance
      },
      riskLevel: 'LEVEL_2_DRAFT',
      confidence: clampConfidence(hasSales ? 0.72 : 0.44),
      requiresApproval: true,
      draftPayload: {
        requestKind: 'staff_performance_review',
        basis: 'last_30_days_sales',
        estimatedImpact: { activeStaff, performance },
        sourcePlanType: input.planType,
        originalText: input.text
      },
      safetyNotes: NO_EXECUTION_SAFETY_NOTES
    };
  }
}

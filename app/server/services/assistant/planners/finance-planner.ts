import type { AssistantPlanResult, AssistantPlanner, PlannerInput } from './planner-types.js';
import { clampConfidence, NO_EXECUTION_SAFETY_NOTES, scalar, tableExists } from './planner-utils.js';

function today() {
  return new Date().toISOString().slice(0, 10);
}

export class FinancePlanner implements AssistantPlanner {
  plan(input: PlannerInput): AssistantPlanResult {
    const day = today();
    const salesToday = tableExists('sales')
      ? scalar("SELECT COUNT(1) as value FROM sales WHERE status = 'posted' AND substr(created_at,1,10) = ?", 0, day)
      : 0;
    const revenueToday = tableExists('sales')
      ? scalar("SELECT COALESCE(SUM(total),0) as value FROM sales WHERE status = 'posted' AND substr(created_at,1,10) = ?", 0, day)
      : 0;
    const expensesToday = tableExists('expenses')
      ? scalar("SELECT COALESCE(SUM(amount),0) as value FROM expenses WHERE substr(created_at,1,10) = ?", 0, day)
      : 0;
    const activeCashboxes = tableExists('cashboxes')
      ? scalar('SELECT COUNT(1) as value FROM cashboxes WHERE COALESCE(is_active, 1) = 1')
      : 0;
    const netSignal = revenueToday - expensesToday;

    return {
      planId: input.planId,
      planType: input.planType,
      module: 'finance',
      title: 'خطة ملخص مالي آمن',
      summary: `ملخص سيولة مبدئي: مبيعات اليوم ${revenueToday.toFixed(2)} ومصروفات اليوم ${expensesToday.toFixed(2)}.`,
      findings: [
        `عدد فواتير البيع المرحلة اليوم: ${salesToday}.`,
        `صافي إشارة السيولة اليوم: ${netSignal.toFixed(2)} قبل أي تسويات يدوية.`,
        `عدد الصناديق النشطة المقروءة: ${activeCashboxes}.`
      ],
      recommendations: [
        'مراجعة الصناديق المفتوحة والتسويات قبل اتخاذ قرار مالي.',
        'تحويل الملخص إلى طلب مراجعة فقط عند الحاجة.',
        'عدم دفع أو ترحيل أو تعديل أرصدة من المساعد.'
      ],
      estimatedImpact: {
        date: day,
        salesToday,
        revenueToday,
        expensesToday,
        netSignal,
        activeCashboxes
      },
      riskLevel: 'LEVEL_2_DRAFT',
      confidence: clampConfidence(tableExists('sales') ? 0.78 : 0.48),
      requiresApproval: true,
      draftPayload: {
        requestKind: 'finance_review',
        basis: 'cash_summary_plan',
        estimatedImpact: { salesToday, revenueToday, expensesToday, netSignal, activeCashboxes },
        sourcePlanType: input.planType,
        originalText: input.text
      },
      safetyNotes: NO_EXECUTION_SAFETY_NOTES
    };
  }
}

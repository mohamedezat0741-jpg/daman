import { AlertPanel } from '../../../../common/ModuleShell';
import type { FinanceOverview, ReportsOverview } from '../../../../../../shared/types/ipc';

type Props = { overview?: ReportsOverview; finance?: FinanceOverview };

export function OperationalAlertsPanel({ overview, finance }: Props) {
  const alerts = [
    (overview?.returnsTotal ?? 0) > (overview?.salesTotal ?? 0) * 0.2 ? { tone: 'warning' as const, text: 'نسبة المرتجعات مرتفعة مقارنة بالمبيعات.' } : null,
    (finance?.expenseRatioPct ?? 0) > 20 ? { tone: 'warning' as const, text: 'نسبة المصروفات أعلى من الطبيعي وتحتاج مراجعة.' } : null,
    (finance?.netProfit ?? 0) < 0 ? { tone: 'error' as const, text: 'صافي الربح سالب خلال الفترة الحالية.' } : null,
    (overview?.repairsOutstandingTotal ?? 0) > 0 ? { tone: 'neutral' as const, text: 'هناك مستحقات صيانة مفتوحة تحتاج متابعة.' } : null
  ].filter(Boolean) as Array<{ tone: 'neutral' | 'warning' | 'error'; text: string }>;

  return (
    <section className="rounded-3xl border border-slate-800/80 bg-slate-950/70 p-5">
      <header className="mb-4">
        <h4 className="text-xl font-bold text-white">تنبيهات تشغيلية</h4>
        <p className="mt-1 text-sm text-slate-400">أهم ما يحتاج قرارًا الآن.</p>
      </header>
      <div className="space-y-3">
        {alerts.length ? alerts.map((item, index) => <AlertPanel key={index} tone={item.tone}>{item.text}</AlertPanel>) : <AlertPanel tone="success">لا توجد تنبيهات حرجة في هذه اللحظة.</AlertPanel>}
      </div>
    </section>
  );
}

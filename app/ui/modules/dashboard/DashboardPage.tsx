import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import type { DashboardSummary } from '../../../shared/types/ipc.js';
import { AttendanceTerminalModal } from '../../components/AttendanceTerminalModal';
import { AlertPanel, ModuleShell, formatDateTime } from '../common/ModuleShell';

function formatMoney(value: number) {
  return new Intl.NumberFormat('ar-EG', { style: 'currency', currency: 'EGP', maximumFractionDigits: 2 }).format(value || 0);
}

function ActionCard({
  title,
  subtitle,
  tone = 'neutral',
  onClick
}: {
  title: string;
  subtitle: string;
  tone?: 'primary' | 'neutral' | 'warning';
  onClick: () => void;
}) {
  const toneClasses = {
    primary: 'border-emerald-600/50 bg-emerald-950/20 text-emerald-50 hover:border-emerald-400',
    neutral: 'border-slate-800 bg-slate-950 text-slate-100 hover:border-slate-600',
    warning: 'border-amber-700/50 bg-amber-950/10 text-amber-50 hover:border-amber-500'
  } as const;

  return (
    <button onClick={onClick} className={`rounded-2xl border p-4 text-right transition ${toneClasses[tone]}`}>
      <div className="text-base font-bold">{title}</div>
      <div className="mt-2 text-sm text-slate-300">{subtitle}</div>
    </button>
  );
}

function StatusTile({
  label,
  value,
  helper,
  tone = 'neutral'
}: {
  label: string;
  value: string;
  helper?: string;
  tone?: 'neutral' | 'success' | 'warning' | 'danger';
}) {
  const toneClasses = {
    neutral: 'border-slate-800 bg-slate-950 text-slate-100',
    success: 'border-emerald-700/40 bg-emerald-950/15 text-emerald-100',
    warning: 'border-amber-700/40 bg-amber-950/10 text-amber-100',
    danger: 'border-rose-700/40 bg-rose-950/10 text-rose-100'
  } as const;

  return (
    <div className={`rounded-2xl border p-4 ${toneClasses[tone]}`}>
      <div className="text-xs text-slate-400">{label}</div>
      <div className="mt-2 text-xl font-bold">{value}</div>
      {helper ? <div className="mt-2 text-xs text-slate-400">{helper}</div> : null}
    </div>
  );
}

export function DashboardPage() {
  const navigate = useNavigate();
  const [terminalOpen, setTerminalOpen] = useState(false);

  const { data, isLoading, error } = useQuery({
    queryKey: ['dashboard-summary'],
    queryFn: async () => {
      const result = await window.daman.getDashboardSummary();
      if (!result.ok) throw new Error(result.error);
      return result.data as DashboardSummary;
    }
  });

  const smartAlerts = useMemo(() => {
    const alerts: Array<{ tone: 'warning' | 'error' | 'success'; text: string }> = [];
    if ((data?.lowStockCount ?? 0) > 0) alerts.push({ tone: 'warning', text: `يوجد ${data?.lowStockCount ?? 0} صنفًا تحت حد الطلب. راجع المخزون الآن.` });
    if ((data?.customerBalanceTotal ?? 0) > 0) alerts.push({ tone: 'warning', text: `إجمالي مديونية العملاء الحالية ${formatMoney(data?.customerBalanceTotal ?? 0)}. جهّز متابعة التحصيل.` });
    if ((data?.cashboxBalanceTotal ?? 0) <= 0) alerts.push({ tone: 'error', text: 'رصيد الخزنة التشغيلية صفر أو أقل. راجع حالة الدرج قبل أي حركة نقدية.' });
    if ((data?.todayInvoicesCount ?? 0) > 0 && (data?.todaySalesTotal ?? 0) > 0) alerts.push({ tone: 'success', text: `اليوم سار فعليًا: ${data?.todayInvoicesCount ?? 0} فاتورة بإجمالي ${formatMoney(data?.todaySalesTotal ?? 0)}.` });
    return alerts.slice(0, 4);
  }, [data]);

  const activityFeed = useMemo(() => {
    return (data?.recentSales ?? []).map((sale) => ({
      id: sale.invoiceNo,
      title: `فاتورة ${sale.invoiceNo}`,
      subtitle: `إجمالي ${formatMoney(sale.total)} • ${formatDateTime(sale.createdAt)}`
    }));
  }, [data]);

  return (
    <>
      <ModuleShell title="لوحة التحكم" subtitle="الواجهة التشغيلية السريعة المبنية على الحالة الحالية، الأفعال المهمة، والتنبيهات التي تحتاج قرارًا الآن.">
        {isLoading ? <AlertPanel tone="neutral">جارٍ تحميل المؤشرات التشغيلية...</AlertPanel> : null}
        {error ? <AlertPanel tone="error">{(error as Error).message}</AlertPanel> : null}

        <div className="grid gap-4 xl:grid-cols-[1.25fr_0.75fr]">
          <div className="space-y-4">
            <section className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
              <StatusTile label="حالة الخزنة" value={(data?.cashboxBalanceTotal ?? 0) > 0 ? 'جاهزة' : 'تحتاج مراجعة'} helper={`الرصيد التشغيلي ${formatMoney(data?.cashboxBalanceTotal ?? 0)}`} tone={(data?.cashboxBalanceTotal ?? 0) > 0 ? 'success' : 'danger'} />
              <StatusTile label="صافي اليوم التشغيلي" value={formatMoney(data?.todayNetOperational ?? 0)} helper="بعد المبيعات والمصروفات" tone={(data?.todayNetOperational ?? 0) >= 0 ? 'success' : 'danger'} />
              <StatusTile label="المصروفات اليوم" value={formatMoney(data?.todayExpensesTotal ?? 0)} helper="حركة اليوم" tone={(data?.todayExpensesTotal ?? 0) > 0 ? 'warning' : 'neutral'} />
              <StatusTile label="رصيد المحافظ" value={formatMoney(data?.walletBalanceTotal ?? 0)} helper="المتاح حاليًا" />
            </section>

            <section className="rounded-2xl border border-slate-800 bg-slate-950/90 p-4">
              <div className="mb-4 flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-lg font-bold">إجراءات سريعة</h3>
                  <p className="text-sm text-slate-400">اختصر أول 80% من الشغل اليومي من هنا بدل الدوران بين الشاشات.</p>
                </div>
                <div className="rounded-full border border-slate-700 px-3 py-1 text-xs text-slate-400">Action-driven dashboard</div>
              </div>
              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                <ActionCard title="بيع سريع" subtitle="انتقل مباشرة إلى نقطة البيع مع واجهة دفع أسرع." tone="primary" onClick={() => navigate('/pos')} />
                <ActionCard title="محطة الحضور والانصراف" subtitle="تشغيل يومي سريع لتسجيل الحضور أو الانصراف دون فتح إدارة الموظفين." tone="warning" onClick={() => setTerminalOpen(true)} />
                <ActionCard title="استلام عميل" subtitle="راجع رصيد عميل أو نفّذ سدادًا بدون تضييع وقت." onClick={() => navigate('/customers')} />
                <ActionCard title="الخزنة والتسوية" subtitle="راجع حالة الدرج والتسويات اليومية فورًا." tone="warning" onClick={() => navigate('/cashbox')} />
                <ActionCard title="حملة تسويق" subtitle="صمّم حملة تعتمد على الجمهور والمنتجات فعليًا." onClick={() => navigate('/marketing')} />
                <ActionCard title="أصناف ومخزون" subtitle="راجع الأصناف والمخزون قبل أن تتعطل نقطة البيع." onClick={() => navigate('/products')} />
              </div>
            </section>

            <section className="rounded-2xl border border-slate-800 bg-slate-950/90 p-4">
              <div className="mb-3 flex items-center justify-between">
                <div>
                  <h3 className="text-lg font-bold">تنبيهات ذكية</h3>
                  <p className="text-sm text-slate-400">المطلوب الآن، لا جداول ميتة ولا ضوضاء.</p>
                </div>
                <span className="text-xs text-slate-500">{smartAlerts.length} تنبيه</span>
              </div>
              <div className="space-y-2">
                {smartAlerts.length ? smartAlerts.map((alert, index) => (
                  <AlertPanel key={`${alert.text}-${index}`} tone={alert.tone === 'error' ? 'error' : alert.tone === 'warning' ? 'warning' : 'success'}>
                    {alert.text}
                  </AlertPanel>
                )) : <div className="rounded-2xl border border-dashed border-slate-700 p-8 text-center text-slate-500">لا توجد تنبيهات حرجة الآن. هذا يعني أن التشغيل اليومي تحت السيطرة.</div>}
              </div>
            </section>
          </div>

          <section className="space-y-4">
            <div className="rounded-2xl border border-slate-800 bg-slate-950/90 p-4">
              <h3 className="text-lg font-bold">نبض التشغيل</h3>
              <p className="mt-1 text-sm text-slate-400">الأرقام التي تساعدك على قرار، لا على الفرجة.</p>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <StatusTile label="الخزنة الرئيسية" value={formatMoney(data?.mainCashboxBalanceTotal ?? 0)} />
                <StatusTile label="المبيعات اليوم" value={formatMoney(data?.todaySalesTotal ?? 0)} helper={`${data?.todayInvoicesCount ?? 0} فاتورة`} tone="success" />
                <StatusTile label="سجل المرتجعات" value={formatMoney(data?.todayReturnsTotal ?? 0)} helper="راجع المرتجعات الحالية" tone={(data?.todayReturnsTotal ?? 0) > 0 ? 'warning' : 'neutral'} />
                <StatusTile label="العملاء" value={formatMoney(data?.customerBalanceTotal ?? 0)} helper="رصيد يحتاج متابعة" tone={(data?.customerBalanceTotal ?? 0) > 0 ? 'warning' : 'neutral'} />
              </div>
            </div>

            <div className="rounded-2xl border border-slate-800 bg-slate-950/90 p-4">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-lg font-bold">آخر النشاط</h3>
                <button onClick={() => navigate('/summary')} className="rounded-xl border border-slate-700 px-3 py-2 text-xs text-slate-300 hover:border-emerald-600">
                  عرض الملخص الكامل
                </button>
              </div>
              <div className="space-y-3">
                {activityFeed.length ? activityFeed.map((item) => (
                  <div key={item.id} className="rounded-2xl border border-slate-800 bg-slate-900/60 p-3">
                    <div className="font-bold text-slate-100">{item.title}</div>
                    <div className="mt-1 text-sm text-slate-400">{item.subtitle}</div>
                  </div>
                )) : <div className="rounded-2xl border border-dashed border-slate-700 p-8 text-center text-slate-500">لا توجد حركة بيع حديثة لعرضها الآن.</div>}
              </div>
            </div>
          </section>
        </div>
      </ModuleShell>

      <AttendanceTerminalModal isOpen={terminalOpen} onClose={() => setTerminalOpen(false)} />
    </>
  );
}

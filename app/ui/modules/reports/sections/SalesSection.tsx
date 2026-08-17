import { TableShell, formatMoney } from '../../common/ModuleShell';
import type { ReportsOverview, FinanceOverview } from '../../../../shared/types/ipc.js';

function StatCard({ label, value, helper }: { label: string; value: string; helper?: string }) {
  return (
    <div className="rounded-3xl border border-slate-800 bg-slate-950/60 p-4">
      <div className="text-xs text-slate-500">{label}</div>
      <div className="mt-2 text-2xl font-bold text-emerald-300">{value}</div>
      {helper ? <div className="mt-1 text-xs text-slate-400">{helper}</div> : null}
    </div>
  );
}

function Panel({ title, subtitle, children }: { title: string; subtitle: string; children: React.ReactNode }) {
  return (
    <section className="rounded-3xl border border-slate-800 bg-slate-950/50 p-5">
      <div className="mb-4">
        <h3 className="text-lg font-bold text-white">{title}</h3>
        <p className="mt-1 text-sm text-slate-400">{subtitle}</p>
      </div>
      {children}
    </section>
  );
}

type Props = {
  overview?: ReportsOverview;
  finance?: FinanceOverview;
};

export default function SalesSection({ overview, finance }: Props) {
  const paymentRows = overview?.paymentMethods ?? [];
  const topProducts = (overview as any)?.topProducts ?? [];
  const salesByUser = finance?.salesByUser ?? [];
  const averageInvoice = Number(finance?.averageInvoice ?? 0);
  const salesTotal = Number(overview?.salesTotal ?? 0);
  const returnsTotal = Number(overview?.returnsTotal ?? 0);
  const netSales = Number(overview?.netSales ?? 0);
  const invoicesCount = Number(overview?.salesCount ?? 0);

  return (
    <div className="space-y-6">
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <StatCard label="إجمالي المبيعات" value={formatMoney(salesTotal)} helper="إجمالي الفواتير المباعة" />
        <StatCard label="إجمالي المرتجعات" value={formatMoney(returnsTotal)} helper="قيمة فواتير الإرجاع" />
        <StatCard label="صافي المبيعات" value={formatMoney(netSales)} helper="المبيعات بعد المرتجعات" />
        <StatCard label="متوسط الفاتورة" value={formatMoney(averageInvoice)} helper={`عدد الفواتير ${invoicesCount}`} />
      </div>

      <div className="grid gap-6 xl:grid-cols-3">
        <Panel title="طرق الدفع" subtitle="توزيع التحصيل حسب القناة.">
          <div className="space-y-3">
            {!paymentRows.length ? <div className="rounded-2xl border border-dashed border-slate-700 p-4 text-sm text-slate-500">لا توجد طرق دفع مسجلة بعد.</div> : paymentRows.map((row: any) => (
              <div key={row.method} className="flex items-center justify-between rounded-2xl border border-slate-800 bg-slate-900/60 px-4 py-3">
                <div className="text-sm text-slate-300">{row.method}</div>
                <div className="font-semibold text-emerald-200">{formatMoney(Number(row.total ?? 0))}</div>
              </div>
            ))}
          </div>
        </Panel>

        <Panel title="أفضل الأصناف مبيعًا" subtitle="الأصناف الأعلى حركة في البيع.">
          <div className="space-y-3">
            {!topProducts.length ? <div className="rounded-2xl border border-dashed border-slate-700 p-4 text-sm text-slate-500">لا توجد بيانات أصناف بعد.</div> : topProducts.map((row: any) => (
              <div key={row.name} className="flex items-center justify-between rounded-2xl border border-slate-800 bg-slate-900/60 px-4 py-3">
                <div>
                  <div className="font-medium text-white">{row.name}</div>
                  <div className="text-xs text-slate-500">الكمية {Number(row.qty ?? 0)}</div>
                </div>
                <div className="font-semibold text-cyan-200">{formatMoney(Number(row.total ?? 0))}</div>
              </div>
            ))}
          </div>
        </Panel>

        <Panel title="أداء المستخدمين" subtitle="أعلى المستخدمين من حيث قيمة المبيعات.">
          <div className="space-y-3">
            {!salesByUser.length ? <div className="rounded-2xl border border-dashed border-slate-700 p-4 text-sm text-slate-500">لا توجد بيانات مستخدمين بعد.</div> : salesByUser.slice(0, 6).map((row) => (
              <div key={row.userName} className="rounded-2xl border border-slate-800 bg-slate-900/60 px-4 py-3">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="font-medium text-white">{row.userName}</div>
                    <div className="text-xs text-slate-500">{row.invoices} فاتورة</div>
                  </div>
                  <div className="font-semibold text-violet-200">{formatMoney(row.total)}</div>
                </div>
              </div>
            ))}
          </div>
        </Panel>
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <Panel title="ملخص فواتير المبيعات" subtitle="نظرة سريعة على المقاييس الأساسية للمبيعات.">
          <TableShell
            headers={['المؤشر', 'القيمة']}
            emptyText="لا توجد بيانات"
            rows={[
              ['عدد الفواتير', invoicesCount],
              ['إجمالي المبيعات', formatMoney(salesTotal)],
              ['إجمالي المرتجعات', formatMoney(returnsTotal)],
              ['صافي المبيعات', formatMoney(netSales)],
              ['متوسط الفاتورة', formatMoney(averageInvoice)]
            ]}
          />
        </Panel>

        <Panel title="قائمة الأداء البيعي" subtitle="تفصيل حسب المستخدم لقراءة النشاط بسرعة.">
          <TableShell
            headers={['المستخدم', 'عدد الفواتير', 'الإجمالي']}
            emptyText="لا توجد بيانات نشاط بيعي"
            rows={salesByUser.map((row) => [row.userName, row.invoices, formatMoney(row.total)])}
          />
        </Panel>
      </div>
    </div>
  );
}

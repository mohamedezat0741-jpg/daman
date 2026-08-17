export type ReportsSectionKey =
  | 'executive'
  | 'sales'
  | 'finance'
  | 'inventory'
  | 'consistency'
  | 'issues'
  | 'drilldowns';

type ReportsSidebarProps = {
  activeSection: ReportsSectionKey;
  onChange: (section: ReportsSectionKey) => void;
};

const items: Array<{ key: ReportsSectionKey; label: string; description: string }> = [
  { key: 'executive', label: 'الملخص التنفيذي', description: 'الصورة العامة السريعة' },
  { key: 'sales', label: 'المبيعات', description: 'البيع، طرق الدفع، الأداء' },
  { key: 'finance', label: 'المالية', description: 'الربح والتدفق والهوامش' },
  { key: 'inventory', label: 'المخزون', description: 'التنبيهات والربحية' },
  { key: 'consistency', label: 'الاتساق والمراجعة', description: 'مزامنة وتسويات آمنة' },
  { key: 'issues', label: 'سجل المشاكل', description: 'الحالات القابلة للتنفيذ' },
  { key: 'drilldowns', label: 'تفاصيل متعمقة', description: 'تفصيل الدفاتر والفجوات' }
];

export function ReportsSidebar({ activeSection, onChange }: ReportsSidebarProps) {
  return (
    <aside className="rounded-[26px] border border-slate-800/80 bg-slate-900/70 p-3 shadow-xl shadow-black/10">
      <div className="mb-3 rounded-2xl border border-slate-800/80 bg-slate-950/70 px-4 py-3">
        <div className="text-xs font-medium tracking-[0.2em] text-emerald-300/80">REPORTS</div>
        <div className="mt-2 text-lg font-bold text-white">مساحات التقارير</div>
        <p className="mt-1 text-xs leading-6 text-slate-400">
          افصل الملخص عن المبيعات والمالية والمخزون حتى تظل القرارات أوضح وأسهل في المتابعة.
        </p>
      </div>

      <nav className="space-y-2">
        {items.map((item) => {
          const active = item.key === activeSection;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => onChange(item.key)}
              className={[
                'w-full rounded-2xl border px-4 py-3 text-right transition',
                active
                  ? 'border-emerald-600/60 bg-emerald-950/30 text-white shadow-lg shadow-emerald-950/20'
                  : 'border-slate-800 bg-slate-950/60 text-slate-300 hover:border-slate-700 hover:bg-slate-900'
              ].join(' ')}
            >
              <div className="text-sm font-bold">{item.label}</div>
              <div className="mt-1 text-xs text-slate-400">{item.description}</div>
            </button>
          );
        })}
      </nav>
    </aside>
  );
}

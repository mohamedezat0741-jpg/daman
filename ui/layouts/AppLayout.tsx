import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { MODULES } from '@shared/constants/modules';
import { useAuth } from '@ui/auth/AuthContext';
import { canAccessModule } from '@ui/auth/permission-helpers';

const routes: Record<string, string> = {
  POS: '/pos', Returns: '/returns', Products: '/products', Categories: '/categories', Customers: '/customers',
  Suppliers: '/suppliers', Purchases: '/purchases', 'Invoice Archive': '/invoice-archive', Expenses: '/expenses', Wallets: '/wallets', Terminals: '/terminals', Perfumes: '/perfumes',
  'Stock Count': '/stock-count', 'Barcode Center': '/barcode-center', 'Wallet Transfers': '/wallet-transfers', 'Service Machines': '/service-machines', Cashbox: '/cashbox', 'Main Cashbox': '/main-cashbox', 'Drawer Settlement': '/drawer-settlement', Reports: '/reports',
  Dashboard: '/', Summary: '/summary', Marketing: '/marketing', Repairs: '/repairs', 'Sales Staff': '/sales-staff',
  Settings: '/settings', AuditWatch: '/audit', Admin: '/admin', 'Developer Assistant': '/dev-assistant'
};

const labels: Record<string, string> = {
  Dashboard: 'لوحة التحكم', POS: 'شاشة البيع', Returns: 'المرتجعات', Products: 'المنتجات', Categories: 'الأقسام', Customers: 'العملاء', Suppliers: 'الموردون', Purchases: 'المشتريات', 'Invoice Archive': 'أرشيف المستندات', Expenses: 'المصروفات', 'Wallet Transfers': 'المحافظ الإلكترونية', 'Service Machines': 'خدمات الماكينات', Wallets: 'تحويلات المحافظ الداخلية', Terminals: 'ترمينالات البطاقات', Perfumes: 'العطور', 'Stock Count': 'الجرد', 'Barcode Center': 'مركز الباركود', Cashbox: 'الخزن', 'Main Cashbox': 'الخزنة الرئيسية', 'Drawer Settlement': 'تسوية الدرج', Reports: 'التقارير', Summary: 'الملخص', Marketing: 'التسويق', Repairs: 'الصيانة', 'Sales Staff': 'المبيعات والعمولات', Settings: 'الإعدادات', AuditWatch: 'سجل المراجعة', Admin: 'الإدارة', 'Developer Assistant': 'مساعد التطوير'
};



const NAV_SECTIONS: Array<{ title: string; modules: string[] }> = [
  {
    title: 'الأقسام التشغيلية',
    modules: ['Dashboard', 'POS', 'Returns', 'Products', 'Categories', 'Customers', 'Suppliers', 'Purchases', 'Repairs', 'Expenses', 'Invoice Archive', 'Reports', 'Summary', 'Marketing', 'Sales Staff', 'Perfumes', 'Stock Count', 'Barcode Center', 'Cashbox', 'Main Cashbox', 'Drawer Settlement']
  },
  {
    title: 'الأقسام المالية المستقلة',
    modules: ['Wallet Transfers', 'Service Machines', 'Wallets', 'Terminals']
  },
  {
    title: 'الإدارة والمتابعة',
    modules: ['AuditWatch', 'Admin', 'Settings', 'Developer Assistant']
  }
];

const routeHints: Record<string, string> = {
  '/': 'مؤشرات عامة للنظام',
  '/pos': 'بيع سريع للكاشير',
  '/returns': 'مرتجعات كاملة أو جزئية',
  '/products': 'إدارة الأصناف والصور',
  '/categories': 'تصنيفات المنتجات',
  '/customers': 'ملفات العملاء وكشف الحساب',
  '/suppliers': 'ملفات الموردين وكشف الحساب',
  '/purchases': 'فواتير الشراء والمرتجعات',
  '/invoice-archive': 'بحث وطباعة وتصدير المستندات',
  '/expenses': 'تسجيل ومراجعة المصروفات',
  '/wallet-transfers': 'سحب وإيداع نقدي للمحافظ مع العمولات والتسوية اليومية.',
  '/service-machines': 'إدارة رصيد الماكينات، بيع الخدمات، والكاش المحصل وتسويات المندوب.',
  '/wallets': 'تحويل بين محافظ الرصيد الداخلية دون أي علاقة بسداد الفواتير.',
  '/terminals': 'أجهزة البطاقات المستخدمة كوسيلة سداد داخل الفاتورة فقط.',
  '/perfumes': 'العطور والتركيبات والإنتاج',
  '/stock-count': 'جلسات الجرد وفروقات المخزون',
  '/barcode-center': 'توليد وطباعة الباركود',
  '/cashbox': 'الخزن اليومية',
  '/main-cashbox': 'الخزنة الرئيسية',
  '/drawer-settlement': 'فتح وإغلاق الدرج',
  '/reports': 'التقارير المالية والتشغيلية',
  '/summary': 'ملخصات وتشخيص سريع',
  '/marketing': 'حملات وتسويق عبر واتساب',
  '/repairs': 'الصيانة والمدفوعات',
  '/sales-staff': 'العمولات والأهداف',
  '/settings': 'الإعدادات العامة والطباعة وواتساب',
  '/audit': 'سجل المراجعة والتغييرات',
  '/admin': 'المستخدمون والأدوار والصلاحيات',
  '/dev-assistant': 'مساعد تطوير محدود لتوليد patch منظم ومراجعة الفجوات'
};

export function AppLayout() {
  const navigate = useNavigate();
  const { session, logout } = useAuth();

  async function handleLogout() {
    await logout();
    navigate('/login', { replace: true });
  }

  const visibleModules = MODULES.filter((moduleKey) => {
    if (moduleKey === 'Developer Assistant') {
      return session?.user?.roleIds?.includes('role-admin');
    }
    return canAccessModule(session?.user, moduleKey);
  });

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <div className="mx-auto grid min-h-screen max-w-[1800px] grid-cols-[300px_minmax(0,1fr)] gap-6 px-4 py-4 xl:px-6">
      <aside className="sticky top-4 h-[calc(100vh-2rem)] overflow-hidden rounded-[28px] border border-slate-800/80 bg-slate-900/90 p-4 shadow-2xl shadow-black/30 backdrop-blur">
        <div className="mb-4 rounded-[24px] bg-gradient-to-br from-emerald-500/20 via-slate-900 to-slate-950 p-5 ring-1 ring-emerald-500/25">
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="text-xs font-medium tracking-[0.25em] text-emerald-300/80">DESKTOP ERP</div>
              <h1 className="mt-2 text-2xl font-bold">DAMAN POS</h1>
            </div>
            <div className="rounded-2xl border border-emerald-500/20 bg-emerald-500/10 px-3 py-2 text-[11px] text-emerald-200">LIVE LOCAL</div>
          </div>
          <p className="mt-2 text-sm text-slate-300">نظام نقاط بيع وإدارة تشغيل مصمم للعربية والعمل المحلي أولًا.</p>
          <p className="mt-2 text-xs text-slate-500">مبني للعمل المكتبي المستقر مع توسعة لاحقة للشبكة والفروع.</p>
          <div className="mt-4 rounded-xl border border-slate-800 bg-slate-950/70 p-3 text-xs text-slate-300">
            <div><span className="text-slate-500">المستخدم:</span> {session?.user.fullName ?? '—'}</div>
            <div><span className="text-slate-500">اسم الدخول:</span> {session?.user.username ?? '—'}</div>
            <div><span className="text-slate-500">الأدوار:</span> {(session?.user.roleIds ?? []).join('، ') || '—'}</div>
          </div>
          <button onClick={handleLogout} className="mt-3 w-full rounded-xl border border-rose-700 bg-rose-950/40 px-3 py-2 text-sm font-bold text-rose-200 transition hover:bg-rose-900/60">تسجيل الخروج</button>
        </div>
        <nav className="grid max-h-[calc(100vh-250px)] gap-3 overflow-y-auto pr-1">
          {NAV_SECTIONS.map((section) => {
            const sectionModules = section.modules.filter((moduleKey) => visibleModules.includes(moduleKey as typeof visibleModules[number]));
            if (!sectionModules.length) return null;
            return (
              <div key={section.title} className="space-y-2">
                <div className="px-2 text-[11px] font-bold tracking-[0.2em] text-slate-500">{section.title}</div>
                <div className="grid gap-2">
                  {sectionModules.map((moduleKey) => (
                    <NavLink
                      key={moduleKey}
                      to={routes[moduleKey]}
                      className={({ isActive }) =>
                        `rounded-2xl border px-3 py-3 text-sm transition ${isActive ? 'border-emerald-500/40 bg-emerald-600/20 text-white shadow-lg shadow-emerald-950/30' : 'border-slate-800 bg-slate-800/80 hover:border-slate-700 hover:bg-slate-800'}`
                      }
                    >
                      <div className="font-medium">{labels[moduleKey] ?? moduleKey}</div>
                      <div className="mt-1 text-[11px] text-slate-300/80">{routeHints[routes[moduleKey]] ?? ''}</div>
                    </NavLink>
                  ))}
                </div>
              </div>
            );
          })}
        </nav>
      </aside>
      <main className="min-w-0 rounded-[28px] border border-slate-800/80 bg-slate-900/55 p-6 shadow-2xl shadow-black/20 backdrop-blur">
        <Outlet />
      </main>
      </div>
    </div>
  );
}

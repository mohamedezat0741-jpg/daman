import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { MODULES } from '@shared/constants/modules';
import { useAuth } from '@ui/auth/AuthContext';
import { canAccessModule } from '@ui/auth/permission-helpers';
import { CopilotFloatingButton } from '@ui/modules/copilot';

type ModuleKey = (typeof MODULES)[number];

type NavSection = {
  id: string;
  title: string;
  description: string;
  modules: ModuleKey[];
};

const routes: Record<ModuleKey, string> = {
  dashboard: '/',
  pos: '/pos',
  returns: '/returns',
  products: '/products',
  compatibility: '/compatibility-studio',
  mobile_compatibility: '/mobile-compatibility',
  categories: '/categories',
  customers: '/customers',
  suppliers: '/suppliers',
  purchases: '/purchases',
  invoice_archive: '/invoice-archive',
  expenses: '/expenses',
  wallet_transfers: '/wallet-transfers',
  wallets: '/wallets',
  terminals: '/terminals',
  perfumes: '/perfumes',
  stock_count: '/stock-count',
  barcode: '/barcode-center',
  cashbox: '/cashbox',
  main_cashbox: '/main-cashbox',
  drawer_settlement: '/drawer-settlement',
  reports: '/reports',
  feasibility: '/feasibility',
  summary: '/summary',
  marketing: '/marketing',
  repairs: '/repairs',
  sales_staff: '/sales-staff',
  settings: '/settings',
  audit: '/audit',
  fraud_risk: '/risk-dashboard',
  admin: '/admin',
  dev_assistant: '/dev-assistant',
  assistant_command_center: '/assistant-command-center',
  handoffs: '/handoffs',
  service_machines: '/service-machines',
};

const labels: Record<ModuleKey, string> = {
  dashboard: 'الرئيسية',
  pos: 'نقطة البيع',
  returns: 'سجل المرتجعات',
  products: 'المنتجات',
  compatibility: 'Compatibility Studio',
  mobile_compatibility: 'توافق الموبايل',
  categories: 'التصنيفات',
  customers: 'العملاء',
  suppliers: 'الموردون',
  purchases: 'المشتريات',
  invoice_archive: 'أرشيف المستندات',
  expenses: 'المصروفات',
  wallet_transfers: 'المحافظ الإلكترونية',
  wallets: 'المحافظ الداخلية',
  terminals: 'ترمينالات البطاقات',
  perfumes: 'العطور',
  stock_count: 'الجرد',
  barcode: 'مركز الباركود',
  cashbox: 'الخزنة اليومية',
  main_cashbox: 'الخزنة الرئيسية',
  drawer_settlement: 'تسوية الدرج',
  reports: 'التقارير',
  feasibility: 'دراسة الجدوى',
  summary: 'الملخص',
  marketing: 'التسويق',
  repairs: 'الصيانة',
  sales_staff: 'إدارة الموظفين',
  settings: 'الإعدادات',
  audit: 'سجل المراجعة',
  fraud_risk: 'لوحة المخاطر',
  admin: 'الإدارة',
  dev_assistant: 'مساعد التطوير',
  assistant_command_center: 'مركز قيادة المساعد',
  handoffs: 'مركز التنفيذ اليدوي',
  service_machines: 'خدمات الماكينات',
};

const routeHints: Record<string, string> = {
  '/': 'مؤشرات عامة واختصارات تشغيل.',
  '/pos': 'بيع سريع وتحكم في الفاتورة.',
  '/returns': 'سجل المرتجعات الكاملة والجزئية ومراجعة حركات الاسترداد.',
  '/products': 'إدارة الأصناف والصور والأسعار.',
  '/compatibility-studio': 'إدارة الأجهزة والعلاقات والتعارضات والاعتمادات.',
  '/mobile-compatibility': 'بحث توافق الموبايل والمنتجات المتوافقة والفحص الفني.',
  '/categories': 'تجميع وتنظيم التصنيفات.',
  '/customers': 'الملفات والأرصدة والسداد.',
  '/suppliers': 'الموردون وكشف الحساب.',
  '/purchases': 'فواتير الشراء والترحيل.',
  '/invoice-archive': 'بحث وطباعة وتصدير المستندات.',
  '/expenses': 'تسجيل ومراجعة المصروفات.',
  '/wallet-transfers': 'سحب وإيداع نقدي للمحافظ مع العمولات.',
  '/service-machines': 'بيع الخدمات وتسويات الماكينات.',
  '/wallets': 'تحويل بين المحافظ الداخلية فقط.',
  '/terminals': 'متابعة أجهزة البطاقات داخل الفاتورة.',
  '/perfumes': 'الخامات والعبوات والإنتاج.',
  '/stock-count': 'جلسات الجرد والفروقات.',
  '/barcode-center': 'توليد وطباعة الباركود.',
  '/cashbox': 'الخزن اليومية والحركات.',
  '/main-cashbox': 'الخزنة الرئيسية والتحويلات.',
  '/drawer-settlement': 'فتح وإغلاق وتسوية الدرج.',
  '/reports': 'تقارير مالية وتشغيلية.',
  '/feasibility': 'تحليل ربحية وتشخيص أعمال ونقطة تعادل مبني على البيانات الفعلية.',
  '/summary': 'ملخص سريع للحالة.',
  '/marketing': 'حملات ورسائل ومتابعة التنفيذ.',
  '/repairs': 'أوامر الصيانة والتحصيل.',
  '/sales-staff': 'Workforce control وتشغيل الموظفين.',
  '/settings': 'الإعدادات العامة والطباعة وواتساب.',
  '/audit': 'سجل المراجعة وتتبع من غيّر ماذا ومتى.',
  '/risk-dashboard': 'مراقبة المخاطر ومؤشرات الاحتيال.',
  '/admin': 'المستخدمون والأدوار والصلاحيات.',
  '/dev-assistant': 'أدوات تطوير ومراجعة منظمة.',
  '/assistant-command-center': 'مراقبة موحدة لجميع مخرجات نظام المساعد.',
  '/handoffs': 'مراجعة handoffs وتحويلها يدويًا إلى شاشة العمل المناسبة.',
};

const moduleAccessKeys: Record<ModuleKey, string> = {
  dashboard: 'dashboard',
  pos: 'pos',
  returns: 'returns',
  products: 'products',
  compatibility: 'compatibility',
  mobile_compatibility: 'mobile_compatibility',
  categories: 'categories',
  customers: 'customers',
  suppliers: 'suppliers',
  purchases: 'purchases',
  invoice_archive: 'reports',
  expenses: 'expenses',
  wallet_transfers: 'wallet_transfers',
  wallets: 'wallet_transfers',
  terminals: 'terminals',
  perfumes: 'perfumes',
  stock_count: 'stock_count',
  barcode: 'barcode',
  cashbox: 'cashbox',
  main_cashbox: 'cashbox',
  drawer_settlement: 'cashbox',
  reports: 'reports',
  feasibility: 'feasibility',
  summary: 'dashboard',
  marketing: 'marketing',
  repairs: 'repairs',
  sales_staff: 'sales_staff',
  settings: 'settings',
  audit: 'audit',
  fraud_risk: 'fraud_risk',
  admin: 'admin',
  dev_assistant: 'dev_assistant',
  assistant_command_center: 'dev_assistant',
  handoffs: 'handoffs',
  service_machines: 'service_machines',
};

const NAV_SECTIONS: NavSection[] = [
  {
    id: 'front-office',
    title: 'الواجهة التشغيلية',
    description: 'البيع والخدمة اليومية',
    modules: ['dashboard', 'pos', 'returns', 'repairs', 'customers', 'reports', 'feasibility', 'summary'],
  },
  {
    id: 'catalog',
    title: 'الأصناف والمخزون',
    description: 'المنتجات والشراء والجرد',
    modules: ['products', 'compatibility', 'mobile_compatibility', 'categories', 'suppliers', 'purchases', 'stock_count', 'perfumes', 'barcode', 'invoice_archive'],
  },
  {
    id: 'finance',
    title: 'الخزائن والتحصيل',
    description: 'الأموال والعمولات والتسويات',
    modules: ['cashbox', 'main_cashbox', 'drawer_settlement', 'expenses', 'wallet_transfers', 'wallets', 'service_machines', 'terminals', 'sales_staff', 'marketing'],
  },
  {
    id: 'governance',
    title: 'الإدارة والرقابة',
    description: 'الحوكمة والإعدادات والمتابعة',
    modules: ['audit', 'fraud_risk', 'admin', 'settings', 'dev_assistant', 'assistant_command_center', 'handoffs'],
  },
];

const ROLE_LABELS: Record<string, string> = {
  admin: 'مدير النظام',
  cashier: 'كاشير',
  inventory: 'مسؤول مخزون',
  finance: 'مسؤول مالي',
};

function mapRoleIdToLabel(roleId: string): string {
  const normalized = roleId.replace(/^role-/, '');
  return ROLE_LABELS[normalized] ?? normalized;
}

export function AppLayout() {
  const navigate = useNavigate();
  const location = useLocation();
  const { session, logout } = useAuth();

  async function handleLogout() {
    await logout();
    navigate('/login', { replace: true });
  }

  const visibleModules = MODULES.filter((moduleKey) => canAccessModule(session?.user, moduleAccessKeys[moduleKey]));

  const roleSummary = (session?.user.roleIds ?? []).map(mapRoleIdToLabel).join('، ') || '—';

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <div className="mx-auto grid min-h-screen max-w-[1920px] grid-cols-[248px_minmax(0,1fr)] gap-4 px-3 py-4 xl:gap-5 xl:px-5">
        <aside className="sticky top-4 h-[calc(100vh-2rem)] overflow-hidden rounded-[28px] border border-slate-800/80 bg-slate-900/90 p-4 shadow-2xl shadow-black/30 backdrop-blur">
          <div className="mb-4 rounded-[24px] bg-gradient-to-br from-emerald-500/20 via-slate-900 to-slate-950 p-5 ring-1 ring-emerald-500/25">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-xs font-medium tracking-[0.25em] text-emerald-300/80">DESKTOP ERP</div>
                <h1 className="mt-2 text-2xl font-bold">DAMAN POS</h1>
              </div>
              <div className="rounded-2xl border border-emerald-500/20 bg-emerald-500/10 px-3 py-2 text-[11px] text-emerald-200">LIVE LOCAL</div>
            </div>
            <p className="mt-2 text-sm text-slate-300">نظام نقاط بيع وإدارة تشغيل مصمم للعربية والعمل المحلي أولًا.</p>
            <div className="mt-4 grid gap-2 rounded-xl border border-slate-800 bg-slate-950/70 p-3 text-xs text-slate-300">
              <div><span className="text-slate-500">المستخدم:</span> {session?.user.fullName ?? '—'}</div>
              <div><span className="text-slate-500">اسم الدخول:</span> {session?.user.username ?? '—'}</div>
              <div><span className="text-slate-500">الدور:</span> {roleSummary}</div>
            </div>
            <button onClick={handleLogout} className="mt-3 w-full rounded-xl border border-rose-700 bg-rose-950/40 px-3 py-2 text-sm font-bold text-rose-200 transition hover:bg-rose-900/60">تسجيل الخروج</button>
          </div>

          <nav className="grid max-h-[calc(100vh-260px)] gap-3 overflow-y-auto pr-1">
            {NAV_SECTIONS.map((section) => {
              const sectionModules = section.modules.filter((moduleKey) => visibleModules.includes(moduleKey));
              if (!sectionModules.length) return null;
              const sectionActive = sectionModules.some((moduleKey) => routes[moduleKey] === location.pathname);
              return (
                <section key={section.id} className="rounded-2xl border border-slate-800/80 bg-slate-950/40 p-2">
                  <div className="mb-2 flex items-start justify-between gap-3 px-2 py-1">
                    <div>
                      <div className="text-sm font-bold text-slate-200">{section.title}</div>
                      <div className="text-[11px] text-slate-500">{section.description}</div>
                    </div>
                    <div className={`rounded-full px-2 py-1 text-[10px] font-bold ${sectionActive ? 'bg-emerald-500/15 text-emerald-200' : 'bg-slate-800 text-slate-400'}`}>
                      {sectionModules.length}
                    </div>
                  </div>
                  <div className="grid gap-1.5">
                    {sectionModules.map((moduleKey) => (
                      <NavLink
                        key={moduleKey}
                        to={routes[moduleKey]}
                        className={({ isActive }) =>
                          `rounded-xl border px-3 py-2.5 text-sm transition ${
                            isActive
                              ? 'border-emerald-500/40 bg-emerald-600/15 text-white shadow-lg shadow-emerald-950/20'
                              : 'border-transparent bg-slate-800/55 text-slate-200 hover:border-slate-700 hover:bg-slate-800/80'
                          }`
                        }
                      >
                        {({ isActive }) => (
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <div className="truncate font-medium">{labels[moduleKey]}</div>
                              <div className={`mt-0.5 text-[11px] leading-4 ${isActive ? 'text-slate-200/90' : 'text-slate-400'}`}>
                                {isActive ? routeHints[routes[moduleKey]] : '—'}
                              </div>
                            </div>
                            <div className={`mt-0.5 h-2.5 w-2.5 shrink-0 rounded-full ${isActive ? 'bg-emerald-400' : 'bg-slate-600'}`} />
                          </div>
                        )}
                      </NavLink>
                    ))}
                  </div>
                </section>
              );
            })}
          </nav>
          {canAccessModule(session?.user, 'settings') ? (
            <div className="mt-3 rounded-2xl border border-emerald-500/20 bg-emerald-500/10 p-3">
              <div className="text-sm font-bold text-emerald-100">WhatsApp Center</div>
              <div className="mt-1 text-[11px] leading-5 text-emerald-200/80">مركز تشغيل مستقل للجلسة والطابور والسجل بدل التكديس داخل الإعدادات.</div>
              <NavLink to="/whatsapp-center" className="mt-3 inline-flex rounded-xl bg-emerald-400 px-3 py-2 text-sm font-black text-slate-950">
                افتح المركز
              </NavLink>
            </div>
          ) : null}
          {canAccessModule(session?.user, 'compatibility') ? (
            <div className="mt-3 rounded-2xl border border-cyan-500/20 bg-cyan-500/10 p-3">
              <div className="text-sm font-bold text-cyan-100">معرفة الهواتف</div>
              <div className="mt-1 text-[11px] leading-5 text-cyan-200/80">استيراد مواصفات الهواتف ومعاينتها واعتمادها كمعرفة أجهزة (بدون منتجات أو مخزون أو أسعار).</div>
              <NavLink to="/mobile-knowledge" className="mt-3 inline-flex rounded-xl bg-cyan-400 px-3 py-2 text-sm font-black text-slate-950">
                افتح معرفة الهواتف
              </NavLink>
            </div>
          ) : null}
          {canAccessModule(session?.user, 'reports') ? (
            <div className="mt-3 rounded-2xl border border-cyan-500/20 bg-cyan-500/10 p-3">
              <div className="text-sm font-bold text-cyan-100">تتبّع الفاتورة</div>
              <div className="mt-1 text-[11px] leading-5 text-cyan-200/80">بحث سريع عن حالة الفاتورة بكود التتبّع (قراءة فقط).</div>
              <NavLink to="/invoice-tracking" className="mt-3 inline-flex rounded-xl bg-cyan-400 px-3 py-2 text-sm font-black text-slate-950">
                افتح التتبّع
              </NavLink>
            </div>
          ) : null}
          {canAccessModule(session?.user, 'repairs') ? (
            <div className="mt-3 rounded-2xl border border-cyan-500/20 bg-cyan-500/10 p-3">
              <div className="text-sm font-bold text-cyan-100">تتبّع الصيانة</div>
              <div className="mt-1 text-[11px] leading-5 text-cyan-200/80">بحث سريع عن حالة أمر الصيانة بكود التتبّع (قراءة فقط).</div>
              <NavLink to="/repair-tracking" className="mt-3 inline-flex rounded-xl bg-cyan-400 px-3 py-2 text-sm font-black text-slate-950">
                افتح تتبّع الصيانة
              </NavLink>
            </div>
          ) : null}
          {canAccessModule(session?.user, 'followup') ? (
            <div className="mt-3 rounded-2xl border border-cyan-500/20 bg-cyan-500/10 p-3">
              <div className="text-sm font-bold text-cyan-100">مركز المتابعة</div>
              <div className="mt-1 text-[11px] leading-5 text-cyan-200/80">إدارة مهام المتابعة يدويًا (قراءة + إنشاء + تحديث حالة).</div>
              <NavLink to="/followup-center" className="mt-3 inline-flex rounded-xl bg-cyan-400 px-3 py-2 text-sm font-black text-slate-950">
                افتح مركز المتابعة
              </NavLink>
            </div>
          ) : null}
        </aside>

        <main className="min-w-0 rounded-[28px] border border-slate-800/80 bg-slate-900/55 p-4 shadow-2xl shadow-black/20 backdrop-blur md:p-5 xl:p-6">
          <Outlet />
        </main>
      </div>
      <CopilotFloatingButton />
    </div>
  );
}

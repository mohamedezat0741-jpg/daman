import { Suspense, lazy, type ComponentType } from 'react';
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from '@ui/auth/AuthContext';
import { canAccessModule } from '@ui/auth/permission-helpers';

function lazyPage<T extends Record<string, unknown>, K extends keyof T & string>(
  loader: () => Promise<T>,
  exportName: K
) {
  return lazy(async () => {
    const module = await loader();
    return { default: module[exportName] as ComponentType };
  });
}

const AppLayout = lazyPage(() => import('@ui/layouts/AppLayout'), 'AppLayout');
const DashboardPage = lazyPage(() => import('@ui/modules/dashboard/DashboardPage'), 'DashboardPage');
const PosPage = lazyPage(() => import('@ui/modules/pos/PosPage'), 'PosPage');
const ProductsPage = lazyPage(() => import('@ui/modules/products/ProductsPage'), 'ProductsPage');
const CustomersPage = lazyPage(() => import('@ui/modules/customers/CustomersPage'), 'CustomersPage');
const ReturnsPage = lazyPage(() => import('@ui/modules/returns/ReturnsPage'), 'ReturnsPage');
const CategoriesPage = lazyPage(() => import('@ui/modules/categories/CategoriesPage'), 'CategoriesPage');
const SuppliersPage = lazyPage(() => import('@ui/modules/suppliers/SuppliersPage'), 'SuppliersPage');
const WalletsPage = lazyPage(() => import('@ui/modules/wallets/WalletsPage'), 'WalletsPage');
const TerminalsPage = lazyPage(() => import('@ui/modules/terminals/TerminalsPage'), 'TerminalsPage');
const RepairsPage = lazyPage(() => import('@ui/modules/repairs/RepairsPage'), 'RepairsPage');
const MarketingPage = lazyPage(() => import('@ui/modules/marketing/MarketingPage'), 'MarketingPage');
const ReportsPage = lazyPage(() => import('@ui/modules/reports/ReportsPage'), 'ReportsPage');
const SummaryPage = lazyPage(() => import('@ui/modules/summary/SummaryPage'), 'SummaryPage');
const SettingsPage = lazyPage(() => import('@ui/modules/settings/SettingsPage'), 'SettingsPage');
const AuditPage = lazyPage(() => import('@ui/modules/audit/AuditPage'), 'AuditPage');
const AdminPage = lazyPage(() => import('@ui/modules/admin/AdminPage'), 'AdminPage');
const ExpensesPage = lazyPage(() => import('@ui/modules/expenses/ExpensesPage'), 'ExpensesPage');
const PerfumesPage = lazyPage(() => import('@ui/modules/perfumes/PerfumesPage'), 'PerfumesPage');
const CashboxPage = lazyPage(() => import('@ui/modules/cashbox/CashboxPage'), 'CashboxPage');
const MainCashboxPage = lazyPage(() => import('@ui/modules/main-cashbox/MainCashboxPage'), 'MainCashboxPage');
const DrawerSettlementPage = lazyPage(() => import('@ui/modules/drawer-settlement/DrawerSettlementPage'), 'DrawerSettlementPage');
const SalesStaffPage = lazyPage(() => import('@ui/modules/sales-staff/SalesStaffPage'), 'SalesStaffPage');
const PurchasesPage = lazyPage(() => import('@ui/modules/purchases/PurchasesPage'), 'PurchasesPage');
const InvoiceArchivePage = lazyPage(() => import('@ui/modules/invoice-archive/InvoiceArchivePage'), 'InvoiceArchivePage');
const StockCountPage = lazyPage(() => import('@ui/modules/stock-count/StockCountPage'), 'StockCountPage');
const BarcodeCenterPage = lazyPage(() => import('@ui/modules/barcode-center/BarcodeCenterPage'), 'BarcodeCenterPage');
const WalletTransfersPage = lazyPage(() => import('@ui/modules/wallet-transfers/WalletTransfersPage'), 'WalletTransfersPage');
const ServiceMachinesPage = lazyPage(() => import('@ui/modules/service-machines/ServiceMachinesPage'), 'ServiceMachinesPage');
const LoginPage = lazyPage(() => import('@ui/modules/auth/LoginPage'), 'LoginPage');
const DevAssistantPage = lazyPage(() => import('@ui/modules/dev-assistant/DevAssistantPage'), 'DevAssistantPage');

function FullScreenStatus({ message }: { message: string }) {
  return <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center">{message}</div>;
}

function RouterFallback() {
  return <FullScreenStatus message="جارٍ تحميل الواجهة..." />;
}


function RequireModuleAccess({ moduleKey, children }: { moduleKey: string; children: JSX.Element }) {
  const { session } = useAuth();
  if (!canAccessModule(session?.user, moduleKey)) {
    return <Navigate to="/" replace />;
  }
  return children;
}

function AuthenticatedRoutes() {
  const { status } = useAuth();
  if (status === 'loading') {
    return <FullScreenStatus message="جارٍ التحقق من الجلسة..." />;
  }
  if (status !== 'authenticated') {
    return <Navigate to="/login" replace />;
  }
  return (
    <Suspense fallback={<RouterFallback />}>
      <Routes>
        <Route element={<AppLayout />}>
          <Route index element={<DashboardPage />} />
          <Route path="/pos" element={<RequireModuleAccess moduleKey="POS"><PosPage /></RequireModuleAccess>} />
          <Route path="/returns" element={<RequireModuleAccess moduleKey="Returns"><ReturnsPage /></RequireModuleAccess>} />
          <Route path="/products" element={<RequireModuleAccess moduleKey="Products"><ProductsPage /></RequireModuleAccess>} />
          <Route path="/categories" element={<RequireModuleAccess moduleKey="Categories"><CategoriesPage /></RequireModuleAccess>} />
          <Route path="/customers" element={<RequireModuleAccess moduleKey="Customers"><CustomersPage /></RequireModuleAccess>} />
          <Route path="/suppliers" element={<RequireModuleAccess moduleKey="Suppliers"><SuppliersPage /></RequireModuleAccess>} />
          <Route path="/purchases" element={<RequireModuleAccess moduleKey="Purchases"><PurchasesPage /></RequireModuleAccess>} />
          <Route path="/invoice-archive" element={<RequireModuleAccess moduleKey="Invoice Archive"><InvoiceArchivePage /></RequireModuleAccess>} />
          <Route path="/expenses" element={<RequireModuleAccess moduleKey="Expenses"><ExpensesPage /></RequireModuleAccess>} />
          <Route path="/wallets" element={<RequireModuleAccess moduleKey="Wallets"><WalletsPage /></RequireModuleAccess>} />
          <Route path="/terminals" element={<RequireModuleAccess moduleKey="Terminals"><TerminalsPage /></RequireModuleAccess>} />
          <Route path="/perfumes" element={<RequireModuleAccess moduleKey="Perfumes"><PerfumesPage /></RequireModuleAccess>} />
          <Route path="/stock-count" element={<RequireModuleAccess moduleKey="Stock Count"><StockCountPage /></RequireModuleAccess>} />
          <Route path="/barcode-center" element={<RequireModuleAccess moduleKey="Barcode Center"><BarcodeCenterPage /></RequireModuleAccess>} />
          <Route path="/wallet-transfers" element={<RequireModuleAccess moduleKey="Wallet Transfers"><WalletTransfersPage /></RequireModuleAccess>} />
          <Route path="/service-machines" element={<RequireModuleAccess moduleKey="Service Machines"><ServiceMachinesPage /></RequireModuleAccess>} />
          <Route path="/cashbox" element={<RequireModuleAccess moduleKey="Cashbox"><CashboxPage /></RequireModuleAccess>} />
          <Route path="/main-cashbox" element={<RequireModuleAccess moduleKey="Main Cashbox"><MainCashboxPage /></RequireModuleAccess>} />
          <Route path="/drawer-settlement" element={<RequireModuleAccess moduleKey="Drawer Settlement"><DrawerSettlementPage /></RequireModuleAccess>} />
          <Route path="/reports" element={<RequireModuleAccess moduleKey="Reports"><ReportsPage /></RequireModuleAccess>} />
          <Route path="/summary" element={<RequireModuleAccess moduleKey="Summary"><SummaryPage /></RequireModuleAccess>} />
          <Route path="/marketing" element={<RequireModuleAccess moduleKey="Marketing"><MarketingPage /></RequireModuleAccess>} />
          <Route path="/repairs" element={<RequireModuleAccess moduleKey="Repairs"><RepairsPage /></RequireModuleAccess>} />
          <Route path="/sales-staff" element={<RequireModuleAccess moduleKey="Sales Staff"><SalesStaffPage /></RequireModuleAccess>} />
          <Route path="/settings" element={<RequireModuleAccess moduleKey="Settings"><SettingsPage /></RequireModuleAccess>} />
          <Route path="/audit" element={<RequireModuleAccess moduleKey="AuditWatch"><AuditPage /></RequireModuleAccess>} />
          <Route path="/admin" element={<RequireModuleAccess moduleKey="Admin"><AdminPage /></RequireModuleAccess>} />
          <Route path="/dev-assistant" element={<RequireModuleAccess moduleKey="Developer Assistant"><DevAssistantPage /></RequireModuleAccess>} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}

function PublicRoutes() {
  const { status } = useAuth();
  if (status === 'loading') {
    return <FullScreenStatus message="جارٍ التحقق من الجلسة..." />;
  }
  return (
    <Suspense fallback={<RouterFallback />}>
      <Routes>
        <Route path="/login" element={status === 'authenticated' ? <Navigate to="/" replace /> : <LoginPage />} />
        <Route path="*" element={<AuthenticatedRoutes />} />
      </Routes>
    </Suspense>
  );
}

export function AppRouter() {
  return (
    <HashRouter>
      <PublicRoutes />
    </HashRouter>
  );
}

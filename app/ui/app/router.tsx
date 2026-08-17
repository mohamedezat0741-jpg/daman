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
const CompatibilityStudioPage = lazyPage(() => import('@ui/modules/compatibility-studio/CompatibilityStudioPage'), 'CompatibilityStudioPage');
const MobileKnowledgePage = lazyPage(() => import('@ui/modules/mobile-knowledge/MobileKnowledgePage'), 'MobileKnowledgePage');
const MobileCompatibilityPage = lazyPage(() => import('@ui/modules/mobile-compatibility/MobileCompatibilityPage'), 'MobileCompatibilityPage');
const CustomersPage = lazyPage(() => import('@ui/modules/customers/CustomersPage'), 'CustomersPage');
const ReturnsPage = lazyPage(() => import('@ui/modules/returns/ReturnsPage'), 'ReturnsPage');
const CategoriesPage = lazyPage(() => import('@ui/modules/categories/CategoriesPage'), 'CategoriesPage');
const SuppliersPage = lazyPage(() => import('@ui/modules/suppliers/SuppliersPage'), 'SuppliersPage');
const WalletsPage = lazyPage(() => import('@ui/modules/wallets/WalletsPage'), 'WalletsPage');
const TerminalsPage = lazyPage(() => import('@ui/modules/terminals/TerminalsPage'), 'TerminalsPage');
const RepairsPage = lazyPage(() => import('@ui/modules/repairs/RepairsPage'), 'RepairsPage');
const MarketingPage = lazyPage(() => import('@ui/modules/marketing/MarketingPage'), 'MarketingPage');
const ReportsPage = lazyPage(() => import('@ui/modules/reports/ReportsPage'), 'ReportsPage');
const FeasibilityPage = lazyPage(() => import('@ui/modules/feasibility/FeasibilityPage'), 'FeasibilityPage');
const SummaryPage = lazyPage(() => import('@ui/modules/summary/SummaryPage'), 'SummaryPage');
const SettingsPage = lazyPage(() => import('@ui/modules/settings/SettingsPage'), 'SettingsPage');
const WhatsAppCenterPage = lazyPage(() => import('@ui/modules/whatsapp/WhatsAppCenterPage'), 'WhatsAppCenterPage');
const AuditPage = lazyPage(() => import('@ui/modules/audit/AuditPage'), 'AuditPage');
const FraudRiskDashboardPage = lazyPage(() => import('@ui/modules/fraud-risk/FraudRiskDashboardPage'), 'FraudRiskDashboardPage');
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
const HandoffCenterPage = lazyPage(() => import('@ui/modules/handoffs/HandoffCenterPage'), 'HandoffCenterPage');
const AssistantCommandCenterPage = lazyPage(() => import('@ui/modules/assistant-command-center/AssistantCommandCenterPage'), 'AssistantCommandCenterPage');
const InvoiceTrackingPage = lazyPage(() => import('@ui/modules/tracking/InvoiceTrackingPage'), 'InvoiceTrackingPage');
const RepairTrackingPage = lazyPage(() => import('@ui/modules/tracking/RepairTrackingPage'), 'RepairTrackingPage');
const FollowupCenterPage = lazyPage(() => import('@ui/modules/followup/FollowupCenterPage'), 'FollowupCenterPage');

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
          <Route path="/pos" element={<RequireModuleAccess moduleKey="pos"><PosPage /></RequireModuleAccess>} />
          <Route path="/returns" element={<RequireModuleAccess moduleKey="returns"><ReturnsPage /></RequireModuleAccess>} />
          <Route path="/products" element={<RequireModuleAccess moduleKey="products"><ProductsPage /></RequireModuleAccess>} />
          <Route path="/compatibility-studio" element={<RequireModuleAccess moduleKey="compatibility"><CompatibilityStudioPage /></RequireModuleAccess>} />
          <Route path="/mobile-knowledge" element={<RequireModuleAccess moduleKey="compatibility"><MobileKnowledgePage /></RequireModuleAccess>} />
          <Route path="/mobile-compatibility" element={<RequireModuleAccess moduleKey="mobile_compatibility"><MobileCompatibilityPage /></RequireModuleAccess>} />
          <Route path="/categories" element={<RequireModuleAccess moduleKey="categories"><CategoriesPage /></RequireModuleAccess>} />
          <Route path="/customers" element={<RequireModuleAccess moduleKey="customers"><CustomersPage /></RequireModuleAccess>} />
          <Route path="/suppliers" element={<RequireModuleAccess moduleKey="suppliers"><SuppliersPage /></RequireModuleAccess>} />
          <Route path="/purchases" element={<RequireModuleAccess moduleKey="purchases"><PurchasesPage /></RequireModuleAccess>} />
          <Route path="/invoice-archive" element={<RequireModuleAccess moduleKey="reports"><InvoiceArchivePage /></RequireModuleAccess>} />
          <Route path="/invoice-tracking" element={<RequireModuleAccess moduleKey="reports"><InvoiceTrackingPage /></RequireModuleAccess>} />
          <Route path="/repair-tracking" element={<RequireModuleAccess moduleKey="repairs"><RepairTrackingPage /></RequireModuleAccess>} />
          <Route path="/followup-center" element={<RequireModuleAccess moduleKey="followup"><FollowupCenterPage /></RequireModuleAccess>} />
          <Route path="/expenses" element={<RequireModuleAccess moduleKey="expenses"><ExpensesPage /></RequireModuleAccess>} />
          <Route path="/wallets" element={<RequireModuleAccess moduleKey="wallet_transfers"><WalletsPage /></RequireModuleAccess>} />
          <Route path="/terminals" element={<RequireModuleAccess moduleKey="terminals"><TerminalsPage /></RequireModuleAccess>} />
          <Route path="/perfumes" element={<RequireModuleAccess moduleKey="perfumes"><PerfumesPage /></RequireModuleAccess>} />
          <Route path="/stock-count" element={<RequireModuleAccess moduleKey="stock_count"><StockCountPage /></RequireModuleAccess>} />
          <Route path="/barcode-center" element={<RequireModuleAccess moduleKey="barcode"><BarcodeCenterPage /></RequireModuleAccess>} />
          <Route path="/wallet-transfers" element={<RequireModuleAccess moduleKey="wallet_transfers"><WalletTransfersPage /></RequireModuleAccess>} />
          <Route path="/service-machines" element={<RequireModuleAccess moduleKey="service_machines"><ServiceMachinesPage /></RequireModuleAccess>} />
          <Route path="/cashbox" element={<RequireModuleAccess moduleKey="cashbox"><CashboxPage /></RequireModuleAccess>} />
          <Route path="/main-cashbox" element={<RequireModuleAccess moduleKey="cashbox"><MainCashboxPage /></RequireModuleAccess>} />
          <Route path="/drawer-settlement" element={<RequireModuleAccess moduleKey="cashbox"><DrawerSettlementPage /></RequireModuleAccess>} />
          <Route path="/reports" element={<RequireModuleAccess moduleKey="reports"><ReportsPage /></RequireModuleAccess>} />
          <Route path="/feasibility" element={<RequireModuleAccess moduleKey="feasibility"><FeasibilityPage /></RequireModuleAccess>} />
          <Route path="/summary" element={<RequireModuleAccess moduleKey="dashboard"><SummaryPage /></RequireModuleAccess>} />
          <Route path="/marketing" element={<RequireModuleAccess moduleKey="marketing"><MarketingPage /></RequireModuleAccess>} />
          <Route path="/repairs" element={<RequireModuleAccess moduleKey="repairs"><RepairsPage /></RequireModuleAccess>} />
          <Route path="/sales-staff" element={<RequireModuleAccess moduleKey="sales_staff"><SalesStaffPage /></RequireModuleAccess>} />
          <Route path="/settings" element={<RequireModuleAccess moduleKey="settings"><SettingsPage /></RequireModuleAccess>} />
          <Route path="/whatsapp-center" element={<RequireModuleAccess moduleKey="whatsapp"><WhatsAppCenterPage /></RequireModuleAccess>} />
          <Route path="/audit" element={<RequireModuleAccess moduleKey="audit"><AuditPage /></RequireModuleAccess>} />
          <Route path="/risk-dashboard" element={<RequireModuleAccess moduleKey="fraud_risk"><FraudRiskDashboardPage /></RequireModuleAccess>} />
          <Route path="/admin" element={<RequireModuleAccess moduleKey="admin"><AdminPage /></RequireModuleAccess>} />
          <Route path="/dev-assistant" element={<RequireModuleAccess moduleKey="dev_assistant"><DevAssistantPage /></RequireModuleAccess>} />
          <Route path="/handoffs" element={<RequireModuleAccess moduleKey="handoffs"><HandoffCenterPage /></RequireModuleAccess>} />
          <Route path="/assistant-command-center" element={<RequireModuleAccess moduleKey="assistant_command_center"><AssistantCommandCenterPage /></RequireModuleAccess>} />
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

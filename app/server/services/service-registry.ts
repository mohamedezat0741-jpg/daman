import { CashboxRepository } from '../repositories/cashbox.repository.js';
import { InventoryRepository } from '../repositories/inventory.repository.js';
import { SalesRepository } from '../repositories/sales.repository.js';
import { WalletRepository } from '../repositories/wallet.repository.js';
import { AdminService } from './admin.service.js';
import { AuditService } from './audit.service.js';
import { AuthService } from './auth.service.js';
import { BarcodeService } from './barcode.service.js';
import { BusinessRulesService } from './business-rules.service.js';
import { CashManagementService } from './cash-management.service.js';
import { CustomerAccountService } from './customer-account.service.js';
import { CustomerService } from './customer.service.js';
import { DevAssistantService } from './dev-assistant.service.js';
import { DocumentService } from './document.service.js';
import { ExpenseService } from './expense.service.js';
import { FinancialControlService } from './financial-control.service.js';
import { FinancialLedgerService } from './financial-ledger.service.js';
import { FinancialPostingService } from './financial-posting.service.js';
import { FinancialAdjustmentService } from './financial-adjustment.service.js';
import { InventoryIoService } from './inventory-io.service.js';
import { InventoryService } from './inventory.service.js';
import { MasterDataService } from './master-data.service.js';
import { PerfumeService } from './perfume.service.js';
import { PermissionService } from './permission.service.js';
import { PrintService } from './print.service.js';
import { ProductMediaService } from './product-media.service.js';
import { PurchaseService } from './purchase.service.js';
import { QueryService } from './query.service.js';
import { ReconciliationService } from './reconciliation.service.js';
import { RepairService } from './repair.service.js';
import { ReturnsService } from './returns.service.js';
import { SalesService } from './sales.service.js';
import { SalesStaffService } from './sales-staff.service.js';
import { ServiceMachineService } from './service-machine.service.js';
import { StockCountService } from './stock-count.service.js';
import { SystemService } from './system.service.js';
import { WalletService } from './wallet.service.js';
import { WalletTransferService } from './wallet-transfer.service.js';
import { WhatsAppService } from './whatsapp.service.js';

export function createServiceRegistry() {
  const auditService = new AuditService();
  const permissionService = new PermissionService();
  const businessRulesService = new BusinessRulesService();
  const customerAccountService = new CustomerAccountService();

  const financialLedgerService = new FinancialLedgerService();

  const cashboxRepo = new CashboxRepository(financialLedgerService);
  const walletRepo = new WalletRepository(financialLedgerService);
  const financialPostingService = new FinancialPostingService(cashboxRepo, walletRepo);
  const financialAdjustmentService = new FinancialAdjustmentService(cashboxRepo, walletRepo, customerAccountService, auditService, permissionService);
  const inventoryRepo = new InventoryRepository();
  const salesRepo = new SalesRepository();

  const queryService = new QueryService();
  const systemService = new SystemService();
  const authService = new AuthService();
  const printService = new PrintService();
  const documentService = new DocumentService(queryService);

  const inventoryService = new InventoryService(inventoryRepo, businessRulesService);
  const salesStaffService = new SalesStaffService(auditService);
  const repairService = new RepairService(auditService, cashboxRepo, walletRepo, businessRulesService, financialPostingService);
  const walletService = new WalletService(walletRepo, auditService);

  const salesService = new SalesService({
    salesRepo,
    inventoryService,
    cashboxRepo,
    walletRepo,
    customerAccountService,
    salesStaffService,
    businessRulesService,
    auditService,
    printService,
    permissionService,
    financialPostingService
  });

  const returnsService = new ReturnsService(
    auditService,
    cashboxRepo,
    walletRepo,
    inventoryRepo,
    customerAccountService,
    permissionService,
    businessRulesService,
    financialPostingService
  );

  const expenseService = new ExpenseService(cashboxRepo, auditService, permissionService, financialPostingService);
  const perfumeService = new PerfumeService(auditService, inventoryRepo);
  const cashManagementService = new CashManagementService(cashboxRepo, auditService, financialLedgerService, financialAdjustmentService, permissionService);
  const masterDataService = new MasterDataService({ auditService, walletService, repairService, permissionService });
  const inventoryIoService = new InventoryIoService(auditService);
  const purchaseService = new PurchaseService({ auditService, cashboxRepo, walletRepo, permissionService, businessRulesService, financialPostingService });
  const stockCountService = new StockCountService(auditService);
  const barcodeService = new BarcodeService(auditService);
  const whatsAppService = new WhatsAppService(auditService, documentService);
  const customerService = new CustomerService({ auditService, customerAccountService, cashboxRepo, walletRepo, businessRulesService, financialPostingService });
  const adminService = new AdminService(permissionService);
  const walletTransferService = new WalletTransferService(auditService, financialLedgerService);
  const serviceMachineService = new ServiceMachineService(auditService);
  const financialControlService = new FinancialControlService(auditService, walletTransferService, serviceMachineService, permissionService);
  const productMediaService = new ProductMediaService(auditService);
  const devAssistantService = new DevAssistantService();
  const reconciliationService = new ReconciliationService(auditService);

  return {
    auditService,
    permissionService,
    businessRulesService,
    customerAccountService,
    financialLedgerService,
    financialPostingService,
    financialAdjustmentService,
    cashboxRepo,
    walletRepo,
    inventoryRepo,
    salesRepo,
    queryService,
    salesService,
    returnsService,
    systemService,
    expenseService,
    perfumeService,
    cashManagementService,
    salesStaffService,
    masterDataService,
    inventoryIoService,
    purchaseService,
    stockCountService,
    barcodeService,
    whatsAppService,
    customerService,
    adminService,
    walletTransferService,
    serviceMachineService,
    financialControlService,
    productMediaService,
    documentService,
    printService,
    authService,
    devAssistantService,
    reconciliationService,
    inventoryService,
    repairService,
    walletService
  };
}

export type ServiceRegistry = ReturnType<typeof createServiceRegistry>;

export const serviceRegistry: ServiceRegistry = createServiceRegistry();

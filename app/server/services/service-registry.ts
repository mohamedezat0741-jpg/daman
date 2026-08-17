import { CashboxRepository } from '../repositories/cashbox.repository.js';
import { db } from '../db/database.js';
import { InventoryRepository } from '../repositories/inventory.repository.js';
import { SalesRepository } from '../repositories/sales.repository.js';
import { WalletRepository } from '../repositories/wallet.repository.js';
import { AdminService } from './admin.service.js';
import { AuditService } from './audit.service.js';
import { AuthService } from './auth.service.js';
import { BarcodeService } from './barcode.service.js';
import { FollowupTaskService } from './followup-task.service.js';
import { BusinessRulesService } from './business-rules.service.js';
import { CashManagementService } from './cash-management.service.js';
import { CompatibilityService } from './compatibility.service.js';
import { RuntimeCacheService } from './runtime/runtime-cache.service.js';
import { RuntimeEventRegistry } from './runtime/runtime-event-registry.js';
import { RuntimeEventService } from './runtime/runtime-event.service.js';
import { RuntimeConfidenceService } from './runtime/runtime-confidence.service.js';
import { RuntimeHealthService } from './runtime/runtime-health.service.js';
import { CustomerAccountService } from './customer-account.service.js';
import { BusinessForecastService } from './business-intelligence/business-forecast.service.js';
import { BusinessMemoryService } from './business-intelligence/business-memory.service.js';
import { BusinessRecommendationService } from './business-intelligence/business-recommendation.service.js';
import { BusinessAnomalyService } from './business-intelligence/business-anomaly.service.js';
import { CompanyBrainService } from './business-intelligence/company-brain.service.js';
import { BusinessAlertingService } from './business-intelligence/business-alerting.service.js';
import { BusinessAlertPrioritizationService } from './business-intelligence/business-alert-prioritization.service.js';
import { BusinessRootCauseService } from './business-intelligence/business-root-cause.service.js';
import { BusinessDecisionService } from './business-intelligence/business-decision.service.js';
import { BusinessKnowledgeGraphService } from './business-intelligence/business-knowledge-graph.service.js';
import { ExecutiveCopilotService } from './business-intelligence/executive-copilot.service.js';
import { ExecutiveCopilotFinalService } from './business-intelligence/executive-copilot-final.service.js';
import { WorkforceIntelligenceService } from './workforce/workforce-intelligence.service.js';
import { CustomerIntelligenceService } from './customer/customer-intelligence.service.js';
import { CustomerService } from './customer.service.js';
import { DeviceIntelligenceService } from './device-intelligence.service.js';
import { MobileCompatibilityService } from './mobile-compatibility/mobile-compatibility.service.js';
import { DevAssistantService } from './dev-assistant.service.js';
import { DocumentService } from './document.service.js';
import { EmployeeScheduleService } from './employee-schedule.service.js';
import { ExpenseService } from './expense.service.js';
import { FinancialControlService } from './financial-control.service.js';
import { FinancialLedgerService } from './financial-ledger.service.js';
import { FinancialPostingService } from './financial-posting.service.js';
import { FinancialAdjustmentService } from './financial-adjustment.service.js';
import { FeasibilityService } from './feasibility/feasibility.service.js';
import { FraudDetectionService } from './fraud-detection.service.js';
import { IntelligenceRuntimeService } from './intelligence-runtime.service.js';
import { attachIntelligenceServiceGuards } from './intelligence-service-guards.js';
import { InventoryLocationMovementService } from './inventory-location-movement.service.js';
import { InventoryIoService } from './inventory-io.service.js';
import { InventoryService } from './inventory.service.js';
import { LocationService } from './location.service.js';
import { MasterDataService } from './master-data.service.js';
import { CustomerMemoryService } from './marketing/customer-memory.service.js';
import { CouponEngineService } from './marketing/coupon-engine.service.js';
import { BehavioralScoringService } from './marketing/behavioral-scoring.service.js';
import { CustomerInsightsService } from './marketing/customer-insights.service.js';
import { AudienceSummaryService } from './marketing/audience-summary.service.js';
import { MarketingOpportunityService } from './marketing/marketing-opportunity.service.js';
import { MarketingIntelligenceService } from './marketing/marketing-intelligence.service.js';
import { CampaignMemoryService } from './marketing/campaign-memory.service.js';
import { MarketingCouponService } from './marketing/marketing-coupon.service.js';
import { MessageIntelligenceService } from './marketing/message-intelligence.service.js';
import { PerfumeService } from './perfume.service.js';
import { PermissionService } from './permission.service.js';
import { PrintService } from './print.service.js';
import { ProductMediaService } from './product-media.service.js';
import { ProductLocationService } from './product-location.service.js';
import { PurchaseService } from './purchase.service.js';
import { QueryService } from './query.service.js';
import { ReconciliationService } from './reconciliation.service.js';
import { RepairService } from './repair.service.js';
import { ReturnsService } from './returns.service.js';
import { RetailIntelligenceHealthService } from './retail-intelligence-health.service.js';
import { SalesService } from './sales.service.js';
import { SalesStaffService } from './sales-staff.service.js';
import { ServiceMachineService } from './service-machine.service.js';
import { StockCountService } from './stock-count.service.js';
import { SystemService } from './system.service.js';
import { WalletService } from './wallet.service.js';
import { WalletTransferService } from './wallet-transfer.service.js';
import { WhatsAppService } from './whatsapp.service.js';
import { WhatsAppSchedulerService } from './whatsapp-scheduler.service.js';
import { WhatsAppWorkerService } from './whatsapp-worker.service.js';
import { TelegramDeliveryService } from './telegram/telegram-delivery.service.js';
import { TelegramObserverService } from './telegram/telegram-observer.service.js';
import { TelegramSecurityService } from './telegram/telegram-security.service.js';
import { TelegramCommandRouterService } from './telegram/telegram-command-router.service.js';
import { BackupService } from './backup/backup.service.js';
import { ApprovalActionService } from './approval-action.service.js';
import { ApprovalService } from './approval.service.js';
import { AssistantApprovalMappingService } from './assistant/assistant-approval-mapping.service.js';
import { AssistantCommandCenterService } from './assistant/assistant-command-center.service.js';
import { AssistantDraftService } from './assistant/assistant-draft.service.js';
import { AssistantPlanningService } from './assistant/assistant-planning.service.js';
import { AssistantRouterService } from './assistant/assistant-router.service.js';
import { ManualExecutionHandoffService } from './assistant/manual-execution-handoff.service.js';
import { AiSafetyService } from './ai/ai-safety.service.js';
import { AiContextBuilderService } from './ai/ai-context-builder.service.js';
import { OllamaGatewayService } from './ai/ollama-gateway.service.js';

export function createServiceRegistry() {
  const auditService = new AuditService();
  const permissionService = new PermissionService();
  const businessRulesService = new BusinessRulesService();
  const customerAccountService = new CustomerAccountService();

  const financialLedgerService = new FinancialLedgerService();
  const intelligenceRuntimeService = new IntelligenceRuntimeService();
  const fraudDetectionService = new FraudDetectionService(intelligenceRuntimeService);

  const cashboxRepo = new CashboxRepository(financialLedgerService);
  const walletRepo = new WalletRepository(financialLedgerService);
  const financialPostingService = new FinancialPostingService(cashboxRepo, walletRepo);
  const financialAdjustmentService = new FinancialAdjustmentService(cashboxRepo, walletRepo, customerAccountService, auditService, permissionService);
  const inventoryRepo = new InventoryRepository();
  const salesRepo = new SalesRepository();

  const queryService = new QueryService();
  const customerMemoryService = new CustomerMemoryService();
  const behavioralScoringService = new BehavioralScoringService(customerMemoryService);
  const customerInsightsService = new CustomerInsightsService(customerMemoryService, behavioralScoringService);
  const couponEngineService = new CouponEngineService(customerMemoryService);
  const audienceSummaryService = new AudienceSummaryService();
  const marketingOpportunityService = new MarketingOpportunityService(couponEngineService, audienceSummaryService);
  const campaignMemoryService = new CampaignMemoryService();
  const marketingCouponService = new MarketingCouponService(couponEngineService);
  const feasibilityService = new FeasibilityService();
  const systemService = new SystemService();
  const authService = new AuthService();
  const printService = new PrintService();
  const documentService = new DocumentService(queryService);
  const deviceIntelligenceService = new DeviceIntelligenceService();
  const mobileCompatibilityService = new MobileCompatibilityService();
  const runtimeEventRegistry = new RuntimeEventRegistry();
  const runtimeEventService = new RuntimeEventService(auditService, runtimeEventRegistry);
  const runtimeConfidenceService = new RuntimeConfidenceService(auditService, runtimeEventService);
  const runtimeHealthService = new RuntimeHealthService(runtimeEventService);
  const runtimeCacheService = new RuntimeCacheService<unknown>();
  const compatibilityService = new CompatibilityService(runtimeEventService, runtimeConfidenceService, runtimeHealthService);
  const locationService = new LocationService();
  const inventoryLocationMovementService = new InventoryLocationMovementService();
  const productLocationService = new ProductLocationService(inventoryLocationMovementService);
  const retailIntelligenceHealthService = new RetailIntelligenceHealthService();

  const inventoryService = new InventoryService(inventoryRepo, businessRulesService);
  const whatsAppService = new WhatsAppService(auditService, documentService);
  const salesStaffService = new SalesStaffService(auditService, fraudDetectionService, whatsAppService);
  const employeeScheduleService = new EmployeeScheduleService();
  const whatsAppSchedulerService = new WhatsAppSchedulerService(whatsAppService, salesStaffService, employeeScheduleService);
  const whatsAppWorkerService = new WhatsAppWorkerService(whatsAppService, employeeScheduleService);
  const telegramDeliveryService = new TelegramDeliveryService();
  const telegramObserverService = new TelegramObserverService();
  const telegramSecurityService = new TelegramSecurityService();
  const approvalService = new ApprovalService(auditService, runtimeEventService);
  const approvalActionService = new ApprovalActionService(approvalService, auditService, runtimeEventService);
  const approvalMappingService = new AssistantApprovalMappingService(auditService, runtimeEventService, approvalService);
  const manualExecutionHandoffService = new ManualExecutionHandoffService(approvalMappingService, runtimeEventService);
  // Register mapping to run when approval decisions occur
  approvalService.registerDecisionListener((requestId, decision) => {
    try {
      if (decision === 'approved') {
        // create mapping for approved requests
        approvalMappingService.mapApprovalRequest(requestId);
      } else {
        // on reject, mark any existing mapping as forbidden
        const m = approvalMappingService.getMappingByApprovalRequest(requestId);
        if (m) {
          db.prepare(`UPDATE approval_execution_mappings SET status = 'forbidden', updated_at = ? WHERE id = ?`).run(new Date().toISOString(), m.id);
          runtimeEventService.emitEvent({ type: 'approval.execution_forbidden', payload: { mappingId: m.id, approvalRequestId: requestId }, sourceModule: 'approval.mapping', severity: 'warning' });
        }
      }
    } catch {
      // silence
    }
  });
  const assistantDraftService = new AssistantDraftService(auditService, runtimeEventService, approvalService);
  const assistantPlanningService = new AssistantPlanningService(assistantDraftService, runtimeEventService);
  const assistantCommandCenterService = new AssistantCommandCenterService(runtimeEventService, auditService);
  const businessMemoryService = new BusinessMemoryService(runtimeEventService);
  const businessForecastService = new BusinessForecastService(runtimeEventService);
  const businessRecommendationService = new BusinessRecommendationService(runtimeEventService, assistantPlanningService);
  const businessAnomalyService = new BusinessAnomalyService(runtimeEventService);
  const companyBrainService = new CompanyBrainService(runtimeEventService);
  const businessAlertingService = new BusinessAlertingService(runtimeEventService, runtimeHealthService);
  const businessAlertPrioritizationService = new BusinessAlertPrioritizationService(runtimeEventService);
  const businessRootCauseService = new BusinessRootCauseService(runtimeEventService);
  const businessDecisionService = new BusinessDecisionService(runtimeEventService, assistantPlanningService);
  const businessKnowledgeGraphService = new BusinessKnowledgeGraphService(runtimeEventService);
  const executiveCopilotService = new ExecutiveCopilotService(runtimeEventService, businessDecisionService, businessKnowledgeGraphService);
  const executiveCopilotFinalService = new ExecutiveCopilotFinalService(runtimeEventService);
  const aiSafetyService = new AiSafetyService();
  const aiContextBuilderService = new AiContextBuilderService(executiveCopilotFinalService);
  const ollamaGatewayService = new OllamaGatewayService(aiSafetyService, aiContextBuilderService);
  const workforceIntelligenceService = new WorkforceIntelligenceService(runtimeEventService, assistantPlanningService);
  const customerIntelligenceService = new CustomerIntelligenceService(runtimeEventService, assistantPlanningService);
  const marketingIntelligenceService = new MarketingIntelligenceService(runtimeEventService, assistantPlanningService, customerIntelligenceService);
  const backupService = new BackupService(runtimeHealthService, runtimeEventService, auditService);
  const assistantRouterService = new AssistantRouterService({
    runtimeHealthService,
    runtimeEventService,
    backupService,
    compatibilityService,
    assistantDraftService,
    assistantPlanningService,
    businessMemoryService,
    businessForecastService,
    businessRecommendationService,
    businessAnomalyService,
    companyBrainService,
    businessAlertingService,
    businessAlertPrioritizationService,
    businessRootCauseService,
    businessDecisionService,
    businessKnowledgeGraphService,
    executiveCopilotService,
    executiveCopilotFinalService,
    ollamaGatewayService,
    workforceIntelligenceService,
    customerIntelligenceService,
    marketingIntelligenceService
  });
  const telegramCommandRouterService = new TelegramCommandRouterService(
    telegramDeliveryService,
    telegramSecurityService,
    runtimeHealthService,
    backupService,
    whatsAppService,
    compatibilityService,
    approvalService,
    approvalActionService,
    approvalMappingService,
    manualExecutionHandoffService,
    runtimeEventService,
    auditService,
    assistantRouterService,
    assistantDraftService,
    assistantPlanningService,
    businessForecastService,
    businessRecommendationService,
    businessAnomalyService,
    companyBrainService,
    businessAlertingService,
    businessAlertPrioritizationService,
    businessRootCauseService,
    businessDecisionService,
    businessKnowledgeGraphService,
    executiveCopilotService,
    executiveCopilotFinalService,
    ollamaGatewayService,
    workforceIntelligenceService,
    customerIntelligenceService,
    marketingIntelligenceService
  );
  const messageIntelligenceService = new MessageIntelligenceService(customerInsightsService, couponEngineService, campaignMemoryService, whatsAppService, marketingCouponService);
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
    financialPostingService,
    marketingCouponService,
    productLocationService,
    compatibilityService,
    runtimeEventService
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
  const masterDataService = new MasterDataService({ auditService, walletService, repairService, permissionService, messageIntelligenceService, marketingCouponService, whatsAppService });
  const inventoryIoService = new InventoryIoService(auditService);
  const purchaseService = new PurchaseService({ auditService, cashboxRepo, walletRepo, permissionService, businessRulesService, financialPostingService });
  const stockCountService = new StockCountService(auditService);
  const barcodeService = new BarcodeService(auditService);
  const followupTaskService = new FollowupTaskService(auditService);
  const customerService = new CustomerService({ auditService, customerAccountService, cashboxRepo, walletRepo, businessRulesService, financialPostingService });
  const adminService = new AdminService(permissionService);
  const walletTransferService = new WalletTransferService(auditService, financialLedgerService);
  const serviceMachineService = new ServiceMachineService(auditService, undefined, permissionService, undefined, fraudDetectionService, intelligenceRuntimeService);
  const financialControlService = new FinancialControlService(auditService, walletTransferService, serviceMachineService, permissionService);
  const productMediaService = new ProductMediaService(auditService);
  const devAssistantService = new DevAssistantService();
  const reconciliationService = new ReconciliationService(auditService);

  const registry = {
    auditService,
    permissionService,
    businessRulesService,
    customerAccountService,
    financialLedgerService,
    fraudDetectionService,
    intelligenceRuntimeService,
    financialPostingService,
    financialAdjustmentService,
    cashboxRepo,
    walletRepo,
    inventoryRepo,
    salesRepo,
    queryService,
    customerMemoryService,
    behavioralScoringService,
    customerInsightsService,
    couponEngineService,
    audienceSummaryService,
    marketingOpportunityService,
    campaignMemoryService,
    marketingCouponService,
    messageIntelligenceService,
    feasibilityService,
    deviceIntelligenceService,
    compatibilityService,
    mobileCompatibilityService,
    runtimeEventRegistry,
    runtimeEventService,
    runtimeConfidenceService,
    runtimeHealthService,
    runtimeCacheService,
    locationService,
    productLocationService,
    inventoryLocationMovementService,
    retailIntelligenceHealthService,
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
    followupTaskService,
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
    walletService,
    employeeScheduleService,
    whatsAppSchedulerService,
    whatsAppWorkerService,
    telegramDeliveryService,
    telegramObserverService,
    telegramSecurityService,
    telegramCommandRouterService,
    approvalMappingService,
    manualExecutionHandoffService,
    approvalService,
    approvalActionService,
    assistantDraftService,
    assistantPlanningService,
    assistantCommandCenterService,
    businessMemoryService,
    businessForecastService,
    businessRecommendationService,
    businessAnomalyService,
    companyBrainService,
    businessAlertingService,
    businessAlertPrioritizationService,
    businessRootCauseService,
    businessDecisionService,
    businessKnowledgeGraphService,
    executiveCopilotService,
    executiveCopilotFinalService,
    aiSafetyService,
    aiContextBuilderService,
    ollamaGatewayService,
    workforceIntelligenceService,
    customerIntelligenceService,
    marketingIntelligenceService,
    backupService,
    assistantRouterService
  };

  attachIntelligenceServiceGuards(registry, intelligenceRuntimeService);

  return registry;
}

export type ServiceRegistry = ReturnType<typeof createServiceRegistry>;

export const serviceRegistry: ServiceRegistry = createServiceRegistry();

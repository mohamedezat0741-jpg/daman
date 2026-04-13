import type { ServiceRegistry } from '../../server/services/service-registry.js';
import { serviceRegistry } from '../../server/services/service-registry.js';

export type IpcRegisterContext = Pick<
  ServiceRegistry,
  | 'queryService'
  | 'salesService'
  | 'returnsService'
  | 'systemService'
  | 'expenseService'
  | 'perfumeService'
  | 'cashManagementService'
  | 'salesStaffService'
  | 'masterDataService'
  | 'inventoryIoService'
  | 'purchaseService'
  | 'stockCountService'
  | 'barcodeService'
  | 'whatsAppService'
  | 'customerService'
  | 'adminService'
  | 'walletTransferService'
  | 'serviceMachineService'
  | 'financialControlService'
  | 'financialAdjustmentService'
  | 'productMediaService'
  | 'documentService'
  | 'printService'
  | 'authService'
  | 'devAssistantService'
  | 'reconciliationService'
>;

export const ipcContext: IpcRegisterContext = serviceRegistry;

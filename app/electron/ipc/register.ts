import { createIpcBoundaryHelpers } from './shared.js';
import { ipcContext } from './context.js';
import { serviceRegistry } from '../../server/services/service-registry.js';
import { registerCoreHandlers } from './handlers/register-core.js';
import { registerCatalogHandlers } from './handlers/register-catalog.js';
import { registerFeasibilityHandlers } from './handlers/register-feasibility.js';
import { registerOperationsHandlers } from './handlers/register-operations.js';
import { registerAdminWhatsAppHandlers } from './handlers/register-admin-whatsapp.js';
import { registerBackupHandlers } from './handlers/register-backup.js';
import { registerTelegramHandlers } from './handlers/register-telegram.js';
import { registerAssistantHandlers } from './handlers/register-assistant.js';
import { registerHandoffHandlers } from './handlers/register-handoffs.js';
import { registerMobileKnowledgeHandlers } from './handlers/register-mobile-knowledge.js';
import { registerMobileCompatibilityHandlers } from './handlers/register-mobile-compatibility.js';

export const whatsAppService = ipcContext.whatsAppService;
export const whatsAppSchedulerService = ipcContext.whatsAppSchedulerService;
export const whatsAppWorkerService = serviceRegistry.whatsAppWorkerService;

export function registerIpcHandlers() {
  const helpers = createIpcBoundaryHelpers(ipcContext);
  registerCoreHandlers(ipcContext, helpers);
  registerCatalogHandlers(ipcContext, helpers);
  registerFeasibilityHandlers(ipcContext, helpers);
  registerOperationsHandlers(ipcContext, helpers);
  registerAdminWhatsAppHandlers(ipcContext, helpers);
  registerBackupHandlers(ipcContext, helpers);
  registerTelegramHandlers(ipcContext, helpers);
  registerAssistantHandlers(ipcContext, helpers);
  registerHandoffHandlers(ipcContext, helpers);
  registerMobileKnowledgeHandlers(ipcContext, helpers);
  registerMobileCompatibilityHandlers(ipcContext, helpers);
  return true;
}

export async function shutdownIpcServices() {
  whatsAppWorkerService.stop();
  whatsAppSchedulerService.stop();
  await whatsAppService.shutdown();
}

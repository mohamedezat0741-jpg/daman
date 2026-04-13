import { createIpcBoundaryHelpers } from './shared.js';
import { ipcContext } from './context.js';
import { registerCoreHandlers } from './handlers/register-core.js';
import { registerCatalogHandlers } from './handlers/register-catalog.js';
import { registerOperationsHandlers } from './handlers/register-operations.js';
import { registerAdminWhatsAppHandlers } from './handlers/register-admin-whatsapp.js';

export const whatsAppService = ipcContext.whatsAppService;

export function registerIpcHandlers() {
  const helpers = createIpcBoundaryHelpers(ipcContext);
  registerCoreHandlers(ipcContext, helpers);
  registerCatalogHandlers(ipcContext, helpers);
  registerOperationsHandlers(ipcContext, helpers);
  registerAdminWhatsAppHandlers(ipcContext, helpers);
  return true;
}

export async function shutdownIpcServices() {
  await whatsAppService.shutdown();
}

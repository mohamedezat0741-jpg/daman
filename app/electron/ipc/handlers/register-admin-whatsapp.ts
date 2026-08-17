import { dialog, ipcMain } from '../../electron-shim.js';
import path from 'node:path';
import { resolveProjectRoot, validateProjectRoot } from '../../../server/services/dev-context-reader.service.js';
import { IpcRegisterContext } from '../context.js';
import { IpcBoundaryHelpers } from '../shared.js';

export function registerAdminWhatsAppHandlers(context: IpcRegisterContext, helpers: IpcBoundaryHelpers) {
  const { queryService, adminService, devAssistantService, whatsAppService, financialAdjustmentService } = context;
  const { withPermission, stampActor } = helpers;

  ipcMain.handle('settings:list', withPermission('settings.manage', () => queryService.getSettings()));
  ipcMain.handle('admin:overview', withPermission('admin.manage', () => queryService.listUsersAndRoles()));
  ipcMain.handle('admin:financial-control-history', withPermission('financial_control.manage', (_session, filters = {}) => queryService.listFinancialControlActions(filters)));
  ipcMain.handle('admin:financial-control-action-details', withPermission('financial_control.manage', (_session, actionId: string) => queryService.getFinancialControlActionDetails(actionId)));
  ipcMain.handle('admin:permission-matrix', withPermission('admin.manage', () => adminService.getPermissionMatrix()));
  ipcMain.handle('admin:role-templates', withPermission('admin.manage', () => adminService.getRoleTemplates()));
  ipcMain.handle('dev-assistant:overview', withPermission('dev_assistant.manage', (session) => devAssistantService.getProjectOverview(session.user.id)));
  ipcMain.handle('dev-assistant:redetect-root', withPermission('dev_assistant.manage', (session, projectRootInput = '') => devAssistantService.redetectProjectRoot(session.user.id, String(projectRootInput || ''))));
  ipcMain.handle('dev-assistant:validation-status', withPermission('dev_assistant.manage', (session, input = {}) => devAssistantService.getValidationStatus(session.user.id, input as any)));
  ipcMain.handle('dev-assistant:run-build-check', withPermission('dev_assistant.manage', (session, input = {}) => devAssistantService.runBuildCheck(session.user.id, input as any)));
  ipcMain.handle('dev-assistant:get-tool-availability', withPermission('dev_assistant.manage', (session, input = {}) => devAssistantService.getToolAvailability(session.user.id, input as any)));
  ipcMain.handle('dev-assistant:pick-files', withPermission('dev_assistant.manage', async (_session, projectRootInput = '') => {
    const rootStatus = validateProjectRoot(String(projectRootInput || process.cwd()));
    const projectRoot = resolveProjectRoot(rootStatus.effectiveRoot);
    const { canceled, filePaths } = await dialog.showOpenDialog({ title: 'اختر ملفات مساعد التطوير', defaultPath: projectRoot, properties: ['openFile', 'multiSelections'] });
    if (canceled || !filePaths.length) return { canceled: true, files: [] };
    return { canceled: false, files: filePaths.map((filePath) => path.relative(projectRoot, filePath).split(path.sep).join('/')) };
  }));
  ipcMain.handle('dev-assistant:discover-files', withPermission('dev_assistant.manage', (session, input) => devAssistantService.discoverRelatedFiles(session.user.id, input)));
  ipcMain.handle('dev-assistant:run', withPermission('dev_assistant.manage', (session, input) => devAssistantService.runTask(session.user.id, input)));
  ipcMain.handle('admin:create-user', withPermission('admin.manage', (session, input) => adminService.createUser(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('admin:update-user', withPermission('admin.manage', (session, input) => adminService.updateUser(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('admin:set-active', withPermission('admin.manage', (session, input) => adminService.setUserActive(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('admin:set-password', withPermission('admin.manage', (session, input) => adminService.setUserPassword(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('admin:set-roles', withPermission('admin.manage', (session, input) => adminService.setUserRoles(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('admin:set-role-permissions', withPermission('admin.manage', (session, input) => adminService.setRolePermissions(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('admin:apply-role-template', withPermission('admin.manage', (session, input) => adminService.applyRoleTemplate(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('admin:copy-role-permissions', withPermission('admin.manage', (session, input) => adminService.copyRolePermissions(stampActor(session, input, ['actorUserId']))));

  ipcMain.handle('admin:create-treasury-adjustment', withPermission('financial_control.adjust', (session, input) => financialAdjustmentService.createTreasuryAdjustment(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('admin:create-partner-adjustment', withPermission('financial_control.adjust', (session, input) => financialAdjustmentService.createPartnerAdjustment(stampActor(session, input, ['actorUserId']))));

  ipcMain.handle('whatsapp:status', withPermission('whatsapp.view', () => whatsAppService.getStatus()));
  ipcMain.handle('whatsapp:logs', withPermission('whatsapp.view', (_session, input = 100) => whatsAppService.listLogs(input)));
  ipcMain.handle('whatsapp:templates', withPermission('whatsapp.view', () => whatsAppService.listTemplates()));
  ipcMain.handle('whatsapp:save-template', withPermission('whatsapp.manage', (session, input) => whatsAppService.saveTemplate(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('whatsapp:delete-template', withPermission('whatsapp.manage', (session, input) => whatsAppService.deleteTemplate(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('whatsapp:queue', withPermission('whatsapp.manage', (session, input) => whatsAppService.queueMessage(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('whatsapp:queue-process', withPermission('whatsapp.manage', (_session, limit = 20) => whatsAppService.processQueue(limit)));
  ipcMain.handle('whatsapp:queue-overview', withPermission('whatsapp.manage', () => whatsAppService.getQueueOverview()));
  ipcMain.handle('whatsapp:queue-list', withPermission('whatsapp.manage', (_session, input = {}) => whatsAppService.listQueue(input ?? {})));
  ipcMain.handle('whatsapp:queue-cancel', withPermission('whatsapp.manage', (session, input) => whatsAppService.cancelQueueItem(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('whatsapp:queue-retry', withPermission('whatsapp.manage', (session, input) => whatsAppService.retryQueueItem(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('whatsapp:queue-send-now', withPermission('whatsapp.manage', (session, input) => whatsAppService.sendQueueItemNow(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('whatsapp:reconnect', withPermission('whatsapp.manage', () => whatsAppService.reconnect('manual')));
  ipcMain.handle('whatsapp:disconnect', withPermission('whatsapp.manage', (session, _actorUserId: string) => whatsAppService.disconnectSession(session.user.id)));
  ipcMain.handle('whatsapp:send-test', withPermission('whatsapp.manage', (session, _actorUserId: string) => whatsAppService.sendTestMessage(session.user.id)));
  ipcMain.handle('whatsapp:send-message', withPermission('whatsapp.manage', (session, input) => whatsAppService.sendMessage(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('whatsapp:send-manual', withPermission('whatsapp.manage', (session, input) => whatsAppService.queueMessage(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('whatsapp:scheduler-run-due', withPermission('whatsapp.manage', () => context.whatsAppSchedulerService.runDueJobs()));
  ipcMain.handle('whatsapp:send-invoice', withPermission('whatsapp.manage', (session, saleId: string, _actorUserId: string) => whatsAppService.sendInvoice(saleId, session.user.id)));
  ipcMain.handle('whatsapp:send-customer-statement', withPermission('whatsapp.manage', (session, customerId: string, _actorUserId: string) => whatsAppService.sendCustomerStatement(customerId, session.user.id)));
  ipcMain.handle('whatsapp:send-customer-message', withPermission('whatsapp.manage', (session, customerId: string, message: string, _actorUserId: string) => whatsAppService.sendCustomerMessage(customerId, message, session.user.id)));
  ipcMain.handle('whatsapp:send-supplier-message', withPermission('whatsapp.manage', (session, supplierId: string, message: string, _actorUserId: string) => whatsAppService.sendSupplierMessage(supplierId, message, session.user.id)));
  ipcMain.handle('whatsapp:send-supplier-statement', withPermission('whatsapp.manage', (session, supplierId: string, _actorUserId: string) => whatsAppService.sendSupplierStatement(supplierId, session.user.id)));
}

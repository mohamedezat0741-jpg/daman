import { dialog, ipcMain } from 'electron';
import path from 'node:path';
import { resolveProjectRoot } from '../../../server/services/dev-context-reader.service.js';
import { IpcRegisterContext } from '../context.js';
import { IpcBoundaryHelpers } from '../shared.js';
import {
  parseTreasuryAdjustmentCreateInput,
  parsePartnerAdjustmentCreateInput,
  parseAdminCreateUserInput,
  parseAdminUpdateUserInput,
  parseAdminSetUserActiveInput,
  parseAdminSetUserPasswordInput,
  parseAdminSetUserRolesInput,
  parseAdminSetRolePermissionsInput,
  parseWhatsAppSaveTemplateInput,
  parseWhatsAppDeleteTemplateInput,
  parseWhatsAppQueueMessageInput,
  parseWhatsAppQueueItemActionInput,
  parseWhatsAppSendMessageInput,
  parseDeveloperAssistantDiscoverInput,
  parseDeveloperAssistantRunInput,
} from '../validation.js';

export function registerAdminWhatsAppHandlers(context: IpcRegisterContext, helpers: IpcBoundaryHelpers) {
  const { queryService, adminService, devAssistantService, whatsAppService, financialAdjustmentService } = context;
  const { withSessionBoundary, stampActor } = helpers;

  ipcMain.handle('settings:list', withSessionBoundary(() => queryService.getSettings()));
  ipcMain.handle('admin:overview', withSessionBoundary(() => queryService.listUsersAndRoles()));
  ipcMain.handle('admin:financial-control-history', withSessionBoundary((_session, filters = {}) => queryService.listFinancialControlActions(filters)));
  ipcMain.handle('admin:financial-control-action-details', withSessionBoundary((_session, actionId: string) => queryService.getFinancialControlActionDetails(actionId)));
  ipcMain.handle('admin:permission-matrix', withSessionBoundary(() => adminService.getPermissionMatrix()));
  ipcMain.handle('admin:role-templates', withSessionBoundary(() => adminService.getRoleTemplates()));
  ipcMain.handle('dev-assistant:overview', withSessionBoundary((session) => devAssistantService.getProjectOverview(session.user.id)));
  ipcMain.handle('dev-assistant:pick-files', withSessionBoundary(async (_session, projectRootInput = '') => {
    const projectRoot = resolveProjectRoot(String(projectRootInput || process.cwd()));
    const { canceled, filePaths } = await dialog.showOpenDialog({ title: 'اختر ملفات Developer Assistant', defaultPath: projectRoot, properties: ['openFile', 'multiSelections'] });
    if (canceled || !filePaths.length) return { canceled: true, files: [] };
    return { canceled: false, files: filePaths.map((filePath) => path.relative(projectRoot, filePath).split(path.sep).join('/')) };
  }));
  ipcMain.handle('dev-assistant:discover-files', withSessionBoundary((session, input) => devAssistantService.discoverRelatedFiles(session.user.id, parseDeveloperAssistantDiscoverInput(input))));
  ipcMain.handle('dev-assistant:run', withSessionBoundary((session, input) => devAssistantService.runTask(session.user.id, parseDeveloperAssistantRunInput(input))));
  ipcMain.handle('admin:create-user', withSessionBoundary((_session, input) => adminService.createUser(parseAdminCreateUserInput(input))));
  ipcMain.handle('admin:update-user', withSessionBoundary((_session, input) => adminService.updateUser(parseAdminUpdateUserInput(input))));
  ipcMain.handle('admin:set-active', withSessionBoundary((_session, input) => adminService.setUserActive(parseAdminSetUserActiveInput(input))));
  ipcMain.handle('admin:set-password', withSessionBoundary((_session, input) => adminService.setUserPassword(parseAdminSetUserPasswordInput(input))));
  ipcMain.handle('admin:set-roles', withSessionBoundary((_session, input) => adminService.setUserRoles(parseAdminSetUserRolesInput(input))));
  ipcMain.handle('admin:set-role-permissions', withSessionBoundary((_session, input) => adminService.setRolePermissions(parseAdminSetRolePermissionsInput(input))));
  ipcMain.handle('admin:apply-role-template', withSessionBoundary((session, input) => adminService.applyRoleTemplate(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('admin:copy-role-permissions', withSessionBoundary((session, input) => adminService.copyRolePermissions(stampActor(session, input, ['actorUserId']))));

  ipcMain.handle('admin:create-treasury-adjustment', withSessionBoundary((session, input) => financialAdjustmentService.createTreasuryAdjustment(parseTreasuryAdjustmentCreateInput(stampActor(session, input, ['actorUserId'])))));
  ipcMain.handle('admin:create-partner-adjustment', withSessionBoundary((session, input) => financialAdjustmentService.createPartnerAdjustment(parsePartnerAdjustmentCreateInput(stampActor(session, input, ['actorUserId'])))));

  ipcMain.handle('whatsapp:status', withSessionBoundary(() => whatsAppService.getStatus()));
  ipcMain.handle('whatsapp:logs', withSessionBoundary((_session, input = 100) => whatsAppService.listLogs(input)));
  ipcMain.handle('whatsapp:templates', withSessionBoundary(() => whatsAppService.listTemplates()));
  ipcMain.handle('whatsapp:save-template', withSessionBoundary((session, input) => whatsAppService.saveTemplate(parseWhatsAppSaveTemplateInput(stampActor(session, input, ['actorUserId'])))));
  ipcMain.handle('whatsapp:delete-template', withSessionBoundary((session, input) => whatsAppService.deleteTemplate(parseWhatsAppDeleteTemplateInput(stampActor(session, input, ['actorUserId'])))));
  ipcMain.handle('whatsapp:queue', withSessionBoundary((session, input) => whatsAppService.queueMessage(parseWhatsAppQueueMessageInput(stampActor(session, input, ['actorUserId'])))));
  ipcMain.handle('whatsapp:queue-process', withSessionBoundary((_session, limit = 20) => whatsAppService.processQueue(limit)));
  ipcMain.handle('whatsapp:queue-overview', withSessionBoundary(() => whatsAppService.getQueueOverview()));
  ipcMain.handle('whatsapp:queue-cancel', withSessionBoundary((session, input) => whatsAppService.cancelQueueItem(parseWhatsAppQueueItemActionInput(stampActor(session, input, ['actorUserId'])))));
  ipcMain.handle('whatsapp:queue-retry', withSessionBoundary((session, input) => whatsAppService.retryQueueItem(parseWhatsAppQueueItemActionInput(stampActor(session, input, ['actorUserId'])))));
  ipcMain.handle('whatsapp:reconnect', withSessionBoundary(() => whatsAppService.reconnect('manual')));
  ipcMain.handle('whatsapp:disconnect', withSessionBoundary((session, _actorUserId: string) => whatsAppService.disconnectSession(session.user.id)));
  ipcMain.handle('whatsapp:send-test', withSessionBoundary((session, _actorUserId: string) => whatsAppService.sendTestMessage(session.user.id)));
  ipcMain.handle('whatsapp:send-message', withSessionBoundary((session, input) => whatsAppService.sendMessage(parseWhatsAppSendMessageInput(stampActor(session, input, ['actorUserId'])))));
  ipcMain.handle('whatsapp:send-invoice', withSessionBoundary((session, saleId: string, _actorUserId: string) => whatsAppService.sendInvoice(saleId, session.user.id)));
  ipcMain.handle('whatsapp:send-customer-statement', withSessionBoundary((session, customerId: string, _actorUserId: string) => whatsAppService.sendCustomerStatement(customerId, session.user.id)));
  ipcMain.handle('whatsapp:send-customer-message', withSessionBoundary((session, customerId: string, message: string, _actorUserId: string) => whatsAppService.sendCustomerMessage(customerId, message, session.user.id)));
  ipcMain.handle('whatsapp:send-supplier-message', withSessionBoundary((session, supplierId: string, message: string, _actorUserId: string) => whatsAppService.sendSupplierMessage(supplierId, message, session.user.id)));
  ipcMain.handle('whatsapp:send-supplier-statement', withSessionBoundary((session, supplierId: string, _actorUserId: string) => whatsAppService.sendSupplierStatement(supplierId, session.user.id)));
}

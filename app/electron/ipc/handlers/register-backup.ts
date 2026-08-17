import { ipcMain } from '../../electron-shim.js';
import { IpcRegisterContext } from '../context.js';
import { IpcBoundaryHelpers } from '../shared.js';

export function registerBackupHandlers(context: IpcRegisterContext, helpers: IpcBoundaryHelpers) {
  const { backupService } = context as any;
  const { withPermission, stampActor } = helpers;

  ipcMain.handle('backup:create', withPermission('settings.manage', async (session, input) => {
    try {
      const backupId = await backupService.createBackup({
        reason: input?.reason || 'manual',
        actorUserId: (session as any)?.userId || 'unknown',
      });
      return { ok: true, backupId };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { ok: false, error: msg };
    }
  }));

  ipcMain.handle('backup:list', withPermission('settings.manage', async () => {
    try {
      const backups = await backupService.listBackups();
      return { ok: true, backups };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { ok: false, error: msg };
    }
  }));

  ipcMain.handle('backup:verify', withPermission('settings.manage', async (_session, { backupId } = {}) => {
    try {
      if (!backupId) throw new Error('backupId required');
      const result = await backupService.verifyBackup(backupId);
      return { ok: result, backupId };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { ok: false, error: msg };
    }
  }));

  ipcMain.handle('backup:restore', withPermission('settings.manage', async (_session, { backupId, mode } = {}) => {
    try {
      if (!backupId) throw new Error('backupId required');
      const result = await backupService.restoreBackup(backupId, { mode: mode || 'full' });
      return { ok: result.success, message: result.message };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { ok: false, error: msg };
    }
  }));

  ipcMain.handle('backup:deleteOld', withPermission('settings.manage', async (_session, input) => {
    try {
      const result = await backupService.deleteOldBackups(input || {});
      return { ok: true, deleted: result.deleted, message: result.message };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { ok: false, error: msg };
    }
  }));

  ipcMain.handle('backup:getMaintenanceMode', withPermission('settings.manage', () => {
    try {
      const enabled = backupService.getMaintenanceMode();
      return { ok: true, enabled };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { ok: false, error: msg };
    }
  }));
}

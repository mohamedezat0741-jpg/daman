import { BrowserWindow, dialog, ipcMain } from '../../electron-shim.js';
import { IpcRegisterContext } from '../context.js';
import { IpcBoundaryHelpers, listPrinterDevices, preflightPrintDocument, printHtmlDocument, saveGeneratedFile } from '../shared.js';

export function registerCoreHandlers(context: IpcRegisterContext, helpers: IpcBoundaryHelpers) {
  const { authService, systemService, printService } = context;
  const { withErrorBoundary, withPermission } = helpers;

  ipcMain.handle('auth:login', withErrorBoundary((input) => authService.login(input)));
  ipcMain.handle('auth:logout', withErrorBoundary(() => authService.logout()));
  ipcMain.handle('auth:current-session', withErrorBoundary(() => authService.getCurrentSession()));
  ipcMain.handle('system:health', withPermission('settings.manage', () => systemService.getHealthSummary()));
  ipcMain.handle('system:backup', withPermission('settings.manage', (session) => systemService.createBackup(session.user.id, 'manual')));
  ipcMain.handle('system:repair', withPermission('settings.manage', () => systemService.repairDatabase()));
  ipcMain.handle('system:backups', withPermission('settings.manage', () => systemService.listBackups()));
  ipcMain.handle('system:verify-backup', withPermission('settings.manage', (_session, backupId: string) => systemService.verifyBackup(backupId)));
  ipcMain.handle('system:restore-backup', withPermission('settings.manage', (session, backupId: string) => systemService.restoreBackup(backupId, session.user.id)));
  ipcMain.handle('system:import-backup', withPermission('settings.manage', async (session) => {
    const ownerWindow = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];
    const openDialog = ownerWindow
      ? dialog.showOpenDialog(ownerWindow, {
          title: 'استيراد ملف نسخة احتياطية',
          properties: ['openFile'],
          filters: [{ name: 'Backup Bundles and SQLite', extensions: ['daman-backup', 'zip', 'db', 'sqlite', 'sqlite3'] }]
        })
      : dialog.showOpenDialog({
          title: 'استيراد ملف نسخة احتياطية',
          properties: ['openFile'],
          filters: [{ name: 'Backup Bundles and SQLite', extensions: ['daman-backup', 'zip', 'db', 'sqlite', 'sqlite3'] }]
        });
    const { canceled, filePaths } = await openDialog;
    if (canceled || !filePaths[0]) return { canceled: true };
    return systemService.importBackupFile(filePaths[0], session.user.id);
  }));
  ipcMain.handle('system:export-backup', withPermission('settings.manage', async (_session, backupId: string) => {
    const bundle = await systemService.buildBackupExportBundle(backupId);
    try {
      return await saveGeneratedFile({ title: 'حفظ الحزمة الاحتياطية', fileName: bundle.fileName, filePath: bundle.filePath }, [{ name: 'DAMAN Backup Bundle', extensions: ['daman-backup', 'zip'] }]);
    } finally {
      bundle.cleanup();
    }
  }));
  ipcMain.handle('print:list-printers', withPermission('printing.manage', () => listPrinterDevices()));
  ipcMain.handle('print:preflight', withPermission('printing.manage', (_session, input) => preflightPrintDocument(input)));
  ipcMain.handle('print:test', withPermission('printing.manage', (_session, input) => {
    const profile = input?.profile === 'thermal58' || input?.profile === 'thermal80' || input?.profile === 'A4' ? input.profile : 'thermal80';
    const title = profile === 'A4' ? 'اختبار طباعة A4' : `اختبار طباعة ${profile === 'thermal58' ? '58mm' : '80mm'}`;
    const html = profile === 'A4'
      ? '<div style="padding:12mm;font-family:Arial,sans-serif"><h1>اختبار الطباعة</h1><p>إذا ظهرت هذه الصفحة فإعدادات الطباعة سليمة.</p><p>DAMAN POS</p></div>'
      : `<div style="font-family:Arial,sans-serif;padding:3mm;text-align:center"><h2 style="margin:0 0 2mm">${title}</h2><div style="font-size:11px;margin-bottom:2mm">DAMAN POS</div><div style="border-top:1px dashed #64748b;margin:2mm 0"></div><div style="font-size:11px">تم تجهيز بروفايل الطباعة بنجاح</div></div>`;
    return printHtmlDocument({ title, html, profile, printerName: input?.printerName || null, silent: input?.silent !== false, copies: 1 });
  }));
  ipcMain.handle('print:document', withPermission('printing.execute', async (_session, input) => {
    const built = await printService.buildDocument(input);
    const config = printService.getPrintConfig();
    return printHtmlDocument({ title: built.title, html: built.html, profile: built.profile, printerName: config.defaultPrinterName, silent: config.silent, copies: config.copies });
  }));
}

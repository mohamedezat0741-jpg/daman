import { app, BrowserWindow, session, shell } from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const isDev = !app.isPackaged;
const gotSingleInstanceLock = app.requestSingleInstanceLock();

if (!gotSingleInstanceLock) {
  app.quit();
}

function configureRuntimePaths() {
  const targetDir = app.isPackaged ? path.join(app.getPath('userData'), 'data') : path.join(process.cwd(), 'data');
  process.env.DAMAN_DATA_DIR = targetDir;
  process.env.DAMAN_DB_PATH = path.join(targetDir, 'daman-pos.db');
}

function getUiEntryPath() {
  return path.resolve(__dirname, '../../../ui/index.html');
}

function getSecurityHeaders() {
  if (isDev) {
    return [
      "default-src 'self' data: blob: http://localhost:5173 ws://localhost:5173",
      "script-src 'self' 'unsafe-inline' http://localhost:5173",
      "style-src 'self' 'unsafe-inline' http://localhost:5173",
      "img-src 'self' data: blob: http://localhost:5173",
      "font-src 'self' data: http://localhost:5173",
      "connect-src 'self' data: blob: http://localhost:5173 ws://localhost:5173"
    ].join('; ');
  }
  return [
    "default-src 'self' data: blob:",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-src 'none'"
  ].join('; ');
}

function configureSecuritySession() {
  const defaultSession = session.defaultSession;
  defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
  defaultSession.setPermissionCheckHandler(() => false);
  defaultSession.webRequest.onHeadersReceived((details, callback) => {
    const headers = { ...(details.responseHeaders ?? {}) };
    headers['Content-Security-Policy'] = [getSecurityHeaders()];
    headers['X-Content-Type-Options'] = ['nosniff'];
    headers['Referrer-Policy'] = ['no-referrer'];
    headers['Permissions-Policy'] = ['camera=(), microphone=(), geolocation=(), usb=(), serial=(), hid=(), clipboard-read=(), clipboard-write=(self)'];
    callback({ responseHeaders: headers });
  });
}

function hardenWindow(win: BrowserWindow) {
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    const allowed = isDev ? url.startsWith('http://localhost:5173') : url.startsWith('file://');
    if (!allowed) {
      event.preventDefault();
      if (/^https?:/i.test(url)) {
        void shell.openExternal(url);
      }
    }
  });
  win.webContents.on('render-process-gone', (_event, details) => {
    console.error('[electron] renderer process gone', details);
  });
  win.on('unresponsive', () => {
    console.error('[electron] window became unresponsive');
  });
  win.on('responsive', () => {
    console.info('[electron] window recovered responsiveness');
  });
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1600,
    height: 960,
    minWidth: 1280,
    minHeight: 800,
    autoHideMenuBar: true,
    backgroundColor: '#020617',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      devTools: isDev
    }
  });

  hardenWindow(win);

  if (isDev) {
    void win.loadURL('http://localhost:5173');
    win.webContents.openDevTools({ mode: 'detach' });
  } else {
    void win.loadFile(getUiEntryPath());
  }
  return win;
}

app.on('second-instance', () => {
  const existing = BrowserWindow.getAllWindows()[0];
  if (!existing) return;
  if (existing.isMinimized()) existing.restore();
  existing.focus();
});

app.whenReady().then(async () => {
  configureRuntimePaths();
  configureSecuritySession();

  const [{ registerIpcHandlers, shutdownIpcServices }, { serviceRegistry }] = await Promise.all([
    import('./ipc/register.js'),
    import('../server/services/service-registry.js')
  ]);

  serviceRegistry.systemService.ensureInitialized();
  registerIpcHandlers();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });

  app.on('before-quit', () => {
    void shutdownIpcServices();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('child-process-gone', (_event, details) => {
  console.error('[electron] child process gone', details);
});

process.on('uncaughtException', (error) => {
  console.error('[electron] uncaught exception', error);
});

process.on('unhandledRejection', (reason) => {
  console.error('[electron] unhandled rejection', reason);
});

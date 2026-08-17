import { app, BrowserWindow, ipcMain, session, shell } from './electron-shim.js';
import fs from 'node:fs';
import fsPromises from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { logRuntimeServiceError } from '../server/services/runtime-service-monitor.js';
import { isAssistantMicArmed, disarmAssistantMic } from './ipc/handlers/register-assistant.js';
import { resolveMediaImageRequest, productMediaRoot, MEDIA_MAX_BYTES } from './media-access.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const isDev = !app.isPackaged;

function configureElectronProfilePaths() {
  const explicitUserDataDir = process.env.DAMAN_ELECTRON_USER_DATA_DIR?.trim();
  const userDataDir = explicitUserDataDir
    ? path.resolve(explicitUserDataDir)
    : (isDev ? path.join(process.cwd(), '.dev-runtime', 'electron-profile') : app.getPath('userData'));
  fs.mkdirSync(userDataDir, { recursive: true });
  app.setPath('userData', userDataDir);
  app.setPath('sessionData', path.join(userDataDir, 'session'));
  app.setName('DAMAN POS Clean');
}

configureElectronProfilePaths();

if (process.platform === 'win32') {
  if (!app.isReady()) {
    app.disableHardwareAcceleration();
  }
  app.commandLine.appendSwitch('disable-gpu');
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();

if (!gotSingleInstanceLock) {
  app.quit();
}


// SECURITY (Phase 84): restrict to product-media IMAGE files inside <DAMAN_DATA_DIR>/product-media only.
// Blocks arbitrary file reads (DB/config/source/secrets), path traversal, absolute/UNC escapes, symlink
// escapes (realpath re-check), non-image extensions, oversized files; errors leak no path details.
ipcMain.handle('media:read-file-data-url', async (_event, filePath: string) => {
  try {
    const dataDir = process.env.DAMAN_DATA_DIR || path.join(process.cwd(), 'data');
    const candidate = resolveMediaImageRequest(String(filePath ?? ''), dataDir);
    if (!candidate) return null;
    // Canonicalize (resolve symlinks) and re-confirm containment to block symlink escape.
    const realRoot = await fsPromises.realpath(productMediaRoot(dataDir));
    const realPath = await fsPromises.realpath(candidate.absPath);
    const realRel = path.relative(realRoot, realPath);
    if (realRel === '' || realRel.startsWith('..') || path.isAbsolute(realRel)) return null;
    const stat = await fsPromises.stat(realPath);
    if (!stat.isFile() || stat.size <= 0 || stat.size > MEDIA_MAX_BYTES) return null;
    const buffer = await fsPromises.readFile(realPath);
    return `data:${candidate.mime};base64,${buffer.toString('base64')}`;
  } catch {
    // Safe error: do not leak the requested path or filesystem details to logs.
    console.error('[electron] media read rejected');
    return null;
  }
});

function configureRuntimePaths() {
  const preset = process.env.DAMAN_DATA_DIR?.trim();
  const targetDir = preset
    ? preset
    : (app.isPackaged ? path.join(app.getPath('userData'), 'data') : path.join(process.cwd(), 'data'));
  process.env.DAMAN_DATA_DIR = targetDir;
  process.env.DAMAN_DB_PATH = process.env.DAMAN_DB_PATH?.trim() || path.join(targetDir, 'daman-pos.db');
}

const isDebugPackaged = process.env.DEBUG_PACKAGED === '1';

function getUiEntryPath() {
  if (app.isPackaged) {
    return path.join(app.getAppPath(), 'dist', 'ui', 'index.html');
  }
  return path.resolve(__dirname, '../../../ui/index.html');
}

function getDevServerUrl() {
  return process.env.DAMAN_VITE_URL || 'http://127.0.0.1:5173';
}

function getSecurityHeaders() {
  if (isDev) {
    return [
      `default-src 'self' data: blob: ${getDevServerUrl()} ${getDevServerUrl().replace('http', 'ws')}`,
      `script-src 'self' 'unsafe-inline' ${getDevServerUrl()}`,
      `style-src 'self' 'unsafe-inline' ${getDevServerUrl()}`,
      `img-src 'self' data: blob: ${getDevServerUrl()}`,
      `font-src 'self' data: ${getDevServerUrl()}`,
      `connect-src 'self' data: blob: ${getDevServerUrl()} ${getDevServerUrl().replace('http', 'ws')}`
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

// Phase 34: microphone permission boundary. Default deny stays for everything.
// A microphone (audio-only) request is allowed ONLY when ALL hold:
//   - assistant mic permission is currently "armed" (short-lived flag set via IPC)
//   - the request is audio-only media (any video => denied, so camera stays blocked)
//   - the requesting webContents is on the Assistant Command Center route (secondary check, never alone)
//   - the owning window is focused
// This does not open the mic by itself; the renderer never calls getUserMedia in this phase.
function isAudioOnlyMediaRequest(permission: string, details: { mediaTypes?: string[]; mediaType?: string } | undefined): boolean {
  if (permission !== 'media' && permission !== 'audioCapture') return false;
  if (details) {
    if (Array.isArray(details.mediaTypes)) {
      if (details.mediaTypes.includes('video')) return false;
      return details.mediaTypes.includes('audio');
    }
    if (typeof details.mediaType === 'string') {
      if (details.mediaType === 'video') return false;
      return details.mediaType === 'audio';
    }
  }
  return permission === 'audioCapture';
}

function isAssistantRoute(wc: any): boolean {
  try {
    return String(wc && typeof wc.getURL === 'function' ? wc.getURL() : '').includes('assistant-command-center');
  } catch {
    return false;
  }
}

function isOwningWindowFocused(wc: any): boolean {
  try {
    const win = BrowserWindow.fromWebContents(wc);
    return Boolean(win && win.isFocused());
  } catch {
    return false;
  }
}

function isAssistantMicRequestAllowed(wc: any, permission: string, details: { mediaTypes?: string[]; mediaType?: string } | undefined): boolean {
  return isAssistantMicArmed()
    && isAudioOnlyMediaRequest(permission, details)
    && isAssistantRoute(wc)
    && isOwningWindowFocused(wc);
}

function configureSecuritySession() {
  const defaultSession = session.defaultSession;
  defaultSession.setPermissionRequestHandler((wc, permission, callback, details) => {
    callback(isAssistantMicRequestAllowed(wc, permission, details as { mediaTypes?: string[]; mediaType?: string } | undefined));
  });
  defaultSession.setPermissionCheckHandler((wc, permission, _origin, details) => {
    return isAssistantMicRequestAllowed(wc, permission, details as { mediaTypes?: string[]; mediaType?: string } | undefined);
  });
  defaultSession.webRequest.onHeadersReceived((details, callback) => {
    const headers = { ...(details.responseHeaders ?? {}) };
    headers['Content-Security-Policy'] = [getSecurityHeaders()];
    headers['X-Content-Type-Options'] = ['nosniff'];
    headers['Referrer-Policy'] = ['no-referrer'];
    headers['Permissions-Policy'] = ['camera=(), microphone=(self), geolocation=(), usb=(), serial=(), hid=(), clipboard-read=(), clipboard-write=(self)'];
    callback({ responseHeaders: headers });
  });
}

function hardenWindow(win: any) {
  win.webContents.setWindowOpenHandler(({ url }: { url: string }) => {
    if (/^https?:/i.test(url)) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event: any, url: string) => {
    const allowed = isDev ? url.startsWith(getDevServerUrl()) : url.startsWith('file://');
    if (!allowed) {
      event.preventDefault();
      if (/^https?:/i.test(url)) {
        void shell.openExternal(url);
      }
    }
  });
  win.webContents.on('render-process-gone', (_event: any, details: any) => {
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
      sandbox: !isDev,
      webSecurity: true,
      allowRunningInsecureContent: false,
      devTools: isDev || isDebugPackaged
    }
  });

  hardenWindow(win);

  // Phase 34: disarm mic permission whenever the window loses focus.
  win.on('blur', () => disarmAssistantMic());

  win.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    console.error('[electron] did-fail-load', { errorCode, errorDescription, validatedURL, isMainFrame });
  });

  win.webContents.on('console-message', (_event, level, message, line, sourceId) => {
    console.log('[electron] renderer console', { level, message, line, sourceId });
  });

  if (isDev) {
    void win.loadURL(getDevServerUrl());
    if (process.env.DAMAN_OPEN_DEVTOOLS === '1') {
      win.webContents.openDevTools({ mode: 'detach' });
    }
  } else {
    void win.loadFile(getUiEntryPath());
    if (isDebugPackaged) {
      win.webContents.openDevTools({ mode: 'detach' });
    }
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
  console.log('[runtime-paths]', {
    DAMAN_DATA_DIR: process.env.DAMAN_DATA_DIR,
    DAMAN_DB_PATH: process.env.DAMAN_DB_PATH,
    DAMAN_ELECTRON_USER_DATA_DIR: process.env.DAMAN_ELECTRON_USER_DATA_DIR,
    userData: app.getPath('userData'),
    isPackaged: app.isPackaged
  });
  configureSecuritySession();

  const [{ registerIpcHandlers, shutdownIpcServices }, { serviceRegistry }, { bootstrapRuntime }] = await Promise.all([
    import('./ipc/register.js'),
    import('../server/services/service-registry.js'),
    import('./startup-manager.js')
  ]);

  await bootstrapRuntime({
    serviceRegistry,
    registerIpcHandlers,
    createWindow
  });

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
  logRuntimeServiceError({
    service: 'Electron Main',
    criticality: 'critical',
    severity: 'fatal',
    error,
    recoverable: false,
    message: 'Uncaught exception in Electron main process.'
  });
});

process.on('unhandledRejection', (reason) => {
  logRuntimeServiceError({
    service: 'Electron Main',
    criticality: 'critical',
    severity: 'error',
    error: reason,
    recoverable: true,
    retryStrategy: 'inspect promise boundary',
    message: 'Unhandled promise rejection in Electron main process.'
  });
});

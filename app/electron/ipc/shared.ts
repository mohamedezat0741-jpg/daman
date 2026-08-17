import { BrowserWindow, dialog } from '../electron-shim.js';
import type { PrintPreflightReport } from '../../shared/types/ipc.js';
import fs from 'node:fs';
import type { AuthSession } from '../../server/services/auth.service.js';
import { buildAuthorizationContext } from '../../server/auth/authorization-context.js';
import { AuthorizationService } from '../../server/auth/authorization-service.js';
import type { IpcRegisterContext } from './context.js';

export type StampedActorKey = 'actorUserId' | 'userId';
export type IpcBoundaryHelpers = ReturnType<typeof createIpcBoundaryHelpers>;

export type AuditExportRow = {
  actorName?: string | null;
  actorUsername?: string | null;
  moduleKey?: string;
  actionType?: string;
  entityType?: string;
  entityId?: string;
  createdAt?: string;
  metadataJson?: string | null;
  beforeJson?: string | null;
  afterJson?: string | null;
};

function parseJsonRecord(value?: string | null): Record<string, unknown> | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value) as unknown;
    return parsed && typeof parsed === 'object' ? parsed as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

export function countChangedFields(beforeJson?: string | null, afterJson?: string | null) {
  const beforeObj = parseJsonRecord(beforeJson);
  const afterObj = parseJsonRecord(afterJson);
  if (!beforeObj || !afterObj) return 0;
  const keys = Array.from(new Set([...Object.keys(beforeObj), ...Object.keys(afterObj)]));
  return keys.filter((key) => JSON.stringify(beforeObj[key]) !== JSON.stringify(afterObj[key])).length;
}

export async function saveGeneratedFile(payload: { title: string; fileName: string; filePath: string }, filters: Array<{ name: string; extensions: string[] }>) {
  const { canceled, filePath } = await dialog.showSaveDialog({
    title: payload.title,
    defaultPath: payload.fileName,
    filters
  });
  if (canceled || !filePath) return { canceled: true };
  fs.copyFileSync(payload.filePath, filePath);
  return { canceled: false, filePath };
}

export async function saveGeneratedPdf(payload: { title: string; fileName: string; filePath: string }) {
  return saveGeneratedFile(payload, [{ name: 'PDF', extensions: ['pdf'] }]);
}

type ResolvedProfileSpec = {
  widthMm: number;
  defaultHeightMm: number;
  browserWidthPx: number;
  browserHeightPx: number;
};

function profileSpec(profile: 'thermal58' | 'thermal80' | 'A4'): ResolvedProfileSpec {
  if (profile === 'A4') return { widthMm: 210, defaultHeightMm: 297, browserWidthPx: 1200, browserHeightPx: 1600 };
  return profile === 'thermal58'
    ? { widthMm: 58, defaultHeightMm: 150, browserWidthPx: 420, browserHeightPx: 1400 }
    : { widthMm: 80, defaultHeightMm: 180, browserWidthPx: 560, browserHeightPx: 1600 };
}

function profilePageSize(profile: 'thermal58' | 'thermal80' | 'A4', measuredHeightMm?: number) {
  if (profile === 'A4') return 'A4';
  const spec = profileSpec(profile);
  const heightMm = Math.max(60, Math.min(Math.ceil(measuredHeightMm || spec.defaultHeightMm), 1200));
  return {
    width: Math.round(spec.widthMm * 1000),
    height: Math.round(heightMm * 1000)
  };
}

function profileCss(profile: 'thermal58' | 'thermal80' | 'A4') {
  if (profile === 'A4') {
    return '@page { size: A4; margin: 10mm; } html, body { width: 210mm; min-height: 297mm; margin: 0; padding: 0; background: #fff; } #daman-print-root { width: 100%; min-height: calc(297mm - 20mm); box-sizing: border-box; }';
  }
  const width = profile === 'thermal58' ? 58 : 80;
  return `@page { size: ${width}mm auto; margin: 0; } html, body { width: ${width}mm; margin: 0; padding: 0; background: #fff; } body { min-height: 40mm; } #daman-print-root { width: ${width}mm; min-height: 40mm; box-sizing: border-box; overflow: hidden; }`;
}

function normalizePrintHtml(html: string) {
  const trimmed = String(html || '').trim();
  if (!trimmed) return '';
  if (/<body[\s>]/i.test(trimmed)) {
    return trimmed.replace(/<body([^>]*)>/i, '<body$1><div id="daman-print-root">').replace(/<\/body>/i, '</div></body>');
  }
  return `<div id="daman-print-root">${trimmed}</div>`;
}

function wrapPrintHtml(profile: 'thermal58' | 'thermal80' | 'A4', html: string) {
  const normalizedHtml = normalizePrintHtml(html);
  const style = `<style id="daman-print-profile">${profileCss(profile)}</style>`;
  if (normalizedHtml.includes('</head>')) return normalizedHtml.replace('</head>', `${style}</head>`);
  return `<!doctype html><html><head><meta charset="utf-8">${style}</head><body>${normalizedHtml}</body></html>`;
}

async function createPrinterProbeWindow() {
  const window = new BrowserWindow({
    show: false,
    width: 480,
    height: 320,
    autoHideMenuBar: true,
    webPreferences: { sandbox: true, webSecurity: true, allowRunningInsecureContent: false }
  });
  await window.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent('<!doctype html><html><body>printer-probe</body></html>'));
  return window;
}

export async function listPrinterDevices() {
  const probeWindow = await createPrinterProbeWindow();
  try {
    const printers = await probeWindow.webContents.getPrintersAsync();
    return printers.map((printer) => ({
      name: printer.name,
      displayName: printer.displayName || printer.name,
      isDefault: Boolean(printer.isDefault),
      status: typeof printer.status === 'number' ? printer.status : undefined
    }));
  } finally {
    if (!probeWindow.isDestroyed()) probeWindow.close();
  }
}

async function resolvePrinterName(printerName?: string | null) {
  const availablePrinters = await listPrinterDevices();
  const cleaned = String(printerName || '').trim();
  if (!cleaned) {
    const defaultPrinter = availablePrinters.find((printer) => printer.isDefault) ?? availablePrinters[0];
    return { printerName: defaultPrinter?.name, availablePrinters };
  }
  const matched = availablePrinters.find((printer) => printer.name === cleaned || printer.displayName === cleaned);
  if (!matched) {
    const visible = availablePrinters.map((printer) => printer.displayName).join(', ');
    throw new Error(`الطابعة المحددة غير موجودة: ${cleaned}${visible ? ` | المتاح: ${visible}` : ''}`);
  }
  return { printerName: matched.name, availablePrinters };
}

async function measurePrintWindow(input: { title?: string; html: string; profile: 'thermal58' | 'thermal80' | 'A4'; printerName?: string | null }) {
  const html = String(input?.html || '').trim();
  if (!html) throw new Error('لا يوجد محتوى للطباعة');

  const { printerName, availablePrinters } = await resolvePrinterName(input.printerName);
  const spec = profileSpec(input.profile);
  const printWindow = new BrowserWindow({
    show: false,
    width: spec.browserWidthPx,
    height: spec.browserHeightPx,
    autoHideMenuBar: true,
    backgroundColor: '#ffffff',
    webPreferences: { sandbox: true, webSecurity: true, allowRunningInsecureContent: false }
  });

  try {
    await printWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(wrapPrintHtml(input.profile, html))}`);
    await printWindow.webContents.executeJavaScript(`new Promise((resolve) => {
      const finish = () => requestAnimationFrame(() => requestAnimationFrame(resolve));
      if (document.fonts && document.fonts.ready) {
        document.fonts.ready.then(finish).catch(finish);
      } else {
        finish();
      }
    })`);

    const measured = await printWindow.webContents.executeJavaScript(`(() => {
      const doc = document.documentElement;
      const body = document.body;
      const root = document.getElementById('daman-print-root');
      const rectHeight = root ? Math.ceil(root.getBoundingClientRect().height) : 0;
      const rectWidth = root ? Math.ceil(root.getBoundingClientRect().width) : 0;
      const candidates = [
        rectHeight,
        root ? root.scrollHeight : 0,
        doc ? doc.scrollHeight : 0,
        doc ? doc.offsetHeight : 0,
        body ? body.scrollHeight : 0,
        body ? body.offsetHeight : 0
      ].filter((value) => Number.isFinite(value) && value > 0);
      return {
        height: Math.max.apply(null, candidates.concat([0])),
        width: Math.max(rectWidth, root ? root.scrollWidth : 0, doc ? doc.scrollWidth : 0, body ? body.scrollWidth : 0)
      };
    })()`) as { height: number; width: number };

    const measuredHeightPx = Number(measured?.height || 0);
    if (!Number.isFinite(measuredHeightPx) || measuredHeightPx <= 0) {
      throw new Error('تعذر قياس محتوى الطباعة قبل الإرسال للطابعة');
    }

    const measuredWidthPx = Number(measured?.width || 0);
    const warnings: string[] = [];
    if (input.profile !== 'A4') {
      const maxAllowedWidth = spec.browserWidthPx + 24;
      if (Number.isFinite(measuredWidthPx) && measuredWidthPx > maxAllowedWidth) {
        throw new Error(`عرض محتوى الطباعة أكبر من عرض البروفايل المحدد (${input.profile})`);
      }
      if (measuredHeightPx > spec.browserHeightPx * 4) {
        warnings.push('ارتفاع المستند كبير جدًا وقد يحتاج تقسيمًا أو مراجعة محتوى الطباعة.');
      }
    }

    const measuredHeightMm = input.profile === 'A4'
      ? undefined
      : (() => {
          if (!Number.isFinite(measuredHeightPx) || measuredHeightPx <= 0) return spec.defaultHeightMm;
          return Math.ceil((measuredHeightPx * 25.4) / 96) + 2;
        })();

    return {
      printWindow,
      printerName,
      availablePrinters,
      spec,
      report: {
        title: input.title,
        profile: input.profile,
        printerName: printerName || null,
        availablePrinters,
        measuredHeightPx,
        measuredWidthPx,
        measuredHeightMm,
        browserWidthPx: spec.browserWidthPx,
        browserHeightPx: spec.browserHeightPx,
        pageSize: profilePageSize(input.profile, measuredHeightMm),
        warnings
      } satisfies PrintPreflightReport
    };
  } catch (error) {
    if (!printWindow.isDestroyed()) printWindow.close();
    throw error;
  }
}

export async function preflightPrintDocument(input: { title?: string; html: string; profile: 'thermal58' | 'thermal80' | 'A4'; printerName?: string | null }) {
  const measured = await measurePrintWindow(input);
  try {
    return measured.report;
  } finally {
    if (!measured.printWindow.isDestroyed()) measured.printWindow.close();
  }
}

export async function printHtmlDocument(input: { title?: string; html: string; profile: 'thermal58' | 'thermal80' | 'A4'; printerName?: string | null; silent?: boolean; copies?: number }) {
  const measured = await measurePrintWindow(input);
  const { printWindow, printerName, report } = measured;

  try {
    const printOnce = (pageSize: ReturnType<typeof profilePageSize>) => new Promise<void>((resolve, reject) => {
      printWindow.webContents.print({
        silent: Boolean(input?.silent),
        deviceName: printerName || undefined,
        printBackground: true,
        copies: Math.max(1, Number(input?.copies || 1) || 1),
        margins: { marginType: 'none' },
        pageSize,
        landscape: false
      }, (success, failureReason) => {
        if (success) resolve();
        else reject(new Error(failureReason || 'تعذر تنفيذ الطباعة'));
      });
    });

    try {
      await printOnce(report.pageSize);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'تعذر تنفيذ الطباعة';
      const needsSafeRetry = /content size|page size|printable area|invalid printer settings/i.test(message);
      if (!needsSafeRetry || input.profile === 'A4') throw error;
      await printOnce(profilePageSize(input.profile, measured.spec.defaultHeightMm));
    }
    return null;
  } finally {
    if (!printWindow.isDestroyed()) printWindow.close();
  }
}

export function createIpcBoundaryHelpers(context: IpcRegisterContext) {
  const authorizationService = new AuthorizationService();

  function normalizeIpcError(error: unknown) {
    if (error instanceof Error) {
      const source = error as Error & { code?: string; deviceKey?: string | null; scannerLabel?: string | null; staffId?: string | null };
      return {
        message: source.message || 'خطأ غير متوقع',
        code: source.code,
        deviceKey: source.deviceKey,
        scannerLabel: source.scannerLabel,
        staffId: source.staffId,
      };
    }
    if (typeof error === 'object' && error !== null) {
      const source = error as Record<string, unknown>;
      return {
        message: String(source.message ?? 'خطأ غير متوقع'),
        code: typeof source.code === 'string' ? source.code : undefined,
        deviceKey: typeof source.deviceKey === 'string' ? source.deviceKey : (source.deviceKey === null ? null : undefined),
        scannerLabel: typeof source.scannerLabel === 'string' ? source.scannerLabel : (source.scannerLabel === null ? null : undefined),
        staffId: typeof source.staffId === 'string' ? source.staffId : (source.staffId === null ? null : undefined),
      };
    }
    return { message: 'خطأ غير متوقع', code: undefined, deviceKey: undefined, scannerLabel: undefined, staffId: undefined };
  }

  function withErrorBoundary<TArgs extends unknown[], TResult>(handler: (...args: TArgs) => TResult | Promise<TResult>) {
    return async (_event: Electron.IpcMainInvokeEvent, ...args: TArgs) => {
      try {
        return { ok: true, data: await handler(...args) };
      } catch (error) {
        const normalized = normalizeIpcError(error);
        return { ok: false, error: normalized.message, code: normalized.code, deviceKey: normalized.deviceKey, scannerLabel: normalized.scannerLabel, staffId: normalized.staffId };
      }
    };
  }

  function withSessionBoundary<TArgs extends unknown[], TResult>(handler: (session: AuthSession, ...args: TArgs) => TResult | Promise<TResult>) {
    return async (_event: Electron.IpcMainInvokeEvent, ...args: TArgs) => {
      try {
        const session = context.authService.requireSession();
        return { ok: true, data: await handler(session, ...args) };
      } catch (error) {
        const normalized = normalizeIpcError(error);
        return { ok: false, error: normalized.message, code: normalized.code, deviceKey: normalized.deviceKey, scannerLabel: normalized.scannerLabel, staffId: normalized.staffId };
      }
    };
  }


  function withPermission<TArgs extends unknown[], TResult>(permissionCode: string, handler: (session: AuthSession, ...args: TArgs) => TResult | Promise<TResult>) {
    return async (_event: Electron.IpcMainInvokeEvent, ...args: TArgs) => {
      try {
        const session = context.authService.requireSession();
        const authCtx = buildAuthorizationContext(session);
        const [moduleKey, actionKey = 'view'] = String(permissionCode || '').split('.');
        authorizationService.assertPermission(authCtx, moduleKey, actionKey);
        return { ok: true, data: await handler(session, ...args) };
      } catch (error) {
        const normalized = normalizeIpcError(error);
        return { ok: false, error: normalized.message, code: normalized.code, deviceKey: normalized.deviceKey, scannerLabel: normalized.scannerLabel, staffId: normalized.staffId };
      }
    };
  }

  function withAnyPermission<TArgs extends unknown[], TResult>(permissionCodes: string[], handler: (session: AuthSession, ...args: TArgs) => TResult | Promise<TResult>) {
    return async (_event: Electron.IpcMainInvokeEvent, ...args: TArgs) => {
      try {
        const session = context.authService.requireSession();
        const authCtx = buildAuthorizationContext(session);
        const allowed = (permissionCodes ?? []).some((permissionCode) => {
          const [moduleKey, actionKey = 'view'] = String(permissionCode || '').split('.');
          return authorizationService.hasPermission(authCtx, moduleKey, actionKey);
        });
        if (!allowed) throw new Error('ليس لديك الصلاحية المطلوبة لتنفيذ هذا الإجراء');
        return { ok: true, data: await handler(session, ...args) };
      } catch (error) {
        const message = error instanceof Error ? error.message : 'خطأ غير متوقع';
        return { ok: false, error: message };
      }
    };
  }
  function stampActor<T extends Record<string, unknown>>(session: AuthSession, input: T | null | undefined, keys: StampedActorKey[] = ['actorUserId', 'userId']): T {
    const stamped = { ...(input ?? {}) } as T & Partial<Record<StampedActorKey, string>>;
    for (const key of keys) stamped[key] = session.user.id;
    return stamped as T;
  }

  return { withErrorBoundary, withSessionBoundary, withPermission, withAnyPermission, stampActor };
}

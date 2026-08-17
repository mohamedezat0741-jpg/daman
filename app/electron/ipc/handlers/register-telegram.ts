import { ipcMain } from '../../electron-shim.js';
import { IpcRegisterContext } from '../context.js';
import { IpcBoundaryHelpers } from '../shared.js';
import { maskTelegramToken } from '../../../server/services/telegram/telegram-delivery.service.js';
import { db } from '../../../server/db/database.js';

function getTelegramConfigRow(queryService: any) {
  const rows = queryService.getSettings();
  return Array.isArray(rows) ? rows.find((r: any) => r.key === 'telegram.config') : undefined;
}

function normalizeTelegramToken(botToken: unknown, queryService: any) {
  const candidate = typeof botToken === 'string' ? String(botToken).trim() : '';
  if (!candidate) return '';
  if (candidate.includes('***')) {
    const row = getTelegramConfigRow(queryService);
    if (!row || !row.valueJson) return candidate;
    try {
      const cfg = JSON.parse(row.valueJson || '{}');
      if (cfg.botToken) return String(cfg.botToken);
    } catch {
      return candidate;
    }
  }
  return candidate;
}

export function registerTelegramHandlers(context: IpcRegisterContext, helpers: IpcBoundaryHelpers) {
  const {
    queryService,
    masterDataService,
    telegramDeliveryService,
    telegramObserverService,
    telegramSecurityService,
    telegramCommandRouterService,
    approvalService
  } = context as any;
  const { withPermission, stampActor } = helpers;

  ipcMain.handle('telegram:getConfig', withPermission('settings.manage', () => {
    const row = getTelegramConfigRow(queryService);
    if (!row) return null;
    try {
      const cfg = row.valueJson ? JSON.parse(row.valueJson) : {};
      if (cfg.botToken) cfg.botToken = maskTelegramToken(cfg.botToken);
      return { key: row.key, value: cfg, updatedAt: row.updatedAt };
    } catch {
      return { key: row.key, value: null, updatedAt: row.updatedAt };
    }
  }));

  ipcMain.handle('telegram:updateConfig', withPermission('settings.manage', (session, input) => {
    const normalizedToken = normalizeTelegramToken(input?.botToken, queryService);
    const payload = { ...input, botToken: normalizedToken };
    return masterDataService.updateSetting(stampActor(session, { key: 'telegram.config', value: payload }, ['actorUserId']));
  }));

  ipcMain.handle('telegram:testConnection', withPermission('settings.manage', async (_session, { botToken } = {}) => {
    const resolvedToken = normalizeTelegramToken(botToken, queryService);
    if (!resolvedToken) throw new Error('botToken is required');
    try {
      const botInfo = await telegramDeliveryService.getBotInfo(resolvedToken);
      return { ok: true, status: 'ok', botInfo };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { ok: false, status: 'failed', error: msg.replace(/(?:[A-Za-z0-9_-]{4,}:)?[A-Za-z0-9_-]{6,}/, '***') };
    }
  }));

  ipcMain.handle('telegram:getBotInfo', withPermission('settings.manage', async (_session, { botToken } = {}) => {
    const resolvedToken = normalizeTelegramToken(botToken, queryService);
    if (!resolvedToken) throw new Error('botToken is required');
    return telegramDeliveryService.getBotInfo(resolvedToken);
  }));

  ipcMain.handle('telegram:getStatus', withPermission('settings.manage', () => {
    try {
      return telegramObserverService.getStatus();
    } catch {
      return { enabled: false, running: false, status: 'disabled' };
    }
  }));

  ipcMain.handle('telegram:getCommandStatus', withPermission('settings.manage', () => {
    const status = telegramCommandRouterService.getCommandPollingStatus();
    const lastCommand = db.prepare(`SELECT command, created_at FROM telegram_command_log ORDER BY created_at DESC LIMIT 1`).get() as { command?: string; created_at?: string } | undefined;
    const failedCount = db.prepare(`SELECT COUNT(1) as count FROM telegram_command_log WHERE status = 'failed'`).get() as { count: number };
    const rateLimitedCount = db.prepare(`SELECT COUNT(1) as count FROM telegram_command_log WHERE status = 'rate_limited'`).get() as { count: number };
    return {
      ...status,
      lastCommand: lastCommand?.command || null,
      lastCommandAt: lastCommand?.created_at || null,
      failedCommandCount: Number(failedCount?.count ?? 0),
      rateLimitedCommandCount: Number(rateLimitedCount?.count ?? 0)
    };
  }));

  ipcMain.handle('telegram:getAuthorizationDebug', withPermission('settings.manage', () => {
    return telegramCommandRouterService.getLastAuthorizationDebug();
  }));

  ipcMain.handle('telegram:listAuthorizedChats', withPermission('settings.manage', () => {
    return telegramSecurityService.listAuthorizedChats();
  }));

  ipcMain.handle('telegram:upsertAuthorizedChat', withPermission('settings.manage', (_session, input) => {
    if (!input || typeof input.chatId !== 'string') throw new Error('chatId is required');
    return telegramSecurityService.upsertAuthorizedChat(input);
  }));

  ipcMain.handle('approval:listPending', withPermission('settings.manage', (_session, { limit = 20, offset = 0 } = {}) => {
    return approvalService.listPending(Number(limit), Number(offset));
  }));

  ipcMain.handle('approval:getRequest', withPermission('settings.manage', (_session, { id }) => {
    if (!id) throw new Error('id is required');
    return approvalService.getRequest(String(id));
  }));
}

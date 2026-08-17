import crypto from 'node:crypto';
import path from 'node:path';
import { createRequire } from 'node:module';
import { db, getDataDir } from '../../db/database.js';

export type WhatsAppConfig = {
  enabled?: boolean;
  autoStart?: boolean;
  sessionName?: string;
  headless?: boolean;
  browserExecutablePath?: string;
  testPhone?: string;
  testMessage?: string;
};

export type MessageLog = {
  id: string;
  direction: 'outgoing' | 'incoming';
  entityType: string;
  entityId?: string | null;
  queueId?: string | null;
  recipientName?: string | null;
  recipientPhone: string;
  messageType: string;
  messageBody: string;
  whatsappMessageId?: string | null;
  status: 'queued' | 'scheduled' | 'pending' | 'sending' | 'retrying' | 'sent' | 'failed' | 'cancelled';
  errorMessage?: string | null;
  attemptNo?: number | null;
  sourceModule?: string | null;
  createdAt: string;
  sentAt?: string | null;
  actorUserId?: string | null;
};

export type QueueRecipientType = 'employee' | 'customer' | 'supplier' | 'maintenance' | 'sale' | 'system' | 'marketing' | 'staff_attendance';
export type QueueMessageType =
  | 'free_text'
  | 'invoice'
  | 'account_statement'
  | 'test'
  | 'employee_attendance_qr'
  | 'employee_checkin'
  | 'employee_checkout'
  | 'employee_attendance_checkin'
  | 'employee_attendance_checkout'
  | 'maintenance_update'
  | 'marketing'
  | 'marketing_campaign'
  | 'system_alert';

export type SendMessageInput = {
  phone: string;
  message: string;
  entityType: QueueRecipientType;
  entityId?: string;
  recipientName?: string | null;
  actorUserId: string;
  messageType: QueueMessageType;
  scheduledAt?: string | null;
  maxAttempts?: number;
  sourceModule?: string | null;
  employeeId?: string | null;
  shiftDate?: string | null;
  shiftStartTime?: string | null;
  attachmentPath?: string | null;
  attachmentCaption?: string | null;
  dedupeKey?: string | null;
};

export type WhatsAppStatus = {
  state: string;
  connected: boolean;
  qrCodeDataUrl: string | null;
  lastQrAt: string | null;
  lastError: string | null;
  sessionName: string;
  autoStart: boolean;
  enabled: boolean;
  headless: boolean;
  me: string | null;
  info: string;
  dependencyReady: boolean;
};

const require = createRequire(import.meta.url);
export const QRCode = require('qrcode');

export function safeJsonParse<T>(value: string, fallback: T): T {
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

export function loadWhatsAppConfig(): Required<WhatsAppConfig> {
  const row = db.prepare(`SELECT value_json as valueJson FROM app_settings WHERE key = 'whatsapp.config'`).get() as { valueJson: string } | undefined;
  const parsed = row ? safeJsonParse<WhatsAppConfig>(row.valueJson, {}) : {};
  return {
    enabled: parsed.enabled ?? true,
    autoStart: parsed.autoStart ?? false,
    sessionName: parsed.sessionName?.trim() || 'daman-pos',
    headless: parsed.headless ?? true,
    browserExecutablePath: parsed.browserExecutablePath?.trim() || '',
    testPhone: parsed.testPhone?.trim() || '',
    testMessage: parsed.testMessage?.trim() || 'هذه رسالة تجريبية من مركز واتساب داخل DAMAN POS',
  };
}

export function getSessionDir(sessionName: string) {
  return path.join(getDataDir(), 'whatsapp-session', sessionName);
}

export function getBrowserProfileDir(sessionName: string) {
  return path.join(getSessionDir(sessionName), `session-${sessionName}`);
}

export function normalizePhone(phone?: string | null) {
  const cleaned = String(phone ?? '').replace(/[^\d+]/g, '').trim();
  if (!cleaned) return '';
  if (cleaned.startsWith('+')) return cleaned;
  if (cleaned.startsWith('00')) return `+${cleaned.slice(2)}`;
  if (cleaned.startsWith('0')) return `+2${cleaned}`;
  return cleaned.startsWith('2') ? `+${cleaned}` : `+2${cleaned}`;
}

export function toChatId(phone: string, server = 'c.us') {
  return `${normalizePhone(phone).replace(/\D/g, '')}@${server}`;
}

export function extractDigits(phone: string) {
  return normalizePhone(phone).replace(/\D/g, '');
}

export function extractSerializedWid(value: any): string | null {
  const serialized = value?._serialized ?? value?.id?._serialized ?? null;
  if (typeof serialized === 'string' && serialized.includes('@')) return serialized;

  const user = value?.user ?? value?.id?.user ?? null;
  const server = value?.server ?? value?.id?.server ?? null;
  if (typeof user === 'string' && user && typeof server === 'string' && server) {
    return `${user}@${server}`;
  }

  return null;
}

export function nextId() {
  return crypto.randomUUID();
}

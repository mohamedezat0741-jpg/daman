import { db } from '../../db/database.js';
import type { MessageLog, SendMessageInput } from './shared.js';
import { extractDigits, nextId, normalizePhone, toChatId, extractSerializedWid } from './shared.js';

export function listLogs(input: number | { limit?: number; search?: string; status?: string } = 100) {
  const options = typeof input === 'number' ? { limit: input } : (input ?? {});
  const rows = db.prepare(`
    SELECT id, direction, entity_type as entityType, entity_id as entityId,
           recipient_name as recipientName, recipient_phone as recipientPhone,
           message_type as messageType, message_body as messageBody,
           whatsapp_message_id as whatsappMessageId, status, error_message as errorMessage,
           created_at as createdAt, sent_at as sentAt, actor_user_id as actorUserId
    FROM whatsapp_message_logs
    ORDER BY created_at DESC
    LIMIT ?
  `).all(Number(options.limit ?? 150)) as MessageLog[];
  const search = String(options.search ?? '').trim();
  const status = String(options.status ?? '').trim();
  return rows.filter((row) => {
    if (status && row.status !== status) return false;
    if (!search) return true;
    const hay = `${row.recipientName ?? ''} ${row.recipientPhone} ${row.messageType} ${row.messageBody}`;
    return hay.includes(search);
  });
}

export function listTemplates() {
  return db.prepare(`
    SELECT id, code, name, body_text as bodyText, is_active as isActive, updated_at as updatedAt
    FROM whatsapp_templates
    ORDER BY name ASC
  `).all();
}

export function saveTemplateRow(input: { id?: string; code: string; name: string; bodyText: string; isActive?: boolean; actorUserId: string }) {
  if (!input.code.trim()) throw new Error('كود القالب مطلوب');
  if (!input.name.trim()) throw new Error('اسم القالب مطلوب');
  if (!input.bodyText.trim()) throw new Error('محتوى القالب مطلوب');
  const now = new Date().toISOString();
  if (input.id) {
    db.prepare(`UPDATE whatsapp_templates SET code = ?, name = ?, body_text = ?, is_active = ?, updated_at = ? WHERE id = ?`)
      .run(input.code.trim(), input.name.trim(), input.bodyText.trim(), input.isActive === false ? 0 : 1, now, input.id);
    return { templateId: input.id, createdAt: now, updated: true as const };
  }
  const templateId = nextId();
  db.prepare(`INSERT INTO whatsapp_templates (id, code, name, body_text, is_active, created_at, updated_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(templateId, input.code.trim(), input.name.trim(), input.bodyText.trim(), input.isActive === false ? 0 : 1, now, now, input.actorUserId);
  return { templateId, createdAt: now, updated: false as const };
}

export function deleteTemplateRow(templateId: string) {
  db.prepare(`DELETE FROM whatsapp_templates WHERE id = ?`).run(templateId);
  return { templateId };
}

export function queueMessageRow(input: SendMessageInput) {
  const phone = normalizePhone(input.phone);
  if (!phone) throw new Error('رقم واتساب غير صالح');
  if (!input.message.trim()) throw new Error('نص الرسالة فارغ');
  const queueId = nextId();
  const queuedAt = new Date().toISOString();
  db.prepare(`
    INSERT INTO whatsapp_queue (
      id, recipient_phone, recipient_name, entity_type, entity_id, message_type, message_body,
      actor_user_id, status, attempts_count, last_error, queued_at, processed_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', 0, NULL, ?, NULL)
  `).run(queueId, phone, input.recipientName ?? null, input.entityType, input.entityId ?? null, input.messageType, input.message.trim(), input.actorUserId, queuedAt);
  return { queueId, queuedAt, phone };
}

export function getQueueRows(limit = 20) {
  return db.prepare(`SELECT * FROM whatsapp_queue WHERE status IN ('pending', 'processing') ORDER BY queued_at ASC LIMIT ?`).all(limit) as any[];
}

export function markQueueInvalid(id: string, error: string) {
  db.prepare(`UPDATE whatsapp_queue SET status = 'failed', last_error = ?, processed_at = ? WHERE id = ?`).run(error, new Date().toISOString(), id);
}

export function deferQueueRow(id: string, error: string) {
  db.prepare(`UPDATE whatsapp_queue SET status = 'pending', last_error = ? WHERE id = ?`).run(error, id);
}

export function startQueueProcessing(id: string) {
  db.prepare(`UPDATE whatsapp_queue SET status = 'processing', attempts_count = attempts_count + 1, last_error = NULL WHERE id = ?`).run(id);
}

export function markQueueSent(id: string) {
  db.prepare(`UPDATE whatsapp_queue SET status = 'sent', processed_at = ?, last_error = NULL WHERE id = ?`).run(new Date().toISOString(), id);
}

export function markQueueFailed(id: string, error: string) {
  db.prepare(`UPDATE whatsapp_queue SET status = 'failed', last_error = ?, processed_at = ? WHERE id = ?`).run(error, new Date().toISOString(), id);
}

export function markQueueRetry(id: string, error: string, attempts: number) {
  db.prepare(`UPDATE whatsapp_queue SET status = 'pending', last_error = ?, processed_at = NULL WHERE id = ?`).run(`${error} (محاولة ${attempts}/3)`, id);
}

export function getQueueItem(queueId: string) {
  return db.prepare(`SELECT id, status, recipient_phone as recipientPhone, message_type as messageType FROM whatsapp_queue WHERE id = ?`).get(queueId) as any;
}

export function cancelQueueRow(queueId: string) {
  db.prepare(`UPDATE whatsapp_queue SET status = 'cancelled', last_error = ?, processed_at = ? WHERE id = ?`).run('تم الإلغاء يدويًا', new Date().toISOString(), queueId);
}

export function retryQueueRow(queueId: string) {
  db.prepare(`UPDATE whatsapp_queue SET status = 'pending', last_error = NULL, processed_at = NULL, attempts_count = 0 WHERE id = ?`).run(queueId);
}

export function getQueueOverview() {
  const stats = db.prepare(`SELECT status, COUNT(*) as count FROM whatsapp_queue GROUP BY status`).all() as Array<{ status: string; count: number }>;
  const pending = db.prepare(`
    SELECT id,
           recipient_name as recipientName,
           recipient_phone as recipientPhone,
           message_type as messageType,
           queued_at as queuedAt,
           status,
           attempts_count as attemptsCount,
           processed_at as processedAt,
           last_error as lastError
    FROM whatsapp_queue
    ORDER BY queued_at DESC
    LIMIT 100
  `).all();
  const mapped = Object.fromEntries(stats.map((row) => [row.status, Number(row.count || 0)]));
  return {
    stats,
    pending,
    pendingCount: mapped.pending ?? 0,
    processingCount: mapped.processing ?? 0,
    sentCount: mapped.sent ?? 0,
    failedCount: mapped.failed ?? 0
  };
}

export function createOutgoingLog(input: Omit<MessageLog, 'id' | 'createdAt' | 'sentAt' | 'whatsappMessageId' | 'status'> & { status?: MessageLog['status']; createdAt?: string }) {
  const logId = nextId();
  const createdAt = input.createdAt ?? new Date().toISOString();
  db.prepare(`
    INSERT INTO whatsapp_message_logs (
      id, direction, entity_type, entity_id, recipient_name, recipient_phone,
      message_type, message_body, whatsapp_message_id, status, error_message,
      created_at, sent_at, actor_user_id
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, NULL, ?)
  `).run(
    logId,
    input.direction,
    input.entityType,
    input.entityId ?? null,
    input.recipientName ?? null,
    input.recipientPhone,
    input.messageType,
    input.messageBody,
    input.status ?? 'queued',
    input.errorMessage ?? null,
    createdAt,
    input.actorUserId ?? null
  );
  return logId;
}

export function finalizeOutgoingLog(logId: string, patch: { status: MessageLog['status']; whatsappMessageId?: string | null; errorMessage?: string | null }) {
  db.prepare(`
    UPDATE whatsapp_message_logs
    SET status = ?, whatsapp_message_id = ?, error_message = ?, sent_at = ?
    WHERE id = ?
  `).run(patch.status, patch.whatsappMessageId ?? null, patch.errorMessage ?? null, new Date().toISOString(), logId);
}

export function getRecentSendTimestamp(phone: string) {
  const row = db.prepare(`
    SELECT sent_at as sentAt
    FROM whatsapp_message_logs
    WHERE recipient_phone = ? AND status = 'sent' AND sent_at IS NOT NULL
    ORDER BY sent_at DESC
    LIMIT 1
  `).get(phone) as { sentAt?: string | null } | undefined;
  const ts = row?.sentAt ? Date.parse(row.sentAt) : Number.NaN;
  return Number.isFinite(ts) ? ts : 0;
}

export async function resolveChatId(client: any, phone: string) {
  const digits = extractDigits(phone);
  if (!digits) throw new Error('رقم واتساب غير صالح بعد التنظيف');

  const lookupCandidates = Array.from(new Set([
    digits,
    `+${digits}`,
    toChatId(digits, 'c.us'),
    toChatId(digits, 's.whatsapp.net')
  ]));

  for (const candidate of lookupCandidates) {
    try {
      if (typeof client.getNumberId === 'function') {
        const resolved = await client.getNumberId(candidate);
        const serialized = extractSerializedWid(resolved);
        if (serialized) return serialized;
      }
    } catch {
      // ignore and keep trying other candidate formats
    }
  }

  const registrationCandidates = Array.from(new Set([
    toChatId(digits, 'c.us'),
    toChatId(digits, 's.whatsapp.net'),
    `${digits}@c.us`,
    `${digits}@s.whatsapp.net`
  ]));

  for (const candidate of registrationCandidates) {
    try {
      if (typeof client.isRegisteredUser === 'function') {
        const registered = await client.isRegisteredUser(candidate);
        if (registered) return candidate;
      }
    } catch {
      // ignore and keep trying fallbacks
    }
  }

  if (client?.pupPage) {
    try {
      const runtimeWid = await client.pupPage.evaluate(async (phoneDigits: string) => {
        const anyWindow = window as typeof window & { Store?: any; WWebJS?: any };
        const widFactory = anyWindow.Store?.WidFactory ?? anyWindow.WWebJS?.Store?.WidFactory ?? null;
        const queryExist = anyWindow.Store?.QueryExist ?? anyWindow.WWebJS?.Store?.QueryExist ?? null;
        if (!widFactory || typeof queryExist !== 'function') return null;

        const candidates = [
          `${phoneDigits}@c.us`,
          `${phoneDigits}@s.whatsapp.net`
        ];

        for (const value of candidates) {
          try {
            const wid = widFactory.createWid(value);
            const result = await queryExist(wid);
            const serialized = result?.wid?._serialized ?? result?.id?._serialized ?? result?._serialized ?? null;
            if (typeof serialized === 'string' && serialized.includes('@')) return serialized;
          } catch {
            // ignore and continue
          }
        }

        return null;
      }, digits);

      if (typeof runtimeWid === 'string' && runtimeWid.includes('@')) return runtimeWid;
    } catch {
      // ignore runtime lookup errors
    }
  }

  return toChatId(digits, 'c.us');
}

export function mapSendError(error: unknown, phone: string) {
  const raw = error instanceof Error ? error.message : 'فشل إرسال رسالة واتساب';
  const digits = extractDigits(phone);
  if (/No LID for user/i.test(raw)) {
    return `واتساب رفض الرقم ${digits}. السبب الأغلب: الرقم غير مسجل على واتساب أو أن معرّف الدردشة لم يتم حله بشكل صحيح.`;
  }
  return `${raw}${/No LID for user/i.test(raw) ? ' جرّب تحديث مكتبة whatsapp-web.js وإعادة مسح QR.' : ''}`;
}

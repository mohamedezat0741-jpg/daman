import { db, withTransaction } from '../../db/database.js';
import type { MessageLog, SendMessageInput } from './shared.js';
import { extractDigits, nextId, normalizePhone, toChatId, extractSerializedWid } from './shared.js';

export type QueueLifecycleStatus = 'pending' | 'scheduled' | 'sending' | 'sent' | 'failed' | 'retrying' | 'cancelled';

type QueueRowRecord = {
  id: string;
  recipient_phone: string;
  recipient_name?: string | null;
  entity_type: string;
  entity_id?: string | null;
  message_type: string;
  message_body: string;
  actor_user_id: string;
  status: QueueLifecycleStatus;
  attempts_count: number;
  max_attempts: number;
  queued_at: string;
  scheduled_at?: string | null;
  locked_at?: string | null;
  sent_at?: string | null;
  processed_at?: string | null;
  next_attempt_at?: string | null;
  last_error?: string | null;
  failed_reason?: string | null;
  attachment_path?: string | null;
  attachment_caption?: string | null;
  source_module?: string | null;
  employee_id?: string | null;
  shift_date?: string | null;
  shift_start_time?: string | null;
};

function clampLimit(limit: number, fallback: number, max: number) {
  const value = Number(limit || fallback);
  if (!Number.isFinite(value)) return fallback;
  return Math.max(1, Math.min(max, Math.round(value)));
}

function computeInitialStatus(scheduledAt: string, createdAt: string): QueueLifecycleStatus {
  return Date.parse(scheduledAt) > Date.parse(createdAt) ? 'scheduled' : 'pending';
}

function normalizeScheduledAt(input: string | null | undefined, fallback: string) {
  const raw = String(input || '').trim();
  if (!raw) return fallback;
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : fallback;
}

function buildDedupeKey(input: SendMessageInput, phone: string) {
  const explicit = String(input.dedupeKey ?? '').trim();
  if (explicit) return explicit.toLowerCase();
  if (input.employeeId && input.messageType === 'employee_attendance_qr' && input.shiftDate && input.shiftStartTime) {
    return `employee_shift_qr:${input.employeeId}:${input.shiftDate}:${input.shiftStartTime}`.toLowerCase();
  }
  return `${input.entityType}:${input.entityId ?? input.employeeId ?? phone}:${input.messageType}`.toLowerCase();
}

let marketingLogQueueColumnsReady: boolean | null = null;

function hasMarketingLogQueueColumns() {
  if (marketingLogQueueColumnsReady != null) return marketingLogQueueColumnsReady;
  try {
    const columns = db.prepare(`PRAGMA table_info(marketing_logs)`).all() as Array<{ name: string }>;
    const names = new Set(columns.map((column) => column.name));
    marketingLogQueueColumnsReady = names.has('queue_id') && names.has('failure_reason');
  } catch {
    marketingLogQueueColumnsReady = false;
  }
  return marketingLogQueueColumnsReady;
}

function updateMarketingLogByQueue(queueId: string, status: string, failureReason: string | null = null) {
  if (!hasMarketingLogQueueColumns()) return;
  db.prepare(`
    UPDATE marketing_logs
    SET send_status = ?,
        failure_reason = ?
    WHERE queue_id = ?
  `).run(status, failureReason, queueId);
}

export function listLogs(input: number | { limit?: number; search?: string; status?: string } = 100) {
  const options = typeof input === 'number' ? { limit: input } : (input ?? {});
  const rows = db.prepare(`
    SELECT id, direction, entity_type as entityType, entity_id as entityId,
           queue_id as queueId, recipient_name as recipientName, recipient_phone as recipientPhone,
           message_type as messageType, message_body as messageBody,
           whatsapp_message_id as whatsappMessageId, status, error_message as errorMessage,
           attempt_no as attemptNo, source_module as sourceModule,
           created_at as createdAt, sent_at as sentAt, actor_user_id as actorUserId
    FROM whatsapp_message_logs
    ORDER BY created_at DESC
    LIMIT ?
  `).all(clampLimit(Number(options.limit ?? 150), 150, 500)) as MessageLog[];
  const search = String(options.search ?? '').trim().toLowerCase();
  const status = String(options.status ?? '').trim().toLowerCase();
  return rows.filter((row) => {
    if (status && String(row.status || '').toLowerCase() !== status) return false;
    if (!search) return true;
    const hay = `${row.recipientName ?? ''} ${row.recipientPhone} ${row.messageType} ${row.messageBody} ${row.queueId ?? ''} ${row.sourceModule ?? ''}`.toLowerCase();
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

export function appendQueueAttemptLog(input: {
  queueId: string;
  lifecycleStatus: QueueLifecycleStatus;
  attemptNo?: number | null;
  errorMessage?: string | null;
  sourceModule?: string | null;
}) {
  const createdAt = new Date().toISOString();
  db.prepare(`
    INSERT INTO whatsapp_queue_attempt_logs (
      id, queue_id, attempt_no, lifecycle_status, error_message, created_at, source_module
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(nextId(), input.queueId, Number(input.attemptNo ?? 0), input.lifecycleStatus, input.errorMessage ?? null, createdAt, input.sourceModule ?? null);
  return createdAt;
}

export function createOutgoingLog(input: Omit<MessageLog, 'id' | 'createdAt' | 'sentAt' | 'whatsappMessageId'> & { createdAt?: string }) {
  const logId = nextId();
  const createdAt = input.createdAt ?? new Date().toISOString();
  db.prepare(`
    INSERT INTO whatsapp_message_logs (
      id, direction, entity_type, entity_id, queue_id, recipient_name, recipient_phone,
      message_type, message_body, whatsapp_message_id, status, error_message,
      attempt_no, source_module, created_at, sent_at, actor_user_id
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, NULL, ?)
  `).run(
    logId,
    input.direction,
    input.entityType,
    input.entityId ?? null,
    input.queueId ?? null,
    input.recipientName ?? null,
    input.recipientPhone,
    input.messageType,
    input.messageBody,
    input.status,
    input.errorMessage ?? null,
    input.attemptNo ?? null,
    input.sourceModule ?? null,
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

export function queueLifecycleLog(input: {
  queueId: string;
  entityType: string;
  entityId?: string | null;
  recipientName?: string | null;
  recipientPhone: string;
  messageType: string;
  messageBody: string;
  actorUserId?: string | null;
  status: MessageLog['status'];
  errorMessage?: string | null;
  attemptNo?: number | null;
  sourceModule?: string | null;
}) {
  appendQueueAttemptLog({
    queueId: input.queueId,
    lifecycleStatus: input.status as QueueLifecycleStatus,
    attemptNo: input.attemptNo,
    errorMessage: input.errorMessage,
    sourceModule: input.sourceModule
  });
  return createOutgoingLog({
    direction: 'outgoing',
    entityType: input.entityType,
    entityId: input.entityId ?? null,
    queueId: input.queueId,
    recipientName: input.recipientName ?? null,
    recipientPhone: input.recipientPhone,
    messageType: input.messageType,
    messageBody: input.messageBody,
    actorUserId: input.actorUserId ?? null,
    status: input.status,
    errorMessage: input.errorMessage ?? null,
    attemptNo: input.attemptNo ?? null,
    sourceModule: input.sourceModule ?? null
  });
}

export function queueMessageRow(input: SendMessageInput) {
  const phone = normalizePhone(input.phone);
  if (!phone) throw new Error('رقم واتساب غير صالح');
  if (!input.message.trim()) throw new Error('نص الرسالة فارغ');
  const queueId = nextId();
  const queuedAt = new Date().toISOString();
  const scheduledAt = normalizeScheduledAt(input.scheduledAt, queuedAt);
  const status = computeInitialStatus(scheduledAt, queuedAt);
  const maxAttempts = clampLimit(Number(input.maxAttempts ?? 5), 5, 10);
  const dedupeKey = buildDedupeKey(input, phone);
  const existing = db.prepare(`
    SELECT id, status
    FROM whatsapp_queue
    WHERE dedupe_key = ?
      AND status IN ('pending','scheduled','sending','retrying')
    LIMIT 1
  `).get(dedupeKey) as { id: string; status: string } | undefined;
  if (existing) return { queueId: existing.id, queuedAt, phone, deduped: true as const };

  try {
    db.prepare(`
      INSERT INTO whatsapp_queue (
        id, recipient_phone, recipient_name, entity_type, entity_id, message_type, message_body,
        actor_user_id, status, attempts_count, last_error, queued_at, processed_at, next_attempt_at,
        max_attempts, dedupe_key, attachment_path, attachment_caption, scheduled_at, locked_at, sent_at,
        failed_reason, source_module, employee_id, shift_date, shift_start_time
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, ?, NULL, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL, ?, ?, ?, ?)
    `).run(
      queueId,
      phone,
      input.recipientName ?? null,
      input.entityType,
      input.entityId ?? null,
      input.messageType,
      input.message.trim(),
      input.actorUserId,
      status,
      queuedAt,
      scheduledAt,
      maxAttempts,
      dedupeKey,
      input.attachmentPath ?? null,
      input.attachmentCaption ?? null,
      scheduledAt,
      input.sourceModule ?? input.entityType,
      input.employeeId ?? null,
      input.shiftDate ?? null,
      input.shiftStartTime ?? null
    );
  } catch (error) {
    if (error instanceof Error && error.message.includes('FOREIGN KEY constraint failed')) {
      throw new Error(`فشل في إدراج الرسالة بسبب قيد مفتاح خارجي: ${error.message}`);
    }
    throw error;
  }

  queueLifecycleLog({
    queueId,
    entityType: input.entityType,
    entityId: input.entityId ?? null,
    recipientName: input.recipientName ?? null,
    recipientPhone: phone,
    messageType: input.messageType,
    messageBody: input.message.trim(),
    actorUserId: input.actorUserId,
    status,
    sourceModule: input.sourceModule ?? input.entityType
  });

  return { queueId, queuedAt, phone, deduped: false as const };
}

export function promoteScheduledQueueRows(now = new Date().toISOString()) {
  return db.prepare(`
    UPDATE whatsapp_queue
    SET status = 'pending'
    WHERE status = 'scheduled'
      AND COALESCE(scheduled_at, queued_at) <= ?
  `).run(now);
}

export function recoverStaleSendingRows(now = new Date().toISOString(), staleMinutes = 5) {
  const staleAt = new Date(Date.parse(now) - staleMinutes * 60_000).toISOString();
  return db.prepare(`
    UPDATE whatsapp_queue
    SET status = CASE
          WHEN attempts_count < max_attempts THEN 'retrying'
          ELSE 'failed'
        END,
        failed_reason = CASE
          WHEN attempts_count < max_attempts THEN COALESCE(failed_reason, 'تمت استعادة رسالة معلقة بعد فقدان القفل')
          ELSE COALESCE(failed_reason, 'فشل نهائي بعد فقدان القفل')
        END,
        last_error = COALESCE(last_error, failed_reason, 'استعادة بعد تعطل العامل'),
        locked_at = NULL,
        scheduled_at = CASE
          WHEN attempts_count < max_attempts THEN ?
          ELSE scheduled_at
        END,
        next_attempt_at = CASE
          WHEN attempts_count < max_attempts THEN ?
          ELSE next_attempt_at
        END
    WHERE status = 'sending'
      AND locked_at IS NOT NULL
      AND locked_at <= ?
  `).run(now, now, staleAt);
}

export function enforceSendingTimeouts(staleSeconds = 90) {
  const now = new Date().toISOString();
  const staleAt = new Date(Date.now() - Math.max(5, staleSeconds) * 1000).toISOString();
  const rows = db.prepare(`
    SELECT id, attempts_count as attemptsCount, max_attempts as maxAttempts
    FROM whatsapp_queue
    WHERE status = 'sending'
      AND locked_at IS NOT NULL
      AND locked_at <= ?
  `).all(staleAt) as Array<{ id: string; attemptsCount?: number; maxAttempts?: number }>;

  for (const row of rows) {
    const attempts = Number(row.attemptsCount ?? 0);
    const maxAttempts = Number(row.maxAttempts ?? 5);
    const message = `sending_timeout (محاولة ${attempts}/${maxAttempts})`;
    if (attempts < maxAttempts) {
      const retryAt = new Date(Date.now() + 60_000).toISOString();
      db.prepare(`
        UPDATE whatsapp_queue
        SET status = 'retrying',
            failed_reason = ?,
            last_error = ?,
            processed_at = NULL,
            scheduled_at = ?,
            next_attempt_at = ?,
            locked_at = NULL
        WHERE id = ?
      `).run(message, JSON.stringify({ code: 'sending_timeout', message, attempt: attempts + 1, nextRetryAt: retryAt }), retryAt, retryAt, row.id);
      updateMarketingLogByQueue(row.id, 'retrying', message);
    } else {
      const failedAt = new Date().toISOString();
      db.prepare(`
        UPDATE whatsapp_queue
        SET status = 'failed',
            failed_reason = ?,
            last_error = ?,
            processed_at = ?,
            locked_at = NULL
        WHERE id = ?
      `).run(message, JSON.stringify({ code: 'sending_timeout', message, attempt: attempts + 1 }), failedAt, row.id);
      updateMarketingLogByQueue(row.id, 'failed', message);
    }
  }
}

export function claimDueQueueRows(limit = 10, now = new Date().toISOString()) {
  promoteScheduledQueueRows(now);
  recoverStaleSendingRows(now);

  const candidateIds = db.prepare(`
    SELECT id
    FROM whatsapp_queue
    WHERE status IN ('pending', 'retrying')
      AND COALESCE(scheduled_at, next_attempt_at, queued_at) <= ?
    ORDER BY COALESCE(scheduled_at, next_attempt_at, queued_at) ASC, queued_at ASC
    LIMIT ?
  `).all(now, clampLimit(limit, 10, 100)) as Array<{ id: string }>;

  const rows: QueueRowRecord[] = [];
  for (const candidate of candidateIds) {
    withTransaction(() => {
      const updated = db.prepare(`
        UPDATE whatsapp_queue
        SET status = 'sending',
            locked_at = ?,
            attempts_count = attempts_count + 1,
            last_error = NULL
        WHERE id = ?
          AND status IN ('pending', 'retrying')
          AND COALESCE(scheduled_at, next_attempt_at, queued_at) <= ?
      `).run(now, candidate.id, now);
      if (!Number(updated.changes)) return;
      const row = db.prepare(`SELECT * FROM whatsapp_queue WHERE id = ? LIMIT 1`).get(candidate.id) as QueueRowRecord | undefined;
      if (row) rows.push(row);
    });
  }
  return rows;
}

export function listQueueRows(input: { limit?: number; search?: string; status?: string; recipientType?: string; messageType?: string } = {}) {
  const rows = db.prepare(`
    SELECT id,
           entity_type as recipientType,
           entity_id as recipientId,
           recipient_name as recipientName,
           recipient_phone as recipientPhone,
           message_type as messageType,
           message_body as payloadText,
           attachment_path as mediaPath,
           status,
           attempts_count as attemptsCount,
           max_attempts as maxAttempts,
           queued_at as createdAt,
           COALESCE(scheduled_at, next_attempt_at, queued_at) as scheduledAt,
           locked_at as lockedAt,
           sent_at as sentAt,
           processed_at as processedAt,
           next_attempt_at as nextRetryAt,
           COALESCE(failed_reason, last_error) as failedReason,
           source_module as sourceModule,
           employee_id as employeeId,
           shift_date as shiftDate,
           shift_start_time as shiftStart
    FROM whatsapp_queue
    ORDER BY COALESCE(scheduled_at, queued_at) DESC, queued_at DESC
    LIMIT ?
  `).all(clampLimit(Number(input.limit ?? 200), 200, 500)) as any[];

  const search = String(input.search ?? '').trim().toLowerCase();
  const status = String(input.status ?? '').trim().toLowerCase();
  const recipientType = String(input.recipientType ?? '').trim().toLowerCase();
  const messageType = String(input.messageType ?? '').trim().toLowerCase();

  return rows.filter((row) => {
    if (status && String(row.status || '').toLowerCase() !== status) return false;
    if (recipientType && String(row.recipientType || '').toLowerCase() !== recipientType) return false;
    if (messageType && String(row.messageType || '').toLowerCase() !== messageType) return false;
    if (!search) return true;
    const haystack = `${row.recipientName ?? ''} ${row.recipientPhone ?? ''} ${row.payloadText ?? ''} ${row.messageType ?? ''} ${row.sourceModule ?? ''}`.toLowerCase();
    return haystack.includes(search);
  });
}

export function getQueueRows(limit = 20) {
  return claimDueQueueRows(limit);
}

export function markQueueInvalid(id: string, error: string) {
  db.prepare(`
    UPDATE whatsapp_queue
    SET status = 'failed',
        failed_reason = ?,
        last_error = ?,
        processed_at = ?,
        locked_at = NULL
    WHERE id = ?
  `).run(error, error, new Date().toISOString(), id);
  updateMarketingLogByQueue(id, 'failed', error);
}

export function deferQueueRow(id: string, error: string) {
  const retryAt = new Date(Date.now() + 60_000).toISOString();
  db.prepare(`
    UPDATE whatsapp_queue
    SET status = 'retrying',
        failed_reason = ?,
        last_error = ?,
        scheduled_at = ?,
        next_attempt_at = ?,
        locked_at = NULL,
        processed_at = NULL
    WHERE id = ?
  `).run(error, error, retryAt, retryAt, id);
  updateMarketingLogByQueue(id, 'retrying', error);
}

export function startQueueProcessing(id: string) {
  db.prepare(`
    UPDATE whatsapp_queue
    SET status = 'sending',
        attempts_count = attempts_count + 1,
        last_error = NULL,
        failed_reason = NULL,
        locked_at = COALESCE(locked_at, ?)
    WHERE id = ?
  `).run(new Date().toISOString(), id);
}

export function markQueueSent(id: string) {
  const sentAt = new Date().toISOString();
  db.prepare(`
    UPDATE whatsapp_queue
    SET status = 'sent',
        processed_at = ?,
        sent_at = ?,
        last_error = NULL,
        failed_reason = NULL,
        locked_at = NULL
    WHERE id = ?
  `).run(sentAt, sentAt, id);
  db.prepare(`UPDATE staff_schedule_qr_deliveries SET status = 'sent', sent_at = ? WHERE queue_id = ?`).run(sentAt, id);
  updateMarketingLogByQueue(id, 'sent', null);
}

export function markQueueFailed(id: string, error: string) {
  const failedAt = new Date().toISOString();
  db.prepare(`
    UPDATE whatsapp_queue
    SET status = 'failed',
        failed_reason = ?,
        last_error = ?,
        processed_at = ?,
        locked_at = NULL
    WHERE id = ?
  `).run(error, error, failedAt, id);
  updateMarketingLogByQueue(id, 'failed', error);
  db.prepare(`
    UPDATE staff_schedule_qr_deliveries
    SET status = 'missed'
    WHERE queue_id = ?
      AND status <> 'sent'
  `).run(id);
}

export function markQueueRetry(id: string, error: string, attempts: number) {
  const maxAttemptsRow = db.prepare(`SELECT max_attempts as maxAttempts FROM whatsapp_queue WHERE id = ? LIMIT 1`).get(id) as { maxAttempts?: number } | undefined;
  const maxAttempts = Number(maxAttemptsRow?.maxAttempts ?? 5);
  const delayMinutes = Math.min(30, Math.pow(2, Math.max(0, attempts - 1)));
  const retryAt = new Date(Date.now() + delayMinutes * 60_000).toISOString();
  const message = `${error} (محاولة ${attempts}/${maxAttempts})`;
  db.prepare(`
    UPDATE whatsapp_queue
    SET status = 'retrying',
        failed_reason = ?,
        last_error = ?,
        processed_at = NULL,
        scheduled_at = ?,
        next_attempt_at = ?,
        locked_at = NULL
    WHERE id = ?
  `).run(message, message, retryAt, retryAt, id);
  updateMarketingLogByQueue(id, 'retrying', message);
}

export function markQueueRetryWithMeta(id: string, error: string, attempts: number, meta: Record<string, unknown> = {}) {
  const maxAttemptsRow = db.prepare(`SELECT max_attempts as maxAttempts FROM whatsapp_queue WHERE id = ? LIMIT 1`).get(id) as { maxAttempts?: number } | undefined;
  const maxAttempts = Number(maxAttemptsRow?.maxAttempts ?? 5);
  const delayMinutes = Math.min(30, Math.pow(2, Math.max(0, attempts - 1)));
  const retryAt = new Date(Date.now() + delayMinutes * 60_000).toISOString();
  const message = `${error} (محاولة ${attempts}/${maxAttempts})`;
  const structured = {
    code: String(meta.code ?? 'retry'),
    message: String(error ?? ''),
    whatsappState: meta.whatsappState ?? null,
    attempt: attempts,
    nextRetryAt: retryAt,
    meta
  };
  db.prepare(`
    UPDATE whatsapp_queue
    SET status = 'retrying',
        failed_reason = ?,
        last_error = ?,
        processed_at = NULL,
        scheduled_at = ?,
        next_attempt_at = ?,
        locked_at = NULL
    WHERE id = ?
  `).run(message, JSON.stringify(structured), retryAt, retryAt, id);
  updateMarketingLogByQueue(id, 'retrying', message);
}

export function getQueueItem(queueId: string) {
  return db.prepare(`
    SELECT id, status, recipient_phone as recipientPhone, message_type as messageType,
           attempts_count as attemptsCount, max_attempts as maxAttempts, source_module as sourceModule
    FROM whatsapp_queue
    WHERE id = ?
  `).get(queueId) as any;
}

export function markQueueFailedWithMeta(id: string, error: string, meta: Record<string, unknown> = {}) {
  const failedAt = new Date().toISOString();
  const structured = {
    code: String(meta.code ?? 'failed'),
    message: String(error ?? ''),
    whatsappState: meta.whatsappState ?? null,
    attempt: meta.attempt ?? null,
    meta
  };
  db.prepare(`
    UPDATE whatsapp_queue
    SET status = 'failed',
        failed_reason = ?,
        last_error = ?,
        processed_at = ?,
        locked_at = NULL
    WHERE id = ?
  `).run(error, JSON.stringify(structured), failedAt, id);
  updateMarketingLogByQueue(id, 'failed', error);
  db.prepare(`
    UPDATE staff_schedule_qr_deliveries
    SET status = 'missed'
    WHERE queue_id = ?
      AND status <> 'sent'
  `).run(id);
}

export function getQueueItemDetails(queueId: string) {
  return db.prepare(`SELECT * FROM whatsapp_queue WHERE id = ? LIMIT 1`).get(queueId) as any;
}

export function cancelQueueRow(queueId: string) {
  const cancelledAt = new Date().toISOString();
  const reason = 'تم الإلغاء يدويًا';
  db.prepare(`
    UPDATE whatsapp_queue
    SET status = 'cancelled',
        failed_reason = ?,
        last_error = ?,
        processed_at = ?,
        locked_at = NULL
    WHERE id = ?
  `).run(reason, reason, cancelledAt, queueId);
  updateMarketingLogByQueue(queueId, 'cancelled', reason);
  db.prepare(`
    UPDATE staff_schedule_qr_deliveries
    SET status = 'missed'
    WHERE queue_id = ?
      AND status <> 'sent'
  `).run(queueId);
}

export function retryQueueRow(queueId: string, immediate = true) {
  const retryAt = immediate ? new Date().toISOString() : null;
  db.prepare(`
    UPDATE whatsapp_queue
    SET status = ?,
        last_error = NULL,
        failed_reason = NULL,
        processed_at = NULL,
        locked_at = NULL,
        sent_at = NULL,
        scheduled_at = COALESCE(?, queued_at),
        next_attempt_at = ?,
        attempts_count = 0
    WHERE id = ?
  `).run(immediate ? 'pending' : 'scheduled', retryAt, retryAt, queueId);
}

export function updateQueueSchedule(queueId: string, scheduledAt: string, status: QueueLifecycleStatus) {
  db.prepare(`
    UPDATE whatsapp_queue
    SET scheduled_at = ?,
        next_attempt_at = CASE WHEN ? IN ('pending','retrying') THEN ? ELSE next_attempt_at END,
        status = ?
    WHERE id = ?
  `).run(scheduledAt, status, scheduledAt, status, queueId);
}

export function getQueueOverview() {
  const stats = db.prepare(`SELECT status, COUNT(*) as count FROM whatsapp_queue GROUP BY status`).all() as Array<{ status: string; count: number }>;
  const pending = db.prepare(`
    SELECT id,
           recipient_name as recipientName,
           recipient_phone as recipientPhone,
           message_type as messageType,
           queued_at as queuedAt,
           COALESCE(scheduled_at, next_attempt_at, queued_at) as scheduledAt,
           status,
           attempts_count as attemptsCount,
           sent_at as processedAt,
           COALESCE(failed_reason, last_error) as lastError
    FROM whatsapp_queue
    ORDER BY COALESCE(scheduled_at, queued_at) ASC
    LIMIT 100
  `).all();
  const mapped = Object.fromEntries(stats.map((row) => [row.status, Number(row.count || 0)]));
  return {
    stats,
    pending,
    pendingCount: (mapped.pending ?? 0) + (mapped.scheduled ?? 0) + (mapped.retrying ?? 0),
    processingCount: mapped.sending ?? 0,
    sentCount: mapped.sent ?? 0,
    failedCount: mapped.failed ?? 0
  };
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
    return `رفض واتساب الرقم ${digits}. السبب الأغلب: الرقم غير مسجل على واتساب أو أن معرف الدردشة لم يتم حله بشكل صحيح.`;
  }
  return `${raw}${/No LID for user/i.test(raw) ? ' جرّب تحديث مكتبة whatsapp-web.js وإعادة مسح QR.' : ''}`;
}

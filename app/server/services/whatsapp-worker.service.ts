import { EmployeeScheduleService } from './employee-schedule.service.js';
import { WhatsAppService } from './whatsapp.service.js';
import {
  claimDueQueueRows,
  enforceSendingTimeouts,
  getQueueItemDetails,
  mapSendError,
  markQueueFailed,
  markQueueInvalid,
  markQueueRetry,
  markQueueRetryWithMeta,
  markQueueFailedWithMeta,
  markQueueSent,
  queueLifecycleLog
} from './whatsapp/store.js';
import { normalizePhone } from './whatsapp/shared.js';
import { logRuntimeServiceError } from './runtime-service-monitor.js';

export class WhatsAppWorkerService {
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    private readonly whatsAppService: WhatsAppService,
    private readonly employeeScheduleService: EmployeeScheduleService
  ) {}

  start() {
    if (this.timer) return;
    void this.runCycle().catch((error) => {
      logRuntimeServiceError({
        service: 'WhatsApp Worker',
        criticality: 'background',
        severity: 'warning',
        error,
        recoverable: true,
        retryStrategy: 'interval retry',
        message: 'Initial worker cycle failed.'
      });
    });
    this.timer = setInterval(() => {
      void this.runCycle().catch((error) => {
        logRuntimeServiceError({
          service: 'WhatsApp Worker',
          criticality: 'background',
          severity: 'warning',
          error,
          recoverable: true,
          retryStrategy: 'interval retry',
          message: 'Worker cycle failed.'
        });
      });
    }, 15_000);
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  async runCycle(limit = 10) {
    if (this.running) return { processed: 0, results: [] as Array<{ queueId: string; ok: boolean; error?: string; status?: string }> };
    this.running = true;
    try {
      // watchdog: recover any stuck sending rows older than 90s
      try {
        enforceSendingTimeouts(90);
      } catch (e) {
        // ignore watchdog errors
      }

      // if runtime is recovering or unhealthy, skip processing to avoid racing
      try {
        const health = await this.whatsAppService.getHealth().catch(() => 'unavailable');
        if (health === 'dead_frame' || health === 'unavailable') {
          try {
            void this.whatsAppService.requestRecovery('health_check');
          } catch {}
          return { processed: 0, results: [] };
        }
        if (health === 'recovering') {
          return { processed: 0, results: [] };
        }
      } catch {}

      const rows = claimDueQueueRows(limit);
      const results: Array<{ queueId: string; ok: boolean; error?: string; status?: string }> = [];

      for (const row of rows) {
        const normalizedPhone = normalizePhone(row.recipient_phone);
        const current = getQueueItemDetails(row.id);
        const attemptNo = Math.max(1, Number(current?.attempts_count ?? row.attempts_count ?? 1));

        queueLifecycleLog({
          queueId: row.id,
          entityType: row.entity_type,
          entityId: row.entity_id ?? null,
          recipientName: row.recipient_name ?? null,
          recipientPhone: row.recipient_phone,
          messageType: row.message_type,
          messageBody: row.message_body,
          actorUserId: row.actor_user_id,
          status: 'sending',
          attemptNo,
          sourceModule: row.source_module ?? row.entity_type
        });
        this.employeeScheduleService.markDeliveryStatusByQueue(row.id, 'sending');

        if (!normalizedPhone) {
          const error = 'رقم واتساب غير صالح';
          markQueueInvalid(row.id, error);
          queueLifecycleLog({
            queueId: row.id,
            entityType: row.entity_type,
            entityId: row.entity_id ?? null,
            recipientName: row.recipient_name ?? null,
            recipientPhone: row.recipient_phone,
            messageType: row.message_type,
            messageBody: row.message_body,
            actorUserId: row.actor_user_id,
            status: 'failed',
            errorMessage: error,
            attemptNo,
            sourceModule: row.source_module ?? row.entity_type
          });
          this.employeeScheduleService.markDeliveryStatusByQueue(row.id, 'missed');
          results.push({ queueId: row.id, ok: false, error, status: 'failed' });
          continue;
        }

        try {
          if (row.attachment_path) {
            await this.whatsAppService.sendMessageWithAttachmentDirect({
              phone: normalizedPhone,
              message: row.message_body,
              entityType: row.entity_type as any,
              entityId: row.entity_id ?? undefined,
              recipientName: row.recipient_name ?? null,
              actorUserId: row.actor_user_id,
              messageType: row.message_type as any,
              attachmentPath: row.attachment_path,
              attachmentCaption: row.attachment_caption ?? row.message_body,
              sourceModule: row.source_module ?? row.entity_type
            });
          } else {
            await this.whatsAppService.sendMessage({
              phone: normalizedPhone,
              message: row.message_body,
              entityType: row.entity_type as any,
              entityId: row.entity_id ?? undefined,
              recipientName: row.recipient_name ?? null,
              actorUserId: row.actor_user_id,
              messageType: row.message_type as any,
              sourceModule: row.source_module ?? row.entity_type
            });
          }
          markQueueSent(row.id);
          queueLifecycleLog({
            queueId: row.id,
            entityType: row.entity_type,
            entityId: row.entity_id ?? null,
            recipientName: row.recipient_name ?? null,
            recipientPhone: row.recipient_phone,
            messageType: row.message_type,
            messageBody: row.message_body,
            actorUserId: row.actor_user_id,
            status: 'sent',
            attemptNo,
            sourceModule: row.source_module ?? row.entity_type
          });
          this.employeeScheduleService.markDeliveryStatusByQueue(row.id, 'sent');
          results.push({ queueId: row.id, ok: true, status: 'sent' });
        } catch (error) {
          const message = mapSendError(error, normalizedPhone);
          const maxAttempts = Number(row.max_attempts ?? 5);
          const isDetached = /whatsapp_frame_detached|Attempted to use detached Frame|detached frame|Execution context was destroyed|Target closed|Session closed/i.test(String(message));

          if (isDetached) {
            // mark retry with metadata and stop processing further rows to allow safe reinit
            if (attemptNo < maxAttempts) {
              const statusInfo = await this.whatsAppService.getStatus().catch(() => ({ state: 'unknown' }));
              markQueueRetryWithMeta(row.id, message, attemptNo, { code: 'whatsapp_frame_detached', whatsappState: statusInfo, attempt: attemptNo });
              queueLifecycleLog({
                queueId: row.id,
                entityType: row.entity_type,
                entityId: row.entity_id ?? null,
                recipientName: row.recipient_name ?? null,
                recipientPhone: row.recipient_phone,
                messageType: row.message_type,
                messageBody: row.message_body,
                actorUserId: row.actor_user_id,
                status: 'retrying',
                errorMessage: message,
                attemptNo,
                sourceModule: row.source_module ?? row.entity_type
              });
              results.push({ queueId: row.id, ok: false, error: message, status: 'retrying' });
            } else {
              const statusInfo = await this.whatsAppService.getStatus().catch(() => ({ state: 'unknown' }));
              markQueueFailedWithMeta(row.id, message, { code: 'whatsapp_frame_detached', whatsappState: statusInfo, attempt: attemptNo });
              queueLifecycleLog({
                queueId: row.id,
                entityType: row.entity_type,
                entityId: row.entity_id ?? null,
                recipientName: row.recipient_name ?? null,
                recipientPhone: row.recipient_phone,
                messageType: row.message_type,
                messageBody: row.message_body,
                actorUserId: row.actor_user_id,
                status: 'failed',
                errorMessage: message,
                attemptNo,
                sourceModule: row.source_module ?? row.entity_type
              });
              this.employeeScheduleService.markDeliveryStatusByQueue(row.id, 'missed');
              results.push({ queueId: row.id, ok: false, error: message, status: 'failed' });
            }

            // ask runtime authority to recover
            try {
              void this.whatsAppService.requestRecovery('frame_detached');
            } catch {}

            // stop processing more rows in this cycle to allow client recovery
            break;
          }

          // non-detached errors: normal retry/fail flow
          if (attemptNo < maxAttempts) {
            markQueueRetry(row.id, message, attemptNo);
            queueLifecycleLog({
              queueId: row.id,
              entityType: row.entity_type,
              entityId: row.entity_id ?? null,
              recipientName: row.recipient_name ?? null,
              recipientPhone: row.recipient_phone,
              messageType: row.message_type,
              messageBody: row.message_body,
              actorUserId: row.actor_user_id,
              status: 'retrying',
              errorMessage: message,
              attemptNo,
              sourceModule: row.source_module ?? row.entity_type
            });
            results.push({ queueId: row.id, ok: false, error: message, status: 'retrying' });
          } else {
            markQueueFailed(row.id, message);
            queueLifecycleLog({
              queueId: row.id,
              entityType: row.entity_type,
              entityId: row.entity_id ?? null,
              recipientName: row.recipient_name ?? null,
              recipientPhone: row.recipient_phone,
              messageType: row.message_type,
              messageBody: row.message_body,
              actorUserId: row.actor_user_id,
              status: 'failed',
              errorMessage: message,
              attemptNo,
              sourceModule: row.source_module ?? row.entity_type
            });
            this.employeeScheduleService.markDeliveryStatusByQueue(row.id, 'missed');
            results.push({ queueId: row.id, ok: false, error: message, status: 'failed' });
          }
        }
      }

      return { processed: results.length, results };
    } finally {
      this.running = false;
    }
  }
}

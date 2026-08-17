import crypto from 'node:crypto';
import { EmployeeScheduleService, type EmployeeWorkSchedule, type WorkdayKey } from './employee-schedule.service.js';
import { StaffService } from './staff.service.js';
import { WhatsAppService } from './whatsapp.service.js';
import { describeRuntimeActorResolution } from './runtime-actor.service.js';
import { logRuntimeServiceError } from './runtime-service-monitor.js';

const DAY_KEYS: WorkdayKey[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

function pad(value: number) {
  return String(value).padStart(2, '0');
}

function toDateParts(date: Date) {
  return {
    weekday: DAY_KEYS[date.getDay()],
    isoDate: `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
  };
}

function buildLocalDateTime(base: Date, hhmm: string) {
  const [hours, minutes] = hhmm.split(':').map((value) => Number(value));
  return new Date(base.getFullYear(), base.getMonth(), base.getDate(), hours, minutes, 0, 0);
}

function addDays(base: Date, days: number) {
  const next = new Date(base);
  next.setDate(base.getDate() + days);
  return next;
}

function buildDeliveryKey(input: { staffId: string; workDate: string; shiftStartTime: string; shiftEndTime: string }) {
  return `employee_schedule_qr:${input.staffId}:${input.workDate}:${input.shiftStartTime}:${input.shiftEndTime}`.toLowerCase();
}

export class WhatsAppSchedulerService {
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    private readonly whatsAppService: WhatsAppService,
    private readonly staffService: StaffService,
    private readonly employeeScheduleService: EmployeeScheduleService
  ) {}

  start() {
    if (this.timer) return;
    void this.runDueJobs().catch((error) => {
      logRuntimeServiceError({
        service: 'WhatsApp Scheduler',
        criticality: 'background',
        severity: 'warning',
        error,
        recoverable: true,
        retryStrategy: 'interval retry',
        message: 'Initial scheduler cycle failed.',
        context: { actorResolution: describeRuntimeActorResolution('system-whatsapp-scheduler') }
      });
    });
    this.timer = setInterval(() => {
      void this.runDueJobs().catch((error) => {
        logRuntimeServiceError({
          service: 'WhatsApp Scheduler',
          criticality: 'background',
          severity: 'warning',
          error,
          recoverable: true,
          retryStrategy: 'interval retry',
          message: 'Scheduled scheduler cycle failed.',
          context: { actorResolution: describeRuntimeActorResolution('system-whatsapp-scheduler') }
        });
      });
    }, 60_000);
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  async syncUpcomingJobs(input: { staffId?: string; daysAhead?: number } = {}) {
    const schedules = input.staffId
      ? this.employeeScheduleService.listAutoQrSchedules().filter((row) => row.staffId === input.staffId)
      : this.employeeScheduleService.listAutoQrSchedules();
    const startDate = new Date();
    const results: Array<Record<string, unknown>> = [];
    let queued = 0;
    let deduped = 0;
    let skipped = 0;

    for (const schedule of schedules) {
      for (let offset = 0; offset <= Math.max(0, Math.min(14, Number(input.daysAhead ?? 7))); offset += 1) {
        const workDate = addDays(startDate, offset);
        let outcome: Record<string, unknown>;
        try {
          outcome = await this.processScheduleDay(schedule, workDate);
        } catch (error) {
          const parts = toDateParts(workDate);
          outcome = {
            staffId: schedule.staffId,
            status: 'error',
            workDate: parts.isoDate,
            error: error instanceof Error ? error.message : String(error)
          };
          logRuntimeServiceError({
            service: 'WhatsApp Scheduler',
            criticality: 'background',
            severity: 'warning',
            error,
            recoverable: true,
            retryStrategy: 'skip failed job and continue next schedule',
            message: 'Scheduled attendance QR job failed and was isolated.',
            context: {
              operation: 'processScheduleDay',
              staffId: schedule.staffId,
              staffName: schedule.staffName,
              workDate: parts.isoDate,
              shiftStartTime: schedule.shiftStartTime,
              shiftEndTime: schedule.shiftEndTime,
              whatsappPhone: schedule.whatsappPhone ?? null
            }
          });
        }
        results.push(outcome);
        if (outcome.status === 'queued') queued += 1;
        else if (outcome.status === 'deduped') deduped += 1;
        else skipped += 1;
      }
    }

    this.employeeScheduleService.markMissedDeliveries();
    return { checked: schedules.length, queued, deduped, skipped, results };
  }

  async runDueJobs() {
    if (this.running) return { checked: 0, queued: 0, skipped: 0, deduped: 0, results: [] as Array<Record<string, unknown>> };
    this.running = true;
    try {
      const status = await this.whatsAppService.getStatus();
      const result = await this.syncUpcomingJobs({ daysAhead: 7 });
      return { ...result, connected: status.connected };
    } finally {
      this.running = false;
    }
  }

  private async processScheduleDay(schedule: EmployeeWorkSchedule, date: Date) {
    const parts = toDateParts(date);
    if (!schedule.autoQrEnabled) {
      return { staffId: schedule.staffId, status: 'skip_disabled', workDate: parts.isoDate };
    }
    if (!schedule.workDays.includes(parts.weekday)) {
      return { staffId: schedule.staffId, status: 'skip_non_workday', workDate: parts.isoDate };
    }
    if (!schedule.whatsappPhone?.trim()) {
      return { staffId: schedule.staffId, status: 'skip_missing_phone', workDate: parts.isoDate };
    }

    const shiftStart = buildLocalDateTime(date, schedule.shiftStartTime);
    const shiftEnd = buildLocalDateTime(date, schedule.shiftEndTime);
    const deliveryAt = new Date(shiftStart.getTime() - schedule.sendQrMinutesBefore * 60_000);
    const deliveryKey = buildDeliveryKey({
      staffId: schedule.staffId,
      workDate: parts.isoDate,
      shiftStartTime: schedule.shiftStartTime,
      shiftEndTime: schedule.shiftEndTime
    });

    const existingDelivery = this.employeeScheduleService.findDeliveryByKey(deliveryKey);
    if (existingDelivery?.queueId) {
      return { staffId: schedule.staffId, status: 'deduped', workDate: parts.isoDate, deliveryKey, queueId: existingDelivery.queueId };
    }

    const credential = this.staffService.generateAttendanceQrPin({
      staffId: schedule.staffId,
      actorUserId: 'system-whatsapp-scheduler'
    });
    const card = this.staffService.issueAttendanceQrCard({
      staffId: schedule.staffId,
      actorUserId: 'system-whatsapp-scheduler'
    });

    const result = await this.staffService.queueScheduledAttendanceQrWhatsApp({
      cardId: card.cardId,
      actorUserId: 'system-whatsapp-scheduler',
      pin: credential.pin,
      employeeCode: credential.staffCode,
      phoneOverride: schedule.whatsappPhone,
      shiftStart: schedule.shiftStartTime,
      shiftEnd: schedule.shiftEndTime,
      workDate: parts.isoDate,
      deliveryKey,
      scheduledAt: deliveryAt.toISOString(),
      appContext: 'employee_schedule_runtime'
    });

    if (existingDelivery) {
      this.employeeScheduleService.updateDeliveryQueueId(deliveryKey, String(result.queueId || crypto.randomUUID()));
    } else {
      this.employeeScheduleService.recordDelivery({
        staffId: schedule.staffId,
        workDate: parts.isoDate,
        shiftStartTime: schedule.shiftStartTime,
        shiftEndTime: schedule.shiftEndTime,
        deliveryAt: deliveryAt.toISOString(),
        deliveryKey,
        queueId: String(result.queueId || crypto.randomUUID())
      });
    }

    return {
      staffId: schedule.staffId,
      status: result.deduped ? 'deduped' : 'queued',
      workDate: parts.isoDate,
      deliveryKey,
      queueId: result.queueId,
      deliveryAt: deliveryAt.toISOString(),
      shiftStart: shiftStart.toISOString(),
      shiftEnd: shiftEnd.toISOString()
    };
  }
}

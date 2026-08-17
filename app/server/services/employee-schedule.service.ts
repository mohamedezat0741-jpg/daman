import crypto from 'node:crypto';
import { db } from '../db/database.js';

export type WorkdayKey = 'sat' | 'sun' | 'mon' | 'tue' | 'wed' | 'thu' | 'fri';

export type EmployeeWorkSchedule = {
  staffId: string;
  staffName: string;
  whatsappPhone: string | null;
  autoQrEnabled: boolean;
  workDays: WorkdayKey[];
  shiftStartTime: string;
  shiftEndTime: string;
  sendQrMinutesBefore: number;
  updatedAt: string | null;
};

export type UpcomingQrDelivery = {
  staffId: string;
  staffName: string;
  workDate: string;
  deliveryAt: string;
  nextShiftDate: string;
  scheduledSendTime: string;
  shiftStartTime: string;
  shiftEndTime: string;
  status: string;
  queueId: string | null;
  deliveryKey: string;
};

const ALL_WORKDAYS: WorkdayKey[] = ['sat', 'sun', 'mon', 'tue', 'wed', 'thu', 'fri'];
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

function normalizeWorkdays(input: unknown): WorkdayKey[] {
  if (!Array.isArray(input)) return [];
  const values = Array.from(new Set(input.map((item) => String(item || '').trim().toLowerCase()).filter((item): item is WorkdayKey => ALL_WORKDAYS.includes(item as WorkdayKey))));
  return values;
}

function normalizeTime(value: unknown, fallback: string) {
  const raw = String(value || fallback).trim();
  if (!TIME_RE.test(raw)) throw new Error('وقت الشيفت غير صالح');
  return raw;
}

function normalizeMinutes(value: unknown, fallback = 30) {
  const minutes = Number(value ?? fallback);
  if (!Number.isFinite(minutes) || minutes < 0 || minutes > 720) throw new Error('وقت إرسال QR قبل الحضور غير صالح');
  return Math.round(minutes);
}

function normalizePhone(value: unknown) {
  const phone = String(value || '').trim();
  return phone || null;
}

export class EmployeeScheduleService {
  getByEmployee(staffId: string): EmployeeWorkSchedule {
    const row = db.prepare(`
      SELECT s.id as staffId,
             s.name as staffName,
             COALESCE(cfg.whatsapp_phone, s.phone) as whatsappPhone,
             COALESCE(cfg.auto_qr_enabled, 0) as autoQrEnabled,
             COALESCE(cfg.work_days_json, '[]') as workDaysJson,
             COALESCE(cfg.shift_start_time, '09:00') as shiftStartTime,
             COALESCE(cfg.shift_end_time, '17:00') as shiftEndTime,
             COALESCE(cfg.send_qr_minutes_before, 30) as sendQrMinutesBefore,
             cfg.updated_at as updatedAt
      FROM staff s
      LEFT JOIN staff_work_schedules cfg ON cfg.staff_id = s.id
      WHERE s.id = ?
      LIMIT 1
    `).get(String(staffId || '').trim()) as any;

    if (!row) throw new Error('الموظف غير موجود');
    let workDays = ALL_WORKDAYS.slice(0, 6);
    try {
      const parsed = JSON.parse(String(row.workDaysJson || '[]'));
      const normalized = normalizeWorkdays(parsed);
      if (normalized.length) workDays = normalized;
    } catch {
      // keep default
    }
    return {
      staffId: row.staffId,
      staffName: row.staffName,
      whatsappPhone: row.whatsappPhone ?? null,
      autoQrEnabled: Boolean(row.autoQrEnabled),
      workDays,
      shiftStartTime: row.shiftStartTime,
      shiftEndTime: row.shiftEndTime,
      sendQrMinutesBefore: Number(row.sendQrMinutesBefore || 30),
      updatedAt: row.updatedAt ?? null
    };
  }

  save(input: {
    staffId: string;
    actorUserId: string;
    workDays: WorkdayKey[];
    shiftStartTime: string;
    shiftEndTime: string;
    sendQrMinutesBefore: number;
    autoQrEnabled: boolean;
    whatsappPhone?: string | null;
  }) {
    const staffId = String(input.staffId || '').trim();
    const actorUserId = String(input.actorUserId || '').trim();
    if (!staffId) throw new Error('الموظف مطلوب');
    if (!actorUserId) throw new Error('تعذر تحديد المستخدم الحالي');
    const exists = db.prepare(`SELECT id FROM staff WHERE id = ? LIMIT 1`).get(staffId) as { id: string } | undefined;
    if (!exists) throw new Error('الموظف غير موجود');

    const workDays = normalizeWorkdays(input.workDays);
    if (!workDays.length) throw new Error('اختر يوم عمل واحدًا على الأقل');
    const shiftStartTime = normalizeTime(input.shiftStartTime, '09:00');
    const shiftEndTime = normalizeTime(input.shiftEndTime, '17:00');
    const sendQrMinutesBefore = normalizeMinutes(input.sendQrMinutesBefore, 30);
    const autoQrEnabled = Boolean(input.autoQrEnabled);
    const whatsappPhone = normalizePhone(input.whatsappPhone);
    const now = new Date().toISOString();

    db.prepare(`
      INSERT INTO staff_work_schedules (
        staff_id, work_days_json, shift_start_time, shift_end_time,
        send_qr_minutes_before, auto_qr_enabled, whatsapp_phone,
        created_at, updated_at, updated_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(staff_id) DO UPDATE SET
        work_days_json = excluded.work_days_json,
        shift_start_time = excluded.shift_start_time,
        shift_end_time = excluded.shift_end_time,
        send_qr_minutes_before = excluded.send_qr_minutes_before,
        auto_qr_enabled = excluded.auto_qr_enabled,
        whatsapp_phone = excluded.whatsapp_phone,
        updated_at = excluded.updated_at,
        updated_by = excluded.updated_by
    `).run(
      staffId,
      JSON.stringify(workDays),
      shiftStartTime,
      shiftEndTime,
      sendQrMinutesBefore,
      autoQrEnabled ? 1 : 0,
      whatsappPhone,
      now,
      now,
      actorUserId
    );

    return this.getByEmployee(staffId);
  }

  toggleAutoQr(input: { staffId: string; actorUserId: string; enabled: boolean }) {
    const schedule = this.getByEmployee(input.staffId);
    return this.save({
      ...schedule,
      actorUserId: input.actorUserId,
      autoQrEnabled: Boolean(input.enabled)
    });
  }

  listAutoQrSchedules() {
    const rows = db.prepare(`
      SELECT s.id as staffId,
             s.name as staffName,
             COALESCE(cfg.whatsapp_phone, s.phone) as whatsappPhone,
             COALESCE(cfg.auto_qr_enabled, 0) as autoQrEnabled,
             COALESCE(cfg.work_days_json, '[]') as workDaysJson,
             COALESCE(cfg.shift_start_time, '09:00') as shiftStartTime,
             COALESCE(cfg.shift_end_time, '17:00') as shiftEndTime,
             COALESCE(cfg.send_qr_minutes_before, 30) as sendQrMinutesBefore,
             cfg.updated_at as updatedAt
      FROM staff_work_schedules cfg
      JOIN staff s ON s.id = cfg.staff_id
      WHERE COALESCE(cfg.auto_qr_enabled, 0) = 1
        AND s.status = 'active'
      ORDER BY s.name ASC
    `).all() as any[];

    return rows.map((row) => {
      let workDays = ALL_WORKDAYS.slice(0, 6);
      try {
        const parsed = JSON.parse(String(row.workDaysJson || '[]'));
        const normalized = normalizeWorkdays(parsed);
        if (normalized.length) workDays = normalized;
      } catch {
        // keep default
      }
      return {
        staffId: row.staffId,
        staffName: row.staffName,
        whatsappPhone: row.whatsappPhone ?? null,
        autoQrEnabled: Boolean(row.autoQrEnabled),
        workDays,
        shiftStartTime: row.shiftStartTime,
        shiftEndTime: row.shiftEndTime,
        sendQrMinutesBefore: Number(row.sendQrMinutesBefore || 30),
        updatedAt: row.updatedAt ?? null
      } satisfies EmployeeWorkSchedule;
    });
  }

  getUpcomingDeliveries(limit = 50): UpcomingQrDelivery[] {
    this.markMissedDeliveries();
    const rows = db.prepare(`
      SELECT d.staff_id as staffId,
             s.name as staffName,
             d.work_date as workDate,
             d.delivery_at as deliveryAt,
             d.shift_start_time as shiftStartTime,
             d.shift_end_time as shiftEndTime,
             d.status,
             d.queue_id as queueId,
             d.delivery_key as deliveryKey
      FROM staff_schedule_qr_deliveries d
      JOIN staff s ON s.id = d.staff_id
      ORDER BY d.delivery_at DESC
      LIMIT ?
    `).all(Math.max(1, Math.min(200, Number(limit || 50)))) as any[];

    return rows.map((row) => ({
      staffId: row.staffId,
      staffName: row.staffName,
      workDate: row.workDate,
      deliveryAt: row.deliveryAt,
      nextShiftDate: row.workDate,
      scheduledSendTime: row.deliveryAt,
      shiftStartTime: row.shiftStartTime,
      shiftEndTime: row.shiftEndTime,
      status: row.status,
      queueId: row.queueId ?? null,
      deliveryKey: row.deliveryKey
    }));
  }

  recordDelivery(input: {
    staffId: string;
    workDate: string;
    shiftStartTime: string;
    shiftEndTime: string;
    deliveryAt: string;
    deliveryKey: string;
    queueId: string;
  }) {
    const existing = db.prepare(`SELECT id FROM staff_schedule_qr_deliveries WHERE delivery_key = ? LIMIT 1`).get(input.deliveryKey) as { id: string } | undefined;
    if (existing) return existing.id;
    const id = crypto.randomUUID();
    db.prepare(`
      INSERT INTO staff_schedule_qr_deliveries (
        id, staff_id, work_date, shift_start_time, shift_end_time,
        delivery_at, delivery_key, queue_id, status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'queued', ?)
    `).run(id, input.staffId, input.workDate, input.shiftStartTime, input.shiftEndTime, input.deliveryAt, input.deliveryKey, input.queueId, new Date().toISOString());
    return id;
  }

  updateDeliveryQueueId(deliveryKey: string, queueId: string) {
    db.prepare(`
      UPDATE staff_schedule_qr_deliveries
      SET queue_id = COALESCE(queue_id, ?)
      WHERE delivery_key = ?
    `).run(queueId, String(deliveryKey || '').trim().toLowerCase());
  }

  markDeliveryStatusByQueue(queueId: string, status: 'queued' | 'sending' | 'sent' | 'missed') {
    if (!queueId.trim()) return;
    const sentAt = status === 'sent' ? new Date().toISOString() : null;
    db.prepare(`
      UPDATE staff_schedule_qr_deliveries
      SET status = ?, sent_at = COALESCE(?, sent_at)
      WHERE queue_id = ?
    `).run(status, sentAt, queueId);
  }

  findDeliveryByKey(deliveryKey: string) {
    return db.prepare(`SELECT id, queue_id as queueId, status FROM staff_schedule_qr_deliveries WHERE delivery_key = ? LIMIT 1`).get(String(deliveryKey || '').trim().toLowerCase()) as { id: string; queueId: string | null; status: string } | undefined;
  }

  markDeliverySentByQueue(queueId: string) {
    db.prepare(`UPDATE staff_schedule_qr_deliveries SET status = 'sent', sent_at = ? WHERE queue_id = ?`).run(new Date().toISOString(), queueId);
  }

  markMissedDeliveries(now = new Date().toISOString()) {
    db.prepare(`
      UPDATE staff_schedule_qr_deliveries
      SET status = 'missed'
      WHERE status IN ('queued', 'sending', 'scheduled')
        AND delivery_at < ?
        AND queue_id IN (
          SELECT id
          FROM whatsapp_queue
          WHERE status IN ('failed', 'cancelled')
             OR (status <> 'sent' AND COALESCE(scheduled_at, queued_at) < ?)
        )
    `).run(now, now);
  }
}

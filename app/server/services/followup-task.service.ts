import crypto from 'node:crypto';
import { db, withTransaction } from '../db/database.js';
import { isValidTrackingCode } from '../../shared/tracking/tracking-code.js';
import type { AuditService } from './audit.service.js';
import type { CreateFollowupTaskInput, FollowupSuggestion, FollowupTaskRow, FollowupWhatsappDraft, ListFollowupTasksFilters, SuggestFollowupsOptions } from '../../shared/types/ipc.js';

// Phase 110: polite, reviewable Arabic message templates per task type for the WhatsApp DRAFT (text
// only — never sent). No cost/margin/profit/ledger/internal id; no aggressive wording.
const WHATSAPP_TEMPLATES: Record<string, string> = {
  repair_ready: 'جهازك أصبح جاهزًا للاستلام. يسعدنا استقبالك في أي وقت يناسبك.',
  repair_overdue: 'طلب الصيانة الخاص بك ما زال قيد المعالجة، وسنوافيك بأي مستجدات. شكرًا لتفهمك.',
  unpaid_invoice: 'نذكّرك بلطف بوجود مبلغ متبقٍ على فاتورتك. يسعدنا خدمتك لإتمام السداد في أي وقت يناسبك.',
  inactive_customer: 'اشتقنا لك! لدينا كل جديد ويسعدنا الترحيب بك في زيارتك القادمة.',
  customer_followup: 'نتواصل معك للمتابعة. نسعد بخدمتك في أي وقت.',
  collection_reminder: 'تذكير ودّي بشأن المتابعة. نشكر تعاملك معنا الكريم.',
  marketing_followup: 'لدينا عروض وكل جديد قد يهمك. نسعد بزيارتك القادمة.',
  rep_followup: 'مهمة متابعة داخلية.',
};

// Phase 106: Follow-up Tasks foundation (manual lifecycle only). This service writes ONLY the
// followup_tasks table and reads existing tables (customers/staff/repairs/sales) read-only to validate
// a target. It performs NO financial/inventory/lifecycle mutation, NO WhatsApp send/queue, and NO
// assistant/approval integration. Enum + target validation lives here (DB CHECKs mirror it).

const TASK_TYPES = ['customer_followup', 'rep_followup', 'collection_reminder', 'repair_ready', 'repair_overdue', 'unpaid_invoice', 'inactive_customer', 'marketing_followup'] as const;
const TARGET_TYPES = ['customer', 'staff', 'repair', 'sale'] as const;
const PRIORITIES = ['low', 'medium', 'high'] as const;
const STATUSES = ['open', 'in_progress', 'done', 'dismissed', 'expired'] as const;
const SOURCES = ['manual', 'assistant_draft', 'intelligence', 'repair', 'invoice', 'customer', 'rep'] as const;
const TERMINAL_STATUSES = new Set<string>(['done', 'dismissed', 'expired']);

type TargetType = typeof TARGET_TYPES[number];

// Read-only existence-check table per target_type (no foreign keys; polymorphic target_id).
const TARGET_TABLE: Record<TargetType, string> = {
  customer: 'customers',
  staff: 'staff',
  repair: 'repairs',
  sale: 'sales',
};

const SELECT_COLS =
  `id, task_type AS taskType, target_type AS targetType, target_id AS targetId, title, note, priority, status,
   due_at AS dueAt, source, source_ref_id AS sourceRefId, assigned_to AS assignedTo, created_by AS createdBy,
   created_at AS createdAt, updated_at AS updatedAt, completed_by AS completedBy, completed_at AS completedAt`;

// FollowupTaskRow / CreateFollowupTaskInput / ListFollowupTasksFilters are declared in shared/types/ipc.ts
// (single source for the typed bridge) and imported above.

export class FollowupTaskService {
  constructor(private readonly auditService: AuditService) {}

  listTasks(filters: ListFollowupTasksFilters = {}): FollowupTaskRow[] {
    const where: string[] = [];
    const params: string[] = [];
    if (filters.status) { where.push('status = ?'); params.push(filters.status); }
    if (filters.targetType) { where.push('target_type = ?'); params.push(filters.targetType); }
    if (filters.targetId) { where.push('target_id = ?'); params.push(filters.targetId); }
    if (filters.assignedTo) { where.push('assigned_to = ?'); params.push(filters.assignedTo); }
    if (filters.priority) { where.push('priority = ?'); params.push(filters.priority); }
    const sql =
      `SELECT ${SELECT_COLS} FROM followup_tasks ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
       ORDER BY (due_at IS NULL), due_at ASC, created_at DESC LIMIT 200`;
    return db.prepare(sql).all(...params) as unknown as FollowupTaskRow[];
  }

  getTask(id: string): FollowupTaskRow | null {
    const row = db.prepare(`SELECT ${SELECT_COLS} FROM followup_tasks WHERE id = ?`).get(id) as unknown as FollowupTaskRow | undefined;
    return row ?? null;
  }

  // Create a manual follow-up task. Validates enums + target existence (read-only). Writes ONLY
  // followup_tasks, then records an audit entry through the shared AuditService.
  createTask(input: CreateFollowupTaskInput, actorUserId: string): FollowupTaskRow {
    const taskType = this.assertEnum(input.taskType, TASK_TYPES, 'task_type');
    const targetType = this.assertEnum(input.targetType, TARGET_TYPES, 'target_type');
    const priority = this.assertEnum(input.priority ?? 'medium', PRIORITIES, 'priority');
    const source = this.assertEnum(input.source ?? 'manual', SOURCES, 'source');
    const title = String(input.title ?? '').trim();
    if (!title) {
      throw new Error('followup_title_required');
    }
    const targetId = input.targetId ? String(input.targetId) : null;
    if (targetId) {
      this.assertTargetExists(targetType, targetId);
    }

    const id = crypto.randomUUID();
    const createdAt = new Date().toISOString();
    return withTransaction(() => {
      db.prepare(
        `INSERT INTO followup_tasks
           (id, task_type, target_type, target_id, title, note, priority, status, due_at, source, source_ref_id, assigned_to, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?, ?, ?, ?)`,
      ).run(
        id, taskType, targetType, targetId, title, input.note ?? null, priority,
        input.dueAt ?? null, source, input.sourceRefId ?? null, input.assignedTo ?? null, actorUserId, createdAt,
      );
      this.auditService.record({
        actorUserId,
        actionType: 'followup.task.created',
        moduleKey: 'Followup',
        entityType: 'followup_task',
        entityId: id,
        metadata: { taskType, targetType, targetId, priority, source },
        createdAt,
      });
      const created = this.getTask(id);
      if (!created) {
        throw new Error('followup_task_create_failed');
      }
      return created;
    });
  }

  // Transition status. Terminal states (done/dismissed/expired) cannot be reopened in this phase.
  // Writes ONLY followup_tasks + an audit entry. No financial/lifecycle side effects.
  transitionTask(id: string, status: string, actorUserId: string): FollowupTaskRow {
    const nextStatus = this.assertEnum(status, STATUSES, 'status');
    return withTransaction(() => {
      const current = this.getTask(id);
      if (!current) {
        throw new Error('followup_task_not_found');
      }
      if (TERMINAL_STATUSES.has(current.status)) {
        throw new Error('followup_task_terminal');
      }
      const updatedAt = new Date().toISOString();
      const isTerminal = TERMINAL_STATUSES.has(nextStatus);
      db.prepare(
        `UPDATE followup_tasks SET status = ?, updated_at = ?, completed_by = ?, completed_at = ? WHERE id = ?`,
      ).run(
        nextStatus,
        updatedAt,
        isTerminal ? actorUserId : current.completedBy,
        isTerminal ? updatedAt : current.completedAt,
        id,
      );
      this.auditService.record({
        actorUserId,
        actionType: 'followup.task.transitioned',
        moduleKey: 'Followup',
        entityType: 'followup_task',
        entityId: id,
        before: { status: current.status },
        after: { status: nextStatus },
        createdAt: updatedAt,
      });
      const updated = this.getTask(id);
      if (!updated) {
        throw new Error('followup_task_not_found');
      }
      return updated;
    });
  }

  completeTask(id: string, actorUserId: string): FollowupTaskRow {
    return this.transitionTask(id, 'done', actorUserId);
  }

  private assertEnum<T extends readonly string[]>(value: string, allowed: T, field: string): T[number] {
    if (!allowed.includes(value as T[number])) {
      throw new Error(`followup_invalid_${field}`);
    }
    return value as T[number];
  }

  private assertTargetExists(targetType: TargetType, targetId: string): void {
    const table = TARGET_TABLE[targetType];
    const row = db.prepare(`SELECT 1 AS ok FROM ${table} WHERE id = ?`).get(targetId) as unknown as { ok: number } | undefined;
    if (!row) {
      throw new Error('followup_target_not_found');
    }
  }

  // Phase 108: READ-ONLY follow-up suggestions computed from signals. SELECTs only — never INSERT/
  // UPDATE/DELETE, never createTask/transitionTask/completeTask, never WhatsApp/assistant/approval.
  // Turning a suggestion into a real task is a separate, explicit user action (createTask) — never here.
  suggestFollowups(options: SuggestFollowupsOptions = {}): FollowupSuggestion[] {
    const overdueDays = Number(options.overdueRepairDays ?? 7);
    const inactiveDays = Number(options.inactiveCustomerDays ?? 60);
    const limit = Number(options.limitPerType ?? 50);
    const overdueCutoff = new Date(Date.now() - overdueDays * 86400000).toISOString();
    const out: FollowupSuggestion[] = [];

    const ready = db.prepare(
      `SELECT id, repair_no AS repairNo, device_name AS deviceName FROM repairs WHERE status = 'ready' ORDER BY created_at ASC LIMIT ?`,
    ).all(limit) as unknown as Array<{ id: string; repairNo: string; deviceName: string }>;
    for (const r of ready) {
      out.push(this.buildSuggestion('repair_ready', 'repair', r.id, 'repair', r.id,
        `صيانة جاهزة للتسليم: ${r.repairNo}`, `الجهاز: ${r.deviceName}`, 'high', 'أمر الصيانة بحالة جاهزة للتسليم'));
    }

    const overdue = db.prepare(
      `SELECT id, repair_no AS repairNo, device_name AS deviceName FROM repairs
       WHERE status IN ('received','diagnosing','repairing') AND delivered_at IS NULL AND created_at < ?
       ORDER BY created_at ASC LIMIT ?`,
    ).all(overdueCutoff, limit) as unknown as Array<{ id: string; repairNo: string; deviceName: string }>;
    for (const r of overdue) {
      out.push(this.buildSuggestion('repair_overdue', 'repair', r.id, 'repair', r.id,
        `صيانة متأخرة: ${r.repairNo}`, `الجهاز: ${r.deviceName}`, 'medium', `تجاوزت الصيانة ${overdueDays} يومًا دون تسليم`));
    }

    const unpaid = db.prepare(
      `SELECT s.id, s.invoice_no AS invoiceNo FROM sales s
       LEFT JOIN (SELECT sale_id, SUM(amount) AS paid FROM sale_payments GROUP BY sale_id) p ON p.sale_id = s.id
       WHERE s.status = 'posted' AND s.total > COALESCE(p.paid, 0)
       ORDER BY s.created_at ASC LIMIT ?`,
    ).all(limit) as unknown as Array<{ id: string; invoiceNo: string }>;
    for (const s of unpaid) {
      out.push(this.buildSuggestion('unpaid_invoice', 'sale', s.id, 'invoice', s.id,
        `فاتورة غير مكتملة السداد: ${s.invoiceNo}`, null, 'medium', 'يوجد مبلغ متبقٍ على الفاتورة'));
    }

    const inactive = db.prepare(
      `SELECT m.customer_id AS customerId, COALESCE(c.name, 'عميل') AS name, m.days_since_last_purchase AS days
       FROM customer_memory m LEFT JOIN customers c ON c.id = m.customer_id
       WHERE m.days_since_last_purchase >= ? ORDER BY m.days_since_last_purchase DESC LIMIT ?`,
    ).all(inactiveDays, limit) as unknown as Array<{ customerId: string; name: string; days: number }>;
    for (const c of inactive) {
      out.push(this.buildSuggestion('inactive_customer', 'customer', c.customerId, 'customer', c.customerId,
        `عميل غير نشط: ${c.name}`, null, 'low', `لم يشترِ العميل منذ ${c.days} يومًا`));
    }

    return out.map((s) => ({ ...s, alreadyExists: this.suggestionExists(s) }));
  }

  // Read-only dedup: is there already an open/in_progress task covering this exact signal?
  private suggestionExists(s: FollowupSuggestion): boolean {
    const row = db.prepare(
      `SELECT 1 AS ok FROM followup_tasks
       WHERE status IN ('open','in_progress') AND task_type = ? AND target_type = ?
         AND IFNULL(target_id, '') = IFNULL(?, '') AND source = ? AND IFNULL(source_ref_id, '') = IFNULL(?, '')
       LIMIT 1`,
    ).get(s.taskType, s.targetType, s.targetId, s.source, s.sourceRefId) as unknown as { ok: number } | undefined;
    return !!row;
  }

  private buildSuggestion(
    taskType: string, targetType: string, targetId: string | null, source: string, sourceRefId: string | null,
    title: string, note: string | null, priority: string, reason: string,
  ): FollowupSuggestion {
    return {
      suggestionId: `${taskType}:${source}:${sourceRefId ?? ''}`,
      taskType, targetType, targetId, title, note, priority, dueAt: null, source, sourceRefId, reason,
      alreadyExists: false,
    };
  }

  // Phase 110: prepare a DRAFT WhatsApp message for a task. READ-ONLY (SELECT only) — it resolves the
  // recipient phone + name from the target and builds reviewable text. It NEVER queues or sends, never
  // calls the WhatsApp service, and writes nothing. Manual send happens only in WhatsApp Center.
  prepareWhatsappDraft(taskId: string): FollowupWhatsappDraft {
    const task = this.getTask(taskId);
    if (!task) {
      throw new Error('followup_task_not_found');
    }
    const recipient = this.resolveRecipient(task.targetType, task.targetId);
    const trackingCode = this.resolveTrackingCode(task.targetType, task.targetId);
    const greeting = recipient.name ? `مرحبًا ${recipient.name}،` : 'مرحبًا،';
    const body = WHATSAPP_TEMPLATES[task.taskType] ?? 'نتواصل معك للمتابعة. نسعد بخدمتك في أي وقت.';
    const trackingLine = trackingCode ? `\nكود التتبّع: ${trackingCode}` : '';
    return {
      taskId: task.id,
      targetPhone: recipient.phone,
      message: `${greeting} ${body}${trackingLine}`,
      templateKey: null,
      requiresManualSend: true,
      safetyNote: 'Draft only. No message has been queued or sent. Manual send happens only in WhatsApp Center.',
    };
  }

  // Read-only recipient resolution via the task target. staff -> no customer phone in this phase.
  private resolveRecipient(targetType: string, targetId: string | null): { name: string | null; phone: string | null } {
    if (!targetId) {
      return { name: null, phone: null };
    }
    let row: { name: string | null; phone: string | null; whatsapp: string | null } | undefined;
    if (targetType === 'customer') {
      row = db.prepare('SELECT name, phone, whatsapp FROM customers WHERE id = ?').get(targetId) as unknown as { name: string | null; phone: string | null; whatsapp: string | null } | undefined;
    } else if (targetType === 'repair') {
      row = db.prepare('SELECT c.name AS name, c.phone AS phone, c.whatsapp AS whatsapp FROM repairs r JOIN customers c ON c.id = r.customer_id WHERE r.id = ?').get(targetId) as unknown as { name: string | null; phone: string | null; whatsapp: string | null } | undefined;
    } else if (targetType === 'sale') {
      row = db.prepare('SELECT c.name AS name, c.phone AS phone, c.whatsapp AS whatsapp FROM sales s JOIN customers c ON c.id = s.customer_id WHERE s.id = ?').get(targetId) as unknown as { name: string | null; phone: string | null; whatsapp: string | null } | undefined;
    } else {
      return { name: null, phone: null };
    }
    if (!row) {
      return { name: null, phone: null };
    }
    return { name: row.name ?? null, phone: (row.whatsapp ?? row.phone) ?? null };
  }

  // Read-only: include a safe tracking code line only when the linked repair/sale has a valid one.
  private resolveTrackingCode(targetType: string, targetId: string | null): string | null {
    if (!targetId || (targetType !== 'repair' && targetType !== 'sale')) {
      return null;
    }
    const table = targetType === 'repair' ? 'repairs' : 'sales';
    const row = db.prepare(`SELECT public_tracking_code AS code FROM ${table} WHERE id = ?`).get(targetId) as unknown as { code: string | null } | undefined;
    const code = row?.code ?? null;
    return code && isValidTrackingCode(code) ? code : null;
  }
}

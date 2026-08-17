import crypto from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { db } from '../db/database.js';

export type IntelligenceDecisionAction = 'allow' | 'review' | 'approval_required' | 'block';
export type SystemEventSource = 'pos' | 'cashbox' | 'service_machine' | 'ledger' | 'approval' | 'user' | 'system';

export type SystemEvent = {
  id?: string;
  type: string;
  source: SystemEventSource | string;
  actorUserId?: string | null;
  sessionId?: string | null;
  cashboxId?: string | null;
  machineId?: string | null;
  staffId?: string | null;
  entityType?: string | null;
  entityId?: string | null;
  amount?: number | null;
  occurredAt?: string;
  payload?: Record<string, unknown>;
  replay?: {
    action: string;
    payload: Record<string, unknown>;
  } | null;
};

type WindowEvent = {
  at: number;
  type: string;
  amount: number;
  actorUserId?: string | null;
  cashboxId?: string | null;
  machineId?: string | null;
  sessionId?: string | null;
  staffId?: string | null;
  entityType?: string | null;
  entityId?: string | null;
};

export type IntelligenceDecision = {
  eventId: string;
  approvalLogId?: string | null;
  action: IntelligenceDecisionAction;
  riskScore: number;
  reasons: string[];
  signals: Record<string, unknown>;
  elapsedMs: number;
};

const WINDOW_MS = 15 * 60 * 1000;
const RAPID_WINDOW_MS = 60 * 1000;
const MAX_EVENTS_PER_KEY = 240;
const FAST_PATH_TARGET_MS = 10;

function nowIso() {
  return new Date().toISOString();
}

function safeNumber(value: unknown, fallback = 0) {
  const parsed = Number(value ?? fallback);
  return Number.isFinite(parsed) ? parsed : fallback;
}


export const INTELLIGENCE_CHECKED_FLAG = '__intelligenceChecked';

export function isIntelligenceChecked(payload: unknown) {
  return Boolean(payload && typeof payload === 'object' && (payload as Record<string, unknown>)[INTELLIGENCE_CHECKED_FLAG] === true);
}

export function markIntelligenceChecked(payload: unknown) {
  if (!payload || typeof payload !== 'object') return;
  try {
    Object.defineProperty(payload, INTELLIGENCE_CHECKED_FLAG, { value: true, enumerable: false, configurable: true });
  } catch {
    (payload as Record<string, unknown>)[INTELLIGENCE_CHECKED_FLAG] = true;
  }
}

function ensureReplayLockTable() {
  db.prepare(`
    CREATE TABLE IF NOT EXISTS intelligence_replay_locks (
      log_id TEXT PRIMARY KEY,
      locked_by TEXT NOT NULL,
      locked_at TEXT NOT NULL
    )
  `).run();
}

function ensureHardeningTables() {
  ensureReplayLockTable();
  db.prepare(`
    CREATE TABLE IF NOT EXISTS intelligence_execution_locks (
      execution_key TEXT PRIMARY KEY,
      scope TEXT NOT NULL,
      entity_type TEXT NULL,
      entity_id TEXT NULL,
      log_id TEXT NULL,
      status TEXT NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'completed', 'failed')),
      locked_by TEXT NULL,
      locked_at TEXT NOT NULL,
      completed_at TEXT NULL,
      failed_at TEXT NULL,
      error_message TEXT NULL
    )
  `).run();
}

function makeExecutionKey(scope: string, parts: Array<string | null | undefined>) {
  const raw = [scope, ...parts.map((part) => String(part ?? '').trim()).filter(Boolean)].join(':');
  return crypto.createHash('sha256').update(raw).digest('hex');
}

function clampScore(score: number) {
  return Math.max(0, Math.min(100, Math.round(score)));
}

function decide(score: number): IntelligenceDecisionAction {
  if (score >= 90) return 'block';
  if (score >= 65) return 'approval_required';
  if (score >= 35) return 'review';
  return 'allow';
}

function pushWindow(map: Map<string, WindowEvent[]>, key: string | null | undefined, event: WindowEvent, cutoff: number) {
  if (!key) return [] as WindowEvent[];
  const current = (map.get(key) ?? []).filter((item) => item.at >= cutoff);
  current.push(event);
  if (current.length > MAX_EVENTS_PER_KEY) current.splice(0, current.length - MAX_EVENTS_PER_KEY);
  map.set(key, current);
  return current;
}

export class IntelligenceRuntimeService {
  private readonly byActor = new Map<string, WindowEvent[]>();
  private readonly byEntity = new Map<string, WindowEvent[]>();
  private readonly byCashbox = new Map<string, WindowEvent[]>();
  private readonly byMachine = new Map<string, WindowEvent[]>();
  private readonly bySession = new Map<string, WindowEvent[]>();

  evaluate(event: SystemEvent): IntelligenceDecision {
    const started = performance.now();
    const eventId = event.id || crypto.randomUUID();
    const occurredAt = event.occurredAt || nowIso();
    const at = Date.parse(occurredAt) || Date.now();
    const cutoff = at - WINDOW_MS;
    const amount = Math.abs(safeNumber(event.amount));
    const entityKey = event.entityType && event.entityId ? `${event.entityType}:${event.entityId}` : null;
    const windowEvent: WindowEvent = {
      at,
      type: event.type,
      amount,
      actorUserId: event.actorUserId ?? null,
      cashboxId: event.cashboxId ?? null,
      machineId: event.machineId ?? null,
      sessionId: event.sessionId ?? null,
      entityType: event.entityType ?? null,
      entityId: event.entityId ?? null
    };

    const actorEvents = pushWindow(this.byActor, event.actorUserId, windowEvent, cutoff);
    const entityEvents = pushWindow(this.byEntity, entityKey, windowEvent, cutoff);
    const cashboxEvents = pushWindow(this.byCashbox, event.cashboxId, windowEvent, cutoff);
    const machineEvents = pushWindow(this.byMachine, event.machineId, windowEvent, cutoff);
    const sessionEvents = pushWindow(this.bySession, event.sessionId, windowEvent, cutoff);

    const reasons: string[] = [];
    let score = 0;

    const sameActorRecent = actorEvents.length;
    const sameEntityRecent = entityEvents.length;
    const sameCashboxRecent = cashboxEvents.length;
    const sameMachineRecent = machineEvents.length;
    const sameSessionRecent = sessionEvents.length;

    if (sameActorRecent >= 20) {
      score += 25;
      reasons.push('high_actor_activity_window');
    }
    if (sameEntityRecent >= 8) {
      score += 25;
      reasons.push('repeated_entity_activity_window');
    }
    if (amount >= 5000) {
      score += 35;
      reasons.push('high_value_event');
    } else if (amount >= 1000) {
      score += 15;
      reasons.push('medium_value_event');
    }

    const actorCashboxMachine = actorEvents.filter((item) => item.cashboxId && item.machineId).length;
    if (actorCashboxMachine >= 3) {
      score += 20;
      reasons.push('actor_cross_system_correlation');
    }

    const smallAdjustments = actorEvents.filter((item) => item.amount > 0 && item.amount < 100 && /adjust|reconcile|difference|transfer/i.test(item.type)).length;
    if (smallAdjustments >= 5) {
      score += 35;
      reasons.push('possible_split_small_adjustments');
    }

    const hasReconcileThenTransfer = actorEvents.some((item) => /reconcile/i.test(item.type)) && actorEvents.some((item) => /transfer/i.test(item.type));
    if (hasReconcileThenTransfer) {
      score += 30;
      reasons.push('reconciliation_followed_by_transfer_same_actor');
    }

    const rapidCutoff = at - RAPID_WINDOW_MS;
    const rapidActorFinancialEvents = actorEvents.filter((item) => item.at >= rapidCutoff && /(reconcile|transfer|cashbox|drawer|expense|wallet|settle)/i.test(item.type)).length;
    if (rapidActorFinancialEvents >= 4) {
      score += 25;
      reasons.push('rapid_financial_operation_burst');
    }

    const repeatedSameEntityAmounts = entityEvents.filter((item) => Math.abs(item.amount - amount) < 0.01 && item.amount > 0).length;
    if (repeatedSameEntityAmounts >= 3) {
      score += 20;
      reasons.push('repeated_same_entity_amount_pattern');
    }

    if (/override|manual|force/i.test(event.type)) {
      score += 20;
      reasons.push('manual_or_override_event');
    }

    if (/cashbox|drawer/i.test(event.type) && sameCashboxRecent >= 12) {
      score += 15;
      reasons.push('cashbox_hot_window');
    }

    if (/machine/i.test(event.type) && sameMachineRecent >= 8) {
      score += 15;
      reasons.push('machine_hot_window');
    }

    if (/machine.reconciliation.pre_execute/i.test(event.type)) {
      const differenceAmount = Math.abs(safeNumber(event.payload?.differenceAmount, amount));
      const recentDifferenceCount = safeNumber(event.payload?.recentDifferenceCount);
      const applyToSystem = event.payload?.applyToSystem === true;
      if (differenceAmount >= 0.01) {
        score += 20;
        reasons.push('machine_reconciliation_difference');
      }
      if (recentDifferenceCount >= 1) {
        score += 30;
        reasons.push('repeated_machine_reconciliation_difference_24h');
      }
      if (applyToSystem) {
        score += 35;
        reasons.push('machine_reconciliation_direct_apply_requested');
      }
    }

    let persistentRecentActorCount = 0;
    if (event.actorUserId && /(reconcile|transfer|cashbox|drawer|expense|wallet|settle|approval|replay)/i.test(event.type)) {
      try {
        persistentRecentActorCount = Number((db.prepare(`
          SELECT COUNT(*) as count
          FROM intelligence_logs
          WHERE actor_user_id = ?
            AND datetime(created_at) >= datetime(?, '-24 hours')
        `).get(event.actorUserId, occurredAt) as { count?: number } | undefined)?.count ?? 0);
        if (persistentRecentActorCount >= 25) {
          score += 20;
          reasons.push('persistent_actor_financial_activity_24h');
        }
      } catch {
        persistentRecentActorCount = 0;
      }
    }

    const elapsedMs = Math.round((performance.now() - started) * 1000) / 1000;
    if (elapsedMs > FAST_PATH_TARGET_MS) {
      reasons.push('intelligence_fast_path_budget_exceeded');
    }

    const riskScore = clampScore(score);
    return {
      eventId,
      action: decide(riskScore),
      riskScore,
      reasons,
      signals: {
        windowMs: WINDOW_MS,
        sameActorRecent,
        sameEntityRecent,
        sameCashboxRecent,
        sameMachineRecent,
        sameSessionRecent,
        actorCashboxMachine,
        smallAdjustments,
        hasReconcileThenTransfer,
        rapidActorFinancialEvents,
        repeatedSameEntityAmounts,
        persistentRecentActorCount,
        fastPathTargetMs: FAST_PATH_TARGET_MS
      },
      elapsedMs,
      approvalLogId: null
    };
  }

  emit(event: SystemEvent): IntelligenceDecision {
    const occurredAt = event.occurredAt || nowIso();
    const normalized = { ...event, occurredAt };
    const decision = this.evaluate(normalized);
    if (decision.action === 'review' && normalized.payload?.forceApprovalOnReview === true) {
      decision.action = 'approval_required';
      decision.reasons = [...decision.reasons, 'review_escalated_to_approval_required'];
    }
    if (decision.action === 'block' || decision.action === 'approval_required') {
      decision.approvalLogId = this.persistEvent(normalized, decision);
    } else {
      setImmediate(() => this.persistEvent(normalized, decision));
    }
    return decision;
  }

  enforce(event: SystemEvent): IntelligenceDecision {
    if (isIntelligenceChecked(event.payload)) {
      return {
        eventId: event.id || crypto.randomUUID(),
        action: 'allow',
        riskScore: 0,
        reasons: ['already_checked_at_boundary'],
        signals: { skipped: true },
        elapsedMs: 0,
        approvalLogId: null
      };
    }
    const decision = this.emit(event);
    if (decision.action === 'block' || decision.action === 'approval_required') {
      throw new IntelligenceRuntimeError({ event, decision });
    }
    markIntelligenceChecked(event.payload);
    return decision;
  }

  assertAllowed(event: SystemEvent) {
    return this.enforce(event);
  }

  persistEvent(event: SystemEvent, decision: IntelligenceDecision) {
    const id = crypto.randomUUID();
    const approvalStatus = decision.action === 'block' || decision.action === 'approval_required' ? 'pending' : 'not_required';
    db.prepare(`
      INSERT INTO intelligence_logs (
        id, event_id, event_type, source, actor_user_id, session_id, cashbox_id, machine_id, staff_id,
        entity_type, entity_id, amount, risk_score, decision, reasons_json, signals_json,
        payload_json, replay_payload_json, approval_status, approval_requested_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      decision.eventId,
      event.type,
      String(event.source),
      event.actorUserId ?? null,
      event.sessionId ?? null,
      event.cashboxId ?? null,
      event.machineId ?? null,
      event.staffId ?? null,
      event.entityType ?? null,
      event.entityId ?? null,
      event.amount ?? null,
      decision.riskScore,
      decision.action,
      JSON.stringify(decision.reasons),
      JSON.stringify(decision.signals),
      JSON.stringify(event.payload ?? {}),
      event.replay ? JSON.stringify(event.replay) : null,
      approvalStatus,
      approvalStatus === 'pending' ? nowIso() : null,
      event.occurredAt || nowIso()
    );
    return id;
  }

  listLogs(input: { limit?: number; decision?: IntelligenceDecisionAction | 'all'; approvalStatus?: string; actorUserId?: string } = {}) {
    const where: string[] = ['1 = 1'];
    const params: Array<string | number> = [];
    if (input.decision && input.decision !== 'all') {
      where.push('decision = ?');
      params.push(input.decision);
    }
    if (input.approvalStatus) {
      where.push('approval_status = ?');
      params.push(input.approvalStatus);
    }
    if (input.actorUserId) {
      where.push('actor_user_id = ?');
      params.push(input.actorUserId);
    }
    const limit = Math.min(Math.max(Number(input.limit ?? 120), 1), 500);
    params.push(limit);
    return db.prepare(`
      SELECT id, event_id as eventId, event_type as eventType, source,
             actor_user_id as actorUserId, session_id as sessionId, cashbox_id as cashboxId,
             machine_id as machineId, entity_type as entityType, entity_id as entityId,
             amount, risk_score as riskScore, decision, reasons_json as reasonsJson,
             signals_json as signalsJson, payload_json as payloadJson, replay_payload_json as replayPayloadJson,
             approval_status as approvalStatus, approval_requested_at as approvalRequestedAt,
             approval_resolved_at as approvalResolvedAt, approval_resolved_by as approvalResolvedBy,
             replayed_at as replayedAt, created_at as createdAt
      FROM intelligence_logs
      WHERE ${where.join(' AND ')}
      ORDER BY created_at DESC
      LIMIT ?
    `).all(...params);
  }

  resolveApproval(input: { logId: string; actorUserId: string; approved: boolean }) {
    const log = db.prepare(`
      SELECT id, actor_user_id as actorUserId, approval_status as approvalStatus, replay_payload_json as replayPayloadJson
      FROM intelligence_logs
      WHERE id = ?
      LIMIT 1
    `).get(input.logId) as { id: string; actorUserId?: string | null; approvalStatus: string; replayPayloadJson?: string | null } | undefined;
    if (!log) throw new Error('Intelligence approval غير موجود');
    if (log.approvalStatus !== 'pending') throw new Error('هذا الطلب ليس في حالة pending');
    if (input.approved && log.actorUserId && log.actorUserId === input.actorUserId) {
      throw new Error('Strict Approval: لا يمكن لنفس المستخدم اعتماد عملية أنشأها. استخدم مستخدم رقابي مختلف.');
    }
    if (input.approved && !log.replayPayloadJson) {
      throw new Error('لا يمكن اعتماد طلب بدون Replay payload واضح');
    }
    const status = input.approved ? 'approved' : 'rejected';
    db.prepare(`
      UPDATE intelligence_logs
      SET approval_status = ?, approval_resolved_at = ?, approval_resolved_by = ?
      WHERE id = ?
    `).run(status, nowIso(), input.actorUserId, input.logId);
    return { id: input.logId, approvalStatus: status };
  }

  beginExecutionLock(input: { scope: string; entityType?: string | null; entityId?: string | null; logId?: string | null; actorUserId?: string | null; keyParts: Array<string | null | undefined> }) {
    ensureHardeningTables();
    const executionKey = makeExecutionKey(input.scope, input.keyParts);
    const now = nowIso();
    try {
      db.prepare(`
        INSERT INTO intelligence_execution_locks (execution_key, scope, entity_type, entity_id, log_id, status, locked_by, locked_at)
        VALUES (?, ?, ?, ?, ?, 'running', ?, ?)
      `).run(executionKey, input.scope, input.entityType ?? null, input.entityId ?? null, input.logId ?? null, input.actorUserId ?? null, now);
    } catch {
      const existing = db.prepare(`
        SELECT execution_key as executionKey, status, completed_at as completedAt, failed_at as failedAt
        FROM intelligence_execution_locks
        WHERE execution_key = ?
        LIMIT 1
      `).get(executionKey) as { executionKey: string; status: string; completedAt?: string | null; failedAt?: string | null } | undefined;
      if (existing?.status === 'completed') {
        throw new Error('تم منع تنفيذ مكرر: هذه العملية اكتملت بالفعل.');
      }
      if (existing?.status === 'failed') {
        db.prepare(`
          UPDATE intelligence_execution_locks
          SET status = 'running', locked_by = ?, locked_at = ?, failed_at = NULL, error_message = NULL
          WHERE execution_key = ? AND status = 'failed'
        `).run(input.actorUserId ?? null, now, executionKey);
        return { executionKey };
      }
      throw new Error('تم منع تنفيذ مكرر: يوجد تنفيذ قيد التشغيل لنفس العملية.');
    }
    return { executionKey };
  }

  completeExecutionLock(input: { executionKey: string }) {
    ensureHardeningTables();
    db.prepare(`
      UPDATE intelligence_execution_locks
      SET status = 'completed', completed_at = ?, error_message = NULL
      WHERE execution_key = ? AND status = 'running'
    `).run(nowIso(), input.executionKey);
  }

  failExecutionLock(input: { executionKey: string; error?: unknown }) {
    ensureHardeningTables();
    const message = input.error instanceof Error ? input.error.message : String(input.error ?? 'unknown error');
    db.prepare(`
      UPDATE intelligence_execution_locks
      SET status = 'failed', failed_at = ?, error_message = ?
      WHERE execution_key = ? AND status = 'running'
    `).run(nowIso(), message.slice(0, 1000), input.executionKey);
  }

  private parseApprovedReplay(input: { logId: string; expectedAction?: string }) {
    const log = db.prepare(`
      SELECT id, replay_payload_json as replayPayloadJson, approval_status as approvalStatus, replayed_at as replayedAt
      FROM intelligence_logs
      WHERE id = ?
      LIMIT 1
    `).get(input.logId) as { id: string; replayPayloadJson?: string | null; approvalStatus: string; replayedAt?: string | null } | undefined;
    if (!log) throw new Error('طلب الاعتماد غير موجود');
    if (log.approvalStatus !== 'approved' || log.replayedAt) throw new Error('طلب الاعتماد ليس approved أو تم تشغيله بالفعل');
    if (!log.replayPayloadJson) throw new Error('طلب الاعتماد لا يحتوي على replay payload');
    let replay: { action?: string; payload?: Record<string, unknown> };
    try {
      replay = JSON.parse(log.replayPayloadJson) as { action?: string; payload?: Record<string, unknown> };
    } catch {
      throw new Error('Replay payload تالف');
    }
    if (!replay || typeof replay !== 'object' || !replay.action || !replay.payload || typeof replay.payload !== 'object') {
      throw new Error('Replay payload غير صالح');
    }
    if (input.expectedAction && replay.action !== input.expectedAction) {
      throw new Error(`Replay action غير مسموح هنا: ${replay.action}`);
    }
    return { id: log.id, action: replay.action, payload: replay.payload };
  }

  validateApprovedReplay(input: { logId: string; expectedAction?: string }) {
    return this.parseApprovedReplay(input);
  }

  beginApprovedReplay(input: { logId: string; expectedAction?: string; actorUserId: string }) {
    ensureHardeningTables();
    const replay = this.parseApprovedReplay({ logId: input.logId, expectedAction: input.expectedAction });
    const execution = this.beginExecutionLock({
      scope: 'intelligence_replay',
      entityType: 'intelligence_log',
      entityId: input.logId,
      logId: input.logId,
      actorUserId: input.actorUserId,
      keyParts: [input.logId, input.expectedAction ?? replay.action]
    });
    try {
      db.prepare(`INSERT INTO intelligence_replay_locks (log_id, locked_by, locked_at) VALUES (?, ?, ?)`).run(input.logId, input.actorUserId, nowIso());
    } catch (error) {
      this.failExecutionLock({ executionKey: execution.executionKey, error });
      throw new Error('Replay قيد التشغيل بالفعل لهذا الطلب. تم منع التنفيذ المكرر.');
    }
    return { ...replay, executionKey: execution.executionKey };
  }

  releaseReplayLock(input: { logId: string; executionKey?: string; error?: unknown }) {
    ensureHardeningTables();
    if (input.executionKey) this.failExecutionLock({ executionKey: input.executionKey, error: input.error });
    db.prepare(`DELETE FROM intelligence_replay_locks WHERE log_id = ?`).run(input.logId);
  }

  markReplayed(input: { logId: string; executionKey?: string }) {
    ensureHardeningTables();
    const result = db.prepare(`UPDATE intelligence_logs SET approval_status = 'replayed', replayed_at = ? WHERE id = ? AND approval_status = 'approved' AND replayed_at IS NULL`).run(nowIso(), input.logId);
    if (result.changes < 1) throw new Error('Replay لم يتم تعليمه كمنفذ. غالبًا تم تشغيله سابقًا أو تغيرت حالته.');
    if (input.executionKey) this.completeExecutionLock({ executionKey: input.executionKey });
    db.prepare(`DELETE FROM intelligence_replay_locks WHERE log_id = ?`).run(input.logId);
    return { id: input.logId, approvalStatus: 'replayed' };
  }

}

export class IntelligenceRuntimeError extends Error {
  readonly code = 'INTELLIGENCE_ENFORCEMENT_REQUIRED';
  readonly action: IntelligenceDecisionAction;
  readonly riskScore: number;
  readonly reasons: string[];
  readonly approvalLogId?: string | null;
  readonly eventType: string;

  constructor(input: { event: SystemEvent; decision: IntelligenceDecision }) {
    const reasonText = input.decision.reasons.join(', ') || input.event.type;
    super(input.decision.action === 'block'
      ? `تم منع العملية بواسطة Intelligence Runtime: ${reasonText}`
      : `العملية تحتاج اعتماد قبل التنفيذ: ${reasonText}`);
    this.name = 'IntelligenceRuntimeError';
    this.action = input.decision.action;
    this.riskScore = input.decision.riskScore;
    this.reasons = input.decision.reasons;
    this.approvalLogId = input.decision.approvalLogId ?? null;
    this.eventType = input.event.type;
  }

  toJSON() {
    return { code: this.code, action: this.action, riskScore: this.riskScore, reasons: this.reasons, approvalLogId: this.approvalLogId, eventType: this.eventType, message: this.message };
  }
}

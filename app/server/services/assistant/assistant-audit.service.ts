import crypto from 'node:crypto';
import { db } from '../../db/database.js';
import type { AssistantActionPlan, AssistantChannel, AssistantModule, RiskLevel } from './assistant-intent-registry.js';

export interface AuditLogEntry {
  id: string;
  sessionId?: string | null;
  channel: AssistantChannel;
  inputText: string;
  normalizedText?: string | null;
  detectedIntent?: string | null;
  module?: AssistantModule | null;
  riskLevel?: RiskLevel | null;
  requiresApproval: boolean;
  decision?: string | null;
  responseText?: string | null;
  actionPlan?: AssistantActionPlan | null;
  errorMessage?: string | null;
  createdAt: string;
}

function redactSensitiveText(value: unknown) {
  return String(value ?? '')
    .replace(/https:\/\/api\.telegram\.org\/bot[^/\s]+/g, 'https://api.telegram.org/bot***')
    .replace(/(?:botToken|token|password|secret)\s*[:=]\s*['"]?[^'"\s,}]+/gi, '$1=***')
    .replace(/(?:[A-Za-z0-9_-]{4,}:)?[A-Za-z0-9_-]{28,}/g, '***')
    .slice(0, 1500);
}

function parseActionPlan(value?: string | null): AssistantActionPlan | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value) as AssistantActionPlan;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function clampLimit(limit?: number) {
  const numeric = Number(limit ?? 50);
  if (!Number.isFinite(numeric)) return 50;
  return Math.min(200, Math.max(1, Math.trunc(numeric)));
}

function mapAuditRow(row: Record<string, unknown>): AuditLogEntry {
  return {
    id: String(row.id),
    sessionId: row.sessionId === null || row.sessionId === undefined ? null : String(row.sessionId),
    channel: String(row.channel) as AssistantChannel,
    inputText: String(row.inputText ?? ''),
    normalizedText: row.normalizedText === null || row.normalizedText === undefined ? null : String(row.normalizedText),
    detectedIntent: row.detectedIntent === null || row.detectedIntent === undefined ? null : String(row.detectedIntent),
    module: row.module === null || row.module === undefined ? null : String(row.module) as AssistantModule,
    riskLevel: row.riskLevel === null || row.riskLevel === undefined ? null : String(row.riskLevel) as RiskLevel,
    requiresApproval: Boolean(row.requiresApproval),
    decision: row.decision === null || row.decision === undefined ? null : String(row.decision),
    responseText: row.responseText === null || row.responseText === undefined ? null : String(row.responseText),
    actionPlan: parseActionPlan(row.actionPlanJson as string | null),
    errorMessage: row.errorMessage === null || row.errorMessage === undefined ? null : String(row.errorMessage),
    createdAt: String(row.createdAt)
  };
}

export class AssistantAuditService {
  logRequest(data: {
    sessionId?: string | null;
    channel: AssistantChannel;
    inputText: string;
    normalizedText?: string | null;
    detectedIntent?: string | null;
    module?: AssistantModule | null;
    riskLevel?: RiskLevel | null;
    requiresApproval: boolean;
    decision?: string | null;
    responseText?: string | null;
    actionPlan?: AssistantActionPlan | null;
    errorMessage?: string | null;
  }): AuditLogEntry {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const inputText = redactSensitiveText(data.inputText);
    const responseText = data.responseText === undefined || data.responseText === null ? null : redactSensitiveText(data.responseText);

    db.prepare(`
      INSERT INTO assistant_audit_log (
        id, session_id, channel, input_text, normalized_text, detected_intent,
        module, risk_level, requires_approval, decision, response_text,
        action_plan_json, error_message, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      data.sessionId ?? null,
      data.channel,
      inputText,
      data.normalizedText ?? null,
      data.detectedIntent ?? null,
      data.module ?? null,
      data.riskLevel ?? null,
      data.requiresApproval ? 1 : 0,
      data.decision ?? null,
      responseText,
      data.actionPlan ? JSON.stringify(data.actionPlan) : null,
      data.errorMessage ? redactSensitiveText(data.errorMessage) : null,
      now
    );

    return {
      id,
      sessionId: data.sessionId ?? null,
      channel: data.channel,
      inputText,
      normalizedText: data.normalizedText ?? null,
      detectedIntent: data.detectedIntent ?? null,
      module: data.module ?? null,
      riskLevel: data.riskLevel ?? null,
      requiresApproval: data.requiresApproval,
      decision: data.decision ?? null,
      responseText,
      actionPlan: data.actionPlan ?? null,
      errorMessage: data.errorMessage ?? null,
      createdAt: now
    };
  }

  logIntentMatch(data: {
    channel: AssistantChannel;
    rawText: string;
    normalizedText: string;
    detectedIntent?: string | null;
    confidence: number;
    module?: AssistantModule | null;
  }): void {
    db.prepare(`
      INSERT INTO assistant_intent_logs (
        id, channel, raw_text, normalized_text, detected_intent,
        confidence, module, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      crypto.randomUUID(),
      data.channel,
      redactSensitiveText(data.rawText),
      data.normalizedText,
      data.detectedIntent ?? null,
      Number.isFinite(data.confidence) ? data.confidence : 0,
      data.module ?? null,
      new Date().toISOString()
    );
  }

  getAuditLog(limit = 50): AuditLogEntry[] {
    const rows = db.prepare(`
      SELECT id, session_id as sessionId, channel, input_text as inputText,
             normalized_text as normalizedText, detected_intent as detectedIntent,
             module, risk_level as riskLevel, requires_approval as requiresApproval,
             decision, response_text as responseText, action_plan_json as actionPlanJson,
             error_message as errorMessage, created_at as createdAt
      FROM assistant_audit_log
      ORDER BY created_at DESC
      LIMIT ?
    `).all(clampLimit(limit)) as Array<Record<string, unknown>>;

    return rows.map(mapAuditRow);
  }

  getSessionAuditLog(sessionId: string, limit = 50): AuditLogEntry[] {
    const rows = db.prepare(`
      SELECT id, session_id as sessionId, channel, input_text as inputText,
             normalized_text as normalizedText, detected_intent as detectedIntent,
             module, risk_level as riskLevel, requires_approval as requiresApproval,
             decision, response_text as responseText, action_plan_json as actionPlanJson,
             error_message as errorMessage, created_at as createdAt
      FROM assistant_audit_log
      WHERE session_id = ?
      ORDER BY created_at DESC
      LIMIT ?
    `).all(sessionId, clampLimit(limit)) as Array<Record<string, unknown>>;

    return rows.map(mapAuditRow);
  }
}

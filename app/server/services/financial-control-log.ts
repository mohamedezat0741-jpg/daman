import crypto from 'node:crypto';
import { db } from '../db/database.js';

export type FinancialControlActionKind = 'reversal' | 'reconciliation' | 'adjustment';
export type FinancialControlActionStatus = 'executed' | 'skipped' | 'failed';

export function recordFinancialControlAction(input: {
  actionKind: FinancialControlActionKind;
  ruleKey: string;
  targetEntityType: string;
  targetEntityId: string;
  targetRefType?: string | null;
  targetReferenceId?: string | null;
  status: FinancialControlActionStatus;
  note?: string | null;
  metadata?: unknown;
  correlationId?: string;
  createdAt: string;
  createdBy: string;
}) {
  db.prepare(`
    INSERT INTO financial_control_actions (
      id, action_kind, rule_key,
      target_entity_type, target_entity_id, target_ref_type, target_reference_id,
      status, note, metadata_json, correlation_id,
      created_at, created_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    crypto.randomUUID(),
    input.actionKind,
    input.ruleKey,
    input.targetEntityType,
    input.targetEntityId,
    input.targetRefType ?? null,
    input.targetReferenceId ?? null,
    input.status,
    input.note ?? null,
    input.metadata === undefined ? null : JSON.stringify(input.metadata),
    input.correlationId ?? null,
    input.createdAt,
    input.createdBy
  );
}

// Mobile Knowledge — Claim Conflict Detection & Resolution (MKI-16C). Backend service only.
//
// Detects contradictory facts BEFORE publishing, never after. A conflict is scoped to (resolved_device_model_id,
// field_key): two reviewable claims (pending/approved) with DIFFERENT normalized values — or a claim that differs
// from the current published fact's source claim — open a conflict that BLOCKS publishing until a human resolves
// it. Equal values (after registry normalization) are never a conflict. unmapped/non-publishable fields never
// enter the engine. Trust tier only SUGGESTS a winner — it never auto-decides. Resolution is one explicit human
// choice (choose_claim / keep_existing_fact / reject_all / defer) with confirm===true and the session actor.

import { db as singletonDb } from '../../db/database.js';
import type { SqliteHandle } from './mobile-knowledge.repository.js';
import { MobileKnowledgeRepository } from './mobile-knowledge.repository.js';
import { MobileKnowledgeAuditTrail } from './mobile-knowledge-knowledge-audit.js';
import { getPublishableFieldSpec, isPublishableField } from './mobile-knowledge-field-registry.js';
import { isConflictResolution, newConflictCorrelationId, MAX_NOTE_CHARS, type ConflictResolution } from './mobile-knowledge-review-contract.js';
import crypto from 'node:crypto';

function str(v: unknown): string | null { const s = v == null ? null : String(v).trim(); return s ? s : null; }
type Row = Record<string, unknown>;

const TIER_RANK: Record<string, number> = { T0: 0, T1: 1, T2: 2, T3: 3 };

export interface ConflictGroupView {
  conflictId: string | null; groupKey: string; deviceModelId: string; fieldKey: string; status: string;
  claims: Array<{ claimId: string; valueNormalized: string; unit: string | null; trustTier: string; matchMethod: string; regionHint: string | null; status: string }>;
  existingFact: { claimId: string; valueNormalized: string } | null;
  suggestedWinnerClaimId: string | null; suggestionReason: string | null; requiresRegionReview: boolean;
}

export class MobileKnowledgeClaimConflictService {
  private readonly db: SqliteHandle;
  private readonly audit: MobileKnowledgeAuditTrail;
  private readonly repo: MobileKnowledgeRepository;

  constructor(deps?: { db?: SqliteHandle }) {
    this.db = deps?.db ?? (singletonDb as unknown as SqliteHandle);
    this.audit = new MobileKnowledgeAuditTrail(this.db);
    this.repo = new MobileKnowledgeRepository(this.db);
  }
  private now(nowMs?: number): string { return new Date(typeof nowMs === 'number' ? nowMs : Date.now()).toISOString(); }
  private groupKey(deviceModelId: string, fieldKey: string): string { return `${deviceModelId}|${fieldKey}`; }

  private normValue(fieldKey: string, valueNormalized: string | null, valueRaw: string): string | null {
    const spec = getPublishableFieldSpec(fieldKey);
    if (!spec) return null;
    const base = str(valueNormalized) ?? valueRaw;
    const n = spec.normalize(base);
    return n ? `${n.value}${n.unit ? ` ${n.unit}` : ''}` : null;
  }

  private profileIdForModel(modelId: string): string | null { return this.repo.findProfileIdByModel(modelId); }

  // build the analytic view of a (device, field) group — pure read
  private buildGroup(deviceModelId: string, fieldKey: string): ConflictGroupView | null {
    if (!isPublishableField(fieldKey)) return null;                       // engine ignores non-publishable fields
    const rows = this.db.prepare(
      `SELECT c.id, c.field_value_raw AS valueRaw, c.field_value_normalized AS valueNormalized, c.unit,
              c.evidence_match_method AS matchMethod, c.region_hint AS regionHint, c.status, s.trust_tier AS trustTier
       FROM mk_extracted_claims c
       JOIN mk_raw_documents d ON d.id = c.raw_document_id
       JOIN mk_trusted_sources s ON s.id = d.source_id
       WHERE c.resolved_device_model_id = ? AND c.field_key = ? AND c.status IN ('pending','approved')
       ORDER BY c.created_at`
    ).all(deviceModelId, fieldKey) as Row[];
    const claims = rows.map((r) => ({
      claimId: String(r.id), valueNormalized: this.normValue(fieldKey, str(r.valueNormalized), String(r.valueRaw)) ?? String(r.valueRaw),
      unit: str(r.unit), trustTier: String(r.trustTier), matchMethod: String(r.matchMethod), regionHint: str(r.regionHint), status: String(r.status),
    }));

    // the currently published fact's SOURCE claim (its normalized value) is the existing-fact anchor
    const profileId = this.profileIdForModel(deviceModelId);
    let existingFact: { claimId: string; valueNormalized: string } | null = null;
    if (profileId) {
      const prov = this.db.prepare(`SELECT claim_id AS claimId FROM mk_fact_provenance WHERE entity_id = ? AND field_key = ? AND is_current = 1 LIMIT 1`).get(profileId, fieldKey) as Row | undefined;
      if (prov) {
        const fc = this.db.prepare(`SELECT field_value_raw AS valueRaw, field_value_normalized AS valueNormalized FROM mk_extracted_claims WHERE id = ? LIMIT 1`).get(String(prov.claimId)) as Row | undefined;
        if (fc) existingFact = { claimId: String(prov.claimId), valueNormalized: this.normValue(fieldKey, str(fc.valueNormalized), String(fc.valueRaw)) ?? String(fc.valueRaw) };
      }
    }

    // distinct normalized values across reviewable claims + the existing fact
    const distinct = new Set<string>();
    for (const c of claims) distinct.add(c.valueNormalized);
    if (existingFact) distinct.add(existingFact.valueNormalized);
    const isConflict = distinct.size > 1 && claims.length > 0;

    // region nuance: unknown region alongside a specific region is flagged for explicit review
    const regions = new Set(claims.map((c) => c.regionHint ?? '∅'));
    const requiresRegionReview = isConflict && regions.has('∅') && regions.size > 1;

    // suggestion ONLY (trust tier, then evidence exact over normalized) — never auto-applied
    let suggestedWinnerClaimId: string | null = null; let suggestionReason: string | null = null;
    if (isConflict && claims.length > 0) {
      const ranked = [...claims].sort((a, b) =>
        (TIER_RANK[a.trustTier] ?? 9) - (TIER_RANK[b.trustTier] ?? 9)
        || (a.matchMethod === 'exact' ? 0 : 1) - (b.matchMethod === 'exact' ? 0 : 1));
      suggestedWinnerClaimId = ranked[0].claimId;
      suggestionReason = `higher trust tier (${ranked[0].trustTier})${ranked[0].matchMethod === 'exact' ? ' + exact evidence' : ''} — suggestion only`;
    }

    const existing = this.db.prepare(`SELECT id, status FROM mk_claim_conflicts WHERE group_key = ? ORDER BY detected_at DESC LIMIT 1`).get(this.groupKey(deviceModelId, fieldKey)) as Row | undefined;
    return {
      conflictId: existing ? String(existing.id) : null, groupKey: this.groupKey(deviceModelId, fieldKey), deviceModelId, fieldKey,
      status: isConflict ? (existing && String(existing.status) === 'resolved' ? 'resolved' : 'open') : 'none',
      claims, existingFact, suggestedWinnerClaimId, suggestionReason, requiresRegionReview,
    };
  }

  // Detect + persist an open conflict for a claim's (device, field) group. Idempotent: one open row per group
  // (schema unique index enforces it). Stamps conflict_group_id on the involved reviewable claims.
  detectConflictForClaim(input: { claimId?: string; actorId?: string; nowMs?: number }): { ok: true; conflict: ConflictGroupView | null } {
    const claimId = str(input.claimId); const actorId = str(input.actorId);
    if (!claimId) throw new Error('claimId is required');
    const c = this.db.prepare(`SELECT resolved_device_model_id AS deviceModelId, field_key AS fieldKey, job_id AS jobId FROM mk_extracted_claims WHERE id = ? LIMIT 1`).get(claimId) as Row | undefined;
    if (!c) throw new Error('unknown claimId');
    const deviceModelId = str(c.deviceModelId); const fieldKey = String(c.fieldKey);
    if (!deviceModelId) return { ok: true, conflict: null };            // unresolved device: nothing to compare yet
    const group = this.buildGroup(deviceModelId, fieldKey);
    if (!group || group.status !== 'open') return { ok: true, conflict: group };

    const ts = this.now(input.nowMs);
    let conflictId = group.conflictId;
    const openRow = this.db.prepare(`SELECT id FROM mk_claim_conflicts WHERE group_key = ? AND status = 'open' LIMIT 1`).get(group.groupKey) as Row | undefined;
    if (!openRow) {
      conflictId = crypto.randomUUID();
      this.db.prepare(`INSERT INTO mk_claim_conflicts (id, group_key, status, detected_at) VALUES (?, ?, 'open', ?)`).run(conflictId, group.groupKey, ts);
      this.audit.record({ entityKind: 'conflict', entityId: conflictId, eventType: 'conflict_detected', actorId, details: { groupKey: group.groupKey, deviceModelId, fieldKey, claimIds: group.claims.map((x) => x.claimId), values: group.claims.map((x) => x.valueNormalized), requiresRegionReview: group.requiresRegionReview }, correlationId: String(c.jobId), atIso: ts });
    } else {
      conflictId = String(openRow.id);
    }
    // stamp conflict_group_id on involved claims so the review UI surfaces it
    for (const cl of group.claims) this.db.prepare('UPDATE mk_extracted_claims SET conflict_group_id = ? WHERE id = ?').run(group.groupKey, cl.claimId);
    return { ok: true, conflict: { ...group, conflictId, status: 'open' } };
  }

  listOpenConflicts(input?: { limit?: number }): { ok: true; conflicts: ConflictGroupView[] } {
    const limit = Math.max(1, Math.min(100, Number(input?.limit ?? 50)));
    const rows = this.db.prepare(`SELECT group_key AS groupKey FROM mk_claim_conflicts WHERE status = 'open' ORDER BY detected_at DESC LIMIT ?`).all(limit) as Row[];
    const conflicts: ConflictGroupView[] = [];
    for (const r of rows) {
      const [deviceModelId, fieldKey] = String(r.groupKey).split('|');
      const g = this.buildGroup(deviceModelId, fieldKey);
      if (g) conflicts.push(g);
    }
    return { ok: true, conflicts };
  }

  getConflictDetail(input: { conflictId?: string }): { ok: true; conflict: ConflictGroupView | null } {
    const conflictId = str(input.conflictId);
    if (!conflictId) throw new Error('conflictId is required');
    const row = this.db.prepare(`SELECT group_key AS groupKey FROM mk_claim_conflicts WHERE id = ? LIMIT 1`).get(conflictId) as Row | undefined;
    if (!row) return { ok: true, conflict: null };
    const [deviceModelId, fieldKey] = String(row.groupKey).split('|');
    return { ok: true, conflict: this.buildGroup(deviceModelId, fieldKey) };
  }

  // returns true if a (device, field) group currently has an OPEN conflict — the publish gate
  hasOpenConflict(deviceModelId: string, fieldKey: string): boolean {
    const row = this.db.prepare(`SELECT id FROM mk_claim_conflicts WHERE group_key = ? AND status = 'open' LIMIT 1`).get(this.groupKey(deviceModelId, fieldKey)) as Row | undefined;
    return !!row;
  }

  // ---- human resolution ----
  resolveClaimConflict(input: { conflictId?: string; resolution?: string; winningClaimId?: string; note?: string; confirm?: boolean; actorId?: string; nowMs?: number }): {
    ok: true; resolved: boolean; conflictId: string; resolution: string; message: string; errorCode?: string;
  } {
    const conflictId = str(input.conflictId); const actorId = str(input.actorId);
    if (!conflictId) throw new Error('conflictId is required');
    if (!actorId) throw new Error('actorId is required');
    const resolution = String(input.resolution ?? '');
    if (!isConflictResolution(resolution)) throw new Error(`invalid resolution: ${resolution}`);
    const block = (errorCode: string, message: string) => ({ ok: true as const, resolved: false, conflictId, resolution, message, errorCode });
    if (input.confirm !== true) return block('confirm_required', 'يلزم تأكيد القرار (confirm).');

    const conf = this.db.prepare(`SELECT id, group_key AS groupKey, status FROM mk_claim_conflicts WHERE id = ? LIMIT 1`).get(conflictId) as Row | undefined;
    if (!conf) throw new Error('unknown conflictId');
    if (String(conf.status) !== 'open') return block('conflict_not_open', 'التعارض ليس مفتوحًا.');
    const groupKey = String(conf.groupKey);
    const [deviceModelId, fieldKey] = groupKey.split('|');
    const group = this.buildGroup(deviceModelId, fieldKey);
    if (!group) throw new Error('conflict group unavailable');
    const correlationId = newConflictCorrelationId(conflictId);
    const ts = this.now(input.nowMs);
    const note = str(input.note)?.slice(0, MAX_NOTE_CHARS) ?? null;
    const groupClaimIds = new Set(group.claims.map((x) => x.claimId));

    // ---- defer: keep it open ----
    if (resolution === 'defer') {
      this.audit.record({ entityKind: 'conflict', entityId: conflictId, eventType: 'conflict_deferred', actorId, details: { groupKey, note }, correlationId, atIso: ts });
      return { ok: true, resolved: false, conflictId, resolution, message: 'تم تأجيل التعارض — يبقى مفتوحًا ويمنع النشر.' };
    }

    let winnerId: string | null = null;
    let rejectClaimIds: string[] = [];
    if (resolution === 'choose_claim') {
      winnerId = str(input.winningClaimId);
      if (!winnerId || !groupClaimIds.has(winnerId)) return block('winner_not_in_group', 'الادعاء الفائز غير موجود ضمن مجموعة التعارض.');
      rejectClaimIds = group.claims.filter((x) => x.claimId !== winnerId).map((x) => x.claimId);
    } else if (resolution === 'keep_existing_fact') {
      if (!group.existingFact) return block('no_existing_fact', 'لا توجد حقيقة حالية للاحتفاظ بها.');
      winnerId = group.existingFact.claimId;
      rejectClaimIds = group.claims.map((x) => x.claimId);       // all new competitors are rejected
    } else { // reject_all
      // schema requires a winning_claim_id on a resolved conflict; we anchor it to a group claim purely as the
      // FK anchor and reject EVERY claim — publishing only ever writes status='approved' claims, so nothing from
      // this group can be published. resolution_note records the true decision.
      if (group.claims.length === 0) return block('empty_group', 'لا توجد ادعاءات في المجموعة.');
      winnerId = group.claims[0].claimId;
      rejectClaimIds = group.claims.map((x) => x.claimId);
    }

    this.db.exec('BEGIN');
    try {
      for (const rid of rejectClaimIds) {
        // only reject reviewable claims; never touch an already-superseded/rejected row
        this.db.prepare(`UPDATE mk_extracted_claims SET status = 'rejected', reviewed_by = ?, reviewed_at = ?, review_note = ? WHERE id = ? AND status IN ('pending','approved')`).run(actorId, ts, `conflict_${resolution}`, rid);
      }
      this.db.prepare(`UPDATE mk_claim_conflicts SET status = 'resolved', winning_claim_id = ?, resolved_by = ?, resolved_at = ?, resolution_note = ? WHERE id = ?`)
        .run(winnerId, actorId, ts, note ?? resolution, conflictId);
      this.audit.record({ entityKind: 'conflict', entityId: conflictId, eventType: 'conflict_resolved', actorId, details: { groupKey, deviceModelId, fieldKey, resolution, winningClaimId: winnerId, rejectedClaimIds: rejectClaimIds, note }, correlationId, atIso: ts });
      this.db.exec('COMMIT');
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
    return { ok: true, resolved: true, conflictId, resolution, message: 'تم حل التعارض بشريًا.' };
  }
}

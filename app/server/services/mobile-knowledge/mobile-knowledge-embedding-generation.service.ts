// Mobile Knowledge — Controlled Governed Embedding Generation (MKI-16M-R2).
//
// A CLOSED, operator-gated WRITE service that generates real embeddings for a FIXED allowlist of GOVERNED entities
// (approved claims + the governed device_profile) and inserts them into mk_embeddings inside ONE all-or-nothing
// transaction, with append-only audit. It is NEVER wired to the renderer/IPC (no generation channel exists) — the
// embedding function is injected (a real local-Ollama caller for the operator CLI, a deterministic fake for tests).
// It refuses: an unverified model/digest/dimension, any entity outside the revalidated preview allowlist, the
// self-labeled synthetic raw document, any legacy/ungoverned value, a raw vector or model override from a caller,
// overwriting or deleting an existing embedding, and any write outside mk_embeddings + the audit trail. It creates
// NO fact and NO claim — a stored vector is only a retrieval aid; every answer still passes MKI-16L verification.

import crypto from 'node:crypto';
import type { SqliteHandle } from './mobile-knowledge.repository.js';
import { db as singletonDb } from '../../db/database.js';
import { MobileKnowledgeAuditTrail } from './mobile-knowledge-knowledge-audit.js';
import { MobileKnowledgeSemanticReadinessService, serializeVectorFloat32LE, validateVector } from './mobile-knowledge-semantic-readiness.service.js';

type Row = Record<string, unknown>;
function str(v: unknown): string | null { const s = v == null ? null : String(v).trim(); return s ? s : null; }
const sha256 = (s: string): string => crypto.createHash('sha256').update(s, 'utf8').digest('hex');
export type EmbedFn = (text: string) => Promise<number[]>;

// the approved model identity for this round — RE-verified against the live runtime by the caller and asserted here
export const R2_MODEL_ID = 'nomic-embed-text';
export const R2_MODEL_DIGEST = '0a109f422b47e3a30ba2b10eca18548e944e8a23073ee3f3e947efcf3c45e59f';
export const R2_DIMENSION = 768;
// only these governed entity kinds are in R2 scope — raw_document (the synthetic test doc) is deliberately excluded
const R2_ENTITY_KINDS = new Set(['claim', 'device_profile']);
// tokens that must NEVER appear in a governed embeddable text (defence in depth over the governed-text builder)
const FORBIDDEN_TOKENS = ['min_wattage', 'wattage', 'lightning', 'supplier', 'source_ref', 'evidence_request', '-20'];

export interface EmbeddingExecutionPreview {
  ok: true; model: string; digest: string; dimension: number;
  entities: Array<{ entityKind: string; entityId: string; textSha256: string }>;
  excludedEntities: Array<{ entityKind: string; entityId: string; reason: string }>;
  chunksPerEntity: 1; expectedRowsInserted: number; expectedDuplicates: number; expectedStale: number;
  expectedAuditEvents: string[]; destinationTable: 'mk_embeddings'; confirmRequired: true; previewFingerprint: string;
}

export class MobileKnowledgeEmbeddingGenerationService {
  private readonly db: SqliteHandle;
  private readonly embedFn: EmbedFn;
  private readonly readiness: MobileKnowledgeSemanticReadinessService;
  private readonly audit: MobileKnowledgeAuditTrail;
  constructor(deps: { db?: SqliteHandle; embedFn: EmbedFn }) {
    this.db = deps.db ?? (singletonDb as unknown as SqliteHandle);
    this.embedFn = deps.embedFn;
    this.readiness = new MobileKnowledgeSemanticReadinessService({ db: this.db });
    this.audit = new MobileKnowledgeAuditTrail(this.db);
  }

  private governedTextFor(entityKind: string, entityId: string): { normalizedText: string; textSha256: string; governanceState: string; eligible: boolean } | null {
    const t = this.readiness.previewEmbeddableText({ entityKind, entityId });
    if (!t.found || !t.text) return null;
    const x = t.text as Row;
    return { normalizedText: String(x.normalizedText), textSha256: String(x.textSha256), governanceState: String(x.governanceState), eligible: Boolean(x.embeddingEligible) };
  }
  private assertNoLeak(text: string): void {
    for (const tok of FORBIDDEN_TOKENS) if (text.includes(tok)) throw new Error(`legacy_leak_detected:${tok}`);
  }

  // ═══════════ read-only closed execution preview ═══════════
  buildExecutionPreview(): EmbeddingExecutionPreview {
    const listed = this.readiness.listEmbeddableKnowledgeEntities();
    const eligible = listed.entities.filter((e) => e.eligible);
    const inScope = eligible.filter((e) => R2_ENTITY_KINDS.has(String(e.entityKind)));
    const excluded = eligible.filter((e) => !R2_ENTITY_KINDS.has(String(e.entityKind)))
      .map((e) => ({ entityKind: String(e.entityKind), entityId: String(e.entityId), reason: (e.warnings as string[])?.includes('self_labeled_synthetic_test') ? 'self_labeled_synthetic_test_production_ineligible' : 'raw_document_excluded_from_r2' }));
    const entities = inScope.map((e) => {
      const g = this.governedTextFor(String(e.entityKind), String(e.entityId));
      return { entityKind: String(e.entityKind), entityId: String(e.entityId), textSha256: g?.textSha256 ?? '' };
    }).sort((a, b) => `${a.entityKind}:${a.entityId}`.localeCompare(`${b.entityKind}:${b.entityId}`));
    const previewFingerprint = sha256([
      R2_MODEL_ID, R2_MODEL_DIGEST, R2_DIMENSION, 'canon-1', 'chunk-1',
      ...entities.map((e) => `${e.entityKind}:${e.entityId}`).sort(),
      ...entities.map((e) => e.textSha256).sort(),
    ].join('|')).slice(0, 32);
    return {
      ok: true, model: R2_MODEL_ID, digest: R2_MODEL_DIGEST, dimension: R2_DIMENSION, entities, excludedEntities: excluded,
      chunksPerEntity: 1, expectedRowsInserted: entities.length, expectedDuplicates: 0, expectedStale: 0,
      expectedAuditEvents: ['embedding_generation_requested', 'embedding_created', 'embedding_reconciliation_completed'],
      destinationTable: 'mk_embeddings', confirmRequired: true, previewFingerprint,
    };
  }

  // ═══════════ controlled write (operator-gated; all-or-nothing) ═══════════
  async generateApprovedKnowledgeEmbeddings(input: {
    previewFingerprint?: string; approvedEntityIds?: Array<{ entityKind: string; entityId: string }>;
    model?: string; modelDigest?: string; dimension?: number; actorId?: string; confirm?: boolean; nowMs?: number;
  }): Promise<{ ok: boolean; reason?: string; inserted: number; duplicates: number; embeddingIds: string[]; correlationId: string | null; rowsForEntities: number }> {
    const fail = (reason: string) => ({ ok: false, reason, inserted: 0, duplicates: 0, embeddingIds: [] as string[], correlationId: null, rowsForEntities: 0 });
    const actorId = str(input.actorId);
    if (input.confirm !== true) return fail('confirmation_required');
    if (!actorId) return fail('actor_required');   // stamped from the operator context, never a renderer
    // model identity re-verification (values supplied by the caller from a live probe)
    if (str(input.model) !== R2_MODEL_ID || str(input.modelDigest) !== R2_MODEL_DIGEST || Number(input.dimension) !== R2_DIMENSION) {
      return fail('BLOCKED_MKI16M_R2_MODEL_IDENTITY_CHANGED');
    }
    const preview = this.buildExecutionPreview();
    if (str(input.previewFingerprint) !== preview.previewFingerprint) return fail('BLOCKED_MKI16M_R2_ELIGIBILITY_DRIFT');
    if (preview.entities.length !== 3) return fail('BLOCKED_MKI16M_R2_ELIGIBILITY_DRIFT');   // exactly 3 governed entities
    // approvedEntityIds must equal the preview allowlist exactly
    const previewKeys = new Set(preview.entities.map((e) => `${e.entityKind}:${e.entityId}`));
    const approvedKeys = new Set((input.approvedEntityIds ?? []).map((e) => `${str(e.entityKind)}:${str(e.entityId)}`));
    if (previewKeys.size !== approvedKeys.size || [...previewKeys].some((k) => !approvedKeys.has(k))) return fail('BLOCKED_MKI16M_R2_ENTITY_ALLOWLIST_MISMATCH');

    // generate + validate all vectors BEFORE opening the transaction (bounded, concurrency 1)
    const prepared: Array<{ entityKind: string; entityId: string; textSha: string; bytes: Uint8Array; embeddingId: string }> = [];
    for (const e of preview.entities) {
      const g = this.governedTextFor(e.entityKind, e.entityId);
      if (!g || !g.eligible || g.governanceState !== 'governed_current') return fail('BLOCKED_MKI16M_R2_ELIGIBILITY_DRIFT');
      this.assertNoLeak(g.normalizedText);
      const vec = await this.embedFn(g.normalizedText);
      const v = validateVector(vec, R2_DIMENSION);
      if (!v.valid) return fail(`vector_invalid:${v.reason}`);
      prepared.push({ entityKind: e.entityKind, entityId: e.entityId, textSha: g.textSha256, bytes: serializeVectorFloat32LE(vec), embeddingId: sha256([e.entityKind, e.entityId, R2_MODEL_ID, g.textSha256].join('|')).slice(0, 32) });
    }

    const ts = new Date(typeof input.nowMs === 'number' ? input.nowMs : Date.now()).toISOString();
    const correlationId = `emb-r2:${preview.previewFingerprint.slice(0, 12)}`;
    const auditBase = { model: R2_MODEL_ID, digestShort: R2_MODEL_DIGEST.slice(0, 12), dimension: R2_DIMENSION, fingerprint: preview.previewFingerprint };
    const embeddingIds: string[] = []; let inserted = 0; let duplicates = 0;

    // clean idempotency: if EVERY entity already exists as an exact duplicate, this is a true no-op — no transaction,
    // no audit noise. A differing stored row is a stale conflict and is surfaced (never silently overwritten).
    const toInsert: typeof prepared = [];
    for (const p of prepared) {
      const existing = this.db.prepare(`SELECT text_sha256 sha FROM mk_embeddings WHERE entity_kind = ? AND entity_id = ? AND model = ?`).get(p.entityKind, p.entityId, R2_MODEL_ID) as Row | undefined;
      if (existing) { if (String(existing.sha) === p.textSha) { duplicates += 1; continue; } return fail('BLOCKED_MKI16M_R2_STALE_EXISTING_ROW'); }
      toInsert.push(p);
    }
    if (toInsert.length === 0) return { ok: true, reason: 'noop_all_exact_duplicates', inserted: 0, duplicates, embeddingIds: [], correlationId, rowsForEntities: prepared.length };

    this.db.exec('BEGIN');
    try {
      this.audit.record({ entityKind: 'platform', entityId: null, eventType: 'embedding_generation_requested', actorId, details: { ...auditBase, entities: toInsert.map((p) => `${p.entityKind}:${p.entityId}`) }, correlationId, atIso: ts });
      for (const p of toInsert) {
        this.db.prepare(`INSERT INTO mk_embeddings (id, entity_kind, entity_id, model, dim, vector, text_sha256, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
          .run(p.embeddingId, p.entityKind, p.entityId, R2_MODEL_ID, R2_DIMENSION, p.bytes, p.textSha, ts);
        embeddingIds.push(p.embeddingId); inserted += 1;
        this.audit.record({ entityKind: 'platform', entityId: p.entityId, eventType: 'embedding_created', actorId, details: { ...auditBase, embeddedEntityKind: p.entityKind, embeddedEntityId: p.entityId, textSha256: p.textSha, embeddingId: p.embeddingId, result: 'inserted' }, correlationId, atIso: ts });
      }
      // reconcile: exactly one row per approved entity for this model
      let rowsForEntities = 0;
      for (const p of prepared) rowsForEntities += Number((this.db.prepare(`SELECT COUNT(*) n FROM mk_embeddings WHERE model = ? AND entity_kind = ? AND entity_id = ?`).get(R2_MODEL_ID, p.entityKind, p.entityId) as { n: number }).n);
      if (rowsForEntities !== prepared.length) throw new Error('BLOCKED_MKI16M_R2_RECONCILIATION_MISMATCH');
      this.audit.record({ entityKind: 'platform', entityId: null, eventType: 'embedding_reconciliation_completed', actorId, details: { ...auditBase, inserted, duplicates, rowsForEntities }, correlationId, atIso: ts });
      this.db.exec('COMMIT');
      return { ok: true, inserted, duplicates, embeddingIds, correlationId, rowsForEntities };
    } catch (e) {
      this.db.exec('ROLLBACK');
      return { ...fail((e as Error).message), correlationId };
    }
  }
}

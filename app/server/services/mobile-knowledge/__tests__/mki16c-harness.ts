// Shared in-memory harness for MKI-16C review/conflict/publishing tests. NOT a test file (no *.test.ts) so the
// battery never runs it standalone. Builds a minimal but faithful schema: mk_* (migration 124) over stub device
// registry tables + migration 122 accessory tables, and seeds claims with valid evidence.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import type { SqliteHandle } from '../mobile-knowledge.repository.js';
import { MobileKnowledgeClaimReviewService } from '../mobile-knowledge-claim-review.service.js';

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) { try { readFileSync(resolve(dir, 'package.json')); return dir; } catch { dir = dirname(dir); } }
  throw new Error('repo root not found');
}
const ROOT = repoRoot();
const MIG124 = readFileSync(resolve(ROOT, 'app/server/db/migrations/124_mobile_knowledge_trusted_platform.sql'), 'utf8');
const MIG122 = readFileSync(resolve(ROOT, 'app/server/db/migrations/122_mobile_device_accessory_intelligence.sql'), 'utf8');
const MIG125 = readFileSync(resolve(ROOT, 'app/server/db/migrations/125_mobile_accessory_fact_lifecycle.sql'), 'utf8');
const MIG126 = readFileSync(resolve(ROOT, 'app/server/db/migrations/126_mobile_evidence_requests.sql'), 'utf8');

export const T0 = Date.parse('2026-07-18T09:00:00.000Z');

export function freshDb(): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON;');
  // stub device registry (only the columns the code touches)
  db.exec(`
    CREATE TABLE device_brands (id TEXT PRIMARY KEY, name TEXT, normalized_name TEXT, status TEXT);
    CREATE TABLE device_families (id TEXT PRIMARY KEY, brand_id TEXT, name TEXT, normalized_name TEXT, status TEXT);
    CREATE TABLE device_models (id TEXT PRIMARY KEY, brand_id TEXT, family_id TEXT, name TEXT, normalized_name TEXT, release_year INTEGER, status TEXT);
    CREATE TABLE mobile_device_profiles (
      id TEXT PRIMARY KEY, device_model_id TEXT, battery_capacity TEXT, charging_watts TEXT, chipset TEXT,
      display_type TEXT, os TEXT, network_summary TEXT, nfc_available INTEGER, rear_camera_summary TEXT,
      front_camera_summary TEXT, water_resistance TEXT, fingerprint_type TEXT, updated_at TEXT
    );
  `);
  db.exec(MIG122);   // mobile_device_accessory_requirements + siblings (FK -> mobile_device_profiles.id)
  db.exec(MIG124);   // the mk_* trusted-platform tables
  db.exec(MIG125);   // MKI-16D: accessory-fact lifecycle columns + triggers
  db.exec(MIG126);   // MKI-16F-R3: mk_evidence_requests (references mobile_device_profiles + mk_* from 124)
  return db;
}

export function seedSourceJobDoc(db: DatabaseSync, opts?: { trustTier?: string; active?: boolean; contentText?: string; sourceName?: string; targetRef?: string }): { sourceId: string; jobId: string; documentId: string } {
  const sourceId = crypto.randomUUID(); const jobId = crypto.randomUUID(); const documentId = crypto.randomUUID();
  const iso = new Date(T0).toISOString();
  const nameNorm = `vendor_${sourceId.slice(0, 8)}`;   // unique per source so multi-source tests never collide
  const displayName = opts?.sourceName ? `${opts.sourceName} ${sourceId.slice(0, 4)}` : `Vendor ${nameNorm}`;
  db.prepare(`INSERT INTO mk_trusted_sources (id, source_name, source_name_normalized, source_kind, trust_tier, is_active, created_by, created_at, updated_at) VALUES (?, ?, ?, 'official_vendor', ?, ?, 'u1', ?, ?)`)
    .run(sourceId, displayName, nameNorm, opts?.trustTier ?? 'T0', opts?.active === false ? 0 : 1, iso, iso);
  db.prepare(`INSERT INTO mk_acquisition_jobs (id, source_id, target_kind, target_ref, mode, status, created_by, created_at, updated_at) VALUES (?, ?, 'device_model', ?, 'manual_paste', 'extracted', 'u1', ?, ?)`)
    .run(jobId, sourceId, opts?.targetRef ?? 'Galaxy A15', iso, iso);
  const content = opts?.contentText ?? 'Samsung Galaxy A15 supports a 5000 mAh battery. The model uses USB Type-C.';
  db.prepare(`INSERT INTO mk_raw_documents (id, job_id, source_id, content_text, content_sha256, char_count, region, retrieved_at, capture_mode, parser_version, normalization_version, retention_state, created_at) VALUES (?, ?, ?, ?, ?, ?, 'global', ?, 'manual_paste', 'capture-1', 'evnorm-1', 'active', ?)`)
    .run(documentId, jobId, sourceId, content, crypto.createHash('sha256').update(content).digest('hex'), content.length, iso, iso);
  return { sourceId, jobId, documentId };
}

export interface SeedClaimOpts {
  fieldKey?: string; valueRaw?: string; valueNormalized?: string | null; unit?: string | null;
  evidenceQuote?: string; startOffset?: number; endOffset?: number; matchMethod?: 'exact' | 'normalized' | 'not_found' | 'ambiguous';
  status?: string; resolvedDeviceModelId?: string | null; confidence?: number; brandHint?: string | null; modelHint?: string | null; regionHint?: string | null;
}
export function seedClaim(db: DatabaseSync, docIds: { jobId: string; documentId: string }, opts: SeedClaimOpts = {}): string {
  const id = crypto.randomUUID();
  const method = opts.matchMethod ?? 'exact';
  const decisive = method === 'exact' || method === 'normalized';
  const status = opts.status ?? (decisive ? 'pending' : 'technical_rejected');
  const quote = opts.evidenceQuote ?? 'Samsung Galaxy A15 supports a 5000 mAh battery.';
  const start = decisive ? (opts.startOffset ?? 0) : null;
  const end = decisive ? (opts.endOffset ?? quote.length) : null;
  const fp = crypto.createHash('sha256').update(`${id}|${opts.fieldKey ?? 'battery_mah'}|${crypto.randomUUID()}`).digest('hex');
  db.prepare(`INSERT INTO mk_extracted_claims (
      id, raw_document_id, job_id, claim_fingerprint, device_brand_hint, device_model_hint, region_hint,
      resolved_device_model_id, field_key, field_value_raw, field_value_normalized, unit,
      evidence_quote_raw, evidence_quote_normalized, evidence_start_offset, evidence_end_offset,
      evidence_match_method, extractor_kind, extractor_model, extractor_prompt_sha, extractor_confidence, status, technical_reject_reason, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ollama', 'qwen2.5-coder:7b', ?, ?, ?, ?, ?)`)
    .run(id, docIds.documentId, docIds.jobId, fp,
      ('brandHint' in opts ? opts.brandHint : 'Samsung') ?? null, ('modelHint' in opts ? opts.modelHint : 'Galaxy A15') ?? null, opts.regionHint ?? null,
      opts.resolvedDeviceModelId ?? null, opts.fieldKey ?? 'battery_mah', opts.valueRaw ?? '5000',
      opts.valueNormalized === undefined ? null : opts.valueNormalized, opts.unit ?? null,
      quote, quote.toLowerCase(), start, end, method, 'a'.repeat(64), opts.confidence ?? 0.95, status,
      decisive ? null : (method === 'not_found' ? 'evidence_not_found_in_document' : 'evidence_ambiguous_in_document'),
      new Date(T0).toISOString());
  return id;
}

// MKI-16C-R1: resolve a claim's device via the governed operator-confirmed path. Creates the device on the first
// claim (confirm_identity + allowCreate); for a sibling claim whose identity already exists, falls back to the
// explicit select_existing path — mirroring the real UX. Returns the resolved deviceModelId.
export function resolveDevice(db: DatabaseSync, claimId: string, brand = 'Samsung', model = 'Galaxy A15'): string {
  const svc = new MobileKnowledgeClaimReviewService({ db: db as unknown as SqliteHandle });
  const r = svc.resolveClaimDevice({ claimId, mode: 'confirm_identity', brandName: brand, modelName: model, allowCreate: true, confirm: true, actorId: 'harness', nowMs: T0 });
  if (r.resolved) return r.deviceModelId!;
  if (r.reasonCode === 'existing_match_requires_selection' && r.deviceModelId) {
    const r2 = svc.resolveClaimDevice({ claimId, mode: 'select_existing', deviceModelId: r.deviceModelId, confirm: true, actorId: 'harness', nowMs: T0 });
    return r2.deviceModelId!;
  }
  throw new Error(`harness resolveDevice failed: ${r.reasonCode}`);
}

export const jobStatus = (db: DatabaseSync, id: string): string => (db.prepare('SELECT status s FROM mk_acquisition_jobs WHERE id=?').get(id) as { s: string }).s;
export const claimStatus = (db: DatabaseSync, id: string): string => (db.prepare('SELECT status s FROM mk_extracted_claims WHERE id=?').get(id) as { s: string }).s;
export const tableCount = (db: DatabaseSync, t: string): number => (db.prepare(`SELECT COUNT(*) n FROM ${t}`).get() as { n: number }).n;
export const auditCount = (db: DatabaseSync, eventType: string): number => (db.prepare(`SELECT COUNT(*) n FROM mk_knowledge_audit_events WHERE event_type=?`).get(eventType) as { n: number }).n;

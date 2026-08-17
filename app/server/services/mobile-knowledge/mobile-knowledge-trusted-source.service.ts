// Mobile Knowledge — Trusted Source Registry (MKI-16A). Backend service only.
//
// Owns ALL writes to mk_trusted_sources. Lifecycle is create / read / update-metadata / activate / deactivate —
// there is deliberately NO delete API (and migration-124's trg_mk_sources_no_delete aborts any DELETE at the SQL
// level): sources anchor the evidence chain and are never removed. Normalized identity (name + domain) prevents
// case/whitespace duplicates. Every write records a mk_knowledge_audit_events row with the session actor.
// No network, no scraping, no products/stock/price/POS/messaging — registry metadata only.

import crypto from 'node:crypto';
import { db as singletonDb } from '../../db/database.js';
import type { SqliteHandle } from './mobile-knowledge.repository.js';
import { MobileKnowledgeAuditTrail } from './mobile-knowledge-knowledge-audit.js';

const SOURCE_KINDS = new Set(['official_vendor', 'industry_db', 'regulator', 'retailer', 'community', 'manual_expert']);
const TRUST_TIERS = new Set(['T0', 'T1', 'T2', 'T3']);

function str(v: unknown): string | null { const s = v == null ? null : String(v).trim(); return s ? s : null; }
export function normalizeSourceName(name: string): string { return String(name ?? '').trim().toLowerCase().replace(/\s+/g, ' '); }
export function normalizeBaseDomain(domain: string | null | undefined): string | null {
  let d = str(domain);
  if (!d) return null;
  d = d.toLowerCase().replace(/^[a-z]+:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '').replace(/:\d+$/, '').trim();
  return d || null;
}

export interface TrustedSourceInput {
  id?: string; sourceName?: string; sourceKind?: string; trustTier?: string; baseDomain?: string;
  licenseNote?: string; notes?: string; actorId?: string; nowMs?: number;
}
type Row = Record<string, unknown>;

const SELECT = `SELECT id, source_name AS sourceName, source_name_normalized AS sourceNameNormalized,
  source_kind AS sourceKind, trust_tier AS trustTier, base_domain AS baseDomain,
  base_domain_normalized AS baseDomainNormalized, license_note AS licenseNote, is_active AS isActive,
  notes, created_by AS createdBy, created_at AS createdAt, updated_at AS updatedAt FROM mk_trusted_sources`;

export class MobileKnowledgeTrustedSourceService {
  private readonly db: SqliteHandle;
  private readonly audit: MobileKnowledgeAuditTrail;

  constructor(deps?: { db?: SqliteHandle }) {
    this.db = deps?.db ?? (singletonDb as unknown as SqliteHandle);
    this.audit = new MobileKnowledgeAuditTrail(this.db);
  }
  private now(nowMs?: number): string { return new Date(typeof nowMs === 'number' ? nowMs : Date.now()).toISOString(); }

  createTrustedSource(input: TrustedSourceInput): { ok: true; id: string } {
    const name = str(input.sourceName);
    if (!name) throw new Error('sourceName is required');
    const kind = String(input.sourceKind ?? '');
    if (!SOURCE_KINDS.has(kind)) throw new Error(`invalid sourceKind: ${kind}`);
    const tier = String(input.trustTier ?? '');
    if (!TRUST_TIERS.has(tier)) throw new Error(`invalid trustTier: ${tier}`);
    const actorId = str(input.actorId);
    if (!actorId) throw new Error('actorId is required');
    const nameNorm = normalizeSourceName(name);
    const domain = str(input.baseDomain);
    const domainNorm = normalizeBaseDomain(domain);
    const ts = this.now(input.nowMs);
    const id = crypto.randomUUID();
    try {
      this.db.prepare(
        `INSERT INTO mk_trusted_sources (id, source_name, source_name_normalized, source_kind, trust_tier,
           base_domain, base_domain_normalized, license_note, is_active, notes, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)`
      ).run(id, name, nameNorm, kind, tier, domain, domainNorm, str(input.licenseNote), str(input.notes), actorId, ts, ts);
    } catch (e) {
      if (/UNIQUE/i.test((e as Error).message)) throw new Error('a source with the same normalized name or domain already exists');
      throw e;
    }
    this.audit.record({ entityKind: 'trusted_source', entityId: id, eventType: 'source_created', actorId, details: { name, kind, tier, domainNorm }, atIso: ts });
    return { ok: true, id };
  }

  updateTrustedSourceMetadata(input: TrustedSourceInput): { ok: true; updated: boolean } {
    const id = str(input.id);
    if (!id) throw new Error('source id is required');
    const actorId = str(input.actorId);
    if (!actorId) throw new Error('actorId is required');
    if (input.sourceKind != null && !SOURCE_KINDS.has(String(input.sourceKind))) throw new Error(`invalid sourceKind: ${input.sourceKind}`);
    if (input.trustTier != null && !TRUST_TIERS.has(String(input.trustTier))) throw new Error(`invalid trustTier: ${input.trustTier}`);
    const name = str(input.sourceName);
    const domainProvided = input.baseDomain !== undefined;
    const domain = str(input.baseDomain);
    const ts = this.now(input.nowMs);
    try {
      const res = this.db.prepare(
        `UPDATE mk_trusted_sources SET
           source_name = COALESCE(?, source_name),
           source_name_normalized = COALESCE(?, source_name_normalized),
           source_kind = COALESCE(?, source_kind),
           trust_tier = COALESCE(?, trust_tier),
           base_domain = CASE WHEN ? THEN ? ELSE base_domain END,
           base_domain_normalized = CASE WHEN ? THEN ? ELSE base_domain_normalized END,
           license_note = COALESCE(?, license_note),
           notes = COALESCE(?, notes),
           updated_at = ?
         WHERE id = ?`
      ).run(
        name, name ? normalizeSourceName(name) : null,
        input.sourceKind != null ? String(input.sourceKind) : null,
        input.trustTier != null ? String(input.trustTier) : null,
        domainProvided ? 1 : 0, domain, domainProvided ? 1 : 0, normalizeBaseDomain(domain),
        str(input.licenseNote), str(input.notes), ts, id,
      ) as { changes?: number };
      const updated = Number(res?.changes ?? 0) > 0;
      if (updated) this.audit.record({ entityKind: 'trusted_source', entityId: id, eventType: 'source_metadata_updated', actorId, details: { fields: Object.keys(input).filter((k) => k !== 'actorId' && k !== 'id' && k !== 'nowMs') }, atIso: ts });
      return { ok: true, updated };
    } catch (e) {
      if (/UNIQUE/i.test((e as Error).message)) throw new Error('a source with the same normalized name or domain already exists');
      throw e;
    }
  }

  setTrustedSourceActive(input: { id?: string; isActive?: boolean; actorId?: string; nowMs?: number }): { ok: true; updated: boolean } {
    const id = str(input.id);
    if (!id) throw new Error('source id is required');
    const actorId = str(input.actorId);
    if (!actorId) throw new Error('actorId is required');
    if (typeof input.isActive !== 'boolean') throw new Error('isActive boolean is required');
    const ts = this.now(input.nowMs);
    const res = this.db.prepare(`UPDATE mk_trusted_sources SET is_active = ?, updated_at = ? WHERE id = ?`)
      .run(input.isActive ? 1 : 0, ts, id) as { changes?: number };
    const updated = Number(res?.changes ?? 0) > 0;
    if (updated) this.audit.record({ entityKind: 'trusted_source', entityId: id, eventType: input.isActive ? 'source_activated' : 'source_deactivated', actorId, atIso: ts });
    return { ok: true, updated };
  }

  listTrustedSources(input?: { includeInactive?: boolean }): { ok: true; sources: Row[] } {
    const where = input?.includeInactive ? '' : 'WHERE is_active = 1';
    return { ok: true, sources: this.db.prepare(`${SELECT} ${where} ORDER BY trust_tier, source_name`).all() as Row[] };
  }

  getTrustedSource(id: string): { ok: true; source: Row | null } {
    const row = this.db.prepare(`${SELECT} WHERE id = ? LIMIT 1`).get(String(id ?? '')) as Row | undefined;
    return { ok: true, source: row ?? null };
  }
}

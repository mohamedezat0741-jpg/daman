// Mobile Knowledge — Accessory Fact Importer (Phase MKI-9D). Backend service only (no IPC/UI).
//
// Analyze -> preview -> approve -> persist, mirroring the existing importer pattern: analyze is READ-ONLY and
// caches an in-memory session; persistence happens ONLY on explicit approve===true inside one transaction, and
// writes ONLY the six MKI-9C accessory-intelligence tables (+ history). It NEVER writes products / inventory /
// stock / price / POS / sales / purchases / cashbox / ledger / WhatsApp / campaigns / Telegram, and NEVER the
// Compatibility Studio approval tables (compatibility_profiles / device_profile_links / product_profile_links /
// product_graph_edges) nor mobile_accessory_compatibility / product_mobile_profile_links. No network, no
// filesystem, no image download, no online lookup, no auto-anything. Strict no-guessing: every fact carries
// knowledge_status + source_kind + confidence; 'unknown'/'conflict' are valid; derived facts must cite derivedFrom;
// compatibility_scope can never be a governed approval.

import crypto from 'node:crypto';
import { db as singletonDb } from '../../db/database.js';
import type { SqliteHandle } from './mobile-knowledge.repository.js';

const KNOWLEDGE_STATUS = new Set(['verified', 'derived', 'unknown', 'needs_review', 'conflict']);
const SOURCE_KIND = new Set(['manual_seed', 'official', 'gsma', 'mobizil', 'supplier', 'technician', 'imported_csv', 'imported_json', 'saved_html', 'compatibility_studio', 'user_verified', 'other']);
const FACT_GROUP = new Set(['box_content', 'charging', 'connector', 'display', 'dimensions', 'camera', 'audio', 'sim', 'wireless', 'repair', 'accessory', 'other']);
const ITEM_TYPE = new Set(['charger', 'cable', 'case', 'screen_protector', 'earphones', 'sim_ejector', 'documentation', 'adapter', 'other']);
const INCLUDED_STATUS = new Set(['included', 'not_included', 'unknown', 'varies_by_region']);
const ACCESSORY_TYPE = new Set(['charger', 'cable', 'case', 'screen_protector', 'camera_lens_protector', 'earphones', 'power_bank', 'battery', 'display', 'charging_port', 'back_cover', 'sim_tray', 'motherboard', 'speaker', 'microphone', 'other_repair_part', 'other']);
const REQUIREMENT_KEY = new Set(['connector_type', 'charging_standard', 'min_wattage', 'wireless_standard', 'case_fit_family', 'screen_fit_family', 'lens_fit_family', 'audio_connector', 'repair_part_family', 'sim_tray_type', 'other']);
const MATCH_RULE = new Set(['exact', 'same_family', 'numeric_gte', 'numeric_lte', 'standard_compatible', 'universal', 'requires_manual_review']);
const DIMENSION_TYPE = new Set(['body_height_mm', 'body_width_mm', 'body_depth_mm', 'weight_g', 'display_size_in', 'screen_flat_curved', 'camera_module_shape', 'camera_cutout_family', 'button_layout_family', 'port_position_family', 'speaker_cutout_family', 'case_body_family', 'screen_protector_family', 'lens_protector_family', 'repair_chassis_family']);
const FACT_TYPE = new Set(['connector', 'charging', 'wireless_charging', 'audio', 'case_fit', 'screen_fit', 'lens_fit', 'repair_part_fit', 'shared_family', 'incompatibility_warning', 'other']);
// Note: 'governed_compatible' is intentionally NOT here — governed approval lives only in Compatibility Studio.
const COMPAT_SCOPE = new Set(['exact_device', 'verified_shared_family', 'universal_standard', 'candidate_only', 'incompatible', 'unknown']);
const FORBIDDEN_KEY = /product_?id|price|stock|quantity_on_hand|inventory|sale|invoice|pos|cashbox|ledger|whatsapp|campaign|telegram|send_message|auto_create_product|auto_add_to_invoice/i;

type Row = Record<string, string | number | null>;
interface ProposedRow { table: string; id: string; profileId: string; row: Row }
interface Session { sessionId: string; proposed: ProposedRow[]; errors: string[]; warnings: string[]; sourceKind: string; sourceRef: string | null; expiresAtMs: number; consumed: boolean }

export interface AnalyzeInput { sourceKind?: string; sourceRef?: string; sourceTitle?: string; actorId?: string; profiles?: unknown[]; nowMs?: number }
export interface ApproveInput { sessionId: string; actorId: string; approve: boolean; nowMs?: number }

function sid(parts: unknown[]): string {
  return crypto.createHash('sha1').update(parts.map((p) => String(p ?? '')).join('')).digest('hex').slice(0, 32);
}
function regionNorm(region: unknown): string { return String(region ?? '').trim().toLowerCase(); }
function num(v: unknown): number | null { return typeof v === 'number' && Number.isFinite(v) ? v : null; }
function str(v: unknown): string | null { const s = v == null ? null : String(v); return s && s.trim() ? s : null; }

export class MobileKnowledgeAccessoryFactImporterService {
  private static readonly TTL_MS = 15 * 60 * 1000;
  private readonly sessions = new Map<string, Session>();
  private readonly db: SqliteHandle;
  constructor(dbHandle: SqliteHandle = singletonDb as unknown as SqliteHandle) { this.db = dbHandle; }

  private clock(nowMs?: number): number { return typeof nowMs === 'number' ? nowMs : Date.now(); }
  private sweep(now: number): void { for (const [id, s] of this.sessions) if (s.consumed || now > s.expiresAtMs) this.sessions.delete(id); }
  private profileExists(id: string): boolean {
    return !!(this.db.prepare('SELECT id FROM mobile_device_profiles WHERE id = ? LIMIT 1').get(id) as { id: string } | undefined);
  }

  // READ-ONLY. Validates + normalizes + previews; writes nothing.
  analyzeAccessoryFactImportSession(input: AnalyzeInput): {
    sessionId: string; summary: Record<string, number>; preview: ProposedRow[]; warnings: string[]; errors: string[];
    proposedWrites: number; sourceSummary: { sourceKind: string; sourceRef: string | null }; safetySummary: string;
  } {
    const now = this.clock(input.nowMs);
    this.sweep(now);
    // Whole-payload forbidden-key scan (reject on any business/money/POS/messaging/auto key).
    const scan = (node: unknown): void => {
      if (Array.isArray(node)) { for (const n of node) scan(n); return; }
      if (node && typeof node === 'object') for (const k of Object.keys(node as object)) {
        if (FORBIDDEN_KEY.test(k)) throw new Error(`forbidden key in accessory-fact payload: ${k}`);
        scan((node as Record<string, unknown>)[k]);
      }
    };
    scan(input);

    const sourceKind = String(input.sourceKind ?? '');
    if (!SOURCE_KIND.has(sourceKind)) throw new Error(`invalid sourceKind: ${sourceKind}`);
    const sourceRef = str(input.sourceRef);

    const proposed: ProposedRow[] = [];
    const errors: string[] = [];
    const warnings: string[] = [];
    const profiles = Array.isArray(input.profiles) ? input.profiles : [];

    for (const pRaw of profiles) {
      const p = (pRaw ?? {}) as Record<string, unknown>;
      const profileId = String(p.mobileDeviceProfileId ?? '');
      if (!profileId) { errors.push('profile row missing mobileDeviceProfileId'); continue; }
      if (!this.profileExists(profileId)) { errors.push(`unknown mobileDeviceProfileId: ${profileId}`); continue; }

      const ck = (v: unknown, label: string): number | null => {
        const n = num(v) ?? 0;
        if (n < 0 || n > 1) { errors.push(`${label}: confidenceScore out of range (${n})`); return null; }
        return n;
      };
      const ks = (v: unknown, label: string): string | null => {
        const s = String(v ?? '');
        if (!KNOWLEDGE_STATUS.has(s)) { errors.push(`${label}: invalid knowledgeStatus '${s}'`); return null; }
        return s;
      };
      const rowSource = (r: Record<string, unknown>): string | null => { const s = String(r.sourceKind ?? sourceKind); if (!SOURCE_KIND.has(s)) { errors.push(`invalid sourceKind '${s}'`); return null; } return s; };

      for (const f of (Array.isArray(p.sourceFacts) ? p.sourceFacts : []) as Array<Record<string, unknown>>) {
        if (!FACT_GROUP.has(String(f.factGroup))) { errors.push(`sourceFact: invalid factGroup '${f.factGroup}'`); continue; }
        const status = ks(f.knowledgeStatus, 'sourceFact'); if (!status) continue;
        const sk = rowSource(f); const conf = ck(f.confidenceScore, 'sourceFact');
        const factKey = str(f.factKey); const factValue = str(f.factValue);
        if (!factKey || !factValue) { errors.push('sourceFact: factKey/factValue required'); continue; }
        if (sk === null || conf === null) continue;
        if (status === 'verified' && !str(f.sourceRef) && !sourceRef) warnings.push(`verified sourceFact '${factKey}' has no sourceRef`);
        const norm = str(f.normalizedValue);
        const id = sid(['sf', profileId, f.factGroup, factKey, norm ?? factValue, sk, str(f.sourceRef) ?? sourceRef]);
        proposed.push({ table: 'mobile_device_source_facts', id, profileId, row: {
          id, mobile_device_profile_id: profileId, fact_group: String(f.factGroup), fact_key: factKey, fact_value: factValue,
          normalized_value: norm, numeric_value: num(f.numericValue), unit: str(f.unit), source_kind: sk, source_ref: str(f.sourceRef) ?? sourceRef,
          source_url: str(f.sourceUrl), source_title: str(f.sourceTitle) ?? str(input.sourceTitle), source_date: str(f.sourceDate),
          confidence_score: conf, knowledge_status: status, conflict_group_id: str(f.conflictGroupId), verified_by: str(f.verifiedBy), last_verified_at: str(f.lastVerifiedAt), notes: str(f.notes),
        } });
      }

      for (const f of (Array.isArray(p.boxContents) ? p.boxContents : []) as Array<Record<string, unknown>>) {
        if (!ITEM_TYPE.has(String(f.itemType))) { errors.push(`boxContents: invalid itemType '${f.itemType}'`); continue; }
        if (!INCLUDED_STATUS.has(String(f.includedStatus))) { errors.push(`boxContents: invalid includedStatus '${f.includedStatus}'`); continue; }
        const status = ks(f.knowledgeStatus, 'boxContents'); if (!status) continue;
        const sk = rowSource(f); const conf = ck(f.confidenceScore, 'boxContents'); const rn = regionNorm(f.region);
        if (sk === null || conf === null) continue;
        const id = sid(['bc', profileId, f.itemType, rn]);
        proposed.push({ table: 'mobile_device_box_contents', id, profileId, row: {
          id, mobile_device_profile_id: profileId, item_type: String(f.itemType), included_status: String(f.includedStatus),
          region: str(f.region), region_norm: rn, item_spec_json: f.itemSpec != null ? JSON.stringify(f.itemSpec) : null,
          knowledge_status: status, confidence_score: conf, source_fact_id: str(f.sourceFactId), source_kind: sk, source_ref: str(f.sourceRef) ?? sourceRef,
          verified_by: str(f.verifiedBy), last_verified_at: str(f.lastVerifiedAt), notes: str(f.notes),
        } });
      }

      for (const f of (Array.isArray(p.accessoryRequirements) ? p.accessoryRequirements : []) as Array<Record<string, unknown>>) {
        if (!ACCESSORY_TYPE.has(String(f.accessoryType))) { errors.push(`requirement: invalid accessoryType '${f.accessoryType}'`); continue; }
        if (!REQUIREMENT_KEY.has(String(f.requirementKey))) { errors.push(`requirement: invalid requirementKey '${f.requirementKey}'`); continue; }
        if (!MATCH_RULE.has(String(f.matchRule))) { errors.push(`requirement: invalid matchRule '${f.matchRule}'`); continue; }
        const status = ks(f.knowledgeStatus, 'requirement'); if (!status) continue;
        const value = str(f.requirementValue); if (!value) { errors.push('requirement: requirementValue required'); continue; }
        if (status === 'derived' && f.derivedFrom == null) { errors.push(`derived requirement '${f.requirementKey}' missing derivedFrom`); continue; }
        const sk = rowSource(f); const conf = ck(f.confidenceScore, 'requirement');
        if (sk === null || conf === null) continue;
        const id = sid(['ar', profileId, f.accessoryType, f.requirementKey, value, sk]);
        proposed.push({ table: 'mobile_device_accessory_requirements', id, profileId, row: {
          id, mobile_device_profile_id: profileId, accessory_type: String(f.accessoryType), requirement_key: String(f.requirementKey), requirement_value: value,
          numeric_value: num(f.numericValue), unit: str(f.unit), match_rule: String(f.matchRule), is_required: f.isRequired === false ? 0 : 1,
          knowledge_status: status, confidence_score: conf, source_fact_id: str(f.sourceFactId), source_kind: sk, source_ref: str(f.sourceRef) ?? sourceRef,
          derived_from_json: f.derivedFrom != null ? JSON.stringify(f.derivedFrom) : null, verified_by: str(f.verifiedBy), last_verified_at: str(f.lastVerifiedAt), notes: str(f.notes),
        } });
      }

      for (const f of (Array.isArray(p.fitmentDimensions) ? p.fitmentDimensions : []) as Array<Record<string, unknown>>) {
        if (!DIMENSION_TYPE.has(String(f.dimensionType))) { errors.push(`fitment: invalid dimensionType '${f.dimensionType}'`); continue; }
        const status = ks(f.knowledgeStatus, 'fitment'); if (!status) continue;
        const vt = str(f.valueText); const vn = num(f.valueNumeric);
        if (vt == null && vn == null) { errors.push('fitment: valueText or valueNumeric required'); continue; }
        const sk = rowSource(f); const conf = ck(f.confidenceScore, 'fitment');
        if (sk === null || conf === null) continue;
        const id = sid(['fd', profileId, f.dimensionType, vt ?? vn, sk]);
        proposed.push({ table: 'mobile_device_fitment_dimensions', id, profileId, row: {
          id, mobile_device_profile_id: profileId, dimension_type: String(f.dimensionType), value_text: vt, value_numeric: vn, unit: str(f.unit),
          region_or_variant: str(f.regionOrVariant), knowledge_status: status, confidence_score: conf, source_fact_id: str(f.sourceFactId),
          source_kind: sk, source_ref: str(f.sourceRef) ?? sourceRef, verified_by: str(f.verifiedBy), last_verified_at: str(f.lastVerifiedAt), notes: str(f.notes),
        } });
      }

      for (const f of (Array.isArray(p.compatibilityFacts) ? p.compatibilityFacts : []) as Array<Record<string, unknown>>) {
        if (!FACT_TYPE.has(String(f.factType))) { errors.push(`compatFact: invalid factType '${f.factType}'`); continue; }
        const scope = String(f.compatibilityScope);
        if (scope === 'governed_compatible' || !COMPAT_SCOPE.has(scope)) { errors.push(`compatFact: invalid/forbidden compatibilityScope '${scope}'`); continue; }
        const status = ks(f.knowledgeStatus, 'compatFact'); if (!status) continue;
        const fk = str(f.factKey); const fv = str(f.factValue);
        if (!fk || !fv) { errors.push('compatFact: factKey/factValue required'); continue; }
        if (status === 'derived' && f.derivedFrom == null) { errors.push(`derived compatFact '${fk}' missing derivedFrom`); continue; }
        const target = str(f.targetMobileDeviceProfileId);
        if (target && !this.profileExists(target)) { warnings.push(`compatFact target profile ${target} not found (stored as null)`); }
        const sk = rowSource(f); const conf = ck(f.confidenceScore, 'compatFact');
        if (sk === null || conf === null) continue;
        const id = sid(['cf', profileId, f.factType, fk, fv, scope, sk]);
        proposed.push({ table: 'mobile_device_compatibility_facts', id, profileId, row: {
          id, mobile_device_profile_id: profileId, fact_type: String(f.factType), fact_key: fk, fact_value: fv,
          target_mobile_device_profile_id: target && this.profileExists(target) ? target : null, target_family_key: str(f.targetFamilyKey),
          compatibility_scope: scope, knowledge_status: status, confidence_score: conf, source_fact_id: str(f.sourceFactId), source_kind: sk,
          source_ref: str(f.sourceRef) ?? sourceRef, derived_from_json: f.derivedFrom != null ? JSON.stringify(f.derivedFrom) : null,
          verified_by: str(f.verifiedBy), last_verified_at: str(f.lastVerifiedAt), notes: str(f.notes),
        } });
      }
    }

    const sessionId = crypto.randomUUID();
    const expiresAtMs = now + MobileKnowledgeAccessoryFactImporterService.TTL_MS;
    this.sessions.set(sessionId, { sessionId, proposed, errors, warnings, sourceKind, sourceRef, expiresAtMs, consumed: false });

    const summary: Record<string, number> = {};
    for (const pr of proposed) summary[pr.table] = (summary[pr.table] ?? 0) + 1;
    summary.unknown = proposed.filter((r) => r.row.knowledge_status === 'unknown').length;
    summary.conflict = proposed.filter((r) => r.row.knowledge_status === 'conflict').length;
    return {
      sessionId, summary, preview: proposed.slice(0, 100), warnings, errors, proposedWrites: proposed.length,
      sourceSummary: { sourceKind, sourceRef }, safetySummary: 'read-only preview; writes only MKI-9C fact tables on approve; no products/stock/price/POS/messaging',
    };
  }

  // The ONLY DB-writing method. Requires an explicit approve===true + actorId. SELECT-then-insert inside one tx.
  approveAccessoryFactImportSession(input: ApproveInput): {
    ok: true; inserted: number; skipped: number; conflicts: number; historyWritten: number; byTable: Record<string, number>; conflictDetails: string[];
  } {
    if (input.approve !== true) throw new Error('approveAccessoryFactImportSession requires approve===true');
    const actorId = String(input.actorId ?? '').trim();
    if (!actorId) throw new Error('approveAccessoryFactImportSession requires actorId');
    const now = this.clock(input.nowMs);
    const session = this.sessions.get(input.sessionId);
    if (!session) throw new Error('unknown_or_expired_session');
    if (session.consumed) throw new Error('session_consumed');
    if (now > session.expiresAtMs) { this.sessions.delete(input.sessionId); throw new Error('unknown_or_expired_session'); }

    let inserted = 0, skipped = 0, conflicts = 0, historyWritten = 0;
    const byTable: Record<string, number> = {};
    const conflictDetails: string[] = [];

    this.runInTransaction(() => {
      for (const pr of session.proposed) {
        const existing = this.db.prepare(`SELECT * FROM ${pr.table} WHERE id = ? LIMIT 1`).get(pr.id) as Record<string, unknown> | undefined;
        if (existing) {
          // Deterministic id already present. Compare conflict-relevant fields (status/confidence/source/value).
          const differs = ['knowledge_status', 'confidence_score', 'source_kind', 'included_status', 'fact_value', 'requirement_value', 'value_text', 'value_numeric', 'compatibility_scope']
            .some((k) => k in pr.row && String(existing[k] ?? '') !== String(pr.row[k] ?? ''));
          if (differs) { conflicts += 1; conflictDetails.push(`${pr.table}:${pr.id} differs from stored (kept stored, not overwritten)`); }
          else skipped += 1;
          continue;
        }
        const cols = Object.keys(pr.row);
        const placeholders = cols.map(() => '?').join(', ');
        this.db.prepare(`INSERT INTO ${pr.table} (${cols.join(', ')}) VALUES (${placeholders})`).run(...cols.map((c) => pr.row[c]));
        inserted += 1; byTable[pr.table] = (byTable[pr.table] ?? 0) + 1;
        const hid = crypto.randomUUID();
        this.db.prepare(`INSERT INTO mobile_device_accessory_fact_history (id, table_name, row_id, mobile_device_profile_id, action, before_json, after_json, actor_id, source_kind, reason) VALUES (?, ?, ?, ?, 'create', NULL, ?, ?, ?, 'accessory_fact_import_approved')`)
          .run(hid, pr.table, pr.id, pr.profileId, JSON.stringify(pr.row), actorId, String(pr.row.source_kind ?? session.sourceKind));
        historyWritten += 1;
      }
    });

    session.consumed = true;
    this.sessions.delete(input.sessionId);
    return { ok: true, inserted, skipped, conflicts, historyWritten, byTable, conflictDetails };
  }

  rejectAccessoryFactImportSession(input: { sessionId: string }): { rejected: boolean } {
    return { rejected: this.sessions.delete(input.sessionId) };
  }

  getAccessoryFactImportSession(sessionId: string): { exists: boolean; proposedWrites: number; errors: string[]; warnings: string[] } | null {
    const s = this.sessions.get(sessionId);
    return s ? { exists: true, proposedWrites: s.proposed.length, errors: s.errors, warnings: s.warnings } : null;
  }

  private runInTransaction(fn: () => void): void {
    this.db.exec('BEGIN');
    try { fn(); this.db.exec('COMMIT'); }
    catch (e) { try { this.db.exec('ROLLBACK'); } catch { /* ignore */ } throw e; }
  }
}

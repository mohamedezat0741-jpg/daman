// Mobile Compatibility Center — writable WORKSPACE sidecar.
//
// Workshop verifications and product↔device links for the SCALE-02 read-model catalog are persisted in a SEPARATE,
// app-owned SQLite file (`data/mobile-catalog-workspace.db`) — NOT the DAMAN Dev DB (`daman-pos.db`). Rationale: the
// read-model's canonical devices (v66:… ids) are not rows in the Dev DB's `device_models`, so reusing the existing
// link/fact tables would require seeding the Dev DB (a forbidden Dev-DB write) or a migration. The sidecar keeps the
// Dev DB untouched (device_models=15 / mobile_device_profiles=15) and needs no migration. It records a full audit
// trail, never mutates inventory/financials, and NEVER promotes a Tier-3 supplier claim to VERIFIED.

import crypto from 'node:crypto';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { getDataDir } from '../../db/database.js';

export interface WorkspaceHandle {
  prepare(sql: string): { get(...p: unknown[]): unknown; all(...p: unknown[]): unknown[]; run(...p: unknown[]): unknown };
  exec(sql: string): void;
}

export type OverallResult = 'SUCCESS' | 'PARTIAL' | 'FAILED' | 'NEEDS_REVIEW';
const OVERALL: OverallResult[] = ['SUCCESS', 'PARTIAL', 'FAILED', 'NEEDS_REVIEW'];
const FIELD = new Set(['success', 'partial', 'failed', 'na', 'needs_review', '']);
const RELATIONS = new Set(['compatible', 'incompatible', 'needs_review']);

export interface WorkshopInput {
  catalogRowId: string;
  deviceModel?: string;
  partId?: string;
  productTitle?: string;
  installationResult?: string;
  fitResult?: string;
  displayTouchResult?: string;
  fingerprintResult?: string;
  frameResult?: string;
  connectorFlexObservation?: string;
  notes?: string;
  overallResult: string;
}

export interface WorkshopRecord extends WorkshopInput {
  id: string;
  overallResult: OverallResult;
  needsReview: boolean;
  operatorUserId: string;
  createdAt: string;
}

function field(v: unknown): string {
  const s = String(v ?? '').toLowerCase().trim();
  return FIELD.has(s) ? s : '';
}

let cached: WorkspaceHandle | null = null;

export function getWorkspacePath(): string {
  const explicit = process.env.DAMAN_MOBILE_WORKSPACE_PATH?.trim();
  return explicit ? path.resolve(explicit) : path.join(getDataDir(), 'mobile-catalog-workspace.db');
}

function ensureSchema(db: WorkspaceHandle): WorkspaceHandle {
  db.exec(`
    CREATE TABLE IF NOT EXISTS workshop_verifications(
      id TEXT PRIMARY KEY, catalog_row_id TEXT NOT NULL, device_model TEXT, part_id TEXT, product_title TEXT,
      installation_result TEXT, fit_result TEXT, display_touch_result TEXT, fingerprint_result TEXT, frame_result TEXT,
      connector_flex_observation TEXT, notes TEXT, overall_result TEXT NOT NULL, needs_review INTEGER NOT NULL DEFAULT 0,
      operator_user_id TEXT NOT NULL, created_at TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS idx_wv_device ON workshop_verifications(catalog_row_id);
    CREATE INDEX IF NOT EXISTS idx_wv_part ON workshop_verifications(part_id);
    CREATE TABLE IF NOT EXISTS workshop_verification_history(
      id TEXT PRIMARY KEY, verification_id TEXT NOT NULL, action TEXT NOT NULL, actor_user_id TEXT NOT NULL,
      at TEXT NOT NULL, detail TEXT);
    CREATE TABLE IF NOT EXISTS product_device_links(
      id TEXT PRIMARY KEY, product_id TEXT NOT NULL, catalog_row_id TEXT NOT NULL, device_model TEXT,
      relation_type TEXT NOT NULL, notes TEXT, actor_user_id TEXT NOT NULL, created_at TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1);
    CREATE INDEX IF NOT EXISTS idx_pdl_product ON product_device_links(product_id);
    CREATE INDEX IF NOT EXISTS idx_pdl_device ON product_device_links(catalog_row_id);
    CREATE TABLE IF NOT EXISTS product_device_link_history(
      id TEXT PRIMARY KEY, link_id TEXT NOT NULL, action TEXT NOT NULL, actor_user_id TEXT NOT NULL,
      at TEXT NOT NULL, detail TEXT);
  `);
  return db;
}

export function getWorkspace(): WorkspaceHandle {
  if (cached) return cached;
  cached = ensureSchema(new DatabaseSync(getWorkspacePath()) as unknown as WorkspaceHandle);
  return cached;
}

export function __resetWorkspaceCache(): void {
  cached = null;
}

export class MobileCompatibilityWorkspace {
  private readonly db: WorkspaceHandle;

  constructor(handle?: WorkspaceHandle) {
    this.db = handle ? ensureSchema(handle) : getWorkspace();
  }

  /** Record a workshop verification (+ audit history). A FAILED result is flagged for review/conflict. Never
   *  mutates the read model, inventory, or finances; never promotes a Tier-3 claim. */
  createWorkshopVerification(input: WorkshopInput, operatorUserId: string, at: string): WorkshopRecord {
    if (!operatorUserId) throw new Error('الجلسة غير صالحة.');
    const catalogRowId = String(input.catalogRowId ?? '').trim();
    if (!catalogRowId) throw new Error('يجب تحديد الجهاز.');
    const overall = String(input.overallResult ?? '').toUpperCase() as OverallResult;
    if (!OVERALL.includes(overall)) throw new Error('نتيجة غير صالحة.');
    const id = crypto.randomUUID();
    const needsReview = overall === 'FAILED' || overall === 'NEEDS_REVIEW';
    this.db
      .prepare(
        `INSERT INTO workshop_verifications
         (id, catalog_row_id, device_model, part_id, product_title, installation_result, fit_result,
          display_touch_result, fingerprint_result, frame_result, connector_flex_observation, notes,
          overall_result, needs_review, operator_user_id, created_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      )
      .run(id, catalogRowId, String(input.deviceModel ?? ''), String(input.partId ?? ''),
        String(input.productTitle ?? ''), field(input.installationResult), field(input.fitResult),
        field(input.displayTouchResult), field(input.fingerprintResult), field(input.frameResult),
        String(input.connectorFlexObservation ?? ''), String(input.notes ?? ''), overall,
        needsReview ? 1 : 0, operatorUserId, at);
    this.appendHistory(id, 'create', operatorUserId, at, `overall=${overall}`);
    if (overall === 'FAILED') this.appendHistory(id, 'mark_conflict', operatorUserId, at, 'failed_installation');
    return {
      id, catalogRowId, deviceModel: input.deviceModel, partId: input.partId, productTitle: input.productTitle,
      overallResult: overall, needsReview, operatorUserId, createdAt: at, notes: input.notes,
    };
  }

  private appendHistory(verificationId: string, action: string, actor: string, at: string, detail: string): void {
    this.db
      .prepare('INSERT INTO workshop_verification_history (id, verification_id, action, actor_user_id, at, detail) VALUES (?,?,?,?,?,?)')
      .run(crypto.randomUUID(), verificationId, action, actor, at, detail);
  }

  getWorkshopHistory(opts: { catalogRowId?: string; partId?: string; limit: number; offset: number }): Array<Record<string, unknown>> {
    const clauses: string[] = [];
    const params: unknown[] = [];
    if (opts.catalogRowId) { clauses.push('catalog_row_id = ?'); params.push(opts.catalogRowId); }
    if (opts.partId) { clauses.push('part_id = ?'); params.push(opts.partId); }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    return this.db
      .prepare(`SELECT * FROM workshop_verifications ${where} ORDER BY created_at DESC, id ASC LIMIT ? OFFSET ?`)
      .all(...params, opts.limit, opts.offset) as Array<Record<string, unknown>>;
  }

  linkProductToDevice(input: { productId: string; catalogRowId: string; deviceModel?: string; relationType?: string; notes?: string }, actorUserId: string, at: string): { id: string } {
    if (!actorUserId) throw new Error('الجلسة غير صالحة.');
    const productId = String(input.productId ?? '').trim();
    const catalogRowId = String(input.catalogRowId ?? '').trim();
    if (!productId || !catalogRowId) throw new Error('يجب تحديد المنتج والجهاز.');
    const relation = String(input.relationType ?? 'compatible').toLowerCase();
    const relationType = RELATIONS.has(relation) ? relation : 'compatible';
    const id = crypto.randomUUID();
    this.db
      .prepare(`INSERT INTO product_device_links (id, product_id, catalog_row_id, device_model, relation_type, notes, actor_user_id, created_at, active)
                VALUES (?,?,?,?,?,?,?,?,1)`)
      .run(id, productId, catalogRowId, String(input.deviceModel ?? ''), relationType, String(input.notes ?? ''), actorUserId, at);
    this.db
      .prepare('INSERT INTO product_device_link_history (id, link_id, action, actor_user_id, at, detail) VALUES (?,?,?,?,?,?)')
      .run(crypto.randomUUID(), id, 'create', actorUserId, at, `relation=${relationType}`);
    return { id };
  }

  listProductLinks(opts: { productId?: string; catalogRowId?: string; limit: number }): Array<Record<string, unknown>> {
    const clauses = ['active = 1'];
    const params: unknown[] = [];
    if (opts.productId) { clauses.push('product_id = ?'); params.push(opts.productId); }
    if (opts.catalogRowId) { clauses.push('catalog_row_id = ?'); params.push(opts.catalogRowId); }
    return this.db
      .prepare(`SELECT * FROM product_device_links WHERE ${clauses.join(' AND ')} ORDER BY created_at DESC, id ASC LIMIT ?`)
      .all(...params, opts.limit) as Array<Record<string, unknown>>;
  }
}

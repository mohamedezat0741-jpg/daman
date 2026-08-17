// Mobile Knowledge Intelligence Center — product ↔ profile LINK repository (Phase MKI-6B).
// Writes ONLY product_mobile_profile_links. It validates product/profile existence by reading, but never writes
// products, inventory, price/cost, POS, sales, purchases, cashbox, or the customer ledger. No network, no fs, no
// image download. Injectable db handle + transaction wrapper for hermetic tests. Audit logging is deferred (the
// mobile_device_* / link tables carry no actor/audit columns yet) — see MKI-6C/service notes.

import crypto from 'node:crypto';
import { db as singletonDb } from '../../db/database.js';
import type { SqliteHandle } from './mobile-knowledge.repository.js';

export interface ProductSummary { id: string; sku: string; name: string; categoryId: string | null; brandName: string | null }
export interface ProfileSummary { mobileProfileId: string; deviceModelId: string; brand: string; model: string }
export interface LinkRow {
  id: string; productId: string; mobileProfileId: string; variantRam: string | null; variantStorage: string | null;
  color: string | null; conditionType: string; imeiRequired: number; warrantyType: string | null; warrantyMonths: number | null; notes: string | null; createdAt: string;
}
export interface CreateLinkInput {
  productId: string; mobileProfileId: string; variantRam?: string | null; variantStorage?: string | null; color?: string | null;
  conditionType?: 'new' | 'used' | 'open_box' | 'refurbished'; imeiRequired?: boolean; warrantyType?: string | null; warrantyMonths?: number | null; notes?: string | null;
}

export class MobileKnowledgeProductLinkRepository {
  private readonly db: SqliteHandle;
  constructor(dbHandle: SqliteHandle = singletonDb as unknown as SqliteHandle) { this.db = dbHandle; }

  runInTransaction<T>(fn: () => T): T {
    this.db.exec('BEGIN');
    try { const r = fn(); this.db.exec('COMMIT'); return r; }
    catch (e) { try { this.db.exec('ROLLBACK'); } catch { /* ignore */ } throw e; }
  }

  // ---- read-only validation / summaries (safe fields only, never price/stock) --------------------------

  productExists(productId: string): boolean {
    return !!this.db.prepare(`SELECT 1 FROM products WHERE id = ? LIMIT 1`).get(productId);
  }
  profileExists(mobileProfileId: string): boolean {
    return !!this.db.prepare(`SELECT 1 FROM mobile_device_profiles WHERE id = ? LIMIT 1`).get(mobileProfileId);
  }
  getProductSummary(productId: string): ProductSummary | null {
    return (this.db.prepare(`SELECT id, sku, name, category_id as categoryId, brand_name as brandName FROM products WHERE id = ? LIMIT 1`).get(productId) as ProductSummary | undefined) ?? null;
  }
  getProfileSummary(mobileProfileId: string): ProfileSummary | null {
    return (this.db.prepare(`
      SELECT p.id as mobileProfileId, p.device_model_id as deviceModelId, b.name as brand, m.name as model
      FROM mobile_device_profiles p JOIN device_models m ON m.id = p.device_model_id JOIN device_brands b ON b.id = m.brand_id
      WHERE p.id = ? LIMIT 1
    `).get(mobileProfileId) as ProfileSummary | undefined) ?? null;
  }

  // Duplicate detection tolerant of NULL variant fields (SQLite UNIQUE does not treat NULLs as equal).
  findExistingLink(productId: string, mobileProfileId: string, ram: string | null, storage: string | null, color: string | null): LinkRow | null {
    return (this.db.prepare(`
      SELECT id, product_id as productId, mobile_device_profile_id as mobileProfileId, variant_ram as variantRam, variant_storage as variantStorage,
             color, condition_type as conditionType, imei_required as imeiRequired, warranty_type as warrantyType, warranty_months as warrantyMonths, notes, created_at as createdAt
      FROM product_mobile_profile_links
      WHERE product_id = ? AND mobile_device_profile_id = ?
        AND COALESCE(variant_ram,'') = COALESCE(?, '') AND COALESCE(variant_storage,'') = COALESCE(?, '') AND COALESCE(color,'') = COALESCE(?, '')
      LIMIT 1
    `).get(productId, mobileProfileId, ram, storage, color) as LinkRow | undefined) ?? null;
  }
  getLinkById(id: string): LinkRow | null {
    return (this.db.prepare(`
      SELECT id, product_id as productId, mobile_device_profile_id as mobileProfileId, variant_ram as variantRam, variant_storage as variantStorage,
             color, condition_type as conditionType, imei_required as imeiRequired, warranty_type as warrantyType, warranty_months as warrantyMonths, notes, created_at as createdAt
      FROM product_mobile_profile_links WHERE id = ? LIMIT 1
    `).get(id) as LinkRow | undefined) ?? null;
  }

  // ---- writes: ONLY product_mobile_profile_links ------------------------------------------------------

  insertLink(input: CreateLinkInput): LinkRow {
    const id = crypto.randomUUID();
    this.db.prepare(`
      INSERT INTO product_mobile_profile_links
        (id, product_id, mobile_device_profile_id, variant_ram, variant_storage, color, condition_type, imei_required, warranty_type, warranty_months, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id, input.productId, input.mobileProfileId, input.variantRam ?? null, input.variantStorage ?? null, input.color ?? null,
      input.conditionType ?? 'new', input.imeiRequired ? 1 : 0, input.warrantyType ?? null, input.warrantyMonths ?? null, input.notes ?? null
    );
    return this.getLinkById(id)!;
  }

  deleteLinkById(id: string): number {
    const before = this.db.prepare(`SELECT COUNT(*) c FROM product_mobile_profile_links WHERE id = ?`).get(id) as { c: number };
    this.db.prepare(`DELETE FROM product_mobile_profile_links WHERE id = ?`).run(id);
    return Number(before?.c ?? 0);
  }

  // ---- read-only listings (never price/stock) ---------------------------------------------------------

  listByProduct(productId: string): Array<LinkRow & { brand: string; model: string }> {
    return this.db.prepare(`
      SELECT l.id, l.product_id as productId, l.mobile_device_profile_id as mobileProfileId, l.variant_ram as variantRam, l.variant_storage as variantStorage,
             l.color, l.condition_type as conditionType, l.imei_required as imeiRequired, l.warranty_type as warrantyType, l.warranty_months as warrantyMonths, l.notes, l.created_at as createdAt,
             b.name as brand, m.name as model
      FROM product_mobile_profile_links l
      JOIN mobile_device_profiles p ON p.id = l.mobile_device_profile_id
      JOIN device_models m ON m.id = p.device_model_id JOIN device_brands b ON b.id = m.brand_id
      WHERE l.product_id = ? ORDER BY l.created_at DESC
    `).all(productId) as Array<LinkRow & { brand: string; model: string }>;
  }

  listByProfile(mobileProfileId: string): Array<{ linkId: string; product: ProductSummary; conditionType: string; variantRam: string | null; variantStorage: string | null; color: string | null }> {
    return this.db.prepare(`
      SELECT l.id as linkId, l.condition_type as conditionType, l.variant_ram as variantRam, l.variant_storage as variantStorage, l.color,
             pr.id as productId, pr.sku, pr.name, pr.category_id as categoryId, pr.brand_name as brandName
      FROM product_mobile_profile_links l JOIN products pr ON pr.id = l.product_id
      WHERE l.mobile_device_profile_id = ? ORDER BY l.created_at DESC
    `).all(mobileProfileId).map((r) => {
      const row = r as { linkId: string; conditionType: string; variantRam: string | null; variantStorage: string | null; color: string | null; productId: string; sku: string; name: string; categoryId: string | null; brandName: string | null };
      return { linkId: row.linkId, conditionType: row.conditionType, variantRam: row.variantRam, variantStorage: row.variantStorage, color: row.color,
        product: { id: row.productId, sku: row.sku, name: row.name, categoryId: row.categoryId, brandName: row.brandName } };
    });
  }
}

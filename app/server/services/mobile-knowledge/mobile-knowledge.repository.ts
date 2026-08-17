// Mobile Knowledge Intelligence Center — repository (Phase MKI-4B).
// The sanctioned DB layer for mobile knowledge. It REUSES the existing device registry
// (device_brands/device_families/device_models/device_aliases/device_variants) for identity — find-or-create,
// never a parallel brand/model universe — and writes the rich layer (mobile_device_profiles/images/sources).
// It NEVER writes products / inventory / prices / cashbox / sales. No network, no filesystem, no business action.

import crypto from 'node:crypto';
import { db as singletonDb } from '../../db/database.js';
import { normalizeName } from './mobile-knowledge-normalize.js';
import type { NormalizedMobileDevice } from './mobile-knowledge.types.js';

// Minimal structural shape of the node:sqlite handle we use (real singleton or an in-memory test handle).
export interface SqliteHandle {
  prepare(sql: string): { get(...params: unknown[]): unknown; run(...params: unknown[]): unknown; all(...params: unknown[]): unknown[] };
  exec(sql: string): void;
}

export interface PersistDeviceResult {
  modelId: string;
  profileId: string;
  reusedModel: boolean;
  createdProfile: boolean;
  updatedProfile: boolean;
  imagesInserted: number;
  sourcesInserted: number;
}

export class MobileKnowledgeRepository {
  private readonly db: SqliteHandle;

  constructor(dbHandle: SqliteHandle = singletonDb as unknown as SqliteHandle) {
    this.db = dbHandle;
  }

  // Atomic wrapper over the injected handle (top-level; this phase runs approve standalone).
  runInTransaction<T>(fn: () => T): T {
    this.db.exec('BEGIN');
    try {
      const result = fn();
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      try { this.db.exec('ROLLBACK'); } catch { /* ignore rollback failure */ }
      throw error;
    }
  }

  // ---- device registry REUSE (find-or-create) ---------------------------------------------------------

  findBrandIdByNormalized(normalized: string): string | null {
    const row = this.db.prepare(`SELECT id FROM device_brands WHERE normalized_name = ? LIMIT 1`).get(normalized) as { id: string } | undefined;
    return row?.id ?? null;
  }

  // READ-ONLY: resolve an existing model id by brand + normalized model name (used by analyze for dedup).
  findModelIdByBrandNormalized(brandId: string, normalizedModel: string): string | null {
    const row = this.db.prepare(`SELECT id FROM device_models WHERE brand_id = ? AND normalized_name = ? LIMIT 1`).get(brandId, normalizedModel) as { id: string } | undefined;
    return row?.id ?? null;
  }

  // READ-ONLY: count models matching a brand + normalized model name (used to detect ambiguous_model in diagnostics).
  countModelsByBrandNormalized(brandId: string, normalizedModel: string): number {
    const row = this.db.prepare(`SELECT COUNT(*) AS n FROM device_models WHERE brand_id = ? AND normalized_name = ?`).get(brandId, normalizedModel) as { n: number } | undefined;
    return Number(row?.n ?? 0);
  }

  findOrCreateBrand(name: string): string {
    const normalized = normalizeName(name);
    const existing = this.findBrandIdByNormalized(normalized);
    if (existing) return existing;
    const id = crypto.randomUUID();
    this.db.prepare(`INSERT INTO device_brands (id, name, normalized_name, status) VALUES (?, ?, ?, 'active')`).run(id, name, normalized);
    return id;
  }

  // READ-ONLY: resolve an existing family id by brand + normalized family name (used by governed preview to decide
  // whether a parent family row must be created). Never writes.
  findFamilyIdByBrandNormalized(brandId: string, normalizedFamily: string): string | null {
    const row = this.db.prepare(`SELECT id FROM device_families WHERE brand_id = ? AND normalized_name = ? LIMIT 1`).get(brandId, normalizedFamily) as { id: string } | undefined;
    return row?.id ?? null;
  }

  findOrCreateFamily(brandId: string, familyName: string | null): string | null {
    if (!familyName || !familyName.trim()) return null;
    const normalized = normalizeName(familyName);
    const existing = this.db.prepare(`SELECT id FROM device_families WHERE brand_id = ? AND normalized_name = ? LIMIT 1`).get(brandId, normalized) as { id: string } | undefined;
    if (existing) return existing.id;
    const id = crypto.randomUUID();
    this.db.prepare(`INSERT INTO device_families (id, brand_id, name, normalized_name, status) VALUES (?, ?, ?, ?, 'active')`).run(id, brandId, familyName, normalized);
    return id;
  }

  // Find-or-create the canonical model. Returns the id + whether it already existed (reuse).
  findOrCreateModel(input: { brandId: string; familyId: string | null; name: string; releaseYear: number | null }): { modelId: string; reused: boolean } {
    const normalized = normalizeName(input.name);
    const existing = this.db.prepare(`SELECT id FROM device_models WHERE brand_id = ? AND normalized_name = ? LIMIT 1`).get(input.brandId, normalized) as { id: string } | undefined;
    if (existing) return { modelId: existing.id, reused: true };
    const id = crypto.randomUUID();
    this.db.prepare(
      `INSERT INTO device_models (id, brand_id, family_id, name, normalized_name, release_year, status) VALUES (?, ?, ?, ?, ?, ?, 'active')`
    ).run(id, input.brandId, input.familyId, input.name, normalized, input.releaseYear);
    return { modelId: id, reused: false };
  }

  ensureAliases(modelId: string, aliases: string[]): void {
    for (const alias of aliases) {
      const trimmed = String(alias ?? '').trim();
      if (!trimmed) continue;
      const normalized = normalizeName(trimmed);
      const existing = this.db.prepare(`SELECT id FROM device_aliases WHERE device_model_id = ? AND normalized_alias = ? LIMIT 1`).get(modelId, normalized) as { id: string } | undefined;
      if (existing) continue;
      this.db.prepare(`INSERT INTO device_aliases (id, device_model_id, alias, normalized_alias, alias_type) VALUES (?, ?, ?, ?, 'market')`).run(crypto.randomUUID(), modelId, trimmed, normalized);
    }
  }

  // Optional: reuse device_variants for storage options (populates the previously-unused specs_json).
  ensureVariants(modelId: string, storageOptions: string[], ramOptions: string[]): void {
    for (const storage of storageOptions) {
      const name = String(storage ?? '').trim();
      if (!name) continue;
      const normalized = normalizeName(name);
      const existing = this.db.prepare(`SELECT id FROM device_variants WHERE model_id = ? AND normalized_name = ? LIMIT 1`).get(modelId, normalized) as { id: string } | undefined;
      if (existing) continue;
      const specs = JSON.stringify({ storage: name, ramOptions });
      this.db.prepare(`INSERT INTO device_variants (id, model_id, name, normalized_name, specs_json, status) VALUES (?, ?, ?, ?, ?, 'active')`).run(crypto.randomUUID(), modelId, name, normalized, specs);
    }
  }

  // ---- mobile knowledge rich layer --------------------------------------------------------------------

  findProfileIdByModel(modelId: string): string | null {
    const row = this.db.prepare(`SELECT id FROM mobile_device_profiles WHERE device_model_id = ? LIMIT 1`).get(modelId) as { id: string } | undefined;
    return row?.id ?? null;
  }

  private insertProfile(modelId: string, d: NormalizedMobileDevice): string {
    const id = crypto.randomUUID();
    this.db.prepare(`
      INSERT INTO mobile_device_profiles (
        id, device_model_id, device_type, os, chipset, cpu, gpu,
        ram_options_json, storage_options_json, display_type, display_size, display_resolution, display_refresh_rate,
        battery_capacity, charging_watts, rear_camera_summary, front_camera_summary,
        network_summary, sim_summary, nfc_available, fingerprint_type, water_resistance,
        colors_json, strengths_json, weaknesses_json, use_cases_json, raw_specs_json, confidence_score
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id, modelId, d.deviceType, d.os, d.chipset, d.cpu, d.gpu,
      JSON.stringify(d.ramOptions), JSON.stringify(d.storageOptions), d.display.type, d.display.size, d.display.resolution, d.display.refreshRate,
      d.battery.capacity, d.battery.chargingWatts, d.cameras.rearSummary, d.cameras.frontSummary,
      d.network.summary, d.network.sim, d.network.nfcAvailable == null ? null : (d.network.nfcAvailable ? 1 : 0), d.network.fingerprintType, d.network.waterResistance,
      JSON.stringify(d.colors), JSON.stringify(d.strengths), JSON.stringify(d.weaknesses), JSON.stringify(d.useCases), JSON.stringify(d.rawSpecs), d.confidenceScore
    );
    return id;
  }

  private insertImages(profileId: string, d: NormalizedMobileDevice): number {
    let count = 0;
    for (const img of d.images) {
      // Reference-only: image_url/source stored; local_path stays NULL (no download/copy in this phase).
      this.db.prepare(`
        INSERT INTO mobile_device_images (id, mobile_device_profile_id, image_url, local_path, image_type, color, source_name, source_url, license_status)
        VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?)
      `).run(crypto.randomUUID(), profileId, img.imageUrl, img.imageType, img.color, img.sourceName, img.sourceUrl, img.licenseStatus);
      count += 1;
    }
    return count;
  }

  private insertSources(profileId: string, d: NormalizedMobileDevice): number {
    let count = 0;
    for (const src of d.sources) {
      this.db.prepare(`
        INSERT INTO mobile_device_sources (id, mobile_device_profile_id, source_name, source_url, source_type, fetched_at, confidence_score, raw_snapshot_json, notes)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(crypto.randomUUID(), profileId, src.sourceName, src.sourceUrl, src.sourceType, src.fetchedAt ?? null, src.confidenceScore, null, src.notes);
      count += 1;
    }
    return count;
  }

  // Persist one normalized device. MUST be called inside runInTransaction. Existing profiles are left intact
  // unless `allowProfileUpdate` is explicitly set — approve never silently overwrites a curated profile.
  persistDevice(device: NormalizedMobileDevice, opts: { allowProfileUpdate?: boolean } = {}): PersistDeviceResult {
    const brandId = this.findOrCreateBrand(device.brand);
    const familyId = this.findOrCreateFamily(brandId, device.series);
    const { modelId, reused } = this.findOrCreateModel({ brandId, familyId, name: device.model, releaseYear: device.releaseYear });
    this.ensureAliases(modelId, device.aliases);
    this.ensureVariants(modelId, device.storageOptions, device.ramOptions);

    const existingProfileId = this.findProfileIdByModel(modelId);
    if (existingProfileId && !opts.allowProfileUpdate) {
      return { modelId, profileId: existingProfileId, reusedModel: reused, createdProfile: false, updatedProfile: false, imagesInserted: 0, sourcesInserted: 0 };
    }
    const profileId = existingProfileId ?? this.insertProfile(modelId, device);
    const imagesInserted = this.insertImages(profileId, device);
    const sourcesInserted = this.insertSources(profileId, device);
    return {
      modelId, profileId, reusedModel: reused,
      createdProfile: !existingProfileId, updatedProfile: Boolean(existingProfileId),
      imagesInserted, sourcesInserted,
    };
  }

  // READ-ONLY: does this user id exist at all? (distinguishes actor_not_found from actor_inactive). Never writes.
  userExists(userId: string): boolean {
    return this.db.prepare(`SELECT 1 FROM users WHERE id = ? LIMIT 1`).get(userId) != null;
  }

  // READ-ONLY: is this user a real, ACTIVE user? (governed-apply actor authorization gate). Never writes.
  isActiveUser(userId: string): boolean {
    const row = this.db.prepare(`SELECT is_active FROM users WHERE id = ? LIMIT 1`).get(userId) as { is_active: number } | undefined;
    return row != null && Number(row.is_active) === 1;
  }

  // ---- governed column-scoped profile write (Samsung V1 governed import) ------------------------------
  // Unlike persistDevice (which writes a whole NormalizedMobileDevice), the governed import writes ONLY the
  // explicitly-approved, evidence-locked columns — never invents a value for an unmapped column. The set of
  // writable columns is a closed whitelist (identifiers are validated, never interpolated from caller data).
  static readonly GOVERNED_PROFILE_COLUMNS: readonly string[] = Object.freeze([
    'os', 'display_type', 'display_size', 'display_resolution', 'display_refresh_rate', 'battery_capacity',
    'front_camera_summary', 'ram_options_json', 'storage_options_json', 'nfc_available', 'raw_specs_json',
  ]);

  // READ-ONLY: current governed-column values for a model's profile (used to compute the existing fingerprint for
  // idempotency). Returns null when no profile exists yet.
  readGovernedProfile(modelId: string): { profileId: string; values: Record<string, string | null> } | null {
    const cols = MobileKnowledgeRepository.GOVERNED_PROFILE_COLUMNS.join(', ');
    const row = this.db.prepare(`SELECT id, ${cols} FROM mobile_device_profiles WHERE device_model_id = ? LIMIT 1`).get(modelId) as (Record<string, string | null> & { id: string }) | undefined;
    if (!row) return null;
    const values: Record<string, string | null> = {};
    for (const c of MobileKnowledgeRepository.GOVERNED_PROFILE_COLUMNS) values[c] = row[c] as string | null;
    return { profileId: row.id, values };
  }

  // Insert or update ONLY the whitelisted governed columns for a model's profile. Every column identifier is checked
  // against the closed whitelist; an unknown column throws (defence-in-depth, never string-built from caller input).
  // Existing profiles are updated ONLY when allowUpdate is explicitly true. MUST run inside runInTransaction.
  writeGovernedProfile(modelId: string, columns: ReadonlyArray<{ column: string; value: string | null }>, opts: { allowUpdate: boolean }): { created: boolean; updated: boolean } {
    for (const c of columns) if (!MobileKnowledgeRepository.GOVERNED_PROFILE_COLUMNS.includes(c.column)) throw new Error(`governed_column_not_allowed:${c.column}`);
    const existing = this.db.prepare(`SELECT id FROM mobile_device_profiles WHERE device_model_id = ? LIMIT 1`).get(modelId) as { id: string } | undefined;
    if (existing) {
      if (!opts.allowUpdate) throw new Error('profile_update_not_authorized');
      if (columns.length > 0) {
        const setSql = columns.map((c) => `${c.column} = ?`).join(', ');
        this.db.prepare(`UPDATE mobile_device_profiles SET ${setSql}, updated_at = datetime('now') WHERE id = ?`).run(...columns.map((c) => c.value), existing.id);
      }
      return { created: false, updated: true };
    }
    const id = crypto.randomUUID();
    const colNames = columns.map((c) => c.column);
    const placeholders = columns.map(() => '?').join(', ');
    const sql = colNames.length > 0
      ? `INSERT INTO mobile_device_profiles (id, device_model_id, ${colNames.join(', ')}) VALUES (?, ?, ${placeholders})`
      : `INSERT INTO mobile_device_profiles (id, device_model_id) VALUES (?, ?)`;
    this.db.prepare(sql).run(id, modelId, ...columns.map((c) => c.value));
    return { created: true, updated: false };
  }
}










// Mobile Knowledge Intelligence Center — READ-ONLY search repository (Phase MKI-5A).
// SELECT ONLY. It reads the existing device registry (device_brands/families/models/variants/aliases) joined to
// the rich mobile_device_* layer. It performs NO INSERT/UPDATE/DELETE, no product/stock/price access, no network,
// no filesystem, no image download. Images/sources are returned as references. Injectable db handle for tests.

import { db as singletonDb } from '../../db/database.js';
import type { SqliteHandle } from './mobile-knowledge.repository.js';

export interface ModelRow {
  modelId: string;
  brandId: string;
  brand: string;
  brandNormalized: string;
  family: string | null;
  model: string;
  modelNormalized: string;
  releaseYear: number | null;
}
export interface ProfileRow {
  id: string; deviceType: string; os: string | null; chipset: string | null; cpu: string | null; gpu: string | null;
  ramOptionsJson: string; storageOptionsJson: string;
  displayType: string | null; displaySize: string | null; displayResolution: string | null; displayRefreshRate: string | null;
  batteryCapacity: string | null; chargingWatts: string | null; rearCameraSummary: string | null; frontCameraSummary: string | null;
  networkSummary: string | null; simSummary: string | null; nfcAvailable: number | null; fingerprintType: string | null; waterResistance: string | null;
  colorsJson: string; strengthsJson: string; weaknessesJson: string; useCasesJson: string; rawSpecsJson: string; confidenceScore: number;
}
export interface ImageRefRow { imageUrl: string | null; imageType: string; color: string | null; sourceName: string | null; sourceUrl: string | null; licenseStatus: string }
export interface SourceRefRow { sourceName: string; sourceUrl: string | null; sourceType: string; confidenceScore: number; fetchedAt: string | null }

const MODEL_SELECT = `
  SELECT m.id as modelId, m.brand_id as brandId, b.name as brand, b.normalized_name as brandNormalized,
         f.name as family, m.name as model, m.normalized_name as modelNormalized, m.release_year as releaseYear
  FROM device_models m
  JOIN device_brands b ON b.id = m.brand_id
  LEFT JOIN device_families f ON f.id = m.family_id
`;

export class MobileKnowledgeSearchRepository {
  private readonly db: SqliteHandle;
  constructor(dbHandle: SqliteHandle = singletonDb as unknown as SqliteHandle) { this.db = dbHandle; }

  // Candidate model ids matching the normalized query by model name, brand+model, brand, or alias (LIKE).
  candidateModelIds(normalizedQuery: string): string[] {
    const like = `%${normalizedQuery}%`;
    const byModel = this.db.prepare(`
      SELECT DISTINCT m.id as id FROM device_models m JOIN device_brands b ON b.id = m.brand_id
      WHERE m.normalized_name LIKE ? OR b.normalized_name LIKE ? OR (b.normalized_name || ' ' || m.normalized_name) LIKE ?
    `).all(like, like, like) as Array<{ id: string }>;
    const byAlias = this.db.prepare(`
      SELECT DISTINCT device_model_id as id FROM device_aliases WHERE normalized_alias LIKE ?
    `).all(like) as Array<{ id: string }>;
    const ids = new Set<string>();
    for (const r of byModel) ids.add(r.id);
    for (const r of byAlias) ids.add(r.id);
    return [...ids];
  }

  getModel(modelId: string): ModelRow | null {
    return (this.db.prepare(`${MODEL_SELECT} WHERE m.id = ? LIMIT 1`).get(modelId) as ModelRow | undefined) ?? null;
  }
  getModelByProfile(profileId: string): ModelRow | null {
    const row = this.db.prepare(`SELECT device_model_id as id FROM mobile_device_profiles WHERE id = ? LIMIT 1`).get(profileId) as { id: string } | undefined;
    return row ? this.getModel(row.id) : null;
  }

  aliasesFor(modelId: string): string[] {
    return (this.db.prepare(`SELECT alias, normalized_alias as normalized FROM device_aliases WHERE device_model_id = ?`).all(modelId) as Array<{ alias: string; normalized: string }>).map((r) => r.alias);
  }
  normalizedAliasesFor(modelId: string): string[] {
    return (this.db.prepare(`SELECT normalized_alias as normalized FROM device_aliases WHERE device_model_id = ?`).all(modelId) as Array<{ normalized: string }>).map((r) => r.normalized);
  }
  variantsFor(modelId: string): Array<{ name: string; specsJson: string }> {
    return this.db.prepare(`SELECT name, specs_json as specsJson FROM device_variants WHERE model_id = ?`).all(modelId) as Array<{ name: string; specsJson: string }>;
  }

  profileFor(modelId: string): ProfileRow | null {
    return (this.db.prepare(`
      SELECT id, device_type as deviceType, os, chipset, cpu, gpu, ram_options_json as ramOptionsJson, storage_options_json as storageOptionsJson,
             display_type as displayType, display_size as displaySize, display_resolution as displayResolution, display_refresh_rate as displayRefreshRate,
             battery_capacity as batteryCapacity, charging_watts as chargingWatts, rear_camera_summary as rearCameraSummary, front_camera_summary as frontCameraSummary,
             network_summary as networkSummary, sim_summary as simSummary, nfc_available as nfcAvailable, fingerprint_type as fingerprintType, water_resistance as waterResistance,
             colors_json as colorsJson, strengths_json as strengthsJson, weaknesses_json as weaknessesJson, use_cases_json as useCasesJson, raw_specs_json as rawSpecsJson, confidence_score as confidenceScore
      FROM mobile_device_profiles WHERE device_model_id = ? LIMIT 1
    `).get(modelId) as ProfileRow | undefined) ?? null;
  }

  imagesFor(profileId: string): ImageRefRow[] {
    return this.db.prepare(`SELECT image_url as imageUrl, image_type as imageType, color, source_name as sourceName, source_url as sourceUrl, license_status as licenseStatus FROM mobile_device_images WHERE mobile_device_profile_id = ?`).all(profileId) as ImageRefRow[];
  }
  sourcesFor(profileId: string): SourceRefRow[] {
    return this.db.prepare(`SELECT source_name as sourceName, source_url as sourceUrl, source_type as sourceType, confidence_score as confidenceScore, fetched_at as fetchedAt FROM mobile_device_sources WHERE mobile_device_profile_id = ?`).all(profileId) as SourceRefRow[];
  }

  // Read-only COUNT of linked shop products (no stock/price columns selected).
  linkedProductsCount(profileId: string): number {
    const row = this.db.prepare(`SELECT COUNT(*) as c FROM product_mobile_profile_links WHERE mobile_device_profile_id = ?`).get(profileId) as { c: number };
    return Number(row?.c ?? 0);
  }

  // Similar models: same brand OR same chipset (read-only), excluding the source model.
  similarModelIds(modelId: string, brandId: string, chipset: string | null, limit: number): string[] {
    const rows = this.db.prepare(`
      SELECT DISTINCT m.id as id FROM device_models m
      LEFT JOIN mobile_device_profiles p ON p.device_model_id = m.id
      WHERE m.id != ? AND (m.brand_id = ? OR (? IS NOT NULL AND p.chipset = ?))
      LIMIT ?
    `).all(modelId, brandId, chipset, chipset, limit) as Array<{ id: string }>;
    return rows.map((r) => r.id);
  }
}

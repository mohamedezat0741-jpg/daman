import crypto from 'node:crypto';
import { db, withTransaction } from '../db/database.js';
import type { DeviceBrand, DeviceModel, RetailEntityStatus } from '../../shared/types/domain.js';

type DeviceBrandRow = {
  id: string;
  name: string;
  normalizedName: string;
  status: RetailEntityStatus;
  createdAt: string;
  updatedAt: string;
};

type DeviceModelRow = {
  id: string;
  brandId: string;
  familyId: string | null;
  name: string;
  normalizedName: string;
  releaseYear: number | null;
  status: RetailEntityStatus;
  brandName: string | null;
  familyName: string | null;
};

const STATUSES: RetailEntityStatus[] = ['active', 'inactive', 'archived'];

function normalizeName(value: unknown) {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '');
}

function requiredName(value: unknown, message: string) {
  const name = String(value ?? '').trim();
  if (!name) throw new Error(message);
  return name;
}

function normalizeStatus(value: unknown): RetailEntityStatus {
  const status = String(value ?? 'active').trim() as RetailEntityStatus;
  if (!STATUSES.includes(status)) throw new Error('حالة الجهاز غير مدعومة');
  return status;
}

function optionalId(value: unknown) {
  const id = String(value ?? '').trim();
  return id || null;
}

function mapBrand(row: DeviceBrandRow): DeviceBrand {
  return {
    id: row.id,
    name: row.name,
    normalizedName: row.normalizedName,
    status: row.status,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  };
}

function mapModel(row: DeviceModelRow): DeviceModel {
  return {
    id: row.id,
    brandId: row.brandId,
    familyId: row.familyId,
    name: row.name,
    normalizedName: row.normalizedName,
    releaseYear: row.releaseYear == null ? null : Number(row.releaseYear),
    status: row.status,
    brandName: row.brandName,
    familyName: row.familyName
  };
}

export class DeviceIntelligenceService {
  private getBrand(brandId: string) {
    return db.prepare(`
      SELECT id, name, normalized_name as normalizedName, status, created_at as createdAt, updated_at as updatedAt
      FROM device_brands
      WHERE id = ?
      LIMIT 1
    `).get(brandId) as DeviceBrandRow | undefined;
  }

  private getBrandByNormalizedName(normalizedName: string) {
    return db.prepare(`
      SELECT id, name, normalized_name as normalizedName, status, created_at as createdAt, updated_at as updatedAt
      FROM device_brands
      WHERE normalized_name = ?
      LIMIT 1
    `).get(normalizedName) as DeviceBrandRow | undefined;
  }

  private getFamily(familyId: string) {
    return db.prepare(`
      SELECT id, brand_id as brandId, name, normalized_name as normalizedName, status
      FROM device_families
      WHERE id = ?
      LIMIT 1
    `).get(familyId) as { id: string; brandId: string; name: string; normalizedName: string; status: RetailEntityStatus } | undefined;
  }

  private ensureFamily(input: { brandId: string; familyId?: string | null; familyName?: string | null }) {
    const familyId = optionalId(input.familyId);
    if (familyId) {
      const family = this.getFamily(familyId);
      if (!family) throw new Error('عائلة الجهاز غير موجودة');
      if (family.brandId !== input.brandId) throw new Error('عائلة الجهاز لا تتبع نفس البراند');
      return family.id;
    }

    const familyName = String(input.familyName ?? '').trim();
    if (!familyName) return null;
    const normalizedName = normalizeName(familyName);
    const existing = db.prepare(`
      SELECT id FROM device_families
      WHERE brand_id = ? AND normalized_name = ?
      LIMIT 1
    `).get(input.brandId, normalizedName) as { id: string } | undefined;
    if (existing) return existing.id;

    const id = crypto.randomUUID();
    db.prepare(`
      INSERT INTO device_families (id, brand_id, name, normalized_name, status)
      VALUES (?, ?, ?, ?, 'active')
    `).run(id, input.brandId, familyName, normalizedName);
    return id;
  }

  createBrand(input: { name: string; status?: RetailEntityStatus | null }) {
    const name = requiredName(input.name, 'اسم البراند مطلوب');
    const normalizedName = normalizeName(name);
    if (!normalizedName) throw new Error('اسم البراند غير صالح');
    const status = normalizeStatus(input.status);

    return withTransaction(() => {
      const existing = this.getBrandByNormalizedName(normalizedName);
      if (existing) throw new Error('هذا البراند موجود بالفعل');
      const now = new Date().toISOString();
      const brandId = crypto.randomUUID();
      db.prepare(`
        INSERT INTO device_brands (id, name, normalized_name, status, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(brandId, name, normalizedName, status, now, now);
      const brand = this.getBrand(brandId);
      if (!brand) throw new Error('تعذر قراءة البراند بعد الإنشاء');
      return mapBrand(brand);
    });
  }

  createModel(input: {
    brandId?: string | null;
    brandName?: string | null;
    familyId?: string | null;
    familyName?: string | null;
    name: string;
    releaseYear?: number | null;
    status?: RetailEntityStatus | null;
  }) {
    const modelName = requiredName(input.name, 'اسم موديل الجهاز مطلوب');
    const normalizedModelName = normalizeName(modelName);
    if (!normalizedModelName) throw new Error('اسم موديل الجهاز غير صالح');
    const releaseYear = input.releaseYear == null ? null : Number(input.releaseYear);
    if (releaseYear !== null && (!Number.isInteger(releaseYear) || releaseYear < 1990 || releaseYear > 2100)) {
      throw new Error('سنة إصدار الجهاز غير صالحة');
    }
    const status = normalizeStatus(input.status);

    return withTransaction(() => {
      let brandId = optionalId(input.brandId);
      if (!brandId) {
        const brandName = requiredName(input.brandName, 'حدد البراند أو أدخل اسم براند جديد');
        const normalizedBrandName = normalizeName(brandName);
        const existingBrand = this.getBrandByNormalizedName(normalizedBrandName);
        if (existingBrand) {
          brandId = existingBrand.id;
        } else {
          const now = new Date().toISOString();
          brandId = crypto.randomUUID();
          db.prepare(`
            INSERT INTO device_brands (id, name, normalized_name, status, created_at, updated_at)
            VALUES (?, ?, ?, 'active', ?, ?)
          `).run(brandId, brandName, normalizedBrandName, now, now);
        }
      }

      const brand = this.getBrand(brandId);
      if (!brand) throw new Error('براند الجهاز غير موجود');
      const familyId = this.ensureFamily({ brandId, familyId: input.familyId, familyName: input.familyName });
      const duplicate = db.prepare(`
        SELECT id FROM device_models
        WHERE brand_id = ? AND normalized_name = ?
        LIMIT 1
      `).get(brandId, normalizedModelName) as { id: string } | undefined;
      if (duplicate) throw new Error('هذا الموديل موجود بالفعل لنفس البراند');

      const modelId = crypto.randomUUID();
      db.prepare(`
        INSERT INTO device_models (id, brand_id, family_id, name, normalized_name, release_year, status)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(modelId, brandId, familyId, modelName, normalizedModelName, releaseYear, status);
      const model = this.listDeviceModels({ modelId })[0];
      if (!model) throw new Error('تعذر قراءة موديل الجهاز بعد الإنشاء');
      return model;
    });
  }

  listDeviceModels(filters: { modelId?: string | null; brandId?: string | null; search?: string | null } = {}) {
    const modelId = optionalId(filters.modelId);
    const brandId = optionalId(filters.brandId);
    const search = String(filters.search ?? '').trim();
    const params: string[] = [];
    const clauses: string[] = [`dm.status <> 'archived'`];
    if (modelId) {
      clauses.push('dm.id = ?');
      params.push(modelId);
    }
    if (brandId) {
      clauses.push('dm.brand_id = ?');
      params.push(brandId);
    }
    if (search) {
      clauses.push(`(dm.name LIKE ? OR db.name LIKE ? OR COALESCE(df.name, '') LIKE ?)`);
      const like = `%${search}%`;
      params.push(like, like, like);
    }

    return (db.prepare(`
      SELECT
        dm.id,
        dm.brand_id as brandId,
        dm.family_id as familyId,
        dm.name,
        dm.normalized_name as normalizedName,
        dm.release_year as releaseYear,
        dm.status,
        db.name as brandName,
        df.name as familyName
      FROM device_models dm
      JOIN device_brands db ON db.id = dm.brand_id
      LEFT JOIN device_families df ON df.id = dm.family_id
      WHERE ${clauses.join(' AND ')}
      ORDER BY db.name ASC, COALESCE(df.name, '') ASC, dm.name ASC
      LIMIT 250
    `).all(...params) as DeviceModelRow[]).map(mapModel);
  }

  searchDevices(search: string) {
    const term = String(search ?? '').trim();
    if (!term) return [];
    const like = `%${term}%`;
    return db.prepare(`
      SELECT
        dm.id as deviceModelId,
        dv.id as deviceVariantId,
        db.name as brandName,
        dm.name as modelName,
        dv.name as variantName,
        dm.release_year as releaseYear,
        dv.specs_json as specsJson
      FROM device_models dm
      JOIN device_brands db ON db.id = dm.brand_id
      LEFT JOIN device_variants dv ON dv.model_id = dm.id
      WHERE dm.status <> 'archived'
        AND db.status <> 'archived'
        AND (
          db.name LIKE ?
          OR dm.name LIKE ?
          OR COALESCE(dv.name, '') LIKE ?
          OR COALESCE(dv.specs_json, '') LIKE ?
        )
      ORDER BY db.name ASC, dm.name ASC, COALESCE(dv.name, '') ASC
      LIMIT 100
    `).all(like, like, like, like);
  }
}

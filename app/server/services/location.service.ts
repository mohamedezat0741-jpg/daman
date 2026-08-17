import crypto from 'node:crypto';
import { db, withTransaction } from '../db/database.js';
import type { StorageLocation, StorageLocationStatus, StorageLocationType } from '../../shared/types/domain.js';

const LOCATION_TYPES: StorageLocationType[] = ['warehouse', 'zone', 'aisle', 'rack', 'shelf', 'bin', 'repair_station', 'returns_area'];
const LOCATION_STATUSES: StorageLocationStatus[] = ['active', 'inactive', 'archived'];

type LocationRow = {
  id: string;
  code: string;
  name: string;
  type: StorageLocationType;
  parentId: string | null;
  warehouseId: string | null;
  status: StorageLocationStatus;
  capacityUnits: number | null;
  barcode: string | null;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
};

function cleanText(value: unknown) {
  const cleaned = String(value ?? '').trim();
  return cleaned || null;
}

function requiredText(value: unknown, message: string) {
  const cleaned = cleanText(value);
  if (!cleaned) throw new Error(message);
  return cleaned;
}

function optionalNumber(value: unknown) {
  if (value === undefined || value === null || value === '') return null;
  const number = Number(value);
  if (!Number.isFinite(number)) throw new Error('قيمة رقمية غير صالحة');
  return number;
}

function normalizeType(value: unknown): StorageLocationType {
  const type = String(value ?? '').trim() as StorageLocationType;
  if (!LOCATION_TYPES.includes(type)) throw new Error('نوع الموقع غير مدعوم');
  return type;
}

function normalizeStatus(value: unknown, fallback: StorageLocationStatus): StorageLocationStatus {
  const status = String(value ?? fallback).trim() as StorageLocationStatus;
  if (!LOCATION_STATUSES.includes(status)) throw new Error('حالة الموقع غير مدعومة');
  return status;
}

function mapLocation(row: LocationRow): StorageLocation {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    type: row.type,
    parentId: row.parentId,
    warehouseId: row.warehouseId,
    status: row.status,
    capacityUnits: row.capacityUnits == null ? null : Number(row.capacityUnits),
    barcode: row.barcode,
    sortOrder: Number(row.sortOrder ?? 0),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  };
}

export class LocationService {
  private getLocation(locationId: string) {
    return db.prepare(`
      SELECT
        id,
        code,
        name,
        type,
        parent_id as parentId,
        warehouse_id as warehouseId,
        status,
        capacity_units as capacityUnits,
        barcode,
        sort_order as sortOrder,
        created_at as createdAt,
        updated_at as updatedAt
      FROM storage_locations
      WHERE id = ?
      LIMIT 1
    `).get(locationId) as LocationRow | undefined;
  }

  private assertParentExists(parentId: string | null) {
    if (!parentId) return;
    const parent = this.getLocation(parentId);
    if (!parent) throw new Error('الموقع الأب غير موجود');
    if (parent.status === 'archived') throw new Error('لا يمكن الربط بموقع مؤرشف');
  }

  private assertWarehouseExists(warehouseId: string | null) {
    if (!warehouseId) return;
    const warehouse = db.prepare(`SELECT id FROM warehouses WHERE id = ? LIMIT 1`).get(warehouseId) as { id: string } | undefined;
    if (!warehouse) throw new Error('المخزن المرتبط غير موجود');
  }

  private assertParentIsNotDescendant(locationId: string, parentId: string | null) {
    if (!parentId) return;
    if (locationId === parentId) throw new Error('لا يمكن جعل الموقع أبًا لنفسه');
    const descendant = db.prepare(`
      WITH RECURSIVE descendants(id) AS (
        SELECT id FROM storage_locations WHERE parent_id = ?
        UNION ALL
        SELECT sl.id FROM storage_locations sl JOIN descendants d ON sl.parent_id = d.id
      )
      SELECT 1 FROM descendants WHERE id = ? LIMIT 1
    `).get(locationId, parentId);
    if (descendant) throw new Error('لا يمكن نقل الموقع أسفل أحد فروعه');
  }

  private assertCanArchive(locationId: string) {
    const stock = db.prepare(`
      WITH RECURSIVE target_locations(id) AS (
        SELECT id FROM storage_locations WHERE id = ?
        UNION ALL
        SELECT sl.id FROM storage_locations sl JOIN target_locations tl ON sl.parent_id = tl.id
      )
      SELECT COALESCE(SUM(pl.quantity), 0) as quantity
      FROM product_locations pl
      JOIN target_locations tl ON tl.id = pl.location_id
    `).get(locationId) as { quantity: number } | undefined;
    if (Math.abs(Number(stock?.quantity ?? 0)) > 0.0001) {
      throw new Error('لا يمكن أرشفة موقع يحتوي على مخزون');
    }
  }

  createLocation(input: {
    code: string;
    name: string;
    type: StorageLocationType;
    parentId?: string | null;
    warehouseId?: string | null;
    status?: StorageLocationStatus | null;
    capacityUnits?: number | null;
    barcode?: string | null;
    sortOrder?: number | null;
  }) {
    const code = requiredText(input.code, 'كود الموقع مطلوب').toUpperCase();
    const name = requiredText(input.name, 'اسم الموقع مطلوب');
    const type = normalizeType(input.type);
    const parentId = cleanText(input.parentId);
    const warehouseId = cleanText(input.warehouseId);
    const status = normalizeStatus(input.status, 'active');
    const capacityUnits = optionalNumber(input.capacityUnits);
    if (capacityUnits !== null && capacityUnits < 0) throw new Error('سعة الموقع لا يمكن أن تكون سالبة');
    const sortOrder = optionalNumber(input.sortOrder) ?? 0;

    return withTransaction(() => {
      this.assertParentExists(parentId);
      this.assertWarehouseExists(warehouseId);
      const createdAt = new Date().toISOString();
      const locationId = crypto.randomUUID();
      db.prepare(`
        INSERT INTO storage_locations (
          id, code, name, type, parent_id, warehouse_id, status,
          capacity_units, barcode, sort_order, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        locationId,
        code,
        name,
        type,
        parentId,
        warehouseId,
        status,
        capacityUnits,
        cleanText(input.barcode),
        sortOrder,
        createdAt,
        createdAt
      );
      const location = this.getLocation(locationId);
      if (!location) throw new Error('تعذر قراءة الموقع بعد الإنشاء');
      return mapLocation(location);
    });
  }

  updateLocation(input: {
    locationId: string;
    code?: string | null;
    name?: string | null;
    type?: StorageLocationType | null;
    parentId?: string | null;
    warehouseId?: string | null;
    status?: StorageLocationStatus | null;
    capacityUnits?: number | null;
    barcode?: string | null;
    sortOrder?: number | null;
  }) {
    const locationId = requiredText(input.locationId, 'معرف الموقع مطلوب');
    return withTransaction(() => {
      const current = this.getLocation(locationId);
      if (!current) throw new Error('الموقع غير موجود');
      const nextParentId = input.parentId === undefined ? current.parentId : cleanText(input.parentId);
      const nextWarehouseId = input.warehouseId === undefined ? current.warehouseId : cleanText(input.warehouseId);
      this.assertParentExists(nextParentId);
      this.assertWarehouseExists(nextWarehouseId);
      this.assertParentIsNotDescendant(locationId, nextParentId);

      const nextStatus = input.status == null ? current.status : normalizeStatus(input.status, current.status);
      if (nextStatus === 'archived' && current.status !== 'archived') this.assertCanArchive(locationId);
      const capacityUnits = input.capacityUnits === undefined ? current.capacityUnits : optionalNumber(input.capacityUnits);
      if (capacityUnits !== null && Number(capacityUnits) < 0) throw new Error('سعة الموقع لا يمكن أن تكون سالبة');
      const updatedAt = new Date().toISOString();
      db.prepare(`
        UPDATE storage_locations
        SET code = ?,
            name = ?,
            type = ?,
            parent_id = ?,
            warehouse_id = ?,
            status = ?,
            capacity_units = ?,
            barcode = ?,
            sort_order = ?,
            updated_at = ?
        WHERE id = ?
      `).run(
        input.code == null ? current.code : requiredText(input.code, 'كود الموقع مطلوب').toUpperCase(),
        input.name == null ? current.name : requiredText(input.name, 'اسم الموقع مطلوب'),
        input.type == null ? current.type : normalizeType(input.type),
        nextParentId,
        nextWarehouseId,
        nextStatus,
        capacityUnits,
        input.barcode === undefined ? current.barcode : cleanText(input.barcode),
        input.sortOrder === undefined ? current.sortOrder : optionalNumber(input.sortOrder) ?? 0,
        updatedAt,
        locationId
      );
      const updated = this.getLocation(locationId);
      if (!updated) throw new Error('تعذر قراءة الموقع بعد التحديث');
      return mapLocation(updated);
    });
  }

  archiveLocation(input: { locationId: string }) {
    const locationId = requiredText(input.locationId, 'معرف الموقع مطلوب');
    return withTransaction(() => {
      const current = this.getLocation(locationId);
      if (!current) throw new Error('الموقع غير موجود');
      this.assertCanArchive(locationId);
      const updatedAt = new Date().toISOString();
      db.prepare(`UPDATE storage_locations SET status = 'archived', updated_at = ? WHERE id = ?`).run(updatedAt, locationId);
      const updated = this.getLocation(locationId);
      if (!updated) throw new Error('تعذر قراءة الموقع بعد الأرشفة');
      return mapLocation(updated);
    });
  }

  getLocationTree() {
    const rows = db.prepare(`
      SELECT
        id,
        code,
        name,
        type,
        parent_id as parentId,
        warehouse_id as warehouseId,
        status,
        capacity_units as capacityUnits,
        barcode,
        sort_order as sortOrder,
        created_at as createdAt,
        updated_at as updatedAt
      FROM storage_locations
      WHERE status <> 'archived'
      ORDER BY sort_order ASC, code ASC
    `).all() as LocationRow[];

    const byId = new Map<string, StorageLocation>();
    const roots: StorageLocation[] = [];
    for (const row of rows) {
      byId.set(row.id, { ...mapLocation(row), children: [] });
    }
    for (const location of byId.values()) {
      if (location.parentId && byId.has(location.parentId)) {
        byId.get(location.parentId)?.children?.push(location);
      } else {
        roots.push(location);
      }
    }
    return roots;
  }

  getLocationByCode(code: string) {
    const cleanCode = requiredText(code, 'كود الموقع مطلوب').toUpperCase();
    const row = db.prepare(`
      SELECT
        id,
        code,
        name,
        type,
        parent_id as parentId,
        warehouse_id as warehouseId,
        status,
        capacity_units as capacityUnits,
        barcode,
        sort_order as sortOrder,
        created_at as createdAt,
        updated_at as updatedAt
      FROM storage_locations
      WHERE code = ?
      LIMIT 1
    `).get(cleanCode) as LocationRow | undefined;
    return row ? mapLocation(row) : null;
  }
}

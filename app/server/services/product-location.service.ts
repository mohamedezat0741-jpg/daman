import crypto from 'node:crypto';
import { db, withTransaction } from '../db/database.js';
import type { ProductBestPickResult, ProductLocation } from '../../shared/types/domain.js';
import { InventoryLocationMovementService } from './inventory-location-movement.service.js';

type ProductLocationRow = {
  id: string;
  productId: string;
  locationId: string;
  quantity: number;
  reservedQuantity: number;
  damagedQuantity: number;
  availableQuantity: number;
  isPrimary: number;
  pickPriority: number;
  lastCountedAt: string | null;
  createdAt: string;
  updatedAt: string;
  locationCode: string | null;
  locationName: string | null;
  locationType: ProductLocation['locationType'];
};

function cleanId(value: unknown) {
  return String(value ?? '').trim();
}

function cleanText(value: unknown) {
  const cleaned = String(value ?? '').trim();
  return cleaned || null;
}

function optionalNumber(value: unknown) {
  if (value === undefined || value === null || value === '') return null;
  const number = Number(value);
  if (!Number.isFinite(number)) throw new Error('قيمة رقمية غير صالحة');
  return number;
}

function mapProductLocation(row: ProductLocationRow): ProductLocation {
  return {
    id: row.id,
    productId: row.productId,
    locationId: row.locationId,
    quantity: Number(row.quantity ?? 0),
    reservedQuantity: Number(row.reservedQuantity ?? 0),
    damagedQuantity: Number(row.damagedQuantity ?? 0),
    availableQuantity: Number(row.availableQuantity ?? 0),
    isPrimary: Number(row.isPrimary ?? 0) === 1,
    pickPriority: Number(row.pickPriority ?? 100),
    lastCountedAt: row.lastCountedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    locationCode: row.locationCode,
    locationName: row.locationName,
    locationType: row.locationType
  };
}

export class ProductLocationService {
  constructor(private readonly movementService = new InventoryLocationMovementService()) {}

  private assertProductExists(productId: string) {
    const product = db.prepare(`SELECT id FROM products WHERE id = ? LIMIT 1`).get(productId) as { id: string } | undefined;
    if (!product) throw new Error('المنتج غير موجود');
  }

  private assertLocationActive(locationId: string) {
    const location = db.prepare(`SELECT id, status FROM storage_locations WHERE id = ? LIMIT 1`).get(locationId) as { id: string; status: string } | undefined;
    if (!location) throw new Error('الموقع غير موجود');
    if (location.status !== 'active') throw new Error('لا يمكن ربط منتج بموقع غير نشط أو مؤرشف');
  }

  private getRawProductLocation(productId: string, locationId: string) {
    return db.prepare(`
      SELECT
        pl.id,
        pl.product_id as productId,
        pl.location_id as locationId,
        pl.quantity,
        pl.reserved_quantity as reservedQuantity,
        pl.damaged_quantity as damagedQuantity,
        pl.quantity - pl.reserved_quantity - pl.damaged_quantity as availableQuantity,
        pl.is_primary as isPrimary,
        pl.pick_priority as pickPriority,
        pl.last_counted_at as lastCountedAt,
        pl.created_at as createdAt,
        pl.updated_at as updatedAt,
        sl.code as locationCode,
        sl.name as locationName,
        sl.type as locationType
      FROM product_locations pl
      JOIN storage_locations sl ON sl.id = pl.location_id
      WHERE pl.product_id = ? AND pl.location_id = ?
      LIMIT 1
    `).get(productId, locationId) as ProductLocationRow | undefined;
  }

  private ensureEmptyLocation(productId: string, locationId: string, createdAt: string) {
    const existing = this.getRawProductLocation(productId, locationId);
    if (existing) return existing;
    const hasPrimary = db.prepare(`SELECT 1 FROM product_locations WHERE product_id = ? AND is_primary = 1 LIMIT 1`).get(productId);
    db.prepare(`
      INSERT INTO product_locations (
        id, product_id, location_id, quantity, reserved_quantity, damaged_quantity,
        is_primary, pick_priority, last_counted_at, created_at, updated_at
      ) VALUES (?, ?, ?, 0, 0, 0, ?, 100, NULL, ?, ?)
    `).run(crypto.randomUUID(), productId, locationId, hasPrimary ? 0 : 1, createdAt, createdAt);
    return this.getRawProductLocation(productId, locationId);
  }

  private getInventoryQuantity(productId: string) {
    const row = db.prepare(`
      SELECT COALESCE(SUM(qty_on_hand), 0) as quantity
      FROM inventory_balances
      WHERE product_id = ?
    `).get(productId) as { quantity: number } | undefined;
    return Number(row?.quantity ?? 0);
  }

  private getAssignedQuantity(productId: string) {
    const row = db.prepare(`
      SELECT COALESCE(SUM(quantity), 0) as quantity
      FROM product_locations
      WHERE product_id = ?
    `).get(productId) as { quantity: number } | undefined;
    return Number(row?.quantity ?? 0);
  }

  calculateUnassignedStock(productId: string) {
    const cleanProductId = cleanId(productId);
    if (!cleanProductId) throw new Error('معرف المنتج مطلوب');
    this.assertProductExists(cleanProductId);
    return this.getInventoryQuantity(cleanProductId) - this.getAssignedQuantity(cleanProductId);
  }

  assignProductLocation(input: {
    productId: string;
    locationId: string;
    quantity?: number | null;
    reservedQuantity?: number | null;
    damagedQuantity?: number | null;
    isPrimary?: boolean | null;
    pickPriority?: number | null;
    lastCountedAt?: string | null;
    actorUserId?: string | null;
    reason?: string | null;
  }) {
    const productId = cleanId(input.productId);
    const locationId = cleanId(input.locationId);
    if (!productId) throw new Error('معرف المنتج مطلوب');
    if (!locationId) throw new Error('معرف الموقع مطلوب');

    return withTransaction(() => {
      this.assertProductExists(productId);
      this.assertLocationActive(locationId);
      const now = new Date().toISOString();
      const desiredQuantity = optionalNumber(input.quantity);
      let current = this.getRawProductLocation(productId, locationId);

      if (!current) {
        current = this.ensureEmptyLocation(productId, locationId, now);
      }
      if (!current) throw new Error('تعذر تجهيز موقع المنتج');

      if (desiredQuantity !== null) {
        if (desiredQuantity < 0) throw new Error('كمية موقع المنتج لا يمكن أن تكون سالبة');
        const delta = desiredQuantity - Number(current.quantity ?? 0);
        if (delta > 0.0001) {
          this.movementService.recordMovement({
            productId,
            toLocationId: locationId,
            quantity: delta,
            movementType: 'audit_adjustment',
            reason: cleanText(input.reason) ?? 'Assign product to location',
            referenceType: 'product_location',
            referenceId: current.id,
            actorUserId: input.actorUserId
          });
        } else if (delta < -0.0001) {
          this.movementService.recordMovement({
            productId,
            fromLocationId: locationId,
            quantity: Math.abs(delta),
            movementType: 'audit_adjustment',
            reason: cleanText(input.reason) ?? 'Reduce product location assignment',
            referenceType: 'product_location',
            referenceId: current.id,
            actorUserId: input.actorUserId
          });
        }
      }

      const refreshed = this.getRawProductLocation(productId, locationId);
      if (!refreshed) throw new Error('موقع المنتج غير موجود بعد الحركة');
      const reservedQuantity = optionalNumber(input.reservedQuantity);
      const damagedQuantity = optionalNumber(input.damagedQuantity);
      const nextReserved = reservedQuantity === null ? Number(refreshed.reservedQuantity ?? 0) : reservedQuantity;
      const nextDamaged = damagedQuantity === null ? Number(refreshed.damagedQuantity ?? 0) : damagedQuantity;
      if (nextReserved < 0 || nextDamaged < 0) throw new Error('الكميات المحجوزة أو التالفة لا يمكن أن تكون سالبة');
      if (nextReserved + nextDamaged > Number(refreshed.quantity ?? 0) + 0.0001) {
        throw new Error('المحجوز والتالف لا يمكن أن يتجاوزا كمية الموقع');
      }

      if (input.isPrimary === true) {
        db.prepare(`UPDATE product_locations SET is_primary = 0 WHERE product_id = ?`).run(productId);
      }

      db.prepare(`
        UPDATE product_locations
        SET reserved_quantity = ?,
            damaged_quantity = ?,
            is_primary = COALESCE(?, is_primary),
            pick_priority = COALESCE(?, pick_priority),
            last_counted_at = COALESCE(?, last_counted_at),
            updated_at = ?
        WHERE id = ?
      `).run(
        nextReserved,
        nextDamaged,
        input.isPrimary === undefined || input.isPrimary === null ? null : (input.isPrimary ? 1 : 0),
        optionalNumber(input.pickPriority),
        cleanText(input.lastCountedAt),
        now,
        refreshed.id
      );

      const updated = this.getRawProductLocation(productId, locationId);
      if (!updated) throw new Error('تعذر قراءة موقع المنتج بعد الحفظ');
      return mapProductLocation(updated);
    });
  }

  transferProductLocation(input: {
    productId: string;
    fromLocationId: string;
    toLocationId: string;
    quantity: number;
    actorUserId?: string | null;
    reason?: string | null;
    referenceType?: string | null;
    referenceId?: string | null;
  }) {
    return withTransaction(() => {
      const result = this.movementService.recordMovement({
        productId: input.productId,
        fromLocationId: input.fromLocationId,
        toLocationId: input.toLocationId,
        quantity: input.quantity,
        movementType: 'transfer',
        reason: cleanText(input.reason) ?? 'Location transfer',
        referenceType: input.referenceType ?? 'product_location_transfer',
        referenceId: input.referenceId,
        actorUserId: input.actorUserId
      });
      const from = this.getRawProductLocation(cleanId(input.productId), cleanId(input.fromLocationId));
      const to = this.getRawProductLocation(cleanId(input.productId), cleanId(input.toLocationId));
      return {
        ...result,
        from: from ? mapProductLocation(from) : null,
        to: to ? mapProductLocation(to) : null
      };
    });
  }

  salePick(input: {
    productId: string;
    locationId: string;
    quantity: number;
    actorUserId?: string | null;
    referenceType?: string | null;
    referenceId?: string | null;
    reason?: string | null;
    createdAt?: string | null;
  }) {
    return this.movementService.salePick(input);
  }

  returnIn(input: {
    productId: string;
    locationId: string;
    quantity: number;
    actorUserId?: string | null;
    referenceType?: string | null;
    referenceId?: string | null;
    reason?: string | null;
    createdAt?: string | null;
  }) {
    return this.movementService.returnIn(input);
  }

  damage(input: {
    productId: string;
    locationId: string;
    quantity: number;
    actorUserId?: string | null;
    referenceType?: string | null;
    referenceId?: string | null;
    reason?: string | null;
    createdAt?: string | null;
  }) {
    return this.movementService.damage(input);
  }

  auditAdjustment(input: {
    productId: string;
    fromLocationId?: string | null;
    toLocationId?: string | null;
    quantity: number;
    actorUserId?: string | null;
    referenceType?: string | null;
    referenceId?: string | null;
    reason?: string | null;
    createdAt?: string | null;
  }) {
    return this.movementService.auditAdjustment(input);
  }

  getProductLocations(productId: string) {
    const cleanProductId = cleanId(productId);
    if (!cleanProductId) throw new Error('معرف المنتج مطلوب');
    this.assertProductExists(cleanProductId);
    return (db.prepare(`
      SELECT
        pl.id,
        pl.product_id as productId,
        pl.location_id as locationId,
        pl.quantity,
        pl.reserved_quantity as reservedQuantity,
        pl.damaged_quantity as damagedQuantity,
        pl.quantity - pl.reserved_quantity - pl.damaged_quantity as availableQuantity,
        pl.is_primary as isPrimary,
        pl.pick_priority as pickPriority,
        pl.last_counted_at as lastCountedAt,
        pl.created_at as createdAt,
        pl.updated_at as updatedAt,
        sl.code as locationCode,
        sl.name as locationName,
        sl.type as locationType
      FROM product_locations pl
      JOIN storage_locations sl ON sl.id = pl.location_id
      WHERE pl.product_id = ?
      ORDER BY pl.is_primary DESC, pl.pick_priority ASC, sl.sort_order ASC, sl.code ASC
    `).all(cleanProductId) as ProductLocationRow[]).map(mapProductLocation);
  }

  getBestPickLocation(productId: string, quantity = 1): ProductBestPickResult {
    const cleanProductId = cleanId(productId);
    const requestedQuantity = Number(quantity ?? 1);
    if (!cleanProductId) throw new Error('معرف المنتج مطلوب');
    if (!Number.isFinite(requestedQuantity) || requestedQuantity <= 0) throw new Error('كمية السحب غير صالحة');
    this.assertProductExists(cleanProductId);
    const rows = db.prepare(`
      SELECT
        pl.id,
        pl.product_id as productId,
        pl.location_id as locationId,
        pl.quantity,
        pl.reserved_quantity as reservedQuantity,
        pl.damaged_quantity as damagedQuantity,
        pl.quantity - pl.reserved_quantity - pl.damaged_quantity as availableQuantity,
        pl.is_primary as isPrimary,
        pl.pick_priority as pickPriority,
        pl.last_counted_at as lastCountedAt,
        pl.created_at as createdAt,
        pl.updated_at as updatedAt,
        sl.code as locationCode,
        sl.name as locationName,
        sl.type as locationType
      FROM product_locations pl
      JOIN storage_locations sl ON sl.id = pl.location_id
      WHERE pl.product_id = ?
        AND sl.status = 'active'
        AND (pl.quantity - pl.reserved_quantity - pl.damaged_quantity) > 0
      ORDER BY pl.is_primary DESC, pl.pick_priority ASC, (pl.quantity - pl.reserved_quantity - pl.damaged_quantity) DESC, sl.sort_order ASC, sl.code ASC
    `).all(cleanProductId) as ProductLocationRow[];

    let remaining = requestedQuantity;
    const picks: ProductBestPickResult['picks'] = [];
    for (const row of rows) {
      if (remaining <= 0.0001) break;
      const available = Math.max(0, Number(row.availableQuantity ?? 0));
      if (available <= 0) continue;
      const pickQty = Math.min(available, remaining);
      picks.push({
        locationId: row.locationId,
        locationCode: row.locationCode ?? row.locationId,
        locationName: row.locationName,
        qty: Math.round(pickQty * 10000) / 10000
      });
      remaining = Math.max(0, remaining - pickQty);
    }

    const missingQty = Math.round(Math.max(0, remaining) * 10000) / 10000;
    const canFulfill = missingQty <= 0.0001;
    const activeLocationCount = rows.length || Number((db.prepare(`
      SELECT COUNT(*) as count
      FROM product_locations pl
      JOIN storage_locations sl ON sl.id = pl.location_id
      WHERE pl.product_id = ? AND sl.status = 'active'
    `).get(cleanProductId) as { count?: number } | undefined)?.count ?? 0);
    const reason = canFulfill
      ? (picks.length > 1 ? 'split_pick_ready' : 'best_pick_ready')
      : picks.length
        ? 'insufficient_available_quantity'
        : activeLocationCount > 0
          ? 'no_available_location_quantity'
          : 'no_active_location';

    return {
      productId: cleanProductId,
      requestedQty: requestedQuantity,
      canFulfill,
      picks,
      missingQty,
      reason
    };
  }
}

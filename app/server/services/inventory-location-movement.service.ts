import crypto from 'node:crypto';
import { db, withTransaction } from '../db/database.js';
import type { InventoryLocationMovement, InventoryLocationMovementType } from '../../shared/types/domain.js';

const MOVEMENT_TYPES: InventoryLocationMovementType[] = [
  'purchase_receive',
  'sale_pick',
  'transfer',
  'restock',
  'return_in',
  'damage',
  'audit_adjustment'
];

type ProductLocationStockRow = {
  id: string;
  quantity: number;
  reservedQuantity: number;
  damagedQuantity: number;
  availableQuantity: number;
};

type MovementRow = {
  id: string;
  productId: string;
  fromLocationId: string | null;
  toLocationId: string | null;
  quantity: number;
  movementType: InventoryLocationMovementType;
  reason: string | null;
  referenceType: string | null;
  referenceId: string | null;
  actorUserId: string | null;
  createdAt: string;
};

function cleanId(value: unknown) {
  return String(value ?? '').trim();
}

function optionalId(value: unknown) {
  const cleaned = cleanId(value);
  return cleaned || null;
}

function cleanText(value: unknown) {
  const cleaned = String(value ?? '').trim();
  return cleaned || null;
}

function normalizeQuantity(value: unknown) {
  const quantity = Number(value ?? 0);
  if (!Number.isFinite(quantity) || quantity <= 0) throw new Error('كمية حركة الموقع يجب أن تكون أكبر من صفر');
  return quantity;
}

function normalizeMovementType(value: unknown): InventoryLocationMovementType {
  const movementType = String(value ?? '').trim() as InventoryLocationMovementType;
  if (!MOVEMENT_TYPES.includes(movementType)) throw new Error('نوع حركة الموقع غير مدعوم');
  return movementType;
}

function defaultReason(movementType: InventoryLocationMovementType) {
  return {
    purchase_receive: 'Location purchase receive',
    sale_pick: 'POS sale pick',
    transfer: 'Location transfer',
    restock: 'Location restock',
    return_in: 'Return stock into location',
    damage: 'Mark location stock as damaged',
    audit_adjustment: 'Location audit adjustment'
  }[movementType];
}

function defaultReferenceId(productId: string, fromLocationId: string | null, toLocationId: string | null) {
  return [productId, fromLocationId ?? '', toLocationId ?? ''].join(':');
}

function mapMovement(row: MovementRow): InventoryLocationMovement {
  return {
    id: row.id,
    productId: row.productId,
    fromLocationId: row.fromLocationId,
    toLocationId: row.toLocationId,
    quantity: Number(row.quantity ?? 0),
    movementType: row.movementType,
    reason: row.reason,
    referenceType: row.referenceType,
    referenceId: row.referenceId,
    actorUserId: row.actorUserId,
    createdAt: row.createdAt
  };
}

export class InventoryLocationMovementService {
  private assertProductExists(productId: string) {
    const product = db.prepare(`SELECT id FROM products WHERE id = ? LIMIT 1`).get(productId) as { id: string } | undefined;
    if (!product) throw new Error('المنتج غير موجود');
  }

  private assertLocationUsable(locationId: string) {
    const location = db.prepare(`SELECT id, status FROM storage_locations WHERE id = ? LIMIT 1`).get(locationId) as { id: string; status: string } | undefined;
    if (!location) throw new Error('الموقع غير موجود');
    if (location.status !== 'active') throw new Error('لا يمكن استخدام موقع غير نشط أو مؤرشف');
  }

  private getProductLocation(productId: string, locationId: string) {
    return db.prepare(`
      SELECT
        id,
        quantity,
        reserved_quantity as reservedQuantity,
        damaged_quantity as damagedQuantity,
        quantity - reserved_quantity - damaged_quantity as availableQuantity
      FROM product_locations
      WHERE product_id = ? AND location_id = ?
      LIMIT 1
    `).get(productId, locationId) as ProductLocationStockRow | undefined;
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

  private calculateUnassignedStock(productId: string) {
    return this.getInventoryQuantity(productId) - this.getAssignedQuantity(productId);
  }

  private assertProductLocationSafe(productId: string, locationId: string) {
    const row = this.getProductLocation(productId, locationId);
    if (!row) return;
    const quantity = Number(row.quantity ?? 0);
    const reserved = Number(row.reservedQuantity ?? 0);
    const damaged = Number(row.damagedQuantity ?? 0);
    if (quantity < -0.0001 || reserved < -0.0001 || damaged < -0.0001) {
      throw new Error('Location stock quantities cannot be negative');
    }
    if (reserved + damaged > quantity + 0.0001) {
      throw new Error('Reserved and damaged location quantities cannot exceed total quantity');
    }
  }

  private ensureTargetProductLocation(productId: string, locationId: string, createdAt: string) {
    const existing = this.getProductLocation(productId, locationId);
    if (existing) return existing;
    const hasPrimary = db.prepare(`SELECT 1 FROM product_locations WHERE product_id = ? AND is_primary = 1 LIMIT 1`).get(productId);
    const id = crypto.randomUUID();
    db.prepare(`
      INSERT INTO product_locations (
        id, product_id, location_id, quantity, reserved_quantity, damaged_quantity,
        is_primary, pick_priority, last_counted_at, created_at, updated_at
      ) VALUES (?, ?, ?, 0, 0, 0, ?, 100, NULL, ?, ?)
    `).run(id, productId, locationId, hasPrimary ? 0 : 1, createdAt, createdAt);
    return this.getProductLocation(productId, locationId);
  }

  recordMovement(input: {
    productId: string;
    fromLocationId?: string | null;
    toLocationId?: string | null;
    quantity: number;
    movementType: InventoryLocationMovementType;
    reason?: string | null;
    referenceType?: string | null;
    referenceId?: string | null;
    actorUserId?: string | null;
    createdAt?: string | null;
  }) {
    const productId = cleanId(input.productId);
    if (!productId) throw new Error('معرف المنتج مطلوب لحركة الموقع');
    const fromLocationId = optionalId(input.fromLocationId);
    const toLocationId = optionalId(input.toLocationId);
    const movementType = normalizeMovementType(input.movementType);
    const quantity = normalizeQuantity(input.quantity);
    if (!fromLocationId && !toLocationId) throw new Error('حدد موقع مصدر أو وجهة لحركة الموقع');
    if (fromLocationId && toLocationId && fromLocationId === toLocationId) throw new Error('لا يمكن نقل المخزون إلى نفس الموقع');
    if (movementType === 'damage' && (!fromLocationId || toLocationId)) throw new Error('حركة التلف يجب أن تكون من موقع واحد فقط');
    if (movementType === 'sale_pick' && !fromLocationId) throw new Error('حركة البيع يجب أن تحدد موقع السحب');

    return withTransaction(() => {
      this.assertProductExists(productId);
      if (fromLocationId) this.assertLocationUsable(fromLocationId);
      if (toLocationId) this.assertLocationUsable(toLocationId);

      const createdAt = cleanText(input.createdAt) ?? new Date().toISOString();

      if (fromLocationId) {
        const source = this.getProductLocation(productId, fromLocationId);
        if (!source) throw new Error('لا يوجد رصيد لهذا المنتج في موقع المصدر');
        const available = Number(source.availableQuantity ?? 0);
        if (available + 0.0001 < quantity) throw new Error('الكمية المطلوبة أكبر من المتاح في موقع المصدر');
        if (movementType === 'damage') {
          db.prepare(`
            UPDATE product_locations
            SET damaged_quantity = damaged_quantity + ?, updated_at = ?
            WHERE id = ?
          `).run(quantity, createdAt, source.id);
        } else {
          db.prepare(`
            UPDATE product_locations
            SET quantity = quantity - ?, updated_at = ?
            WHERE id = ?
          `).run(quantity, createdAt, source.id);
        }
        this.assertProductLocationSafe(productId, fromLocationId);
      }

      if (toLocationId) {
        if (!fromLocationId) {
          const unassigned = this.calculateUnassignedStock(productId);
          if (unassigned + 0.0001 < quantity) throw new Error('لا توجد كمية غير مخصصة كافية لهذا الموقع');
        }
        const target = this.ensureTargetProductLocation(productId, toLocationId, createdAt);
        if (!target) throw new Error('تعذر تجهيز موقع المنتج');
        db.prepare(`
          UPDATE product_locations
          SET quantity = quantity + ?, updated_at = ?
          WHERE id = ?
        `).run(quantity, createdAt, target.id);
        this.assertProductLocationSafe(productId, toLocationId);
      }

      const movementId = crypto.randomUUID();
      const reason = cleanText(input.reason) ?? defaultReason(movementType);
      const referenceType = cleanText(input.referenceType) ?? movementType;
      const referenceId = cleanText(input.referenceId) ?? defaultReferenceId(productId, fromLocationId, toLocationId);
      db.prepare(`
        INSERT INTO inventory_location_movements (
          id, product_id, from_location_id, to_location_id, quantity, movement_type,
          reason, reference_type, reference_id, actor_user_id, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        movementId,
        productId,
        fromLocationId,
        toLocationId,
        quantity,
        movementType,
        reason,
        referenceType,
        referenceId,
        cleanText(input.actorUserId),
        createdAt
      );

      return { movementId, createdAt };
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
    return this.recordMovement({
      productId: input.productId,
      fromLocationId: input.locationId,
      quantity: input.quantity,
      movementType: 'sale_pick',
      reason: input.reason ?? 'POS sale pick',
      referenceType: input.referenceType ?? 'sale',
      referenceId: input.referenceId,
      actorUserId: input.actorUserId,
      createdAt: input.createdAt
    });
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
    return this.recordMovement({
      productId: input.productId,
      toLocationId: input.locationId,
      quantity: input.quantity,
      movementType: 'return_in',
      reason: input.reason ?? 'Return stock into location',
      referenceType: input.referenceType ?? 'return',
      referenceId: input.referenceId,
      actorUserId: input.actorUserId,
      createdAt: input.createdAt
    });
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
    return this.recordMovement({
      productId: input.productId,
      fromLocationId: input.locationId,
      quantity: input.quantity,
      movementType: 'damage',
      reason: input.reason ?? 'Mark location stock as damaged',
      referenceType: input.referenceType ?? 'inventory_location_damage',
      referenceId: input.referenceId,
      actorUserId: input.actorUserId,
      createdAt: input.createdAt
    });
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
    return this.recordMovement({
      productId: input.productId,
      fromLocationId: input.fromLocationId,
      toLocationId: input.toLocationId,
      quantity: input.quantity,
      movementType: 'audit_adjustment',
      reason: input.reason ?? 'Location audit adjustment',
      referenceType: input.referenceType ?? 'inventory_audit',
      referenceId: input.referenceId,
      actorUserId: input.actorUserId,
      createdAt: input.createdAt
    });
  }

  reverseMovement(input: { movementId: string; actorUserId?: string | null; reason?: string | null }) {
    const movementId = cleanId(input.movementId);
    if (!movementId) throw new Error('معرف حركة الموقع مطلوب');

    return withTransaction(() => {
      const existing = db.prepare(`
        SELECT
          id,
          product_id as productId,
          from_location_id as fromLocationId,
          to_location_id as toLocationId,
          quantity,
          movement_type as movementType,
          reason,
          reference_type as referenceType,
          reference_id as referenceId,
          actor_user_id as actorUserId,
          created_at as createdAt
        FROM inventory_location_movements
        WHERE id = ?
        LIMIT 1
      `).get(movementId) as MovementRow | undefined;
      if (!existing) throw new Error('حركة الموقع غير موجودة');

      const alreadyReversed = db.prepare(`
        SELECT 1 FROM inventory_location_movements
        WHERE reference_type = 'inventory_location_movement' AND reference_id = ?
        LIMIT 1
      `).get(movementId);
      if (alreadyReversed) throw new Error('تم عكس هذه الحركة من قبل');

      if (existing.movementType === 'damage') {
        const sourceId = existing.fromLocationId;
        if (!sourceId) throw new Error('حركة التلف الأصلية لا تحتوي على موقع');
        const source = this.getProductLocation(existing.productId, sourceId);
        if (!source || Number(source.damagedQuantity ?? 0) + 0.0001 < Number(existing.quantity ?? 0)) {
          throw new Error('لا توجد كمية تالفة كافية لعكس الحركة');
        }
        const createdAt = new Date().toISOString();
        db.prepare(`
          UPDATE product_locations
          SET damaged_quantity = damaged_quantity - ?, updated_at = ?
          WHERE id = ?
        `).run(existing.quantity, createdAt, source.id);
        const reverseId = crypto.randomUUID();
        db.prepare(`
          INSERT INTO inventory_location_movements (
            id, product_id, from_location_id, to_location_id, quantity, movement_type,
            reason, reference_type, reference_id, actor_user_id, created_at
          ) VALUES (?, ?, ?, NULL, ?, 'audit_adjustment', ?, 'inventory_location_movement', ?, ?, ?)
        `).run(
          reverseId,
          existing.productId,
          sourceId,
          existing.quantity,
          cleanText(input.reason) ?? 'Reverse damage movement',
          movementId,
          cleanText(input.actorUserId),
          createdAt
        );
        return { movementId: reverseId, reversedMovementId: movementId, createdAt };
      }

      const reverse = this.recordMovement({
        productId: existing.productId,
        fromLocationId: existing.toLocationId,
        toLocationId: existing.fromLocationId,
        quantity: existing.quantity,
        movementType: 'audit_adjustment',
        reason: cleanText(input.reason) ?? 'Reverse inventory location movement',
        referenceType: 'inventory_location_movement',
        referenceId: movementId,
        actorUserId: input.actorUserId
      });
      return { ...reverse, reversedMovementId: movementId };
    });
  }

  listMovementsByProduct(productId: string) {
    const cleanProductId = cleanId(productId);
    if (!cleanProductId) throw new Error('معرف المنتج مطلوب');
    return (db.prepare(`
      SELECT
        id,
        product_id as productId,
        from_location_id as fromLocationId,
        to_location_id as toLocationId,
        quantity,
        movement_type as movementType,
        reason,
        reference_type as referenceType,
        reference_id as referenceId,
        actor_user_id as actorUserId,
        created_at as createdAt
      FROM inventory_location_movements
      WHERE product_id = ?
      ORDER BY created_at DESC
      LIMIT 250
    `).all(cleanProductId) as MovementRow[]).map(mapMovement);
  }

  listMovementsByLocation(locationId: string) {
    const cleanLocationId = cleanId(locationId);
    if (!cleanLocationId) throw new Error('معرف الموقع مطلوب');
    return (db.prepare(`
      SELECT
        id,
        product_id as productId,
        from_location_id as fromLocationId,
        to_location_id as toLocationId,
        quantity,
        movement_type as movementType,
        reason,
        reference_type as referenceType,
        reference_id as referenceId,
        actor_user_id as actorUserId,
        created_at as createdAt
      FROM inventory_location_movements
      WHERE from_location_id = ? OR to_location_id = ?
      ORDER BY created_at DESC
      LIMIT 250
    `).all(cleanLocationId, cleanLocationId) as MovementRow[]).map(mapMovement);
  }
}

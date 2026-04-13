import { BaseRepository } from './base.repository.js';

export class InventoryRepository extends BaseRepository {
  ensureAvailable(productId: string, warehouseId: string, qty: number) {
    const row = this.db.prepare(`
      SELECT qty_on_hand FROM inventory_balances WHERE product_id = ? AND warehouse_id = ?
    `).get(productId, warehouseId) as { qty_on_hand?: number } | undefined;
    if (!row || (row.qty_on_hand ?? 0) < qty) {
      throw new Error(`المخزون غير كافٍ للمنتج ${productId}`);
    }
  }

  moveOut(params: {
    warehouseId: string;
    productId: string;
    qty: number;
    refType: string;
    refId: string;
    userId: string;
    createdAt: string;
  }) {
    this.db.prepare(`
      INSERT INTO inventory_balances (id, warehouse_id, product_id, qty_on_hand, qty_reserved)
      VALUES (?, ?, ?, ?, 0)
      ON CONFLICT(warehouse_id, product_id) DO UPDATE SET qty_on_hand = inventory_balances.qty_on_hand + excluded.qty_on_hand
    `).run(crypto.randomUUID(), params.warehouseId, params.productId, -params.qty);

    this.db.prepare(`
      INSERT INTO inventory_movements (
        id, warehouse_id, product_id, movement_type, qty_delta, ref_type, ref_id, cost_snapshot, created_at, created_by
      ) VALUES (?, ?, ?, 'sale_out', ?, ?, ?, 0, ?, ?)
    `).run(
      crypto.randomUUID(),
      params.warehouseId,
      params.productId,
      -params.qty,
      params.refType,
      params.refId,
      params.createdAt,
      params.userId
    );
  }

  moveIn(params: {
    warehouseId: string;
    productId: string;
    qty: number;
    refType: string;
    refId: string;
    userId: string;
    createdAt: string;
  }) {
    this.db.prepare(`
      INSERT INTO inventory_balances (id, warehouse_id, product_id, qty_on_hand, qty_reserved)
      VALUES (?, ?, ?, ?, 0)
      ON CONFLICT(warehouse_id, product_id) DO UPDATE SET qty_on_hand = qty_on_hand + excluded.qty_on_hand
    `).run(crypto.randomUUID(), params.warehouseId, params.productId, params.qty);

    this.db.prepare(`
      INSERT INTO inventory_movements (
        id, warehouse_id, product_id, movement_type, qty_delta, ref_type, ref_id, cost_snapshot, created_at, created_by
      ) VALUES (?, ?, ?, 'return_in', ?, ?, ?, 0, ?, ?)
    `).run(
      crypto.randomUUID(),
      params.warehouseId,
      params.productId,
      params.qty,
      params.refType,
      params.refId,
      params.createdAt,
      params.userId
    );
  }
}

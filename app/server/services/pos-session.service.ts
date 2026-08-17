import { db } from '../db/database.js';
import type { PosSessionBlockReason, PosSessionContext } from '../../shared/types/pos.js';

export class PosSessionService {
  getContext(input: { userId: string }): PosSessionContext {
    const user = db.prepare(`
      SELECT id, full_name as fullName, username
      FROM users
      WHERE id = ?
      LIMIT 1
    `).get(input.userId) as { id: string; fullName?: string | null; username?: string | null } | undefined;

    if (!user) {
      throw new Error('المستخدم الحالي غير موجود');
    }

    const openDrawer = db.prepare(`
      SELECT ds.id, ds.cashbox_id as cashboxId, cb.name as cashboxName
      FROM drawer_sessions ds
      LEFT JOIN cashboxes cb ON cb.id = ds.cashbox_id
      WHERE ds.opened_by = ? AND ds.status = 'open'
      ORDER BY ds.opened_at DESC
      LIMIT 1
    `).get(input.userId) as { id: string; cashboxId: string | null; cashboxName: string | null } | undefined;

    const blockedReasons: PosSessionBlockReason[] = [];
    if (!openDrawer) blockedReasons.push('drawer_required');
    if (openDrawer && !openDrawer.cashboxId) blockedReasons.push('cashbox_missing');

    const context: PosSessionContext = {
      userId: user.id,
      cashierName: user.fullName || user.username || user.id,
      storeId: 'store-main',
      storeName: 'Main Store',
      warehouseId: 'wh-main',
      warehouseName: 'Main Warehouse',
      cashboxId: openDrawer?.cashboxId ?? null,
      cashboxName: openDrawer?.cashboxName ?? null,
      drawerSessionId: openDrawer?.id ?? null,
      drawerStatus: openDrawer ? 'open' : 'closed',
      allowedChannels: {
        cash: !!openDrawer?.cashboxId,
        card: true,
        wallet: true,
        machine: true,
        credit: true
      },
      blockedReasons,
      canSell: true
    };

    return context;
  }
}

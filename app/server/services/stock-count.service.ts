import crypto from 'node:crypto';
import ExcelJS from 'exceljs';
import { db, withTransaction } from '../db/database.js';
import { AuditService } from './audit.service.js';
import { PermissionService } from './permission.service.js';

type StockCountSessionRow = { id: string; session_no: string; warehouse_id: string; status: string; note?: string | null; created_at: string; posted_at?: string | null; created_by?: string | null; posted_by?: string | null };
type StockCountLineRow = { product_id: string; counted_qty: number; variance_qty: number };

export class StockCountService {
  constructor(private readonly auditService = new AuditService(), private readonly permissionService = new PermissionService()) {}

  private ensureSession(sessionId: string) {
    const row = db.prepare(`SELECT * FROM stock_count_sessions WHERE id = ?`).get(sessionId) as StockCountSessionRow | undefined;
    if (!row) throw new Error('جلسة الجرد غير موجودة');
    return row;
  }

  private writeLines(sessionId: string, warehouseId: string, lines: Array<{ productId: string; countedQty: number }>) {
    db.prepare(`DELETE FROM stock_count_lines WHERE session_id = ?`).run(sessionId);
    const insertLine = db.prepare(`
      INSERT INTO stock_count_lines (id, session_id, product_id, expected_qty, counted_qty, variance_qty)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    const expectedStmt = db.prepare(`SELECT COALESCE(qty_on_hand, 0) as qty FROM inventory_balances WHERE warehouse_id = ? AND product_id = ?`);
    for (const line of lines) {
      const expected = (expectedStmt.get(warehouseId, line.productId) as { qty: number } | undefined)?.qty ?? 0;
      const counted = Number(line.countedQty ?? 0);
      insertLine.run(crypto.randomUUID(), sessionId, line.productId, expected, counted, counted - expected);
    }
  }

  createSession(input: {
    warehouseId: string;
    actorUserId: string;
    note?: string;
    lines: Array<{ productId: string; countedQty: number }>;
  }) {
    this.permissionService.ensure(input.actorUserId, 'stock_count', 'create', 'ليس لديك صلاحية إنشاء جلسة جرد');
    if (!input.lines.length) throw new Error('جلسة الجرد تحتاج أصنافًا');
    return withTransaction(() => {
      const createdAt = new Date().toISOString();
      const sessionId = crypto.randomUUID();
      const sessionNo = `STK-${Date.now()}`;
      db.prepare(`
        INSERT INTO stock_count_sessions (id, session_no, warehouse_id, status, note, created_at, created_by)
        VALUES (?, ?, ?, 'draft', ?, ?, ?)
      `).run(sessionId, sessionNo, input.warehouseId, input.note?.trim() || null, createdAt, input.actorUserId);
      this.writeLines(sessionId, input.warehouseId, input.lines);
      this.auditService.record({
        actorUserId: input.actorUserId,
        actionType: 'stock_count.created',
        moduleKey: 'Stock Count',
        entityType: 'stock_count_session',
        entityId: sessionId,
        metadata: { sessionNo, lines: input.lines.length },
        createdAt
      });
      return { sessionId, sessionNo, createdAt };
    });
  }

  updateSession(input: { sessionId: string; actorUserId: string; note?: string; lines: Array<{ productId: string; countedQty: number }> }) {
    this.permissionService.ensure(input.actorUserId, 'stock_count', 'edit', 'ليس لديك صلاحية تعديل جلسة جرد');
    if (!input.lines.length) throw new Error('الجلسة تحتاج أسطرًا');
    return withTransaction(() => {
      const session = this.ensureSession(input.sessionId);
      if (session.status === 'posted') throw new Error('لا يمكن تعديل جلسة مرحلة');
      db.prepare(`UPDATE stock_count_sessions SET status = 'draft', note = ? WHERE id = ?`).run(input.note?.trim() || null, input.sessionId);
      this.writeLines(input.sessionId, session.warehouse_id, input.lines);
      const createdAt = new Date().toISOString();
      this.auditService.record({
        actorUserId: input.actorUserId,
        actionType: 'stock_count.updated',
        moduleKey: 'Stock Count',
        entityType: 'stock_count_session',
        entityId: input.sessionId,
        metadata: { sessionNo: session.session_no, lines: input.lines.length },
        createdAt
      });
      return { sessionId: input.sessionId };
    });
  }

  approveSession(input: { sessionId: string; actorUserId: string }) {
    this.permissionService.ensure(input.actorUserId, 'stock_count', 'approve', 'ليس لديك صلاحية اعتماد الجرد');
    return withTransaction(() => {
      const session = this.ensureSession(input.sessionId);
      if (session.status === 'posted') throw new Error('الجلسة مُرحلة بالفعل');
      db.prepare(`UPDATE stock_count_sessions SET status = 'approved' WHERE id = ?`).run(input.sessionId);
      const createdAt = new Date().toISOString();
      this.auditService.record({
        actorUserId: input.actorUserId,
        actionType: 'stock_count.approved',
        moduleKey: 'Stock Count',
        entityType: 'stock_count_session',
        entityId: input.sessionId,
        metadata: { sessionNo: session.session_no },
        createdAt
      });
      return { sessionId: input.sessionId, status: 'approved' };
    });
  }

  recountSession(input: { sessionId: string; actorUserId: string }) {
    this.permissionService.ensure(input.actorUserId, 'stock_count', 'create', 'ليس لديك صلاحية إنشاء إعادة عد');
    return withTransaction(() => {
      const session = this.ensureSession(input.sessionId);
      const lines = db.prepare(`SELECT product_id as productId, counted_qty as countedQty FROM stock_count_lines WHERE session_id = ? ORDER BY rowid ASC`).all(input.sessionId) as Array<{ productId: string; countedQty: number }>;
      if (!lines.length) throw new Error('الجلسة لا تحتوي على أسطر');
      const createdAt = new Date().toISOString();
      const newSessionId = crypto.randomUUID();
      const newSessionNo = `STK-${Date.now()}`;
      db.prepare(`
        INSERT INTO stock_count_sessions (id, session_no, warehouse_id, status, note, created_at, created_by)
        VALUES (?, ?, ?, 'draft', ?, ?, ?)
      `).run(newSessionId, newSessionNo, session.warehouse_id, `إعادة عدّ من ${session.session_no}`, createdAt, input.actorUserId);
      this.writeLines(newSessionId, session.warehouse_id, lines);
      this.auditService.record({
        actorUserId: input.actorUserId,
        actionType: 'stock_count.recount_created',
        moduleKey: 'Stock Count',
        entityType: 'stock_count_session',
        entityId: newSessionId,
        metadata: { sourceSessionNo: session.session_no, sessionNo: newSessionNo },
        createdAt
      });
      return { sessionId: newSessionId, sessionNo: newSessionNo };
    });
  }

  postSession(input: { sessionId: string; actorUserId: string }) {
    this.permissionService.ensure(input.actorUserId, 'stock_count', 'post', 'ليس لديك صلاحية ترحيل الجرد');
    return withTransaction(() => {
      const session = this.ensureSession(input.sessionId);
      if (session.status === 'posted') throw new Error('جلسة الجرد مُرحلة بالفعل');
      const lines = db.prepare(`SELECT product_id, counted_qty, variance_qty FROM stock_count_lines WHERE session_id = ?`).all(input.sessionId) as StockCountLineRow[];
      if (!lines.length) throw new Error('جلسة الجرد فارغة');
      const postedAt = new Date().toISOString();
      for (const line of lines) {
        db.prepare(`
          INSERT INTO inventory_balances (id, warehouse_id, product_id, qty_on_hand, qty_reserved)
          VALUES (?, ?, ?, ?, 0)
          ON CONFLICT(warehouse_id, product_id) DO UPDATE SET qty_on_hand = excluded.qty_on_hand
        `).run(crypto.randomUUID(), session.warehouse_id, line.product_id, Number(line.counted_qty));
        if (Number(line.variance_qty) !== 0) {
          db.prepare(`
            INSERT INTO inventory_movements (
              id, warehouse_id, product_id, movement_type, qty_delta, ref_type, ref_id, cost_snapshot, created_at, created_by
            ) VALUES (?, ?, ?, 'stock_count_adjustment', ?, 'stock_count', ?, 0, ?, ?)
          `).run(crypto.randomUUID(), session.warehouse_id, line.product_id, Number(line.variance_qty), input.sessionId, postedAt, input.actorUserId);
        }
      }

      db.prepare(`UPDATE stock_count_sessions SET status = 'posted', posted_at = ?, posted_by = ? WHERE id = ?`).run(postedAt, input.actorUserId, input.sessionId);
      this.auditService.record({
        actorUserId: input.actorUserId,
        actionType: 'stock_count.posted',
        moduleKey: 'Stock Count',
        entityType: 'stock_count_session',
        entityId: input.sessionId,
        metadata: { sessionNo: session.session_no, lines: lines.length },
        createdAt: postedAt
      });
      return { sessionId: input.sessionId, postedAt, varianceLines: lines.filter((line) => Number(line.variance_qty) !== 0).length };
    });
  }

  async exportSessionSheet(input: { sessionId: string; actorUserId: string; filePath: string }) {
    this.permissionService.ensure(input.actorUserId, 'stock_count', 'export', 'ليس لديك صلاحية تصدير ورقة الجرد');
    const session = this.ensureSession(input.sessionId);
    const lines = db.prepare(`
      SELECT scl.product_id as productId, p.sku, p.name, scl.expected_qty as expectedQty, scl.counted_qty as countedQty, scl.variance_qty as varianceQty
      FROM stock_count_lines scl
      JOIN products p ON p.id = scl.product_id
      WHERE scl.session_id = ?
      ORDER BY p.name ASC
    `).all(input.sessionId) as Array<{ productId: string; sku: string; name: string; expectedQty: number; countedQty: number; varianceQty: number }>;
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Stock Count');
    sheet.columns = [
      { header: 'Product ID', key: 'productId', width: 40 },
      { header: 'SKU', key: 'sku', width: 18 },
      { header: 'Name', key: 'name', width: 32 },
      { header: 'Expected Qty', key: 'expectedQty', width: 14 },
      { header: 'Counted Qty', key: 'countedQty', width: 14 },
      { header: 'Variance', key: 'varianceQty', width: 12 }
    ];
    lines.forEach((line) => sheet.addRow(line));
    await workbook.xlsx.writeFile(input.filePath);
    this.auditService.record({
      actorUserId: input.actorUserId,
      actionType: 'stock_count.exported',
      moduleKey: 'Stock Count',
      entityType: 'stock_count_session',
      entityId: input.sessionId,
      metadata: { filePath: input.filePath, sessionNo: session.session_no },
      createdAt: new Date().toISOString()
    });
    return { filePath: input.filePath };
  }

  async importSessionSheet(input: { sessionId: string; actorUserId: string; filePath: string }) {
    this.permissionService.ensure(input.actorUserId, 'stock_count', 'import', 'ليس لديك صلاحية استيراد ورقة الجرد');
    const session = this.ensureSession(input.sessionId);
    if (session.status === 'posted') throw new Error('لا يمكن استيراد ملف إلى جلسة مرحلة');
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.readFile(input.filePath);
    const sheet = workbook.worksheets[0];
    if (!sheet) throw new Error('ملف الجرد فارغ');
    const lines: Array<{ productId: string; countedQty: number }> = [];
    for (let rowIndex = 2; rowIndex <= sheet.rowCount; rowIndex += 1) {
      const row = sheet.getRow(rowIndex);
      const productId = String(row.getCell(1).value ?? '').trim();
      if (!productId) continue;
      const countedQty = Number(row.getCell(5).value ?? 0);
      if (!Number.isFinite(countedQty)) continue;
      lines.push({ productId, countedQty });
    }
    if (!lines.length) throw new Error('لم يتم العثور على أسطر صالحة داخل ملف الجرد');
    return this.updateSession({ sessionId: input.sessionId, actorUserId: input.actorUserId, note: session.note ?? undefined, lines });
  }
}

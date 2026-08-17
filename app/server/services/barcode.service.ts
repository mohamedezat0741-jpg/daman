import { db, withTransaction } from '../db/database.js';
import { AuditService } from './audit.service.js';
import { PermissionService } from './permission.service.js';

const BARCODE_TYPES = new Set(['EAN13', 'CODE128', 'QR']);

function padNumeric(value: number, length: number) {
  return String(value).padStart(length, '0');
}

function calculateEan13CheckDigit(base12: string) {
  const digits = base12.split('').map(Number);
  const sum = digits.reduce((acc, digit, index) => acc + digit * (index % 2 === 0 ? 1 : 3), 0);
  return (10 - (sum % 10)) % 10;
}

export class BarcodeService {
  constructor(
    private readonly auditService = new AuditService(),
    private readonly permissionService = new PermissionService()
  ) {}

  validate(type: string, code: string) {
    if (!BARCODE_TYPES.has(type)) throw new Error(`نوع باركود غير مدعوم: ${type}`);
    if (!code.trim()) throw new Error('الباركود فارغ');
    return true;
  }

  normalizeScannerInput(raw: string) {
    return raw.replace(/\s+/g, '').trim();
  }

  private getConfig() {
    const row = db.prepare(`SELECT value_json FROM app_settings WHERE key = 'barcode.config'`).get() as { value_json?: string } | undefined;
    const parsed = row?.value_json ? JSON.parse(row.value_json) : {};
    return {
      prefix: String(parsed.prefix ?? '6223000').replace(/\D/g, '').slice(0, 7) || '6223000',
      next: Math.max(1, Number(parsed.next ?? 1)),
      paperType: parsed.paperType ?? 'A4',
      defaultQty: Math.max(1, Number(parsed.defaultQty ?? 1))
    };
  }

  saveConfig(input: { prefix: string; next: number; paperType?: 'A4' | 'thermal80'; defaultQty?: number; actorUserId: string }) {
    this.permissionService.ensure(input.actorUserId, 'barcode', 'manage', 'ليس لديك صلاحية إدارة مركز الباركود');
    const next = Math.max(1, Number(input.next ?? 1));
    const value = {
      prefix: String(input.prefix ?? '').replace(/\D/g, '').slice(0, 7) || '6223000',
      next,
      paperType: input.paperType ?? 'A4',
      defaultQty: Math.max(1, Number(input.defaultQty ?? 1))
    };
    db.prepare(`
      INSERT INTO app_settings (key, value_json, updated_at)
      VALUES ('barcode.config', ?, ?)
      ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at
    `).run(JSON.stringify(value), new Date().toISOString());
    this.auditService.record({
      actorUserId: input.actorUserId,
      actionType: 'barcode.config_saved',
      moduleKey: 'barcode',
      entityType: 'setting',
      entityId: 'barcode.config',
      metadata: value,
      createdAt: new Date().toISOString()
    });
    return value;
  }

  generateMissingBarcodes(input: { limit?: number; actorUserId: string }) {
    this.permissionService.ensure(input.actorUserId, 'barcode', 'manage', 'ليس لديك صلاحية إنشاء باركودات جديدة');
    return withTransaction(() => {
      const config = this.getConfig();
      const rows = db.prepare(`
        SELECT p.id, p.name
        FROM products p
        LEFT JOIN product_barcodes pb ON pb.product_id = p.id AND pb.is_primary = 1
        WHERE pb.id IS NULL
        ORDER BY p.name ASC
        LIMIT ?
      `).all(Math.max(1, Number(input.limit ?? 200))) as Array<{ id: string; name: string }>;
      let next = config.next;
      for (const row of rows) {
        const base12 = `${config.prefix}${padNumeric(next, Math.max(1, 12 - config.prefix.length))}`.slice(0, 12);
        const code = `${base12}${calculateEan13CheckDigit(base12)}`;
        db.prepare(`INSERT INTO product_barcodes (id, product_id, code, code_type, is_primary) VALUES (?, ?, ?, 'EAN13', 1)`).run(crypto.randomUUID(), row.id, code);
        next += 1;
      }
      this.saveConfig({ ...config, next, actorUserId: input.actorUserId });
      return { generated: rows.length, next, rows };
    });
  }

  getOverview(search = '') {
    const config = this.getConfig();
    const like = `%${search.trim()}%`;
    const products = db.prepare(`
      SELECT p.id, p.sku, p.name, COALESCE(pb.code, '') as barcode, p.price_retail as price
      FROM products p
      LEFT JOIN product_barcodes pb ON pb.product_id = p.id AND pb.is_primary = 1
      WHERE p.name LIKE ? OR p.sku LIKE ? OR COALESCE(pb.code, '') LIKE ?
      ORDER BY p.name ASC
      LIMIT 250
    `).all(like, like, like);
    const missingCount = db.prepare(`
      SELECT COUNT(*) as count
      FROM products p
      LEFT JOIN product_barcodes pb ON pb.product_id = p.id AND pb.is_primary = 1
      WHERE pb.id IS NULL
    `).get() as { count: number };
    return { config, products, missingCount: missingCount.count ?? 0 };
  }

  buildLabels(input: { selections: Array<{ productId: string; qty: number }>; paperType?: 'A4' | 'thermal80' }) {
    if (!input.selections.length) throw new Error('اختر منتجًا واحدًا على الأقل');
    const labels: Array<{ productName: string; sku: string; barcode: string; price: number }> = [];
    for (const selection of input.selections) {
      const row = db.prepare(`
        SELECT p.name as productName, p.sku, p.price_retail as price, COALESCE(pb.code, '') as barcode
        FROM products p
        LEFT JOIN product_barcodes pb ON pb.product_id = p.id AND pb.is_primary = 1
        WHERE p.id = ?
      `).get(selection.productId) as { productName: string; sku: string; price: number; barcode: string } | undefined;
      if (!row) continue;
      const qty = Math.max(1, Number(selection.qty ?? 1));
      for (let i = 0; i < qty; i += 1) labels.push(row);
    }
    return { paperType: input.paperType ?? 'A4', labels };
  }
}

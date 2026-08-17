import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { db, getDataDir, withTransaction } from '../db/database.js';
import { AuditService } from './audit.service.js';
import { PermissionService } from './permission.service.js';

function nowIso() {
  return new Date().toISOString();
}

type MediaKind = 'image' | 'video';
type VariantType = 'general' | 'size' | 'color' | 'edition' | 'package';

const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp']);
const VIDEO_EXTENSIONS = new Set(['.mp4', '.webm', '.mov']);
const MAX_IMAGES = 5;
const MAX_VIDEOS = 1;
const MAX_VIDEO_SECONDS = 30;
const MAX_VIDEO_BYTES = 20 * 1024 * 1024;

function normalizeAssetPath(assetPath: string) {
  return String(assetPath ?? '').trim();
}

function resolveMediaKind(assetPath: string): MediaKind {
  const ext = path.extname(assetPath).toLowerCase();
  if (IMAGE_EXTENSIONS.has(ext)) return 'image';
  if (VIDEO_EXTENSIONS.has(ext)) return 'video';
  throw new Error('نوع الملف غير مدعوم. استخدم صور PNG/JPG/WEBP أو فيديو MP4/WEBM/MOV.');
}

function probeVideoDurationSeconds(assetPath: string) {
  try {
    const out = execFileSync('ffprobe', [
      '-v', 'error',
      '-show_entries', 'format=duration',
      '-of', 'default=noprint_wrappers=1:nokey=1',
      assetPath
    ], { encoding: 'utf8' }).trim();
    const duration = Number(out);
    if (!Number.isFinite(duration) || duration <= 0) throw new Error('تعذر قراءة مدة الفيديو. استخدم ملف فيديو صالح.');
    return duration;
  } catch (error) {
    const message = String((error as Error)?.message ?? error ?? '');
    if (message.includes('ENOENT')) {
      throw new Error('ffprobe غير متوفر. ثبّت FFmpeg/ffprobe قبل إضافة فيديوهات المنتجات.');
    }
    throw error;
  }
}

// Phase 116B: server-side image-attach session — links picked image files to products by SKU/barcode and
// attaches ONLY the cached files after explicit approval. File paths NEVER leave the main process.
interface ProductImageAttachMappingRecord {
  mappingId: string;
  filePath: string;       // server-side only — never returned to the renderer
  fileName: string;
  extension: string;
  size: number;
  productId?: string;
  sku?: string;
  barcode?: string;
  productName?: string;
  confidence: 'high' | 'medium' | 'low';
  reason: 'sku_match' | 'barcode_match' | 'name_only' | 'product_not_found' | 'max_images_reached' | 'invalid_extension' | 'invalid_size' | 'ambiguous';
  status: 'matched' | 'needs_review' | 'blocked';
}
interface ProductImageAttachSessionRecord {
  id: string;
  actorUserId: string;
  mappings: ProductImageAttachMappingRecord[];
  createdAtMs: number;
  expiresAtMs: number;
  consumed: boolean;
}

export class ProductMediaService {
  private static readonly IMAGE_ATTACH_SESSION_TTL_MS = 15 * 60 * 1000;
  private static readonly IMAGE_ATTACH_MAX_BYTES = 20 * 1024 * 1024;
  private readonly imageAttachSessions = new Map<string, ProductImageAttachSessionRecord>();

  constructor(
    private readonly auditService = new AuditService(),
    private readonly permissionService = new PermissionService()
  ) {}

  // Opportunistic cleanup only — no background interval/timer.
  private pruneImageAttachSessions(nowMs: number): void {
    for (const [id, session] of this.imageAttachSessions) {
      if (session.consumed || nowMs > session.expiresAtMs) this.imageAttachSessions.delete(id);
    }
  }

  // Conservative filename → product matching. Exact SKU = high/matched; unique barcode = medium/matched;
  // a single name LIKE hit = low/needs_review (NOT auto-attached); anything else = blocked.
  private resolveProductForImageName(fileName: string): Pick<ProductImageAttachMappingRecord, 'productId' | 'sku' | 'barcode' | 'productName' | 'confidence' | 'reason' | 'status'> {
    const stem = fileName.replace(/\.[^.]+$/, '').trim();
    if (!stem) return { confidence: 'low', reason: 'product_not_found', status: 'blocked' };
    const bySku = db.prepare(`SELECT id, name, sku FROM products WHERE sku = ? LIMIT 2`).all(stem) as Array<{ id: string; name: string; sku: string }>;
    if (bySku.length === 1) return { productId: bySku[0].id, sku: bySku[0].sku, productName: bySku[0].name, confidence: 'high', reason: 'sku_match', status: 'matched' };
    if (bySku.length > 1) return { confidence: 'low', reason: 'ambiguous', status: 'blocked' };
    const byBarcode = db.prepare(`SELECT p.id, p.name, p.sku FROM product_barcodes b JOIN products p ON p.id = b.product_id WHERE b.barcode = ? LIMIT 2`).all(stem) as Array<{ id: string; name: string; sku: string }>;
    if (byBarcode.length === 1) return { productId: byBarcode[0].id, sku: byBarcode[0].sku, barcode: stem, productName: byBarcode[0].name, confidence: 'medium', reason: 'barcode_match', status: 'matched' };
    if (byBarcode.length > 1) return { confidence: 'low', reason: 'ambiguous', status: 'blocked' };
    const byName = db.prepare(`SELECT id, name, sku FROM products WHERE name LIKE ? LIMIT 2`).all(`%${stem}%`) as Array<{ id: string; name: string; sku: string }>;
    if (byName.length === 1) return { productId: byName[0].id, sku: byName[0].sku, productName: byName[0].name, confidence: 'low', reason: 'name_only', status: 'needs_review' };
    return { confidence: 'low', reason: 'product_not_found', status: 'blocked' };
  }

  // Analyze picked image files: cache paths server-side, match to products, return SAFE mappings only
  // (no file paths, no productId).
  async analyzeImageAttachSession(filePaths: string[], actorUserId: string) {
    this.permissionService.ensure(actorUserId, 'products', 'edit', 'ليس لديك صلاحية ربط صور المنتجات');
    const nowMs = Date.now();
    this.pruneImageAttachSessions(nowMs);
    const id = crypto.randomUUID();
    const records: ProductImageAttachMappingRecord[] = [];
    for (const filePath of filePaths) {
      const fileName = path.basename(filePath);
      const extension = path.extname(fileName).toLowerCase();
      let size = -1;
      try { size = fs.statSync(filePath).size; } catch { size = -1; }
      const base = { mappingId: crypto.randomUUID(), filePath, fileName, extension, size };
      if (!IMAGE_EXTENSIONS.has(extension)) { records.push({ ...base, confidence: 'low', reason: 'invalid_extension', status: 'blocked' }); continue; }
      if (size <= 0 || size > ProductMediaService.IMAGE_ATTACH_MAX_BYTES) { records.push({ ...base, confidence: 'low', reason: 'invalid_size', status: 'blocked' }); continue; }
      const match = this.resolveProductForImageName(fileName);
      if (match.status === 'matched' && match.productId && this.getCounts(match.productId).imagesCount >= MAX_IMAGES) {
        records.push({ ...base, ...match, reason: 'max_images_reached', status: 'blocked' });
        continue;
      }
      records.push({ ...base, ...match });
    }
    const expiresAtMs = nowMs + ProductMediaService.IMAGE_ATTACH_SESSION_TTL_MS;
    this.imageAttachSessions.set(id, { id, actorUserId, mappings: records, createdAtMs: nowMs, expiresAtMs, consumed: false });
    return {
      imageAttachSessionId: id,
      mappings: records.map((m) => ({ mappingId: m.mappingId, fileName: m.fileName, extension: m.extension, size: m.size, sku: m.sku, barcode: m.barcode, productName: m.productName, confidence: m.confidence, reason: m.reason, status: m.status })),
      expiresAt: new Date(expiresAtMs).toISOString(),
    };
  }

  // Execute: attach ONLY approved + matched mappings of the cached session via addProductMedia. No new
  // picker, no renderer paths. blocked/needs_review/un-approved rows are skipped.
  async executeImageAttachSession(imageAttachSessionId: string, approvedMappingIds: string[], actorUserId: string): Promise<{ blocked: true; reason: string } | { attached: number; skipped: Array<{ mappingId: string; reason: string }>; blocked: number; errors: Array<{ mappingId: string; message: string }> }> {
    this.permissionService.ensure(actorUserId, 'products', 'edit', 'ليس لديك صلاحية ربط صور المنتجات');
    const nowMs = Date.now();
    this.pruneImageAttachSessions(nowMs);
    const session = this.imageAttachSessions.get(imageAttachSessionId);
    if (!session) return { blocked: true, reason: 'session_not_found' };
    if (session.consumed) return { blocked: true, reason: 'session_consumed' };
    if (nowMs > session.expiresAtMs) {
      this.imageAttachSessions.delete(imageAttachSessionId);
      return { blocked: true, reason: 'session_expired' };
    }
    const approved = new Set(Array.isArray(approvedMappingIds) ? approvedMappingIds : []);
    let attached = 0;
    const skipped: Array<{ mappingId: string; reason: string }> = [];
    const errors: Array<{ mappingId: string; message: string }> = [];
    for (const mapping of session.mappings) {
      if (!approved.has(mapping.mappingId)) continue;
      if (mapping.status !== 'matched' || !mapping.productId) { skipped.push({ mappingId: mapping.mappingId, reason: mapping.reason }); continue; }
      if (!fs.existsSync(mapping.filePath)) { skipped.push({ mappingId: mapping.mappingId, reason: 'file_missing' }); continue; }
      try {
        this.addProductMedia({ productId: mapping.productId, assetPaths: [mapping.filePath], actorUserId });
        attached += 1;
      } catch {
        errors.push({ mappingId: mapping.mappingId, message: 'attach_failed' });
      }
    }
    session.consumed = true;
    this.imageAttachSessions.delete(imageAttachSessionId);
    return { attached, skipped, blocked: session.mappings.filter((m) => m.status === 'blocked').length, errors };
  }

  private getManagedMediaRoot() {
    const dir = path.join(getDataDir(), 'product-media');
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  }

  private toPortablePath(filePath: string) {
    return filePath.split(path.sep).join('/');
  }

  private isManagedAssetPath(assetPath: string) {
    const normalized = path.resolve(assetPath);
    const root = path.resolve(this.getManagedMediaRoot());
    return normalized === root || normalized.startsWith(`${root}${path.sep}`);
  }

  private ensureManagedCopy(productId: string, assetPath: string) {
    const resolved = path.resolve(assetPath);
    if (!fs.existsSync(resolved)) throw new Error('الملف المحدد غير موجود');
    if (this.isManagedAssetPath(resolved)) return resolved;
    const ext = path.extname(resolved).toLowerCase();
    const fileName = `${Date.now()}-${crypto.randomUUID()}${ext}`;
    const productDir = path.join(this.getManagedMediaRoot(), productId);
    fs.mkdirSync(productDir, { recursive: true });
    const target = path.join(productDir, fileName);
    fs.copyFileSync(resolved, target);
    return target;
  }

  private deleteManagedAssetIfUnused(assetPath: string) {
    const normalized = path.resolve(assetPath);
    if (!this.isManagedAssetPath(normalized) || !fs.existsSync(normalized)) return;
    const refs = db.prepare(`SELECT COUNT(*) as count FROM product_marketing_assets WHERE asset_path = ?`).get(assetPath) as { count: number } | undefined;
    if (Number(refs?.count ?? 0) > 0) return;
    fs.rmSync(normalized, { force: true });
    const parent = path.dirname(normalized);
    if (parent !== this.getManagedMediaRoot() && fs.existsSync(parent) && fs.readdirSync(parent).length === 0) {
      fs.rmSync(parent, { recursive: true, force: true });
    }
  }

  migrateLegacyMediaToManagedStorage(actorUserId = 'system') {
    if (actorUserId !== 'system' && !String(actorUserId).startsWith('system-')) {
      this.permissionService.ensure(actorUserId, 'products', 'edit', 'ليس لديك صلاحية ترحيل وسائط المنتجات');
    }
    const rows = db.prepare(`SELECT id, product_id as productId, asset_path as assetPath FROM product_marketing_assets ORDER BY created_at ASC`).all() as Array<{ id: string; productId: string; assetPath: string }>;
    let migratedCount = 0;
    const migrated: Array<{ mediaId: string; from: string; to: string }> = [];
    return withTransaction(() => {
      for (const row of rows) {
        const currentPath = normalizeAssetPath(row.assetPath);
        if (!currentPath || this.isManagedAssetPath(currentPath) || !fs.existsSync(currentPath)) continue;
        const managedPath = this.ensureManagedCopy(row.productId, currentPath);
        db.prepare(`UPDATE product_marketing_assets SET asset_path = ? WHERE id = ?`).run(managedPath, row.id);
        db.prepare(`UPDATE product_images SET file_path = ? WHERE product_id = ? AND file_path = ?`).run(managedPath, row.productId, currentPath);
        migratedCount += 1;
        migrated.push({ mediaId: row.id, from: currentPath, to: managedPath });
      }
      if (migratedCount > 0) {
        this.auditService.record({
          actorUserId,
          actionType: 'product.media_migrated',
          moduleKey: 'products',
          entityType: 'product_media',
          entityId: 'bulk-migration',
          metadata: { migratedCount, migrated },
          createdAt: nowIso()
        });
      }
      return { migratedCount, migrated };
    });
  }

  private assertProductExists(productId: string) {
    const exists = db.prepare(`SELECT id FROM products WHERE id = ?`).get(productId) as { id: string } | undefined;
    if (!exists) throw new Error('الصنف غير موجود');
  }

  private getCounts(productId: string) {
    const row = db.prepare(`
      SELECT
        COALESCE(SUM(CASE WHEN asset_kind = 'image' THEN 1 ELSE 0 END), 0) as imagesCount,
        COALESCE(SUM(CASE WHEN asset_kind = 'video' THEN 1 ELSE 0 END), 0) as videosCount
      FROM product_marketing_assets
      WHERE product_id = ?
    `).get(productId) as { imagesCount: number; videosCount: number };
    return { imagesCount: Number(row?.imagesCount ?? 0), videosCount: Number(row?.videosCount ?? 0) };
  }

  private validateMediaFile(assetPath: string, mediaKind: MediaKind) {
    if (!fs.existsSync(assetPath)) throw new Error('الملف المحدد غير موجود');
    if (mediaKind === 'video') {
      const stat = fs.statSync(assetPath);
      if (stat.size > MAX_VIDEO_BYTES) throw new Error('الفيديو أكبر من الحد المسموح. الحد الحالي 20MB.');
      const duration = probeVideoDurationSeconds(assetPath);
      if (duration > MAX_VIDEO_SECONDS) throw new Error('الفيديو أطول من الحد المسموح. الحد الحالي 30 ثانية.');
      return { durationSeconds: Math.round(duration * 100) / 100 };
    }
    return { durationSeconds: null as number | null };
  }

  listProductMedia(productId: string) {
    this.assertProductExists(productId);
    return db.prepare(`
      SELECT id, product_id as productId, asset_path as assetPath, asset_kind as mediaKind,
             is_primary as isPrimary, sort_order as sortOrder, thumbnail_path as thumbnailPath,
             duration_seconds as durationSeconds, variant_type as variantType, variant_value as variantValue,
             caption, marketing_note as marketingNote, created_at as createdAt, created_by as createdBy
      FROM product_marketing_assets
      WHERE product_id = ?
      ORDER BY CASE variant_type WHEN 'general' THEN 0 WHEN 'size' THEN 1 WHEN 'color' THEN 2 WHEN 'edition' THEN 3 ELSE 4 END, is_primary DESC, sort_order ASC, created_at ASC
    `).all(productId);
  }

  addProductMedia(input: { productId: string; assetPaths: string[]; actorUserId: string; variantType?: VariantType; variantValue?: string | null; caption?: string | null; marketingNote?: string | null }) {
    this.permissionService.ensure(input.actorUserId, 'products', 'edit', 'ليس لديك صلاحية إضافة وسائط المنتجات');
    const assetPaths = Array.isArray(input.assetPaths) ? input.assetPaths.map(normalizeAssetPath).filter(Boolean) : [];
    if (!assetPaths.length) throw new Error('اختر صورة أو فيديو واحدًا على الأقل');
    const variantType = (String(input.variantType ?? 'general').trim() || 'general') as VariantType;
    if (!['general', 'size', 'color', 'edition', 'package'].includes(variantType)) throw new Error('نوع الربط التسويقي غير صالح');
    const variantValue = String(input.variantValue ?? '').trim() || null;
    const caption = String(input.caption ?? '').trim() || null;
    const marketingNote = String(input.marketingNote ?? '').trim() || null;
    if (variantType !== 'general' && !variantValue) throw new Error('أدخل قيمة الربط مثل الحجم أو اللون أو الإصدار');
    return withTransaction(() => {
      this.assertProductExists(input.productId);
      const counts = this.getCounts(input.productId);
      let imagesCount = counts.imagesCount;
      let videosCount = counts.videosCount;
      const now = nowIso();
      const currentMaxOrder = db.prepare(`SELECT COALESCE(MAX(sort_order), -1) as maxOrder FROM product_marketing_assets WHERE product_id = ?`).get(input.productId) as { maxOrder: number };
      let nextOrder = Number(currentMaxOrder?.maxOrder ?? -1) + 1;
      const inserted: Array<{ id: string; mediaKind: MediaKind; assetPath: string }> = [];

      for (const assetPath of assetPaths) {
        const mediaKind = resolveMediaKind(assetPath);
        const managedAssetPath = this.ensureManagedCopy(input.productId, assetPath);
        const portableAssetPath = this.toPortablePath(managedAssetPath);
        const { durationSeconds } = this.validateMediaFile(managedAssetPath, mediaKind);
        if (mediaKind === 'image') {
          if (imagesCount >= MAX_IMAGES) throw new Error(`الحد الأقصى لصور المنتج هو ${MAX_IMAGES} صور.`);
          imagesCount += 1;
        }
        if (mediaKind === 'video') {
          if (videosCount >= MAX_VIDEOS) throw new Error('يسمح بفيديو تسويقي قصير واحد فقط لكل منتج.');
          videosCount += 1;
        }
        const id = crypto.randomUUID();
        const shouldBePrimary = inserted.length === 0 && counts.imagesCount === 0 && counts.videosCount === 0 ? 1 : 0;
        db.prepare(`
          INSERT INTO product_marketing_assets (
            id, product_id, asset_path, asset_kind, is_primary, created_at, created_by, sort_order, thumbnail_path, duration_seconds,
            variant_type, variant_value, caption, marketing_note
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?)
        `).run(id, input.productId, portableAssetPath, mediaKind, shouldBePrimary, now, input.actorUserId, nextOrder++, durationSeconds, variantType, variantValue, caption, marketingNote);
        if (mediaKind === 'image') {
          db.prepare(`INSERT INTO product_images (id, product_id, file_path, sort_order) VALUES (?, ?, ?, ?)`).run(crypto.randomUUID(), input.productId, portableAssetPath, nextOrder - 1);
        }
        inserted.push({ id, mediaKind, assetPath: portableAssetPath });
      }

      this.auditService.record({
        actorUserId: input.actorUserId,
        actionType: 'product.media_added',
        moduleKey: 'products',
        entityType: 'product',
        entityId: input.productId,
        metadata: { inserted, variantType, variantValue, caption, marketingNote },
        createdAt: now
      });
      return { insertedCount: inserted.length, inserted };
    });
  }


  updateProductMediaMeta(input: { productId: string; mediaId: string; actorUserId: string; variantType?: VariantType; variantValue?: string | null; caption?: string | null; marketingNote?: string | null }) {
    return withTransaction(() => {
      this.assertProductExists(input.productId);
      const row = db.prepare(`SELECT id FROM product_marketing_assets WHERE id = ? AND product_id = ?`).get(input.mediaId, input.productId) as { id: string } | undefined;
      if (!row) throw new Error('الوسيط المطلوب غير موجود');
      const variantType = (String(input.variantType ?? 'general').trim() || 'general') as VariantType;
      if (!['general', 'size', 'color', 'edition', 'package'].includes(variantType)) throw new Error('نوع الربط التسويقي غير صالح');
      const variantValue = String(input.variantValue ?? '').trim() || null;
      const caption = String(input.caption ?? '').trim() || null;
      const marketingNote = String(input.marketingNote ?? '').trim() || null;
      if (variantType !== 'general' && !variantValue) throw new Error('أدخل قيمة الربط مثل الحجم أو اللون أو الإصدار');
      db.prepare(`
        UPDATE product_marketing_assets
        SET variant_type = ?, variant_value = ?, caption = ?, marketing_note = ?
        WHERE id = ? AND product_id = ?
      `).run(variantType, variantValue, caption, marketingNote, input.mediaId, input.productId);
      const now = nowIso();
      this.auditService.record({ actorUserId: input.actorUserId, actionType: 'product.media_meta_updated', moduleKey: 'products', entityType: 'product', entityId: input.productId, metadata: { mediaId: input.mediaId, variantType, variantValue, caption, marketingNote }, createdAt: now });
      return { mediaId: input.mediaId };
    });
  }

  setPrimaryMedia(input: { productId: string; mediaId: string; actorUserId: string }) {
    return withTransaction(() => {
      this.assertProductExists(input.productId);
      const row = db.prepare(`SELECT id, asset_path as assetPath FROM product_marketing_assets WHERE id = ? AND product_id = ?`).get(input.mediaId, input.productId) as { id: string; assetPath: string } | undefined;
      if (!row) throw new Error('الوسيط المطلوب غير موجود');
      db.prepare(`UPDATE product_marketing_assets SET is_primary = 0 WHERE product_id = ?`).run(input.productId);
      db.prepare(`UPDATE product_marketing_assets SET is_primary = 1 WHERE id = ?`).run(input.mediaId);
      const now = nowIso();
      this.auditService.record({ actorUserId: input.actorUserId, actionType: 'product.media_primary_changed', moduleKey: 'products', entityType: 'product', entityId: input.productId, metadata: { mediaId: input.mediaId, assetPath: row.assetPath }, createdAt: now });
      return { mediaId: input.mediaId };
    });
  }

  deleteProductMedia(input: { productId: string; mediaId: string; actorUserId: string }) {
    return withTransaction(() => {
      this.assertProductExists(input.productId);
      const row = db.prepare(`SELECT id, asset_path as assetPath, asset_kind as mediaKind, is_primary as isPrimary FROM product_marketing_assets WHERE id = ? AND product_id = ?`).get(input.mediaId, input.productId) as { id: string; assetPath: string; mediaKind: MediaKind; isPrimary: number } | undefined;
      if (!row) throw new Error('الوسيط المطلوب غير موجود');
      db.prepare(`DELETE FROM product_marketing_assets WHERE id = ?`).run(input.mediaId);
      if (row.mediaKind === 'image') {
        db.prepare(`DELETE FROM product_images WHERE product_id = ? AND file_path = ?`).run(input.productId, row.assetPath);
      }
      this.deleteManagedAssetIfUnused(row.assetPath);
      if (row.isPrimary) {
        const fallback = db.prepare(`SELECT id FROM product_marketing_assets WHERE product_id = ? ORDER BY asset_kind = 'image' DESC, sort_order ASC, created_at ASC LIMIT 1`).get(input.productId) as { id: string } | undefined;
        if (fallback) db.prepare(`UPDATE product_marketing_assets SET is_primary = 1 WHERE id = ?`).run(fallback.id);
      }
      const now = nowIso();
      this.auditService.record({ actorUserId: input.actorUserId, actionType: 'product.media_deleted', moduleKey: 'products', entityType: 'product', entityId: input.productId, metadata: { mediaId: input.mediaId, assetPath: row.assetPath, mediaKind: row.mediaKind }, createdAt: now });
      return { mediaId: input.mediaId };
    });
  }
}

// Mobile Compatibility Center — service layer.
// Orchestrates the read-model repository + the pure status/warning engine into typed, paginated, deterministic
// responses for the renderer. Read-only. No Dev DB writes, no products/prices/sales, no raw feed exposure.

import {
  MobileCompatibilityRepository,
  type DeviceRow,
  type ProductRow,
  type EdgeRow,
} from './mobile-compatibility.repository.js';
import { deriveStatus, evaluateWarnings, type CompatibilityWarning, type StatusView } from './compatibility-status.js';
import { MobileCompatibilityWorkspace, type WorkshopInput } from './mobile-compatibility.workspace.js';

const CATEGORY_LABEL_AR: Record<string, string> = {
  display_module_supplier: 'الشاشات',
  screen_protector_supplier: 'واقيات الشاشة والهيدروجيل',
  hydrogel_template_system: 'واقيات الشاشة والهيدروجيل',
  case_accessory_supplier: 'الجرابات',
  spare_parts_catalog: 'قطع الغيار الأخرى',
};

const MAX_LIMIT = 100;

function clampLimit(limit: unknown, fallback = 20): number {
  const n = Number(limit);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.min(Math.floor(n), MAX_LIMIT);
}

function clampOffset(offset: unknown): number {
  const n = Number(offset);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

export interface DeviceHit {
  catalogRowId: string;
  brand: string;
  commercialModel: string;
  networkVariant: string;
  modelCodes: string[];
  productClaimCount: number;
}

export interface ProductResult {
  partId: string;
  title: string;
  supplier: string;
  sku: string;
  category: string;
  categoryLabelAr: string;
  compatibilityType: string;
  productUrl: string;
  deviceCount: number;
  status: StatusView;
  warnings: CompatibilityWarning[];
}

export interface SearchResults {
  available: boolean;
  query: string;
  devices: DeviceHit[];
  products: ProductResult[];
}

function toDeviceHit(d: DeviceRow): DeviceHit {
  let codes: string[] = [];
  try {
    const parsed = JSON.parse(d.model_codes || '[]');
    codes = Array.isArray(parsed) ? parsed.map((c) => String(c)) : [];
  } catch {
    codes = [];
  }
  return {
    catalogRowId: d.catalog_row_id,
    brand: d.brand,
    commercialModel: d.commercial_model,
    networkVariant: d.network_variant,
    modelCodes: codes,
    productClaimCount: d.product_claim_count,
  };
}

function nowIso(): string {
  return new Date().toISOString();
}

export class MobileCompatibilityService {
  private readonly repo: MobileCompatibilityRepository;
  private workspaceInstance: MobileCompatibilityWorkspace | null;

  constructor(repo: MobileCompatibilityRepository = new MobileCompatibilityRepository(), workspace?: MobileCompatibilityWorkspace) {
    this.repo = repo;
    this.workspaceInstance = workspace ?? null;
  }

  private get workspace(): MobileCompatibilityWorkspace {
    if (!this.workspaceInstance) this.workspaceInstance = new MobileCompatibilityWorkspace();
    return this.workspaceInstance;
  }

  get available(): boolean {
    return this.repo.available;
  }

  meta(): Record<string, string> {
    return this.repo.meta();
  }

  private buildProduct(row: ProductRow & Partial<EdgeRow>, deviceModel = '', deviceNetwork = ''): ProductResult {
    const status = deriveStatus({
      compatibility_level: row.compatibility_level,
      verification_status: row.verification_status,
      strongest_evidence_tier: row.strongest_evidence_tier,
      compatibility_type: row.compatibility_type,
    });
    const warnings = deviceModel
      ? evaluateWarnings({
          deviceModel,
          deviceNetworkVariant: deviceNetwork,
          productTitle: row.display_title,
          compatibilityType: row.compatibility_type,
          strongestTier: row.strongest_evidence_tier,
          hasConnectorData: false,
        })
      : [];
    return {
      partId: row.part_id,
      title: row.display_title,
      supplier: row.source_org,
      sku: row.supplier_sku,
      category: row.part_category,
      categoryLabelAr: CATEGORY_LABEL_AR[row.part_category] ?? 'قطع الغيار الأخرى',
      compatibilityType: row.compatibility_type,
      productUrl: row.product_url,
      deviceCount: row.device_count,
      status,
      warnings,
    };
  }

  search(query: string, limit: unknown = 20): SearchResults {
    const lim = clampLimit(limit);
    if (!this.repo.available) {
      return { available: false, query: String(query ?? ''), devices: [], products: [] };
    }
    const devices = this.repo.searchDevices(String(query ?? ''), lim).map(toDeviceHit);
    const products = this.repo.searchProducts(String(query ?? ''), lim).map((p) => this.buildProduct(p));
    return { available: true, query: String(query ?? ''), devices, products };
  }

  deviceProfile(catalogRowId: string): {
    available: boolean;
    device: DeviceHit | null;
    categories: Array<{ category: string; labelAr: string; count: number }>;
    totalClaims: number;
  } {
    if (!this.repo.available) return { available: false, device: null, categories: [], totalClaims: 0 };
    const row = this.repo.getDevice(String(catalogRowId ?? ''));
    if (!row) return { available: true, device: null, categories: [], totalClaims: 0 };
    const categories = this.repo.deviceCategoryCounts(row.catalog_row_id).map((c) => ({
      category: c.part_category,
      labelAr: CATEGORY_LABEL_AR[c.part_category] ?? 'قطع الغيار الأخرى',
      count: c.n,
    }));
    return {
      available: true,
      device: toDeviceHit(row),
      categories,
      totalClaims: categories.reduce((s, c) => s + c.count, 0),
    };
  }

  deviceProducts(
    catalogRowId: string,
    opts: { category?: string; sourceOrg?: string; limit?: unknown; offset?: unknown } = {},
  ): { available: boolean; total: number; limit: number; offset: number; products: ProductResult[] } {
    const limit = clampLimit(opts.limit);
    const offset = clampOffset(opts.offset);
    if (!this.repo.available) return { available: false, total: 0, limit, offset, products: [] };
    const device = this.repo.getDevice(String(catalogRowId ?? ''));
    const model = device?.commercial_model ?? '';
    const net = device?.network_variant ?? '';
    const total = this.repo.deviceProductCount(String(catalogRowId ?? ''), opts.category, opts.sourceOrg);
    const rows = this.repo.deviceProducts(String(catalogRowId ?? ''), {
      category: opts.category,
      sourceOrg: opts.sourceOrg,
      limit,
      offset,
    });
    return { available: true, total, limit, offset, products: rows.map((r) => this.buildProduct(r, model, net)) };
  }

  productDevices(partId: string): { available: boolean; devices: Array<{ model: string; brand: string; status: StatusView }> } {
    if (!this.repo.available) return { available: false, devices: [] };
    const rows = this.repo.productDevices(String(partId ?? '')) as Array<EdgeRow & { commercial_model: string; brand: string }>;
    return {
      available: true,
      devices: rows.map((r) => ({
        model: r.commercial_model,
        brand: r.brand,
        status: deriveStatus(r),
      })),
    };
  }

  unresolved(limit: unknown = 50, offset: unknown = 0): { available: boolean; rows: Array<Record<string, unknown>> } {
    if (!this.repo.available) return { available: false, rows: [] };
    return { available: true, rows: this.repo.listUnresolved(clampLimit(limit, 50), clampOffset(offset)) };
  }

  /** Evaluate compatibility warnings for a device (optionally against a specific product). */
  compatibilityWarnings(catalogRowId: string, partId?: string): { available: boolean; warnings: CompatibilityWarning[] } {
    if (!this.repo.available) return { available: false, warnings: [] };
    const device = this.repo.getDevice(String(catalogRowId ?? ''));
    if (!device) return { available: true, warnings: [] };
    const product = partId ? this.repo.getProduct(String(partId)) : null;
    if (!product) {
      return {
        available: true,
        warnings: evaluateWarnings({
          deviceModel: device.commercial_model,
          deviceNetworkVariant: device.network_variant,
          productTitle: '',
          strongestTier: 'TIER_3_SUPPLIER_FITMENT_CLAIM',
        }),
      };
    }
    return {
      available: true,
      warnings: evaluateWarnings({
        deviceModel: device.commercial_model,
        deviceNetworkVariant: device.network_variant,
        productTitle: product.display_title,
        compatibilityType: product.compatibility_type,
        strongestTier: 'TIER_3_SUPPLIER_FITMENT_CLAIM',
        hasConnectorData: false,
      }),
    };
  }

  // ---- write side (workspace sidecar; never touches the Dev DB / read model / inventory / finances) ----

  createWorkshopVerification(input: WorkshopInput, actorUserId: string): { id: string; overallResult: string; needsReview: boolean } {
    const rec = this.workspace.createWorkshopVerification(input, actorUserId, nowIso());
    return { id: rec.id, overallResult: rec.overallResult, needsReview: rec.needsReview };
  }

  workshopHistory(opts: { catalogRowId?: string; partId?: string; limit?: unknown; offset?: unknown }): { rows: Array<Record<string, unknown>> } {
    return {
      rows: this.workspace.getWorkshopHistory({
        catalogRowId: opts.catalogRowId,
        partId: opts.partId,
        limit: clampLimit(opts.limit, 50),
        offset: clampOffset(opts.offset),
      }),
    };
  }

  linkProductToDevice(
    input: { productId: string; catalogRowId: string; deviceModel?: string; relationType?: string; notes?: string },
    actorUserId: string,
  ): { id: string } {
    return this.workspace.linkProductToDevice(input, actorUserId, nowIso());
  }

  productLinks(opts: { productId?: string; catalogRowId?: string; limit?: unknown }): { rows: Array<Record<string, unknown>> } {
    return { rows: this.workspace.listProductLinks({ productId: opts.productId, catalogRowId: opts.catalogRowId, limit: clampLimit(opts.limit, 50) }) };
  }

  /** POS helper: check one DAMAN product against a selected customer device using the workspace links.
   *  Non-blocking by design — returns a status the UI uses to warn/acknowledge, never a hard block. */
  checkProductForDevice(productId: string, catalogRowId: string): {
    status: 'compatible' | 'incompatible' | 'needs_review' | 'unknown';
    relationType: string | null;
    deviceModel: string;
    warnings: CompatibilityWarning[];
  } {
    const pid = String(productId ?? '').trim();
    const cid = String(catalogRowId ?? '').trim();
    const device = this.repo.available ? this.repo.getDevice(cid) : null;
    if (!pid || !cid) {
      return { status: 'unknown', relationType: null, deviceModel: device?.commercial_model ?? '', warnings: [] };
    }
    const links = this.workspace.listProductLinks({ productId: pid, catalogRowId: cid, limit: 1 });
    const relation = links.length ? String((links[0] as { relation_type: string }).relation_type) : null;
    let status: 'compatible' | 'incompatible' | 'needs_review' | 'unknown';
    if (relation === 'compatible') status = 'compatible';
    else if (relation === 'incompatible') status = 'incompatible';
    else if (relation === 'needs_review') status = 'needs_review';
    else status = 'unknown';
    const warnings: CompatibilityWarning[] = [];
    if (status === 'unknown') {
      warnings.push({ code: 'NO_CONFIRMED_LINK', severity: 'warning', messageAr: 'لا يوجد ربط مؤكد لهذا المنتج بالجهاز المختار — تأكد قبل البيع.' });
    } else if (status === 'incompatible') {
      warnings.push({ code: 'MARKED_INCOMPATIBLE', severity: 'critical', messageAr: 'هذا المنتج مُعلَّم كغير متوافق مع الجهاز المختار.' });
    } else if (status === 'needs_review') {
      warnings.push({ code: 'MARKED_NEEDS_REVIEW', severity: 'warning', messageAr: 'التوافق مع هذا الجهاز بحاجة لمراجعة فنية.' });
    }
    return { status, relationType: relation, deviceModel: device?.commercial_model ?? '', warnings };
  }
}

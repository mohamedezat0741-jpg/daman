// Mobile Knowledge Intelligence Center — READ-ONLY compatibility bridge (Phase MKI-8F3).
//
// Purpose: let Mobile Knowledge resolve compatible accessories / repair parts for a phone through the EXISTING
// governed Compatibility Studio schema (migrations 079/080) — WITHOUT duplicating it. Mobile Knowledge stays the
// phone/profile knowledge source; Compatibility Studio stays the compatibility/rules engine. This bridge only
// READS across: mobile_device_profiles -> device_models -> device_profile_links -> compatibility_profiles ->
// product_profile_links -> products, plus (optionally) approved+active product_graph_edges for extra context.
//
// STRICT SAFETY: SELECT ONLY. No INSERT/UPDATE/DELETE/CREATE/etc. No compatibility manage/approve/import calls.
// No product/stock/price access (price_retail is intentionally NOT selected). No POS/sales/purchase/cashbox/
// ledger. No WhatsApp/campaign/Telegram. Nothing is ever added to an invoice. Injectable db handle for tests.

import { db as singletonDb } from '../../db/database.js';
import type { SqliteHandle } from './mobile-knowledge.repository.js';

export type RiskLabel = 'exact' | 'shared' | 'soft' | 'risky' | 'unknown';

export interface CompatAccessoryItem {
  productId: string;
  productName: string;
  productBrand: string | null;
  categoryId: string | null;
  compatibilityProfileId: string;
  compatibilityProfileName: string;
  compatibilityType: string;
  relationType: string;
  fitPrecision: string | null;
  confidenceScore: number | null;
  approvalState: string | null;
  source: string | null;
  notes: string | null;
  reason: string | null;
  isVariantSpecific: boolean;
  deviceVariantId: string | null;
  riskLabel: RiskLabel;
}

export interface CompatGroups {
  recommended: CompatAccessoryItem[];
  exactFit: CompatAccessoryItem[];
  sharedFit: CompatAccessoryItem[];
  repairParts: CompatAccessoryItem[];
  riskyVerify: CompatAccessoryItem[];
  other: CompatAccessoryItem[];
}
export interface CompatSummary {
  total: number;
  exactFitCount: number;
  sharedFitCount: number;
  repairPartsCount: number;
  riskyVerifyCount: number;
}
export interface CompatListResult {
  ok: true;
  deviceModelId?: string;
  items: CompatAccessoryItem[];
  groups: CompatGroups;
  summary: CompatSummary;
  warnings: string[];
}
export interface CompatSummaryResult {
  ok: true;
  deviceModelId?: string;
  summary: CompatSummary;
  warnings: string[];
}

export interface DeviceModelCompatInput {
  deviceModelId: string;
  includeUniversal?: boolean;
  includeRepairParts?: boolean;
  includeGraphEdges?: boolean;
  approvalState?: 'approved';
  limit?: number;
}
export interface MobileProfileCompatInput {
  mobileProfileId: string;
  includeUniversal?: boolean;
  includeRepairParts?: boolean;
  includeGraphEdges?: boolean;
  approvalState?: 'approved';
  limit?: number;
}

const REPAIR_TYPES = new Set(['repair_fit', 'part_fit', 'board_fit']);
const GRAPH_EDGE_TYPES = ['accessory_for', 'recommended_with', 'replacement_for', 'compatible_with'];
const DEFAULT_LIMIT = 100;
const MAX_LIMIT = 500;

function riskFromPrecision(fp: string | null): RiskLabel {
  switch (fp) {
    case 'exact_fit': return 'exact';
    case 'verified_shared_fit': return 'shared';
    case 'soft_fit': return 'soft';
    case 'risky_fit': return 'risky';
    default: return 'unknown';
  }
}
function isRepair(compatibilityType: string): boolean { return REPAIR_TYPES.has(compatibilityType); }
function isRecommended(relationType: string): boolean { return relationType === 'recommended' || relationType === 'recommended_with'; }

function emptyGroups(): CompatGroups {
  return { recommended: [], exactFit: [], sharedFit: [], repairParts: [], riskyVerify: [], other: [] };
}
function emptySummary(): CompatSummary {
  return { total: 0, exactFitCount: 0, sharedFitCount: 0, repairPartsCount: 0, riskyVerifyCount: 0 };
}

export class MobileKnowledgeCompatibilityBridgeService {
  private readonly db: SqliteHandle;
  constructor(dbHandle: SqliteHandle = singletonDb as unknown as SqliteHandle) { this.db = dbHandle; }

  private clampLimit(n?: number): number {
    if (typeof n !== 'number' || !Number.isFinite(n)) return DEFAULT_LIMIT;
    return Math.min(Math.max(1, Math.floor(n)), MAX_LIMIT);
  }

  // READ-ONLY resolution: mobile knowledge profile id -> canonical device model id.
  private resolveDeviceModelId(mobileProfileId: string): string | null {
    const row = this.db.prepare('SELECT device_model_id AS id FROM mobile_device_profiles WHERE id = ? LIMIT 1').get(mobileProfileId) as { id: string } | undefined;
    return row?.id ?? null;
  }

  // 1) Phone profile entry point — resolves to the device model, then delegates. Never throws on a missing
  //    profile: returns an empty result with a warning instead.
  getCompatibleAccessoriesForMobileProfile(input: MobileProfileCompatInput): CompatListResult {
    const id = String(input?.mobileProfileId ?? '').trim();
    if (!id) throw new Error('mobileProfileId is required');
    const deviceModelId = this.resolveDeviceModelId(id);
    if (!deviceModelId) {
      return { ok: true, items: [], groups: emptyGroups(), summary: emptySummary(), warnings: [`no device model found for mobile profile ${id}`] };
    }
    return this.getCompatibleAccessoriesForDeviceModel({ ...input, deviceModelId });
  }

  // 2) Device-model entry point — the SELECT-only core.
  getCompatibleAccessoriesForDeviceModel(input: DeviceModelCompatInput): CompatListResult {
    const deviceModelId = String(input?.deviceModelId ?? '').trim();
    if (!deviceModelId) throw new Error('deviceModelId is required');
    const includeRepairParts = input.includeRepairParts === true;
    const includeGraphEdges = input.includeGraphEdges === true;
    const limit = this.clampLimit(input.limit);
    const warnings: string[] = [];

    // Base: device model -> active fitment profiles -> linked (compatible) accessory products. price/stock NOT read.
    const rows = this.db.prepare(`
      SELECT ppl.product_id      AS productId,
             p.name              AS productName,
             p.category_id       AS categoryId,
             cp.id               AS compatibilityProfileId,
             cp.name             AS compatibilityProfileName,
             cp.type             AS compatibilityType,
             cp.fit_precision    AS fitPrecision,
             cp.status           AS profileStatus,
             ppl.relation_type   AS relationType,
             ppl.confidence_score AS confidenceScore,
             ppl.notes           AS notes,
             dpl.device_variant_id AS deviceVariantId,
             dpl.source          AS source
      FROM device_profile_links dpl
      JOIN compatibility_profiles cp ON cp.id = dpl.compatibility_profile_id AND cp.status = 'active'
      JOIN product_profile_links ppl ON ppl.compatibility_profile_id = cp.id
      JOIN products p ON p.id = ppl.product_id
      WHERE dpl.device_model_id = ? AND ppl.relation_type <> 'incompatible'
    `).all(deviceModelId) as Array<Record<string, unknown>>;

    const seen = new Set<string>();
    let items: CompatAccessoryItem[] = [];
    for (const r of rows) {
      const compatibilityType = String(r.compatibilityType ?? '');
      if (!includeRepairParts && isRepair(compatibilityType)) continue;
      const productId = String(r.productId);
      const fitPrecision = (r.fitPrecision as string | null) ?? null;
      const relationType = String(r.relationType ?? 'compatible');
      const dedupKey = `${productId}::${String(r.compatibilityProfileId)}`;
      if (seen.has(dedupKey)) continue;
      seen.add(dedupKey);
      items.push({
        productId,
        productName: String(r.productName ?? ''),
        productBrand: null,
        categoryId: (r.categoryId as string | null) ?? null,
        compatibilityProfileId: String(r.compatibilityProfileId),
        compatibilityProfileName: String(r.compatibilityProfileName ?? ''),
        compatibilityType,
        relationType,
        fitPrecision,
        confidenceScore: r.confidenceScore == null ? null : Number(r.confidenceScore),
        approvalState: (r.profileStatus as string | null) ?? null,
        source: (r.source as string | null) ?? null,
        notes: (r.notes as string | null) ?? null,
        reason: `${relationType} • ${compatibilityType}`,
        isVariantSpecific: r.deviceVariantId != null,
        deviceVariantId: (r.deviceVariantId as string | null) ?? null,
        riskLabel: riskFromPrecision(fitPrecision),
      });
    }

    // Optional graph augmentation: approved + active edges out of the already-found accessory products. This only
    // adds contextual related products; it never creates or approves edges.
    if (includeGraphEdges && items.length) {
      const baseIds = [...new Set(items.map((i) => i.productId))];
      const placeholders = baseIds.map(() => '?').join(',');
      const edgeTypePlaceholders = GRAPH_EDGE_TYPES.map(() => '?').join(',');
      const edges = this.db.prepare(`
        SELECT e.target_product_id AS productId,
               tp.name             AS productName,
               tp.category_id      AS categoryId,
               e.edge_type         AS relationType,
               e.confidence        AS confidenceScore,
               e.approval_state    AS approvalState,
               e.source_kind       AS sourceKind
        FROM product_graph_edges e
        JOIN products tp ON tp.id = e.target_product_id
        WHERE e.source_product_id IN (${placeholders})
          AND e.edge_type IN (${edgeTypePlaceholders})
          AND e.approval_state = 'approved' AND e.status = 'active'
      `).all(...baseIds, ...GRAPH_EDGE_TYPES) as Array<Record<string, unknown>>;
      const known = new Set(items.map((i) => i.productId));
      for (const e of edges) {
        const productId = String(e.productId);
        if (known.has(productId)) continue;
        known.add(productId);
        const relationType = String(e.relationType ?? 'compatible_with');
        items.push({
          productId,
          productName: String(e.productName ?? ''),
          productBrand: null,
          categoryId: (e.categoryId as string | null) ?? null,
          compatibilityProfileId: '',
          compatibilityProfileName: '(graph)',
          compatibilityType: 'graph',
          relationType,
          fitPrecision: null,
          confidenceScore: e.confidenceScore == null ? null : Number(e.confidenceScore),
          approvalState: (e.approvalState as string | null) ?? null,
          source: `graph:${String(e.sourceKind ?? 'rule')}`,
          notes: null,
          reason: `graph:${relationType}`,
          isVariantSpecific: false,
          deviceVariantId: null,
          riskLabel: 'unknown',
        });
      }
    }

    if (items.length > limit) {
      warnings.push(`results truncated to limit ${limit} (found ${items.length})`);
      items = items.slice(0, limit);
    }

    const groups = emptyGroups();
    for (const it of items) {
      if (isRepair(it.compatibilityType)) groups.repairParts.push(it);
      else if (isRecommended(it.relationType)) groups.recommended.push(it);
      else if (it.riskLabel === 'exact') groups.exactFit.push(it);
      else if (it.riskLabel === 'shared') groups.sharedFit.push(it);
      else if (it.riskLabel === 'soft' || it.riskLabel === 'risky') groups.riskyVerify.push(it);
      else groups.other.push(it);
    }
    const summary: CompatSummary = {
      total: items.length,
      exactFitCount: groups.exactFit.length,
      sharedFitCount: groups.sharedFit.length,
      repairPartsCount: groups.repairParts.length,
      riskyVerifyCount: groups.riskyVerify.length,
    };
    if (!items.length) warnings.push('no governed compatibility data for this device');
    return { ok: true, deviceModelId, items, groups, summary, warnings };
  }

  // 3) Aggregate-only summary for a phone profile (counts, no per-item rows).
  getCompatibilitySummaryForMobileProfile(input: { mobileProfileId: string; includeRepairParts?: boolean; includeGraphEdges?: boolean }): CompatSummaryResult {
    const id = String(input?.mobileProfileId ?? '').trim();
    if (!id) throw new Error('mobileProfileId is required');
    const deviceModelId = this.resolveDeviceModelId(id);
    if (!deviceModelId) {
      return { ok: true, summary: emptySummary(), warnings: [`no device model found for mobile profile ${id}`] };
    }
    const list = this.getCompatibleAccessoriesForDeviceModel({
      deviceModelId,
      includeRepairParts: input.includeRepairParts === true,
      includeGraphEdges: input.includeGraphEdges === true,
    });
    return { ok: true, deviceModelId, summary: list.summary, warnings: list.warnings };
  }
}

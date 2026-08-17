// Mobile Knowledge — Accessory Matching Service (Phase MKI-9E). Backend, READ-ONLY.
//
// Answers, for one phone profile: "Does this device have accessories in my catalog?", "What is governed
// compatible?", "What catalog products are only candidates and need verification?", "What required accessories
// are missing?", "What universal candidates may work based on source-backed facts?", and "What is unknown?".
//
// STRICT SAFETY: SELECT ONLY (db.prepare().get/.all). No INSERT/UPDATE/DELETE/CREATE/DROP/ALTER, no exec/run,
// no transactions, no importer approve/analyze calls. It NEVER approves compatibility, NEVER creates/updates
// products, NEVER mutates stock/price/POS/sales/cashbox/ledger, NEVER touches WhatsApp/campaign/Telegram, and
// does NO network/scraping/image download. It reads price/stock columns from NO table (only product id/name/
// category/sku for read-only naming). It NEVER turns a derived/candidate fact into governed compatibility:
// governed_compatible is produced ONLY from the Compatibility Studio governed tables (see the governed region
// below). Compatibility Studio remains the final governed compatibility engine — where it says incompatible or
// a conflict exists, Compatibility Studio wins over any candidate fact.

import { db as singletonDb } from '../../db/database.js';
import type { SqliteHandle } from './mobile-knowledge.repository.js';

export type MatchStatus =
  | 'governed_compatible'
  | 'governed_incompatible'
  | 'candidate'
  | 'universal_candidate'
  | 'missing_requirement'
  | 'needs_review'
  | 'conflict'
  | 'unknown';

export type MatchGroup =
  | 'governedCompatibleProducts'
  | 'candidateCatalogProducts'
  | 'universalCandidates'
  | 'missingRequiredAccessories'
  | 'conflicts'
  | 'unknownRequirements';

export type NextSafeAction =
  | 'open_compatibility_studio'
  | 'open_product'
  | 'copy_requirement'
  | 'mark_for_review'
  | 'collect_source'
  | 'none';

export interface AccessoryMatch {
  group: MatchGroup;
  accessoryType: string | null;
  productId: string | null;
  productName: string | null;
  requirementId: string | null;
  factId: string | null;
  matchStatus: MatchStatus;
  confidenceScore: number | null;
  reasonAr: string;
  reasonEn: string;
  sourceRefs: string[];
  nextSafeAction: NextSafeAction;
}

export interface AccessoryMatchGroups {
  governedCompatibleProducts: AccessoryMatch[];
  candidateCatalogProducts: AccessoryMatch[];
  universalCandidates: AccessoryMatch[];
  missingRequiredAccessories: AccessoryMatch[];
  conflicts: AccessoryMatch[];
  unknownRequirements: AccessoryMatch[];
}

export interface AccessoryMatchesInput {
  mobileDeviceProfileId: string;
  includeCandidates?: boolean;
  includeUniversalCandidates?: boolean;
  includeMissingRequirements?: boolean;
  includeUnknown?: boolean;
  includeRepairParts?: boolean;
  limit?: number;
}

export interface AccessoryMatchesResult {
  ok: true;
  mobileDeviceProfileId: string;
  deviceModelId: string | null;
  groups: AccessoryMatchGroups;
  items: AccessoryMatch[];
  warnings: string[];
}

export interface AccessoryMatchingSummaryInput {
  mobileDeviceProfileId: string;
  includeRepairParts?: boolean;
}

export interface AccessoryMatchingSummaryResult {
  ok: true;
  mobileDeviceProfileId: string;
  deviceModelId: string | null;
  governedCompatibleCount: number;
  candidateCount: number;
  universalCandidateCount: number;
  missingRequiredCount: number;
  conflictCount: number;
  unknownCount: number;
  hasCatalogCoverage: boolean;
  hasMissingOpportunities: boolean;
  hasUnsafeUnknowns: boolean;
  topReasons: string[];
  warnings: string[];
}

export interface ExplainAccessoryMatchInput {
  mobileDeviceProfileId: string;
  productId?: string;
  requirementId?: string;
  factId?: string;
}

export interface ExplainAccessoryMatchResult {
  ok: true;
  matchStatus: MatchStatus;
  explanationAr: string;
  explanationEn: string;
  sourceRefs: string[];
  confidenceScore: number | null;
  governedByCompatibilityStudio: boolean;
  requiresReview: boolean;
  nextSafeAction: NextSafeAction;
}

type Row = Record<string, unknown>;

const DEFAULT_LIMIT = 200;
const MAX_LIMIT = 1000;
const CANDIDATE_PRODUCT_SCAN_LIMIT = 60;

// accessory_type -> the governed Compatibility Studio profile type that would cover it.
const PROFILE_TYPE_BY_ACCESSORY: Record<string, string> = {
  cable: 'cable_fit', charger: 'charger_fit', power_bank: 'charger_fit', case: 'case_fit', back_cover: 'case_fit',
  screen_protector: 'screen_fit', camera_lens_protector: 'screen_fit', earphones: 'accessory_fit', battery: 'battery_fit',
  display: 'repair_fit', charging_port: 'repair_fit', sim_tray: 'repair_fit', motherboard: 'repair_fit',
  speaker: 'repair_fit', microphone: 'repair_fit', other_repair_part: 'repair_fit', other: 'accessory_fit',
};

// Repair-part accessory types (hidden unless includeRepairParts === true).
const REPAIR_ACCESSORY_TYPES = new Set(['display', 'charging_port', 'battery', 'sim_tray', 'motherboard', 'speaker', 'microphone', 'other_repair_part']);
const REPAIR_PROFILE_TYPE = 'repair_fit';

// Lowercased name/category keyword hints used ONLY for conservative candidate discovery (never governed).
const ACCESSORY_KEYWORDS: Record<string, string[]> = {
  cable: ['cable', 'كابل', 'كبل', 'وصلة'],
  charger: ['charger', 'شاحن', 'adapter', 'محول'],
  power_bank: ['power bank', 'powerbank', 'باور', 'بنك شحن'],
  case: ['case', 'cover', 'كفر', 'جراب', 'حافظة'],
  back_cover: ['case', 'cover', 'كفر', 'جراب'],
  screen_protector: ['screen protector', 'protector', 'tempered', 'glass', 'حماية', 'سكرين', 'زجاج'],
  camera_lens_protector: ['lens protector', 'camera protector', 'عدسة', 'حماية الكاميرا'],
  earphones: ['earphone', 'headphone', 'earbud', 'سماعة', 'سماعات'],
  battery: ['battery', 'بطارية'],
  display: ['display', 'lcd', 'شاشة'],
  charging_port: ['charging port', 'port flex', 'منفذ شحن'],
  sim_tray: ['sim tray', 'درج شريحة'],
};

// Requirement value -> lowercased synonym tokens searched inside a product name for candidate discovery.
const VALUE_SYNONYMS: Record<string, string[]> = {
  usb_c: ['usb-c', 'usb c', 'type-c', 'type c', 'typec', 'usbc'],
  'usb-c': ['usb-c', 'usb c', 'type-c', 'type c', 'typec', 'usbc'],
  type_c: ['usb-c', 'usb c', 'type-c', 'type c', 'typec', 'usbc'],
  micro_usb: ['micro usb', 'micro-usb', 'microusb'],
  lightning: ['lightning'],
};

// match_rule values that describe a universal / standard-based fit (source-backed, still needs product proof).
const UNIVERSAL_MATCH_RULES = new Set(['universal', 'standard_compatible']);

const NEXT_ACTION: Record<MatchStatus, NextSafeAction> = {
  governed_compatible: 'open_product',
  governed_incompatible: 'open_compatibility_studio',
  candidate: 'mark_for_review',
  universal_candidate: 'mark_for_review',
  missing_requirement: 'copy_requirement',
  needs_review: 'mark_for_review',
  conflict: 'open_compatibility_studio',
  unknown: 'collect_source',
};

function str(v: unknown): string | null { const s = v == null ? null : String(v); return s && s.trim() ? s : null; }
function numOrNull(v: unknown): number | null { return v == null ? null : Number(v); }
function refs(...vals: unknown[]): string[] { return [...new Set(vals.map((v) => str(v)).filter((v): v is string => !!v))]; }
function normToken(v: unknown): string { return String(v ?? '').trim().toLowerCase(); }

export class MobileKnowledgeAccessoryMatchingService {
  private readonly db: SqliteHandle;
  constructor(dbHandle: SqliteHandle = singletonDb as unknown as SqliteHandle) { this.db = dbHandle; }

  private clampLimit(n?: number): number {
    if (typeof n !== 'number' || !Number.isFinite(n)) return DEFAULT_LIMIT;
    return Math.min(Math.max(1, Math.floor(n)), MAX_LIMIT);
  }

  private profileDeviceModelId(profileId: string): { exists: boolean; deviceModelId: string | null } {
    const row = this.db.prepare('SELECT device_model_id AS deviceModelId FROM mobile_device_profiles WHERE id = ? LIMIT 1').get(profileId) as Row | undefined;
    if (!row) return { exists: false, deviceModelId: null };
    return { exists: true, deviceModelId: str(row.deviceModelId) };
  }

  // #region governed-compatibility (Compatibility Studio — the ONLY source of governed_compatible / governed_incompatible)
  // Reads the governed tables device_profile_links -> compatibility_profiles(active) -> product_profile_links ->
  // products. relation_type 'incompatible' becomes a governed conflict; every other relation is governed_compatible.
  // No price/stock columns are read. This is the SOLE place that may assign matchStatus 'governed_compatible'.
  private readGovernedProductRows(deviceModelId: string): Row[] {
    return this.db.prepare(`
      SELECT ppl.product_id       AS productId,
             p.name               AS productName,
             cp.type              AS profileType,
             cp.fit_precision     AS fitPrecision,
             cp.name              AS profileName,
             ppl.relation_type    AS relationType,
             ppl.confidence_score AS confidenceScore,
             dpl.source           AS source
      FROM device_profile_links dpl
      JOIN compatibility_profiles cp ON cp.id = dpl.compatibility_profile_id AND cp.status = 'active'
      JOIN product_profile_links ppl ON ppl.compatibility_profile_id = cp.id
      JOIN products p ON p.id = ppl.product_id
      WHERE dpl.device_model_id = ?
    `).all(deviceModelId) as Row[];
  }

  private buildGovernedGroups(deviceModelId: string | null, includeRepairParts: boolean): {
    governed: AccessoryMatch[]; incompatible: AccessoryMatch[]; coveredTypes: Set<string>; incompatibleTypes: Set<string>;
  } {
    const governed: AccessoryMatch[] = [];
    const incompatible: AccessoryMatch[] = [];
    const coveredTypes = new Set<string>();
    const incompatibleTypes = new Set<string>();
    if (!deviceModelId) return { governed, incompatible, coveredTypes, incompatibleTypes };

    const seen = new Set<string>();
    for (const r of this.readGovernedProductRows(deviceModelId)) {
      const profileType = String(r.profileType ?? '');
      if (!includeRepairParts && profileType === REPAIR_PROFILE_TYPE) continue;
      const productId = str(r.productId);
      const relation = String(r.relationType ?? 'compatible');
      const dedup = `${productId}::${profileType}::${relation}`;
      if (seen.has(dedup)) continue;
      seen.add(dedup);
      const conf = numOrNull(r.confidenceScore);
      const productName = str(r.productName);
      if (relation === 'incompatible') {
        incompatibleTypes.add(profileType);
        incompatible.push({
          group: 'conflicts', accessoryType: profileType, productId, productName, requirementId: null, factId: null,
          matchStatus: 'governed_incompatible', confidenceScore: conf,
          reasonAr: 'استوديو التوافق يعتبر هذا المنتج غير متوافق مع الجهاز', reasonEn: 'Compatibility Studio marks this product incompatible with the device',
          sourceRefs: refs(r.source, r.profileName), nextSafeAction: NEXT_ACTION.governed_incompatible,
        });
        continue;
      }
      coveredTypes.add(profileType);
      governed.push({
        group: 'governedCompatibleProducts', accessoryType: profileType, productId, productName, requirementId: null, factId: null,
        matchStatus: 'governed_compatible', confidenceScore: conf,
        reasonAr: 'توافق معتمد من استوديو التوافق', reasonEn: 'Governed compatible via Compatibility Studio',
        sourceRefs: refs(r.source, r.profileName), nextSafeAction: NEXT_ACTION.governed_compatible,
      });
    }
    return { governed, incompatible, coveredTypes, incompatibleTypes };
  }
  // #endregion governed-compatibility

  private readRequirements(profileId: string): Row[] {
    return this.db.prepare(`
      SELECT id, accessory_type AS accessoryType, requirement_key AS requirementKey, requirement_value AS requirementValue,
             match_rule AS matchRule, is_required AS isRequired, knowledge_status AS knowledgeStatus,
             confidence_score AS confidenceScore, source_kind AS sourceKind, source_ref AS sourceRef
      FROM mobile_device_accessory_requirements WHERE mobile_device_profile_id = ? AND lifecycle_status = 'active'
    `).all(profileId) as Row[];
  }

  private readCompatibilityFacts(profileId: string): Row[] {
    return this.db.prepare(`
      SELECT id, fact_type AS factType, fact_key AS factKey, fact_value AS factValue,
             compatibility_scope AS compatibilityScope, knowledge_status AS knowledgeStatus,
             confidence_score AS confidenceScore, source_kind AS sourceKind, source_ref AS sourceRef
      FROM mobile_device_compatibility_facts WHERE mobile_device_profile_id = ?
    `).all(profileId) as Row[];
  }

  private readUnknownSourceFacts(profileId: string): Row[] {
    return this.db.prepare(`
      SELECT id, fact_group AS factGroup, fact_key AS factKey, fact_value AS factValue,
             knowledge_status AS knowledgeStatus, confidence_score AS confidenceScore,
             source_kind AS sourceKind, source_ref AS sourceRef
      FROM mobile_device_source_facts WHERE mobile_device_profile_id = ? AND knowledge_status IN ('unknown', 'needs_review')
    `).all(profileId) as Row[];
  }

  // Conservative candidate discovery: SELECT products by accessory-type name keyword, then require a requirement
  // value synonym token to appear in the product name. Result is ALWAYS candidate/needs_review — never governed.
  private findCandidateProducts(accessoryType: string, requirementValue: string | null): Row[] {
    const keywords = ACCESSORY_KEYWORDS[accessoryType] ?? [];
    if (!keywords.length) return [];
    const valueTokens = requirementValue ? (VALUE_SYNONYMS[normToken(requirementValue)] ?? [normToken(requirementValue).split('_').join(' '), normToken(requirementValue).split('_').join('-')]) : [];
    if (!valueTokens.length) return [];
    const likeClauses = keywords.map(() => 'LOWER(p.name) LIKE ?').join(' OR ');
    const rows = this.db.prepare(`
      SELECT p.id AS productId, p.name AS productName, p.category_id AS categoryId
      FROM products p WHERE p.is_active = 1 AND (${likeClauses}) LIMIT ${CANDIDATE_PRODUCT_SCAN_LIMIT}
    `).all(...keywords.map((k) => `%${k}%`)) as Row[];
    const out: Row[] = [];
    for (const r of rows) {
      const name = normToken(r.productName);
      if (valueTokens.some((t) => t && name.includes(t))) out.push(r);
    }
    return out;
  }

  private isUniversalRequirement(req: Row): boolean {
    const rule = String(req.matchRule ?? '');
    if (UNIVERSAL_MATCH_RULES.has(rule)) return true;
    const key = String(req.requirementKey ?? '');
    if (String(req.accessoryType ?? '') === 'charger' && (key === 'charging_standard' || key === 'min_wattage')) return true;
    return false;
  }

  getAccessoryMatchesForMobileProfile(input: AccessoryMatchesInput): AccessoryMatchesResult {
    const profileId = String(input?.mobileDeviceProfileId ?? '').trim();
    if (!profileId) throw new Error('mobileDeviceProfileId is required');
    const { exists, deviceModelId } = this.profileDeviceModelId(profileId);
    const emptyGroups: AccessoryMatchGroups = {
      governedCompatibleProducts: [], candidateCatalogProducts: [], universalCandidates: [],
      missingRequiredAccessories: [], conflicts: [], unknownRequirements: [],
    };
    if (!exists) {
      return { ok: true, mobileDeviceProfileId: profileId, deviceModelId: null, groups: emptyGroups, items: [], warnings: [`unknown mobile device profile: ${profileId}`] };
    }

    const includeCandidates = input.includeCandidates === true;
    const includeUniversal = input.includeUniversalCandidates === true;
    const includeMissing = input.includeMissingRequirements !== false;
    const includeUnknown = input.includeUnknown === true;
    const includeRepairParts = input.includeRepairParts === true;
    const limit = this.clampLimit(input.limit);
    const warnings: string[] = [];

    const groups: AccessoryMatchGroups = {
      governedCompatibleProducts: [], candidateCatalogProducts: [], universalCandidates: [],
      missingRequiredAccessories: [], conflicts: [], unknownRequirements: [],
    };

    // 1) Governed compatibility (Compatibility Studio wins).
    const gov = this.buildGovernedGroups(deviceModelId, includeRepairParts);
    groups.governedCompatibleProducts.push(...gov.governed);
    groups.conflicts.push(...gov.incompatible);

    // 2) Requirements -> candidate / universal / missing / conflict / unknown.
    for (const req of this.readRequirements(profileId)) {
      const accessoryType = String(req.accessoryType ?? '');
      const isRepair = REPAIR_ACCESSORY_TYPES.has(accessoryType) || String(req.requirementKey ?? '') === 'repair_part_family';
      if (!includeRepairParts && isRepair) continue;

      const status = String(req.knowledgeStatus ?? '');
      const conf = numOrNull(req.confidenceScore);
      const sourceRefs = refs(req.sourceKind, req.sourceRef);
      const requirementId = str(req.id);
      const profileType = PROFILE_TYPE_BY_ACCESSORY[accessoryType] ?? 'accessory_fit';

      // Conflict: explicit conflict status, or a candidate accessory type the Studio marks incompatible (Studio wins).
      if (status === 'conflict' || gov.incompatibleTypes.has(profileType)) {
        groups.conflicts.push({
          group: 'conflicts', accessoryType, productId: null, productName: null, requirementId, factId: null,
          matchStatus: 'conflict', confidenceScore: conf,
          reasonAr: status === 'conflict' ? 'يوجد تعارض في مصادر متطلب هذا الملحق' : 'استوديو التوافق يعتبر هذا النوع غير متوافق رغم وجود متطلب',
          reasonEn: status === 'conflict' ? 'Source facts for this accessory requirement conflict' : 'Compatibility Studio marks this accessory type incompatible despite a requirement',
          sourceRefs, nextSafeAction: NEXT_ACTION.conflict,
        });
        continue;
      }

      // Unknown / needs_review requirement.
      if (status === 'unknown' || status === 'needs_review') {
        if (includeUnknown) {
          const ms: MatchStatus = status === 'needs_review' ? 'needs_review' : 'unknown';
          groups.unknownRequirements.push({
            group: 'unknownRequirements', accessoryType, productId: null, productName: null, requirementId, factId: null,
            matchStatus: ms, confidenceScore: conf,
            reasonAr: 'متطلب الملحق غير مؤكد ويحتاج مصدر إضافي', reasonEn: 'Accessory requirement is unverified and needs more source data',
            sourceRefs, nextSafeAction: NEXT_ACTION[ms],
          });
        }
        continue;
      }

      // verified / derived requirement: decide coverage.
      const governedCovered = gov.coveredTypes.has(profileType);
      if (governedCovered) continue; // already represented by a governed product row.

      let covered = false;

      if (includeCandidates) {
        const candidates = this.findCandidateProducts(accessoryType, str(req.requirementValue));
        for (const c of candidates) {
          covered = true;
          groups.candidateCatalogProducts.push({
            group: 'candidateCatalogProducts', accessoryType, productId: str(c.productId), productName: str(c.productName), requirementId, factId: null,
            matchStatus: 'candidate', confidenceScore: conf,
            reasonAr: 'منتج بالكتالوج يطابق المتطلب بالاسم فقط — يحتاج تحقق ولم يُعتمد', reasonEn: 'Catalog product matches the requirement by name only — needs verification, not governed',
            sourceRefs, nextSafeAction: NEXT_ACTION.candidate,
          });
        }
      }

      if (includeUniversal && this.isUniversalRequirement(req)) {
        covered = true;
        groups.universalCandidates.push({
          group: 'universalCandidates', accessoryType, productId: null, productName: null, requirementId, factId: null,
          matchStatus: 'universal_candidate', confidenceScore: conf,
          reasonAr: 'مرشح توافق قياسي عام بناءً على متطلب موثّق — يحتاج مراجعة', reasonEn: 'Universal/standard candidate based on a source-backed requirement — needs review',
          sourceRefs, nextSafeAction: NEXT_ACTION.universal_candidate,
        });
      }

      if (includeMissing && !covered && Number(req.isRequired ?? 1) === 1) {
        groups.missingRequiredAccessories.push({
          group: 'missingRequiredAccessories', accessoryType, productId: null, productName: null, requirementId, factId: null,
          matchStatus: 'missing_requirement', confidenceScore: conf,
          reasonAr: 'ملحق مطلوب لا يوجد له منتج معتمد أو مرشح في الكتالوج', reasonEn: 'Required accessory has no governed or candidate product in the catalog',
          sourceRefs, nextSafeAction: NEXT_ACTION.missing_requirement,
        });
      }
    }

    // 3) Device-level compatibility facts -> conflicts / unknown only (never governed, never product-approving).
    for (const f of this.readCompatibilityFacts(profileId)) {
      const status = String(f.knowledgeStatus ?? '');
      const scope = String(f.compatibilityScope ?? '');
      const factId = str(f.id);
      const conf = numOrNull(f.confidenceScore);
      const sourceRefs = refs(f.sourceKind, f.sourceRef);
      if (status === 'conflict' || scope === 'incompatible') {
        groups.conflicts.push({
          group: 'conflicts', accessoryType: String(f.factType ?? ''), productId: null, productName: null, requirementId: null, factId,
          matchStatus: 'conflict', confidenceScore: conf,
          reasonAr: 'حقيقة توافق على مستوى الجهاز تشير إلى تعارض/عدم توافق', reasonEn: 'Device-level compatibility fact indicates a conflict/incompatibility',
          sourceRefs, nextSafeAction: NEXT_ACTION.conflict,
        });
      } else if ((status === 'unknown' || status === 'needs_review') && includeUnknown) {
        const ms: MatchStatus = status === 'needs_review' ? 'needs_review' : 'unknown';
        groups.unknownRequirements.push({
          group: 'unknownRequirements', accessoryType: String(f.factType ?? ''), productId: null, productName: null, requirementId: null, factId,
          matchStatus: ms, confidenceScore: conf,
          reasonAr: 'حقيقة توافق غير مؤكدة على مستوى الجهاز', reasonEn: 'Device-level compatibility fact is unverified',
          sourceRefs, nextSafeAction: NEXT_ACTION[ms],
        });
      }
    }

    // 4) Unknown source facts (only when explicitly requested).
    if (includeUnknown) {
      for (const f of this.readUnknownSourceFacts(profileId)) {
        const status = String(f.knowledgeStatus ?? '');
        const ms: MatchStatus = status === 'needs_review' ? 'needs_review' : 'unknown';
        groups.unknownRequirements.push({
          group: 'unknownRequirements', accessoryType: String(f.factGroup ?? ''), productId: null, productName: null, requirementId: null, factId: str(f.id),
          matchStatus: ms, confidenceScore: numOrNull(f.confidenceScore),
          reasonAr: 'حقيقة مصدر غير مؤكدة تحتاج مصدر إضافي', reasonEn: 'Unverified source fact needs more source data',
          sourceRefs: refs(f.sourceKind, f.sourceRef), nextSafeAction: NEXT_ACTION[ms],
        });
      }
    }

    // Flatten + apply an overall limit (governed first for stable priority).
    const ordered: AccessoryMatch[] = [
      ...groups.governedCompatibleProducts, ...groups.candidateCatalogProducts, ...groups.universalCandidates,
      ...groups.missingRequiredAccessories, ...groups.conflicts, ...groups.unknownRequirements,
    ];
    let items = ordered;
    if (items.length > limit) { warnings.push(`results truncated to limit ${limit} (found ${items.length})`); items = items.slice(0, limit); }
    if (!ordered.length) warnings.push('no accessory matches or requirements for this profile');

    return { ok: true, mobileDeviceProfileId: profileId, deviceModelId, groups, items, warnings };
  }

  getAccessoryMatchingSummaryForMobileProfile(input: AccessoryMatchingSummaryInput): AccessoryMatchingSummaryResult {
    const profileId = String(input?.mobileDeviceProfileId ?? '').trim();
    if (!profileId) throw new Error('mobileDeviceProfileId is required');
    const includeRepairParts = input.includeRepairParts === true;
    const detail = this.getAccessoryMatchesForMobileProfile({
      mobileDeviceProfileId: profileId,
      includeCandidates: true, includeUniversalCandidates: true, includeMissingRequirements: true,
      includeUnknown: true, includeRepairParts,
    });
    const g = detail.groups;
    const governedCompatibleCount = g.governedCompatibleProducts.length;
    const candidateCount = g.candidateCatalogProducts.length;
    const universalCandidateCount = g.universalCandidates.length;
    const missingRequiredCount = g.missingRequiredAccessories.length;
    const conflictCount = g.conflicts.length;
    const unknownCount = g.unknownRequirements.length;

    const reasonFreq = new Map<string, number>();
    for (const it of detail.items) reasonFreq.set(it.reasonEn, (reasonFreq.get(it.reasonEn) ?? 0) + 1);
    const topReasons = [...reasonFreq.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([r]) => r);

    return {
      ok: true, mobileDeviceProfileId: profileId, deviceModelId: detail.deviceModelId,
      governedCompatibleCount, candidateCount, universalCandidateCount, missingRequiredCount, conflictCount, unknownCount,
      hasCatalogCoverage: governedCompatibleCount > 0 || candidateCount > 0,
      hasMissingOpportunities: missingRequiredCount > 0,
      hasUnsafeUnknowns: unknownCount > 0 || conflictCount > 0,
      topReasons, warnings: detail.warnings,
    };
  }

  explainAccessoryMatch(input: ExplainAccessoryMatchInput): ExplainAccessoryMatchResult {
    const profileId = String(input?.mobileDeviceProfileId ?? '').trim();
    if (!profileId) throw new Error('mobileDeviceProfileId is required');
    const { exists, deviceModelId } = this.profileDeviceModelId(profileId);
    if (!exists) {
      return {
        ok: true, matchStatus: 'unknown', explanationAr: 'ملف الجهاز غير موجود', explanationEn: `unknown mobile device profile: ${profileId}`,
        sourceRefs: [], confidenceScore: null, governedByCompatibilityStudio: false, requiresReview: true, nextSafeAction: 'collect_source',
      };
    }

    // Governed explanation for a specific product (Compatibility Studio is authoritative).
    if (input.productId) {
      const productId = String(input.productId);
      const rows = deviceModelId ? this.readGovernedProductRows(deviceModelId).filter((r) => str(r.productId) === productId) : [];
      const incompatible = rows.find((r) => String(r.relationType) === 'incompatible');
      const compatible = rows.find((r) => String(r.relationType) !== 'incompatible');
      // #region governed-explain (governed verdicts from Compatibility Studio rows ONLY)
      if (incompatible) {
        return {
          ok: true, matchStatus: 'governed_incompatible', explanationAr: 'استوديو التوافق يعتبر هذا المنتج غير متوافق',
          explanationEn: 'Compatibility Studio marks this product incompatible with the device',
          sourceRefs: refs(incompatible.source, incompatible.profileName), confidenceScore: numOrNull(incompatible.confidenceScore),
          governedByCompatibilityStudio: true, requiresReview: false, nextSafeAction: NEXT_ACTION.governed_incompatible,
        };
      }
      if (compatible) {
        return {
          ok: true, matchStatus: 'governed_compatible', explanationAr: 'توافق معتمد من استوديو التوافق',
          explanationEn: 'Governed compatible via Compatibility Studio — approved fitment',
          sourceRefs: refs(compatible.source, compatible.profileName), confidenceScore: numOrNull(compatible.confidenceScore),
          governedByCompatibilityStudio: true, requiresReview: false, nextSafeAction: NEXT_ACTION.governed_compatible,
        };
      }
      // #endregion governed-explain
      return {
        ok: true, matchStatus: 'candidate', explanationAr: 'لا يوجد توافق معتمد لهذا المنتج مع هذا الجهاز — مرشح يحتاج تحقق',
        explanationEn: 'No governed compatibility exists for this product on this device — candidate needs verification',
        sourceRefs: [], confidenceScore: null, governedByCompatibilityStudio: false, requiresReview: true, nextSafeAction: NEXT_ACTION.candidate,
      };
    }

    // Requirement-level explanation (never governed).
    if (input.requirementId) {
      const req = this.db.prepare(`
        SELECT id, accessory_type AS accessoryType, requirement_key AS requirementKey, requirement_value AS requirementValue,
               match_rule AS matchRule, is_required AS isRequired, knowledge_status AS knowledgeStatus,
               confidence_score AS confidenceScore, source_kind AS sourceKind, source_ref AS sourceRef
        FROM mobile_device_accessory_requirements WHERE id = ? AND mobile_device_profile_id = ? AND lifecycle_status = 'active' LIMIT 1
      `).get(String(input.requirementId), profileId) as Row | undefined;
      if (!req) {
        return { ok: true, matchStatus: 'unknown', explanationAr: 'المتطلب غير موجود', explanationEn: 'requirement not found for this profile', sourceRefs: [], confidenceScore: null, governedByCompatibilityStudio: false, requiresReview: true, nextSafeAction: 'collect_source' };
      }
      const status = String(req.knowledgeStatus ?? '');
      const conf = numOrNull(req.confidenceScore);
      const sourceRefs = refs(req.sourceKind, req.sourceRef);
      const profileType = PROFILE_TYPE_BY_ACCESSORY[String(req.accessoryType ?? '')] ?? 'accessory_fit';
      const gov = deviceModelId ? this.buildGovernedGroups(deviceModelId, true) : null;
      if (gov && gov.incompatibleTypes.has(profileType)) {
        return { ok: true, matchStatus: 'conflict', explanationAr: 'استوديو التوافق يعتبر هذا النوع غير متوافق', explanationEn: 'Compatibility Studio marks this accessory type incompatible — Studio wins over the requirement', sourceRefs, confidenceScore: conf, governedByCompatibilityStudio: true, requiresReview: true, nextSafeAction: NEXT_ACTION.conflict };
      }
      if (status === 'conflict') {
        return { ok: true, matchStatus: 'conflict', explanationAr: 'تعارض في مصادر المتطلب', explanationEn: 'Requirement source facts conflict', sourceRefs, confidenceScore: conf, governedByCompatibilityStudio: false, requiresReview: true, nextSafeAction: NEXT_ACTION.conflict };
      }
      if (status === 'unknown' || status === 'needs_review') {
        const ms: MatchStatus = status === 'needs_review' ? 'needs_review' : 'unknown';
        return { ok: true, matchStatus: ms, explanationAr: 'المتطلب غير مؤكد ويحتاج مصدر', explanationEn: 'Requirement is unverified and needs more source data', sourceRefs, confidenceScore: conf, governedByCompatibilityStudio: false, requiresReview: true, nextSafeAction: NEXT_ACTION[ms] };
      }
      if (gov && gov.coveredTypes.has(profileType)) {
        return { ok: true, matchStatus: 'candidate', explanationAr: 'يوجد منتج معتمد لهذا النوع في استوديو التوافق', explanationEn: 'A governed product already covers this accessory type in Compatibility Studio', sourceRefs, confidenceScore: conf, governedByCompatibilityStudio: true, requiresReview: false, nextSafeAction: NEXT_ACTION.candidate };
      }
      if (this.isUniversalRequirement(req)) {
        return { ok: true, matchStatus: 'universal_candidate', explanationAr: 'مرشح قياسي عام بناءً على متطلب موثّق — يحتاج مراجعة', explanationEn: 'Universal/standard candidate based on a source-backed requirement — needs review, not governed', sourceRefs, confidenceScore: conf, governedByCompatibilityStudio: false, requiresReview: true, nextSafeAction: NEXT_ACTION.universal_candidate };
      }
      return { ok: true, matchStatus: 'missing_requirement', explanationAr: 'ملحق مطلوب بدون منتج معتمد أو مرشح', explanationEn: 'Required accessory with no governed or candidate product', sourceRefs, confidenceScore: conf, governedByCompatibilityStudio: false, requiresReview: true, nextSafeAction: NEXT_ACTION.missing_requirement };
    }

    // Fact-level explanation (never governed).
    if (input.factId) {
      const factId = String(input.factId);
      const cf = this.db.prepare(`
        SELECT id, fact_type AS factType, compatibility_scope AS compatibilityScope, knowledge_status AS knowledgeStatus,
               confidence_score AS confidenceScore, source_kind AS sourceKind, source_ref AS sourceRef
        FROM mobile_device_compatibility_facts WHERE id = ? AND mobile_device_profile_id = ? LIMIT 1
      `).get(factId, profileId) as Row | undefined;
      const sf = cf ? undefined : this.db.prepare(`
        SELECT id, fact_group AS factGroup, knowledge_status AS knowledgeStatus,
               confidence_score AS confidenceScore, source_kind AS sourceKind, source_ref AS sourceRef
        FROM mobile_device_source_facts WHERE id = ? AND mobile_device_profile_id = ? LIMIT 1
      `).get(factId, profileId) as Row | undefined;
      const row = cf ?? sf;
      if (!row) {
        return { ok: true, matchStatus: 'unknown', explanationAr: 'الحقيقة غير موجودة', explanationEn: 'fact not found for this profile', sourceRefs: [], confidenceScore: null, governedByCompatibilityStudio: false, requiresReview: true, nextSafeAction: 'collect_source' };
      }
      const status = String(row.knowledgeStatus ?? '');
      const scope = String((row as Row).compatibilityScope ?? '');
      const conf = numOrNull(row.confidenceScore);
      const sourceRefs = refs(row.sourceKind, row.sourceRef);
      if (status === 'conflict' || scope === 'incompatible') {
        return { ok: true, matchStatus: 'conflict', explanationAr: 'حقيقة تعارض/عدم توافق على مستوى الجهاز', explanationEn: 'Device-level conflict/incompatibility fact', sourceRefs, confidenceScore: conf, governedByCompatibilityStudio: false, requiresReview: true, nextSafeAction: NEXT_ACTION.conflict };
      }
      if (status === 'unknown' || status === 'needs_review') {
        const ms: MatchStatus = status === 'needs_review' ? 'needs_review' : 'unknown';
        return { ok: true, matchStatus: ms, explanationAr: 'حقيقة غير مؤكدة', explanationEn: 'Unverified fact — needs more source data', sourceRefs, confidenceScore: conf, governedByCompatibilityStudio: false, requiresReview: true, nextSafeAction: NEXT_ACTION[ms] };
      }
      // verified/derived device-level candidate fact — informative only, never governed.
      return { ok: true, matchStatus: 'candidate', explanationAr: 'حقيقة توافق مشتقة/موثّقة على مستوى الجهاز — ليست اعتماد منتج', explanationEn: 'Derived/verified device-level compatibility fact — not a governed product approval', sourceRefs, confidenceScore: conf, governedByCompatibilityStudio: false, requiresReview: true, nextSafeAction: NEXT_ACTION.candidate };
    }

    return { ok: true, matchStatus: 'unknown', explanationAr: 'لا يوجد هدف للتفسير', explanationEn: 'no productId/requirementId/factId provided to explain', sourceRefs: [], confidenceScore: null, governedByCompatibilityStudio: false, requiresReview: true, nextSafeAction: 'collect_source' };
  }
}

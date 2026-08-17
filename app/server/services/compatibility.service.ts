import crypto from 'node:crypto';
import { db, withTransaction } from '../db/database.js';
import { AuditService } from './audit.service.js';
import { RuntimeCacheService } from './runtime/runtime-cache.service.js';
import { RuntimeEventService } from './runtime/runtime-event.service.js';
import { RuntimeConfidenceService } from './runtime/runtime-confidence.service.js';
import { RuntimeHealthService } from './runtime/runtime-health.service.js';
import type {
  CompatibilityApprovalState,
  CompatibilityConflict,
  CompatibilityFitPrecision,
  CompatibilityGraphEdgeType,
  CompatibilityGraphResult,
  CompatibilityGraphRuntimeEdge,
  CompatibilityGraphWarning,
  CompatibilityProfile,
  CompatibilityProfileType,
  CompatibilityRiskLevel,
  CompatibilityRule,
  CompatibilityRuleEntityType,
  CompatibilityRuleType,
  CompatibilitySaleRuntimeCheck,
  CompatibilityShortestPathResult,
  CompatibilityStudioOverview,
  CompatibilityValidationProfileMatch,
  CompatibilityValidationResult,
  DeviceModel,
  DeviceCompatibilitySuggestion,
  ProductCompatibilityLink,
  ProductCompatibilityRelationType,
  ProductCompatibilitySuggestion,
  RetailEntityStatus
} from '../../shared/types/domain.js';

const PROFILE_TYPES: CompatibilityProfileType[] = ['screen_fit', 'case_fit', 'charger_fit', 'battery_fit', 'cable_fit', 'repair_fit', 'accessory_fit', 'board_fit', 'part_fit'];
const LEGACY_PROFILE_TYPES: CompatibilityProfileType[] = ['screen_fit', 'case_fit', 'charger_fit', 'battery_fit', 'cable_fit', 'repair_fit', 'accessory_fit'];
const FIT_PRECISIONS: CompatibilityFitPrecision[] = ['exact_fit', 'verified_shared_fit', 'soft_fit', 'risky_fit'];
const RELATION_TYPES: ProductCompatibilityRelationType[] = ['compatible', 'recommended', 'required', 'alternative', 'incompatible'];
const STATUSES: RetailEntityStatus[] = ['active', 'inactive', 'archived'];
const POSITIVE_RELATIONS = new Set<ProductCompatibilityRelationType>(['compatible', 'recommended', 'required', 'alternative']);
const RULE_TYPES: CompatibilityRuleType[] = ['exact_fit', 'compatible', 'partial_fit', 'risky_fit', 'incompatible', 'replacement', 'upgrade', 'requires_adapter'];
const RULE_ENTITY_TYPES: CompatibilityRuleEntityType[] = ['product', 'device_model', 'device_generation', 'profile'];
const APPROVAL_STATES: CompatibilityApprovalState[] = ['draft', 'pending', 'approved', 'rejected', 'expired', 'archived'];
const RISK_LEVELS: CompatibilityRiskLevel[] = ['low', 'medium', 'high', 'critical'];
const GRAPH_CACHE_TTL_MS = 30000;

type CompatibilityProfileRow = {
  id: string;
  code: string;
  name: string;
  type: CompatibilityProfileType;
  compatibilityType?: CompatibilityProfileType | string | null;
  fitPrecision: CompatibilityFitPrecision;
  confidenceScore: number;
  confidenceDefault?: number;
  riskLevel?: CompatibilityRiskLevel;
  notes: string | null;
  createdBy?: string | null;
  approvedBy?: string | null;
  approvedAt?: string | null;
  approvalState?: CompatibilityApprovalState;
  status: RetailEntityStatus;
  createdAt: string;
  updatedAt: string;
};

type DeviceRegistryRow = {
  id: string;
  brandId: string;
  familyId: string | null;
  generationId: string | null;
  name: string;
  normalizedName: string;
  releaseYear: number | null;
  screenSize: string | null;
  connectorType: string | null;
  dimensions: string | null;
  chipset: string | null;
  notes: string | null;
  confidenceScore: number;
  status: RetailEntityStatus;
  brandName: string | null;
  familyName: string | null;
  generationName: string | null;
  aliases: string | null;
};

type CompatibilityRuleRow = {
  id: string;
  sourceEntityType: CompatibilityRuleEntityType;
  sourceEntityId: string;
  targetEntityType: CompatibilityRuleEntityType;
  targetEntityId: string;
  sourceLabel?: string | null;
  targetLabel?: string | null;
  ruleType: CompatibilityRuleType;
  confidence: number;
  evidence: string | null;
  priority: number;
  expiresAt: string | null;
  approvalState: CompatibilityApprovalState;
  suppressed: number;
  status: RetailEntityStatus;
  createdBy: string | null;
  approvedBy: string | null;
  approvedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

type GraphEdgeRow = {
  id: string;
  sourceProductId: string;
  targetProductId: string;
  sourceProductName?: string | null;
  targetProductName?: string | null;
  edgeType: CompatibilityGraphEdgeType;
  confidence: number;
  weight: number;
  sourceKind: 'rule' | 'profile' | 'legacy_rule';
  sourceId: string;
  approvalState: 'pending' | 'approved' | 'rejected' | 'expired' | 'archived';
  expiresAt: string | null;
};

type ProductCompatibilityLinkRow = {
  id: string;
  productId: string;
  compatibilityProfileId: string;
  relationType: ProductCompatibilityRelationType;
  confidenceScore: number;
  notes: string | null;
  createdAt: string;
};

type SuggestionRow = ProductCompatibilitySuggestion & {
  sourceConfidenceScore?: number;
  profileConfidenceScore?: number;
  fitPrecision?: CompatibilityFitPrecision | null;
  source?: 'direct_rule' | 'shared_profile' | 'fallback';
};

type DeviceSuggestionRow = DeviceCompatibilitySuggestion & {
  fitPrecision?: CompatibilityFitPrecision | null;
  sourceConfidenceScore?: number;
  profileConfidenceScore?: number;
};

type DirectRuleRow = {
  relationType: ProductCompatibilityRelationType;
  confidenceScore: number;
  reason: string | null;
  fitPrecision?: CompatibilityFitPrecision | null;
  compatibilityProfileId?: string | null;
  compatibilityProfileName?: string | null;
  direction: 'forward' | 'reverse';
};

type CompatibilityGraphRule = {
  otherProductId: string;
  relationType: ProductCompatibilityRelationType;
  confidenceScore: number;
  confidenceLevel: 'high' | 'medium' | 'low' | 'blocked';
  reason: string | null;
  direction: 'forward' | 'reverse';
  compatibilityProfileId?: string | null;
  compatibilityProfileName?: string | null;
  source: 'direct_rule';
};

type CompatibilityGraphSuggestion = ProductCompatibilitySuggestion & {
  warning?: string | null;
  reason?: string | null;
  source: 'direct_rule' | 'shared_profile' | 'fallback';
};

type CandidateRow = {
  productId: string;
  sku: string;
  name: string;
  price: number;
  relationType: ProductCompatibilityRelationType;
  confidenceScore: number;
  reason: string | null;
  compatibilityProfileId?: string | null;
  compatibilityProfileName?: string | null;
  fitPrecision?: CompatibilityFitPrecision | null;
};

function cleanText(value: unknown) {
  const cleaned = String(value ?? '').trim();
  return cleaned || null;
}

function requiredText(value: unknown, message: string) {
  const cleaned = cleanText(value);
  if (!cleaned) throw new Error(message);
  return cleaned;
}

function normalizeCode(value: unknown) {
  return requiredText(value, 'كود compatibility profile مطلوب')
    .toUpperCase()
    .replace(/[^A-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function normalizeName(value: unknown) {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '');
}

function optionalId(value: unknown) {
  const text = String(value ?? '').trim();
  return text || null;
}

function toLegacyProfileType(type: CompatibilityProfileType): CompatibilityProfileType {
  if (LEGACY_PROFILE_TYPES.includes(type)) return type;
  return type === 'board_fit' || type === 'part_fit' ? 'repair_fit' : 'accessory_fit';
}

function normalizeProfileType(value: unknown): CompatibilityProfileType {
  const type = String(value ?? '').trim() as CompatibilityProfileType;
  if (!PROFILE_TYPES.includes(type)) throw new Error('نوع compatibility profile غير مدعوم');
  return type;
}

function normalizeFitPrecision(value: unknown): CompatibilityFitPrecision {
  const fitPrecision = String(value ?? '').trim() as CompatibilityFitPrecision;
  if (!FIT_PRECISIONS.includes(fitPrecision)) throw new Error('دقة التوافق غير مدعومة');
  return fitPrecision;
}

function normalizeRelationType(value: unknown): ProductCompatibilityRelationType {
  const relationType = String(value ?? '').trim() as ProductCompatibilityRelationType;
  if (!RELATION_TYPES.includes(relationType)) throw new Error('نوع علاقة التوافق غير مدعوم');
  return relationType;
}

function normalizeStatus(value: unknown): RetailEntityStatus {
  const status = String(value ?? 'active').trim() as RetailEntityStatus;
  if (!STATUSES.includes(status)) throw new Error('حالة السجل غير مدعومة');
  return status;
}

function normalizeRuleType(value: unknown): CompatibilityRuleType {
  const ruleType = String(value ?? '').trim() as CompatibilityRuleType;
  if (!RULE_TYPES.includes(ruleType)) throw new Error('Unsupported compatibility rule type');
  return ruleType;
}

function normalizeImportRuleType(value: unknown, fallback: CompatibilityRuleType = 'compatible'): CompatibilityRuleType {
  const raw = cleanText(value);
  if (!raw) return fallback;
  const mapped = ({
    compatible_with: 'compatible',
    incompatible_with: 'incompatible',
    replacement_for: 'replacement',
    upgrade_of: 'upgrade',
    requires: 'requires_adapter',
    required: 'requires_adapter'
  } as Record<string, CompatibilityRuleType>)[raw] ?? raw;
  return normalizeRuleType(mapped);
}

function normalizeRuleEntityType(value: unknown): CompatibilityRuleEntityType {
  const entityType = String(value ?? '').trim() as CompatibilityRuleEntityType;
  if (!RULE_ENTITY_TYPES.includes(entityType)) throw new Error('Unsupported compatibility entity type');
  return entityType;
}

function normalizeApprovalState(value: unknown, fallback: CompatibilityApprovalState = 'pending'): CompatibilityApprovalState {
  const state = String(value ?? fallback).trim() as CompatibilityApprovalState;
  if (!APPROVAL_STATES.includes(state)) throw new Error('Unsupported compatibility approval state');
  return state;
}

function normalizeRiskLevel(value: unknown, fallback: CompatibilityRiskLevel = 'medium'): CompatibilityRiskLevel {
  const riskLevel = String(value ?? fallback).trim() as CompatibilityRiskLevel;
  if (!RISK_LEVELS.includes(riskLevel)) throw new Error('Unsupported compatibility risk level');
  return riskLevel;
}

function normalizeConfidence(value: unknown, fallback = 0.5) {
  const confidence = Number(value ?? fallback);
  if (!Number.isFinite(confidence) || confidence < 0 || confidence > 1) throw new Error('درجة الثقة يجب أن تكون بين 0 و1');
  return confidence;
}

type RuleValidationResult = {
  allowed: boolean;
  severity: 'low' | 'medium' | 'high' | 'critical';
  reason: string;
  duplicateEdgeIds: string[];
  duplicateRuleIds?: string[];
  cyclePath?: {
    productIds: string[];
    edgeIds: string[];
    relationTypes: string[];
  };
  conflictRuleIds?: string[];
  suggestedState: CompatibilityApprovalState;
  runtimeEventType?: 'compatibility.rule_duplicate_prevented' | 'compatibility.rule_cycle_prevented' | 'compatibility.rule_conflict_prevented';
  canonicalEdgeKey?: string | null;
};

const DIRECTIONAL_EDGE_TYPES = new Set<string>(['replacement_for', 'upgrade_of', 'requires', 'required', 'parent_of', 'depends_on']);

function isDirectedRelation(edgeType: string) {
  return DIRECTIONAL_EDGE_TYPES.has(edgeType);
}

function getCanonicalGraphEdgeKey(sourceProductId: string, targetProductId: string, edgeType: string) {
  const normalizedSource = String(sourceProductId);
  const normalizedTarget = String(targetProductId);
  if (isDirectedRelation(edgeType)) {
    return `${normalizedSource}::${normalizedTarget}::${edgeType}`;
  }
  const sorted = [normalizedSource, normalizedTarget].sort();
  return `${sorted[0]}::${sorted[1]}::${edgeType}`;
}

function getCanonicalEdgeKeyParts(sourceProductId: string, targetProductId: string, edgeType: string, compatibilityProfileId?: string | null) {
  return `${getCanonicalGraphEdgeKey(sourceProductId, targetProductId, edgeType)}::${String(compatibilityProfileId ?? '')}`;
}

type ValidationGraphEdge = {
  id: string;
  sourceProductId: string;
  targetProductId: string;
  edgeType: CompatibilityGraphEdgeType | string;
  sourceKind?: string | null;
  sourceId?: string | null;
};

function buildApprovedDirectionalGraphEdges(excludeRuleId?: string) {
  const edges = new Map<string, ValidationGraphEdge>();
  const graphRows = db.prepare(`
    SELECT id, source_product_id as sourceProductId, target_product_id as targetProductId,
           edge_type as edgeType, source_kind as sourceKind, source_id as sourceId
    FROM product_graph_edges
    WHERE status = 'active'
      AND approval_state = 'approved'
  `).all() as ValidationGraphEdge[];
  for (const row of graphRows) {
    if (!isDirectedRelation(String(row.edgeType))) continue;
    if (excludeRuleId && row.sourceKind === 'rule' && row.sourceId === excludeRuleId) continue;
    edges.set(`graph:${row.id}`, row);
  }

  const params: Array<string> = [];
  let sql = `
    SELECT id, source_entity_id as sourceProductId, target_entity_id as targetProductId, rule_type as ruleType
    FROM compatibility_rules
    WHERE source_entity_type = 'product'
      AND target_entity_type = 'product'
      AND status = 'active'
      AND approval_state = 'approved'
      AND suppressed = 0
      AND (expires_at IS NULL OR datetime(expires_at) >= datetime('now'))
  `;
  if (excludeRuleId) {
    sql += ` AND id <> ?`;
    params.push(excludeRuleId);
  }
  const ruleRows = db.prepare(sql).all(...params) as Array<{ id: string; sourceProductId: string; targetProductId: string; ruleType: CompatibilityRuleType }>;
  for (const row of ruleRows) {
    const edgeType = ruleTypeToEdgeType(row.ruleType);
    if (!isDirectedRelation(edgeType)) continue;
    const key = `rule:${row.id}:${row.sourceProductId}:${row.targetProductId}:${edgeType}`;
    if (!edges.has(key)) {
      edges.set(key, {
        id: `rule:${row.id}`,
        sourceProductId: row.sourceProductId,
        targetProductId: row.targetProductId,
        edgeType,
        sourceKind: 'rule',
        sourceId: row.id
      });
    }
  }
  return [...edges.values()];
}

function findDirectedCyclePath(sourceProductId: string, targetProductId: string, edgeType: string, excludeRuleId?: string) {
  if (!isDirectedRelation(edgeType)) return null;
  const rows = buildApprovedDirectionalGraphEdges(excludeRuleId);
  const adj = new Map<string, Array<{ to: string; edgeId: string; relationType: string }>>();
  for (const row of rows) {
    const list = adj.get(row.sourceProductId) ?? [];
    list.push({ to: row.targetProductId, edgeId: row.id, relationType: String(row.edgeType) });
    adj.set(row.sourceProductId, list);
  }
  const queue: string[] = [targetProductId];
  const visited = new Set<string>([targetProductId]);
  const predecessor = new Map<string, { from: string; edgeId: string; relationType: string }>();
  while (queue.length) {
    const current = queue.shift() as string;
    const neighbors = adj.get(current) ?? [];
    for (const neighbor of neighbors) {
      if (visited.has(neighbor.to)) continue;
      visited.add(neighbor.to);
      predecessor.set(neighbor.to, { from: current, edgeId: neighbor.edgeId, relationType: neighbor.relationType });
      if (neighbor.to === sourceProductId) {
        const pathFromTarget: string[] = [sourceProductId];
        const edgeIds: string[] = [];
        const relationTypes: string[] = [];
        let currentNode = sourceProductId;
        while (currentNode !== targetProductId) {
          const prev = predecessor.get(currentNode);
          if (!prev) break;
          pathFromTarget.push(prev.from);
          edgeIds.unshift(prev.edgeId);
          relationTypes.unshift(prev.relationType);
          currentNode = prev.from;
        }
        pathFromTarget.reverse();
        return {
          productIds: [sourceProductId, ...pathFromTarget],
          edgeIds: [`candidate:${sourceProductId}->${targetProductId}:${edgeType}`, ...edgeIds],
          relationTypes: [edgeType, ...relationTypes]
        };
      }
      queue.push(neighbor.to);
    }
  }
  return null;
}

function findDirectConflict(sourceEntityType: CompatibilityRuleEntityType, sourceEntityId: string, targetEntityType: CompatibilityRuleEntityType, targetEntityId: string, ruleType: CompatibilityRuleType, excludeRuleId?: string) {
  if (sourceEntityType !== 'product' || targetEntityType !== 'product') return [];
  const candidateEdgeType = ruleTypeToEdgeType(ruleType);
  const conflicts: Array<{ id: string; ruleType: CompatibilityRuleType | string; confidence: number }> = [];
  const graphRows = db.prepare(`
    SELECT id, edge_type as edgeType, confidence, source_kind as sourceKind, source_id as sourceId
    FROM product_graph_edges
    WHERE status = 'active'
      AND approval_state = 'approved'
      AND (
        (source_product_id = ? AND target_product_id = ?)
        OR (source_product_id = ? AND target_product_id = ?)
      )
  `).all(sourceEntityId, targetEntityId, targetEntityId, sourceEntityId) as Array<{ id: string; edgeType: string; confidence: number; sourceKind?: string | null; sourceId?: string | null }>;
  for (const row of graphRows) {
    if (excludeRuleId && row.sourceKind === 'rule' && row.sourceId === excludeRuleId) continue;
    const isConflict = candidateEdgeType === 'incompatible_with'
      ? row.edgeType !== 'incompatible_with'
      : row.edgeType === 'incompatible_with';
    if (isConflict) conflicts.push({ id: `edge:${row.id}`, ruleType: row.edgeType, confidence: Number(row.confidence ?? 0) });
  }

  const params: Array<string> = [sourceEntityType, sourceEntityId, targetEntityType, targetEntityId, targetEntityType, targetEntityId, sourceEntityType, sourceEntityId];
  let sql = `
    SELECT id, rule_type as ruleType, confidence
    FROM compatibility_rules
    WHERE (
        (source_entity_type = ? AND source_entity_id = ? AND target_entity_type = ? AND target_entity_id = ?)
        OR (source_entity_type = ? AND source_entity_id = ? AND target_entity_type = ? AND target_entity_id = ?)
      )
      AND status = 'active'
      AND approval_state = 'approved'
      AND suppressed = 0
  `;
  if (excludeRuleId) {
    sql += ` AND id <> ?`;
    params.push(excludeRuleId);
  }
  if (ruleType === 'incompatible') {
    sql += ` AND rule_type <> 'incompatible'`;
  } else {
    sql += ` AND rule_type = 'incompatible'`;
  }
  const ruleRows = db.prepare(sql).all(...params) as Array<{ id: string; ruleType: CompatibilityRuleType; confidence: number }>;
  for (const row of ruleRows) conflicts.push(row);
  return conflicts;
}

function findDuplicateRule(sourceEntityType: CompatibilityRuleEntityType, sourceEntityId: string, targetEntityType: CompatibilityRuleEntityType, targetEntityId: string, ruleType: CompatibilityRuleType, excludeRuleId?: string) {
  const edgeType = ruleTypeToEdgeType(ruleType);
  const duplicateRuleIds: string[] = [];
  const duplicateEdgeIds: string[] = [];
  const params: Array<string> = [sourceEntityType, sourceEntityId, targetEntityType, targetEntityId, ruleType];
  let sql = `
    SELECT id
    FROM compatibility_rules
    WHERE source_entity_type = ?
      AND source_entity_id = ?
      AND target_entity_type = ?
      AND target_entity_id = ?
      AND rule_type = ?
      AND status <> 'archived'
  `;
  if (excludeRuleId) {
    sql += ` AND id <> ?`;
    params.push(excludeRuleId);
  }
  const exact = db.prepare(sql).all(...params) as Array<{ id: string }>;
  duplicateRuleIds.push(...exact.map((row) => row.id));
  if (sourceEntityType === 'product' && targetEntityType === 'product' && !isDirectedRelation(edgeType)) {
    const reverseParams: Array<string> = [targetEntityType, targetEntityId, sourceEntityType, sourceEntityId, ruleType];
    let reverseSql = `
      SELECT id
      FROM compatibility_rules
      WHERE source_entity_type = ?
        AND source_entity_id = ?
        AND target_entity_type = ?
        AND target_entity_id = ?
        AND rule_type = ?
        AND status <> 'archived'
    `;
    if (excludeRuleId) {
      reverseSql += ` AND id <> ?`;
      reverseParams.push(excludeRuleId);
    }
    const reversed = db.prepare(reverseSql).all(...reverseParams) as Array<{ id: string }>;
    duplicateRuleIds.push(...reversed.map((row) => row.id));
  }

  if (sourceEntityType === 'product' && targetEntityType === 'product') {
    const graphRows = db.prepare(`
      SELECT id, source_product_id as sourceProductId, target_product_id as targetProductId,
             edge_type as edgeType, source_kind as sourceKind, source_id as sourceId
      FROM product_graph_edges
      WHERE status = 'active'
        AND edge_type = ?
    `).all(edgeType) as Array<{ id: string; sourceProductId: string; targetProductId: string; edgeType: string; sourceKind?: string | null; sourceId?: string | null }>;
    const candidateKey = getCanonicalGraphEdgeKey(sourceEntityId, targetEntityId, edgeType);
    for (const row of graphRows) {
      if (excludeRuleId && row.sourceKind === 'rule' && row.sourceId === excludeRuleId) continue;
      if (getCanonicalGraphEdgeKey(row.sourceProductId, row.targetProductId, row.edgeType) === candidateKey) {
        duplicateEdgeIds.push(row.id);
      }
    }
  }

  return {
    duplicateRuleIds: Array.from(new Set(duplicateRuleIds)),
    duplicateEdgeIds: Array.from(new Set(duplicateEdgeIds))
  };
}

function validateRuleActivationCandidate(input: {
  ruleId?: string;
  sourceEntityType: CompatibilityRuleEntityType;
  sourceEntityId: string;
  targetEntityType: CompatibilityRuleEntityType;
  targetEntityId: string;
  ruleType: CompatibilityRuleType;
  confidence?: number | null;
  approvalState?: CompatibilityApprovalState | null;
  status?: RetailEntityStatus | null;
}) {
  const sourceEntityType = normalizeRuleEntityType(input.sourceEntityType);
  const targetEntityType = normalizeRuleEntityType(input.targetEntityType);
  const sourceEntityId = requiredText(input.sourceEntityId, 'Rule source id is required');
  const targetEntityId = requiredText(input.targetEntityId, 'Rule target id is required');
  const ruleType = normalizeRuleType(input.ruleType);
  const approvalState = normalizeApprovalState(input.approvalState, 'pending');
  const status = normalizeStatus(input.status ?? 'active');
  const edgeType = ruleTypeToEdgeType(ruleType);
  const canonicalEdgeKey = sourceEntityType === 'product' && targetEntityType === 'product'
    ? getCanonicalGraphEdgeKey(sourceEntityId, targetEntityId, edgeType)
    : null;
  const duplicate = findDuplicateRule(sourceEntityType, sourceEntityId, targetEntityType, targetEntityId, ruleType, input.ruleId);
  if (duplicate.duplicateRuleIds.length || duplicate.duplicateEdgeIds.length) {
    const duplicateEdgeIds = duplicate.duplicateEdgeIds.length
      ? duplicate.duplicateEdgeIds
      : duplicate.duplicateRuleIds.map((id) => `rule:${id}`);
    return {
      allowed: false,
      severity: 'low' as const,
      reason: 'Duplicate compatibility rule prevented',
      duplicateEdgeIds,
      duplicateRuleIds: duplicate.duplicateRuleIds,
      suggestedState: 'archived' as CompatibilityApprovalState,
      runtimeEventType: 'compatibility.rule_duplicate_prevented' as const,
      canonicalEdgeKey
    };
  }
  const isApprovalAttempt = approvalState === 'approved' && status === 'active';
  const directConflicts = isApprovalAttempt
    ? findDirectConflict(sourceEntityType, sourceEntityId, targetEntityType, targetEntityId, ruleType, input.ruleId)
    : [];
  if (directConflicts.length) {
    return {
      allowed: false,
      severity: 'critical' as const,
      reason: 'Direct conflicting approved compatibility rule exists',
      duplicateEdgeIds: [],
      conflictRuleIds: directConflicts.map((row) => row.id),
      suggestedState: 'pending' as CompatibilityApprovalState,
      runtimeEventType: 'compatibility.rule_conflict_prevented' as const,
      canonicalEdgeKey
    };
  }
  const cyclePath = sourceEntityType === 'product' && targetEntityType === 'product' && isApprovalAttempt
    ? findDirectedCyclePath(sourceEntityId, targetEntityId, edgeType, input.ruleId)
    : null;
  if (cyclePath) {
    return {
      allowed: false,
      severity: 'critical' as const,
      reason: 'Directional compatibility cycle prevented',
      duplicateEdgeIds: [],
      cyclePath,
      suggestedState: 'pending' as CompatibilityApprovalState,
      runtimeEventType: 'compatibility.rule_cycle_prevented' as const,
      canonicalEdgeKey
    };
  }
  return {
    allowed: true,
    severity: 'low' as const,
    reason: 'Rule can be applied safely',
    duplicateEdgeIds: [],
    duplicateRuleIds: [],
    suggestedState: approvalState,
    runtimeEventType: undefined,
    canonicalEdgeKey
  };
}

function optionString(row: Record<string, unknown>, key: string) {
  const value = row[key];
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  return text || null;
}

function candidatePriority(relationType: ProductCompatibilityRelationType, source: 'direct_rule' | 'shared_profile' | 'fallback') {
  const base = {
    incompatible: 0,
    required: 1,
    compatible: 2,
    recommended: 3,
    alternative: 5
  }[relationType];
  return base + (source === 'shared_profile' ? 10 : source === 'fallback' ? 20 : 0);
}

function profilePriority(relationType: ProductCompatibilityRelationType) {
  return {
    required: 1,
    compatible: 2,
    recommended: 3,
    alternative: 5,
    incompatible: 0
  }[relationType];
}

function mapProfile(row: CompatibilityProfileRow): CompatibilityProfile {
  const source = row as Record<string, unknown>;
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    type: row.type,
    compatibilityType: row.compatibilityType ?? optionString(source, 'compatibility_type') ?? row.type,
    fitPrecision: row.fitPrecision,
    confidenceScore: Number(row.confidenceScore ?? 0),
    confidenceDefault: Number(row.confidenceDefault ?? source.confidence_default ?? row.confidenceScore ?? 0.5),
    riskLevel: (row.riskLevel ?? optionString(source, 'risk_level') ?? 'medium') as CompatibilityRiskLevel,
    notes: row.notes,
    installNotes: optionString(source, 'install_notes'),
    repairWarning: optionString(source, 'repair_warning'),
    warrantyNote: optionString(source, 'warranty_note'),
    createdBy: row.createdBy ?? optionString(source, 'created_by'),
    approvedBy: row.approvedBy ?? optionString(source, 'approved_by'),
    approvedAt: row.approvedAt ?? optionString(source, 'approved_at'),
    approvalState: (row.approvalState ?? optionString(source, 'approval_state') ?? 'approved') as CompatibilityApprovalState,
    status: row.status,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  };
}

function mapDevice(row: DeviceRegistryRow): DeviceModel {
  return {
    id: row.id,
    brandId: row.brandId,
    familyId: row.familyId,
    generationId: row.generationId,
    name: row.name,
    normalizedName: row.normalizedName,
    releaseYear: row.releaseYear == null ? null : Number(row.releaseYear),
    screenSize: row.screenSize,
    connectorType: row.connectorType,
    dimensions: row.dimensions,
    chipset: row.chipset,
    notes: row.notes,
    confidenceScore: Number(row.confidenceScore ?? 0.5),
    status: row.status,
    brandName: row.brandName,
    familyName: row.familyName,
    generationName: row.generationName,
    aliases: row.aliases ? row.aliases.split('||').filter(Boolean) : []
  };
}

function mapRule(row: CompatibilityRuleRow): CompatibilityRule {
  return {
    id: row.id,
    sourceEntityType: row.sourceEntityType,
    sourceEntityId: row.sourceEntityId,
    targetEntityType: row.targetEntityType,
    targetEntityId: row.targetEntityId,
    sourceLabel: row.sourceLabel ?? null,
    targetLabel: row.targetLabel ?? null,
    ruleType: row.ruleType,
    confidence: Number(row.confidence ?? 0),
    evidence: row.evidence,
    priority: Number(row.priority ?? 100),
    expiresAt: row.expiresAt,
    approvalState: row.approvalState,
    suppressed: Number(row.suppressed ?? 0) === 1,
    status: row.status,
    createdBy: row.createdBy,
    approvedBy: row.approvedBy,
    approvedAt: row.approvedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  };
}

function mapEdge(row: GraphEdgeRow): CompatibilityGraphRuntimeEdge {
  return {
    id: row.id,
    sourceProductId: row.sourceProductId,
    targetProductId: row.targetProductId,
    sourceProductName: row.sourceProductName ?? null,
    targetProductName: row.targetProductName ?? null,
    edgeType: row.edgeType,
    confidence: Number(row.confidence ?? 0),
    weight: Number(row.weight ?? 1),
    sourceKind: row.sourceKind,
    sourceId: row.sourceId,
    approvalState: row.approvalState,
    expiresAt: row.expiresAt
  };
}

function mapProductLink(row: ProductCompatibilityLinkRow): ProductCompatibilityLink {
  const source = row as Record<string, unknown>;
  return {
    id: row.id,
    productId: row.productId,
    compatibilityProfileId: row.compatibilityProfileId,
    relationType: row.relationType,
    confidenceScore: Number(row.confidenceScore ?? 0),
    notes: row.notes,
    installNotes: optionString(source, 'install_notes'),
    repairWarning: optionString(source, 'repair_warning'),
    warrantyNote: optionString(source, 'warranty_note'),
    createdAt: row.createdAt
  };
}

function combineConfidence(...values: Array<number | null | undefined>) {
  const normalized = values.map((value) => Number(value ?? 0.5)).filter((value) => Number.isFinite(value));
  return Math.max(0, Math.min(1, Math.min(...normalized)));
}

function precisionConfidence(fitPrecision?: CompatibilityFitPrecision | null) {
  if (fitPrecision === 'exact_fit' || fitPrecision === 'verified_shared_fit') return 0.9;
  if (fitPrecision === 'soft_fit') return 0.65;
  if (fitPrecision === 'risky_fit') return 0.35;
  return 1;
}

function confidenceLevel(confidence: number, blocked = false): CompatibilityValidationResult['confidenceLevel'] {
  if (blocked) return 'blocked';
  if (confidence >= 0.8) return 'high';
  if (confidence >= 0.5) return 'medium';
  return 'low';
}

function directRulePriority(relationType: ProductCompatibilityRelationType) {
  return {
    required: 0,
    recommended: 1,
    compatible: 2,
    alternative: 3,
    incompatible: 4
  }[relationType];
}

function normalizeThreshold(value: unknown, fallback = 0.45) {
  const threshold = Number(value ?? fallback);
  if (!Number.isFinite(threshold)) return fallback;
  return Math.max(0, Math.min(1, threshold));
}

function ruleTypeToEdgeType(ruleType: CompatibilityRuleType | ProductCompatibilityRelationType): CompatibilityGraphEdgeType {
  if (ruleType === 'incompatible') return 'incompatible_with';
  if (ruleType === 'replacement' || ruleType === 'alternative') return 'replacement_for';
  if (ruleType === 'upgrade') return 'upgrade_of';
  if (ruleType === 'requires_adapter' || ruleType === 'required') return 'requires';
  if (ruleType === 'risky_fit') return 'recommended_with';
  return 'compatible_with';
}

function graphWeight(confidence: number, ruleType: CompatibilityRuleType | ProductCompatibilityRelationType) {
  const riskPenalty = ruleType === 'risky_fit' ? 0.9 : ruleType === 'partial_fit' ? 0.45 : ruleType === 'requires_adapter' ? 0.35 : 0;
  return Math.max(0.05, 1 - normalizeThreshold(confidence, 0.5) + riskPenalty);
}

function nowIso() {
  return new Date().toISOString();
}

export class CompatibilityService {
  private readonly auditService = new AuditService();
  private readonly graphCache = new RuntimeCacheService<{ productId: string; edges: CompatibilityGraphRuntimeEdge[] }>(GRAPH_CACHE_TTL_MS);
  // phase5 runtime caches & stats
  private readonly compatibilitySnapshot = new RuntimeCacheService<{ nodes: Set<string>; edges: CompatibilityGraphRuntimeEdge[]; rebuiltAt: string }>();
  private readonly runtimeEventService: RuntimeEventService;
  private readonly runtimeConfidenceService: RuntimeConfidenceService;
  private readonly runtimeHealthService: RuntimeHealthService;
  private cacheHits = 0;
  private cacheMisses = 0;
  private lastRebuiltAt: string | null = null;

  constructor(
    runtimeEventService?: RuntimeEventService,
    runtimeConfidenceService?: RuntimeConfidenceService,
    runtimeHealthService?: RuntimeHealthService
  ) {
    this.runtimeEventService = runtimeEventService ?? new RuntimeEventService(this.auditService);
    this.runtimeConfidenceService = runtimeConfidenceService ?? new RuntimeConfidenceService(this.auditService, this.runtimeEventService);
    this.runtimeHealthService = runtimeHealthService ?? new RuntimeHealthService(this.runtimeEventService);
  }

  private clearGraphCache() {
    this.graphCache.invalidateNamespace('compatibility_graph');
    this.compatibilitySnapshot.invalidateNamespace('compatibility_snapshot');
  }

  private recordChange(entityType: string, entityId: string, actionType: string, actorUserId: string | null | undefined, before: unknown, after: unknown) {
    const createdAt = nowIso();
    db.prepare(`
      INSERT INTO compatibility_change_history (
        id, entity_type, entity_id, action_type, actor_user_id, before_json, after_json, rollback_of_id, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?)
    `).run(
      crypto.randomUUID(),
      entityType,
      entityId,
      actionType,
      cleanText(actorUserId),
      before == null ? null : JSON.stringify(before),
      after == null ? null : JSON.stringify(after),
      createdAt
    );
    if (actorUserId) {
      this.auditService.record({
        actorUserId,
        actionType: `compatibility.${actionType}`,
        moduleKey: 'compatibility',
        entityType,
        entityId,
        before,
        after,
        createdAt
      });
    }
  }

  validateRuleBeforeActivation(input: {
    ruleId?: string;
    sourceEntityType: CompatibilityRuleEntityType;
    sourceEntityId: string;
    targetEntityType: CompatibilityRuleEntityType;
    targetEntityId: string;
    ruleType: CompatibilityRuleType;
    confidence?: number | null;
    approvalState?: CompatibilityApprovalState | null;
    status?: RetailEntityStatus | null;
  }): RuleValidationResult {
    return validateRuleActivationCandidate(input);
  }

  private recordRulePreventionEvent(input: {
    validation: RuleValidationResult;
    ruleId?: string | null;
    actorUserId?: string | null;
    sourceEntityType: CompatibilityRuleEntityType;
    sourceEntityId: string;
    targetEntityType: CompatibilityRuleEntityType;
    targetEntityId: string;
    ruleType: CompatibilityRuleType;
    approvalState?: CompatibilityApprovalState | null;
    status?: RetailEntityStatus | null;
    importJobId?: string | null;
    importRowId?: string | null;
    operation?: string | null;
  }) {
    if (!input.validation.runtimeEventType) return null;
    return this.runtimeEventService.emitEvent({
      type: input.validation.runtimeEventType,
      payload: {
        ruleId: input.ruleId ?? null,
        operation: input.operation ?? null,
        sourceEntityType: input.sourceEntityType,
        sourceEntityId: input.sourceEntityId,
        targetEntityType: input.targetEntityType,
        targetEntityId: input.targetEntityId,
        ruleType: input.ruleType,
        approvalState: input.approvalState ?? null,
        status: input.status ?? null,
        severity: input.validation.severity,
        reason: input.validation.reason,
        duplicateEdgeIds: input.validation.duplicateEdgeIds,
        duplicateRuleIds: input.validation.duplicateRuleIds ?? [],
        conflictRuleIds: input.validation.conflictRuleIds ?? [],
        cyclePath: input.validation.cyclePath ?? null,
        canonicalEdgeKey: input.validation.canonicalEdgeKey ?? null,
        suggestedState: input.validation.suggestedState,
        importJobId: input.importJobId ?? null,
        importRowId: input.importRowId ?? null
      },
      actorUserId: input.actorUserId ?? null,
      sourceModule: 'compatibility',
      aggregateType: 'compatibility_rule',
      aggregateId: input.ruleId ?? null,
      severity: input.validation.severity
    });
  }

  private assertProductExists(productId: string) {
    const product = db.prepare(`SELECT id FROM products WHERE id = ? LIMIT 1`).get(productId) as { id: string } | undefined;
    if (!product) throw new Error('المنتج غير موجود');
  }

  private getProfile(profileId: string) {
    return db.prepare(`
      SELECT
        id,
        code,
        name,
        type,
        COALESCE(compatibility_type, type) as compatibilityType,
        fit_precision as fitPrecision,
        confidence_score as confidenceScore,
        confidence_default as confidenceDefault,
        risk_level as riskLevel,
        notes,
        created_by as createdBy,
        approved_by as approvedBy,
        approved_at as approvedAt,
        approval_state as approvalState,
        status,
        created_at as createdAt,
        updated_at as updatedAt
      FROM compatibility_profiles
      WHERE id = ?
      LIMIT 1
    `).get(profileId) as CompatibilityProfileRow | undefined;
  }

  private assertProfile(profileId: string) {
    const profile = this.getProfile(profileId);
    if (!profile) throw new Error('Compatibility profile غير موجود');
    if (profile.status === 'archived') throw new Error('Compatibility profile مؤرشف');
    return profile;
  }

  private ensureBrand(name: string) {
    const brandName = requiredText(name, 'Device brand is required');
    const normalizedName = normalizeName(brandName);
    const existing = db.prepare(`SELECT id FROM device_brands WHERE normalized_name = ? LIMIT 1`).get(normalizedName) as { id: string } | undefined;
    if (existing) return existing.id;
    const now = nowIso();
    const brandId = crypto.randomUUID();
    db.prepare(`
      INSERT INTO device_brands (id, name, normalized_name, status, created_at, updated_at)
      VALUES (?, ?, ?, 'active', ?, ?)
    `).run(brandId, brandName, normalizedName, now, now);
    return brandId;
  }

  private ensureGeneration(input: { brandId: string; name?: string | null; releaseYear?: number | null; confidenceScore?: number | null }) {
    const generationName = cleanText(input.name);
    if (!generationName) return null;
    const normalizedName = normalizeName(generationName);
    const existing = db.prepare(`
      SELECT id FROM device_generations
      WHERE brand_id = ? AND normalized_name = ?
      LIMIT 1
    `).get(input.brandId, normalizedName) as { id: string } | undefined;
    if (existing) return existing.id;
    const generationId = crypto.randomUUID();
    const now = nowIso();
    db.prepare(`
      INSERT INTO device_generations (
        id, brand_id, name, normalized_name, release_year, confidence_score, status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?)
    `).run(generationId, input.brandId, generationName, normalizedName, input.releaseYear ?? null, normalizeConfidence(input.confidenceScore, 0.5), now, now);
    return generationId;
  }

  private readDevice(modelId: string) {
    const row = db.prepare(`
      SELECT
        dm.id,
        dm.brand_id as brandId,
        dm.family_id as familyId,
        dm.generation_id as generationId,
        dm.name,
        dm.normalized_name as normalizedName,
        dm.release_year as releaseYear,
        dm.screen_size as screenSize,
        dm.connector_type as connectorType,
        dm.dimensions,
        dm.chipset,
        dm.notes,
        dm.confidence_score as confidenceScore,
        dm.status,
        db.name as brandName,
        df.name as familyName,
        dg.name as generationName,
        GROUP_CONCAT(da.alias, '||') as aliases
      FROM device_models dm
      JOIN device_brands db ON db.id = dm.brand_id
      LEFT JOIN device_families df ON df.id = dm.family_id
      LEFT JOIN device_generations dg ON dg.id = dm.generation_id
      LEFT JOIN device_aliases da ON da.device_model_id = dm.id AND da.status = 'active'
      WHERE dm.id = ?
      GROUP BY dm.id
      LIMIT 1
    `).get(modelId) as DeviceRegistryRow | undefined;
    return row ? mapDevice(row) : null;
  }

  listDeviceRegistry(filters: { search?: string | null; brandId?: string | null; limit?: number | null } = {}) {
    const search = cleanText(filters.search);
    const brandId = optionalId(filters.brandId);
    const limit = Math.max(1, Math.min(500, Number(filters.limit ?? 250)));
    const clauses = [`dm.status <> 'archived'`];
    const params: Array<string | number> = [];
    if (brandId) {
      clauses.push('dm.brand_id = ?');
      params.push(brandId);
    }
    if (search) {
      const like = `%${search}%`;
      clauses.push(`(db.name LIKE ? OR dm.name LIKE ? OR COALESCE(dg.name, '') LIKE ? OR COALESCE(da.alias, '') LIKE ?)`);
      params.push(like, like, like, like);
    }
    params.push(limit);
    return (db.prepare(`
      SELECT
        dm.id,
        dm.brand_id as brandId,
        dm.family_id as familyId,
        dm.generation_id as generationId,
        dm.name,
        dm.normalized_name as normalizedName,
        dm.release_year as releaseYear,
        dm.screen_size as screenSize,
        dm.connector_type as connectorType,
        dm.dimensions,
        dm.chipset,
        dm.notes,
        dm.confidence_score as confidenceScore,
        dm.status,
        db.name as brandName,
        df.name as familyName,
        dg.name as generationName,
        GROUP_CONCAT(da.alias, '||') as aliases
      FROM device_models dm
      JOIN device_brands db ON db.id = dm.brand_id
      LEFT JOIN device_families df ON df.id = dm.family_id
      LEFT JOIN device_generations dg ON dg.id = dm.generation_id
      LEFT JOIN device_aliases da ON da.device_model_id = dm.id AND da.status = 'active'
      WHERE ${clauses.join(' AND ')}
      GROUP BY dm.id
      ORDER BY db.name ASC, dm.name ASC
      LIMIT ?
    `).all(...params) as DeviceRegistryRow[]).map(mapDevice);
  }

  upsertDeviceRegistry(input: {
    brand: string;
    model: string;
    generation?: string | null;
    releaseYear?: number | null;
    screenSize?: string | null;
    connectorType?: string | null;
    dimensions?: string | null;
    chipset?: string | null;
    notes?: string | null;
    confidenceScore?: number | null;
    aliases?: string[] | null;
    actorUserId?: string | null;
  }) {
    const brandName = requiredText(input.brand, 'Device brand is required');
    const modelName = requiredText(input.model, 'Device model is required');
    const normalizedModelName = normalizeName(modelName);
    if (!normalizedModelName) throw new Error('Invalid device model name');
    const releaseYear = input.releaseYear == null ? null : Number(input.releaseYear);
    if (releaseYear !== null && (!Number.isInteger(releaseYear) || releaseYear < 1990 || releaseYear > 2100)) throw new Error('Invalid device release year');
    const confidenceScore = normalizeConfidence(input.confidenceScore, 0.75);
    const aliases = Array.from(new Set((input.aliases ?? []).map((alias) => cleanText(alias)).filter((alias): alias is string => Boolean(alias))));

    return withTransaction(() => {
      const brandId = this.ensureBrand(brandName);
      const generationId = this.ensureGeneration({ brandId, name: input.generation, releaseYear, confidenceScore });
      const aliasMatches = aliases.length
        ? db.prepare(`SELECT device_model_id as id FROM device_aliases WHERE normalized_alias IN (${aliases.map(() => '?').join(',')}) AND status = 'active' LIMIT 1`).get(...aliases.map(normalizeName)) as { id: string } | undefined
        : undefined;
      const existing = aliasMatches ?? db.prepare(`
        SELECT id FROM device_models
        WHERE brand_id = ? AND normalized_name = ?
        LIMIT 1
      `).get(brandId, normalizedModelName) as { id: string } | undefined;
      const now = nowIso();
      const before = existing?.id ? this.readDevice(existing.id) : null;
      const modelId = existing?.id ?? crypto.randomUUID();

      if (existing) {
        db.prepare(`
          UPDATE device_models
          SET generation_id = COALESCE(?, generation_id),
              release_year = COALESCE(?, release_year),
              screen_size = ?,
              connector_type = ?,
              dimensions = ?,
              chipset = ?,
              notes = ?,
              confidence_score = MAX(confidence_score, ?),
              updated_at = ?
          WHERE id = ?
        `).run(generationId, releaseYear, cleanText(input.screenSize), cleanText(input.connectorType), cleanText(input.dimensions), cleanText(input.chipset), cleanText(input.notes), confidenceScore, now, modelId);
      } else {
        db.prepare(`
          INSERT INTO device_models (
            id, brand_id, family_id, generation_id, name, normalized_name, release_year,
            screen_size, connector_type, dimensions, chipset, notes, confidence_score, status
          ) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active')
        `).run(modelId, brandId, generationId, modelName, normalizedModelName, releaseYear, cleanText(input.screenSize), cleanText(input.connectorType), cleanText(input.dimensions), cleanText(input.chipset), cleanText(input.notes), confidenceScore);
      }

      for (const alias of aliases) {
        db.prepare(`
          INSERT OR IGNORE INTO device_aliases (
            id, device_model_id, alias, normalized_alias, alias_type, confidence_score, status, created_at, updated_at
          ) VALUES (?, ?, ?, ?, 'supplier', ?, 'active', ?, ?)
        `).run(crypto.randomUUID(), modelId, alias, normalizeName(alias), confidenceScore, now, now);
      }

      const after = this.readDevice(modelId);
      if (!after) throw new Error('Unable to read device after save');
      this.recordChange('device_model', modelId, existing ? 'update' : 'create', input.actorUserId, before, after);
      return { device: after, duplicatePrevented: Boolean(existing), duplicateOf: existing?.id ?? null };
    });
  }

  createCompatibilityProfile(input: {
    code: string;
    name: string;
    type: CompatibilityProfileType;
    compatibilityType?: CompatibilityProfileType | null;
    fitPrecision: CompatibilityFitPrecision;
    confidenceScore?: number | null;
    confidenceDefault?: number | null;
    riskLevel?: CompatibilityRiskLevel | null;
    notes?: string | null;
    createdBy?: string | null;
    approvedBy?: string | null;
    approvalState?: CompatibilityApprovalState | null;
    status?: RetailEntityStatus | null;
  }) {
    const code = normalizeCode(input.code);
    const name = requiredText(input.name, 'اسم compatibility profile مطلوب');
    const type = normalizeProfileType(input.type);
    const compatibilityType = input.compatibilityType == null ? type : normalizeProfileType(input.compatibilityType);
    const fitPrecision = normalizeFitPrecision(input.fitPrecision);
    const confidenceScore = normalizeConfidence(input.confidenceScore, 0.5);
    const confidenceDefault = normalizeConfidence(input.confidenceDefault, confidenceScore);
    const riskLevel = normalizeRiskLevel(input.riskLevel, 'medium');
    const approvalState = normalizeApprovalState(input.approvalState, input.approvedBy ? 'approved' : 'pending');
    const status = normalizeStatus(input.status);

    return withTransaction(() => {
      const now = nowIso();
      const profileId = crypto.randomUUID();
      db.prepare(`
        INSERT INTO compatibility_profiles (
          id, code, name, type, compatibility_type, fit_precision, confidence_score,
          confidence_default, risk_level, notes, status, created_by, approved_by,
          approved_at, approval_state, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        profileId,
        code,
        name,
        toLegacyProfileType(type),
        compatibilityType,
        fitPrecision,
        confidenceScore,
        confidenceDefault,
        riskLevel,
        cleanText(input.notes),
        status,
        cleanText(input.createdBy),
        cleanText(input.approvedBy),
        input.approvedBy ? now : null,
        approvalState,
        now,
        now
      );
      const profile = this.getProfile(profileId);
      if (!profile) throw new Error('تعذر قراءة compatibility profile بعد الإنشاء');
      this.recordChange('compatibility_profile', profileId, 'create', input.createdBy ?? input.approvedBy ?? null, null, mapProfile(profile));
      return mapProfile(profile);
    });
  }

  listCompatibilityProfiles(filters: { search?: string | null; type?: CompatibilityProfileType | null; approvalState?: CompatibilityApprovalState | null; limit?: number | null } = {}) {
    const clauses = [`status <> 'archived'`];
    const params: Array<string | number> = [];
    const search = cleanText(filters.search);
    if (filters.type) {
      clauses.push(`COALESCE(compatibility_type, type) = ?`);
      params.push(normalizeProfileType(filters.type));
    }
    if (filters.approvalState) {
      clauses.push(`approval_state = ?`);
      params.push(normalizeApprovalState(filters.approvalState));
    }
    if (search) {
      clauses.push(`(code LIKE ? OR name LIKE ? OR COALESCE(notes, '') LIKE ?)`);
      const like = `%${search}%`;
      params.push(like, like, like);
    }
    params.push(Math.max(1, Math.min(500, Number(filters.limit ?? 250))));
    return (db.prepare(`
      SELECT
        id,
        code,
        name,
        type,
        COALESCE(compatibility_type, type) as compatibilityType,
        fit_precision as fitPrecision,
        confidence_score as confidenceScore,
        confidence_default as confidenceDefault,
        risk_level as riskLevel,
        notes,
        created_by as createdBy,
        approved_by as approvedBy,
        approved_at as approvedAt,
        approval_state as approvalState,
        status,
        created_at as createdAt,
        updated_at as updatedAt
      FROM compatibility_profiles
      WHERE ${clauses.join(' AND ')}
      ORDER BY updated_at DESC, code ASC
      LIMIT ?
    `).all(...params) as CompatibilityProfileRow[]).map(mapProfile);
  }

  private assertRuleEntity(entityType: CompatibilityRuleEntityType, entityId: string) {
    const table = {
      product: 'products',
      device_model: 'device_models',
      device_generation: 'device_generations',
      profile: 'compatibility_profiles'
    }[entityType];
    const row = db.prepare(`SELECT id FROM ${table} WHERE id = ? LIMIT 1`).get(entityId) as { id: string } | undefined;
    if (!row) throw new Error(`Compatibility ${entityType} not found`);
  }

  private getRule(ruleId: string) {
    const row = db.prepare(`
      SELECT
        r.id,
        r.source_entity_type as sourceEntityType,
        r.source_entity_id as sourceEntityId,
        r.target_entity_type as targetEntityType,
        r.target_entity_id as targetEntityId,
        r.rule_type as ruleType,
        r.confidence,
        r.evidence,
        r.priority,
        r.expires_at as expiresAt,
        r.approval_state as approvalState,
        r.suppressed,
        r.status,
        r.created_by as createdBy,
        r.approved_by as approvedBy,
        r.approved_at as approvedAt,
        r.created_at as createdAt,
        r.updated_at as updatedAt
      FROM compatibility_rules r
      WHERE r.id = ?
      LIMIT 1
    `).get(ruleId) as CompatibilityRuleRow | undefined;
    return row ? mapRule(row) : null;
  }

  createCompatibilityRule(input: {
    sourceEntityType: CompatibilityRuleEntityType;
    sourceEntityId: string;
    targetEntityType: CompatibilityRuleEntityType;
    targetEntityId: string;
    ruleType: CompatibilityRuleType;
    confidence?: number | null;
    evidence?: string | null;
    priority?: number | null;
    expiresAt?: string | null;
    approvalState?: CompatibilityApprovalState | null;
    actorUserId?: string | null;
  }) {
    const sourceEntityType = normalizeRuleEntityType(input.sourceEntityType);
    const targetEntityType = normalizeRuleEntityType(input.targetEntityType);
    const sourceEntityId = requiredText(input.sourceEntityId, 'Rule source id is required');
    const targetEntityId = requiredText(input.targetEntityId, 'Rule target id is required');
    if (sourceEntityType === targetEntityType && sourceEntityId === targetEntityId) throw new Error('Compatibility rule cannot point to itself');
    const ruleType = normalizeRuleType(input.ruleType);
    const confidence = normalizeConfidence(input.confidence, 0.5);
    const priority = Math.max(0, Math.floor(Number(input.priority ?? 100)));
    const approvalState = normalizeApprovalState(input.approvalState, 'pending');

    this.assertRuleEntity(sourceEntityType, sourceEntityId);
    this.assertRuleEntity(targetEntityType, targetEntityId);
    const validation = this.validateRuleBeforeActivation({
      sourceEntityType,
      sourceEntityId,
      targetEntityType,
      targetEntityId,
      ruleType,
      confidence,
      approvalState,
      status: 'active'
    });
    if (!validation.allowed && validation.runtimeEventType === 'compatibility.rule_duplicate_prevented') {
      this.recordRulePreventionEvent({
        validation,
        actorUserId: input.actorUserId,
        sourceEntityType,
        sourceEntityId,
        targetEntityType,
        targetEntityId,
        ruleType,
        approvalState,
        status: 'active',
        operation: 'create'
      });
      const existingRuleId = validation.duplicateRuleIds?.[0] ?? null;
      if (existingRuleId) {
        const existing = this.getRule(existingRuleId);
        if (existing) return existing;
      }
      throw new Error(validation.reason);
    }

    return withTransaction(() => {
      const now = nowIso();
      const ruleId = crypto.randomUUID();
      const effectiveApprovalState = validation.allowed ? approvalState : validation.suggestedState;
      db.prepare(`
        INSERT INTO compatibility_rules (
          id, source_entity_type, source_entity_id, target_entity_type, target_entity_id,
          rule_type, confidence, evidence, priority, expires_at, approval_state,
          suppressed, status, created_by, approved_by, approved_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'active', ?, ?, ?, ?, ?)
      `).run(
        ruleId,
        sourceEntityType,
        sourceEntityId,
        targetEntityType,
        targetEntityId,
        ruleType,
        confidence,
        cleanText(input.evidence),
        priority,
        cleanText(input.expiresAt),
        effectiveApprovalState,
        cleanText(input.actorUserId),
        effectiveApprovalState === 'approved' ? cleanText(input.actorUserId) : null,
        effectiveApprovalState === 'approved' ? now : null,
        now,
        now
      );
      const rule = this.getRule(ruleId);
      if (!rule) throw new Error('Unable to read compatibility rule after create');
      this.recordChange('compatibility_rule', ruleId, 'create', input.actorUserId, null, rule);
      if (!validation.allowed) {
        this.recordRulePreventionEvent({
          validation,
          ruleId,
          actorUserId: input.actorUserId,
          sourceEntityType,
          sourceEntityId,
          targetEntityType,
          targetEntityId,
          ruleType,
          approvalState,
          status: 'active',
          operation: 'create'
        });
      }
      this.scanCompatibilityConflicts({ actorUserId: input.actorUserId, autoSuppress: true });
      if (effectiveApprovalState === 'approved') this.rebuildProductGraph({ actorUserId: input.actorUserId });
      this.clearGraphCache();
      return rule;
    });
  }

  listCompatibilityRules(filters: { search?: string | null; approvalState?: CompatibilityApprovalState | null; entityId?: string | null; limit?: number | null } = {}) {
    const clauses = [`r.status <> 'archived'`];
    const params: Array<string | number> = [];
    if (filters.approvalState) {
      clauses.push(`r.approval_state = ?`);
      params.push(normalizeApprovalState(filters.approvalState));
    }
    const entityId = optionalId(filters.entityId);
    if (entityId) {
      clauses.push(`(r.source_entity_id = ? OR r.target_entity_id = ?)`);
      params.push(entityId, entityId);
    }
    const search = cleanText(filters.search);
    if (search) {
      clauses.push(`(r.rule_type LIKE ? OR COALESCE(r.evidence, '') LIKE ?)`);
      const like = `%${search}%`;
      params.push(like, like);
    }
    params.push(Math.max(1, Math.min(500, Number(filters.limit ?? 250))));
    return (db.prepare(`
      SELECT
        r.id,
        r.source_entity_type as sourceEntityType,
        r.source_entity_id as sourceEntityId,
        r.target_entity_type as targetEntityType,
        r.target_entity_id as targetEntityId,
        r.rule_type as ruleType,
        r.confidence,
        r.evidence,
        r.priority,
        r.expires_at as expiresAt,
        r.approval_state as approvalState,
        r.suppressed,
        r.status,
        r.created_by as createdBy,
        r.approved_by as approvedBy,
        r.approved_at as approvedAt,
        r.created_at as createdAt,
        r.updated_at as updatedAt
      FROM compatibility_rules r
      WHERE ${clauses.join(' AND ')}
      ORDER BY r.updated_at DESC, r.priority ASC
      LIMIT ?
    `).all(...params) as CompatibilityRuleRow[]).map(mapRule);
  }

  approveCompatibilityRule(input: { ruleId: string; actorUserId: string; approved?: boolean; note?: string | null }) {
    const ruleId = requiredText(input.ruleId, 'Rule id is required');
    const actorUserId = requiredText(input.actorUserId, 'Actor user id is required');
    return withTransaction(() => {
      const before = this.getRule(ruleId);
      if (!before) throw new Error('Compatibility rule not found');
      const now = nowIso();
      const nextState: CompatibilityApprovalState = input.approved === false ? 'rejected' : 'approved';
      if (nextState === 'approved') {
        const validation = this.validateRuleBeforeActivation({
          ruleId,
          sourceEntityType: before.sourceEntityType,
          sourceEntityId: before.sourceEntityId,
          targetEntityType: before.targetEntityType,
          targetEntityId: before.targetEntityId,
          ruleType: before.ruleType,
          confidence: before.confidence,
          approvalState: nextState,
          status: before.status
        });
        if (!validation.allowed) {
          const preventedStatus: RetailEntityStatus = validation.suggestedState === 'archived' ? 'archived' : before.status;
          db.prepare(`
            UPDATE compatibility_rules
            SET approval_state = ?, status = ?, approved_by = NULL, approved_at = NULL, updated_at = ?
            WHERE id = ?
          `).run(validation.suggestedState, preventedStatus, now, ruleId);
          const after = this.getRule(ruleId);
          this.recordRulePreventionEvent({
            validation,
            ruleId,
            actorUserId,
            sourceEntityType: before.sourceEntityType,
            sourceEntityId: before.sourceEntityId,
            targetEntityType: before.targetEntityType,
            targetEntityId: before.targetEntityId,
            ruleType: before.ruleType,
            approvalState: nextState,
            status: preventedStatus,
            operation: 'approve'
          });
          this.recordChange('compatibility_rule', ruleId, 'approve_prevented', actorUserId, before, after);
          this.clearGraphCache();
          return after;
        }
      }
      db.prepare(`
        UPDATE compatibility_rules
        SET approval_state = ?, approved_by = ?, approved_at = ?, updated_at = ?, suppressed = CASE WHEN ? = 'approved' THEN 0 ELSE suppressed END
        WHERE id = ?
      `).run(nextState, actorUserId, nextState === 'approved' ? now : null, now, nextState, ruleId);
      const after = this.getRule(ruleId);
      this.recordChange('compatibility_rule', ruleId, nextState, actorUserId, before, after);
      this.scanCompatibilityConflicts({ actorUserId, autoSuppress: true });
      this.rebuildProductGraph({ actorUserId });
      return after;
    });
  }

  updateCompatibilityRule(input: {
    ruleId: string;
    actorUserId: string;
    sourceEntityType?: CompatibilityRuleEntityType | null;
    sourceEntityId?: string | null;
    targetEntityType?: CompatibilityRuleEntityType | null;
    targetEntityId?: string | null;
    ruleType?: CompatibilityRuleType | null;
    confidence?: number | null;
    evidence?: string | null;
    priority?: number | null;
    expiresAt?: string | null;
    approvalState?: CompatibilityApprovalState | null;
    status?: RetailEntityStatus | null;
  }) {
    const ruleId = requiredText(input.ruleId, 'Rule id is required');
    const actorUserId = requiredText(input.actorUserId, 'Actor user id is required');
    return withTransaction(() => {
      const before = this.getRule(ruleId);
      if (!before) throw new Error('Compatibility rule not found');
      const sourceEntityType = input.sourceEntityType == null ? before.sourceEntityType : normalizeRuleEntityType(input.sourceEntityType);
      const sourceEntityId = input.sourceEntityId == null ? before.sourceEntityId : requiredText(input.sourceEntityId, 'Rule source id is required');
      const targetEntityType = input.targetEntityType == null ? before.targetEntityType : normalizeRuleEntityType(input.targetEntityType);
      const targetEntityId = input.targetEntityId == null ? before.targetEntityId : requiredText(input.targetEntityId, 'Rule target id is required');
      if (sourceEntityType === targetEntityType && sourceEntityId === targetEntityId) throw new Error('Compatibility rule cannot point to itself');
      const ruleType = input.ruleType == null ? before.ruleType : normalizeRuleType(input.ruleType);
      const confidence = input.confidence == null ? before.confidence : normalizeConfidence(input.confidence, before.confidence);
      const priority = input.priority == null ? before.priority : Math.max(0, Math.floor(Number(input.priority)));
      const approvalState = input.approvalState == null ? before.approvalState : normalizeApprovalState(input.approvalState, before.approvalState);
      const status = input.status == null ? before.status : normalizeStatus(input.status);
      this.assertRuleEntity(sourceEntityType, sourceEntityId);
      this.assertRuleEntity(targetEntityType, targetEntityId);

      const validation = this.validateRuleBeforeActivation({
        ruleId,
        sourceEntityType,
        sourceEntityId,
        targetEntityType,
        targetEntityId,
        ruleType,
        confidence,
        approvalState,
        status
      });
      if (!validation.allowed && validation.runtimeEventType === 'compatibility.rule_duplicate_prevented') {
        this.recordRulePreventionEvent({
          validation,
          ruleId,
          actorUserId,
          sourceEntityType,
          sourceEntityId,
          targetEntityType,
          targetEntityId,
          ruleType,
          approvalState,
          status,
          operation: 'update'
        });
        this.recordChange('compatibility_rule', ruleId, 'update_prevented', actorUserId, before, before);
        return before;
      }

      const now = nowIso();
      const effectiveApprovalState = validation.allowed ? approvalState : validation.suggestedState;
      const effectiveStatus: RetailEntityStatus = !validation.allowed && validation.suggestedState === 'archived' ? 'archived' : status;
      db.prepare(`
        UPDATE compatibility_rules
        SET source_entity_type = ?, source_entity_id = ?, target_entity_type = ?, target_entity_id = ?,
            rule_type = ?, confidence = ?, evidence = ?, priority = ?, expires_at = ?,
            approval_state = ?, status = ?, approved_by = ?, approved_at = ?, updated_at = ?
        WHERE id = ?
      `).run(
        sourceEntityType,
        sourceEntityId,
        targetEntityType,
        targetEntityId,
        ruleType,
        confidence,
        input.evidence === undefined ? before.evidence ?? null : cleanText(input.evidence),
        priority,
        input.expiresAt === undefined ? before.expiresAt ?? null : cleanText(input.expiresAt),
        effectiveApprovalState,
        effectiveStatus,
        effectiveApprovalState === 'approved' ? actorUserId : null,
        effectiveApprovalState === 'approved' ? (before.approvalState === 'approved' ? before.approvedAt ?? now : now) : null,
        now,
        ruleId
      );
      const after = this.getRule(ruleId);
      if (!validation.allowed) {
        this.recordRulePreventionEvent({
          validation,
          ruleId,
          actorUserId,
          sourceEntityType,
          sourceEntityId,
          targetEntityType,
          targetEntityId,
          ruleType,
          approvalState,
          status: effectiveStatus,
          operation: 'update'
        });
      }
      this.recordChange('compatibility_rule', ruleId, validation.allowed ? 'update' : 'update_prevented', actorUserId, before, after);
      if (before.approvalState === 'approved' || effectiveApprovalState === 'approved') this.rebuildProductGraph({ actorUserId });
      else this.clearGraphCache();
      return after;
    });
  }

  linkDeviceToProfile(input: {
    deviceModelId: string;
    deviceVariantId?: string | null;
    compatibilityProfileId: string;
    compatibilityType?: CompatibilityProfileType | null;
    confidenceScore?: number | null;
    source?: string | null;
  }) {
    const deviceModelId = requiredText(input.deviceModelId, 'معرف موديل الجهاز مطلوب');
    const deviceVariantId = cleanText(input.deviceVariantId);
    const profile = this.assertProfile(requiredText(input.compatibilityProfileId, 'معرف compatibility profile مطلوب'));
    const compatibilityType = input.compatibilityType == null ? profile.type : normalizeProfileType(input.compatibilityType);
    const legacyCompatibilityType = toLegacyProfileType(compatibilityType);
    const confidenceScore = normalizeConfidence(input.confidenceScore, profile.confidenceScore);

    return withTransaction(() => {
      const model = db.prepare(`SELECT id FROM device_models WHERE id = ? LIMIT 1`).get(deviceModelId) as { id: string } | undefined;
      if (!model) throw new Error('موديل الجهاز غير موجود');
      if (deviceVariantId) {
        const variant = db.prepare(`SELECT id FROM device_variants WHERE id = ? AND model_id = ? LIMIT 1`).get(deviceVariantId, deviceModelId) as { id: string } | undefined;
        if (!variant) throw new Error('نسخة الجهاز لا تتبع الموديل المحدد');
      }
      const now = nowIso();
      const existing = db.prepare(`
        SELECT id FROM device_profile_links
        WHERE device_model_id = ?
          AND IFNULL(device_variant_id, '') = IFNULL(?, '')
          AND compatibility_profile_id = ?
          AND compatibility_type = ?
        LIMIT 1
      `).get(deviceModelId, deviceVariantId, profile.id, legacyCompatibilityType) as { id: string } | undefined;
      const linkId = existing?.id ?? crypto.randomUUID();
      if (existing) {
        db.prepare(`
          UPDATE device_profile_links
          SET confidence_score = ?, source = ?, created_at = ?
          WHERE id = ?
        `).run(confidenceScore, cleanText(input.source), now, linkId);
      } else {
        db.prepare(`
          INSERT INTO device_profile_links (
            id, device_model_id, device_variant_id, compatibility_profile_id,
            compatibility_type, confidence_score, source, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `).run(linkId, deviceModelId, deviceVariantId, profile.id, legacyCompatibilityType, confidenceScore, cleanText(input.source), now);
      }
      db.prepare(`
        INSERT OR IGNORE INTO compatibility_profile_devices (
          id, compatibility_profile_id, device_model_id, device_variant_id, compatibility_type,
          confidence_score, source, status, created_by, approved_by, approved_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'active', NULL, NULL, NULL, ?, ?)
      `).run(linkId, profile.id, deviceModelId, deviceVariantId, compatibilityType, confidenceScore, cleanText(input.source), now, now);
      db.prepare(`
        UPDATE compatibility_profile_devices
        SET confidence_score = ?, source = ?, updated_at = ?
        WHERE id = ?
      `).run(confidenceScore, cleanText(input.source), now, linkId);
      this.clearGraphCache();
      return { linkId, deviceModelId, deviceVariantId, compatibilityProfileId: profile.id, compatibilityType, confidenceScore, createdAt: now };
    });
  }

  linkProductToProfile(input: {
    productId: string;
    compatibilityProfileId: string;
    relationType: ProductCompatibilityRelationType;
    confidenceScore?: number | null;
    notes?: string | null;
  }) {
    const productId = requiredText(input.productId, 'معرف المنتج مطلوب');
    const profile = this.assertProfile(requiredText(input.compatibilityProfileId, 'معرف compatibility profile مطلوب'));
    const relationType = normalizeRelationType(input.relationType);
    const confidenceScore = normalizeConfidence(input.confidenceScore, profile.confidenceScore);

    return withTransaction(() => {
      this.assertProductExists(productId);
      const now = new Date().toISOString();
      const existing = db.prepare(`
        SELECT id FROM product_profile_links
        WHERE product_id = ? AND compatibility_profile_id = ? AND relation_type = ?
        LIMIT 1
      `).get(productId, profile.id, relationType) as { id: string } | undefined;
      const linkId = existing?.id ?? crypto.randomUUID();
      if (existing) {
        db.prepare(`
          UPDATE product_profile_links
          SET confidence_score = ?, notes = ?, created_at = ?
          WHERE id = ?
        `).run(confidenceScore, cleanText(input.notes), now, linkId);
      } else {
        db.prepare(`
          INSERT INTO product_profile_links (
            id, product_id, compatibility_profile_id, relation_type, confidence_score, notes, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?)
        `).run(linkId, productId, profile.id, relationType, confidenceScore, cleanText(input.notes), now);
      }
      const row = db.prepare(`
        SELECT
          id,
          product_id as productId,
          compatibility_profile_id as compatibilityProfileId,
          relation_type as relationType,
          confidence_score as confidenceScore,
          notes,
          created_at as createdAt
        FROM product_profile_links
        WHERE id = ?
      `).get(linkId) as ProductCompatibilityLinkRow | undefined;
      if (!row) throw new Error('تعذر قراءة رابط المنتج بعد الحفظ');
      const profileProductRelation = relationType === 'alternative'
        ? 'replacement'
        : relationType === 'required'
          ? 'requires_adapter'
          : relationType;
      db.prepare(`
        INSERT OR IGNORE INTO compatibility_profile_products (
          id, compatibility_profile_id, product_id, relation_type, confidence_score, notes,
          status, created_by, approved_by, approved_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'active', NULL, NULL, NULL, ?, ?)
      `).run(linkId, profile.id, productId, profileProductRelation, confidenceScore, cleanText(input.notes), now, now);
      db.prepare(`
        UPDATE compatibility_profile_products
        SET confidence_score = ?, notes = ?, updated_at = ?
        WHERE id = ?
      `).run(confidenceScore, cleanText(input.notes), now, linkId);
      this.clearGraphCache();
      return mapProductLink(row);
    });
  }

  private resolveCompatibleDevices(productId: string) {
    const sourceProductId = requiredText(productId, 'معرف المنتج مطلوب');
    this.assertProductExists(sourceProductId);
    return (db.prepare(`
      SELECT
        dm.id as deviceModelId,
        dv.id as deviceVariantId,
        db.name as brandName,
        dm.name as modelName,
        dv.name as variantName,
        cp.id as compatibilityProfileId,
        cp.name as compatibilityProfileName,
        dpl.compatibility_type as compatibilityType,
        MIN(dpl.confidence_score, cp.confidence_score) as confidenceScore,
        cp.fit_precision as fitPrecision
      FROM product_profile_links source
      JOIN compatibility_profiles cp ON cp.id = source.compatibility_profile_id AND cp.status = 'active'
      JOIN device_profile_links dpl ON dpl.compatibility_profile_id = cp.id
      JOIN device_models dm ON dm.id = dpl.device_model_id AND dm.status <> 'archived'
      JOIN device_brands db ON db.id = dm.brand_id AND db.status <> 'archived'
      LEFT JOIN device_variants dv ON dv.id = dpl.device_variant_id AND dv.status <> 'archived'
      WHERE source.product_id = ?
        AND source.relation_type <> 'incompatible'
      GROUP BY dm.id, dv.id, db.name, dm.name, dv.name, cp.id, cp.name, dpl.compatibility_type, dpl.confidence_score, cp.fit_precision
      ORDER BY confidenceScore DESC, db.name ASC, dm.name ASC, COALESCE(dv.name, '') ASC
      LIMIT 100
    `).all(sourceProductId) as unknown as Array<DeviceSuggestionRow>).map((row) => ({
      ...row,
      confidenceScore: combineConfidence(row.confidenceScore, row.sourceConfidenceScore, row.profileConfidenceScore, precisionConfidence(row.fitPrecision))
    }));
  }

  calculateConfidence(input: {
    confidenceScore?: number | null;
    sourceConfidenceScore?: number | null;
    targetConfidenceScore?: number | null;
    profileConfidenceScore?: number | null;
    fitPrecision?: CompatibilityFitPrecision | null;
    relationType?: ProductCompatibilityRelationType | null;
  }) {
    const score = combineConfidence(
      input.confidenceScore,
      input.sourceConfidenceScore,
      input.targetConfidenceScore,
      input.profileConfidenceScore,
      precisionConfidence(input.fitPrecision)
    );
    const blocked = input.relationType === 'incompatible';
    return {
      confidence: score,
      confidenceScore: score,
      confidenceLevel: confidenceLevel(score, blocked)
    };
  }

  resolveConflicts(productId: string): CompatibilityGraphWarning[] {
    const sourceProductId = requiredText(productId, 'Product id is required');
    this.assertProductExists(sourceProductId);
    const rows = db.prepare(`
      WITH candidate_rows AS (
        SELECT
          CASE WHEN r.source_product_id = ? THEN r.target_product_id ELSE r.source_product_id END as productId,
          p.name as productName,
          r.relation_type as relationType,
          COALESCE(r.confidence_score, 0.5) as confidenceScore,
          'direct_rule' as source
        FROM product_compatibility_rules r
        JOIN products p ON p.id = CASE WHEN r.source_product_id = ? THEN r.target_product_id ELSE r.source_product_id END
        WHERE r.status = 'active'
          AND (r.source_product_id = ? OR r.target_product_id = ?)
        UNION ALL
        SELECT
          target.product_id as productId,
          p.name as productName,
          target.relation_type as relationType,
          COALESCE(target.confidence_score, 0.5) as confidenceScore,
          'shared_profile' as source
        FROM product_profile_links source
        JOIN compatibility_profiles cp ON cp.id = source.compatibility_profile_id AND cp.status = 'active'
        JOIN product_profile_links target ON target.compatibility_profile_id = source.compatibility_profile_id
        JOIN products p ON p.id = target.product_id
        WHERE source.product_id = ?
          AND target.product_id <> source.product_id
      )
      SELECT
        productId,
        productName,
        MAX(CASE WHEN relationType = 'incompatible' THEN 1 ELSE 0 END) as hasIncompatible,
        MAX(CASE WHEN relationType <> 'incompatible' THEN 1 ELSE 0 END) as hasPositive,
        MAX(confidenceScore) as confidenceScore
      FROM candidate_rows
      GROUP BY productId, productName
      HAVING hasIncompatible = 1 AND hasPositive = 1
      ORDER BY productName ASC
    `).all(sourceProductId, sourceProductId, sourceProductId, sourceProductId, sourceProductId) as Array<{
      productId: string;
      productName: string;
      confidenceScore: number;
    }>;

    return rows.map((row) => ({
      code: 'conflicting_rules' as const,
      message: `Conflicting compatibility rules for ${row.productName}`,
      source: 'direct_rule' as const,
      productId: row.productId,
      confidenceScore: Number(row.confidenceScore ?? 0),
      details: 'A positive compatibility signal and an incompatible signal both exist for this pair.'
    }));
  }

  resolveCompatibilityGraph(productId: string, options: { threshold?: number | null; includeWarnings?: boolean | null } = {}): CompatibilityGraphResult {
    const sourceProductId = requiredText(productId, 'معرف المنتج مطلوب');
    const threshold = normalizeThreshold(options.threshold, 0.7);
    const includeWarnings = Boolean(options.includeWarnings);
    this.assertProductExists(sourceProductId);

    const linkedProfiles = (db.prepare(`
      SELECT
        cp.id,
        cp.code,
        cp.name,
        cp.type,
        cp.fit_precision as fitPrecision,
        cp.confidence_score as confidenceScore,
        cp.notes,
        cp.status,
        cp.created_at as createdAt,
        cp.updated_at as updatedAt
      FROM product_profile_links ppl
      JOIN compatibility_profiles cp ON cp.id = ppl.compatibility_profile_id
      WHERE ppl.product_id = ?
        AND cp.status = 'active'
    `).all(sourceProductId) as unknown as CompatibilityProfileRow[]).map(mapProfile);

    const directRuleRows = db.prepare(`
      SELECT
        r.id,
        CASE WHEN r.source_product_id = ? THEN r.target_product_id ELSE r.source_product_id END as otherProductId,
        p.sku,
        p.name,
        p.price_retail as price,
        r.relation_type as relationType,
        COALESCE(r.confidence_score, 0.5) as confidenceScore,
        r.reason,
        r.compatibility_profile_id as compatibilityProfileId,
        cp.name as compatibilityProfileName,
        cp.fit_precision as fitPrecision,
        CASE WHEN r.source_product_id = ? THEN 'forward' ELSE 'reverse' END as direction
      FROM product_compatibility_rules r
      LEFT JOIN compatibility_profiles cp ON cp.id = r.compatibility_profile_id
      JOIN products p ON p.id = CASE WHEN r.source_product_id = ? THEN r.target_product_id ELSE r.source_product_id END AND COALESCE(p.is_active, 1) = 1
      WHERE r.status = 'active'
        AND (r.source_product_id = ? OR r.target_product_id = ?)
    `).all(sourceProductId, sourceProductId, sourceProductId, sourceProductId, sourceProductId) as Array<DirectRuleRow & { otherProductId: string; sku: string; name: string; price: number }>;

    const profileSuggestionRows = db.prepare(`
      SELECT
        p.id as productId,
        p.sku,
        p.name,
        p.price_retail as price,
        target.relation_type as relationType,
        COALESCE(target.confidence_score, 0.5) as confidenceScore,
        target.notes as reason,
        target.compatibility_profile_id as compatibilityProfileId,
        cp.name as compatibilityProfileName,
        cp.fit_precision as fitPrecision
      FROM product_profile_links source
      JOIN compatibility_profiles cp ON cp.id = source.compatibility_profile_id AND cp.status = 'active'
      JOIN product_profile_links target ON target.compatibility_profile_id = source.compatibility_profile_id
      JOIN products p ON p.id = target.product_id AND COALESCE(p.is_active, 1) = 1
      WHERE source.product_id = ?
        AND target.product_id <> source.product_id
        AND source.relation_type <> 'incompatible'
    `).all(sourceProductId) as Array<CandidateRow>;

    const byProduct = new Map<string, Array<CandidateRow & { source: 'direct_rule' | 'shared_profile' }>>();
    const directRules: CompatibilityGraphRule[] = [];
    const blockedProducts = new Set<string>();
    const warnings: CompatibilityGraphWarning[] = this.resolveConflicts(sourceProductId);

    for (const row of directRuleRows) {
      const directConfidence = this.calculateConfidence({
        confidenceScore: row.confidenceScore,
        fitPrecision: row.fitPrecision,
        relationType: row.relationType
      });
      directRules.push({
        otherProductId: row.otherProductId,
        relationType: row.relationType,
        confidenceScore: directConfidence.confidenceScore,
        confidenceLevel: directConfidence.confidenceLevel,
        reason: row.reason,
        direction: row.direction,
        compatibilityProfileId: row.compatibilityProfileId,
        compatibilityProfileName: row.compatibilityProfileName,
        source: 'direct_rule'
      });
      const productIdKey = row.otherProductId;
      const array = byProduct.get(productIdKey) ?? [];
      array.push({ ...row, productId: row.otherProductId, source: 'direct_rule' });
      byProduct.set(productIdKey, array);
      if (row.relationType === 'incompatible') blockedProducts.add(row.otherProductId);
    }

    for (const row of profileSuggestionRows) {
      const productIdKey = row.productId;
      const array = byProduct.get(productIdKey) ?? [];
      array.push({ ...row, source: 'shared_profile' });
      byProduct.set(productIdKey, array);
      if (row.relationType === 'incompatible') blockedProducts.add(row.productId);
    }

    const compatibleProducts: CompatibilityGraphSuggestion[] = [];
    const recommendedProducts: CompatibilityGraphSuggestion[] = [];
    const requiredProducts: CompatibilityGraphSuggestion[] = [];
    const alternatives: CompatibilityGraphSuggestion[] = [];
    const incompatibleProducts: CompatibilityGraphSuggestion[] = [];

    for (const [candidateProductId, rows] of byProduct) {
      const sorted = rows.slice().sort((a, b) => {
        const priorityA = candidatePriority(a.relationType, a.source);
        const priorityB = candidatePriority(b.relationType, b.source);
        if (priorityA !== priorityB) return priorityA - priorityB;
        return b.confidenceScore - a.confidenceScore;
      });

      const incompatibleDirect = sorted.find((row) => row.source === 'direct_rule' && row.relationType === 'incompatible');
      const hasPositive = sorted.some((row) => row.relationType !== 'incompatible');
      if (incompatibleDirect) {
        const incompatibleConfidence = this.calculateConfidence({
          confidenceScore: incompatibleDirect.confidenceScore,
          fitPrecision: incompatibleDirect.fitPrecision,
          relationType: incompatibleDirect.relationType
        });
        incompatibleProducts.push({
          productId: candidateProductId,
          sku: incompatibleDirect.sku,
          name: incompatibleDirect.name,
          price: incompatibleDirect.price,
          relationType: 'incompatible',
          compatibilityProfileId: incompatibleDirect.compatibilityProfileId ?? null,
          compatibilityProfileName: incompatibleDirect.compatibilityProfileName ?? null,
          confidenceScore: incompatibleConfidence.confidenceScore,
          confidence: incompatibleConfidence.confidence,
          confidenceLevel: incompatibleConfidence.confidenceLevel,
          source: 'direct_rule',
          warning: hasPositive ? 'conflicting_rules' : null,
          reason: incompatibleDirect.reason ?? 'Direct incompatible rule'
        });
        if (hasPositive && !warnings.some((warning) => warning.code === 'conflicting_rules' && warning.productId === candidateProductId)) {
          warnings.push({
            code: 'conflicting_rules',
            message: `تناقض في القواعد مع المنتج ${incompatibleDirect.name}`,
            source: 'direct_rule',
            productId: candidateProductId,
            relationType: incompatibleDirect.relationType,
            confidenceScore: combineConfidence(incompatibleDirect.confidenceScore, precisionConfidence(incompatibleDirect.fitPrecision)),
            details: 'هناك علاقة متوافقة وحظر مباشر لهذا الزوج من المنتجات'
          });
        }
        continue;
      }

      const chosen = sorted[0];
      if (!chosen) continue;
      const confidenceResult = this.calculateConfidence({
        confidenceScore: chosen.confidenceScore,
        fitPrecision: chosen.fitPrecision,
        relationType: chosen.relationType
      });
      const confidenceScore = confidenceResult.confidenceScore;
      const output: CompatibilityGraphSuggestion = {
        productId: candidateProductId,
        sku: chosen.sku,
        name: chosen.name,
        price: chosen.price,
        relationType: chosen.relationType,
        compatibilityProfileId: chosen.compatibilityProfileId ?? null,
        compatibilityProfileName: chosen.compatibilityProfileName ?? null,
        confidenceScore,
        confidence: confidenceResult.confidence,
        confidenceLevel: confidenceResult.confidenceLevel,
        source: chosen.source,
        warning: confidenceScore < threshold ? 'low_confidence' : null,
        reason: chosen.reason ?? (chosen.source === 'shared_profile' ? 'ملف توافق مشترك' : 'قاعدة توافق مباشرة')
      };

      if (output.confidenceScore < threshold) {
        warnings.push({
          code: 'low_confidence',
          message: `اقتراح منخفض الثقة لمنتج ${output.name}`,
          source: chosen.source,
          productId: output.productId,
          relationType: output.relationType,
          confidenceScore: output.confidenceScore,
          details: 'اقتراح التوافق هذا أقل من عتبة الثقة الافتراضية'
        });
      }

      if (output.confidenceScore < threshold && !includeWarnings) {
        continue;
      }

      if (output.relationType === 'required') requiredProducts.push(output);
      else if (output.relationType === 'recommended') recommendedProducts.push(output);
      else if (output.relationType === 'compatible') compatibleProducts.push(output);
      else if (output.relationType === 'alternative') alternatives.push(output);
      else if (output.relationType === 'incompatible') incompatibleProducts.push(output);
    }

    const allSuggestionScores = [...requiredProducts, ...recommendedProducts, ...compatibleProducts, ...alternatives].map((item) => item.confidenceScore);
    const confidenceSummary = {
      highest: allSuggestionScores.length ? Math.max(...allSuggestionScores) : 0,
      lowest: allSuggestionScores.length ? Math.min(...allSuggestionScores) : 0,
      average: allSuggestionScores.length ? allSuggestionScores.reduce((sum, value) => sum + value, 0) / allSuggestionScores.length : 0,
      threshold
    };

    if (!linkedProfiles.length && !directRuleRows.length && !this.resolveCompatibleDevices(sourceProductId).length) {
      warnings.push({
        code: 'no_compatibility_data',
        message: 'لا توجد بيانات توافق لهذا المنتج بعد.',
        source: 'fallback',
        details: 'لا يوجد قواعد مباشرة أو ملف توافق أو أجهزة مرتبطة.'
      });
    }

    return {
      directRules,
      linkedProfiles,
      compatibleDevices: this.resolveCompatibleDevices(sourceProductId),
      compatibleProducts,
      incompatibleProducts,
      recommendedProducts,
      requiredProducts,
      alternatives,
      confidenceSummary,
      warnings
    };
  }

  getCompatibleProducts(productId: string, options: { threshold?: number | null; includeWarnings?: boolean | null } = {}) {
    const sourceProductId = requiredText(productId, 'معرف المنتج مطلوب');
    this.assertProductExists(sourceProductId);
    // POS runtime optimization: prefer cached suggestions
    const cached = this.getCachedCompatibilityGraph(sourceProductId);
    if (cached && cached.edges && Array.isArray(cached.edges)) {
      const threshold = normalizeThreshold(options.threshold, 0.8);
      const suggestions: ProductCompatibilitySuggestion[] = [];
      for (const e of cached.edges) {
        // map edge types
        const et = e.edgeType;
        if (et === 'incompatible_with') {
          suggestions.push({ productId: e.targetProductId, sku: '', name: e.targetProductName ?? '', price: 0, relationType: 'incompatible', confidenceScore: e.confidence, reason: 'Approved incompatible compatibility edge', source: e.sourceKind as any });
          continue;
        }
        const isRequired = et === 'requires';
        const isRecommended = et === 'recommended_with';
        const isCompatible = et === 'compatible_with' || et === 'replacement_for' || et === 'upgrade_of';
        if (isRequired || isRecommended) {
          suggestions.push({ productId: e.targetProductId, sku: '', name: e.targetProductName ?? '', price: 0, relationType: isRequired ? 'required' : 'recommended', confidenceScore: e.confidence, reason: null, source: e.sourceKind as any });
          continue;
        }
        if (isCompatible && e.confidence >= threshold) {
          suggestions.push({ productId: e.targetProductId, sku: '', name: e.targetProductName ?? '', price: 0, relationType: 'compatible', confidenceScore: e.confidence, reason: null, source: e.sourceKind as any });
        }
      }
      return suggestions.sort((a, b) => b.confidenceScore - a.confidenceScore).slice(0, 20);
    }
    // fallback to full resolver (heavier)
    const graph = this.resolveCompatibilityGraph(sourceProductId, options);
    return [
      ...graph.requiredProducts,
      ...graph.recommendedProducts,
      ...graph.compatibleProducts,
      ...graph.alternatives
    ].sort((a, b) => b.confidenceScore - a.confidenceScore || a.name.localeCompare(b.name, 'ar')).slice(0, 20);
  }

  getCompatibleDevices(productId: string) {
    const sourceProductId = requiredText(productId, 'معرف المنتج مطلوب');
    this.assertProductExists(sourceProductId);
    const sql = `
      SELECT
        dm.id as deviceModelId,
        dv.id as deviceVariantId,
        db.name as brandName,
        dm.name as modelName,
        dv.name as variantName,
        cp.id as compatibilityProfileId,
        cp.name as compatibilityProfileName,
        dpl.compatibility_type as compatibilityType,
        MIN(source.confidence_score, dpl.confidence_score, cp.confidence_score) as confidenceScore,
        source.confidence_score as sourceConfidenceScore,
        cp.confidence_score as profileConfidenceScore,
        cp.fit_precision as fitPrecision
      FROM product_profile_links source
      JOIN compatibility_profiles cp ON cp.id = source.compatibility_profile_id AND cp.status = 'active'
      JOIN device_profile_links dpl ON dpl.compatibility_profile_id = cp.id
      JOIN device_models dm ON dm.id = dpl.device_model_id AND dm.status <> 'archived'
      JOIN device_brands db ON db.id = dm.brand_id AND db.status <> 'archived'
      LEFT JOIN device_variants dv ON dv.id = dpl.device_variant_id AND dv.status <> 'archived'
      WHERE source.product_id = ?
        AND source.relation_type <> 'incompatible'
      ORDER BY confidenceScore DESC, db.name ASC, dm.name ASC, COALESCE(dv.name, '') ASC
      LIMIT 100
    `;
    return (db.prepare(sql).all(sourceProductId) as unknown as DeviceSuggestionRow[]).map((row) => ({
      ...row,
      confidenceScore: combineConfidence(row.confidenceScore, row.sourceConfidenceScore, row.profileConfidenceScore, precisionConfidence(row.fitPrecision))
    }));
  }

  private insertConflict(input: {
    conflictType: CompatibilityConflict['conflictType'];
    severity: CompatibilityConflict['severity'];
    sourceEntityType?: string | null;
    sourceEntityId?: string | null;
    targetEntityType?: string | null;
    targetEntityId?: string | null;
    ruleId?: string | null;
    relatedRuleId?: string | null;
    details: Record<string, unknown>;
    autoSuppressed?: boolean;
    actorUserId?: string | null;
  }) {
    const existing = db.prepare(`
      SELECT id FROM compatibility_conflicts
      WHERE conflict_type = ?
        AND IFNULL(source_entity_type, '') = IFNULL(?, '')
        AND IFNULL(source_entity_id, '') = IFNULL(?, '')
        AND IFNULL(target_entity_type, '') = IFNULL(?, '')
        AND IFNULL(target_entity_id, '') = IFNULL(?, '')
        AND IFNULL(rule_id, '') = IFNULL(?, '')
        AND IFNULL(related_rule_id, '') = IFNULL(?, '')
        AND approval_state IN ('open', 'pending_approval', 'suppressed')
      LIMIT 1
    `).get(input.conflictType, input.sourceEntityType ?? null, input.sourceEntityId ?? null, input.targetEntityType ?? null, input.targetEntityId ?? null, input.ruleId ?? null, input.relatedRuleId ?? null) as { id: string } | undefined;
    const now = nowIso();
    const conflictId = existing?.id ?? crypto.randomUUID();
    if (existing) {
      db.prepare(`
        UPDATE compatibility_conflicts
        SET severity = ?, details_json = ?, auto_suppressed = MAX(auto_suppressed, ?), updated_at = ?
        WHERE id = ?
      `).run(input.severity, JSON.stringify(input.details), input.autoSuppressed ? 1 : 0, now, conflictId);
    } else {
      db.prepare(`
        INSERT INTO compatibility_conflicts (
          id, conflict_type, severity, source_entity_type, source_entity_id, target_entity_type,
          target_entity_id, rule_id, related_rule_id, details_json, auto_suppressed,
          approval_state, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        conflictId,
        input.conflictType,
        input.severity,
        input.sourceEntityType ?? null,
        input.sourceEntityId ?? null,
        input.targetEntityType ?? null,
        input.targetEntityId ?? null,
        input.ruleId ?? null,
        input.relatedRuleId ?? null,
        JSON.stringify(input.details),
        input.autoSuppressed ? 1 : 0,
        input.autoSuppressed ? 'suppressed' : 'open',
        now,
        now
      );
    }
    db.prepare(`
      INSERT INTO compatibility_conflict_events (id, conflict_id, event_type, actor_user_id, before_json, after_json, notes, created_at)
      VALUES (?, ?, ?, ?, NULL, ?, ?, ?)
    `).run(crypto.randomUUID(), conflictId, existing ? 'rescan' : 'detected', cleanText(input.actorUserId), JSON.stringify(input.details), input.autoSuppressed ? 'auto suppression applied' : null, now);
    return conflictId;
  }

  scanCompatibilityConflicts(options: { actorUserId?: string | null; autoSuppress?: boolean | null } = {}) {
    return withTransaction(() => {
      const now = nowIso();
      const detected: string[] = [];
      const directRows = db.prepare(`
        SELECT
          a.id as ruleId,
          b.id as relatedRuleId,
          a.source_entity_type as sourceEntityType,
          a.source_entity_id as sourceEntityId,
          a.target_entity_type as targetEntityType,
          a.target_entity_id as targetEntityId,
          a.rule_type as ruleType,
          b.rule_type as relatedRuleType,
          a.confidence as confidence,
          b.confidence as relatedConfidence
        FROM compatibility_rules a
        JOIN compatibility_rules b
          ON a.id < b.id
         AND a.source_entity_type = b.source_entity_type
         AND a.source_entity_id = b.source_entity_id
         AND a.target_entity_type = b.target_entity_type
         AND a.target_entity_id = b.target_entity_id
        WHERE a.status = 'active'
          AND b.status = 'active'
          AND a.approval_state = 'approved'
          AND b.approval_state = 'approved'
          AND a.suppressed = 0
          AND b.suppressed = 0
          AND (
            (a.rule_type = 'incompatible' AND b.rule_type <> 'incompatible')
            OR (b.rule_type = 'incompatible' AND a.rule_type <> 'incompatible')
          )
      `).all() as Array<Record<string, string | number>>;

      for (const row of directRows) {
        const confidence = Number(row.confidence ?? 0);
        const relatedConfidence = Number(row.relatedConfidence ?? 0);
        const suppressRuleId = options.autoSuppress
          ? (String(row.ruleType) === 'incompatible' && confidence >= relatedConfidence ? String(row.relatedRuleId) : String(row.ruleId))
          : null;
        if (suppressRuleId) db.prepare(`UPDATE compatibility_rules SET suppressed = 1, updated_at = ? WHERE id = ?`).run(now, suppressRuleId);
        detected.push(this.insertConflict({
          conflictType: 'direct_conflict',
          severity: confidence >= 0.8 || relatedConfidence >= 0.8 ? 'critical' : 'high',
          sourceEntityType: String(row.sourceEntityType),
          sourceEntityId: String(row.sourceEntityId),
          targetEntityType: String(row.targetEntityType),
          targetEntityId: String(row.targetEntityId),
          ruleId: String(row.ruleId),
          relatedRuleId: String(row.relatedRuleId),
          details: row,
          autoSuppressed: Boolean(suppressRuleId),
          actorUserId: options.actorUserId
        }));
      }

      const expiredRows = db.prepare(`
        SELECT id, source_entity_type as sourceEntityType, source_entity_id as sourceEntityId,
               target_entity_type as targetEntityType, target_entity_id as targetEntityId,
               rule_type as ruleType, confidence, expires_at as expiresAt
        FROM compatibility_rules
        WHERE status = 'active'
          AND approval_state = 'approved'
          AND expires_at IS NOT NULL
          AND datetime(expires_at) < datetime('now')
      `).all() as Array<Record<string, string | number>>;
      for (const row of expiredRows) {
        db.prepare(`UPDATE compatibility_rules SET approval_state = 'expired', updated_at = ? WHERE id = ?`).run(now, String(row.id));
        detected.push(this.insertConflict({
          conflictType: 'expired_compatibility',
          severity: 'medium',
          sourceEntityType: String(row.sourceEntityType),
          sourceEntityId: String(row.sourceEntityId),
          targetEntityType: String(row.targetEntityType),
          targetEntityId: String(row.targetEntityId),
          ruleId: String(row.id),
          details: row,
          actorUserId: options.actorUserId
        }));
      }

      this.clearGraphCache();
      return { detectedCount: detected.length, conflictIds: detected };
    });
  }

  listCompatibilityConflicts(filters: { state?: string | null; severity?: string | null; limit?: number | null } = {}) {
    const clauses: string[] = [];
    const params: Array<string | number> = [];
    const state = cleanText(filters.state);
    if (state && state !== 'all') {
      clauses.push('approval_state = ?');
      params.push(state);
    }
    const severity = cleanText(filters.severity);
    if (severity && severity !== 'all') {
      clauses.push('severity = ?');
      params.push(severity);
    }
    params.push(Math.max(1, Math.min(500, Number(filters.limit ?? 250))));
    return (db.prepare(`
      SELECT
        id,
        conflict_type as conflictType,
        severity,
        source_entity_type as sourceEntityType,
        source_entity_id as sourceEntityId,
        target_entity_type as targetEntityType,
        target_entity_id as targetEntityId,
        rule_id as ruleId,
        related_rule_id as relatedRuleId,
        details_json as detailsJson,
        auto_suppressed as autoSuppressed,
        approval_state as approvalState,
        resolved_by as resolvedBy,
        resolved_at as resolvedAt,
        resolution_note as resolutionNote,
        created_at as createdAt,
        updated_at as updatedAt
      FROM compatibility_conflicts
      ${clauses.length ? `WHERE ${clauses.join(' AND ')}` : ''}
      ORDER BY CASE severity WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END, updated_at DESC
      LIMIT ?
    `).all(...params) as Array<Record<string, unknown>>).map((row) => ({
      id: String(row.id),
      conflictType: String(row.conflictType) as CompatibilityConflict['conflictType'],
      severity: String(row.severity) as CompatibilityConflict['severity'],
      sourceEntityType: optionString(row, 'sourceEntityType'),
      sourceEntityId: optionString(row, 'sourceEntityId'),
      targetEntityType: optionString(row, 'targetEntityType'),
      targetEntityId: optionString(row, 'targetEntityId'),
      ruleId: optionString(row, 'ruleId'),
      relatedRuleId: optionString(row, 'relatedRuleId'),
      details: row.detailsJson ? JSON.parse(String(row.detailsJson)) : {},
      autoSuppressed: Number(row.autoSuppressed ?? 0) === 1,
      approvalState: String(row.approvalState) as CompatibilityConflict['approvalState'],
      resolvedBy: optionString(row, 'resolvedBy'),
      resolvedAt: optionString(row, 'resolvedAt'),
      resolutionNote: optionString(row, 'resolutionNote'),
      createdAt: String(row.createdAt),
      updatedAt: String(row.updatedAt)
    }));
  }

  resolveCompatibilityConflict(input: { conflictId: string; action: 'approve_suppression' | 'reject_suppression' | 'resolve'; actorUserId: string; note?: string | null }) {
    const conflictId = requiredText(input.conflictId, 'Conflict id is required');
    const actorUserId = requiredText(input.actorUserId, 'Actor user id is required');
    return withTransaction(() => {
      const before = db.prepare(`SELECT * FROM compatibility_conflicts WHERE id = ? LIMIT 1`).get(conflictId) as Record<string, unknown> | undefined;
      if (!before) throw new Error('Compatibility conflict not found');
      const now = nowIso();
      const state = input.action === 'reject_suppression' ? 'rejected' : 'resolved';
      if (input.action === 'reject_suppression') {
        for (const key of ['rule_id', 'related_rule_id']) {
          const value = optionString(before, key);
          if (value) db.prepare(`UPDATE compatibility_rules SET suppressed = 0, updated_at = ? WHERE id = ?`).run(now, value);
        }
      }
      db.prepare(`
        UPDATE compatibility_conflicts
        SET approval_state = ?, resolved_by = ?, resolved_at = ?, resolution_note = ?, updated_at = ?
        WHERE id = ?
      `).run(state, actorUserId, now, cleanText(input.note), now, conflictId);
      const after = db.prepare(`SELECT * FROM compatibility_conflicts WHERE id = ? LIMIT 1`).get(conflictId) as Record<string, unknown>;
      db.prepare(`
        INSERT INTO compatibility_conflict_events (id, conflict_id, event_type, actor_user_id, before_json, after_json, notes, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(crypto.randomUUID(), conflictId, input.action, actorUserId, JSON.stringify(before), JSON.stringify(after), cleanText(input.note), now);
      this.recordChange('compatibility_conflict', conflictId, input.action, actorUserId, before, after);
      this.clearGraphCache();
      return { conflictId, state };
    });
  }

  rebuildProductGraph(input: { actorUserId?: string | null } = {}) {
    return withTransaction(() => {
      const now = nowIso();
      db.prepare(`DELETE FROM product_graph_edges`).run();
      let inserted = 0;
      const insertEdge = db.prepare(`
        INSERT OR IGNORE INTO product_graph_edges (
          id, source_product_id, target_product_id, edge_type, confidence, weight,
          source_kind, source_id, approval_state, expires_at, status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)
      `);

      const canonicalRules = db.prepare(`
        SELECT id, source_entity_id as sourceProductId, target_entity_id as targetProductId,
               rule_type as ruleType, confidence, expires_at as expiresAt
        FROM compatibility_rules
        WHERE source_entity_type = 'product'
          AND target_entity_type = 'product'
          AND status = 'active'
          AND approval_state = 'approved'
          AND suppressed = 0
          AND (expires_at IS NULL OR datetime(expires_at) >= datetime('now'))
      `).all() as Array<{ id: string; sourceProductId: string; targetProductId: string; ruleType: CompatibilityRuleType; confidence: number; expiresAt: string | null }>;
      for (const rule of canonicalRules) {
        const edgeType = ruleTypeToEdgeType(rule.ruleType);
        const confidence = normalizeConfidence(rule.confidence, 0.5);
        insertEdge.run(crypto.randomUUID(), rule.sourceProductId, rule.targetProductId, edgeType, confidence, graphWeight(confidence, rule.ruleType), 'rule', rule.id, 'approved', rule.expiresAt, now, now);
        inserted += 1;
      }

      const profileRows = db.prepare(`
        SELECT
          source.id as sourceId,
          source.product_id as sourceProductId,
          target.product_id as targetProductId,
          target.relation_type as relationType,
          MIN(source.confidence_score, target.confidence_score, cp.confidence_score) as confidence
        FROM compatibility_profile_products source
        JOIN compatibility_profile_products target ON target.compatibility_profile_id = source.compatibility_profile_id
        JOIN compatibility_profiles cp ON cp.id = source.compatibility_profile_id
        WHERE source.product_id <> target.product_id
          AND source.status = 'active'
          AND target.status = 'active'
          AND cp.status = 'active'
          AND COALESCE(cp.approval_state, 'approved') = 'approved'
      `).all() as Array<{ sourceId: string; sourceProductId: string; targetProductId: string; relationType: CompatibilityRuleType | ProductCompatibilityRelationType; confidence: number }>;
      for (const row of profileRows) {
        const confidence = normalizeConfidence(row.confidence, 0.5);
        const edgeType = ruleTypeToEdgeType(row.relationType);
        insertEdge.run(crypto.randomUUID(), row.sourceProductId, row.targetProductId, edgeType, confidence, graphWeight(confidence, row.relationType), 'profile', row.sourceId, 'approved', null, now, now);
        inserted += 1;
      }

      const legacyRows = db.prepare(`
        SELECT id, source_product_id as sourceProductId, target_product_id as targetProductId,
               relation_type as relationType, confidence_score as confidence
        FROM product_compatibility_rules
        WHERE status = 'active'
      `).all() as Array<{ id: string; sourceProductId: string; targetProductId: string; relationType: ProductCompatibilityRelationType; confidence: number }>;
      for (const row of legacyRows) {
        const confidence = normalizeConfidence(row.confidence, 0.5);
        const edgeType = ruleTypeToEdgeType(row.relationType);
        insertEdge.run(crypto.randomUUID(), row.sourceProductId, row.targetProductId, edgeType, confidence, graphWeight(confidence, row.relationType), 'legacy_rule', row.id, 'approved', null, now, now);
        inserted += 1;
      }

      this.clearGraphCache();
      this.recordChange('product_graph', 'runtime', 'rebuild', input.actorUserId, null, { inserted });
      return { inserted };
    });
  }

  getProductGraphRuntime(productId: string, options: { depth?: number | null; includeBlocked?: boolean | null } = {}) {
    const sourceProductId = requiredText(productId, 'Product id is required');
    this.assertProductExists(sourceProductId);
    const depth = Math.max(1, Math.min(4, Number(options.depth ?? 2)));
    const cacheKey = `graph:${sourceProductId}:${depth}:${Boolean(options.includeBlocked)}`;
    const cached = this.graphCache.get('compatibility_graph', cacheKey);
    if (cached && cached.expiresAt !== null && cached.expiresAt > Date.now()) {
      return cached.value;
    }
    const blockedClause = options.includeBlocked ? '' : `AND e.edge_type <> 'incompatible_with'`;
    const rows = db.prepare(`
      WITH RECURSIVE walk(product_id, depth) AS (
        SELECT ? as product_id, 0 as depth
        UNION
        SELECT e.target_product_id, walk.depth + 1
        FROM walk
        JOIN product_graph_edges e ON e.source_product_id = walk.product_id
        WHERE walk.depth < ?
          AND e.status = 'active'
          AND e.approval_state = 'approved'
          ${blockedClause}
      )
      SELECT DISTINCT
        e.id,
        e.source_product_id as sourceProductId,
        e.target_product_id as targetProductId,
        sp.name as sourceProductName,
        tp.name as targetProductName,
        e.edge_type as edgeType,
        e.confidence,
        e.weight,
        e.source_kind as sourceKind,
        e.source_id as sourceId,
        e.approval_state as approvalState,
        e.expires_at as expiresAt
      FROM walk
      JOIN product_graph_edges e ON e.source_product_id = walk.product_id
      JOIN products sp ON sp.id = e.source_product_id
      JOIN products tp ON tp.id = e.target_product_id
      WHERE e.status = 'active'
        AND e.approval_state = 'approved'
        ${blockedClause}
      ORDER BY walk.depth ASC, e.weight ASC, e.confidence DESC
      LIMIT 250
    `).all(sourceProductId, depth) as GraphEdgeRow[];
    const value = { productId: sourceProductId, edges: rows.map(mapEdge) };
    this.graphCache.set('compatibility_graph', cacheKey, value, GRAPH_CACHE_TTL_MS);
    return value;
  }

  // Phase 5: materialized compatibility graph snapshot (in-memory)
  rebuildCompatibilityGraphCache(input: { actorUserId?: string | null; maxTraversalDepth?: number | null } = {}) {
    const maxDepth = Math.max(1, Math.min(6, Number(input.maxTraversalDepth ?? 3)));
    const now = nowIso();
    // build adjacency from product_graph_edges
    const edges = db.prepare(`
      SELECT
        id,
        source_product_id as sourceProductId,
        target_product_id as targetProductId,
        edge_type as edgeType,
        confidence,
        weight,
        source_kind as sourceKind,
        source_id as sourceId,
        approval_state as approvalState,
        expires_at as expiresAt,
        updated_at as updatedAt
      FROM product_graph_edges
      WHERE status = 'active' AND approval_state = 'approved'
    `).all() as GraphEdgeRow[];
    const adjacency = new Map<string, GraphEdgeRow[]>();
    for (const e of edges) {
      const list = adjacency.get(e.sourceProductId) ?? [];
      list.push(e);
      adjacency.set(e.sourceProductId, list);
    }
    // for each source product id, BFS to maxDepth and collect nodes/edges
    const productIds = new Set<string>([...adjacency.keys(), ...edges.map((e) => e.targetProductId)]);
    for (const pid of productIds) {
      const nodes = new Set<string>([pid]);
      const collectedEdges: CompatibilityGraphRuntimeEdge[] = [];
      const visited = new Set<string>();
      const queue: Array<{ id: string; depth: number }> = [{ id: pid, depth: 0 }];
      while (queue.length) {
        const current = queue.shift()!;
        if (current.depth >= maxDepth) continue;
        for (const row of adjacency.get(current.id) ?? []) {
          // deduplicate by source+target+edge_type
          const key = `${row.sourceProductId}_${row.targetProductId}_${row.edgeType}`;
          if (visited.has(key)) continue;
          visited.add(key);
          const mapped = mapEdge(row as unknown as GraphEdgeRow);
          collectedEdges.push(mapped);
          nodes.add(mapped.targetProductId);
          queue.push({ id: mapped.targetProductId, depth: current.depth + 1 });
        }
      }
      this.compatibilitySnapshot.set('compatibility_snapshot', pid, { nodes, edges: collectedEdges, rebuiltAt: now });
    }
    this.lastRebuiltAt = now;
    const snapshotStats = this.compatibilitySnapshot.stats();
    this.recordChange('product_graph', 'runtime', 'rebuild_cache', input.actorUserId ?? null, null, { productCount: snapshotStats.size, maxTraversalDepth: maxDepth });
    return { productCount: snapshotStats.size, maxTraversalDepth: maxDepth };
  }

  invalidateCompatibilityGraph(productId?: string | null) {
    if (!productId) {
      this.compatibilitySnapshot.clear();
      this.graphCache.clear();
      return { invalidatedAll: true };
    }
    this.compatibilitySnapshot.delete('compatibility_snapshot', productId);
    this.graphCache.invalidateMatching((key) => key.startsWith(`compatibility_graph::graph:${productId}:`) || key.includes(`:${productId}:`));
    return { invalidated: productId };
  }

  // Public helper for canonical edge key used in deduplication and imports
  getCanonicalEdgeKey(edge: { sourceProductId: string; targetProductId: string; edgeType: string; compatibilityProfileId?: string | null }) {
    return getCanonicalEdgeKeyParts(edge.sourceProductId, edge.targetProductId, edge.edgeType, edge.compatibilityProfileId ?? null);
  }

  // Detect and deduplicate graph edges. Does not delete, marks duplicates as suppressed (status = 'suppressed') and records audit/events.
  deduplicateGraphEdges(options: { actorUserId?: string | null } = {}) {
    return withTransaction(() => {
      const now = nowIso();
      const actor = cleanText(options.actorUserId);
      // collect active edges with optional compatibility_profile reference
      const rows = db.prepare(`
        SELECT
          e.id, e.source_product_id as sourceProductId, e.target_product_id as targetProductId,
          e.edge_type as edgeType, e.confidence, e.approval_state as approvalState, e.updated_at as updatedAt,
          COALESCE(cpp.compatibility_profile_id, NULL) as compatibilityProfileId
        FROM product_graph_edges e
        LEFT JOIN compatibility_profile_products cpp ON e.source_kind = 'profile' AND e.source_id = cpp.id
        WHERE e.status = 'active'
      `).all() as Array<Record<string, unknown>>;

      const groups = new Map<string, Array<Record<string, unknown>>>();
      for (const r of rows) {
        const key = getCanonicalEdgeKeyParts(String(r.sourceProductId), String(r.targetProductId), String(r.edgeType), r.compatibilityProfileId == null ? null : String(r.compatibilityProfileId));
        const arr = groups.get(key) ?? [];
        arr.push(r);
        groups.set(key, arr);
      }

      const actions: Array<{ key: string; primaryId: string; suppressedIds: string[] }> = [];
      for (const [key, arr] of groups) {
        if (arr.length <= 1) continue;
        // choose primary by: approved first, higher confidence, newer updated_at
        const sorted = arr.slice().sort((a, b) => {
          const aApproved = String(a.approvalState) === 'approved' ? 0 : 1;
          const bApproved = String(b.approvalState) === 'approved' ? 0 : 1;
          if (aApproved !== bApproved) return aApproved - bApproved;
          const ac = Number(a.confidence ?? 0) - Number(b.confidence ?? 0);
          if (ac !== 0) return ac * -1; // higher first
          const au = String(a.updatedAt ?? '') >= String(b.updatedAt ?? '') ? -1 : 1;
          return au;
        });
        const primary = sorted[0];
        const suppressed = sorted.slice(1).map((s) => String(s.id));
        if (suppressed.length) {
          for (const sid of suppressed) {
            db.prepare(`UPDATE product_graph_edges SET status = 'inactive', updated_at = ? WHERE id = ?`).run(now, sid);
            this.recordChange('product_graph_edge', sid, 'suppress_duplicate', actor, null, { suppressedBy: primary.id, updatedAt: now });
          }
          actions.push({ key, primaryId: String(primary.id), suppressedIds: suppressed });
        }
      }

      if (actions.length) {
        this.clearGraphCache();
        // audit and event
        this.auditService.record({ actorUserId: actor || 'system', actionType: 'compatibility.deduplicate', moduleKey: 'compatibility', entityType: 'product_graph', entityId: crypto.randomUUID(), before: null, after: { actions }, createdAt: nowIso() });
        try {
          this.emitCompatibilityEvent({ type: 'compatibility.graph_deduplicated', payload: { actions }, actorUserId: actor || null });
        } catch {}
      }

      return { deduplicatedGroups: actions.length, actions };
    });
  }

  // Resolve a detected cycle (referenced by compatibility_conflicts.id where conflict_type='graph_cycle')
  resolveGraphCycle(cycleId: string, strategy: 'suppress_lowest_confidence_edge' | 'suppress_unapproved_edge' | 'mark_for_review_only') {
    const cid = requiredText(cycleId, 'cycle id is required');
    return withTransaction(() => {
      // find conflict row by embedded cycleId in details_json (compatibility_conflicts uses 'circular_relation' type)
      const conflict = db.prepare(`SELECT * FROM compatibility_conflicts WHERE conflict_type = 'circular_relation' AND details_json LIKE ? LIMIT 1`).get(`%${cid}%`) as Record<string, any> | undefined;
      if (!conflict) throw new Error('Graph cycle conflict not found');
      const details = conflict.details_json ? JSON.parse(String(conflict.details_json)) : {} as any;
      const edgeIds: string[] = Array.isArray(details.edgeIds) ? details.edgeIds : [];
      const actor = 'system';
      const now = nowIso();
      if (!edgeIds.length) {
        // nothing to do
        db.prepare(`UPDATE compatibility_conflicts SET approval_state = 'pending_approval', updated_at = ? WHERE id = ?`).run(now, cid);
        return { resolved: false, reason: 'no_edges' };
      }

      if (strategy === 'mark_for_review_only') {
        db.prepare(`UPDATE compatibility_conflicts SET approval_state = 'pending_approval', updated_at = ? WHERE id = ?`).run(now, cid);
        this.recordChange('compatibility_conflict', cid, 'mark_for_review', null, conflict, { ...conflict, approval_state: 'pending_approval' });
        this.clearGraphCache();
        try { this.emitCompatibilityEvent({ type: 'compatibility.graph_cycle_resolved', payload: { cycleId: cid, strategy }, actorUserId: null }); } catch {}
        return { resolved: true, strategy };
      }

      // fetch edge rows and choose candidate
      const rows = db.prepare(`SELECT id, confidence, approval_state as approvalState FROM product_graph_edges WHERE id IN (${edgeIds.map(() => '?').join(',')})`).all(...edgeIds) as Array<Record<string, any>>;
      if (!rows.length) throw new Error('Cycle edges not found');

      let chosen: Record<string, any> | null = null;
      if (strategy === 'suppress_unapproved_edge') {
        chosen = rows.find((r) => String(r.approvalState) !== 'approved') ?? null;
      }
      if (!chosen) {
        // choose lowest confidence
        chosen = rows.slice().sort((a, b) => Number(a.confidence ?? 0) - Number(b.confidence ?? 0))[0];
      }

      if (!chosen) {
        db.prepare(`UPDATE compatibility_conflicts SET approval_state = 'pending_approval', updated_at = ? WHERE id = ?`).run(now, cid);
        return { resolved: false, reason: 'no_candidate' };
      }

      // suppress chosen edge (mark status suppressed)
      db.prepare(`UPDATE product_graph_edges SET status = 'inactive', updated_at = ? WHERE id = ?`).run(now, String(chosen.id));
      // mark conflict resolved
      // mark conflict resolved: use schema-safe approval_state and avoid referencing a non-existent user
      db.prepare(`UPDATE compatibility_conflicts SET approval_state = 'resolved', resolved_at = ?, resolved_by = NULL, updated_at = ? WHERE id = ?`).run(now, now, cid);
      this.recordChange('product_graph_edge', String(chosen.id), 'suppress_cycle_edge', null, null, { suppressed: true, cycleId: cid, strategy });
      this.clearGraphCache();
      try { this.emitCompatibilityEvent({ type: 'compatibility.graph_cycle_resolved', payload: { cycleId: cid, strategy, suppressedEdgeId: chosen.id }, actorUserId: null }); } catch {}
      return { resolved: true, suppressedEdgeId: String(chosen.id), strategy };
    });
  }

  getCachedCompatibilityGraph(productId: string) {
    const pid = requiredText(productId, 'Product id is required');
    const cached = this.compatibilitySnapshot.get('compatibility_snapshot', pid);
    if (cached) {
      this.cacheHits += 1;
      return { productId: pid, nodes: [...cached.value.nodes], edges: cached.value.edges, rebuiltAt: cached.value.rebuiltAt };
    }
    this.cacheMisses += 1;
    // build on demand for single product
    this.rebuildCompatibilityGraphCache({ maxTraversalDepth: 3 });
    const created = this.compatibilitySnapshot.get('compatibility_snapshot', pid);
    if (!created) return null;
    return { productId: pid, nodes: [...created.value.nodes], edges: created.value.edges, rebuiltAt: created.value.rebuiltAt };
  }

  getGraphStats() {
    const edgeCount = Number((db.prepare(`SELECT COUNT(*) as value FROM product_graph_edges WHERE status = 'active'`).get() as { value?: number } | undefined)?.value ?? 0);
    const nodeCount = Number((db.prepare(`SELECT COUNT(DISTINCT id) as value FROM products`).get() as { value?: number } | undefined)?.value ?? 0);
    const conflictCount = Number((db.prepare(`SELECT COUNT(*) as value FROM compatibility_conflicts WHERE approval_state IN ('open','pending_approval','suppressed')`).get() as { value?: number } | undefined)?.value ?? 0);
    const staleEdgeCount = Number((db.prepare(`SELECT COUNT(*) as value FROM product_graph_edges WHERE status = 'active' AND updated_at < datetime('now', '-180 days')`).get() as { value?: number } | undefined)?.value ?? 0);
    const cacheHitRate = this.cacheHits + this.cacheMisses === 0 ? 0 : this.cacheHits / (this.cacheHits + this.cacheMisses);
    return {
      edgeCount,
      nodeCount,
      conflictCount,
      staleEdgeCount,
      cacheHitRate,
      lastRebuiltAt: this.lastRebuiltAt
    };
  }

  // Phase 5: dynamic confidence events
  recordConfidenceEvent(input: { sourceProductId: string; targetProductId: string; eventType: string; delta: number; reason?: string | null; referenceType?: string | null; referenceId?: string | null; actorUserId?: string | null }) {
    return this.runtimeConfidenceService.recordConfidenceEvent(input);
  }

  recalculateEdgeConfidence(sourceProductId: string, targetProductId: string) {
    return this.runtimeConfidenceService.recalculateEdgeConfidence(sourceProductId, targetProductId);
  }

  getConfidenceHistory(sourceProductId: string, targetProductId: string) {
    return this.runtimeConfidenceService.getConfidenceHistory(sourceProductId, targetProductId);
  }

  // Phase 5: lightweight compatibility event emitter (for Telegram Observer later)
  emitCompatibilityEvent(input: { type: string; payload?: Record<string, unknown>; actorUserId?: string | null }) {
    return this.runtimeEventService.emitEvent(input);
  }

  // Phase 5: basic graph health checks
  runGraphHealthChecks() {
    return this.runtimeHealthService.runCompatibilityGraphHealthChecks();
  }

  shortestProductPath(sourceProductId: string, targetProductId: string): CompatibilityShortestPathResult {
    const source = requiredText(sourceProductId, 'Source product id is required');
    const target = requiredText(targetProductId, 'Target product id is required');
    this.assertProductExists(source);
    this.assertProductExists(target);
    const edges = (db.prepare(`
      SELECT
        e.id,
        e.source_product_id as sourceProductId,
        e.target_product_id as targetProductId,
        sp.name as sourceProductName,
        tp.name as targetProductName,
        e.edge_type as edgeType,
        e.confidence,
        e.weight,
        e.source_kind as sourceKind,
        e.source_id as sourceId,
        e.approval_state as approvalState,
        e.expires_at as expiresAt
      FROM product_graph_edges e
      JOIN products sp ON sp.id = e.source_product_id
      JOIN products tp ON tp.id = e.target_product_id
      WHERE e.status = 'active'
        AND e.approval_state = 'approved'
        AND e.edge_type <> 'incompatible_with'
    `).all() as GraphEdgeRow[]).map(mapEdge);
    const adjacency = new Map<string, CompatibilityGraphRuntimeEdge[]>();
    for (const edge of edges) adjacency.set(edge.sourceProductId, [...(adjacency.get(edge.sourceProductId) ?? []), edge]);
    const distances = new Map<string, number>([[source, 0]]);
    const confidence = new Map<string, number>([[source, 1]]);
    const previous = new Map<string, CompatibilityGraphRuntimeEdge>();
    const pending = new Set<string>([source]);
    while (pending.size) {
      const current = [...pending].sort((a, b) => (distances.get(a) ?? Infinity) - (distances.get(b) ?? Infinity))[0];
      pending.delete(current);
      if (current === target) break;
      for (const edge of adjacency.get(current) ?? []) {
        const nextDistance = (distances.get(current) ?? Infinity) + edge.weight;
        if (nextDistance < (distances.get(edge.targetProductId) ?? Infinity)) {
          distances.set(edge.targetProductId, nextDistance);
          confidence.set(edge.targetProductId, Math.min(confidence.get(current) ?? 1, edge.confidence));
          previous.set(edge.targetProductId, edge);
          pending.add(edge.targetProductId);
        }
      }
    }
    if (!previous.has(target)) return { found: false, totalWeight: 0, confidence: 0, path: [] };
    const path: CompatibilityGraphRuntimeEdge[] = [];
    let cursor = target;
    while (cursor !== source) {
      const edge = previous.get(cursor);
      if (!edge) break;
      path.unshift(edge);
      cursor = edge.sourceProductId;
    }
    return { found: true, totalWeight: distances.get(target) ?? 0, confidence: confidence.get(target) ?? 0, path };
  }

  validateSaleRuntime(productIds: string[]): CompatibilitySaleRuntimeCheck {
    const ids = Array.from(new Set(productIds.map((value) => cleanText(value)).filter((value): value is string => Boolean(value))));
    const blocking: CompatibilitySaleRuntimeCheck['blocking'] = [];
    const warnings: CompatibilitySaleRuntimeCheck['warnings'] = [];
    const suggestionsByProduct = new Map<string, ProductCompatibilitySuggestion>();
    for (let index = 0; index < ids.length; index += 1) {
      for (let inner = index + 1; inner < ids.length; inner += 1) {
        const pairRows = db.prepare(`
          SELECT
            e.edge_type as edgeType,
            e.confidence,
            sp.name as sourceName,
            tp.name as targetName,
            e.source_product_id as sourceProductId,
            e.target_product_id as targetProductId
          FROM product_graph_edges e
          JOIN products sp ON sp.id = e.source_product_id
          JOIN products tp ON tp.id = e.target_product_id
          WHERE e.status = 'active'
            AND e.approval_state = 'approved'
            AND (
              (e.source_product_id = ? AND e.target_product_id = ?)
              OR (e.source_product_id = ? AND e.target_product_id = ?)
            )
          ORDER BY CASE e.edge_type WHEN 'incompatible_with' THEN 0 WHEN 'requires' THEN 1 ELSE 2 END, e.confidence DESC
        `).all(ids[index], ids[inner], ids[inner], ids[index]) as Array<Record<string, string | number>>;
        for (const row of pairRows) {
          const edgeType = String(row.edgeType) as CompatibilityGraphEdgeType;
          const entry = {
            sourceProductId: String(row.sourceProductId),
            targetProductId: String(row.targetProductId),
            sourceName: optionString(row, 'sourceName'),
            targetName: optionString(row, 'targetName'),
            ruleType: edgeType,
            confidence: Number(row.confidence ?? 0),
            reason: edgeType === 'incompatible_with' ? 'Approved incompatible compatibility edge blocks this sale' : 'Compatibility risk requires review'
          };
          if (edgeType === 'incompatible_with') blocking.push(entry);
          else if (edgeType === 'requires' || (edgeType === 'recommended_with' && entry.confidence < 0.5)) warnings.push(entry);
        }
      }
    }
    for (const id of ids) {
      for (const suggestion of this.getCompatibleProducts(id, { threshold: 0.5, includeWarnings: false })) {
        if (!ids.includes(suggestion.productId) && !suggestionsByProduct.has(suggestion.productId)) suggestionsByProduct.set(suggestion.productId, suggestion);
      }
    }
    const result = { allowed: blocking.length === 0, blocking, warnings, suggestions: [...suggestionsByProduct.values()].slice(0, 12) };
    if (blocking.length > 0) {
      const now = nowIso();
      // audit blocked sale
      this.auditService.record({ actorUserId: 'system', actionType: 'compatibility.blocked_sale', moduleKey: 'compatibility', entityType: 'sale_block', entityId: crypto.randomUUID(), before: null, after: { blocking }, createdAt: now });
      // emit compatibility event for observer systems (e.g., Telegram observer later)
      try {
        this.emitCompatibilityEvent({ type: 'compatibility.rule_blocked_sale', payload: { blocking }, actorUserId: null });
      } catch {}
    }
    return result;
  }

  getStudioOverview(): CompatibilityStudioOverview {
    const scalar = (sql: string) => Number((db.prepare(sql).get() as { value?: number } | undefined)?.value ?? 0);
    const confidence = db.prepare(`
      SELECT
        COALESCE(AVG(confidence), 0) as averageRuleConfidence,
        SUM(CASE WHEN confidence >= 0.8 THEN 1 ELSE 0 END) as highConfidenceRules,
        SUM(CASE WHEN confidence < 0.5 THEN 1 ELSE 0 END) as lowConfidenceRules
      FROM compatibility_rules
      WHERE status = 'active'
    `).get() as { averageRuleConfidence: number; highConfidenceRules: number; lowConfidenceRules: number } | undefined;
    return {
      generatedAt: nowIso(),
      counts: {
        devices: scalar(`SELECT COUNT(*) as value FROM device_models WHERE status <> 'archived'`),
        profiles: scalar(`SELECT COUNT(*) as value FROM compatibility_profiles WHERE status <> 'archived'`),
        rules: scalar(`SELECT COUNT(*) as value FROM compatibility_rules WHERE status <> 'archived'`),
        graphEdges: scalar(`SELECT COUNT(*) as value FROM product_graph_edges WHERE status = 'active'`),
        openConflicts: scalar(`SELECT COUNT(*) as value FROM compatibility_conflicts WHERE approval_state IN ('open', 'pending_approval', 'suppressed')`),
        pendingApprovals: scalar(`SELECT COUNT(*) as value FROM compatibility_rules WHERE approval_state = 'pending'`) + scalar(`SELECT COUNT(*) as value FROM compatibility_profiles WHERE approval_state = 'pending'`),
        staleRules: scalar(`SELECT COUNT(*) as value FROM compatibility_rules WHERE status = 'active' AND updated_at < datetime('now', '-180 days')`)
      },
      confidence: {
        averageRuleConfidence: Number(confidence?.averageRuleConfidence ?? 0),
        highConfidenceRules: Number(confidence?.highConfidenceRules ?? 0),
        lowConfidenceRules: Number(confidence?.lowConfidenceRules ?? 0)
      }
    };
  }

  listApprovalQueue() {
    return {
      rules: this.listCompatibilityRules({ approvalState: 'pending', limit: 250 }),
      profiles: this.listCompatibilityProfiles({ approvalState: 'pending', limit: 250 })
    };
  }

  analyzeCompatibilityImport(input: { sourceType?: 'excel' | 'csv' | 'supplier_catalog' | 'manual'; sourceName?: string | null; rows: Array<Record<string, unknown>>; mapping?: Record<string, string> | null; actorUserId?: string | null }) {
    const rows = Array.isArray(input.rows) ? input.rows.slice(0, 5000) : [];
    const mapping = input.mapping ?? {};
    const getValue = (row: Record<string, unknown>, key: string) => row[mapping[key] ?? key];
    return withTransaction(() => {
      const jobId = crypto.randomUUID();
      const now = nowIso();
      let duplicateCount = 0;
      let validCount = 0;
      let invalidCount = 0;
      let confidenceTotal = 0;
      const warnings: Array<{ rowIndex: number; code: string; message: string; details?: Record<string, unknown> }> = [];
      db.prepare(`
        INSERT INTO compatibility_import_jobs (
          id, source_type, source_name, mapping_json, status, created_by, created_at
        ) VALUES (?, ?, ?, ?, 'preview', ?, ?)
      `).run(jobId, input.sourceType ?? 'manual', cleanText(input.sourceName), JSON.stringify(mapping), cleanText(input.actorUserId), now);
      for (let index = 0; index < rows.length; index += 1) {
        const row = rows[index];
        const brand = cleanText(getValue(row, 'brand'));
        const model = cleanText(getValue(row, 'model'));
        const profileCode = cleanText(getValue(row, 'profileCode'));
        const sourceProductId = cleanText(getValue(row, 'sourceProductId'));
        const targetProductId = cleanText(getValue(row, 'targetProductId'));
        const rowKind = cleanText(getValue(row, 'kind')) ?? (brand && model ? 'device' : sourceProductId && targetProductId ? 'rule' : profileCode ? 'profile' : 'unknown');
        const confidenceEstimate = normalizeThreshold(getValue(row, 'confidence'), brand && model ? 0.75 : 0.55);
        let ruleType: CompatibilityRuleType | null = null;
        let approvalState: CompatibilityApprovalState | null = null;
        let rowStatus: 'valid' | 'duplicate' | 'invalid' = 'valid';
        let validationMessage: string | null = null;
        if (rowKind === 'device' && brand && model) {
          const duplicate = db.prepare(`
            SELECT dm.id
            FROM device_models dm
            JOIN device_brands db ON db.id = dm.brand_id
            WHERE db.normalized_name = ? AND dm.normalized_name = ?
            LIMIT 1
          `).get(normalizeName(brand), normalizeName(model));
          if (duplicate) rowStatus = 'duplicate';
        } else if (rowKind === 'rule' && sourceProductId && targetProductId) {
          const source = db.prepare(`SELECT id FROM products WHERE id = ? LIMIT 1`).get(sourceProductId);
          const target = db.prepare(`SELECT id FROM products WHERE id = ? LIMIT 1`).get(targetProductId);
          if (!source || !target) {
            rowStatus = 'invalid';
            validationMessage = 'Source or target product is missing';
          } else {
            try {
              ruleType = normalizeImportRuleType(getValue(row, 'ruleType') ?? getValue(row, 'relationType') ?? getValue(row, 'edgeType'), 'compatible');
              approvalState = normalizeApprovalState(getValue(row, 'approvalState'), 'approved');
              const validation = this.validateRuleBeforeActivation({
                sourceEntityType: 'product',
                sourceEntityId: sourceProductId,
                targetEntityType: 'product',
                targetEntityId: targetProductId,
                ruleType,
                confidence: confidenceEstimate,
                approvalState,
                status: 'active'
              });
              if (!validation.allowed) {
                rowStatus = validation.runtimeEventType === 'compatibility.rule_duplicate_prevented' ? 'duplicate' : 'invalid';
                validationMessage = validation.reason;
                warnings.push({
                  rowIndex: index + 1,
                  code: validation.runtimeEventType ?? 'compatibility.rule_validation_warning',
                  message: validation.reason,
                  details: {
                    duplicateEdgeIds: validation.duplicateEdgeIds,
                    duplicateRuleIds: validation.duplicateRuleIds ?? [],
                    conflictRuleIds: validation.conflictRuleIds ?? [],
                    cyclePath: validation.cyclePath ?? null,
                    canonicalEdgeKey: validation.canonicalEdgeKey ?? null,
                    suggestedState: validation.suggestedState
                  }
                });
              }
            } catch (error) {
              rowStatus = 'invalid';
              validationMessage = error instanceof Error ? error.message : 'Invalid rule row';
            }
          }
        } else if (rowKind === 'profile' && profileCode) {
          const duplicate = db.prepare(`SELECT id FROM compatibility_profiles WHERE code = ? LIMIT 1`).get(normalizeCode(profileCode));
          if (duplicate) rowStatus = 'duplicate';
        } else {
          rowStatus = 'invalid';
          validationMessage = 'Could not map row to device, profile, or rule';
        }
        if (rowStatus === 'duplicate') duplicateCount += 1;
        else if (rowStatus === 'invalid') invalidCount += 1;
        else validCount += 1;
        confidenceTotal += confidenceEstimate;
        db.prepare(`
          INSERT INTO compatibility_import_rows (
            id, import_job_id, row_index, raw_json, mapped_json, row_status, confidence_estimate, validation_message, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(crypto.randomUUID(), jobId, index + 1, JSON.stringify(row), JSON.stringify({ rowKind, brand, model, profileCode, sourceProductId, targetProductId, ruleType, approvalState }), rowStatus, confidenceEstimate, validationMessage, now);
      }
      const average = rows.length ? confidenceTotal / rows.length : 0;
      db.prepare(`
        UPDATE compatibility_import_jobs
        SET duplicate_count = ?, valid_count = ?, invalid_count = ?, confidence_average = ?, status = 'validated'
        WHERE id = ?
      `).run(duplicateCount, validCount, invalidCount, average, jobId);
      return { jobId, sourceType: input.sourceType ?? 'manual', rows: rows.length, duplicateCount, validCount, invalidCount, confidenceAverage: average, warnings };
    });
  }

  applyCompatibilityImport(input: { jobId: string; actorUserId?: string | null }) {
    const jobId = requiredText(input.jobId, 'Import job id is required');
    const actorUserId = cleanText(input.actorUserId);
    return withTransaction(() => {
      const job = db.prepare(`SELECT id, status FROM compatibility_import_jobs WHERE id = ? LIMIT 1`).get(jobId) as { id: string; status: string } | undefined;
      if (!job) throw new Error('Compatibility import job not found');
      const now = nowIso();
      const rows = db.prepare(`
        SELECT id, row_index as rowIndex, mapped_json as mappedJson, row_status as rowStatus, confidence_estimate as confidenceEstimate
        FROM compatibility_import_rows
        WHERE import_job_id = ?
        ORDER BY row_index ASC
      `).all(jobId) as Array<{ id: string; rowIndex: number; mappedJson: string; rowStatus: string; confidenceEstimate: number }>;
      let importedCount = 0;
      let skippedCount = 0;
      let preventedCount = 0;
      const prevented = {
        duplicates: 0,
        cycles: 0,
        conflicts: 0
      };
      const warnings: Array<{ rowIndex: number; code: string; message: string; details?: Record<string, unknown> }> = [];

      for (const row of rows) {
        const mapped = row.mappedJson ? JSON.parse(row.mappedJson) as Record<string, unknown> : {};
        if (mapped.rowKind !== 'rule') {
          db.prepare(`UPDATE compatibility_import_rows SET row_status = 'skipped', validation_message = ? WHERE id = ?`)
            .run('Import apply currently activates rule rows only', row.id);
          skippedCount += 1;
          continue;
        }

        const sourceProductId = requiredText(mapped.sourceProductId, 'Rule source product id is required');
        const targetProductId = requiredText(mapped.targetProductId, 'Rule target product id is required');
        const ruleType = normalizeImportRuleType(mapped.ruleType, 'compatible');
        const approvalState = normalizeApprovalState(mapped.approvalState, 'approved');
        const confidence = normalizeConfidence(row.confidenceEstimate, 0.55);
        const validation = this.validateRuleBeforeActivation({
          sourceEntityType: 'product',
          sourceEntityId: sourceProductId,
          targetEntityType: 'product',
          targetEntityId: targetProductId,
          ruleType,
          confidence,
          approvalState,
          status: 'active'
        });
        if (!validation.allowed) {
          preventedCount += 1;
          skippedCount += 1;
          if (validation.runtimeEventType === 'compatibility.rule_duplicate_prevented') prevented.duplicates += 1;
          if (validation.runtimeEventType === 'compatibility.rule_cycle_prevented') prevented.cycles += 1;
          if (validation.runtimeEventType === 'compatibility.rule_conflict_prevented') prevented.conflicts += 1;
          this.recordRulePreventionEvent({
            validation,
            actorUserId,
            sourceEntityType: 'product',
            sourceEntityId: sourceProductId,
            targetEntityType: 'product',
            targetEntityId: targetProductId,
            ruleType,
            approvalState,
            status: 'active',
            importJobId: jobId,
            importRowId: row.id,
            operation: 'import_apply'
          });
          warnings.push({
            rowIndex: Number(row.rowIndex),
            code: validation.runtimeEventType ?? 'compatibility.rule_validation_warning',
            message: validation.reason,
            details: {
              duplicateEdgeIds: validation.duplicateEdgeIds,
              duplicateRuleIds: validation.duplicateRuleIds ?? [],
              conflictRuleIds: validation.conflictRuleIds ?? [],
              cyclePath: validation.cyclePath ?? null,
              canonicalEdgeKey: validation.canonicalEdgeKey ?? null,
              suggestedState: validation.suggestedState
            }
          });
          db.prepare(`UPDATE compatibility_import_rows SET row_status = 'skipped', validation_message = ? WHERE id = ?`).run(validation.reason, row.id);
          continue;
        }
        if (row.rowStatus !== 'valid') {
          skippedCount += 1;
          db.prepare(`UPDATE compatibility_import_rows SET row_status = 'skipped', validation_message = ? WHERE id = ?`).run('Preview marked row as not importable', row.id);
          continue;
        }

        const rule = this.createCompatibilityRule({
          sourceEntityType: 'product',
          sourceEntityId: sourceProductId,
          targetEntityType: 'product',
          targetEntityId: targetProductId,
          ruleType,
          confidence,
          approvalState,
          actorUserId
        });
        db.prepare(`UPDATE compatibility_import_rows SET row_status = 'imported', validation_message = ? WHERE id = ?`).run(`Imported rule ${rule.id}`, row.id);
        importedCount += 1;
      }

      db.prepare(`
        UPDATE compatibility_import_jobs
        SET status = 'imported', imported_at = ?, valid_count = ?, invalid_count = invalid_count + ?, duplicate_count = duplicate_count + ?
        WHERE id = ?
      `).run(now, importedCount, prevented.cycles + prevented.conflicts, prevented.duplicates, jobId);
      if (importedCount > 0) this.rebuildProductGraph({ actorUserId });
      return { jobId, importedCount, skippedCount, preventedCount, prevented, warnings };
    });
  }

  rollbackCompatibilityChange(input: { historyId: string; actorUserId: string }) {
    const historyId = requiredText(input.historyId, 'History id is required');
    const actorUserId = requiredText(input.actorUserId, 'Actor user id is required');
    return withTransaction(() => {
      const history = db.prepare(`
        SELECT * FROM compatibility_change_history WHERE id = ? LIMIT 1
      `).get(historyId) as { entity_type: string; entity_id: string; before_json?: string | null; after_json?: string | null } | undefined;
      if (!history) throw new Error('Compatibility change history not found');
      if (history.entity_type !== 'compatibility_rule') throw new Error('Rollback currently supports compatibility_rule changes');
      const before = history.before_json ? JSON.parse(history.before_json) as CompatibilityRule : null;
      const current = this.getRule(history.entity_id);
      if (!before) {
        db.prepare(`UPDATE compatibility_rules SET status = 'archived', updated_at = ? WHERE id = ?`).run(nowIso(), history.entity_id);
      } else {
        db.prepare(`
          UPDATE compatibility_rules
          SET rule_type = ?, confidence = ?, evidence = ?, priority = ?, expires_at = ?,
              approval_state = ?, suppressed = ?, status = ?, updated_at = ?
          WHERE id = ?
        `).run(before.ruleType, before.confidence, before.evidence ?? null, before.priority, before.expiresAt ?? null, before.approvalState, before.suppressed ? 1 : 0, before.status, nowIso(), history.entity_id);
      }
      const after = this.getRule(history.entity_id);
      this.recordChange('compatibility_rule', history.entity_id, 'rollback', actorUserId, current, after);
      this.rebuildProductGraph({ actorUserId });
      return { rolledBack: true, entityType: history.entity_type, entityId: history.entity_id };
    });
  }

  runGovernanceMaintenance(input: { actorUserId?: string | null } = {}) {
    return withTransaction(() => {
      const now = nowIso();
      const expired = db.prepare(`
        UPDATE compatibility_rules
        SET approval_state = 'expired', updated_at = ?
        WHERE status = 'active'
          AND approval_state = 'approved'
          AND expires_at IS NOT NULL
          AND datetime(expires_at) < datetime('now')
      `).run(now).changes;
      const stale = db.prepare(`
        SELECT id FROM compatibility_rules
        WHERE status = 'active'
          AND updated_at < datetime('now', '-180 days')
      `).all() as Array<{ id: string }>;
      for (const row of stale) {
        this.insertConflict({
          conflictType: 'stale_relation',
          severity: 'low',
          ruleId: row.id,
          details: { ruleId: row.id, staleDays: 180 },
          actorUserId: input.actorUserId
        });
      }
      const graph = this.rebuildProductGraph({ actorUserId: input.actorUserId });
      return { expired, stale: stale.length, graphEdges: graph.inserted };
    });
  }

  validatePair(sourceProductId: string, targetProductId: string): CompatibilityValidationResult {
    const source = requiredText(sourceProductId, 'معرف المنتج المصدر مطلوب');
    const target = requiredText(targetProductId, 'معرف المنتج الهدف مطلوب');
    if (source === target) {
      return {
        compatible: false,
        relationType: 'incompatible' as const,
        confidence: 1,
        confidenceScore: 1,
        confidenceLevel: 'blocked' as const,
        reason: 'Same product cannot be suggested as compatible',
        source: 'fallback' as const,
        profiles: []
      };
    }
    this.assertProductExists(source);
    this.assertProductExists(target);

    const directRuleRows = db.prepare(`
      SELECT
        r.relation_type as relationType,
        r.confidence_score as confidenceScore,
        r.reason,
        cp.fit_precision as fitPrecision,
        cp.id as compatibilityProfileId,
        cp.name as compatibilityProfileName,
        CASE WHEN r.source_product_id = ? THEN 'forward' ELSE 'reverse' END as direction
      FROM product_compatibility_rules r
      LEFT JOIN compatibility_profiles cp ON cp.id = r.compatibility_profile_id
      WHERE r.status = 'active'
        AND (
          (r.source_product_id = ? AND r.target_product_id = ?)
          OR (r.source_product_id = ? AND r.target_product_id = ?)
        )
      ORDER BY
        CASE r.relation_type
          WHEN 'incompatible' THEN 0
          WHEN 'required' THEN 1
          WHEN 'recommended' THEN 2
          WHEN 'compatible' THEN 3
          WHEN 'alternative' THEN 9
          ELSE 10
        END,
        r.confidence_score DESC
    `).all(source, source, target, target, source) as DirectRuleRow[];

    const directIncompatible = directRuleRows.find((row) => row.relationType === 'incompatible');
    if (directIncompatible) {
      const confidence = this.calculateConfidence({
        confidenceScore: directIncompatible.confidenceScore,
        fitPrecision: directIncompatible.fitPrecision,
        relationType: directIncompatible.relationType
      });
      return {
        compatible: false,
        relationType: 'incompatible' as const,
        confidence: confidence.confidence,
        confidenceScore: confidence.confidenceScore,
        confidenceLevel: confidence.confidenceLevel,
        reason: directIncompatible.reason ?? 'Direct incompatible rule blocks this pair',
        source: 'direct_rule' as const,
        profiles: []
      };
    }

    const directPositive = directRuleRows
      .filter((row) => row.relationType === 'required' || row.relationType === 'recommended' || row.relationType === 'compatible')
      .sort((a, b) => directRulePriority(a.relationType) - directRulePriority(b.relationType) || Number(b.confidenceScore ?? 0) - Number(a.confidenceScore ?? 0))[0];
    if (directPositive) {
      const confidence = this.calculateConfidence({
        confidenceScore: directPositive.confidenceScore,
        fitPrecision: directPositive.fitPrecision,
        relationType: directPositive.relationType
      });
      return {
        compatible: true,
        relationType: directPositive.relationType,
        confidence: confidence.confidence,
        confidenceScore: confidence.confidenceScore,
        confidenceLevel: confidence.confidenceLevel,
        reason: directPositive.reason ?? 'Direct compatibility rule',
        source: 'direct_rule' as const,
        profiles: []
      };
    }

    const profileMatchesSql = `
      SELECT
        cp.id,
        cp.name,
        cp.type,
        cp.fit_precision as fitPrecision,
        source.relation_type as sourceRelationType,
        target.relation_type as targetRelationType,
        MIN(source.confidence_score, target.confidence_score, cp.confidence_score) as confidenceScore
      FROM product_profile_links source
      JOIN product_profile_links target ON target.compatibility_profile_id = source.compatibility_profile_id
      JOIN compatibility_profiles cp ON cp.id = source.compatibility_profile_id AND cp.status = 'active'
      WHERE source.product_id = ?
        AND target.product_id = ?
      ORDER BY
        CASE
          WHEN source.relation_type = 'incompatible' OR target.relation_type = 'incompatible' THEN 0
          WHEN source.relation_type = 'alternative' OR target.relation_type = 'alternative' THEN 3
          ELSE 1
        END,
        confidenceScore DESC
    `;
    const profileMatches = db.prepare(profileMatchesSql).all(source, target) as unknown as CompatibilityValidationProfileMatch[];

    const profileIncompatible = profileMatches.find((profile) => profile.sourceRelationType === 'incompatible' || profile.targetRelationType === 'incompatible');
    if (profileIncompatible) {
      const confidence = this.calculateConfidence({
        confidenceScore: profileIncompatible.confidenceScore,
        fitPrecision: profileIncompatible.fitPrecision,
        relationType: 'incompatible'
      });
      return {
        compatible: false,
        relationType: 'incompatible' as const,
        confidence: confidence.confidence,
        confidenceScore: confidence.confidenceScore,
        confidenceLevel: confidence.confidenceLevel,
        reason: `Profile ${profileIncompatible.name} marks one side incompatible`,
        source: 'shared_profile' as const,
        profiles: profileMatches
      };
    }

    const sharedPositive = profileMatches
      .filter((profile) => (
        profile.sourceRelationType !== 'alternative'
        && profile.targetRelationType !== 'alternative'
        && POSITIVE_RELATIONS.has(profile.sourceRelationType)
        && POSITIVE_RELATIONS.has(profile.targetRelationType)
      ))
      .sort((a, b) => Number(b.confidenceScore ?? 0) - Number(a.confidenceScore ?? 0))[0];
    if (sharedPositive) {
      const confidence = this.calculateConfidence({
        confidenceScore: sharedPositive.confidenceScore,
        fitPrecision: sharedPositive.fitPrecision,
        relationType: sharedPositive.targetRelationType
      });
      return {
        compatible: true,
        relationType: sharedPositive.targetRelationType,
        confidence: confidence.confidence,
        confidenceScore: confidence.confidenceScore,
        confidenceLevel: confidence.confidenceLevel,
        reason: `Shared compatibility profile: ${sharedPositive.name}`,
        source: 'shared_profile' as const,
        profiles: profileMatches
      };
    }

    const alternativeRule = directRuleRows.find((row) => row.relationType === 'alternative');
    const alternativeProfile = profileMatches.find((profile) => profile.sourceRelationType === 'alternative' || profile.targetRelationType === 'alternative');
    if (alternativeRule || alternativeProfile) {
      const confidence = this.calculateConfidence({
        confidenceScore: alternativeRule?.confidenceScore ?? alternativeProfile?.confidenceScore,
        fitPrecision: alternativeRule?.fitPrecision ?? alternativeProfile?.fitPrecision,
        relationType: 'alternative'
      });
      const altReason = alternativeRule?.reason ?? (alternativeProfile ? 'Alternative compatibility profile: ' + (alternativeProfile.name || 'unknown') : 'Alternative compatibility fallback');
      return {
        compatible: true,
        relationType: 'alternative' as const,
        confidence: confidence.confidence,
        confidenceScore: confidence.confidenceScore,
        confidenceLevel: confidence.confidenceLevel,
        reason: altReason,
        source: 'fallback' as const,
        profiles: profileMatches
      };
    }

    return {
      compatible: false,
      relationType: 'incompatible' as const,
      confidence: 0,
      confidenceScore: 0,
      confidenceLevel: 'blocked' as const,
      reason: 'No direct rule or shared compatibility profile',
      source: 'fallback' as const,
      profiles: []
    };
  }

  validateCompatibility(sourceProductId: string, targetProductId: string): CompatibilityValidationResult {
    return this.validatePair(sourceProductId, targetProductId);
  }
}

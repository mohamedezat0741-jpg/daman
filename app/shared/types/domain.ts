export type ID = string;

export type RetailEntityStatus = 'active' | 'inactive' | 'archived';

export interface DeviceBrand {
  id: ID;
  name: string;
  normalizedName: string;
  status: RetailEntityStatus;
  createdAt: string;
  updatedAt: string;
}

export interface DeviceFamily {
  id: ID;
  brandId: ID;
  name: string;
  normalizedName: string;
  status: RetailEntityStatus;
}

export interface DeviceModel {
  id: ID;
  brandId: ID;
  familyId?: ID | null;
  generationId?: ID | null;
  name: string;
  normalizedName: string;
  releaseYear?: number | null;
  screenSize?: string | null;
  connectorType?: string | null;
  dimensions?: string | null;
  chipset?: string | null;
  notes?: string | null;
  confidenceScore?: number;
  status: RetailEntityStatus;
  brandName?: string | null;
  familyName?: string | null;
  generationName?: string | null;
  aliases?: string[];
}

export interface DeviceVariant {
  id: ID;
  modelId: ID;
  name: string;
  normalizedName: string;
  specsJson: string;
  status: RetailEntityStatus;
}

export type CompatibilityProfileType =
  | 'screen_fit'
  | 'case_fit'
  | 'charger_fit'
  | 'battery_fit'
  | 'cable_fit'
  | 'repair_fit'
  | 'accessory_fit'
  | 'board_fit'
  | 'part_fit';

export type CompatibilityRiskLevel = 'low' | 'medium' | 'high' | 'critical';
export type CompatibilityApprovalState = 'draft' | 'pending' | 'approved' | 'rejected' | 'expired' | 'archived';
export type CompatibilityConflictState = 'open' | 'pending_approval' | 'approved' | 'rejected' | 'resolved' | 'suppressed';
export type CompatibilityFitPrecision = 'exact_fit' | 'verified_shared_fit' | 'soft_fit' | 'risky_fit';

export interface CompatibilityProfile {
  id: ID;
  code: string;
  name: string;
  type: CompatibilityProfileType;
  compatibilityType?: CompatibilityProfileType | string | null;
  fitPrecision: CompatibilityFitPrecision;
  confidenceScore: number;
  confidenceDefault?: number;
  riskLevel?: CompatibilityRiskLevel;
  notes?: string | null;
  installNotes?: string | null;
  repairWarning?: string | null;
  warrantyNote?: string | null;
  createdBy?: ID | null;
  approvedBy?: ID | null;
  approvedAt?: string | null;
  approvalState?: CompatibilityApprovalState;
  status: RetailEntityStatus;
  createdAt: string;
  updatedAt: string;
}

export type ProductCompatibilityRelationType =
  | 'compatible'
  | 'recommended'
  | 'required'
  | 'alternative'
  | 'incompatible';

export type CompatibilityRuleType =
  | 'exact_fit'
  | 'compatible'
  | 'partial_fit'
  | 'risky_fit'
  | 'incompatible'
  | 'replacement'
  | 'upgrade'
  | 'requires_adapter';

export type CompatibilityGraphEdgeType =
  | 'compatible_with'
  | 'incompatible_with'
  | 'replacement_for'
  | 'recommended_with'
  | 'upgrade_of'
  | 'accessory_for'
  | 'requires';

export type CompatibilityRuleEntityType = 'product' | 'device_model' | 'device_generation' | 'profile';

export interface ProductCompatibilityLink {
  id: ID;
  productId: ID;
  compatibilityProfileId: ID;
  relationType: ProductCompatibilityRelationType;
  confidenceScore: number;
  notes?: string | null;
  installNotes?: string | null;
  repairWarning?: string | null;
  warrantyNote?: string | null;
  createdAt: string;
}

export type StorageLocationType =
  | 'warehouse'
  | 'zone'
  | 'aisle'
  | 'rack'
  | 'shelf'
  | 'bin'
  | 'repair_station'
  | 'returns_area';

export type StorageLocationStatus = 'active' | 'inactive' | 'archived';

export interface StorageLocation {
  id: ID;
  code: string;
  name: string;
  type: StorageLocationType;
  parentId?: ID | null;
  warehouseId?: ID | null;
  status: StorageLocationStatus;
  capacityUnits?: number | null;
  barcode?: string | null;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
  children?: StorageLocation[];
}

export interface ProductLocation {
  id: ID;
  productId: ID;
  locationId: ID;
  quantity: number;
  reservedQuantity: number;
  damagedQuantity: number;
  availableQuantity: number;
  isPrimary: boolean;
  pickPriority: number;
  lastCountedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  locationCode?: string | null;
  locationName?: string | null;
  locationType?: StorageLocationType | null;
}

export interface ProductBestPick {
  locationId: ID;
  locationCode: string;
  locationName?: string | null;
  qty: number;
}

export interface ProductBestPickResult {
  productId: ID;
  requestedQty: number;
  canFulfill: boolean;
  picks: ProductBestPick[];
  missingQty: number;
  reason: string;
}

export type InventoryLocationMovementType =
  | 'purchase_receive'
  | 'sale_pick'
  | 'transfer'
  | 'restock'
  | 'return_in'
  | 'damage'
  | 'audit_adjustment';

export interface InventoryLocationMovement {
  id: ID;
  productId: ID;
  fromLocationId?: ID | null;
  toLocationId?: ID | null;
  quantity: number;
  movementType: InventoryLocationMovementType;
  reason?: string | null;
  referenceType?: string | null;
  referenceId?: string | null;
  actorUserId?: ID | null;
  createdAt: string;
}

export interface ProductCompatibilitySuggestion {
  productId: ID;
  sku: string;
  name: string;
  price: number;
  relationType: ProductCompatibilityRelationType;
  compatibilityProfileId?: ID | null;
  compatibilityProfileName?: string | null;
  confidenceScore: number;
  confidence?: number;
  confidenceLevel?: 'high' | 'medium' | 'low' | 'blocked';
  source?: 'direct_rule' | 'shared_profile' | 'fallback';
  warning?: string | null;
  reason?: string | null;
}

export interface DeviceCompatibilitySuggestion {
  deviceModelId: ID;
  deviceVariantId?: ID | null;
  brandName: string;
  modelName: string;
  variantName?: string | null;
  compatibilityProfileId: ID;
  compatibilityProfileName: string;
  compatibilityType: CompatibilityProfileType;
  confidenceScore: number;
}

export interface CompatibilityValidationProfileMatch {
  id: ID;
  name: string;
  type: CompatibilityProfileType;
  fitPrecision?: CompatibilityFitPrecision | null;
  sourceRelationType: ProductCompatibilityRelationType;
  targetRelationType: ProductCompatibilityRelationType;
  confidenceScore: number;
}

export interface CompatibilityValidationResult {
  compatible: boolean;
  relationType: ProductCompatibilityRelationType;
  confidence: number;
  confidenceScore: number;
  confidenceLevel: 'high' | 'medium' | 'low' | 'blocked';
  reason: string;
  source: 'direct_rule' | 'shared_profile' | 'fallback';
  profiles: CompatibilityValidationProfileMatch[];
}

export interface CompatibilityGraphWarning {
  code: 'conflicting_rules' | 'low_confidence' | 'no_compatibility_data';
  message: string;
  source: 'direct_rule' | 'shared_profile' | 'fallback';
  productId?: ID;
  relationType?: ProductCompatibilityRelationType;
  confidenceScore?: number;
  details?: string | null;
}

export interface CompatibilityGraphResult {
  directRules: Array<{
    otherProductId: ID;
    relationType: ProductCompatibilityRelationType;
    confidenceScore: number;
    confidenceLevel: 'high' | 'medium' | 'low' | 'blocked';
    reason: string | null;
    direction: 'forward' | 'reverse';
    compatibilityProfileId?: ID | null;
    compatibilityProfileName?: string | null;
    source: 'direct_rule';
  }>;
  linkedProfiles: CompatibilityProfile[];
  compatibleDevices: DeviceCompatibilitySuggestion[];
  compatibleProducts: ProductCompatibilitySuggestion[];
  incompatibleProducts: ProductCompatibilitySuggestion[];
  recommendedProducts: ProductCompatibilitySuggestion[];
  requiredProducts: ProductCompatibilitySuggestion[];
  alternatives: ProductCompatibilitySuggestion[];
  confidenceSummary: {
    highest: number;
    lowest: number;
    average: number;
    threshold: number;
  };
  warnings: CompatibilityGraphWarning[];
}

export interface CompatibilityRule {
  id: ID;
  sourceEntityType: CompatibilityRuleEntityType;
  sourceEntityId: ID;
  targetEntityType: CompatibilityRuleEntityType;
  targetEntityId: ID;
  sourceLabel?: string | null;
  targetLabel?: string | null;
  ruleType: CompatibilityRuleType;
  confidence: number;
  evidence?: string | null;
  priority: number;
  expiresAt?: string | null;
  approvalState: CompatibilityApprovalState;
  suppressed: boolean;
  status: RetailEntityStatus;
  createdBy?: ID | null;
  approvedBy?: ID | null;
  approvedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CompatibilityConflict {
  id: ID;
  conflictType:
    | 'direct_conflict'
    | 'circular_relation'
    | 'duplicate_rule'
    | 'contradictory_confidence'
    | 'expired_compatibility'
    | 'stale_relation'
    | 'orphan_relation';
  severity: 'low' | 'medium' | 'high' | 'critical';
  sourceEntityType?: string | null;
  sourceEntityId?: ID | null;
  targetEntityType?: string | null;
  targetEntityId?: ID | null;
  ruleId?: ID | null;
  relatedRuleId?: ID | null;
  details: Record<string, unknown>;
  autoSuppressed: boolean;
  approvalState: CompatibilityConflictState;
  resolvedBy?: ID | null;
  resolvedAt?: string | null;
  resolutionNote?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CompatibilityStudioOverview {
  generatedAt: string;
  counts: {
    devices: number;
    profiles: number;
    rules: number;
    graphEdges: number;
    openConflicts: number;
    pendingApprovals: number;
    staleRules: number;
  };
  confidence: {
    averageRuleConfidence: number;
    highConfidenceRules: number;
    lowConfidenceRules: number;
  };
}

export interface CompatibilityGraphRuntimeEdge {
  id: ID;
  sourceProductId: ID;
  targetProductId: ID;
  sourceProductName?: string | null;
  targetProductName?: string | null;
  edgeType: CompatibilityGraphEdgeType;
  confidence: number;
  weight: number;
  sourceKind: 'rule' | 'profile' | 'legacy_rule';
  sourceId: ID;
  approvalState: 'pending' | 'approved' | 'rejected' | 'expired' | 'archived';
  expiresAt?: string | null;
}

export interface CompatibilityShortestPathResult {
  found: boolean;
  totalWeight: number;
  confidence: number;
  path: CompatibilityGraphRuntimeEdge[];
}

export interface CompatibilitySaleRuntimeCheck {
  allowed: boolean;
  blocking: Array<{
    sourceProductId: ID;
    targetProductId: ID;
    sourceName?: string | null;
    targetName?: string | null;
    ruleType: CompatibilityRuleType | CompatibilityGraphEdgeType;
    confidence: number;
    reason: string;
  }>;
  warnings: Array<{
    sourceProductId: ID;
    targetProductId: ID;
    sourceName?: string | null;
    targetName?: string | null;
    ruleType: CompatibilityRuleType | CompatibilityGraphEdgeType;
    confidence: number;
    reason: string;
  }>;
  suggestions: ProductCompatibilitySuggestion[];
}

export interface RetailIntelligenceHealthCheck {
  key:
    | 'products_without_location'
    | 'negative_product_locations'
    | 'undistributed_stock'
    | 'orphan_compatibility_profiles'
    | 'broken_product_profile_links'
    | 'conflicting_compatibility_rules'
    | 'low_confidence_compatibility_entries'
    | 'products_missing_compatibility_in_category';
  label: string;
  count: number;
  severity: 'ok' | 'warning' | 'critical';
  sample: Array<Record<string, string | number | null>>;
}

export interface RetailIntelligenceHealthSummary {
  generatedAt: string;
  checks: RetailIntelligenceHealthCheck[];
  totals: {
    issueCount: number;
    warningCount: number;
    criticalCount: number;
  };
}

export type CustomerRuntimeMode = 'anonymous' | 'quick' | 'registered' | 'business';
export type CustomerRuntimeConfidenceLevel = 'low' | 'medium' | 'high';

export interface CustomerRuntimeSnapshot {
  mode: CustomerRuntimeMode;
  customerId: ID | null;
  displayName: string;
  phone: string | null;
  isMarketingEligible: boolean;
  isLoyaltyEligible: boolean;
  isCouponEligible: boolean;
  isAnonymous: boolean;
  isQuickCustomer: boolean;
  isRegistered: boolean;
  isBusiness: boolean;
  confidenceLevel: CustomerRuntimeConfidenceLevel;
}

export type RoleKey =
  | 'admin'
  | 'manager'
  | 'supervisor'
  | 'cashier'
  | 'accountant'
  | 'technician'
  | 'sales';

export interface MoneyMovement {
  id: ID;
  amount: number;
  sourceType: string;
  sourceId: string;
  note?: string;
  createdAt: string;
  createdBy: ID;
}

export interface SaleLineInput {
  productId: ID;
  sku: string;
  name: string;
  qty: number;
  price: number;
  discount?: number;
}

export interface SalePaymentInput {
  method: 'cash' | 'card' | 'wallet' | 'transfer' | 'credit' | 'mixed';
  amount: number;
  walletId?: ID;
  terminalId?: ID;
  reference?: string;
}

export interface CreateSaleInput {
  customerId?: ID;
  userId: ID;
  terminalId?: ID;
  salesStaffId?: ID;
  heldCartId?: ID;
  idempotencyKey?: string;
  marketingCouponId?: ID | null;
  marketingCouponCode?: string | null;
  marketingCouponDiscount?: number | null;
  lines: SaleLineInput[];
  payments: SalePaymentInput[];
  notes?: string;
}

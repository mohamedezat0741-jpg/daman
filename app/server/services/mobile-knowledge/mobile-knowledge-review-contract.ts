// Mobile Knowledge — Canonical Review Decision Contract (MKI-16C). PURE code contract — no DB, no network.
//
// The CLOSED vocabulary of every human review decision. The renderer can only pick from these enums; it never
// sends actor / SQL / table / column / publisher. Every decision requires confirm===true and is stamped with a
// server-generated decisionId + the session actor. approve_for_publishing NEVER writes a fact — it moves the
// claim to the 'approved' (approved-for-publishing) state; facts are written ONLY by the publishing service.

import crypto from 'node:crypto';

export const REVIEW_DECISIONS = Object.freeze([
  'approve_for_publishing', 'reject', 'edit_and_approve', 'defer',
] as const);
export type ReviewDecision = (typeof REVIEW_DECISIONS)[number];

export const REJECT_REASONS = Object.freeze([
  'incorrect_value', 'unsupported_claim', 'weak_evidence', 'wrong_device', 'wrong_region',
  'duplicate_claim', 'forbidden_field', 'conflict_unresolved', 'source_not_trusted', 'other',
] as const);
export type RejectReason = (typeof REJECT_REASONS)[number];

export const EDIT_REASONS = Object.freeze([
  'normalize_unit', 'correct_typo', 'normalize_format', 'correct_value_from_evidence', 'region_adjustment', 'other',
] as const);
export type EditReason = (typeof EDIT_REASONS)[number];

// conflict resolution decisions (Workstream D) — same closed-contract discipline
export const CONFLICT_RESOLUTIONS = Object.freeze([
  'choose_claim', 'reject_all', 'keep_existing_fact', 'defer',
] as const);
export type ConflictResolution = (typeof CONFLICT_RESOLUTIONS)[number];

export interface ReviewDecisionInput {
  claimId?: string;
  decision?: string;                 // validated against REVIEW_DECISIONS
  reasonCode?: string;               // required for reject (REJECT_REASONS) and edit_and_approve (EDIT_REASONS)
  note?: string;                     // optional, bounded
  editedValue?: string;              // edit_and_approve only, bounded
  editedUnit?: string;               // edit_and_approve only, bounded
  confirm?: boolean;                 // MUST be exactly true
  actorId?: string;                  // stamped by the IPC layer from the session — never from the renderer
  nowMs?: number;
}

export const MAX_NOTE_CHARS = 500;
export const MAX_EDITED_VALUE_CHARS = 300;
export const MAX_EDITED_UNIT_CHARS = 40;
export const MAX_PUBLISH_BATCH = 20;   // hard batch ceiling — there is no publish-all

export function isReviewDecision(v: unknown): v is ReviewDecision { return REVIEW_DECISIONS.includes(String(v ?? '') as ReviewDecision); }
export function isRejectReason(v: unknown): v is RejectReason { return REJECT_REASONS.includes(String(v ?? '') as RejectReason); }
export function isEditReason(v: unknown): v is EditReason { return EDIT_REASONS.includes(String(v ?? '') as EditReason); }
export function isConflictResolution(v: unknown): v is ConflictResolution { return CONFLICT_RESOLUTIONS.includes(String(v ?? '') as ConflictResolution); }

// ---- MKI-16C-R1: closed device-resolution contract ----
// The renderer picks ONE mode; it never sends actor / profileId / table / SQL. select_existing links an already
// existing device_model the operator explicitly chose; confirm_identity confirms a brand+model identity and may
// create ONLY when allowCreate===true AND no existing match is found.
export const DEVICE_RESOLUTION_MODES = Object.freeze(['select_existing', 'confirm_identity'] as const);
export type DeviceResolutionMode = (typeof DEVICE_RESOLUTION_MODES)[number];
export function isDeviceResolutionMode(v: unknown): v is DeviceResolutionMode { return DEVICE_RESOLUTION_MODES.includes(String(v ?? '') as DeviceResolutionMode); }
export const MAX_BRAND_NAME_CHARS = 80;
export const MAX_MODEL_NAME_CHARS = 120;
export const MAX_DEVICE_SEARCH_LIMIT = 20;
// a device_model id is a uuid-shaped token; the renderer allowlist rejects anything else before a lookup
export function isDeviceModelIdShape(v: unknown): boolean { return typeof v === 'string' && /^[0-9a-fA-F-]{8,64}$/.test(v); }

export function newDecisionId(): string { return `dec_${crypto.randomUUID()}`; }
export function newResolutionCorrelationId(claimId: string): string { return `${claimId}:resolve:${crypto.randomUUID().slice(0, 8)}`; }

// ---- MKI-16C-R2: legacy destination reconciliation contract ----
// The physical destination table is inspected BEFORE publishing. A closed classification decides the preview
// outcome; publishing is BLOCKED whenever the destination already holds a conflicting legacy value (or mixed
// governed/legacy, or an unparseable value). Equivalent-only legacy rows require an explicit human ADOPTION
// (provenance without a duplicate row) — never a silent duplicate.
export const DESTINATION_CLASSIFICATIONS = Object.freeze([
  'empty', 'equivalent_only', 'conflicting_legacy_values', 'governed_current_match',
  'governed_current_conflict', 'mixed_governed_and_legacy', 'destination_integrity_unknown',
] as const);
export type DestinationClassification = (typeof DESTINATION_CLASSIFICATIONS)[number];

export const LEGACY_RESOLUTIONS = Object.freeze([
  'adopt_equivalent_legacy', 'choose_claim_and_retire_conflicts', 'keep_existing_legacy', 'defer', 'mark_legacy_row_invalid',
] as const);
export type LegacyResolutionDecision = (typeof LEGACY_RESOLUTIONS)[number];
export function isLegacyResolution(v: unknown): v is LegacyResolutionDecision { return LEGACY_RESOLUTIONS.includes(String(v ?? '') as LegacyResolutionDecision); }
export function newLegacyCorrelationId(claimId: string): string { return `${claimId}:legacy:${crypto.randomUUID().slice(0, 8)}`; }

// ---- MKI-16D: accessory-fact lifecycle ----
export const ACCESSORY_LIFECYCLE_STATUSES = Object.freeze(['active', 'retired', 'superseded', 'invalidated'] as const);
export type AccessoryLifecycleStatus = (typeof ACCESSORY_LIFECYCLE_STATUSES)[number];
export const MAX_LEGACY_ROW_IDS = 20;
export const LEGACY_RETIREMENT_REASONS = Object.freeze([
  'superseded_by_governed_fact', 'conflicting_with_evidence', 'incorrect_legacy_value', 'duplicate_legacy_row', 'other',
] as const);
export type LegacyRetirementReason = (typeof LEGACY_RETIREMENT_REASONS)[number];
export function isLegacyRetirementReason(v: unknown): v is LegacyRetirementReason { return LEGACY_RETIREMENT_REASONS.includes(String(v ?? '') as LegacyRetirementReason); }

// closed source-protection policy: which source_kind values may be retired, and how.
export type SourceRetirementPolicy = 'retire_with_confirmation' | 'retire_with_reason' | 'protected_replacement_only' | 'blocked_unknown';
export const SOURCE_RETIREMENT_POLICY: Readonly<Record<string, SourceRetirementPolicy>> = Object.freeze({
  manual_seed: 'retire_with_confirmation',
  supplier: 'retire_with_reason', technician: 'retire_with_reason',
  imported_csv: 'retire_with_reason', imported_json: 'retire_with_reason', saved_html: 'retire_with_reason', mobizil: 'retire_with_reason',
  official: 'protected_replacement_only', gsma: 'protected_replacement_only', compatibility_studio: 'protected_replacement_only', user_verified: 'protected_replacement_only',
  other: 'blocked_unknown',
});
export function sourceRetirementPolicy(sourceKind: string | null | undefined): SourceRetirementPolicy {
  const k = String(sourceKind ?? '').trim();
  return SOURCE_RETIREMENT_POLICY[k] ?? 'blocked_unknown';
}
export function newConflictCorrelationId(conflictId: string): string { return `${conflictId}:resolve:${crypto.randomUUID().slice(0, 8)}`; }
export function newPublishCorrelationId(): string { return `publish:${crypto.randomUUID()}`; }

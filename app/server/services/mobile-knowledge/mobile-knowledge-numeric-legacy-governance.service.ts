// Mobile Knowledge — Legacy Numeric Fact Governance, Validation & Controlled Resolution PREVIEW (MKI-16F).
//
// READ-ONLY PREVIEW/ASSESSMENT layer for conflicting or invalid LEGACY numeric accessory facts (first target:
// min_wattage). It performs SELECT queries ONLY — NEVER INSERT / UPDATE / DELETE / db.exec / prepared.run / BEGIN /
// COMMIT, never writes provenance / claims / audit, never mutates the raw value, never auto-corrects (-20 stays -20),
// never picks highest/lowest/average, never treats "newest supplier" or "manual_seed" as automatically correct,
// never publishes a fact, never adopts a value, never touches products / inventory / prices / POS / finance /
// messaging, does no network / scraping / Ollama. A static guard proves the zero-write property. Resolution here is
// SIMULATION ONLY (no lifecycle transition executes); every simulation recomputes fingerprints server-side so a
// future controlled execution phase can reject a stale preview.

import crypto from 'node:crypto';
import { db as singletonDb } from '../../db/database.js';
import type { SqliteHandle } from './mobile-knowledge.repository.js';
import { getPublishableFieldSpec } from './mobile-knowledge-field-registry.js';
import { sourceRetirementPolicy, type SourceRetirementPolicy } from './mobile-knowledge-review-contract.js';

function str(v: unknown): string | null { const s = v == null ? null : String(v).trim(); return s ? s : null; }
type Row = Record<string, unknown>;

// numeric accessory fields this governance layer understands (closed set; min_wattage is the first target)
const NUMERIC_FIELDS = new Set(['min_wattage', 'max_wattage', 'charging_wattage']);

// closed semantic-group vocabulary — an accessory_type maps to at most ONE group; anything unmapped is treated as
// semantically ambiguous (NEVER silently merged with a known group). Different groups are NEVER one numeric conflict.
type SemanticGroup = 'device_minimum_input_wattage' | 'charger_output_wattage' | 'cable_supported_wattage' | 'unknown_numeric_requirement';
const ACCESSORY_SEMANTIC_GROUP: Readonly<Record<string, SemanticGroup>> = Object.freeze({
  charger: 'charger_output_wattage', cable: 'cable_supported_wattage', device: 'device_minimum_input_wattage',
});
function semanticGroupFor(accessoryType: string | null): SemanticGroup {
  return ACCESSORY_SEMANTIC_GROUP[String(accessoryType ?? '').trim()] ?? 'unknown_numeric_requirement';
}

// closed classification vocabulary (WORKSTREAM C)
export type NumericClassification =
  | 'valid_supported' | 'valid_unproven' | 'conflicting_valid' | 'invalid_negative' | 'invalid_zero'
  | 'invalid_format' | 'invalid_unit' | 'out_of_range' | 'semantically_incompatible' | 'duplicate_equivalent'
  | 'protected_unresolved' | 'deferred';

// closed decision vocabulary (WORKSTREAM G) — all SIMULATED here, never executed
export const NUMERIC_DECISIONS = Object.freeze([
  'keep_existing_rows', 'retire_invalid_rows', 'invalidate_invalid_rows', 'defer_resolution',
  'request_evidence', 'separate_semantic_groups', 'choose_supported_claim',
] as const);
export type NumericDecision = (typeof NUMERIC_DECISIONS)[number];
// explicitly forbidden decisions — asserted-against by tests; never appear in eligibleActions
export const FORBIDDEN_NUMERIC_DECISIONS = Object.freeze([
  'choose_highest', 'choose_lowest', 'average_values', 'absolute_value_fix', 'auto_correct', 'auto_publish', 'force_resolve',
] as const);

export interface NumericLegacyFactAssessment {
  rowId: string; profileId: string; fieldKey: string;
  rawValue: string; parsedValue: number | null; normalizedValue: number | null; unit: string | null; expectedUnit: string | null;
  accessoryType: string; sourceKind: string; sourceRef: string | null;
  parseState: 'parsed' | 'unparseable';
  rangeState: 'in_range' | 'invalid_negative' | 'invalid_zero' | 'out_of_range' | 'not_applicable';
  semanticState: 'clear' | 'ambiguous';
  semanticGroup: SemanticGroup;
  sourcePolicy: SourceRetirementPolicy;
  lifecycleStatus: string; lifecycleVersion: number;
  evidenceState: 'has_governed_provenance' | 'no_evidence';
  classification: NumericClassification;
  warnings: string[];
  eligibleActions: NumericDecision[];
  publishEligible: false; adoptionEligible: boolean;
  protected: boolean; retirable: boolean;
}

export interface NumericSemanticGroupView {
  group: SemanticGroup; rowIds: string[]; distinctValidValues: number[];
  hasConflict: boolean; conflictKind: 'semantic_group_conflict' | 'numeric_value_conflict' | 'none';
}

export interface NumericLegacyFieldPreview {
  ok: true; profileId: string; fieldKey: string; resolved: boolean; reason?: string;
  activeAssessments: NumericLegacyFactAssessment[]; historicalAssessments: NumericLegacyFactAssessment[];
  semanticGroups: NumericSemanticGroupView[];
  summary: { activeRows: number; validValues: number; invalidValues: number; semanticGroups: number; evidenceCoverage: number; recommendedNextAction: NumericDecision };
  // WORKSTREAM M — assistant contract: legacy numeric values are NOT a governed current fact
  assistantContract: { found: false; reason: 'no_governed_current_fact'; warning: 'legacy_numeric_values_require_governance' };
  fingerprints: { destinationFingerprint: string; activeRowsFingerprint: string; numericAssessmentFingerprint: string; sourcePolicyFingerprint: string; profileFingerprint: string };
  forbiddenDecisions: readonly string[];
  previewOnly: true;
}

export class MobileKnowledgeNumericLegacyGovernanceService {
  private readonly db: SqliteHandle;
  constructor(deps?: { db?: SqliteHandle }) { this.db = deps?.db ?? (singletonDb as unknown as SqliteHandle); }

  private sha(parts: unknown[]): string {
    return crypto.createHash('sha256').update(parts.map((p) => (p == null ? '' : typeof p === 'object' ? JSON.stringify(p) : String(p))).join('|'), 'utf8').digest('hex').slice(0, 32);
  }

  private rowsFor(profileId: string, fieldKey: string): Row[] {
    return this.db.prepare(
      `SELECT id, mobile_device_profile_id AS profileId, accessory_type AS accessoryType, requirement_key AS reqKey,
              requirement_value AS rawValue, numeric_value AS numericValue, unit, source_kind AS sourceKind, source_ref AS sourceRef,
              lifecycle_status AS lifecycleStatus, lifecycle_version AS lifecycleVersion, created_at AS createdAt, updated_at AS updatedAt
       FROM mobile_device_accessory_requirements WHERE mobile_device_profile_id = ? AND requirement_key = ? ORDER BY created_at`
    ).all(profileId, fieldKey) as Row[];
  }

  // is there a governed CURRENT provenance for this (profile, field)? (evidence gate)
  private hasGovernedProvenance(profileId: string, fieldKey: string): boolean {
    return Number((this.db.prepare(`SELECT COUNT(*) AS n FROM mk_fact_provenance WHERE entity_id = ? AND field_key = ? AND is_current = 1`).get(profileId, fieldKey) as { n: number }).n) > 0;
  }

  // ---- pure assessment of ONE row (no writes; never mutates raw) ----
  private assessRow(r: Row, siblings: Row[], hasProvenance: boolean): NumericLegacyFactAssessment {
    const rowId = String(r.id);
    const raw = String(r.rawValue ?? '');
    const fieldKey = String(r.reqKey);
    const spec = getPublishableFieldSpec(fieldKey);
    const expectedUnit = spec?.acceptedUnits?.[0] ?? null;
    const min = spec?.validation.min ?? 1;
    const max = spec?.validation.max ?? Number.POSITIVE_INFINITY;
    const unit = str(r.unit);
    const accessoryType = String(r.accessoryType ?? 'unknown');
    const sourceKind = String(r.sourceKind ?? 'unknown');
    const sourcePolicy = sourceRetirementPolicy(sourceKind);
    const lifecycleStatus = String(r.lifecycleStatus ?? 'active');
    const warnings: string[] = [];

    // PARSE — never mutate raw; re-derive defensively from the raw text
    const trimmed = raw.trim();
    const parsed = trimmed !== '' && /^[-+]?\d+(\.\d+)?$/.test(trimmed) ? Number(trimmed) : NaN;
    const parseState: NumericLegacyFactAssessment['parseState'] = Number.isFinite(parsed) ? 'parsed' : 'unparseable';
    const parsedValue = Number.isFinite(parsed) ? parsed : null;
    const normalizedValue = parsedValue;   // W has no scale conversion; normalized == parsed

    // RANGE
    let rangeState: NumericLegacyFactAssessment['rangeState'] = 'not_applicable';
    if (parseState === 'parsed' && parsedValue != null) {
      if (parsedValue < 0) rangeState = 'invalid_negative';
      else if (parsedValue === 0) rangeState = 'invalid_zero';
      else if (parsedValue < min || parsedValue > max) rangeState = 'out_of_range';
      else rangeState = 'in_range';
    }

    // UNIT — a bare number carries an IMPLIED expected unit; only a WRONG explicit unit is invalid
    let unitInvalid = false;
    if (unit == null) { if (expectedUnit) warnings.push('numeric_value_without_unit'); }
    else if (expectedUnit && unit.toUpperCase() !== expectedUnit.toUpperCase()) unitInvalid = true;

    // SEMANTIC GROUP
    const semanticGroup = semanticGroupFor(accessoryType);
    const semanticState: NumericLegacyFactAssessment['semanticState'] = semanticGroup === 'unknown_numeric_requirement' ? 'ambiguous' : 'clear';
    if (semanticState === 'ambiguous') warnings.push('semantic_group_ambiguous');

    // EVIDENCE
    const evidenceState: NumericLegacyFactAssessment['evidenceState'] = hasProvenance ? 'has_governed_provenance' : 'no_evidence';
    if (!hasProvenance) warnings.push('numeric_legacy_without_evidence');

    // duplicate-equivalent within the SAME semantic group + SAME value (active only)
    const activeSiblings = siblings.filter((s) => String(s.lifecycleStatus ?? 'active') === 'active' && String(s.id) !== rowId);
    const isDuplicate = activeSiblings.some((s) =>
      semanticGroupFor(String(s.accessoryType ?? '')) === semanticGroup &&
      String(s.rawValue ?? '').trim() === trimmed && semanticGroup !== 'unknown_numeric_requirement');

    // conflicting-valid: another ACTIVE row in the SAME clear group with a DIFFERENT in-range value
    const conflictsInGroup = semanticState === 'clear' && rangeState === 'in_range' && activeSiblings.some((s) => {
      if (semanticGroupFor(String(s.accessoryType ?? '')) !== semanticGroup) return false;
      const sv = String(s.rawValue ?? '').trim();
      const sn = /^[-+]?\d+(\.\d+)?$/.test(sv) ? Number(sv) : NaN;
      return Number.isFinite(sn) && sn > 0 && sn !== parsedValue;
    });

    // CLASSIFICATION — strict precedence (invalid states first; never auto-correct)
    let classification: NumericClassification;
    if (parseState === 'unparseable') classification = 'invalid_format';
    else if (rangeState === 'invalid_negative') classification = 'invalid_negative';
    else if (rangeState === 'invalid_zero') classification = 'invalid_zero';
    else if (unitInvalid) classification = 'invalid_unit';
    else if (rangeState === 'out_of_range') classification = 'out_of_range';
    else if (semanticState === 'ambiguous') classification = 'semantically_incompatible';
    else if (isDuplicate) classification = 'duplicate_equivalent';
    else if (conflictsInGroup) classification = (sourcePolicy === 'protected_replacement_only' || sourcePolicy === 'blocked_unknown') ? 'protected_unresolved' : 'conflicting_valid';
    else classification = hasProvenance ? 'valid_supported' : 'valid_unproven';

    const retirable = sourcePolicy === 'retire_with_confirmation' || sourcePolicy === 'retire_with_reason';
    const isProtected = !retirable;

    // ELIGIBLE ACTIONS — closed; NEVER contains an auto-correct/highest/lowest/average/publish decision
    const invalidLike = classification === 'invalid_negative' || classification === 'invalid_zero' || classification === 'invalid_format' || classification === 'invalid_unit' || classification === 'out_of_range';
    let eligibleActions: NumericDecision[];
    if (invalidLike) eligibleActions = retirable ? ['invalidate_invalid_rows', 'retire_invalid_rows', 'defer_resolution'] : ['defer_resolution'];
    else if (classification === 'semantically_incompatible') eligibleActions = ['separate_semantic_groups', 'request_evidence', 'keep_existing_rows', 'defer_resolution'];
    else if (classification === 'conflicting_valid') eligibleActions = ['request_evidence', 'separate_semantic_groups', 'keep_existing_rows', 'defer_resolution'];
    else if (classification === 'protected_unresolved') eligibleActions = ['request_evidence', 'keep_existing_rows', 'defer_resolution'];
    else if (classification === 'duplicate_equivalent') eligibleActions = ['keep_existing_rows', 'defer_resolution'];
    else if (classification === 'valid_supported') eligibleActions = ['choose_supported_claim', 'keep_existing_rows'];
    else eligibleActions = ['request_evidence', 'keep_existing_rows', 'defer_resolution'];   // valid_unproven

    // publish is NEVER eligible from here; adoption only when a governed provenance already backs the value
    const adoptionEligible = classification === 'valid_supported' && evidenceState === 'has_governed_provenance';

    return {
      rowId, profileId: String(r.profileId), fieldKey, rawValue: raw, parsedValue, normalizedValue, unit, expectedUnit,
      accessoryType, sourceKind, sourceRef: str(r.sourceRef), parseState, rangeState, semanticState, semanticGroup,
      sourcePolicy, lifecycleStatus, lifecycleVersion: Number(r.lifecycleVersion ?? 1), evidenceState, classification,
      warnings, eligibleActions, publishEligible: false, adoptionEligible, protected: isProtected, retirable,
    };
  }

  // ---- public: single-row assessment ----
  assessNumericLegacyRow(input: { rowId?: string }): { ok: true; found: boolean; assessment: NumericLegacyFactAssessment | null } {
    const rowId = str(input.rowId);
    if (!rowId) throw new Error('rowId is required');
    const r = this.db.prepare(
      `SELECT id, mobile_device_profile_id AS profileId, accessory_type AS accessoryType, requirement_key AS reqKey,
              requirement_value AS rawValue, numeric_value AS numericValue, unit, source_kind AS sourceKind, source_ref AS sourceRef,
              lifecycle_status AS lifecycleStatus, lifecycle_version AS lifecycleVersion, created_at AS createdAt, updated_at AS updatedAt
       FROM mobile_device_accessory_requirements WHERE id = ? LIMIT 1`
    ).get(rowId) as Row | undefined;
    if (!r) return { ok: true, found: false, assessment: null };
    const fieldKey = String(r.reqKey);
    if (!NUMERIC_FIELDS.has(fieldKey)) return { ok: true, found: false, assessment: null };
    const siblings = this.rowsFor(String(r.profileId), fieldKey);
    const hasProv = this.hasGovernedProvenance(String(r.profileId), fieldKey);
    return { ok: true, found: true, assessment: this.assessRow(r, siblings, hasProv) };
  }

  // ---- public: full field preview ----
  getNumericLegacyFieldPreview(input: { profileId?: string; fieldKey?: string }): NumericLegacyFieldPreview {
    const profileId = str(input.profileId); const fieldKey = str(input.fieldKey) ?? 'min_wattage';
    const emptyFp = { destinationFingerprint: '', activeRowsFingerprint: '', numericAssessmentFingerprint: '', sourcePolicyFingerprint: '', profileFingerprint: '' };
    const assistantContract = { found: false as const, reason: 'no_governed_current_fact' as const, warning: 'legacy_numeric_values_require_governance' as const };
    if (!profileId) throw new Error('profileId is required');
    if (!NUMERIC_FIELDS.has(fieldKey)) {
      return { ok: true, profileId, fieldKey, resolved: false, reason: 'field_not_numeric_governed', activeAssessments: [], historicalAssessments: [], semanticGroups: [], summary: { activeRows: 0, validValues: 0, invalidValues: 0, semanticGroups: 0, evidenceCoverage: 0, recommendedNextAction: 'defer_resolution' }, assistantContract, fingerprints: emptyFp, forbiddenDecisions: FORBIDDEN_NUMERIC_DECISIONS, previewOnly: true };
    }
    const rows = this.rowsFor(profileId, fieldKey);
    const hasProv = this.hasGovernedProvenance(profileId, fieldKey);
    const all = rows.map((r) => this.assessRow(r, rows, hasProv));
    // retired/non-active rows NEVER enter the active assessment
    const active = all.filter((a) => a.lifecycleStatus === 'active');
    const historical = all.filter((a) => a.lifecycleStatus !== 'active');

    // semantic groups over ACTIVE rows only
    const groupMap = new Map<SemanticGroup, NumericLegacyFactAssessment[]>();
    for (const a of active) { const g = groupMap.get(a.semanticGroup) ?? []; g.push(a); groupMap.set(a.semanticGroup, g); }
    const semanticGroups: NumericSemanticGroupView[] = [...groupMap.entries()].map(([group, rowsIn]) => {
      const validValues = [...new Set(rowsIn.filter((a) => a.rangeState === 'in_range').map((a) => a.parsedValue!).filter((n) => n != null))];
      const hasConflict = group !== 'unknown_numeric_requirement' && validValues.length > 1;
      return { group, rowIds: rowsIn.map((a) => a.rowId), distinctValidValues: validValues.sort((x, y) => x - y), hasConflict, conflictKind: hasConflict ? 'numeric_value_conflict' : 'none' };
    });
    // a cross-group situation (>1 group among active rows) is a SEMANTIC group conflict, never a single-winner numeric conflict
    const crossGroupConflict = groupMap.size > 1;

    const validValues = active.filter((a) => a.classification === 'valid_supported' || a.classification === 'valid_unproven' || a.classification === 'conflicting_valid').length;
    const invalidValues = active.filter((a) => a.classification.startsWith('invalid_') || a.classification === 'out_of_range').length;
    const evidenceCoverage = active.length === 0 ? 0 : active.filter((a) => a.evidenceState === 'has_governed_provenance').length / active.length;
    const recommendedNextAction: NumericDecision =
      invalidValues > 0 ? 'invalidate_invalid_rows' :
      crossGroupConflict || semanticGroups.some((g) => g.hasConflict) ? 'separate_semantic_groups' :
      active.some((a) => a.classification === 'valid_unproven') ? 'request_evidence' : 'keep_existing_rows';

    const fingerprints = {
      destinationFingerprint: this.sha(all.map((a) => [a.rowId, a.rawValue, a.lifecycleStatus, a.lifecycleVersion])),
      activeRowsFingerprint: this.sha(active.map((a) => [a.rowId, a.rawValue, a.unit, a.accessoryType, a.lifecycleVersion])),
      numericAssessmentFingerprint: this.sha(all.map((a) => [a.rowId, a.parsedValue, a.classification, a.semanticGroup, a.evidenceState])),
      sourcePolicyFingerprint: this.sha(all.map((a) => [a.rowId, a.sourceKind, a.sourcePolicy])),
      profileFingerprint: this.sha([profileId, fieldKey, hasProv, all.length]),
    };

    return {
      ok: true, profileId, fieldKey, resolved: true, activeAssessments: active, historicalAssessments: historical, semanticGroups,
      summary: { activeRows: active.length, validValues, invalidValues, semanticGroups: semanticGroups.length, evidenceCoverage, recommendedNextAction },
      assistantContract, fingerprints, forbiddenDecisions: FORBIDDEN_NUMERIC_DECISIONS, previewOnly: true,
    };
  }

  // ---- public: conflict groups only ----
  getNumericConflictGroups(input: { profileId?: string; fieldKey?: string }): { ok: true; profileId: string; fieldKey: string; groups: NumericSemanticGroupView[]; crossGroupConflict: boolean; conflictKind: 'semantic_group_conflict' | 'numeric_value_conflict' | 'none' } {
    const preview = this.getNumericLegacyFieldPreview(input);
    const crossGroupConflict = new Set(preview.activeAssessments.map((a) => a.semanticGroup)).size > 1;
    const withinGroupConflict = preview.semanticGroups.some((g) => g.hasConflict);
    const conflictKind = crossGroupConflict ? 'semantic_group_conflict' : withinGroupConflict ? 'numeric_value_conflict' : 'none';
    return { ok: true, profileId: preview.profileId, fieldKey: preview.fieldKey, groups: preview.semanticGroups, crossGroupConflict, conflictKind };
  }

  // ---- public: SIMULATE a lifecycle decision (NO write; returns projected effect + fresh fingerprints) ----
  simulateNumericLifecycleDecision(input: { profileId?: string; fieldKey?: string; decision?: string; rowIds?: string[] }): {
    ok: true; accepted: boolean; reason?: string; decision: string | null; previewOnly: true;
    simulated: { rowsAffected: string[]; projectedLifecycleStatus: string | null; rawValuePreserved: true; provenanceCreated: false; factPublished: false; auditWritten: false } | null;
    fingerprints: NumericLegacyFieldPreview['fingerprints'] | null;
  } {
    const decision = str(input.decision);
    const rowIds = Array.isArray(input.rowIds) ? input.rowIds.map((x) => String(x)).filter(Boolean) : [];
    if (!decision || !(NUMERIC_DECISIONS as readonly string[]).includes(decision)) {
      return { ok: true, accepted: false, reason: 'unknown_or_forbidden_decision', decision, previewOnly: true, simulated: null, fingerprints: null };
    }
    const preview = this.getNumericLegacyFieldPreview(input);
    if (!preview.resolved) return { ok: true, accepted: false, reason: preview.reason ?? 'unresolved', decision, previewOnly: true, simulated: null, fingerprints: preview.fingerprints };

    // validate the decision is eligible for the selected rows (simulation gate only)
    const byId = new Map(preview.activeAssessments.map((a) => [a.rowId, a]));
    const targets = rowIds.length ? rowIds.map((id) => byId.get(id)).filter((a): a is NumericLegacyFactAssessment => !!a) : preview.activeAssessments;
    const projectedStatus: string | null =
      decision === 'retire_invalid_rows' ? 'retired' :
      decision === 'invalidate_invalid_rows' ? 'invalidated' :
      decision === 'keep_existing_rows' || decision === 'defer_resolution' || decision === 'request_evidence' || decision === 'separate_semantic_groups' || decision === 'choose_supported_claim' ? 'active' : null;

    // for a destructive-status decision, every target must ACTUALLY list it as eligible (invalid rows only)
    const destructive = decision === 'retire_invalid_rows' || decision === 'invalidate_invalid_rows';
    const ineligible = destructive ? targets.filter((a) => !a.eligibleActions.includes(decision as NumericDecision)) : [];
    if (destructive && (targets.length === 0 || ineligible.length > 0)) {
      return { ok: true, accepted: false, reason: ineligible.length ? 'decision_not_eligible_for_selected_rows' : 'no_target_rows', decision, previewOnly: true, simulated: null, fingerprints: preview.fingerprints };
    }
    return {
      ok: true, accepted: true, decision, previewOnly: true,
      simulated: { rowsAffected: targets.map((a) => a.rowId), projectedLifecycleStatus: projectedStatus, rawValuePreserved: true, provenanceCreated: false, factPublished: false, auditWritten: false },
      fingerprints: preview.fingerprints,
    };
  }

  // ---- public: read-only integrity findings (WORKSTREAM L) — NEVER auto-fixes ----
  getNumericGovernanceIntegrity(input: { profileId?: string }): { ok: true; scope: string; findings: Array<{ findingId: string; severity: 'warning' | 'critical'; count: number; sample: string[]; description: string }>; criticalCount: number; warningCount: number } {
    const profileId = str(input.profileId);
    const findings: Array<{ findingId: string; severity: 'warning' | 'critical'; count: number; sample: string[]; description: string }> = [];
    // gather active numeric rows in scope
    const scopeSql = profileId ? `AND a.mobile_device_profile_id = '${profileId.replace(/'/g, "''")}'` : '';
    const numericIn = [...NUMERIC_FIELDS].map((k) => `'${k}'`).join(',');
    const activeRows = this.db.prepare(
      `SELECT a.id AS id, a.mobile_device_profile_id AS profileId, a.requirement_key AS reqKey, a.requirement_value AS rawValue,
              a.unit AS unit, a.accessory_type AS accessoryType, a.source_kind AS sourceKind, a.lifecycle_status AS lifecycleStatus
       FROM mobile_device_accessory_requirements a WHERE a.requirement_key IN (${numericIn}) AND a.lifecycle_status = 'active' ${scopeSql}`
    ).all() as Row[];

    const add = (findingId: string, severity: 'warning' | 'critical', description: string, ids: string[]) => {
      if (ids.length) findings.push({ findingId, severity, count: ids.length, sample: ids.slice(0, 5), description });
    };
    const isNum = (v: string) => /^[-+]?\d+(\.\d+)?$/.test(v.trim());
    const num = (v: string) => Number(v.trim());

    add('negative_numeric_legacy_value', 'warning', 'active numeric legacy row with a negative value',
      activeRows.filter((r) => isNum(String(r.rawValue)) && num(String(r.rawValue)) < 0).map((r) => String(r.id)));
    add('zero_numeric_legacy_value', 'warning', 'active numeric legacy row with a zero value',
      activeRows.filter((r) => isNum(String(r.rawValue)) && num(String(r.rawValue)) === 0).map((r) => String(r.id)));
    add('invalid_numeric_format', 'warning', 'active numeric legacy row whose value is not a number',
      activeRows.filter((r) => !isNum(String(r.rawValue))).map((r) => String(r.id)));
    add('numeric_value_without_unit', 'warning', 'active numeric legacy row with no unit',
      activeRows.filter((r) => str(r.unit) == null).map((r) => String(r.id)));
    add('semantic_group_mismatch', 'warning', 'active numeric rows for one field spanning more than one semantic group',
      (() => {
        const byField = new Map<string, Set<SemanticGroup>>();
        for (const r of activeRows) { const k = `${r.profileId}|${r.reqKey}`; const s = byField.get(k) ?? new Set(); s.add(semanticGroupFor(String(r.accessoryType ?? ''))); byField.set(k, s); }
        return [...byField.entries()].filter(([, s]) => s.size > 1).map(([k]) => k);
      })());
    add('conflicting_numeric_values', 'warning', 'active numeric rows in the same clear semantic group with different values',
      (() => {
        const byGroup = new Map<string, Set<number>>();
        for (const r of activeRows) { const g = semanticGroupFor(String(r.accessoryType ?? '')); if (g === 'unknown_numeric_requirement') continue; if (!isNum(String(r.rawValue))) continue; const n = num(String(r.rawValue)); if (n <= 0) continue; const k = `${r.profileId}|${r.reqKey}|${g}`; const s = byGroup.get(k) ?? new Set(); s.add(n); byGroup.set(k, s); }
        return [...byGroup.entries()].filter(([, s]) => s.size > 1).map(([k]) => k);
      })());
    // evidence findings — governed provenance existence
    const provPairs = new Set((this.db.prepare(`SELECT DISTINCT entity_id || '|' || field_key AS k FROM mk_fact_provenance WHERE is_current = 1`).all() as Array<{ k: string }>).map((x) => x.k));
    add('numeric_legacy_without_evidence', 'warning', 'active numeric legacy row whose (profile,field) has no governed current provenance',
      activeRows.filter((r) => !provPairs.has(`${r.profileId}|${r.reqKey}`)).map((r) => String(r.id)));
    add('active_invalid_numeric_row', 'warning', 'active numeric legacy row that is negative/zero/unparseable (invalid but still active)',
      activeRows.filter((r) => !isNum(String(r.rawValue)) || num(String(r.rawValue)) <= 0).map((r) => String(r.id)));
    // governed provenance whose backing numeric claim value is itself invalid (critical if it ever happens)
    const badProv = this.db.prepare(
      `SELECT p.id AS id FROM mk_fact_provenance p JOIN mk_extracted_claims c ON c.id = p.claim_id
       WHERE p.is_current = 1 AND p.field_key IN (${numericIn})
         AND (c.field_value_normalized GLOB '*[!0-9.]*' OR CAST(c.field_value_normalized AS REAL) <= 0)`
    ).all() as Row[];
    add('governed_numeric_fact_invalid_value', 'critical', 'governed current provenance backed by a non-positive/non-numeric value', badProv.map((r) => String(r.id)));

    const criticalCount = findings.filter((f) => f.severity === 'critical').reduce((a, f) => a + (f.count > 0 ? 1 : 0), 0);
    const warningCount = findings.filter((f) => f.severity === 'warning').length;
    return { ok: true, scope: profileId ? `profile:${profileId}` : 'global', findings, criticalCount, warningCount };
  }
}

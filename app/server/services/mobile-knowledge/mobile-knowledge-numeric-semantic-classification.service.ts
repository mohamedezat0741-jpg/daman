// Mobile Knowledge — Semantic Classification of Legacy Numeric Facts (MKI-16F-R2).
//
// READ-ONLY derived read model. It classifies active legacy numeric accessory rows (first field: min_wattage) into
// a CLOSED semantic-group vocabulary using the accessory_type as the AUTHORITATIVE signal, and surfaces import
// context (source_ref + notes) as ADVISORY hints only. It NEVER writes: no INSERT / UPDATE / DELETE / exec / run,
// no lifecycle change, no requirement_key rewrite, no provenance/claim/audit. It NEVER picks a numeric winner,
// never merges different semantic groups, never averages, never uses a note hint to silently re-group a row (an
// ambiguous row STAYS unknown_numeric_requirement and is flagged for evidence). Retired/invalidated/superseded rows
// are excluded from the active classification (they belong to history). A static guard proves the zero-write bound.

import crypto from 'node:crypto';
import { db as singletonDb } from '../../db/database.js';
import type { SqliteHandle } from './mobile-knowledge.repository.js';

function str(v: unknown): string | null { const s = v == null ? null : String(v).trim(); return s ? s : null; }
type Row = Record<string, unknown>;

const NUMERIC_FIELDS = new Set(['min_wattage', 'max_wattage', 'charging_wattage']);

// closed semantic-group vocabulary (WORKSTREAM 4)
export type SemanticGroup =
  | 'device_minimum_input_wattage' | 'device_maximum_charging_wattage' | 'charger_output_wattage'
  | 'power_bank_output_wattage' | 'cable_supported_wattage' | 'unknown_numeric_requirement';
export const SEMANTIC_GROUPS: readonly SemanticGroup[] = Object.freeze([
  'device_minimum_input_wattage', 'device_maximum_charging_wattage', 'charger_output_wattage',
  'power_bank_output_wattage', 'cable_supported_wattage', 'unknown_numeric_requirement',
]);

// AUTHORITATIVE deterministic mapping: accessory_type -> semantic group. Anything not listed is ambiguous and is
// NEVER silently merged with a known group.
const ACCESSORY_GROUP: Readonly<Record<string, SemanticGroup>> = Object.freeze({
  charger: 'charger_output_wattage', power_bank: 'power_bank_output_wattage', cable: 'cable_supported_wattage',
});
function groupForAccessoryType(accessoryType: string | null): SemanticGroup {
  return ACCESSORY_GROUP[String(accessoryType ?? '').trim()] ?? 'unknown_numeric_requirement';
}

// ADVISORY note/source hint (NEVER changes the authoritative group). Returns a candidate group or null.
function hintFromContext(text: string): SemanticGroup | null {
  const t = text.toLowerCase();
  if (/power ?bank|\bmah\b|\d{3,}mah|بنك|باور/.test(t)) return 'power_bank_output_wattage';
  if (/\bcable\b|كابل|متر\b|\bmeter\b|\bcord\b|طول/.test(t)) return 'cable_supported_wattage';
  if (/charger|wall ?charger|adapter|\bpd\b|\bpps\b|شاحن|محول/.test(t)) return 'charger_output_wattage';
  return null;
}

export interface SemanticRowClassification {
  rowId: string; rawValue: string; parsedValue: number | null; unit: string | null; accessoryType: string;
  sourceKind: string; sourceRef: string | null; importFile: string | null; supplierSku: string | null; notes: string | null;
  semanticGroup: SemanticGroup; semanticState: 'clear' | 'ambiguous'; semanticConfidence: 'high' | 'low';
  advisoryHint: SemanticGroup | null; hintConflictsWithType: boolean;
  evidenceNeeded: boolean; semanticallyIncompatible: boolean; warnings: string[];
}
export interface NumericSemanticClassification {
  ok: true; resolved: boolean; reason?: string; profileId: string; fieldKey: string;
  activeRows: SemanticRowClassification[]; historicalRowCount: number;
  groups: Array<{ group: SemanticGroup; rowIds: string[]; distinctValues: number[]; count: number }>;
  crossGroupConflict: boolean; conflictKind: 'semantic_group_conflict' | 'numeric_value_conflict' | 'none';
  summary: { activeRows: number; clearGroups: number; ambiguousRows: number; rowsNeedingEvidence: number };
  assistantContract: { found: false; reason: 'no_governed_current_fact'; warning: 'legacy_numeric_values_require_governance' };
  classificationFingerprint: string; previewOnly: true;
}

export class MobileKnowledgeNumericSemanticClassificationService {
  private readonly db: SqliteHandle;
  constructor(deps?: { db?: SqliteHandle }) { this.db = deps?.db ?? (singletonDb as unknown as SqliteHandle); }

  private parseSourceRef(sourceRef: string | null): { importFile: string | null; supplierSku: string | null } {
    if (!sourceRef) return { importFile: null, supplierSku: null };
    const fileM = sourceRef.match(/file:\s*([^|]+)/i);
    const skuM = sourceRef.match(/supplier_sku:\s*([^|]+)/i);
    return { importFile: fileM ? fileM[1].trim() : null, supplierSku: skuM ? skuM[1].trim() : null };
  }

  private classifyRow(r: Row): SemanticRowClassification {
    const raw = String(r.rv ?? '');
    const trimmed = raw.trim();
    const parsed = /^[-+]?\d+(\.\d+)?$/.test(trimmed) ? Number(trimmed) : null;
    const accessoryType = String(r.at ?? 'unknown');
    const notes = str(r.notes);
    const sourceRef = str(r.sr);
    const { importFile, supplierSku } = this.parseSourceRef(sourceRef);

    const semanticGroup = groupForAccessoryType(accessoryType);
    const semanticState: 'clear' | 'ambiguous' = semanticGroup === 'unknown_numeric_requirement' ? 'ambiguous' : 'clear';
    // advisory hint from notes + source_ref (NEVER re-groups the row)
    const advisoryHint = hintFromContext([notes, sourceRef, accessoryType].filter(Boolean).join(' '));
    const hintConflictsWithType = advisoryHint != null && semanticState === 'clear' && advisoryHint !== semanticGroup;

    const warnings: string[] = [];
    if (str(r.unit) == null) warnings.push('numeric_value_without_unit');
    warnings.push('numeric_legacy_without_evidence');   // none of these are provenance-backed
    if (semanticState === 'ambiguous') warnings.push('semantic_group_ambiguous');
    if (semanticState === 'ambiguous' && advisoryHint) warnings.push('note_hint_suggests_group_but_type_is_other');
    if (hintConflictsWithType) warnings.push('note_hint_conflicts_with_accessory_type');
    if (parsed == null) warnings.push('numeric_value_unparseable');

    return {
      rowId: String(r.id), rawValue: raw, parsedValue: parsed, unit: str(r.unit), accessoryType,
      sourceKind: String(r.sk ?? 'unknown'), sourceRef, importFile, supplierSku, notes,
      semanticGroup, semanticState, semanticConfidence: semanticState === 'clear' ? 'high' : 'low',
      advisoryHint, hintConflictsWithType,
      evidenceNeeded: true, semanticallyIncompatible: semanticState === 'ambiguous', warnings,
    };
  }

  getNumericSemanticClassification(input: { profileId?: string; fieldKey?: string }): NumericSemanticClassification {
    const profileId = str(input.profileId); const fieldKey = str(input.fieldKey) ?? 'min_wattage';
    const assistantContract = { found: false as const, reason: 'no_governed_current_fact' as const, warning: 'legacy_numeric_values_require_governance' as const };
    if (!profileId) throw new Error('profileId is required');
    const empty = (reason: string): NumericSemanticClassification => ({ ok: true, resolved: false, reason, profileId, fieldKey, activeRows: [], historicalRowCount: 0, groups: [], crossGroupConflict: false, conflictKind: 'none', summary: { activeRows: 0, clearGroups: 0, ambiguousRows: 0, rowsNeedingEvidence: 0 }, assistantContract, classificationFingerprint: '', previewOnly: true });
    if (!NUMERIC_FIELDS.has(fieldKey)) return empty('field_not_numeric_governed');

    const all = this.db.prepare(
      `SELECT id, requirement_value AS rv, numeric_value AS nv, unit, accessory_type AS at, source_kind AS sk, source_ref AS sr, notes, lifecycle_status AS ls
       FROM mobile_device_accessory_requirements WHERE mobile_device_profile_id = ? AND requirement_key = ? ORDER BY created_at`
    ).all(profileId, fieldKey) as Row[];
    // retired/invalidated/superseded rows are history — they NEVER enter the active semantic classification
    const activeRaw = all.filter((r) => String(r.ls) === 'active');
    const historicalRowCount = all.length - activeRaw.length;
    const activeRows = activeRaw.map((r) => this.classifyRow(r));

    // group (active only). Different groups => semantic_group_conflict; same clear group + >1 value => numeric_value_conflict
    const groupMap = new Map<SemanticGroup, SemanticRowClassification[]>();
    for (const c of activeRows) { const g = groupMap.get(c.semanticGroup) ?? []; g.push(c); groupMap.set(c.semanticGroup, g); }
    const groups = [...groupMap.entries()].map(([group, rowsIn]) => ({
      group, rowIds: rowsIn.map((c) => c.rowId),
      distinctValues: [...new Set(rowsIn.map((c) => c.parsedValue).filter((n): n is number => n != null))].sort((a, b) => a - b),
      count: rowsIn.length,
    }));
    const clearGroups = groups.filter((g) => g.group !== 'unknown_numeric_requirement').length;
    const crossGroupConflict = groupMap.size > 1;
    const withinGroupConflict = groups.some((g) => g.group !== 'unknown_numeric_requirement' && g.distinctValues.length > 1);
    const conflictKind: NumericSemanticClassification['conflictKind'] = crossGroupConflict ? 'semantic_group_conflict' : withinGroupConflict ? 'numeric_value_conflict' : 'none';

    const classificationFingerprint = crypto.createHash('sha256')
      .update(activeRows.map((c) => `${c.rowId}:${c.rawValue}:${c.accessoryType}:${c.semanticGroup}`).join('|'), 'utf8')
      .digest('hex').slice(0, 32);

    return {
      ok: true, resolved: true, profileId, fieldKey, activeRows, historicalRowCount, groups, crossGroupConflict, conflictKind,
      summary: { activeRows: activeRows.length, clearGroups, ambiguousRows: activeRows.filter((c) => c.semanticState === 'ambiguous').length, rowsNeedingEvidence: activeRows.filter((c) => c.evidenceNeeded).length },
      assistantContract, classificationFingerprint, previewOnly: true,
    };
  }
}

// Mobile Knowledge — Field Catalog read/validation service (MKI-16J).
//
// A PURE, READ-ONLY service over the code-owned FIELD_CATALOG. It has NO database handle, performs NO I/O, writes
// NOTHING, and never introduces a field outside the closed catalog. It exposes the governed field taxonomy
// (groups, canonical keys, units, value types, validation, aliases, Arabic labels, evidence tiers, destination
// readiness), a coverage summary, deterministic alias resolution, and a pure value-validation contract. It creates
// NO live facts and touches no schema — this is Registry/Contract/Readiness only. A static guard proves it.

import { FIELD_CATALOG, FIELD_GROUPS, catalogCoverageStatus, isPublishableCatalogField, resolveCanonicalKey, type CatalogFieldSpec, type FieldGroup } from './mobile-knowledge-field-catalog.js';

export interface CatalogFieldView extends CatalogFieldSpec { publishable: boolean; coverageStatus: 'publishable' | 'destination_ready' | 'readiness_only' }

function view(s: CatalogFieldSpec): CatalogFieldView { return { ...s, publishable: isPublishableCatalogField(s.canonicalKey), coverageStatus: catalogCoverageStatus(s) }; }

export class MobileKnowledgeFieldCatalogService {
  // ---- full catalog (optionally filtered) ----
  getFieldCatalog(input?: { group?: string; coverageStatus?: string; publishableOnly?: boolean }): { ok: true; fields: CatalogFieldView[]; total: number; previewOnly: true } {
    let fields = [...FIELD_CATALOG.values()].map(view);
    if (input?.group) fields = fields.filter((f) => f.group === input.group);
    if (input?.coverageStatus) fields = fields.filter((f) => f.coverageStatus === input.coverageStatus);
    if (input?.publishableOnly) fields = fields.filter((f) => f.publishable);
    fields.sort((a, b) => FIELD_GROUPS.indexOf(a.group) - FIELD_GROUPS.indexOf(b.group) || a.canonicalKey.localeCompare(b.canonicalKey));
    return { ok: true, fields, total: fields.length, previewOnly: true };
  }

  // ---- groups with per-group coverage ----
  getFieldGroups(): { ok: true; groups: Array<{ group: FieldGroup; total: number; publishable: number; destinationReady: number; readinessOnly: number }> } {
    const groups = FIELD_GROUPS.map((group) => {
      const inGroup = [...FIELD_CATALOG.values()].filter((f) => f.group === group).map(view);
      return {
        group, total: inGroup.length,
        publishable: inGroup.filter((f) => f.coverageStatus === 'publishable').length,
        destinationReady: inGroup.filter((f) => f.coverageStatus === 'destination_ready').length,
        readinessOnly: inGroup.filter((f) => f.coverageStatus === 'readiness_only').length,
      };
    });
    return { ok: true, groups };
  }

  // ---- coverage summary ----
  getFieldCoverageSummary(): { ok: true; total: number; publishable: number; destinationReady: number; readinessOnly: number; byGroup: Record<string, number>; byEvidenceTier: Record<string, number>; previewOnly: true } {
    const all = [...FIELD_CATALOG.values()].map(view);
    const byGroup: Record<string, number> = {}; const byEvidenceTier: Record<string, number> = {};
    for (const f of all) { byGroup[f.group] = (byGroup[f.group] ?? 0) + 1; byEvidenceTier[f.evidenceTier] = (byEvidenceTier[f.evidenceTier] ?? 0) + 1; }
    return {
      ok: true, total: all.length,
      publishable: all.filter((f) => f.coverageStatus === 'publishable').length,
      destinationReady: all.filter((f) => f.coverageStatus === 'destination_ready').length,
      readinessOnly: all.filter((f) => f.coverageStatus === 'readiness_only').length,
      byGroup, byEvidenceTier, previewOnly: true,
    };
  }

  // ---- single field ----
  getCatalogField(input: { key?: string }): { ok: true; found: boolean; canonicalKey: string | null; field: CatalogFieldView | null } {
    const canonical = resolveCanonicalKey(String(input.key ?? ''));
    if (!canonical) return { ok: true, found: false, canonicalKey: null, field: null };
    const spec = FIELD_CATALOG.get(canonical);
    return { ok: true, found: !!spec, canonicalKey: canonical, field: spec ? view(spec) : null };
  }

  // ---- deterministic alias resolution (an unknown key is never guessed) ----
  resolveKey(input: { key?: string }): { ok: true; input: string; canonicalKey: string | null; recognized: boolean } {
    const raw = String(input.key ?? '');
    const canonical = resolveCanonicalKey(raw);
    return { ok: true, input: raw, canonicalKey: canonical, recognized: canonical != null };
  }

  // ---- PURE value validation against the catalog (no side effects; used to gauge readiness, never to publish) ----
  validateFieldValue(input: { key?: string; value?: unknown; unit?: string }): { ok: true; recognized: boolean; canonicalKey: string | null; valid: boolean; reason?: string; publishable: boolean } {
    const canonical = resolveCanonicalKey(String(input.key ?? ''));
    if (!canonical) return { ok: true, recognized: false, canonicalKey: null, valid: false, reason: 'unknown_field', publishable: false };
    const s = FIELD_CATALOG.get(canonical)!;
    const publishable = isPublishableCatalogField(canonical);
    const raw = input.value == null ? '' : String(input.value).trim();
    const fail = (reason: string) => ({ ok: true as const, recognized: true, canonicalKey: canonical, valid: false, reason, publishable });
    if (raw === '') return fail('empty_value');
    if (s.valueType === 'number') {
      if (!/^[-+]?\d+(\.\d+)?$/.test(raw)) return fail('not_a_number');
      const nval = Number(raw);
      if (s.validation.min != null && nval < s.validation.min) return fail('below_min');
      if (s.validation.max != null && nval > s.validation.max) return fail('above_max');
    }
    if (s.valueType === 'boolean' && !['true', 'false', '0', '1', 'yes', 'no'].includes(raw.toLowerCase())) return fail('not_boolean');
    if (s.valueType === 'enum' && !(s.validation.enumValues ?? []).includes(raw.toLowerCase())) return fail('not_in_enum');
    if (s.validation.maxLen != null && raw.length > s.validation.maxLen) return fail('too_long');
    if (input.unit != null && String(input.unit).trim() !== '' && s.unit != null && String(input.unit).trim().toLowerCase() !== s.unit.toLowerCase()) return fail('unit_mismatch');
    return { ok: true, recognized: true, canonicalKey: canonical, valid: true, publishable };
  }
}

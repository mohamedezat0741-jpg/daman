// GMC-1 — dataset validators + deterministic device identity & duplicate classification. PURE. An out-of-range value
// is flagged for REVIEW, never silently "corrected" or dropped.

import crypto from 'node:crypto';
import { DATASETS, ALL_FIELD_KEYS, SOURCE_TIERS, DUPLICATE_CLASSES, type DatasetName } from './gmc-schema.js';

export interface ValidationIssue { row: number; column: string; code: string; severity: 'error' | 'review'; detail: string }

// deterministic device identity — brand + canonical model + model code + region + hardware variant (never the
// commercial display name alone).
export function deviceId(input: { brand: string; canonicalModel: string; modelCode?: string; region?: string; hardwareVariant?: string }): string {
  const key = [input.brand, input.canonicalModel, input.modelCode ?? '', input.region ?? 'global', input.hardwareVariant ?? ''].map((x) => String(x ?? '').trim().toLowerCase().replace(/\s+/g, '_')).join('|');
  return 'dev_' + crypto.createHash('sha256').update(key, 'utf8').digest('hex').slice(0, 16);
}

// duplicate / variant classification — never auto-merge on doubt.
export function classifyDuplicate(a: { modelCode?: string; normalizedName?: string; officialUrl?: string; chipset?: string; network?: string; ramStorage?: string; region?: string }, b: typeof a): (typeof DUPLICATE_CLASSES)[number] {
  const eq = (x?: string, y?: string) => !!x && !!y && x.trim().toLowerCase() === y.trim().toLowerCase();
  if (eq(a.modelCode, b.modelCode) && a.modelCode) return 'exact_duplicate';
  if (eq(a.officialUrl, b.officialUrl) && a.officialUrl) return 'exact_duplicate';
  if (eq(a.normalizedName, b.normalizedName)) {
    if (!eq(a.region, b.region) && (a.region || b.region)) return 'regional_alias';
    if (!eq(a.chipset, b.chipset) && (a.chipset || b.chipset)) return 'hardware_variant';
    if (!eq(a.network, b.network) && (a.network || b.network)) return 'network_variant';
    if (!eq(a.ramStorage, b.ramStorage) && (a.ramStorage || b.ramStorage)) return 'storage_variant';
    return 'likely_duplicate_review';
  }
  return 'separate_device';
}

// header + structural validation for a parsed CSV (rows are string[] aligned to the dataset columns).
export function validateDataset(name: DatasetName, header: string[], rows: string[][]): { ok: boolean; issues: ValidationIssue[] } {
  const cols = DATASETS[name]; const issues: ValidationIssue[] = [];
  // required columns, exact order
  if (header.length !== cols.length || cols.some((c, i) => header[i] !== c)) issues.push({ row: 0, column: '(header)', code: 'header_mismatch', severity: 'error', detail: `expected ${cols.join(',')}` });
  const idCol = cols.findIndex((c) => c.endsWith('_id') && c !== 'device_id' && c !== 'variant_id' && c !== 'source_id' && c !== 'evidence_id') >= 0 ? cols[0] : cols[0];
  const seenIds = new Set<string>();
  rows.forEach((r, ri) => {
    const cell = (c: string) => r[cols.indexOf(c)] ?? '';
    // unique primary id (first column of each dataset acts as its key here)
    if (cols[0].endsWith('_id') || cols[0] === 'device_id') { const id = cell(cols[0]); if (id) { if (seenIds.has(id)) issues.push({ row: ri + 1, column: cols[0], code: 'duplicate_id', severity: 'error', detail: id }); seenIds.add(id); } }
    // field_key must be a known governed field (specs/evidence/compat)
    if (cols.includes('field_key')) { const fk = cell('field_key'); if (fk && !ALL_FIELD_KEYS.includes(fk)) issues.push({ row: ri + 1, column: 'field_key', code: 'unknown_field_key', severity: 'error', detail: fk }); }
    // source tier vocabulary
    if (cols.includes('source_tier')) { const t = cell('source_tier'); if (t && !SOURCE_TIERS.includes(t)) issues.push({ row: ri + 1, column: 'source_tier', code: 'invalid_tier', severity: 'error', detail: t }); }
    // physical sanity — impossible values are REVIEW, not silent drops
    const num = (c: string) => { const v = cell(c); return v === '' ? null : Number(v); };
    const battery = cols.includes('normalized_value') && cell('field_key') === 'battery_mah' ? num('normalized_value') : null;
    if (battery != null && battery <= 0) issues.push({ row: ri + 1, column: 'normalized_value', code: 'non_positive_battery', severity: 'error', detail: String(battery) });
    if (cols.includes('weight_g')) { const w = num('weight_g'); if (w != null && w <= 0) issues.push({ row: ri + 1, column: 'weight_g', code: 'non_positive_weight', severity: 'error', detail: String(w) }); }
    // banned final field: min_wattage must never appear
    if (cols.includes('field_key') && cell('field_key') === 'min_wattage') issues.push({ row: ri + 1, column: 'field_key', code: 'banned_min_wattage', severity: 'error', detail: 'min_wattage is not a governed field' });
    void idCol;
  });
  return { ok: issues.filter((i) => i.severity === 'error').length === 0, issues };
}

// referential integrity across datasets (spec.source_id -> source.source_id, evidence.device_id -> device, ...)
export function validateReferences(specs: Array<{ source_id: string; evidence_id: string; device_id: string }>, sources: Set<string>, evidence: Set<string>, devices: Set<string>): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  specs.forEach((s, i) => {
    if (s.source_id && !sources.has(s.source_id)) issues.push({ row: i + 1, column: 'source_id', code: 'orphan_source', severity: 'error', detail: s.source_id });
    if (s.evidence_id && !evidence.has(s.evidence_id)) issues.push({ row: i + 1, column: 'evidence_id', code: 'orphan_evidence', severity: 'error', detail: s.evidence_id });
    if (s.device_id && !devices.has(s.device_id)) issues.push({ row: i + 1, column: 'device_id', code: 'orphan_device', severity: 'error', detail: s.device_id });
  });
  return issues;
}

// GMC-2A-R2 — multi-page official merge (PURE). Merges the same field observed across Samsung pages by model family /
// SKU / region / field / normalized value / page role. It NEVER does last-write-wins: agreeing values collapse, a
// same-identity disagreement is an official_conflict that is PRESERVED for human review (never auto-resolved), and a
// difference explained by region or SKU is recorded as such (not a conflict).

export type MergeState = 'exact_official_agreement' | 'complementary_official_evidence' | 'regional_difference' | 'sku_specific_difference' | 'official_conflict' | 'ambiguous_identity';

export interface FieldObservation { normalizedValue: string | null; region: string; sku: string; pageRole: string; identityMatch: boolean }

export function mergeField(rows: FieldObservation[]): { state: MergeState; values: string[]; conflict: boolean } {
  const present = rows.filter((r) => r.normalizedValue != null && r.normalizedValue !== '');
  if (present.length === 0) return { state: 'complementary_official_evidence', values: [], conflict: false };
  if (present.some((r) => !r.identityMatch)) return { state: 'ambiguous_identity', values: uniq(present), conflict: true };

  const values = uniq(present);
  if (values.length === 1) return { state: 'exact_official_agreement', values, conflict: false };

  // values differ — is the difference explained by region or SKU, or is it a genuine same-identity conflict?
  const byRegion = new Set(present.map((r) => r.region));
  const bySku = new Set(present.map((r) => r.sku));
  const sameRegionSameSkuDisagree = present.some((a) => present.some((b) => a !== b && a.region === b.region && a.sku === b.sku && a.normalizedValue !== b.normalizedValue));
  if (sameRegionSameSkuDisagree) return { state: 'official_conflict', values, conflict: true };
  if (bySku.size > 1) return { state: 'sku_specific_difference', values, conflict: false };
  if (byRegion.size > 1) return { state: 'regional_difference', values, conflict: false };
  return { state: 'official_conflict', values, conflict: true };
}

function uniq(rows: FieldObservation[]): string[] { return [...new Set(rows.map((r) => String(r.normalizedValue)))]; }

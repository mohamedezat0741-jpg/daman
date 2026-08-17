// Mobile Knowledge — Supplier Data Quality Scoring (Phase MKI-12A). PURE / READ-ONLY.
//
// Computes data-quality metrics + conflict detection from Source Acquisition previews (and optional import results).
// It performs NO DB access, NO network, NO writes, NO business action. It NEVER grants product/POS capability and
// NEVER turns a supplier into a governed-compatibility authority. Scoring is advisory only. Out-of-scope (price/
// stock) exclusion improves the safety picture but does NOT count toward mapping coverage.

export type RecommendedStatus = 'ready_for_review' | 'needs_mapping_improvement' | 'unsafe_rejected' | 'low_confidence';

export interface SupplierQualityMetrics {
  totalRows: number;
  detectedColumns: number;
  mappedColumns: number;
  unknownColumns: number;
  outOfScopeColumns: number;
  candidateCount: number;
  needsReviewCount: number;
  conflictCount: number;
  duplicateSkippedCount: number;
  insertedFactCount: number;
  mappingCoveragePercent: number;
  safetyScore: number;
  recommendedStatus: RecommendedStatus;
  notes: string[];
}

interface PreviewLike {
  detectedType?: string;
  rowCount?: number;
  detectedColumns?: string[];
  unknownColumns?: string[];
  outOfScopeColumns?: string[];
  accessoryRequirementCandidates?: Array<{ knowledgeStatus?: string; mobileDeviceProfileId?: string | null; accessoryType?: string; requirementKey?: string; requirementValue?: string; deviceLabel?: string }>;
  compatibilityFactCandidates?: Array<{ knowledgeStatus?: string }>;
  conflicts?: string[];
}
interface ImportResultLike { inserted?: number; skipped?: number; conflicts?: number }

function clampPct(n: number): number { return Math.max(0, Math.min(100, Math.round(n))); }

export function scoreSupplierPreview(preview: PreviewLike, importResult?: ImportResultLike): SupplierQualityMetrics {
  const detected = (preview.detectedColumns ?? []).length;
  const unknown = (preview.unknownColumns ?? []).length;
  const outOfScope = (preview.outOfScopeColumns ?? []).length;
  const mapped = Math.max(0, detected - unknown - outOfScope);
  const reqs = preview.accessoryRequirementCandidates ?? [];
  const compat = preview.compatibilityFactCandidates ?? [];
  const candidateCount = reqs.length + compat.length;
  const needsReviewCount = [...reqs, ...compat].filter((c) => String(c.knowledgeStatus) === 'needs_review').length;
  const conflictCount = (preview.conflicts ?? []).length;
  const inScope = Math.max(0, detected - outOfScope);
  const mappingCoveragePercent = inScope > 0 ? clampPct((mapped / inScope) * 100) : 100;

  // Safety score: the pipeline can never write business data, so the base is high; unresolved conflicts lower it.
  const safetyScore = clampPct(100 - Math.min(40, conflictCount * 10));

  const notes: string[] = [];
  if (outOfScope > 0) notes.push(`${outOfScope} price/stock-style column(s) safely excluded (out-of-scope).`);
  if (unknown > 0) notes.push(`${unknown} unknown column(s) need mapping.`);
  if (conflictCount > 0) notes.push(`${conflictCount} conflict(s) detected — kept as candidates, existing verified facts not overwritten.`);
  if (needsReviewCount > 0) notes.push(`${needsReviewCount} candidate(s) require manual review.`);

  let recommendedStatus: RecommendedStatus;
  if (detected === 0 || (candidateCount === 0 && mapped === 0)) recommendedStatus = 'unsafe_rejected';
  else if (conflictCount > 0) recommendedStatus = 'low_confidence';
  else if (mappingCoveragePercent >= 70 && candidateCount > 0) recommendedStatus = 'ready_for_review';
  else recommendedStatus = 'needs_mapping_improvement';

  return {
    totalRows: preview.rowCount ?? 0,
    detectedColumns: detected, mappedColumns: mapped, unknownColumns: unknown, outOfScopeColumns: outOfScope,
    candidateCount, needsReviewCount, conflictCount,
    duplicateSkippedCount: importResult?.skipped ?? 0, insertedFactCount: importResult?.inserted ?? 0,
    mappingCoveragePercent, safetyScore, recommendedStatus, notes,
  };
}

export interface CrossSupplierConflict { key: string; deviceLabel: string; accessoryType: string; requirementKey: string; values: Array<{ value: string; supplier: string }> }

// Conservative, read-only cross-supplier conflict detection. Groups resolved accessory requirements by
// profile+type+key; a group with more than one distinct value across suppliers is a conflict (needs_review).
export function detectCrossSupplierConflicts(entries: Array<{ supplier: string; preview: PreviewLike }>): CrossSupplierConflict[] {
  const groups = new Map<string, { deviceLabel: string; accessoryType: string; requirementKey: string; values: Map<string, string> }>();
  for (const { supplier, preview } of entries) {
    for (const c of preview.accessoryRequirementCandidates ?? []) {
      if (!c.mobileDeviceProfileId) continue;
      const key = `${c.mobileDeviceProfileId}|${c.accessoryType}|${c.requirementKey}`;
      const g = groups.get(key) ?? { deviceLabel: String(c.deviceLabel ?? ''), accessoryType: String(c.accessoryType ?? ''), requirementKey: String(c.requirementKey ?? ''), values: new Map() };
      if (!g.values.has(String(c.requirementValue))) g.values.set(String(c.requirementValue), supplier);
      groups.set(key, g);
    }
  }
  const conflicts: CrossSupplierConflict[] = [];
  for (const [key, g] of groups) {
    if (g.values.size > 1) conflicts.push({ key, deviceLabel: g.deviceLabel, accessoryType: g.accessoryType, requirementKey: g.requirementKey, values: [...g.values.entries()].map(([value, supplier]) => ({ value, supplier })) });
  }
  return conflicts;
}

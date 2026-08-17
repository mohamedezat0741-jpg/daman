// GMC-2B-R3 — duplicate evidence classification (PURE). Decides how two evidence rows for the same field relate, so a
// repeated value produces ONE canonical fact WITHOUT a silent merge or last-write-wins. Two rows are only merged when
// they are the exact same DOM evidence (identical hash) or two distinct official rows that AGREE on the raw value; a
// value disagreement is a conflict, a semantic-subject difference is a separate fact, and anything unclear is review.

export interface EvidenceRef {
  deviceId: string; fieldKey: string; rawValue: string; normalizedValue: string | null; unit: string | null;
  semanticLabel: string; sourceUrl: string; evidenceHash: string; domLocation: string; sourceContentHash: string;
}

export type DuplicateState = 'exact_duplicate_evidence' | 'complementary_official_evidence' | 'duplicate_review_required' | 'conflicting_evidence' | 'separate_semantic_fact';

const norm = (s: string | null | undefined) => String(s ?? '').trim().toLowerCase();
// a semantic subject that is clearly a DIFFERENT measurement (runtime/standby/rated/min) is a separate fact/review.
const RUNTIME_HINT = /runtime|up to|hours|ساعة|زمن|تشغيل الفيديو/i;

export function classifyDuplicateEvidence(a: EvidenceRef, b: EvidenceRef): { state: DuplicateState; note: string } {
  if (a.deviceId !== b.deviceId || a.fieldKey !== b.fieldKey) return { state: 'separate_semantic_fact', note: 'different_device_or_field' };
  if (a.evidenceHash === b.evidenceHash) return { state: 'exact_duplicate_evidence', note: 'identical_dom_evidence' };
  // a clearly different semantic subject (e.g. a runtime row vs a capacity row) is NOT the same fact
  const aRuntime = RUNTIME_HINT.test(a.semanticLabel + ' ' + a.rawValue);
  const bRuntime = RUNTIME_HINT.test(b.semanticLabel + ' ' + b.rawValue);
  if (aRuntime !== bRuntime) return { state: 'separate_semantic_fact', note: 'different_semantic_subject_runtime_vs_capacity' };
  // both carry a bound normalized value: agree -> complementary; disagree -> conflict (never auto-resolved)
  if (a.normalizedValue && b.normalizedValue) {
    if (norm(a.normalizedValue) === norm(b.normalizedValue) && norm(a.unit) === norm(b.unit)) return { state: 'complementary_official_evidence', note: 'distinct_official_rows_agree' };
    return { state: 'conflicting_evidence', note: `values_disagree:${a.normalizedValue}!=${b.normalizedValue}` };
  }
  // one side is unbound: if the RAW values agree it is complementary official evidence, else it needs human review
  if (norm(a.rawValue) === norm(b.rawValue) && a.rawValue) return { state: 'complementary_official_evidence', note: 'distinct_official_rows_same_raw_value' };
  return { state: 'duplicate_review_required', note: 'unbound_or_divergent_raw_values' };
}

// collapse a set of same-field evidence rows to ONE canonical fact + the pairwise duplicate decisions (no deletion).
export function resolveCanonical(rows: EvidenceRef[]): { canonical: EvidenceRef | null; decisions: Array<{ a: string; b: string; state: DuplicateState; note: string }>; conflict: boolean } {
  const decisions: Array<{ a: string; b: string; state: DuplicateState; note: string }> = [];
  let conflict = false;
  for (let i = 0; i < rows.length; i++) for (let j = i + 1; j < rows.length; j++) {
    const d = classifyDuplicateEvidence(rows[i], rows[j]);
    decisions.push({ a: rows[i].evidenceHash.slice(0, 12), b: rows[j].evidenceHash.slice(0, 12), state: d.state, note: d.note });
    if (d.state === 'conflicting_evidence' || d.state === 'duplicate_review_required') conflict = true;
  }
  // the canonical fact is the row with a bound normalized value + unit (the properly-labeled official capacity)
  const canonical = rows.find((r) => r.normalizedValue && r.unit) ?? null;
  return { canonical, decisions, conflict };
}

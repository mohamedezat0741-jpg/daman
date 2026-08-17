// GMC — Samsung Galaxy S comparison-page extractor (PURE). A Galaxy S /specs/ page is a MULTI-MODEL comparison: model
// tabs/columns (e.g. "S24 Ultra | S24+ | S24") share a spec label but hold a DISTINCT value per model. This extractor
// binds every value to EXACTLY ONE model column — via that column's own commercial heading + verified SM family — and
// NEVER uses the first column for all models, never mixes Ultra/Plus/Base, and never does last-write-wins. A value that
// cannot be attributed to a single model column is classification=ambiguous_multi_model_value (productionEligible=false).
// It resolves NO specs by itself into governed fields — that stays with mapPairsToSpecs, per attributed model column.

import crypto from 'node:crypto';
const sha = (s: string): string => crypto.createHash('sha256').update(String(s ?? ''), 'utf8').digest('hex');

export interface ComparisonModel { commercialName: string; modelFamily: string; tabId: string; visibleHeading: string }
// one spec row: a shared label with a value PER model tab (tabId -> value). A missing tab value = missing for that model.
export interface ComparisonRow { sectionLabel: string; fieldLabel: string; valuesByTab: Record<string, string>; domPath: string }

export interface ComparisonSpec {
  commercialModel: string; modelFamily: string; tabId: string; visibleHeading: string; sectionLabel: string;
  fieldLabel: string; fieldValue: string; domPath: string; evidenceQuote: string; sourceUrl: string;
  sourceContentHash: string; evidenceHash: string; fieldValueHash: string; classification: 'attributed_single_model' | 'ambiguous_multi_model_value'; productionEligible: boolean;
}

// a row is per-model attributable only if its values are keyed by tabId (one value per model column). A row that has a
// single un-keyed value (shared cell with no column split) is ambiguous — it is emitted as ambiguous for EVERY model,
// never silently assigned to the first column.
export function extractComparison(models: readonly ComparisonModel[], rows: readonly ComparisonRow[], ctx: { sourceUrl: string; sourceContentHash: string }): { specs: ComparisonSpec[]; ambiguous: ComparisonSpec[] } {
  const specs: ComparisonSpec[] = []; const ambiguous: ComparisonSpec[] = [];
  const knownTabs = new Set(models.map((m) => m.tabId));
  for (const row of rows) {
    const keyedTabs = Object.keys(row.valuesByTab).filter((k) => knownTabs.has(k) && String(row.valuesByTab[k] ?? '').trim() !== '');
    // a value present under a key that is NOT a known model tab, or no per-tab split at all -> shared/unattributed row.
    const unkeyed = Object.keys(row.valuesByTab).some((k) => !knownTabs.has(k)) || keyedTabs.length === 0;
    const mk = (m: ComparisonModel) => ({ commercialModel: m.commercialName, modelFamily: m.modelFamily, tabId: m.tabId, visibleHeading: m.visibleHeading, sectionLabel: row.sectionLabel, fieldLabel: row.fieldLabel, domPath: row.domPath, sourceUrl: ctx.sourceUrl, sourceContentHash: ctx.sourceContentHash });
    if (unkeyed) {
      // a single shared cell with no column split: NEVER assign it to the first column — emit it as ambiguous for EVERY model
      const sharedValue = Object.values(row.valuesByTab).map((x) => String(x ?? '').trim()).find((x) => x !== '') ?? '';
      if (sharedValue) for (const m of models) ambiguous.push({ ...mk(m), fieldValue: sharedValue, evidenceQuote: `${row.fieldLabel}: ${sharedValue} [shared/unattributed]`.slice(0, 160), evidenceHash: sha([ctx.sourceUrl, row.fieldLabel, sharedValue, row.domPath].join('|')), fieldValueHash: sha([m.modelFamily, row.fieldLabel, sharedValue].join('|')), classification: 'ambiguous_multi_model_value', productionEligible: false });
      continue;
    }
    for (const m of models) {
      const v = String(row.valuesByTab[m.tabId] ?? '').trim();
      if (!v) continue;   // this model has no value in this row -> missing (not fabricated)
      specs.push({ ...mk(m), fieldValue: v, evidenceQuote: `${m.visibleHeading} | ${row.fieldLabel}: ${v}`.slice(0, 160), evidenceHash: sha([ctx.sourceUrl, m.tabId, row.fieldLabel, v, row.domPath].join('|')), fieldValueHash: sha([m.modelFamily, row.fieldLabel, v].join('|')), classification: 'attributed_single_model', productionEligible: true });
    }
  }
  return { specs, ambiguous };
}

// collapse duplicated mobile/desktop DOM: identical (tabId|fieldLabel|value) rows are the same fact (keep one).
export function dedupeComparisonRows(rows: ComparisonRow[]): ComparisonRow[] {
  const seen = new Set<string>(); const out: ComparisonRow[] = [];
  for (const r of rows) { const k = r.fieldLabel + '|' + Object.entries(r.valuesByTab).sort().map(([a, b]) => a + '=' + b).join(','); if (seen.has(k)) continue; seen.add(k); out.push(r); }
  return out;
}

// build per-model {label,value} pairs (only the attributed single-model specs) so the existing governed field mapper
// (mapPairsToSpecs) can run per model column — Ultra/Plus/Base never mixed.
export function perModelPairs(specs: ComparisonSpec[], commercialModel: string): Array<{ label: string; value: string }> {
  return specs.filter((s) => s.commercialModel === commercialModel && s.classification === 'attributed_single_model').map((s) => ({ label: s.fieldLabel, value: s.fieldValue }));
}

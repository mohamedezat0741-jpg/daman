// GMC-2C-R1 — Galaxy A15 exclusion guard (PURE). A15 5G is BLOCKED from Batch 3 active scope (HIGH_IDENTITY_COLLISION_
// RISK_WITH_A15_4G) until a dedicated, closed identity-resolution round proves full separation between A15 5G (SM-A156),
// A15 4G (SM-A155), and all their SKUs/regions/pages. This guard fails if ANY A15 identity leaks into active seeds,
// extraction targets, accepted URLs, or the ready-for-extraction list. A15 may ONLY appear in blocked/exclusion/plan text.

// matches Galaxy A15 marketing name, the SM-A155 (4G) and SM-A156 (5G) families, and any A15 slug/URL token.
const A15_PATTERNS: RegExp[] = [
  /galaxy[\s-]?a15\b/i,      // "Galaxy A15", "galaxy-a15"
  /\bsm-a15[56]/i,           // SM-A155 (4G) or SM-A156 (5G) — no trailing boundary (a SKU suffix follows)
  /\ba15[\s-]?[45]g\b/i,     // "A15 4G" / "A15 5G"
  /\/galaxy-a15[-/]/i,       // a URL slug segment
  /\ba15\b/i,                // bare A15 token
];

export function detectA15Contamination(text: string): { contaminated: boolean; hits: string[] } {
  const s = String(text ?? '');
  const hits = A15_PATTERNS.filter((re) => re.test(s)).map((re) => re.source);
  return { contaminated: hits.length > 0, hits };
}

// scan the ACTIVE seed surface (config/manifest/URL lists) for any A15 leak. Returns violations with their location.
export function assertNoA15InActiveScope(active: { activeSeeds?: unknown; extractionTargets?: unknown; acceptedProductUrls?: unknown; acceptedSupportUrls?: unknown; readyForExtraction?: unknown }): { clean: boolean; violations: Array<{ field: string; hit: string }> } {
  const violations: Array<{ field: string; hit: string }> = [];
  for (const field of ['activeSeeds', 'extractionTargets', 'acceptedProductUrls', 'acceptedSupportUrls', 'readyForExtraction'] as const) {
    const val = (active as Record<string, unknown>)[field];
    if (val == null) continue;
    const d = detectA15Contamination(typeof val === 'string' ? val : JSON.stringify(val));
    if (d.contaminated) violations.push({ field, hit: d.hits.join('|') });
  }
  return { clean: violations.length === 0, violations };
}

// A15 mentions are allowed ONLY in these declaration contexts (blocked scope / risk / exclusion / future plan).
export const A15_ALLOWED_CONTEXTS = Object.freeze(['blocked_scope', 'risk_report', 'exclusion_rules', 'future_identity_resolution_plan']);
export const A15_BLOCKED_REASON = 'HIGH_IDENTITY_COLLISION_RISK_WITH_A15_4G';
export const A15_BLOCKED_STATE = 'BLOCKED_PENDING_DEDICATED_IDENTITY_RESOLUTION';

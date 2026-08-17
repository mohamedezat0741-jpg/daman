// GMC-2B-R3 — Batch 3 readiness AUDIT ONLY (PURE, no network, no seeds, no guessed model codes). A qualitative risk
// matrix to choose the next batch scope; performs NO discovery and hardcodes NO SKU/model code. Codes + URLs are
// resolved later by a dedicated R1-style seed-resolution round, never here.

export interface Batch3Row {
  commercialName: string; generation: 'prior_gen'; tier: 'entry' | 'mid' | 'upper_mid'; expectedRegionalAvailability: string;
  fourGfiveGIdentityRisk: 'low' | 'medium' | 'high'; probableProductPageAvailability: 'high' | 'medium' | 'low';
  overlapWithCurrentExtractors: 'high' | 'medium' | 'low'; expectedCameraArrayAmbiguity: 'low' | 'medium' | 'high';
  expectedChargingAmbiguity: 'low' | 'medium' | 'high'; expectedChipsetAmbiguity: 'low' | 'medium' | 'high';
  expectedReviewBurden: 'low' | 'medium' | 'high'; note: string;
}

// prior-generation A3x/A1x 5G — proves the extractor rules hold across an older generation + multiple price tiers.
export const BATCH3_CANDIDATES: readonly Batch3Row[] = Object.freeze([
  Object.freeze({ commercialName: 'Galaxy A35 5G', generation: 'prior_gen', tier: 'upper_mid', expectedRegionalAvailability: 'Egypt + Levant likely', fourGfiveGIdentityRisk: 'low', probableProductPageAvailability: 'high', overlapWithCurrentExtractors: 'high', expectedCameraArrayAmbiguity: 'high', expectedChargingAmbiguity: 'medium', expectedChipsetAmbiguity: 'high', expectedReviewBurden: 'medium', note: '5G-only line; stable Galaxy-A DOM; Arabic+English labels covered' }),
  Object.freeze({ commercialName: 'Galaxy A25 5G', generation: 'prior_gen', tier: 'mid', expectedRegionalAvailability: 'Egypt + Levant likely', fourGfiveGIdentityRisk: 'low', probableProductPageAvailability: 'high', overlapWithCurrentExtractors: 'high', expectedCameraArrayAmbiguity: 'high', expectedChargingAmbiguity: 'medium', expectedChipsetAmbiguity: 'high', expectedReviewBurden: 'medium', note: '5G-only line; mid tier' }),
  Object.freeze({ commercialName: 'Galaxy A15 5G', generation: 'prior_gen', tier: 'entry', expectedRegionalAvailability: 'Egypt likely; 4G + 5G both exist', fourGfiveGIdentityRisk: 'high', probableProductPageAvailability: 'medium', overlapWithCurrentExtractors: 'high', expectedCameraArrayAmbiguity: 'medium', expectedChargingAmbiguity: 'high', expectedChipsetAmbiguity: 'high', expectedReviewBurden: 'high', note: 'entry tier: distinct A15 4G vs A15 5G — the 5G gate + base-code separation are essential' }),
]);

export interface Batch3Recommendation { order: string[]; rationale: string[]; requiresHumanScopeSelection: true }
export function recommendBatch3(): Batch3Recommendation {
  return {
    order: ['Galaxy A35 5G', 'Galaxy A25 5G', 'Galaxy A15 5G'],
    rationale: [
      'moves to a prior generation with usually-stable official Samsung pages',
      'covers multiple price tiers (upper-mid A35, mid A25, entry A15)',
      'A15 exercises the 4G/5G separation gate again (distinct A15 4G vs A15 5G)',
      'high overlap with current extractors keeps risk low; A35/A25 first (lowest identity risk), A15 last (highest)',
    ],
    requiresHumanScopeSelection: true,
  };
}

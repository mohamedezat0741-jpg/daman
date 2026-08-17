// GMC-2A-R3 — Batch 2 readiness AUDIT ONLY (PURE, no network, no seeds, no guessed model codes). This is a qualitative
// risk matrix used to choose the next batch scope; it performs NO discovery and hardcodes NO SKU/model code. Model
// codes and official URLs are resolved later by a dedicated R1-style seed-resolution round, never here.

export interface ReadinessRow {
  commercialName: string; tier: 'entry' | 'mid' | 'upper_mid'; expectedRegionalAvailability: string;
  probableSamsungPageAvailability: 'high' | 'medium' | 'low'; identityComplexity: 'low' | 'medium' | 'high';
  overlapWithCurrentRules: 'high' | 'medium' | 'low'; riskOfMissingProductPage: 'low' | 'medium' | 'high';
  expectedChargingAmbiguity: 'low' | 'medium' | 'high'; expectedChipsetAmbiguity: 'low' | 'medium' | 'high'; note: string;
}

// Option A — two DIFFERENT tiers (mid + entry), newest generation: proves scale across price classes without re-collecting
// models too close to A55/A56.
export const OPTION_A: readonly ReadinessRow[] = Object.freeze([
  Object.freeze({ commercialName: 'Galaxy A26 5G', tier: 'mid', expectedRegionalAvailability: 'Egypt + Levant/MEA likely', probableSamsungPageAvailability: 'high', identityComplexity: 'medium', overlapWithCurrentRules: 'high', riskOfMissingProductPage: 'low', expectedChargingAmbiguity: 'medium', expectedChipsetAmbiguity: 'high', note: 'same Galaxy-A product/spec DOM family as A36; Arabic+English labels already covered' }),
  Object.freeze({ commercialName: 'Galaxy A06 5G', tier: 'entry', expectedRegionalAvailability: 'Egypt likely (entry); some regions 4G-only', probableSamsungPageAvailability: 'medium', identityComplexity: 'high', overlapWithCurrentRules: 'medium', riskOfMissingProductPage: 'medium', expectedChargingAmbiguity: 'high', expectedChipsetAmbiguity: 'high', note: 'entry tier: 4G/5G base-code split risk (as A16 already surfaced); needs careful base-code resolution in R1' }),
]);

// Option B — three mid/upper-mid models from the PRIOR generation: higher overlap but closer to already-covered A55/A56.
export const OPTION_B: readonly ReadinessRow[] = Object.freeze([
  Object.freeze({ commercialName: 'Galaxy A35 5G', tier: 'upper_mid', expectedRegionalAvailability: 'Egypt + Levant likely', probableSamsungPageAvailability: 'high', identityComplexity: 'low', overlapWithCurrentRules: 'high', riskOfMissingProductPage: 'low', expectedChargingAmbiguity: 'medium', expectedChipsetAmbiguity: 'high', note: 'prior gen; very close to A55/A36 already covered' }),
  Object.freeze({ commercialName: 'Galaxy A25 5G', tier: 'mid', expectedRegionalAvailability: 'Egypt + Levant likely', probableSamsungPageAvailability: 'high', identityComplexity: 'low', overlapWithCurrentRules: 'high', riskOfMissingProductPage: 'low', expectedChargingAmbiguity: 'medium', expectedChipsetAmbiguity: 'high', note: 'prior gen mid' }),
  Object.freeze({ commercialName: 'Galaxy A15 5G', tier: 'entry', expectedRegionalAvailability: 'Egypt likely; 4G/5G split', probableSamsungPageAvailability: 'medium', identityComplexity: 'medium', overlapWithCurrentRules: 'high', riskOfMissingProductPage: 'medium', expectedChargingAmbiguity: 'high', expectedChipsetAmbiguity: 'high', note: 'entry; 4G/5G SKU split risk' }),
]);

export interface Recommendation { option: 'A' | 'B'; rationale: string[]; requiresHumanScopeSelection: true }
export function recommendBatch2(): Recommendation {
  return {
    option: 'A',
    rationale: [
      'covers two DIFFERENT price tiers (mid A26 + entry A06) — proves scale, not a near-duplicate of A55/A56',
      'newest generation exercises current-gen Samsung page structure',
      'A06 entry tier stress-tests regional 4G/5G identity split (as A16 already surfaced) before committing a full batch',
      'high overlap with current extraction rules (same Galaxy-A DOM + Arabic/English labels) keeps risk low',
    ],
    requiresHumanScopeSelection: true,
  };
}

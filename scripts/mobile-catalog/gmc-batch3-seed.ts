// GMC-2C-R1 — Batch 3 seed resolution contract (PURE). Reuses the Batch 2 acceptance (5G gate + Arabic-robust slug
// identity) per candidate URL and layers: an A15 contamination reject, a closed resolution status, and a deterministic
// per-device SeedResolutionContract. Identity only — resolves NO specs. Model codes come from the live page, never a guess.

import { resolveBatch2Seed, type Batch2Family, type OfficialSamsungSeedCandidate } from './gmc-batch2-seed.js';
import { detectA15Contamination } from './gmc-a15-guard.js';
import type { SeedObservation } from './gmc-seed-resolve.js';

export const BATCH3_ID = 'gmc2c_batch3';
export type ResolutionStatus = 'resolved' | 'resolved_with_warnings' | 'blocked_identity_conflict' | 'blocked_region_conflict' | 'blocked_network_generation_conflict' | 'blocked_missing_official_seed' | 'deferred';

export interface Batch3Target { key: string; commercialName: string; slug: string; fiveGStem: string; expectedModelFamily: string; acceptedRegion: string }

export interface Batch3SeedCandidate extends OfficialSamsungSeedCandidate { key: string; a15Contaminated: boolean }

export function resolveBatch3Seed(target: Batch3Target, obs: SeedObservation & { deviceName: string }): Batch3SeedCandidate {
  const fam: Batch2Family = { commercialName: target.commercialName, slug: target.slug, fiveGStem: target.fiveGStem, fourGStem: null };
  const base = resolveBatch2Seed(fam, obs, '5G');
  // A15 must never be accepted under a Batch 3 target — an A15 identity in the URL/code/name is a hard reject.
  const a15 = detectA15Contamination([obs.finalUrl, obs.canonicalUrl ?? '', obs.title, obs.visibleModelCode ?? '', base.fullSku ?? ''].join(' '));
  const blockers = [...base.blockers];
  if (a15.contaminated) blockers.push('a15_contamination');
  const accepted = base.accepted && !a15.contaminated;
  return { ...base, key: target.key, a15Contaminated: a15.contaminated, blockers, accepted };
}

export interface SeedResolutionContract {
  batchId: string; deviceKey: string; manufacturer: string; marketingName: string; normalizedMarketingName: string;
  networkGeneration: string; expectedModelFamily: string; acceptedModelCodes: string[]; blockedModelCodes: string[];
  acceptedRegions: string[]; blockedRegions: string[]; productUrlCandidates: string[]; supportUrlCandidates: string[];
  officialHostAllowlist: string[]; identityTokens: string[]; exclusionTokens: string[]; skuCandidates: string[];
  contaminationRisks: string[]; identityConfidence: 'high' | 'medium' | 'low'; resolutionStatus: ResolutionStatus;
  blockers: string[]; warnings: string[]; readyForExtraction: boolean;
}

export function buildSeedResolutionContract(target: Batch3Target, accepted: Batch3SeedCandidate[], rejected: Batch3SeedCandidate[]): SeedResolutionContract {
  const product = accepted.find((s) => s.pageRole === 'product_page' || s.pageRole === 'specifications_page');
  const support = accepted.find((s) => s.pageRole === 'support_page');
  const regions = [...new Set(accepted.map((s) => s.region))].sort();
  const skus = [...new Set(accepted.map((s) => s.fullSku).filter(Boolean) as string[])].sort();
  const codes = [...new Set(accepted.map((s) => s.baseModelCode).filter(Boolean) as string[])].sort();
  const warnings: string[] = [];
  const blockers: string[] = [];
  // a region mismatch between product and support is never a silent pair
  if (product && support && product.region !== support.region) { warnings.push(`region_mismatch:${product.region}!=${support.region}`); }
  // every accepted code must belong to the expected 5G family
  if (codes.some((c) => !c.toUpperCase().startsWith(target.expectedModelFamily))) blockers.push('model_family_conflict');

  let status: ResolutionStatus;
  if (!product && !support) status = 'blocked_missing_official_seed';
  else if (blockers.length > 0) status = 'blocked_identity_conflict';
  else if (warnings.length > 0) status = 'resolved_with_warnings';
  else if (product && support) status = 'resolved';
  else status = 'deferred';

  return {
    batchId: BATCH3_ID, deviceKey: target.key, manufacturer: 'Samsung', marketingName: target.commercialName,
    normalizedMarketingName: target.commercialName.toLowerCase().replace(/\s+/g, '-'), networkGeneration: '5G',
    expectedModelFamily: target.expectedModelFamily, acceptedModelCodes: codes, blockedModelCodes: [],
    acceptedRegions: regions, blockedRegions: [], productUrlCandidates: product ? [product.canonicalUrl ?? product.finalUrl] : [],
    supportUrlCandidates: support ? [support.canonicalUrl ?? support.finalUrl] : [], officialHostAllowlist: ['www.samsung.com'],
    identityTokens: [target.slug, target.expectedModelFamily.toLowerCase()], exclusionTokens: ['galaxy-a15', 'sm-a155', 'sm-a156', '4g'],
    skuCandidates: skus, contaminationRisks: rejected.filter((r) => r.a15Contaminated).length ? ['a15_family'] : [],
    identityConfidence: status === 'resolved' ? 'high' : status === 'resolved_with_warnings' ? 'medium' : 'low',
    resolutionStatus: status, blockers, warnings, readyForExtraction: status === 'resolved' || status === 'resolved_with_warnings',
  };
}

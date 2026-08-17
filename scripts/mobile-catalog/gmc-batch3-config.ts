// GMC-2C-R1 — Batch 3 LOCKED official seed registry (Galaxy A35 5G + A25 5G ONLY). Every URL was live-verified in R1
// (HTTP 200, identity matched from the page's own canonical + visible model code, network proven 5G, no A15
// contamination). SEPARATE config from Batch 1/2 (neither is touched). Galaxy A15 5G is BLOCKED from this config and
// from active scope (HIGH_IDENTITY_COLLISION_RISK_WITH_A15_4G) until a dedicated closed identity-resolution round.
// Region: Samsung Egypt discontinued the A35/A25 5G product pages, so both are resolved consistently in Levant.

import crypto from 'node:crypto';

export interface Batch3Model {
  key: string; brand: 'Samsung'; commercialName: string; expectedNetworkGeneration: '5G'; verifiedBaseModelCode: string;
  region: string; sourceTier: 'T0'; productUrls: readonly string[]; supportUrls: readonly string[];
  productSku: string; supportSku: string; identityLockFingerprint: string;
}

export const BATCH3_MODELS: readonly Batch3Model[] = Object.freeze([
  Object.freeze({
    key: 'galaxy-a35-5g', brand: 'Samsung', commercialName: 'Galaxy A35 5G', expectedNetworkGeneration: '5G',
    verifiedBaseModelCode: 'SM-A356E', region: 'Levant', sourceTier: 'T0',
    productUrls: Object.freeze(['https://www.samsung.com/levant/smartphones/galaxy-a/galaxy-a35-5g-awesome-lemon-256gb-sm-a356ezyvmea/']),
    supportUrls: Object.freeze(['https://www.samsung.com/levant/support/model/SM-A356EZYVMEA/']),
    productSku: 'SM-A356EZYVMEA', supportSku: 'SM-A356EZYVMEA', identityLockFingerprint: 'd29240f868aafa12',
  }),
  Object.freeze({
    key: 'galaxy-a25-5g', brand: 'Samsung', commercialName: 'Galaxy A25 5G', expectedNetworkGeneration: '5G',
    verifiedBaseModelCode: 'SM-A256E', region: 'Levant', sourceTier: 'T0',
    productUrls: Object.freeze(['https://www.samsung.com/levant/smartphones/galaxy-a/galaxy-a25-5g-blue-black-256gb-sm-a256ezkhmea/']),
    supportUrls: Object.freeze(['https://www.samsung.com/levant/support/model/SM-A256EZKHMEA/']),
    productSku: 'SM-A256EZKHMEA', supportSku: 'SM-A256EZKHMEA', identityLockFingerprint: '03f4c36ad1ce4672',
  }) as Batch3Model,
]) as readonly Batch3Model[];

// Galaxy A15 5G is explicitly OUT of active scope — recorded here only as a blocked declaration (never an active seed).
export const BATCH3_BLOCKED = Object.freeze({ commercialName: 'Galaxy A15 5G', reason: 'HIGH_IDENTITY_COLLISION_RISK_WITH_A15_4G', state: 'BLOCKED_PENDING_DEDICATED_IDENTITY_RESOLUTION' });

export function batch3IdentityFingerprint(m: Pick<Batch3Model, 'verifiedBaseModelCode' | 'region' | 'productSku' | 'supportSku' | 'expectedNetworkGeneration'>): string {
  return crypto.createHash('sha256').update([m.verifiedBaseModelCode, m.region, m.productSku, m.supportSku, m.expectedNetworkGeneration].join('|')).digest('hex').slice(0, 16);
}

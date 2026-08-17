// GMC-2B-R1 — Batch 2 LOCKED official seed registry (Galaxy A26 5G + A06 5G). Every URL below is an official
// samsung.com page that was live-verified in R1 (HTTP 200, identity matched from the page's own canonical + visible
// model code, network generation proven 5G — never guessed, never filename-only, never a 4G variant). This is a
// SEPARATE config from Batch 1 (gmc-batch1-config.ts is not touched). Model codes/SKUs come from the live page.

import crypto from 'node:crypto';

export interface Batch2Model {
  key: string; brand: 'Samsung'; commercialName: string; expectedNetworkGeneration: '5G'; verifiedBaseModelCode: string;
  region: string; sourceTier: 'T0'; productUrls: readonly string[]; supportUrls: readonly string[];
  productSku: string; supportSku: string; identityLockFingerprint: string;
}

export const BATCH2_MODELS: readonly Batch2Model[] = Object.freeze([
  Object.freeze({
    key: 'galaxy-a26-5g', brand: 'Samsung', commercialName: 'Galaxy A26 5G', expectedNetworkGeneration: '5G',
    verifiedBaseModelCode: 'SM-A266B', region: 'Egypt', sourceTier: 'T0',
    productUrls: Object.freeze(['https://www.samsung.com/eg/smartphones/galaxy-a/galaxy-a26-5g-black-256gb-sm-a266bzkjmea/']),
    supportUrls: Object.freeze(['https://www.samsung.com/eg/support/model/SM-A266BZIJMEA/']),
    productSku: 'SM-A266BZKJMEA', supportSku: 'SM-A266BZIJMEA', identityLockFingerprint: 'f81a9bc6f379c2a2',
  }),
  Object.freeze({
    key: 'galaxy-a06-5g', brand: 'Samsung', commercialName: 'Galaxy A06 5G', expectedNetworkGeneration: '5G',
    verifiedBaseModelCode: 'SM-A066E', region: 'Levant', sourceTier: 'T0',
    productUrls: Object.freeze(['https://www.samsung.com/levant/smartphones/galaxy-a/galaxy-a06-5g-light-green-128gb-sm-a066elgvmea/']),
    supportUrls: Object.freeze(['https://www.samsung.com/levant/support/model/SM-A066EZAVMEA/']),
    productSku: 'SM-A066ELGVMEA', supportSku: 'SM-A066EZAVMEA', identityLockFingerprint: '126a8f572fff334d',
  }) as Batch2Model,
]) as readonly Batch2Model[];

// the identity lock fingerprint is deterministic from the verified identity — recompute to detect any later drift.
export function batch2IdentityFingerprint(m: Pick<Batch2Model, 'verifiedBaseModelCode' | 'region' | 'productSku' | 'supportSku' | 'expectedNetworkGeneration'>): string {
  return crypto.createHash('sha256').update([m.verifiedBaseModelCode, m.region, m.productSku, m.supportSku, m.expectedNetworkGeneration].join('|')).digest('hex').slice(0, 16);
}

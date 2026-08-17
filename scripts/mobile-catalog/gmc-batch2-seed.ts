// GMC-2B-R1 — Batch 2 official seed acceptance (PURE). Extends the R1 seed contract with a STRICT 4G/5G separation
// gate: a candidate is accepted only if the page proves the 5G family (commercial name says "5G" AND the model code
// is the 5G base stem) — a 4G code (e.g. A06's SM-A065 vs the 5G SM-A066) is rejected with a 4g_variant blocker.
// Resolves identity only; extracts NO specs. Model codes come from the live page, never a guess/scaffold.

import { resolveSeed, baseModelCodeOf, isSamsungHost, type SeedObservation } from './gmc-seed-resolve.js';

export const BATCH2_SEED_LIMITS = Object.freeze({ maxDevices: 2, maxCandidateUrlsPerDevice: 10, maxTotalPageLoads: 18, maxDepth: 1, retry: 1, concurrency: 1, maxRedirects: 2 });

export interface Batch2Family { commercialName: string; slug: string; fiveGStem: string; fourGStem: string | null }
export type NetworkGeneration = '5G' | '4G' | 'unknown';

// determine the network generation from the OFFICIAL page evidence: the commercial name + the observed model code.
export function networkGenerationOf(name: string, code: string | null, fam: Batch2Family): NetworkGeneration {
  const n = String(name ?? '').toLowerCase();
  const c = String(code ?? '').toLowerCase();
  if (fam.fourGStem && c.includes(fam.fourGStem)) return '4G';           // a 4G base stem is decisive
  if (c.includes(fam.fiveGStem) && /\b5g\b/.test(n)) return '5G';        // 5G stem + "5G" in the name
  if (/\b5g\b/.test(n) && !c) return '5G';                                // name says 5G, code not yet observed
  if (/\b5g\b/.test(n) && c.includes(fam.fiveGStem)) return '5G';
  return 'unknown';
}

export interface OfficialSamsungSeedCandidate {
  seedId: string; deviceName: string; requestedUrl: string; finalUrl: string; canonicalUrl: string | null; hostname: string;
  region: string; pageRole: string; commercialName: string | null; baseModelCode: string | null; fullSku: string | null;
  networkGeneration: NetworkGeneration; simSuffix: string | null; httpStatus: number | null; renderable: boolean;
  officialSamsung: boolean; modelIdentityMatched: boolean; exactCommercialNameMatched: boolean; sourceTier: 'T0' | 'T1' | 'T2';
  accepted: boolean; blockers: string[]; warnings: string[];
}

export function resolveBatch2Seed(fam: Batch2Family, obs: SeedObservation & { deviceName: string }, expectedNetwork: NetworkGeneration = '5G'): OfficialSamsungSeedCandidate {
  // base identity/role/host/http from the R1 resolver (name + officially-present code, not filename-only)
  const base = resolveSeed({ commercialName: fam.commercialName, slug: fam.slug, baseStem: fam.fiveGStem }, obs);
  const observedCode = base.fullSku ?? obs.jsonLdSku ?? obs.visibleModelCode ?? null;
  const network = networkGenerationOf(base.deviceName ?? fam.commercialName, observedCode, fam);

  // official identity, Arabic-robust: the page's OWN canonical slug (e.g. "galaxy-a26-5g") is official structured
  // evidence of the commercial identity — the Egypt page's brand word is "سامسونج", not the English "Galaxy", so the
  // R1 English name gate under-matches. We accept the name when the exact family slug is in the canonical/final URL AND
  // the 5G base code is officially present (visible text + canonical, never filename-only).
  const codePresent = !base.blockers.includes('model_code_not_officially_present') && !base.blockers.includes('sku_inferred_from_filename_only');
  const idText = [obs.title, obs.ogTitle, obs.jsonLdName ?? '', obs.canonicalUrl ?? '', obs.finalUrl].join(' ').toLowerCase();
  const slugMatched = idText.includes(fam.slug.toLowerCase());
  const nameOk = base.modelIdentityMatched || (slugMatched && codePresent);

  const blockers = base.blockers.filter((b) => !(b === 'commercial_name_not_present' && nameOk));
  const warnings = [...base.warnings];
  // 4G/5G separation gate
  if (network === '4G') blockers.push('4g_variant');
  else if (network !== expectedNetwork) blockers.push('wrong_network_generation');

  const nameHay = [obs.title, obs.ogTitle, obs.jsonLdName ?? ''].join(' ').toLowerCase();
  const exactCommercialNameMatched = nameHay.includes(fam.commercialName.toLowerCase()) || slugMatched;
  const simSuffix = (observedCode ?? '').toUpperCase().match(/SM-[A-Z]\d{3}[A-Z]([A-Z0-9]{2,})/)?.[1] ?? null;

  const accepted = base.officialSamsung && nameOk && codePresent && network === expectedNetwork && blockers.length === 0;
  return {
    seedId: 'seed2_' + base.seedId.replace(/^seed_/, ''), deviceName: obs.deviceName, requestedUrl: obs.requestedUrl,
    finalUrl: base.finalUrl, canonicalUrl: base.canonicalUrl, hostname: base.hostname, region: obs.region, pageRole: base.pageRole,
    commercialName: base.deviceName, baseModelCode: base.baseModelCode ?? baseModelCodeOf(observedCode ?? ''), fullSku: observedCode,
    networkGeneration: network, simSuffix, httpStatus: obs.httpStatus, renderable: obs.renderable, officialSamsung: base.officialSamsung,
    modelIdentityMatched: base.modelIdentityMatched, exactCommercialNameMatched, sourceTier: 'T0', accepted, blockers, warnings,
  };
}

export function isSamsungSeedHost(url: string): boolean { return isSamsungHost(url); }

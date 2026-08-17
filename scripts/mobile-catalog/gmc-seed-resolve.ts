// GMC-2A-R1 — official Samsung seed RESOLUTION (PURE, no network here). Given live-observed evidence for a candidate
// URL (http status, final/canonical URL, JSON-LD Product fields, visible name/model-code), it decides whether the
// candidate is an accepted official seed under the R1 acceptance contract. It resolves NO specs and mutates nothing.
// Identity requires BOTH the commercial name AND a base model-code / SKU that is officially present on the page —
// a model code that appears ONLY in the URL filename is NOT sufficient evidence (accepted=false, blocker recorded).

import crypto from 'node:crypto';

const sha = (s: string): string => crypto.createHash('sha256').update(String(s ?? ''), 'utf8').digest('hex');

export const SAMSUNG_HOST = /(^|\.)samsung\.com$/i;
export function hostOf(url: string): string { try { return new URL(url).host; } catch { return ''; } }
export function isSamsungHost(url: string): boolean { return SAMSUNG_HOST.test(hostOf(url)); }

export type PageRole = 'specifications_page' | 'product_page' | 'buy_page' | 'support_page' | 'category_page' | 'compare_page' | 'accessory_page' | 'unknown';
export function classifyPageRole(url: string): PageRole {
  const u = String(url ?? '').toLowerCase();
  if (/\/support\/model\//.test(u)) return 'support_page';
  if (/\/compare\b/.test(u)) return 'compare_page';
  if (/\/buy\/?($|[?#])/.test(u)) return 'buy_page';
  if (/\/(spec|specifications)\/?($|[?#])/.test(u)) return 'specifications_page';
  if (/accessor|[/-](cover|case|charger|strap|buds)-/.test(u)) return 'accessory_page';
  // a product page = a concrete SKU/variant leaf under smartphones (slug + suffix, ends in a model-code token)
  if (/\/smartphones\/.*sm-[a-z]\d{3}[a-z0-9]+\/?$/.test(u)) return 'product_page';
  if (/\/smartphones\/galaxy-a\/?$|\/galaxy-a\/?$/.test(u)) return 'category_page';
  return 'unknown';
}

// the base model code stem (region-agnostic), e.g. SM-A566BZKWMEA -> SM-A566B ; SM-A166ELGIMEA -> SM-A166E
export function baseModelCodeOf(sku: string): string | null {
  const m = String(sku ?? '').toUpperCase().match(/\b(SM-[A-Z]\d{3}[A-Z])/);
  return m ? m[1] : null;
}

export interface OfficialSeedCandidate {
  seedId: string; deviceName: string | null; baseModelCode: string | null; fullSku: string | null;
  requestedUrl: string; finalUrl: string; canonicalUrl: string | null; hostname: string; region: string;
  pageRole: PageRole; httpStatus: number | null; renderable: boolean; modelIdentityMatched: boolean;
  officialSamsung: boolean; sourceTier: 'T0' | 'T1' | 'T2'; accepted: boolean; blockers: string[]; warnings: string[];
}

export interface SeedFamily { commercialName: string; slug: string; baseStem: string }   // baseStem e.g. 'sm-a566'
export interface SeedObservation {
  requestedUrl: string; finalUrl: string; canonicalUrl: string | null; httpStatus: number | null; renderable: boolean;
  region: string; title: string; ogTitle: string; jsonLdName: string | null; jsonLdSku: string | null;
  jsonLdMpn: string | null; jsonLdModel: string | null; visibleModelCode: string | null; visibleName: boolean;
}

function nameMatches(fam: SeedFamily, obs: SeedObservation): boolean {
  const hay = [obs.title, obs.ogTitle, obs.jsonLdName ?? ''].join(' ').toLowerCase();
  // require the model number token (e.g. "a56") AND the "galaxy" brand token to co-occur
  const num = fam.slug.match(/a\d+/)?.[0] ?? fam.commercialName.match(/a\d+/i)?.[0]?.toLowerCase() ?? '';
  return num.length > 0 && hay.includes('galaxy') && hay.includes(num);
}

// the model code / SKU must appear in OFFICIAL evidence that is NOT merely the URL filename: JSON-LD, canonical, or
// visible page text. (The requested/final URL slug alone does not count — that would be "inferred from filename".)
function codeEvidence(fam: SeedFamily, obs: SeedObservation): { matched: boolean; sku: string | null; sources: string[] } {
  const stem = fam.baseStem.toLowerCase();
  const sources: string[] = [];
  let sku: string | null = null;
  const consider = (label: string, val: string | null) => {
    if (!val) return; const v = val.toLowerCase();
    if (v.includes(stem)) { sources.push(label); const b = baseModelCodeOf(val) ? val.toUpperCase().match(/\bSM-[A-Z]\d{3}[A-Z][A-Z0-9]*/)?.[0] ?? null : null; if (b && (!sku || b.length > sku.length)) sku = b; }
  };
  consider('json_ld_sku', obs.jsonLdSku);
  consider('json_ld_mpn', obs.jsonLdMpn);
  consider('json_ld_model', obs.jsonLdModel);
  consider('canonical', obs.canonicalUrl);
  consider('visible_text', obs.visibleModelCode);
  return { matched: sources.length > 0, sku, sources };
}

export function resolveSeed(fam: SeedFamily, obs: SeedObservation): OfficialSeedCandidate {
  const finalUrl = obs.finalUrl || obs.requestedUrl;
  const hostname = hostOf(finalUrl);
  const officialSamsung = isSamsungHost(finalUrl);
  const pageRole = classifyPageRole(finalUrl);
  const blockers: string[] = [];
  const warnings: string[] = [];

  if (!officialSamsung) blockers.push('host_not_samsung');
  if (obs.httpStatus == null || obs.httpStatus < 200 || obs.httpStatus >= 400) blockers.push(`http_${obs.httpStatus ?? 'none'}`);
  if (pageRole === 'category_page') blockers.push('category_only_no_identity');
  if (pageRole === 'compare_page') blockers.push('unspecified_compare_page');
  if (pageRole === 'accessory_page') blockers.push('accessory_page');
  if (pageRole === 'unknown') warnings.push('page_role_unknown');

  const nameOk = nameMatches(fam, obs) || obs.visibleName;
  const code = codeEvidence(fam, obs);
  if (!nameOk) blockers.push('commercial_name_not_present');
  if (!code.matched) blockers.push('model_code_not_officially_present');
  // guard against SKU inferred from filename only: if the code appears in the URL but in none of the official sources
  const urlHasStem = finalUrl.toLowerCase().includes(fam.baseStem.toLowerCase());
  if (urlHasStem && !code.matched) blockers.push('sku_inferred_from_filename_only');

  const modelIdentityMatched = nameOk && code.matched;
  const fullSku = code.sku ?? (obs.jsonLdSku ?? null);
  const baseModelCode = baseModelCodeOf(fullSku ?? '') ?? baseModelCodeOf(code.sku ?? '') ?? null;

  const accepted = blockers.length === 0 && modelIdentityMatched && (pageRole === 'specifications_page' || pageRole === 'product_page' || pageRole === 'buy_page' || pageRole === 'support_page');
  if (!accepted && blockers.length === 0) blockers.push('page_role_not_acceptable');

  const seedId = 'seed_' + sha([hostname, obs.canonicalUrl || finalUrl, baseModelCode ?? '', pageRole].join('|')).slice(0, 16);
  return {
    seedId, deviceName: nameOk ? fam.commercialName : (obs.jsonLdName ?? null), baseModelCode, fullSku,
    requestedUrl: obs.requestedUrl, finalUrl, canonicalUrl: obs.canonicalUrl, hostname, region: obs.region,
    pageRole, httpStatus: obs.httpStatus, renderable: obs.renderable, modelIdentityMatched, officialSamsung,
    sourceTier: 'T0', accepted, blockers, warnings: [...warnings, ...code.sources.map((s) => `code_source:${s}`)],
  };
}

// collapse duplicates by canonical (or final) URL — keep the first (best-ranked) occurrence.
export function dedupeSeeds(seeds: OfficialSeedCandidate[]): OfficialSeedCandidate[] {
  const seen = new Set<string>(); const out: OfficialSeedCandidate[] = [];
  for (const s of seeds) { const k = (s.canonicalUrl || s.finalUrl).toLowerCase(); if (seen.has(k)) continue; seen.add(k); out.push(s); }
  return out;
}

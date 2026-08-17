// GMC-2C-R1 — LIVE Batch 3 seed verifier (A35 5G + A25 5G ONLY; A15 is BLOCKED and never fetched). Renders a CLOSED,
// search-discovered candidate list of samsung.com URLs (never guessed), captures IDENTITY evidence only, resolves the
// per-device seed contract, enforces the A15 exclusion on the active scope, and writes the seed-resolution manifest.
// Extracts no specs, writes no Dev DB. Host-allowlisted, bounded loads, no bypass.
//   node scripts/run-tsx.mjs scripts/mobile-catalog/gmc-run-batch3-seed-resolve.ts --live

import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { isSamsungHost } from './gmc-seed-resolve.js';
import { resolveBatch3Seed, buildSeedResolutionContract, BATCH3_ID, type Batch3Target, type Batch3SeedCandidate } from './gmc-batch3-seed.js';
import { assertNoA15InActiveScope, A15_BLOCKED_REASON, A15_BLOCKED_STATE } from './gmc-a15-guard.js';

const OUT = 'data/mobile-catalog-research/batch-03/samsung-galaxy-a-batch-03-seed-resolution';
const MAX_TOTAL_LOADS = 12;

// Region decision: Samsung EGYPT has DISCONTINUED the A35/A25 5G product pages (every Egypt product URL 302s to the
// generic /all-smartphones/ listing — correctly rejected). Per the regional priority (Egypt -> Levant) and the region
// policy (no silent region-mixing), both models are resolved CONSISTENTLY in Levant (product + support both Levant).
const A35: Batch3Target = { key: 'galaxy-a35-5g', commercialName: 'Galaxy A35 5G', slug: 'galaxy-a35-5g', fiveGStem: 'sm-a356', expectedModelFamily: 'SM-A356', acceptedRegion: 'Levant' };
const A25: Batch3Target = { key: 'galaxy-a25-5g', commercialName: 'Galaxy A25 5G', slug: 'galaxy-a25-5g', fiveGStem: 'sm-a256', expectedModelFamily: 'SM-A256', acceptedRegion: 'Levant' };
const CANDIDATES: Array<{ target: Batch3Target; region: string; url: string }> = [
  { target: A35, region: 'Levant', url: 'https://www.samsung.com/levant/smartphones/galaxy-a/galaxy-a35-5g-awesome-lemon-256gb-sm-a356ezyvmea/' },
  { target: A35, region: 'Levant', url: 'https://www.samsung.com/levant/support/model/SM-A356EZYVMEA/' },
  { target: A25, region: 'Levant', url: 'https://www.samsung.com/levant/smartphones/galaxy-a/galaxy-a25-5g-blue-black-256gb-sm-a256ezkhmea/' },
  { target: A25, region: 'Levant', url: 'https://www.samsung.com/levant/support/model/SM-A256EZKHMEA/' },
];

async function live(): Promise<void> {
  const require = createRequire(import.meta.url);
  const puppeteer = require('puppeteer');
  let loads = 0;
  const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const observe = async (url: string, region: string, deviceName: string) => {
    if (!isSamsungHost(url)) throw new Error('host_not_allowed');
    const page = await browser.newPage();
    await page.setUserAgent('Mozilla/5.0 DAMAN-catalog-research (bounded; respects robots)');
    const resp = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 40000 }); loads++;
    const httpStatus = resp ? resp.status() : null; const finalUrl = page.url();
    if (!isSamsungHost(finalUrl)) { await page.close(); return { requestedUrl: url, finalUrl, canonicalUrl: null, httpStatus, renderable: false, region, deviceName, title: '', ogTitle: '', jsonLdName: null, jsonLdSku: null, jsonLdMpn: null, jsonLdModel: null, visibleModelCode: null, visibleName: false }; }
    await new Promise((r) => setTimeout(r, 3500));
    const obs = await page.evaluate(() => {
      const canonical = (document.querySelector('link[rel="canonical"]') as HTMLLinkElement | null)?.href ?? null;
      const ogTitle = (document.querySelector('meta[property="og:title"]') as HTMLMetaElement | null)?.content ?? '';
      let name: string | null = null, sku: string | null = null, mpn: string | null = null, model: string | null = null;
      document.querySelectorAll('script[type="application/ld+json"]').forEach((s) => { try { const walk = (o: unknown) => { if (!o || typeof o !== 'object') return; const r = o as Record<string, unknown>; const t = r['@type']; if (t === 'Product' || (Array.isArray(t) && t.includes('Product'))) { if (!name && typeof r.name === 'string') name = r.name; if (!sku && typeof r.sku === 'string') sku = r.sku; if (!mpn && typeof r.mpn === 'string') mpn = r.mpn; if (!model && typeof r.model === 'string') model = r.model; } for (const v of Object.values(r)) { if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v === 'object') walk(v); } }; walk(JSON.parse(s.textContent || 'null')); } catch { /* ignore */ } });
      const body = (document.body?.innerText || '');
      const codeMatch = /\bSM-[A-Z]\d{3}[A-Z][A-Z0-9]*/i.exec(body.toUpperCase());
      return { canonical, title: document.title || '', ogTitle, jsonLdName: name, jsonLdSku: sku, jsonLdMpn: mpn, jsonLdModel: model, visibleModelCode: codeMatch ? codeMatch[0] : null };
    });
    await page.close();
    return { requestedUrl: url, finalUrl, canonicalUrl: obs.canonical, httpStatus, renderable: false, region, deviceName, title: obs.title, ogTitle: obs.ogTitle, jsonLdName: obs.jsonLdName, jsonLdSku: obs.jsonLdSku, jsonLdMpn: obs.jsonLdMpn, jsonLdModel: obs.jsonLdModel, visibleModelCode: obs.visibleModelCode, visibleName: (obs.title + obs.ogTitle).toLowerCase().includes('galaxy') };
  };

  const results: Batch3SeedCandidate[] = [];
  try {
    for (const c of CANDIDATES) {
      if (loads >= MAX_TOTAL_LOADS) break;
      try { const obs = await observe(c.url, c.region, c.target.commercialName); const seed = resolveBatch3Seed(c.target, obs); results.push(seed);
        console.log(`[${seed.accepted ? 'ACCEPT' : 'REJECT'}] ${seed.key} ${seed.pageRole} net=${seed.networkGeneration} code=${seed.baseModelCode ?? '-'} sku=${seed.fullSku ?? '-'} a15=${seed.a15Contaminated}${seed.blockers.length ? ' blockers=' + seed.blockers.join(',') : ''}`);
      } catch (e) { console.log(`[ERROR] ${c.url} -> ${(e as Error).message}`); }
      await new Promise((r) => setTimeout(r, 1200));
    }
  } finally { await browser.close(); }

  const contracts: Record<string, ReturnType<typeof buildSeedResolutionContract>> = {};
  for (const target of [A35, A25]) {
    const mine = results.filter((s) => s.key === target.key);
    contracts[target.key] = buildSeedResolutionContract(target, mine.filter((s) => s.accepted), mine.filter((s) => !s.accepted));
  }
  const activeScope = { batchId: BATCH3_ID, activeSeeds: Object.values(contracts).map((c) => ({ deviceKey: c.deviceKey, family: c.expectedModelFamily, region: c.acceptedRegions[0], status: c.resolutionStatus })), acceptedProductUrls: Object.values(contracts).flatMap((c) => c.productUrlCandidates), acceptedSupportUrls: Object.values(contracts).flatMap((c) => c.supportUrlCandidates), extractionTargets: Object.values(contracts).filter((c) => c.readyForExtraction).map((c) => c.deviceKey), readyForExtraction: Object.values(contracts).filter((c) => c.readyForExtraction).map((c) => c.deviceKey) };
  const a15Check = assertNoA15InActiveScope(activeScope);   // MUST be clean
  const blockedScope = { device: 'Galaxy A15 5G', reason: A15_BLOCKED_REASON, state: A15_BLOCKED_STATE, note: 'A15 is out of active scope; requires a dedicated closed identity-resolution round separating SM-A156 (5G) from SM-A155 (4G).' };

  const batchReadiness = Object.values(contracts).every((c) => c.readyForExtraction) ? 'READY_FOR_GMC2C_R2_ALL_ACTIVE_SEEDS' : Object.values(contracts).some((c) => c.readyForExtraction) ? 'PARTIALLY_READY_FOR_GMC2C_R2' : 'BLOCKED_FOR_GMC2C_R2';

  mkdirSync(OUT, { recursive: true });
  const files: Record<string, unknown> = {
    'active-scope.json': { ...activeScope, a15GuardClean: a15Check.clean, a15Violations: a15Check.violations },
    'blocked-scope.json': blockedScope,
    'a35-5g-seed-resolution.json': contracts['galaxy-a35-5g'],
    'a25-5g-seed-resolution.json': contracts['galaxy-a25-5g'],
    'identity-conflicts.json': { conflicts: results.filter((s) => !s.accepted).map((s) => ({ key: s.key, url: s.finalUrl, blockers: s.blockers, observedCode: s.baseModelCode, network: s.networkGeneration })) },
    'region-decisions.json': Object.fromEntries(Object.values(contracts).map((c) => [c.deviceKey, { acceptedRegions: c.acceptedRegions, warnings: c.warnings.filter((w) => w.startsWith('region')) }])),
    'source-policy-report.json': { allowlist: ['www.samsung.com'], rejected_source_types: ['retailer', 'marketplace', 'blog', 'gsmarena', 'search_snippet', 'cached_third_party', 'user_generated'], allAcceptedAreSamsung: results.filter((s) => s.accepted).every((s) => s.officialSamsung) },
    'seed-manifest.json': { batchId: BATCH3_ID, devices: Object.values(contracts), blocked: blockedScope, batchReadiness },
    'extraction-readiness.json': { perDevice: Object.fromEntries(Object.values(contracts).map((c) => [c.deviceKey, c.readyForExtraction ? 'READY_FOR_GMC2C_R2' : `BLOCKED_${c.resolutionStatus.toUpperCase()}`])), a15: A15_BLOCKED_STATE, batchReadiness },
  };
  for (const [name, content] of Object.entries(files)) writeFileSync(`${OUT}/${name}`, JSON.stringify(content, null, 2) + '\n');
  writeFileSync(`${OUT}/README.md`, `# GMC-2C-R1 Batch 3 Seed Resolution\n\nActive: A35 5G, A25 5G. Blocked: A15 5G (${A15_BLOCKED_REASON}).\nA15 guard clean: ${a15Check.clean}. Batch readiness: ${batchReadiness}.\nIdentity only — no specs, no Dev DB. Outputs are gitignored.\n`);

  console.log('\n=== GMC-2C-R1 SEED RESOLUTION ===');
  console.log('page loads:', loads, '| accepted:', results.filter((s) => s.accepted).length, '| a15GuardClean:', a15Check.clean);
  for (const c of Object.values(contracts)) console.log(' ', c.deviceKey, '→', c.resolutionStatus, `family=${c.acceptedModelCodes.join(',')} region=${c.acceptedRegions.join(',')} ready=${c.readyForExtraction}`);
  console.log('batch readiness:', batchReadiness, '| output (gitignored):', OUT);
}

if (process.argv.includes('--live')) live().catch((e) => console.log('RUN_ERROR', (e as Error).message));
else console.log('GMC-2C-R1 seed verifier. Pass --live.');

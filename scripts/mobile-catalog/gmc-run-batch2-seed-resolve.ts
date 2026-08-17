// GMC-2B-R1 — LIVE Batch 2 seed verifier (A26 5G + A06 5G). Renders a CLOSED, search-discovered candidate list of
// samsung.com URLs (never guessed) and captures IDENTITY evidence only — canonical, JSON-LD Product, visible model
// code, network generation. Proves 4G/5G separation by including the A06 4G page as an expected REJECTION. Extracts
// no specs, writes no Dev DB; outputs the seed candidates + preview. Host-allowlisted, bounded loads, no bypass.
//   node scripts/run-tsx.mjs scripts/mobile-catalog/gmc-run-batch2-seed-resolve.ts --live

import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { isSamsungHost } from './gmc-seed-resolve.js';
import { resolveBatch2Seed, type Batch2Family, type OfficialSamsungSeedCandidate } from './gmc-batch2-seed.js';

const OUT = 'data/mobile-catalog-research/batch-02/gmc2b-seed-resolution';
const MAX_TOTAL_LOADS = 18;

const A26: Batch2Family = { commercialName: 'Galaxy A26 5G', slug: 'galaxy-a26-5g', fiveGStem: 'sm-a266', fourGStem: 'sm-a265' };
const A06: Batch2Family = { commercialName: 'Galaxy A06 5G', slug: 'galaxy-a06-5g', fiveGStem: 'sm-a066', fourGStem: 'sm-a065' };

// closed candidate list — every URL was returned by a samsung.com-restricted search, not guessed. The A06 4G page is
// included ON PURPOSE to prove the 5G gate rejects it.
const CANDIDATES: Array<{ key: string; fam: Batch2Family; region: string; url: string; expectReject?: boolean }> = [
  { key: 'galaxy-a26-5g', fam: A26, region: 'Egypt', url: 'https://www.samsung.com/eg/smartphones/galaxy-a/galaxy-a26-5g-black-256gb-sm-a266bzkjmea/' },
  { key: 'galaxy-a26-5g', fam: A26, region: 'Egypt', url: 'https://www.samsung.com/eg/support/model/SM-A266BZIJMEA/' },
  { key: 'galaxy-a06-5g', fam: A06, region: 'Levant', url: 'https://www.samsung.com/levant/smartphones/galaxy-a/galaxy-a06-5g-light-green-128gb-sm-a066elgvmea/' },
  { key: 'galaxy-a06-5g', fam: A06, region: 'Levant', url: 'https://www.samsung.com/levant/support/model/SM-A066EZAVMEA/' },
  { key: 'galaxy-a06-5g', fam: A06, region: 'Levant', url: 'https://www.samsung.com/levant/smartphones/galaxy-a/galaxy-a06-black-128gb-sm-a065fzkgmea/', expectReject: true },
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
    const resp = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 40000 });
    loads++;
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
      return { canonical, title: document.title || '', ogTitle, jsonLdName: name, jsonLdSku: sku, jsonLdMpn: mpn, jsonLdModel: model, visibleModelCode: codeMatch ? codeMatch[0] : null, has5g: /\b5g\b/i.test(document.title + ' ' + ogTitle + ' ' + (name || '')) };
    });
    await page.close();
    return { requestedUrl: url, finalUrl, canonicalUrl: obs.canonical, httpStatus, renderable: false, region, deviceName, title: obs.title, ogTitle: obs.ogTitle, jsonLdName: obs.jsonLdName, jsonLdSku: obs.jsonLdSku, jsonLdMpn: obs.jsonLdMpn, jsonLdModel: obs.jsonLdModel, visibleModelCode: obs.visibleModelCode, visibleName: (obs.title + obs.ogTitle).toLowerCase().includes('galaxy') };
  };

  const results: Array<OfficialSamsungSeedCandidate & { key: string; expectReject: boolean }> = [];
  try {
    for (const c of CANDIDATES) {
      if (loads >= MAX_TOTAL_LOADS) break;
      try {
        const obs = await observe(c.url, c.region, c.fam.commercialName);
        const seed = resolveBatch2Seed(c.fam, obs);
        results.push({ ...seed, key: c.key, expectReject: !!c.expectReject });
        const tag = seed.accepted ? 'ACCEPT' : 'REJECT';
        console.log(`[${tag}${c.expectReject ? '*' : ''}] ${c.key} ${seed.pageRole} net=${seed.networkGeneration} code=${seed.baseModelCode ?? '-'} sku=${seed.fullSku ?? '-'}${seed.blockers.length ? ' blockers=' + seed.blockers.join(',') : ''}`);
      } catch (e) { console.log(`[ERROR] ${c.url} -> ${(e as Error).message}`); }
      await new Promise((r) => setTimeout(r, 1200));
    }
  } finally { await browser.close(); }

  // preview: accepted product + support per device
  const preview: Record<string, unknown> = {};
  for (const key of ['galaxy-a26-5g', 'galaxy-a06-5g']) {
    const mine = results.filter((s) => s.key === key && s.accepted);
    const product = mine.find((s) => s.pageRole === 'product_page' || s.pageRole === 'specifications_page');
    const support = mine.find((s) => s.pageRole === 'support_page');
    const readinessState = product && support ? 'fully_seeded' : product ? 'product_seed_only' : support ? 'support_identity_only' : 'unresolved';
    preview[key] = {
      target: key, region: mine[0]?.region ?? null, baseModelCode: product?.baseModelCode ?? support?.baseModelCode ?? null,
      networkGeneration: product?.networkGeneration ?? support?.networkGeneration ?? null,
      product: product ? { url: product.canonicalUrl ?? product.finalUrl, fullSku: product.fullSku, pageRole: product.pageRole, httpStatus: product.httpStatus } : null,
      support: support ? { url: support.canonicalUrl ?? support.finalUrl, fullSku: support.fullSku, pageRole: support.pageRole, httpStatus: support.httpStatus } : null,
      rejected: results.filter((s) => s.key === key && !s.accepted).map((s) => ({ url: s.finalUrl, blockers: s.blockers, net: s.networkGeneration })),
      readinessState,
    };
  }

  mkdirSync(OUT, { recursive: true });
  writeFileSync(`${OUT}/seed_candidates.json`, JSON.stringify(results, null, 2) + '\n');
  writeFileSync(`${OUT}/gmc-batch2-seeds.preview.json`, JSON.stringify(preview, null, 2) + '\n');
  console.log('\n=== GMC-2B-R1 SEED RESOLUTION ===');
  console.log('page loads:', loads, '| candidates:', results.length, '| accepted:', results.filter((s) => s.accepted).length);
  for (const key of Object.keys(preview)) console.log(' ', key, '→', (preview[key] as { readinessState: string }).readinessState);
  console.log('output (gitignored):', OUT);
}

if (process.argv.includes('--live')) live().catch((e) => console.log('RUN_ERROR', (e as Error).message));
else console.log('GMC-2B-R1 seed verifier. Pass --live.');

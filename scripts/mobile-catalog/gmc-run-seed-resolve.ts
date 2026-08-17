// GMC-2A-R1 — LIVE official seed verifier. Renders a CLOSED, search-discovered candidate list of samsung.com URLs
// (never a guessed URL) and captures IDENTITY evidence only — canonical, JSON-LD Product {sku,mpn,model,name}, page
// title/og, and any visible official model code. It resolves NO specifications and writes NO dataset: the only outputs
// are the seed-candidate records + a preview config. Host-allowlisted, bounded loads, no login/CAPTCHA/proxy/cart.
//   node scripts/run-tsx.mjs scripts/mobile-catalog/gmc-run-seed-resolve.ts --live

import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolveSeed, dedupeSeeds, isSamsungHost, type SeedFamily, type OfficialSeedCandidate } from './gmc-seed-resolve.js';

const OUT = 'data/mobile-catalog-research/batch-01/gmc2a-seed-resolution';
const MAX_TOTAL_LOADS = 20;

const FAMILIES: Record<string, SeedFamily> = {
  'galaxy-a56-5g': { commercialName: 'Galaxy A56 5G', slug: 'galaxy-a56-5g', baseStem: 'sm-a566' },
  'galaxy-a36-5g': { commercialName: 'Galaxy A36 5G', slug: 'galaxy-a36-5g', baseStem: 'sm-a366' },
  'galaxy-a16-5g': { commercialName: 'Galaxy A16 5G', slug: 'galaxy-a16-5g', baseStem: 'sm-a166' },
};
// closed candidate list — every URL below was returned by a samsung.com-restricted search, not guessed.
const CANDIDATES: Array<{ key: string; region: string; url: string }> = [
  { key: 'galaxy-a56-5g', region: 'Egypt', url: 'https://www.samsung.com/eg/smartphones/galaxy-a/galaxy-a56-5g-awesome-graphite-256gb-sm-a566bzkwmea/' },
  { key: 'galaxy-a56-5g', region: 'Egypt', url: 'https://www.samsung.com/eg/support/model/SM-A566BZKVMEA/' },
  { key: 'galaxy-a36-5g', region: 'Egypt', url: 'https://www.samsung.com/eg/smartphones/galaxy-a/galaxy-a36-5g-awesome-lime-128gb-sm-a366blgpmea/' },
  { key: 'galaxy-a36-5g', region: 'Egypt', url: 'https://www.samsung.com/eg/support/model/SM-A366BLVPMEA/' },
  { key: 'galaxy-a16-5g', region: 'Levant', url: 'https://www.samsung.com/levant/smartphones/galaxy-a/galaxy-a16-5g-light-green-256gb-sm-a166elgimea/' },
  { key: 'galaxy-a16-5g', region: 'Levant', url: 'https://www.samsung.com/levant/support/model/SM-A166ELGIMEA/' },
];

async function live(): Promise<void> {
  const require = createRequire(import.meta.url);
  const puppeteer = require('puppeteer');
  let loads = 0;
  const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const observe = async (url: string, region: string, stem: string) => {
    if (!isSamsungHost(url)) throw new Error('host_not_allowed');
    const page = await browser.newPage();
    await page.setUserAgent('Mozilla/5.0 DAMAN-catalog-research (bounded; respects robots)');
    const resp = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 22000 });
    loads++;
    const httpStatus = resp ? resp.status() : null;
    const finalUrl = page.url();
    if (!isSamsungHost(finalUrl)) { await page.close(); return { requestedUrl: url, finalUrl, canonicalUrl: null, httpStatus, renderable: false, region, title: '', ogTitle: '', jsonLdName: null, jsonLdSku: null, jsonLdMpn: null, jsonLdModel: null, visibleModelCode: null, visibleName: false, _redirected: true }; }
    await new Promise((r) => setTimeout(r, 3500));
    const obs = await page.evaluate((stemArg: string) => {
      const canonical = (document.querySelector('link[rel="canonical"]') as HTMLLinkElement | null)?.href ?? null;
      const ogTitle = (document.querySelector('meta[property="og:title"]') as HTMLMetaElement | null)?.content ?? '';
      let jsonLdName: string | null = null, jsonLdSku: string | null = null, jsonLdMpn: string | null = null, jsonLdModel: string | null = null;
      document.querySelectorAll('script[type="application/ld+json"]').forEach((s) => {
        try {
          const walk = (o: unknown) => {
            if (!o || typeof o !== 'object') return;
            const rec = o as Record<string, unknown>;
            const t = rec['@type'];
            if ((t === 'Product' || (Array.isArray(t) && t.includes('Product'))) ) {
              if (!jsonLdName && typeof rec.name === 'string') jsonLdName = rec.name;
              if (!jsonLdSku && typeof rec.sku === 'string') jsonLdSku = rec.sku;
              if (!jsonLdMpn && typeof rec.mpn === 'string') jsonLdMpn = rec.mpn;
              if (!jsonLdModel && typeof rec.model === 'string') jsonLdModel = rec.model;
            }
            for (const v of Object.values(rec)) { if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v === 'object') walk(v); }
          };
          walk(JSON.parse(s.textContent || 'null'));
        } catch { /* ignore malformed ld+json */ }
      });
      const bodyText = (document.body?.innerText || '');
      const codeMatch = new RegExp(`\\bSM-[A-Z]\\d{3}[A-Z][A-Z0-9]*`, 'i').exec(bodyText.toUpperCase());
      const visibleModelCode = codeMatch ? codeMatch[0] : null;
      const renderable = !!document.querySelector('[class*="spec" i]');
      return { canonical, title: document.title || '', ogTitle, jsonLdName, jsonLdSku, jsonLdMpn, jsonLdModel, visibleModelCode, renderable, hasStemInBody: bodyText.toLowerCase().includes(stemArg) };
    }, stem);
    await page.close();
    return { requestedUrl: url, finalUrl, canonicalUrl: obs.canonical, httpStatus, renderable: obs.renderable, region, title: obs.title, ogTitle: obs.ogTitle, jsonLdName: obs.jsonLdName, jsonLdSku: obs.jsonLdSku, jsonLdMpn: obs.jsonLdMpn, jsonLdModel: obs.jsonLdModel, visibleModelCode: obs.visibleModelCode, visibleName: obs.hasStemInBody, _redirected: false };
  };

  const results: OfficialSeedCandidate[] = [];
  try {
    for (const c of CANDIDATES) {
      if (loads >= MAX_TOTAL_LOADS) { break; }
      const fam = FAMILIES[c.key];
      try {
        const obs = await observe(c.url, c.region, fam.baseStem);
        const seed = resolveSeed(fam, obs);
        results.push(seed);
        console.log(`[${seed.accepted ? 'ACCEPT' : 'REJECT'}] ${c.key} ${seed.pageRole} http=${seed.httpStatus} code=${seed.baseModelCode ?? '-'} sku=${seed.fullSku ?? '-'}${seed.blockers.length ? ' blockers=' + seed.blockers.join(',') : ''}`);
      } catch (e) { console.log(`[ERROR] ${c.url} -> ${(e as Error).message}`); }
      await new Promise((r) => setTimeout(r, 1200));
    }
  } finally { await browser.close(); }

  const deduped = dedupeSeeds(results);
  // build the preview (accepted seeds only), grouped per family — NEVER written into gmc-batch1-config.ts here.
  const preview: Record<string, { region: string; baseModelCode: string | null; product: string | null; support: string | null; accepted: string[] }> = {};
  for (const key of Object.keys(FAMILIES)) {
    const mine = deduped.filter((s) => s.accepted && (FAMILIES[key].baseStem && (s.baseModelCode || '').toLowerCase().startsWith(FAMILIES[key].baseStem)));
    const product = mine.find((s) => s.pageRole === 'specifications_page' || s.pageRole === 'product_page');
    const support = mine.find((s) => s.pageRole === 'support_page');
    preview[key] = { region: mine[0]?.region ?? '', baseModelCode: product?.baseModelCode ?? support?.baseModelCode ?? null, product: product?.canonicalUrl ?? product?.finalUrl ?? null, support: support?.canonicalUrl ?? support?.finalUrl ?? null, accepted: mine.map((s) => s.finalUrl) };
    if (!product && !support) (preview[key] as unknown as Record<string, unknown>).status = 'OFFICIAL_SEED_NOT_RESOLVED';
  }

  mkdirSync(OUT, { recursive: true });
  writeFileSync(`${OUT}/seed_candidates.json`, JSON.stringify(deduped, null, 2) + '\n');
  writeFileSync(`${OUT}/gmc-batch1-seeds.preview.json`, JSON.stringify(preview, null, 2) + '\n');
  console.log('\n=== SEED RESOLUTION SUMMARY ===');
  console.log('page loads:', loads, '| candidates:', results.length, '| deduped:', deduped.length, '| accepted:', deduped.filter((s) => s.accepted).length);
  for (const key of Object.keys(preview)) console.log(' ', key, '→', preview[key].product ? 'PRODUCT+' + (preview[key].support ? 'SUPPORT' : 'no-support') : 'OFFICIAL_SEED_NOT_RESOLVED', preview[key].baseModelCode ?? '');
  console.log('output (gitignored):', OUT);
}

if (process.argv.includes('--live')) live().catch((e) => console.log('RUN_ERROR', (e as Error).message));
else console.log('GMC-2A-R1 seed verifier. Pass --live.');

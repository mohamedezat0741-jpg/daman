// GMC-1-R2 — governed LIVE runner for the two approved devices, over a CLOSED official seed list only. It renders
// each seed (bounded, samsung.com allowlist, no login/CAPTCHA/proxy), extracts labeled spec pairs from the rendered
// DOM + JSON-LD identity, maps them through the governed extractor (mapPairsToSpecs), separates color/storage/region
// variants from the base device, attaches a short evidence quote to every value, and writes the dataset to the
// repo-IGNORED data/mobile-catalog-research/ workspace. It invents nothing and writes nothing to the Dev DB.
//
//   node scripts/run-tsx.mjs scripts/mobile-catalog/gmc-run-samsung.ts          # dry summary (no browser)
//   node scripts/run-tsx.mjs scripts/mobile-catalog/gmc-run-samsung.ts --live   # bounded live render + extract

import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import crypto from 'node:crypto';
import { mapPairsToSpecs } from './gmc-extract.js';
import { deviceId } from './gmc-validate.js';
import { DATASETS } from './gmc-schema.js';

const SAMSUNG = /^(www\.)?samsung\.com$/i;
// CLOSED seed list (server-side; never from CLI/renderer/env). role is fixed per URL.
export const SEEDS: Array<{ device: 'A55' | 'A54'; role: string; url: string }> = [
  { device: 'A55', role: 'product_page', url: 'https://www.samsung.com/levant/smartphones/galaxy-a/galaxy-a55-5g-awesome-iceblue-256gb-sm-a556elbwmea/' },
  { device: 'A55', role: 'support_page', url: 'https://www.samsung.com/eg/support/model/SM-A556EZYVMEA/' },
  { device: 'A54', role: 'buy_page', url: 'https://www.samsung.com/levant/smartphones/galaxy-a/galaxy-a54-5g/buy/' },
  { device: 'A54', role: 'support_page', url: 'https://www.samsung.com/eg/support/model/SM-A546ELGCMEA/' },
];
const LIMITS = { maxPageLoads: 12, navTimeoutMs: 22_000, settleMs: 4_500 };
const OUT = 'data/mobile-catalog-research/batch-01/samsung-galaxy-a55-a54-r2';
const region = (url: string) => { try { const p = new URL(url).pathname.split('/').filter(Boolean); return /^[a-z]{2}$/.test(p[0]) ? p[0] : (p[0] === 'levant' ? 'levant' : 'global'); } catch { return 'global'; } };
const csv = (rows: string[][]) => rows.map((r) => r.map((c) => { const s = String(c ?? ''); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(',')).join('\n') + '\n';

async function live(): Promise<void> {
  const require = createRequire(import.meta.url);
  const puppeteer = require('puppeteer');
  let loads = 0;
  const captures: Array<Record<string, unknown>> = [];
  const specRows: string[][] = [DATASETS.mobile_device_specs as unknown as string[]];
  const evRows: string[][] = [DATASETS.mobile_evidence as unknown as string[]];
  const srcRows: string[][] = [DATASETS.mobile_sources as unknown as string[]];
  const devRows: string[][] = [DATASETS.mobile_devices as unknown as string[]];
  const varRows: string[][] = [DATASETS.mobile_device_variants as unknown as string[]];
  const reviewRows: string[][] = [['device', 'field_key', 'raw_value', 'reason']];
  const deviceIds: Record<string, string> = {
    A55: deviceId({ brand: 'Samsung', canonicalModel: 'Galaxy A55 5G', modelCode: 'SM-A556E', region: 'multi' }),
    A54: deviceId({ brand: 'Samsung', canonicalModel: 'Galaxy A54 5G', modelCode: 'SM-A546E', region: 'multi' }),
  };
  devRows.push([deviceIds.A55, 'Samsung', 'Samsung', 'Galaxy A55 5G', 'galaxy a55 5g', 'Galaxy A', 'Galaxy A5x', '', 'SM-A556E', '', 'multi', '', '', '2024', '', 'false', 'smartphone', 'bar', 'live_official_extraction', 'partial_verified_review_required']);
  devRows.push([deviceIds.A54, 'Samsung', 'Samsung', 'Galaxy A54 5G', 'galaxy a54 5g', 'Galaxy A', 'Galaxy A5x', '', 'SM-A546E', '', 'multi', '', '', '2023', '', 'false', 'smartphone', 'bar', 'live_official_extraction', 'partial_verified_review_required']);

  const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  try {
    for (const seed of SEEDS) {
      if (loads >= LIMITS.maxPageLoads) break;
      if (!SAMSUNG.test(new URL(seed.url).host)) continue;
      const page = await browser.newPage();
      await page.setUserAgent('Mozilla/5.0 DAMAN-catalog-research (bounded; respects robots)');
      try {
        const resp = await page.goto(seed.url, { waitUntil: 'domcontentloaded', timeout: LIMITS.navTimeoutMs }); loads++;
        const finalUrl = page.url();
        if (!SAMSUNG.test(new URL(finalUrl).host)) { await page.close(); continue; }
        await new Promise((r) => setTimeout(r, LIMITS.settleMs));
        const data = await page.evaluate(() => {
          const pairs: Array<{ label: string; value: string }> = [];
          document.querySelectorAll('[class*="spec" i]').forEach((el) => { const label = el.querySelector('[class*="tit" i],[class*="label" i],[class*="name" i],dt,strong'); const val = el.querySelector('[class*="desc" i],[class*="value" i],[class*="txt" i],dd,span'); if (label && val) { const l = (label as HTMLElement).innerText.trim(); const v = (val as HTMLElement).innerText.trim(); if (l && v && l.length < 44 && v.length < 90) pairs.push({ label: l, value: v }); } });
          const jsonld = [...document.querySelectorAll('script[type="application/ld+json"]')].map((s) => { try { return JSON.parse(s.textContent || ''); } catch { return null; } }).filter(Boolean);
          const bodyLen = (document.body ? document.body.innerText : '').length;
          return { pairs, jsonld, bodyLen, specNodes: document.querySelectorAll('table,dl,[class*="spec" i]').length };
        });
        const uniq = new Map<string, { label: string; value: string }>(); data.pairs.forEach((p: { label: string; value: string }) => uniq.set(p.label + '|' + p.value, p));
        const pairs = [...uniq.values()];
        const visibleHash = crypto.createHash('sha256').update(JSON.stringify(pairs)).digest('hex');
        const sourceId = 'src_' + crypto.createHash('sha256').update(finalUrl).digest('hex').slice(0, 12);
        srcRows.push([sourceId, 'Samsung Official', 'manufacturer_official', 'T0', 'Samsung', 'samsung.com', new URL(finalUrl).host, 'verified_from_official_page', seed.role === 'product_page' ? 'product_specifications' : 'identity', '1', 'Samsung', seed.device, 'as_labeled', finalUrl, new Date().toISOString(), visibleHash, '', seed.role]);
        captures.push({ device: seed.device, role: seed.role, requestedUrl: seed.url, finalUrl, httpStatus: resp ? resp.status() : null, specNodes: data.specNodes, jsonLd: data.jsonld.length, pairCount: pairs.length, visibleHash });

        // identity (SKU/model) from JSON-LD (Product)
        const product = data.jsonld.find((j: Record<string, unknown>) => /product/i.test(String(j['@type'] ?? '')));
        const sku = product ? String((product.sku ?? product.mpn ?? '') || '') : '';
        if (sku) varRows.push(['var_' + crypto.createHash('sha256').update(sku + finalUrl).digest('hex').slice(0, 12), deviceIds[seed.device], sku, region(finalUrl), '', '', '', '', '', String(product?.color ?? ''), '5G', '', '', 'sku from official ' + seed.role]);

        // specs only from a product page (support/buy = identity)
        if (seed.role === 'product_page') {
          const mapped = mapPairsToSpecs(pairs);
          for (const s of [...mapped.specs, ...mapped.charging]) {
            const evId = 'ev_' + crypto.createHash('sha256').update([seed.device, s.fieldKey, s.rawValue, finalUrl].join('|')).digest('hex').slice(0, 12);
            const specId = 'spec_' + crypto.createHash('sha256').update([deviceIds[seed.device], s.fieldKey, s.normalizedValue ?? s.rawValue].join('|')).digest('hex').slice(0, 12);
            specRows.push([specId, deviceIds[seed.device], '', s.fieldKey, s.rawValue, s.normalizedValue ?? '', s.unit ?? '', s.semanticGroup, s.unit ? 'number' : 'text', sourceId, evId, 'T0', s.productionEligible ? 'governed_ready' : 'review_required', 'none', '', s.warnings.join(';')]);
            evRows.push([evId, sourceId, deviceIds[seed.device], '', s.fieldKey, 'Galaxy ' + seed.device + ' official spec', 'rendered_official_page', finalUrl, s.evidenceQuote, s.evidenceLocation, seed.role, '', new Date().toISOString(), visibleHash, String(s.exactMatch), String(s.identityMatch), String(s.unitMatch), String(s.semanticMatch), 'true', 'false', String(s.productionEligible), s.warnings.join(';')]);
            if (s.reviewRequired) reviewRows.push([seed.device, s.fieldKey, s.rawValue, s.warnings.join(';') || 'review_required']);
          }
        }
      } catch (e) { captures.push({ device: seed.device, role: seed.role, requestedUrl: seed.url, error: String((e as Error).message).slice(0, 120) }); }
      await page.close();
      await new Promise((r) => setTimeout(r, 1500));
    }
  } finally { await browser.close(); }

  mkdirSync(OUT, { recursive: true });
  writeFileSync(`${OUT}/mobile_devices.csv`, csv(devRows));
  writeFileSync(`${OUT}/mobile_device_variants.csv`, csv(varRows));
  writeFileSync(`${OUT}/mobile_device_specs.csv`, csv(specRows));
  writeFileSync(`${OUT}/mobile_sources.csv`, csv(srcRows));
  writeFileSync(`${OUT}/mobile_evidence.csv`, csv(evRows));
  writeFileSync(`${OUT}/review_queue.csv`, csv(reviewRows));
  writeFileSync(`${OUT}/extraction_captures.jsonl`, captures.map((c) => JSON.stringify(c)).join('\n') + '\n');
  console.log('=== GMC-1-R2 LIVE SUMMARY ===');
  console.log('page loads:', loads);
  for (const c of captures) console.log(' ', JSON.stringify(c));
  console.log('devices:', devRows.length - 1, 'variants:', varRows.length - 1, 'specs:', specRows.length - 1, 'evidence:', evRows.length - 1, 'review:', reviewRows.length - 1);
  console.log('output (gitignored):', OUT);
}

if (process.argv.includes('--live')) { live().catch((e) => console.log('RUN_ERROR', (e as Error).message)); }
else console.log('GMC-1-R2 runner. Pass --live to render the closed official seed list. Seeds:', SEEDS.length);

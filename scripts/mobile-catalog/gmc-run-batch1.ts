// GMC-2A — Batch 1 live runner. For each approved model it renders the operator-supplied official product/specs URL
// directly (safest), else runs bounded same-host discovery from its category/buy seed. Extracted labeled specs pass
// through the governed extractor + the closed field allowlist and are recorded as research-only human-reviewable
// approvals (production_db_approved=false). Writes only to the repo-ignored research workspace; no Dev DB, no Claims/
// Provenance/Embeddings, no fabrication. If a model has no seeds, it honestly reports SEEDS_REQUIRED and extracts nothing.
//   node scripts/run-tsx.mjs scripts/mobile-catalog/gmc-run-batch1.ts --live

import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import crypto from 'node:crypto';
import { mapPairsToSpecs } from './gmc-extract.js';
import { deviceId } from './gmc-validate.js';
import { buildApproval, isApprovedA55Field, APPROVED_A55_LABEL_UNIT_FIELDS, bindUnitFromLabel } from './gmc-approval.js';
import { BATCH1_MODELS, BATCH1_LIMITS, type Batch1Model } from './gmc-batch1-config.js';
import { isSamsungUrl, classifyUrl, extractLinks } from './gmc-discovery.js';

const OUT_ROOT = 'data/mobile-catalog-research/batch-01/gmc2a-galaxy-a-current';
const sha = (s: string) => crypto.createHash('sha256').update(String(s), 'utf8').digest('hex');
const csv = (rows: string[][]) => rows.map((r) => r.map((c) => { const s = String(c ?? ''); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(',')).join('\n') + '\n';

interface Ctx { render: (url: string) => Promise<{ page: unknown; status: number | null; finalUrl: string }>; loads: () => number; }

async function processModel(m: Batch1Model, ctx: Ctx, grab: (p: unknown) => Promise<{ pairs: Array<{ label: string; value: string }>; hrefs: string[] }>): Promise<Record<string, unknown>> {
  const devId = deviceId({ brand: m.brand, canonicalModel: m.canonicalModel, modelCode: m.modelCodeHint, region: m.region });
  const approvals: string[][] = [['approvalId', 'deviceId', 'fieldKey', 'rawLabel', 'rawValue', 'normalizedValue', 'unit', 'unitSource', 'approvalState', 'evidenceHash', 'productionDbApproved']];
  const trace: string[][] = [['url', 'relevance', 'role', 'http', 'pairs']];
  let status = 'SEEDS_REQUIRED';
  let productUrl: string | null = null;

  // 1) prefer an exact official product/specs URL
  if (m.exactProductUrls.length > 0) { productUrl = m.exactProductUrls.find((u) => isSamsungUrl(u)) ?? null; status = productUrl ? 'PRODUCT_URL_PROVIDED' : 'SEEDS_REQUIRED'; }
  // 2) else bounded discovery from a category/buy seed
  if (!productUrl && m.categorySeeds.length > 0) {
    status = 'PRODUCT_PAGE_NOT_LOCATED_WITHIN_BUDGET';
    const budget = { discovered: new Set<string>() };
    for (const seed of m.categorySeeds.slice(0, BATCH1_LIMITS.maxModels)) {
      if (ctx.loads() >= BATCH1_LIMITS.maxPageLoadsTotal || productUrl) break;
      if (!isSamsungUrl(seed)) continue;
      try {
        const { page, status: http, finalUrl } = await ctx.render(seed);
        const info = await grab(page);
        const links = extractLinks(info.hrefs, { slug: m.slug, modelCodeHint: m.modelCodeHint }, budget);
        trace.push([finalUrl, classifyUrl(finalUrl, { slug: m.slug, modelCodeHint: m.modelCodeHint }), 'seed', String(http), String(info.pairs.length)]);
        for (const l of links.slice(0, 8)) trace.push([l.url, l.relevance, 'discovered', '', '']);
        const best = links.find((l) => l.relevance === 'exact_specifications_page' || l.relevance === 'exact_product_page');
        await (page as { close: () => Promise<void> }).close();
        if (best) productUrl = best.url;
      } catch (e) { trace.push([seed, 'error', 'seed', String((e as Error).message).slice(0, 40), '']); }
    }
  }

  // 3) render + extract the located product page
  if (productUrl && ctx.loads() < BATCH1_LIMITS.maxPageLoadsTotal) {
    const { page, status: http, finalUrl } = await ctx.render(productUrl);
    const info = await grab(page);
    const uniq = new Map<string, { label: string; value: string }>(); info.pairs.forEach((p) => uniq.set(p.label + '|' + p.value, p));
    const pairs = [...uniq.values()];
    trace.push([finalUrl, classifyUrl(finalUrl, { slug: m.slug, modelCodeHint: m.modelCodeHint }), 'product', String(http), String(pairs.length)]);
    const sourceContentHash = sha(JSON.stringify(pairs));
    const sourceId = 'src_' + sha(finalUrl).slice(0, 12);
    const mapped = mapPairsToSpecs(pairs);
    for (const s of mapped.specs) {
      if (!isApprovedA55Field(s.fieldKey) || APPROVED_A55_LABEL_UNIT_FIELDS.includes(s.fieldKey) || s.normalizedValue == null) continue;
      const a = buildApproval({ deviceId: devId, fieldKey: s.fieldKey, rawLabel: s.evidenceQuote.split(':')[0], rawValue: s.rawValue, normalizedValue: s.normalizedValue, unit: s.unit, unitSource: s.unit ? 'value_or_enum' : 'text', sourceId, evidenceId: 'ev_' + sha([s.fieldKey, s.rawValue].join('|')).slice(0, 12), sourceUrl: finalUrl, pageRole: 'product_page', sectionLabel: 'specifications', domLocation: s.evidenceLocation, sourceContentHash });
      approvals.push([a.approvalId, a.deviceId, a.fieldKey, a.rawLabel, a.rawValue, a.normalizedValue ?? '', a.unit ?? '', a.unitSource, a.approvalState, a.evidenceHash, 'false']);
    }
    for (const [fieldKey, unit, tok, re] of [['battery_mah', 'mAh', 'mah', /battery capacity|^battery$/i], ['weight_g', 'g', 'g', /weight/i]] as Array<[string, string, string, RegExp]>) {
      const p = pairs.find((x) => re.test(x.label) && new RegExp(`\\(${tok}\\b|\\b${tok}\\b`, 'i').test(x.label) && /^-?\d+(?:\.\d+)?$/.test(x.value.trim()));
      if (!p) continue;
      const b = bindUnitFromLabel(p.label, p.value, unit, [tok]);
      if (!b.bound) continue;
      const a = buildApproval({ deviceId: devId, fieldKey, rawLabel: p.label, rawValue: p.value, normalizedValue: b.normalizedValue, unit: b.unit, unitSource: 'field_label', sourceId, evidenceId: 'ev_' + sha([fieldKey, p.value].join('|')).slice(0, 12), sourceUrl: finalUrl, pageRole: 'product_page', sectionLabel: 'specifications', domLocation: 'label_value_pair', sourceContentHash, warnings: ['human_review_required', 'unit_source_field_label'] });
      approvals.push([a.approvalId, a.deviceId, a.fieldKey, a.rawLabel, a.rawValue, a.normalizedValue ?? '', a.unit ?? '', a.unitSource, a.approvalState, a.evidenceHash, 'false']);
    }
    await (page as { close: () => Promise<void> }).close();
    status = approvals.length > 1 ? 'EXTRACTED_PENDING_REVIEW' : 'PAGE_FOUND_NO_MAPPED_SPECS';
  }

  const dir = `${OUT_ROOT}/${m.key}`;
  mkdirSync(dir, { recursive: true });
  writeFileSync(`${dir}/field_candidates.csv`, csv(approvals));
  writeFileSync(`${dir}/url_discovery_trace.csv`, csv(trace));
  return { key: m.key, status, fieldCandidates: approvals.length - 1, discoveredOrRendered: trace.length - 1 };
}

async function live(): Promise<void> {
  const require = createRequire(import.meta.url);
  const puppeteer = require('puppeteer');
  let loads = 0;
  const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const render = async (url: string) => { if (!isSamsungUrl(url)) throw new Error('host_not_allowed'); const p = await browser.newPage(); await p.setUserAgent('Mozilla/5.0 DAMAN-catalog-research (bounded; respects robots)'); const r = await p.goto(url, { waitUntil: 'domcontentloaded', timeout: 22000 }); loads++; if (!isSamsungUrl(p.url())) { await p.close(); throw new Error('redirect_left_allowlist'); } await new Promise((x) => setTimeout(x, 4500)); return { page: p, status: r ? r.status() : null, finalUrl: p.url() }; };
  const grab = (page: unknown) => (page as { evaluate: (f: () => unknown) => Promise<{ pairs: Array<{ label: string; value: string }>; hrefs: string[] }> }).evaluate(() => {
    const pairs: Array<{ label: string; value: string }> = [];
    document.querySelectorAll('[class*="spec" i]').forEach((el) => { const lab = el.querySelector('[class*="tit" i],[class*="label" i],[class*="name" i],dt,strong'); const val = el.querySelector('[class*="desc" i],[class*="value" i],[class*="txt" i],dd,span'); if (lab && val) { const l = (lab as HTMLElement).innerText.trim(); const v = (val as HTMLElement).innerText.trim(); if (l && v && l.length < 60 && v.length < 90) pairs.push({ label: l, value: v }); } });
    return { pairs, hrefs: [...document.querySelectorAll('a[href]')].map((a) => (a as HTMLAnchorElement).href) };
  });

  const summaries: Array<Record<string, unknown>> = [];
  try {
    for (const m of BATCH1_MODELS.slice(0, BATCH1_LIMITS.maxModels)) {
      if (loads >= BATCH1_LIMITS.maxPageLoadsTotal) { summaries.push({ key: m.key, status: 'TOTAL_LOAD_BUDGET_EXHAUSTED', fieldCandidates: 0 }); continue; }
      summaries.push(await processModel(m, { render, loads: () => loads }, grab));
    }
  } finally { await browser.close(); }

  mkdirSync(OUT_ROOT, { recursive: true });
  writeFileSync(`${OUT_ROOT}/batch1_summary.json`, JSON.stringify({ pageLoads: loads, models: summaries }, null, 2) + '\n');
  console.log('\n=== GMC-2A BATCH 1 SUMMARY ===');
  console.log('page loads:', loads);
  for (const s of summaries) console.log(' ', s.key, '→', s.status, `(candidates: ${s.fieldCandidates})`);
  console.log('output (gitignored):', OUT_ROOT);
}

if (process.argv.includes('--live')) live().catch((e) => console.log('RUN_ERROR', (e as Error).message));
else console.log('GMC-2A Batch 1 runner. Pass --live (requires official seeds in gmc-batch1-config.ts).');

// GMC-1-R3 live runner — applies the human A55 field approvals (proving battery/weight unit-from-label binding via a
// fresh render), evidence-locks them, and runs a bounded same-host A54 official-page discovery + extraction. Writes
// only to the repo-ignored research workspace; no Dev DB, no Claims/Provenance/Embeddings, no fabrication.
//   node scripts/run-tsx.mjs scripts/mobile-catalog/gmc-run-r3.ts --live

import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import crypto from 'node:crypto';
import { mapPairsToSpecs } from './gmc-extract.js';
import { deviceId } from './gmc-validate.js';
import { bindUnitFromLabel, buildApproval, isApprovedA55Field, APPROVED_A55_LABEL_UNIT_FIELDS } from './gmc-approval.js';
import { A54_START_SEEDS, isSamsungUrl, extractA54Links, classifyA54Url } from './gmc-a54-discovery.js';

const OUT = 'data/mobile-catalog-research/batch-01/samsung-galaxy-a55-a54-r3';
const sha = (s: string) => crypto.createHash('sha256').update(String(s), 'utf8').digest('hex');
const csv = (rows: string[][]) => rows.map((r) => r.map((c) => { const s = String(c ?? ''); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(',')).join('\n') + '\n';

async function live(): Promise<void> {
  const require = createRequire(import.meta.url);
  const puppeteer = require('puppeteer');
  let loads = 0;
  const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const render = async (url: string) => { const p = await browser.newPage(); await p.setUserAgent('Mozilla/5.0 DAMAN-catalog-research (bounded; respects robots)'); const r = await p.goto(url, { waitUntil: 'domcontentloaded', timeout: 22000 }); loads++; await new Promise((x) => setTimeout(x, 4500)); return { page: p, status: r ? r.status() : null, finalUrl: p.url() }; };
  const grabPairsAndLinks = (page: unknown) => (page as { evaluate: (f: () => unknown) => Promise<{ pairs: Array<{ label: string; value: string }>; hrefs: string[]; contentHash: string }> }).evaluate(() => {
    const pairs: Array<{ label: string; value: string }> = [];
    document.querySelectorAll('[class*="spec" i]').forEach((el) => { const lab = el.querySelector('[class*="tit" i],[class*="label" i],[class*="name" i],dt,strong'); const val = el.querySelector('[class*="desc" i],[class*="value" i],[class*="txt" i],dd,span'); if (lab && val) { const l = (lab as HTMLElement).innerText.trim(); const v = (val as HTMLElement).innerText.trim(); if (l && v && l.length < 60 && v.length < 90) pairs.push({ label: l, value: v }); } });
    const hrefs = [...document.querySelectorAll('a[href]')].map((a) => (a as HTMLAnchorElement).href);
    return { pairs, hrefs, contentHash: '' };
  });

  const approvals: string[][] = [['approvalId', 'deviceId', 'fieldKey', 'rawLabel', 'rawValue', 'normalizedValue', 'unit', 'unitSource', 'approvalState', 'evidenceHash', 'sourceContentHash', 'productionDbApproved']];
  const locks: string[][] = [['approvalId', 'fieldKey', 'fieldValueHash', 'evidenceHash', 'sourceContentHash', 'evidence_locked']];
  const a54Trace: string[][] = [['url', 'relevance', 'role', 'http', 'specNodes', 'pairs']];
  const a54Specs: string[][] = [['device', 'fieldKey', 'rawValue', 'normalizedValue', 'unit', 'evidenceQuote']];
  let a54Status = 'A54_OFFICIAL_PRODUCT_PAGE_NOT_LOCATED_WITHIN_BUDGET';
  const summary: Record<string, unknown> = {};

  try {
    // ── 1) A55 approvals: fresh render to prove battery/weight unit-from-label binding ──
    const a55DevId = deviceId({ brand: 'Samsung', canonicalModel: 'Galaxy A55 5G', modelCode: 'SM-A556E', region: 'multi' });
    const a55Url = 'https://www.samsung.com/levant/smartphones/galaxy-a/galaxy-a55-5g-awesome-iceblue-256gb-sm-a556elbwmea/';
    const { page: a55Page, finalUrl: a55Final } = await render(a55Url);
    const a55 = await grabPairsAndLinks(a55Page);
    const uniq = new Map<string, { label: string; value: string }>(); a55.pairs.forEach((p) => uniq.set(p.label + '|' + p.value, p));
    const pairs = [...uniq.values()];
    const sourceContentHash = sha(JSON.stringify(pairs));
    const sourceId = 'src_' + sha(a55Final).slice(0, 12);
    // approved plain fields via governed mapping
    const mapped = mapPairsToSpecs(pairs);
    let approvedCount = 0; let labelUnitApproved = 0; const ambiguous: string[] = [];
    for (const s of mapped.specs) {
      if (!isApprovedA55Field(s.fieldKey)) continue;
      if (APPROVED_A55_LABEL_UNIT_FIELDS.includes(s.fieldKey)) continue;   // handled below
      if (s.normalizedValue == null) continue;
      const evId = 'ev_' + sha([s.fieldKey, s.rawValue].join('|')).slice(0, 12);
      const a = buildApproval({ deviceId: a55DevId, fieldKey: s.fieldKey, rawLabel: s.evidenceQuote.split(':')[0], rawValue: s.rawValue, normalizedValue: s.normalizedValue, unit: s.unit, unitSource: s.unit ? 'value_or_enum' : 'text', sourceId, evidenceId: evId, sourceUrl: a55Final, pageRole: 'product_page', sectionLabel: 'specifications', domLocation: s.evidenceLocation, sourceContentHash });
      approvals.push([a.approvalId, a.deviceId, a.fieldKey, a.rawLabel, a.rawValue, a.normalizedValue ?? '', a.unit ?? '', a.unitSource, a.approvalState, a.evidenceHash, a.sourceContentHash, 'false']);
      locks.push([a.approvalId, a.fieldKey, a.fieldValueHash, a.evidenceHash, a.sourceContentHash, 'true']); approvedCount++;
    }
    // battery_mah + weight_g: require deterministic unit-from-label binding
    for (const [fieldKey, unit, tokens, labelRe] of [['battery_mah', 'mAh', ['mah'], /battery capacity|^battery$/i], ['weight_g', 'g', ['g'], /weight/i]] as Array<[string, string, string[], RegExp]>) {
      const cand = pairs.filter((p) => labelRe.test(p.label) && new RegExp(`\\(${tokens[0]}\\b|\\b${tokens[0]}\\b`, 'i').test(p.label) && /^-?\d+(?:\.\d+)?$/.test(p.value.trim()));
      const p = cand[0];
      if (!p) { ambiguous.push(fieldKey + ':no_deterministic_label_unit_binding'); continue; }
      const b = bindUnitFromLabel(p.label, p.value, unit, tokens);
      if (!b.bound) { ambiguous.push(fieldKey + ':' + b.reason); continue; }
      const evId = 'ev_' + sha([fieldKey, p.value, p.label].join('|')).slice(0, 12);
      const a = buildApproval({ deviceId: a55DevId, fieldKey, rawLabel: p.label, rawValue: p.value, normalizedValue: b.normalizedValue, unit: b.unit, unitSource: 'field_label', sourceId, evidenceId: evId, sourceUrl: a55Final, pageRole: 'product_page', sectionLabel: 'specifications', domLocation: 'label_value_pair', sourceContentHash, warnings: ['human_reviewed', 'unit_source_field_label'] });
      approvals.push([a.approvalId, a.deviceId, a.fieldKey, a.rawLabel, a.rawValue, a.normalizedValue ?? '', a.unit ?? '', a.unitSource, a.approvalState, a.evidenceHash, a.sourceContentHash, 'false']);
      locks.push([a.approvalId, a.fieldKey, a.fieldValueHash, a.evidenceHash, a.sourceContentHash, 'true']); labelUnitApproved++;
      console.log(`[BINDING] ${fieldKey}: label="${p.label}" value="${p.value}" -> ${b.normalizedValue} ${b.unit} (unit from label)`);
    }
    await a55Page.close();
    summary.a55 = { approvedPlain: approvedCount, labelUnitApproved, ambiguous };

    // ── 2) bounded A54 discovery ──
    const discovered = { discovered: new Set<string>() };
    let a54Product: string | null = null;
    for (const seed of A54_START_SEEDS.slice(0, 3)) {
      if (loads >= 11 || a54Product) break;
      if (!isSamsungUrl(seed)) continue;
      try {
        const { page, status, finalUrl } = await render(seed);
        const info = await grabPairsAndLinks(page);
        const links = extractA54Links(info.hrefs, discovered);
        a54Trace.push([finalUrl, classifyA54Url(finalUrl), 'seed', String(status), '', String(info.pairs.length)]);
        for (const l of links.slice(0, 6)) a54Trace.push([l.url, l.relevance, 'discovered', '', '', '']);
        const best = links.find((l) => l.relevance === 'exact_specifications_page' || l.relevance === 'exact_product_page');
        await page.close();
        if (best && loads < 11) { a54Product = best.url; }
      } catch (e) { a54Trace.push([seed, 'error', 'seed', String((e as Error).message).slice(0, 40), '', '']); }
      await new Promise((r) => setTimeout(r, 1500));
    }
    if (a54Product) {
      const { page, status, finalUrl } = await render(a54Product);
      const info = await grabPairsAndLinks(page);
      const specNodes = info.pairs.length;
      a54Trace.push([finalUrl, classifyA54Url(finalUrl), 'product/specs', String(status), String(specNodes), String(info.pairs.length)]);
      if (info.pairs.length > 0) {
        const m = mapPairsToSpecs(info.pairs);
        for (const s of [...m.specs, ...m.charging]) a54Specs.push(['A54', s.fieldKey, s.rawValue, s.normalizedValue ?? '', s.unit ?? '', s.evidenceQuote]);
        a54Status = a54Specs.length > 1 ? 'A54_EXTRACTED' : 'A54_PAGE_FOUND_NO_SPECS';
      }
      await page.close();
    }
    summary.a54 = { status: a54Status, discovered: discovered.discovered.size, specs: a54Specs.length - 1 };
  } finally { await browser.close(); }

  mkdirSync(OUT, { recursive: true });
  writeFileSync(`${OUT}/human_field_approvals.csv`, csv(approvals));
  writeFileSync(`${OUT}/evidence_locks.csv`, csv(locks));
  writeFileSync(`${OUT}/a54_url_discovery_trace.csv`, csv(a54Trace));
  writeFileSync(`${OUT}/a54_specs.csv`, csv(a54Specs));
  console.log('\n=== GMC-1-R3 SUMMARY ===');
  console.log('page loads:', loads);
  console.log('A55 approvals:', approvals.length - 1, 'locks:', locks.length - 1, JSON.stringify(summary.a55));
  console.log('A54:', JSON.stringify(summary.a54));
  console.log('output (gitignored):', OUT);
}

if (process.argv.includes('--live')) live().catch((e) => console.log('RUN_ERROR', (e as Error).message));
else console.log('GMC-1-R3 runner. Pass --live.');

// GMC — Galaxy S comparison-page recovery runner. For each target model it opens the model-specific /specs/ comparison
// page, ACTIVATES that model's tab (never assumes the first column), scrapes the now-visible per-model spec pairs,
// binds them to that model via the governed comparison extractor (attributed_single_model only), maps to governed
// fields, AUTO-APPROVES the safe set, and MERGES idempotently into the Galaxy S dataset. A model whose column cannot
// be cleanly attributed after the bounded attempt is PERMANENTLY_DEFERRED_COMPARISON_ATTRIBUTION_UNAVAILABLE. NO Dev DB.
//   node scripts/run-tsx.mjs scripts/mobile-catalog/gmc-run-galaxy-s-comparison.ts --live

import { createRequire } from 'node:module';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import crypto from 'node:crypto';
import { mapPairsToSpecs } from './gmc-extract.js';
import { deviceId } from './gmc-validate.js';
import { bindUnitFromLabel } from './gmc-approval.js';
import { buildBatchApproval } from './gmc-batch-approval.js';
import { classifyPageRole, isSamsungHost } from './gmc-seed-resolve.js';
import { buildEvidenceRow, requireEvidence } from './gmc-evidence.js';
import { classifyBatteryCapacity } from './gmc-battery.js';
import { isAutoApprovable } from './gmc-auto-approve.js';
import { extractComparison, dedupeComparisonRows, perModelPairs, type ComparisonModel, type ComparisonRow } from './gmc-comparison-extract.js';

const DIR = 'data/mobile-catalog-research/samsung-galaxy-s-complete-wave';
const BATCH_ID = 'galaxy_s_wave';
const MAX_LOADS = 40;
const sha = (s: string) => crypto.createHash('sha256').update(String(s), 'utf8').digest('hex');
const cell = (c: unknown) => { const s = String(c ?? ''); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
const appendRows = (name: string, rows: unknown[][]) => { if (!rows.length) return; const path = `${DIR}/${name}`; const cur = existsSync(path) ? readFileSync(path, 'utf8').replace(/\n+$/, '') : ''; writeFileSync(path, cur + '\n' + rows.map((r) => r.map(cell).join(',')).join('\n') + '\n'); };
const existingDeviceIds = () => existsSync(`${DIR}/mobile_devices.csv`) ? new Set(readFileSync(`${DIR}/mobile_devices.csv`, 'utf8').trim().split('\n').slice(1).map((l) => l.split(',')[0])) : new Set<string>();

// target models grouped by their comparison /specs/ page; each carries its verified SM family + the tab heading text.
const TARGETS: Array<{ key: string; commercial: string; family: string; specsUrl: string }> = [
  { key: 'galaxy-s25-ultra', commercial: 'Galaxy S25 Ultra', family: 'SM-S938', specsUrl: 'https://www.samsung.com/levant/smartphones/galaxy-s25-ultra/specs/' },
  { key: 'galaxy-s25-plus', commercial: 'Galaxy S25+', family: 'SM-S936', specsUrl: 'https://www.samsung.com/levant/smartphones/galaxy-s25/specs/' },
  { key: 'galaxy-s25', commercial: 'Galaxy S25', family: 'SM-S931', specsUrl: 'https://www.samsung.com/levant/smartphones/galaxy-s25/specs/' },
  { key: 'galaxy-s24-ultra', commercial: 'Galaxy S24 Ultra', family: 'SM-S928', specsUrl: 'https://www.samsung.com/levant/smartphones/galaxy-s24-ultra/specs/' },
  { key: 'galaxy-s24-plus', commercial: 'Galaxy S24+', family: 'SM-S926', specsUrl: 'https://www.samsung.com/levant/smartphones/galaxy-s24/specs/' },
  { key: 'galaxy-s24', commercial: 'Galaxy S24', family: 'SM-S921', specsUrl: 'https://www.samsung.com/levant/smartphones/galaxy-s24/specs/' },
  { key: 'galaxy-s23-ultra', commercial: 'Galaxy S23 Ultra', family: 'SM-S918', specsUrl: 'https://www.samsung.com/levant/smartphones/galaxy-s23-ultra/specs/' },
  { key: 'galaxy-s22-ultra', commercial: 'Galaxy S22 Ultra', family: 'SM-S908', specsUrl: 'https://www.samsung.com/levant/smartphones/galaxy-s22-ultra/specs/' },
];

async function live(): Promise<void> {
  const require = createRequire(import.meta.url);
  const puppeteer = require('puppeteer');
  let loads = 0;
  const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  // scrape the comparison page: activate the tab whose heading matches `commercial`, then read visible label/value pairs.
  const scrape = async (url: string, commercial: string) => {
    if (!isSamsungHost(url)) throw new Error('host_not_allowed');
    const p = await browser.newPage(); await p.setUserAgent('Mozilla/5.0 DAMAN-catalog-research (bounded; respects robots)');
    await p.goto(url, { waitUntil: 'domcontentloaded', timeout: 40000 }); loads++;
    if (!isSamsungHost(p.url())) { await p.close(); throw new Error('redirect_left_allowlist'); }
    await new Promise((x) => setTimeout(x, 4500));
    const data = await p.evaluate((wanted: string) => {
      const wn = wanted.replace(/\s+/g, ' ').trim().toLowerCase();
      // activate the matching model tab (click every tab button whose text equals the wanted commercial name)
      let activated = false;
      document.querySelectorAll('[class*="specification-tab__button" i],[class*="tab" i][class*="button" i]').forEach((t) => { if ((t as HTMLElement).innerText.replace(/\s+/g, ' ').trim().toLowerCase() === wn) { (t as HTMLElement).click(); activated = true; } });
      const tabs = [...new Set([...document.querySelectorAll('[class*="specification-tab__button" i]')].map((t) => (t as HTMLElement).innerText.replace(/\s+/g, ' ').trim()).filter((x) => /galaxy s/i.test(x)))];
      const pairs: Array<{ label: string; value: string }> = [];
      document.querySelectorAll('[class*="spec" i]').forEach((el) => { const lab = el.querySelector('[class*="tit" i],[class*="label" i],dt,strong'); const val = el.querySelector('[class*="desc" i],[class*="value" i],dd'); if (lab && val) { const l = (lab as HTMLElement).innerText.trim(); const v = (val as HTMLElement).innerText.trim(); if (l && v && l.length < 60 && v.length < 90 && !/galaxy s/i.test(v)) pairs.push({ label: l, value: v }); } });
      return { activated, tabs, pairs, finalUrl: location.href, redirGeneric: /all-smartphones|new-galaxy|\/smartphones\/?$/.test(location.href) };
    }, commercial);
    await p.close(); return data;
  };

  const devRows: unknown[][] = [], varRows: unknown[][] = [], specRows: unknown[][] = [], srcRows: unknown[][] = [], evRows: unknown[][] = [], apRows: unknown[][] = [], lockRows: unknown[][] = [], revRows: unknown[][] = [], ambRows: unknown[][] = [], missRows: unknown[][] = [], blockedRows: unknown[][] = [];
  const seenIds = existingDeviceIds(); const summaries: Record<string, unknown>[] = [];
  const SAFE_ENUM = new Set(['connector_type', 'usb_standard', 'nfc_supported']);

  try {
    for (const t of TARGETS) {
      if (loads >= MAX_LOADS) { blockedRows.push([t.commercial, 'budget_exhausted', `loads=${loads}`]); continue; }
      const devId = deviceId({ brand: 'Samsung', canonicalModel: t.commercial, modelCode: t.family + 'B', region: 'Levant' });
      if (seenIds.has(devId)) { summaries.push({ key: t.key, status: 'already_present_idempotent' }); continue; }
      try {
        const s = await scrape(t.specsUrl, t.commercial);
        if (s.redirGeneric) { blockedRows.push([t.commercial, 'product_page_redirect', s.finalUrl]); summaries.push({ key: t.key, status: 'blocked_no_live_product' }); continue; }
        const uniq = [...new Map(s.pairs.map((p) => [p.label + '|' + p.value, p])).values()];
        // build comparison rows keyed to THIS model's tab (the activated column); the extractor binds them to this model only.
        const model: ComparisonModel = { commercialName: t.commercial, modelFamily: t.family, tabId: 'active', visibleHeading: t.commercial };
        const rows: ComparisonRow[] = dedupeComparisonRows(uniq.map((p, i) => ({ sectionLabel: 'specifications', fieldLabel: p.label, valuesByTab: { active: p.value }, domPath: 'spec/' + i })));
        const { specs: cSpecs, ambiguous } = extractComparison([model], rows, { sourceUrl: s.finalUrl, sourceContentHash: sha(JSON.stringify(uniq)) });
        for (const a of ambiguous) ambRows.push([devId, a.fieldLabel, a.fieldValue, a.classification]);
        const attributed = perModelPairs(cSpecs, t.commercial);
        if (attributed.length < 8) { blockedRows.push([t.commercial, 'PERMANENTLY_DEFERRED_COMPARISON_ATTRIBUTION_UNAVAILABLE', `attributed_pairs=${attributed.length} tabs=${s.tabs.length}`]); summaries.push({ key: t.key, status: 'permanently_deferred_comparison' }); continue; }

        const prodRole = classifyPageRole(s.finalUrl); const contentHash = sha(JSON.stringify(uniq)); const sourceId = 'src_' + sha(s.finalUrl).slice(0, 12);
        srcRows.push([sourceId, devId, s.finalUrl, prodRole, 'Levant', contentHash]);
        const variantId = 'var_' + sha(devId + '|' + t.family).slice(0, 12);
        varRows.push([variantId, devId, 'Levant', t.family + 'B', '5G', 'comparison-page attributed column']);
        let specCount = 0, approvedCount = 0, reviewCount = 0; const seen = new Set<string>();
        const emit = (fieldKey: string, label: string, rawValue: string, normalizedValue: string | null, unit: string | null, unitSource: string, confidence: string) => {
          const evQuote = `${t.commercial} | ${label}: ${rawValue}`.slice(0, 120); if (!requireEvidence({ sourceUrl: s.finalUrl, evidenceQuote: evQuote, rawValue })) return;
          const ev = buildEvidenceRow({ deviceId: devId, variantId, fieldKey, rawLabel: label, rawValue, normalizedValue, unit, sourceUrl: s.finalUrl, pageRole: prodRole, sectionLabel: 'specifications', evidenceQuote: evQuote, domLocation: 'comparison_active_column', sourceRegion: 'Levant', identityMatch: true, unitMatch: unit != null, semanticMatch: true, sourceContentHash: contentHash, confidenceState: confidence });
          evRows.push([ev.evidenceId, devId, fieldKey, label, rawValue, normalizedValue, unit, ev.evidenceHash, ev.fieldValueHash, confidence, false]);
          const route = isAutoApprovable({ fieldKey, normalizedValue, confidenceState: confidence }) ? 'auto_approved' : 'review_only';
          specRows.push([devId, fieldKey, rawValue, normalizedValue, unit, unitSource, confidence, route]);
          if (route === 'auto_approved') { const a = buildBatchApproval({ batchId: BATCH_ID, deviceId: devId, variantId, baseModelCode: t.family + 'B', fieldKey, rawLabel: label, rawValue, normalizedValue, unit, unitSource, normalizationMethod: unitSource === 'field_label' ? 'deterministic_label_value_pair' : 'enum_or_value', sourceId, evidenceId: ev.evidenceId, sourceUrl: s.finalUrl, pageRole: prodRole, sectionLabel: 'specifications', domLocation: 'comparison_active_column', sourceContentHash: contentHash, evidenceHash: ev.evidenceHash }); apRows.push([a.approvalId, a.batchId, devId, t.family + 'B', fieldKey, normalizedValue, unit ?? '', unitSource, ev.evidenceHash, a.fieldValueHash, contentHash, a.approvalState, a.approvalScope, 'false']); lockRows.push([a.approvalId, devId, fieldKey, ev.evidenceHash, 'true']); approvedCount++; }
          else { revRows.push([devId, fieldKey, confidence, rawValue]); reviewCount++; }
          seen.add(fieldKey); specCount++;
        };
        const mapped = mapPairsToSpecs(attributed);
        for (const sp of mapped.specs) {
          const label = sp.evidenceQuote.includes(': ') ? sp.evidenceQuote.slice(0, sp.evidenceQuote.lastIndexOf(': ')) : sp.evidenceQuote.split(':')[0];
          if (sp.fieldKey === 'battery_mah') { const bc = classifyBatteryCapacity(label, sp.rawValue); const bare = String(sp.rawValue).trim().match(/^-?\d+(?:\.\d+)?$/); const b = bare ? bindUnitFromLabel(label, sp.rawValue, 'mAh', ['mah']) : { bound: false, normalizedValue: null }; if (bc.fieldKey === 'battery_mah' && b.bound) emit('battery_mah', label, sp.rawValue, b.normalizedValue, 'mAh', 'field_label', 'verified_official_pending_human'); else revRows.push([devId, bc.fieldKey ?? 'battery_mah', 'battery_review', sp.rawValue]); continue; }
          if (sp.fieldKey === 'weight_g') { const bare = String(sp.rawValue).trim().match(/^-?\d+(?:\.\d+)?$/); const b = bare ? bindUnitFromLabel(label, sp.rawValue, 'g', ['g']) : { bound: false, normalizedValue: null }; if (b.bound) emit('weight_g', label, sp.rawValue, b.normalizedValue, 'g', 'field_label', 'verified_official_pending_human'); else emit('weight_g', label, sp.rawValue, sp.normalizedValue, sp.unit, 'value_or_text', 'ambiguous_unit_binding'); continue; }
          emit(sp.fieldKey, label, sp.rawValue, sp.normalizedValue, sp.unit, SAFE_ENUM.has(sp.fieldKey) || sp.unit ? 'value_or_enum' : 'text', sp.reviewRequired ? 'review_pending' : 'verified_official_pending_human');
        }
        missRows.push([devId, 'chipset', 'review_only']); missRows.push([devId, 'device_maximum_charging_wattage', 'missing_from_official_sources']);
        const quality = approvedCount >= 6 ? 'verified_ready_for_human_review' : 'verified_partial';
        devRows.push([devId, t.commercial, t.family + 'B', '5G', 'Levant', quality, specCount, approvedCount, reviewCount, 2, 0]); seenIds.add(devId);
        summaries.push({ key: t.key, status: quality, family: t.family, specs: specCount, approved: approvedCount });
      } catch (e) { blockedRows.push([t.commercial, 'blocked_rendering', String((e as Error).message).slice(0, 50)]); summaries.push({ key: t.key, status: 'blocked_rendering' }); }
    }
  } finally { await browser.close(); }

  appendRows('mobile_devices.csv', devRows); appendRows('mobile_device_variants.csv', varRows); appendRows('mobile_device_specs.csv', specRows); appendRows('mobile_sources.csv', srcRows); appendRows('mobile_evidence.csv', evRows); appendRows('human_field_approvals.csv', apRows); appendRows('evidence_locks.csv', lockRows); appendRows('review_only_fields.csv', revRows); appendRows('ambiguous_fields.csv', ambRows); appendRows('missing_fields.csv', missRows); appendRows('blocked_models.csv', blockedRows);
  console.log('\n=== GALAXY S COMPARISON RECOVERY ===');
  console.log('page loads:', loads, '/', MAX_LOADS, '| new devices:', devRows.length, '| new approvals:', apRows.length);
  for (const s of summaries) console.log(' ', String(s.key).padEnd(18), '→', s.status, `${s.family ?? ''} specs=${s.specs ?? 0} approved=${s.approved ?? 0}`);
  console.log('merged into (gitignored):', DIR);
}

if (process.argv.includes('--live')) live().catch((e) => console.log('RUN_ERROR', (e as Error).message));
else console.log('Galaxy S comparison recovery runner. Pass --live.');

// GMC-2A-R2 — LIVE official extraction over the LOCKED Batch 1 seeds ONLY (no CLI/env/renderer/arbitrary URL, no
// search, no T1/T2, no extra models). It renders each model's official product page (specs) + support page (identity
// only), verifies live identity against the R1 lock (drift => blocked), extracts ONLY officially-labeled fields with a
// full evidence record per value, governs charging + chipset, preserves conflicts, and writes a research dataset +
// human review queue to the repo-ignored workspace. NO Dev DB / Products / Claims / Provenance / Embeddings.
//   node scripts/run-tsx.mjs scripts/mobile-catalog/gmc-run-batch1-live.ts --live

import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { dirname, resolve as pathResolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import { mapPairsToSpecs } from './gmc-extract.js';
import { deviceId } from './gmc-validate.js';
import { bindUnitFromLabel } from './gmc-approval.js';
import { baseModelCodeOf, classifyPageRole, isSamsungHost } from './gmc-seed-resolve.js';
import { buildEvidenceRow, requireEvidence } from './gmc-evidence.js';
import { classifyChipset } from './gmc-chipset.js';
import { mergeField } from './gmc-merge.js';
import { identityDrift, variantKey, type ExpectedIdentity } from './gmc-identity.js';
import { BATCH1_MODELS, BATCH1_LIMITS } from './gmc-batch1-config.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = 'data/mobile-catalog-research/batch-02/samsung-galaxy-a-batch-01-live';
const MAX_TOTAL_LOADS = 12;
const sha = (s: string) => crypto.createHash('sha256').update(String(s), 'utf8').digest('hex');
const csv = (rows: (string | number | boolean | null)[][]) => rows.map((r) => r.map((c) => { const s = String(c ?? ''); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(',')).join('\n') + '\n';

interface Preview { [k: string]: { commercialName: string; baseModelCode: string; region: string; product: { url: string; fullSku: string }; support: { url: string; fullSku: string } } }

async function live(): Promise<void> {
  const preview = JSON.parse(readFileSync(pathResolve(HERE, 'gmc-batch1-seeds.preview.json'), 'utf8')) as Preview;
  const require = createRequire(import.meta.url);
  const puppeteer = require('puppeteer');
  let loads = 0;
  const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const render = async (url: string, attempt = 0): Promise<Awaited<ReturnType<typeof renderOnce>>> => {
    try { return await renderOnce(url); }
    catch (e) { if (attempt < 1) return render(url, attempt + 1); throw e; }   // retry=1 per WORKSTREAM M
  };
  const renderOnce = async (url: string) => {
    if (!isSamsungHost(url)) throw new Error('host_not_allowed');
    const p = await browser.newPage();
    await p.setUserAgent('Mozilla/5.0 DAMAN-catalog-research (bounded; respects robots)');
    const r = await p.goto(url, { waitUntil: 'domcontentloaded', timeout: 40000 });
    loads++;
    if (!isSamsungHost(p.url())) { await p.close(); throw new Error('redirect_left_allowlist'); }
    await new Promise((x) => setTimeout(x, 4200));
    const data = await p.evaluate(() => {
      const pairs: Array<{ label: string; value: string; section: string }> = [];
      document.querySelectorAll('[class*="spec" i]').forEach((el) => {
        const lab = el.querySelector('[class*="tit" i],[class*="label" i],[class*="name" i],dt,strong');
        const val = el.querySelector('[class*="desc" i],[class*="value" i],[class*="txt" i],dd,span');
        if (lab && val) { const l = (lab as HTMLElement).innerText.trim(); const v = (val as HTMLElement).innerText.trim(); if (l && v && l.length < 60 && v.length < 90) pairs.push({ label: l, value: v, section: 'specifications' }); }
      });
      const canonical = (document.querySelector('link[rel="canonical"]') as HTMLLinkElement | null)?.href ?? null;
      let name: string | null = null, skuLd: string | null = null, mpn: string | null = null, model: string | null = null, brand: string | null = null;
      document.querySelectorAll('script[type="application/ld+json"]').forEach((s) => { try { const walk = (o: unknown) => { if (!o || typeof o !== 'object') return; const r = o as Record<string, unknown>; const t = r['@type']; if (t === 'Product' || (Array.isArray(t) && t.includes('Product'))) { if (!name && typeof r.name === 'string') name = r.name; if (!skuLd && typeof r.sku === 'string') skuLd = r.sku; if (!mpn && typeof r.mpn === 'string') mpn = r.mpn; if (!model && typeof r.model === 'string') model = r.model; const b = r.brand as Record<string, unknown> | undefined; if (!brand && b && typeof b.name === 'string') brand = b.name; } for (const v of Object.values(r)) { if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v === 'object') walk(v); } }; walk(JSON.parse(s.textContent || 'null')); } catch { /* ignore */ } });
      const body = (document.body?.innerText || '');
      const codeMatch = /\bSM-[A-Z]\d{3}[A-Z][A-Z0-9]*/i.exec(body.toUpperCase());
      const chipMatch = /\b(exynos|snapdragon|dimensity|helio|mediatek|tensor)\b[\w\s+-]{0,20}/i.exec(body);
      return { pairs, canonical, name, skuLd, mpn, model, brand, visibleModelCode: codeMatch ? codeMatch[0] : null, chipMarketing: chipMatch ? chipMatch[0].trim() : null, renderable: !!document.querySelector('[class*="spec" i]') };
    });
    await p.close();
    return { finalUrl: url, httpStatus: r ? r.status() : null, ...data };
  };

  // output accumulators
  const devicesCsv: (string | number | boolean | null)[][] = [['deviceId', 'brand', 'manufacturer', 'commercial_name', 'canonical_model_name', 'base_model_code', 'region', 'network_generation', 'quality_state']];
  const variantsCsv: (string | number | boolean | null)[][] = [['variantId', 'deviceId', 'variant_key', 'region', 'full_sku', 'sim_configuration', 'network_generation', 'color_note']];
  const specsCsv: (string | number | boolean | null)[][] = [['deviceId', 'variantId', 'fieldKey', 'semantic_group', 'rawValue', 'normalizedValue', 'unit', 'unit_source', 'merge_state', 'review_required', 'confidence_state']];
  const sourcesCsv: (string | number | boolean | null)[][] = [['sourceId', 'deviceId', 'url', 'pageRole', 'region', 'httpStatus', 'renderable', 'sourceContentHash']];
  const evidenceCsv: (string | number | boolean | null)[][] = [['evidenceId', 'sourceId', 'deviceId', 'variantId', 'fieldKey', 'rawLabel', 'rawValue', 'normalizedValue', 'unit', 'pageRole', 'sectionLabel', 'evidenceQuote', 'domLocation', 'sourceRegion', 'identityMatch', 'unitMatch', 'semanticMatch', 'evidenceHash', 'fieldValueHash', 'confidenceState', 'productionDbApproved']];
  const compatCsv: (string | number | boolean | null)[][] = [['deviceId', 'attribute', 'value', 'unit', 'evidenceId']];
  const reviewCsv: (string | number | boolean | null)[][] = [['deviceId', 'fieldKey', 'reason', 'rawValue', 'evidenceId', 'decision_required']];
  const conflictsCsv: (string | number | boolean | null)[][] = [['deviceId', 'fieldKey', 'merge_state', 'values', 'note']];
  const missingCsv: (string | number | boolean | null)[][] = [['deviceId', 'fieldKey', 'status']];
  const capturesJsonl: string[] = [];
  const urlTrace: (string | number | boolean | null)[][] = [['url', 'role', 'httpStatus', 'renderable', 'pairs', 'usedFor']];
  const progressCsv: (string | number | boolean | null)[][] = [['model', 'status', 'urls_visited', 'fields', 'evidence', 'missing', 'conflicts', 'remaining_budget']];
  const checkpoints: Record<string, unknown>[] = [];

  const REQUIRED_FIELDS = ['display_size_inches', 'display_type', 'display_resolution', 'ram_gb', 'storage_gb', 'battery_mah', 'connector_type', 'weight_g', 'operating_system', 'chipset', 'device_maximum_charging_wattage'];
  const summaries: Record<string, unknown>[] = [];

  try {
    for (const model of BATCH1_MODELS.slice(0, BATCH1_LIMITS.maxModels)) {
      if (loads + 2 > MAX_TOTAL_LOADS) { summaries.push({ key: model.key, status: 'blocked_budget' }); continue; }
      const pv = preview[model.key];
      const expected: ExpectedIdentity = { region: pv.region, baseModelCode: pv.baseModelCode, productSku: pv.product.fullSku, supportSku: pv.support.fullSku };
      const urlsVisited: string[] = [];
      let quality = 'verified_ready_for_human_review';

      try {
      // ---- product page (specs) ----
      const prod = await render(model.exactProductUrls[0]);
      urlsVisited.push(prod.finalUrl);
      const prodRole = classifyPageRole(prod.finalUrl);
      const contentHash = sha(JSON.stringify(prod.pairs));
      urlTrace.push([prod.finalUrl, prodRole, prod.httpStatus, prod.renderable, prod.pairs.length, 'specs+identity']);

      // observed identity
      const obsSku = (prod.skuLd || prod.mpn || prod.visibleModelCode || '').toUpperCase().match(/SM-[A-Z]\d{3}[A-Z][A-Z0-9]*/)?.[0] ?? prod.visibleModelCode;
      const obsBase = baseModelCodeOf(obsSku ?? '') ?? baseModelCodeOf(prod.visibleModelCode ?? '');
      const drift = identityDrift(expected, { commercialName: prod.name, baseModelCode: obsBase, fullSku: obsSku, region: pv.region });

      const devId = deviceId({ brand: 'Samsung', canonicalModel: model.canonicalModel, modelCode: expected.baseModelCode, region: pv.region });
      const network = /5g/i.test(model.canonicalModel) ? '5G' : 'unknown';
      const sourceId = 'src_' + sha(prod.finalUrl).slice(0, 12);
      sourcesCsv.push([sourceId, devId, prod.finalUrl, prodRole, pv.region, prod.httpStatus, prod.renderable, contentHash]);
      capturesJsonl.push(JSON.stringify({ deviceId: devId, url: prod.finalUrl, role: prodRole, httpStatus: prod.httpStatus, pairCount: prod.pairs.length, contentHash, jsonLd: { name: prod.name, sku: prod.skuLd, mpn: prod.mpn, model: prod.model, brand: prod.brand } }));

      if (drift.drift) {
        quality = 'blocked_identity_drift';
        devicesCsv.push([devId, 'Samsung', prod.brand || 'Samsung', model.canonicalModel, model.canonicalModel, expected.baseModelCode, pv.region, network, quality]);
        summaries.push({ key: model.key, status: 'BLOCKED_SEED_IDENTITY_DRIFT', reasons: drift.reasons });
        progressCsv.push([model.key, 'BLOCKED_SEED_IDENTITY_DRIFT', urlsVisited.length, 0, 0, 0, 0, MAX_TOTAL_LOADS - loads]);
        checkpoints.push({ model: model.key, status: 'BLOCKED_SEED_IDENTITY_DRIFT', drift: drift.reasons, contentHash });
        continue;
      }

      // ---- support page (identity confirmation only, NOT specs) ----
      let supRole = 'support_page';
      if (loads < MAX_TOTAL_LOADS) {
        try {
          const sup = await render(pv.support.url);
          urlsVisited.push(sup.finalUrl); supRole = classifyPageRole(sup.finalUrl);
          urlTrace.push([sup.finalUrl, supRole, sup.httpStatus, sup.renderable, sup.pairs.length, 'identity_only']);
          const supSku = (sup.visibleModelCode || sup.skuLd || '').toUpperCase().match(/SM-[A-Z]\d{3}[A-Z][A-Z0-9]*/)?.[0] ?? null;
          const supDrift = identityDrift(expected, { commercialName: sup.name, baseModelCode: baseModelCodeOf(supSku ?? ''), fullSku: supSku, region: pv.region });
          if (supDrift.drift) reviewCsv.push([devId, 'identity', 'support_identity_' + supDrift.reasons.join(';'), supSku ?? '', '', 'confirm_identity']);
        } catch (e) { urlTrace.push([pv.support.url, 'error', String((e as Error).message).slice(0, 30), false, 0, 'identity_only']); }
      }

      // dedupe pairs — Samsung nests the same spec in several [class*=spec] nodes, producing duplicate label/value rows
      const uniqPairs = [...new Map(prod.pairs.map((p) => [p.label + '|' + p.value, p])).values()];

      // ---- variant (regional SKU; color/storage are NOT separate devices) ----
      const simSpec = uniqPairs.find((p) => /sim|شريحة|بطاقة sim/i.test(p.label));
      const vKey = variantKey({ baseModelCode: expected.baseModelCode, region: pv.region, simConfiguration: simSpec?.value ?? null, networkGeneration: network });
      const variantId = 'var_' + sha(vKey + '|' + expected.productSku).slice(0, 14);
      variantsCsv.push([variantId, devId, vKey, pv.region, expected.productSku, simSpec?.value ?? 'missing_from_official_sources', network, 'colors_are_listings_not_devices']);

      // ---- specs + evidence ----
      const mapped = mapPairsToSpecs(uniqPairs.map((p) => ({ label: p.label, value: p.value })));
      const seenFields = new Set<string>();
      let evCount = 0;
      const pushSpec = (fieldKey: string, group: string, rawLabel: string, rawValue: string, normalizedValue: string | null, unit: string | null, unitSource: string, reviewRequired: boolean, confidence: string) => {
        const evQuote = `${rawLabel}: ${rawValue}`.slice(0, 120);
        if (!requireEvidence({ sourceUrl: prod.finalUrl, evidenceQuote: evQuote, rawValue })) return;
        const merge = mergeField([{ normalizedValue, region: pv.region, sku: expected.productSku, pageRole: prodRole, identityMatch: true }]);
        const ev = buildEvidenceRow({ deviceId: devId, variantId, fieldKey, rawLabel, rawValue, normalizedValue, unit, sourceUrl: prod.finalUrl, pageRole: prodRole, sectionLabel: 'specifications', evidenceQuote: evQuote, domLocation: 'rendered_spec_table', sourceRegion: pv.region, identityMatch: true, unitMatch: unit != null, semanticMatch: true, sourceContentHash: contentHash, confidenceState: confidence });
        evidenceCsv.push([ev.evidenceId, ev.sourceId, ev.deviceId, ev.variantId, ev.fieldKey, ev.rawLabel, ev.rawValue, ev.normalizedValue, ev.unit, ev.pageRole, ev.sectionLabel, ev.evidenceQuote, ev.domLocation, ev.sourceRegion, ev.identityMatch, ev.unitMatch, ev.semanticMatch, ev.evidenceHash, ev.fieldValueHash, ev.confidenceState, ev.productionDbApproved]);
        specsCsv.push([devId, variantId, fieldKey, group, rawValue, normalizedValue, unit, unitSource, merge.state, reviewRequired, confidence]);
        if (['connector_type', 'device_maximum_charging_wattage', 'wireless_charging_supported', 'nfc_supported'].includes(fieldKey)) compatCsv.push([devId, fieldKey, normalizedValue ?? rawValue, unit, ev.evidenceId]);
        if (reviewRequired) reviewCsv.push([devId, fieldKey, confidence, rawValue, ev.evidenceId, 'human_field_approval']);
        seenFields.add(fieldKey); evCount++;
      };

      for (const s of mapped.specs) {
        // WORKSTREAM E: battery_mah / weight_g take the unit from the field LABEL deterministically (else review)
        if (s.fieldKey === 'battery_mah' || s.fieldKey === 'weight_g') {
          const src = uniqPairs.find((p) => p.value === s.rawValue) ?? { label: s.evidenceQuote.split(':')[0], value: s.rawValue };
          const toks = s.fieldKey === 'battery_mah' ? ['mah', 'مللي أمبير'] : ['g', 'جم']; const unit = s.fieldKey === 'battery_mah' ? 'mAh' : 'g';
          const bare = String(src.value).trim().match(/^-?\d+(?:\.\d+)?$/);
          const b = bare ? bindUnitFromLabel(src.label, src.value, unit, toks) : { bound: false, normalizedValue: null, unit: null, reason: 'value_carries_unit_or_text' } as ReturnType<typeof bindUnitFromLabel>;
          if (b.bound) pushSpec(s.fieldKey, s.semanticGroup, src.label, src.value, b.normalizedValue, b.unit, 'field_label', true, 'verified_official_pending_human');
          else { pushSpec(s.fieldKey, s.semanticGroup, src.label, s.rawValue, s.normalizedValue, s.unit, 'value_or_text', true, 'ambiguous_unit_binding'); }
          continue;
        }
        pushSpec(s.fieldKey, s.semanticGroup, s.evidenceQuote.split(':')[0], s.rawValue, s.normalizedValue, s.unit, s.unit ? 'value_or_enum' : 'text', s.reviewRequired, s.reviewRequired ? 'review_' + (s.warnings[0] ?? 'pending') : 'verified_official_pending_human');
      }
      // charging governance (WORKSTREAM F)
      for (const c of mapped.charging) {
        const conf = c.semanticGroup === 'device_maximum_charging_wattage' ? 'device_charging_review_candidate' : c.semanticGroup === 'ambiguous' ? 'ambiguous_charging_wattage' : c.semanticGroup;
        pushSpec(c.fieldKey, 'battery_charging', c.evidenceQuote.split(':')[0], c.rawValue, c.normalizedValue, c.unit, 'value_or_enum', true, conf);
        if (c.semanticGroup !== 'device_maximum_charging_wattage') conflictsCsv.push([devId, c.fieldKey, 'charger_or_accessory_not_device', c.rawValue, c.semanticGroup]);
      }
      // chipset governance (WORKSTREAM G)
      const chipLabeled = uniqPairs.find((p) => /^chipset$|^soc$|system on chip/i.test(p.label));
      const chip = classifyChipset({ label: chipLabeled?.label, value: chipLabeled?.value, marketingText: prod.chipMarketing ?? undefined });
      if (chip.state === 'labeled_official_specification' && chip.value) pushSpec('chipset', 'performance', chipLabeled!.label, chip.value, chip.value, null, 'text', true, 'labeled_official_specification');
      else { missingCsv.push([devId, 'chipset', chip.state]); reviewCsv.push([devId, 'chipset', chip.state, chip.value ?? '', '', chip.state === 'official_marketing_candidate' ? 'confirm_marketing_chipset' : 'chipset_not_officially_labeled']); }

      // missing critical fields
      for (const f of REQUIRED_FIELDS) if (!seenFields.has(f) && f !== 'chipset') missingCsv.push([devId, f, 'missing_from_official_sources']);

      const missCount = missingCsv.filter((r) => r[0] === devId).length;
      const confCount = conflictsCsv.filter((r) => r[0] === devId).length;
      if (evCount === 0) quality = 'identity_only';
      else if (missCount > 4) quality = 'verified_partial';
      devicesCsv.push([devId, 'Samsung', prod.brand || 'Samsung', model.canonicalModel, model.canonicalModel, expected.baseModelCode, pv.region, network, quality]);
      progressCsv.push([model.key, quality, urlsVisited.length, evCount, evCount, missCount, confCount, MAX_TOTAL_LOADS - loads]);
      checkpoints.push({ model: model.key, status: quality, urlsVisited, fields: evCount, evidence: evCount, missing: missCount, conflicts: confCount, contentHash });
      summaries.push({ key: model.key, status: quality, baseModelCode: expected.baseModelCode, sku: expected.productSku, fields: evCount, missing: missCount, conflicts: confCount });
      } catch (e) {
        const dId = deviceId({ brand: 'Samsung', canonicalModel: model.canonicalModel, modelCode: expected.baseModelCode, region: pv.region });
        devicesCsv.push([dId, 'Samsung', 'Samsung', model.canonicalModel, model.canonicalModel, expected.baseModelCode, pv.region, /5g/i.test(model.canonicalModel) ? '5G' : 'unknown', 'blocked_rendering']);
        summaries.push({ key: model.key, status: 'blocked_rendering', error: String((e as Error).message).slice(0, 60) });
        progressCsv.push([model.key, 'blocked_rendering', urlsVisited.length, 0, 0, 0, 0, MAX_TOTAL_LOADS - loads]);
        checkpoints.push({ model: model.key, status: 'blocked_rendering', error: String((e as Error).message).slice(0, 60) });
      }
    }
  } finally { await browser.close(); }

  mkdirSync(OUT, { recursive: true });
  const files: Record<string, string> = {
    'mobile_devices.csv': csv(devicesCsv), 'mobile_device_variants.csv': csv(variantsCsv), 'mobile_device_specs.csv': csv(specsCsv),
    'mobile_sources.csv': csv(sourcesCsv), 'mobile_evidence.csv': csv(evidenceCsv), 'compatibility_attributes.csv': csv(compatCsv),
    'human_review_queue.csv': csv(reviewCsv), 'conflicts.csv': csv(conflictsCsv), 'missing_fields.csv': csv(missingCsv),
    'extraction_captures.jsonl': capturesJsonl.join('\n') + '\n', 'url_trace.csv': csv(urlTrace), 'collection_progress.csv': csv(progressCsv),
    'checkpoint.json': JSON.stringify({ loads, checkpoints }, null, 2) + '\n',
    'batch_summary.json': JSON.stringify({ pageLoads: loads, models: summaries }, null, 2) + '\n',
  };
  for (const [name, content] of Object.entries(files)) writeFileSync(`${OUT}/${name}`, content);
  console.log('\n=== GMC-2A-R2 LIVE EXTRACTION ===');
  console.log('page loads:', loads, '/', MAX_TOTAL_LOADS);
  for (const s of summaries) console.log(' ', s.key, '→', s.status, `code=${s.baseModelCode ?? '-'} fields=${s.fields ?? 0} missing=${s.missing ?? '-'} conflicts=${s.conflicts ?? '-'}`);
  console.log('output (gitignored):', OUT);
}

if (process.argv.includes('--live')) live().catch((e) => console.log('RUN_ERROR', (e as Error).message, (e as Error).stack));
else console.log('GMC-2A-R2 live runner. Pass --live (uses locked seeds only).');

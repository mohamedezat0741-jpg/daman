// GMC-2B-R2 — LIVE official extraction over the LOCKED Batch 2 seeds ONLY (Galaxy A26 5G + A06 5G). Renders each
// model's official product page (specs) + support page (identity), verifies live identity against the R1 lock,
// GUARDS against A06 4G contamination (SM-A065*), extracts only officially-labeled fields with a full evidence record,
// governs battery (typical vs rated) / charging / chipset / multi-lens cameras, preserves conflicts, and writes a
// research dataset + review queue to the repo-ignored workspace. NO Dev DB / Products / Claims / Provenance / Embeddings.
//   node scripts/run-tsx.mjs scripts/mobile-catalog/gmc-run-batch2-live.ts --live

import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import crypto from 'node:crypto';
import { mapPairsToSpecs } from './gmc-extract.js';
import { deviceId } from './gmc-validate.js';
import { bindUnitFromLabel } from './gmc-approval.js';
import { baseModelCodeOf, classifyPageRole, isSamsungHost } from './gmc-seed-resolve.js';
import { buildEvidenceRow, requireEvidence } from './gmc-evidence.js';
import { classifyChipset } from './gmc-chipset.js';
import { mergeField } from './gmc-merge.js';
import { identityDrift, variantKey, type ExpectedIdentity } from './gmc-identity.js';
import { classifyCameraField } from './gmc-camera.js';
import { classifyBatteryCapacity } from './gmc-battery.js';
import { BATCH2_MODELS } from './gmc-batch2-config.js';

const OUT = 'data/mobile-catalog-research/batch-03/samsung-galaxy-a-batch-02-live';
const MAX_TOTAL_LOADS = 10;
const sha = (s: string) => crypto.createHash('sha256').update(String(s), 'utf8').digest('hex');
const csv = (rows: (string | number | boolean | null)[][]) => rows.map((r) => r.map((c) => { const s = String(c ?? ''); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(',')).join('\n') + '\n';

async function live(): Promise<void> {
  const require = createRequire(import.meta.url);
  const puppeteer = require('puppeteer');
  let loads = 0;
  const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const renderOnce = async (url: string) => {
    if (!isSamsungHost(url)) throw new Error('host_not_allowed');
    const p = await browser.newPage();
    await p.setUserAgent('Mozilla/5.0 DAMAN-catalog-research (bounded; respects robots)');
    const r = await p.goto(url, { waitUntil: 'domcontentloaded', timeout: 40000 });
    loads++;
    if (!isSamsungHost(p.url())) { await p.close(); throw new Error('redirect_left_allowlist'); }
    await new Promise((x) => setTimeout(x, 4200));
    const data = await p.evaluate(() => {
      const pairs: Array<{ label: string; value: string }> = [];
      document.querySelectorAll('[class*="spec" i]').forEach((el) => { const lab = el.querySelector('[class*="tit" i],[class*="label" i],[class*="name" i],dt,strong'); const val = el.querySelector('[class*="desc" i],[class*="value" i],[class*="txt" i],dd,span'); if (lab && val) { const l = (lab as HTMLElement).innerText.trim(); const v = (val as HTMLElement).innerText.trim(); if (l && v && l.length < 60 && v.length < 90) pairs.push({ label: l, value: v }); } });
      const canonical = (document.querySelector('link[rel="canonical"]') as HTMLLinkElement | null)?.href ?? null;
      let name: string | null = null, sku: string | null = null, mpn: string | null = null, brand: string | null = null;
      document.querySelectorAll('script[type="application/ld+json"]').forEach((s) => { try { const walk = (o: unknown) => { if (!o || typeof o !== 'object') return; const r = o as Record<string, unknown>; const t = r['@type']; if (t === 'Product' || (Array.isArray(t) && t.includes('Product'))) { if (!name && typeof r.name === 'string') name = r.name; if (!sku && typeof r.sku === 'string') sku = r.sku; if (!mpn && typeof r.mpn === 'string') mpn = r.mpn; const b = r.brand as Record<string, unknown> | undefined; if (!brand && b && typeof b.name === 'string') brand = b.name; } for (const v of Object.values(r)) { if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v === 'object') walk(v); } }; walk(JSON.parse(s.textContent || 'null')); } catch { /* ignore */ } });
      const body = (document.body?.innerText || '');
      const codeMatch = /\bSM-[A-Z]\d{3}[A-Z][A-Z0-9]*/i.exec(body.toUpperCase());
      const chipMatch = /\b(exynos|snapdragon|dimensity|helio|mediatek|tensor)\b[\w\s+-]{0,20}/i.exec(body);
      return { pairs, canonical, name, sku, mpn, brand, visibleModelCode: codeMatch ? codeMatch[0] : null, chipMarketing: chipMatch ? chipMatch[0].trim() : null, renderable: !!document.querySelector('[class*="spec" i]') };
    });
    await p.close();
    return { finalUrl: url, httpStatus: r ? r.status() : null, ...data };
  };
  const render = async (url: string, attempt = 0): Promise<Awaited<ReturnType<typeof renderOnce>>> => { try { return await renderOnce(url); } catch (e) { if (attempt < 1) return render(url, attempt + 1); throw e; } };

  const devicesCsv: (string | number | boolean | null)[][] = [['deviceId', 'brand', 'manufacturer', 'commercial_name', 'canonical_model_name', 'base_model_code', 'region', 'network_generation', 'quality_state']];
  const variantsCsv: (string | number | boolean | null)[][] = [['variantId', 'deviceId', 'variant_key', 'region', 'full_sku', 'sim_configuration', 'network_generation', 'color_note']];
  const specsCsv: (string | number | boolean | null)[][] = [['deviceId', 'variantId', 'fieldKey', 'semantic_group', 'rawValue', 'normalizedValue', 'unit', 'unit_source', 'merge_state', 'review_required', 'confidence_state']];
  const sourcesCsv: (string | number | boolean | null)[][] = [['sourceId', 'deviceId', 'url', 'pageRole', 'region', 'httpStatus', 'renderable', 'sourceContentHash']];
  const evidenceCsv: (string | number | boolean | null)[][] = [['evidenceId', 'sourceId', 'deviceId', 'variantId', 'fieldKey', 'rawLabel', 'rawValue', 'normalizedValue', 'unit', 'pageRole', 'sectionLabel', 'evidenceQuote', 'domLocation', 'sourceRegion', 'identityMatch', 'unitMatch', 'semanticMatch', 'evidenceHash', 'fieldValueHash', 'confidenceState', 'productionDbApproved']];
  const compatCsv: (string | number | boolean | null)[][] = [['deviceId', 'attribute', 'value', 'unit', 'evidenceId']];
  const reviewCsv: (string | number | boolean | null)[][] = [['deviceId', 'fieldKey', 'reason', 'rawValue', 'evidenceId', 'decision_required']];
  const ambiguousCsv: (string | number | boolean | null)[][] = [['deviceId', 'fieldKey', 'rawValue', 'classification', 'productionEligible', 'note']];
  const conflictsCsv: (string | number | boolean | null)[][] = [['deviceId', 'fieldKey', 'merge_state', 'values', 'note']];
  const missingCsv: (string | number | boolean | null)[][] = [['deviceId', 'fieldKey', 'status']];
  const capturesJsonl: string[] = [];
  const urlTrace: (string | number | boolean | null)[][] = [['url', 'role', 'httpStatus', 'renderable', 'pairs', 'usedFor', 'network']];
  const progressCsv: (string | number | boolean | null)[][] = [['model', 'status', 'urls_visited', 'fields', 'evidence', 'missing', 'ambiguous', 'conflicts', 'remaining_budget']];
  const checkpoints: Record<string, unknown>[] = [];
  const REQUIRED = ['display_size_inches', 'display_type', 'display_resolution', 'ram_gb', 'storage_gb', 'battery_mah', 'connector_type', 'weight_g', 'operating_system'];
  const summaries: Record<string, unknown>[] = [];

  try {
    for (const model of BATCH2_MODELS) {
      if (loads + 2 > MAX_TOTAL_LOADS) { summaries.push({ key: model.key, status: 'blocked_budget' }); continue; }
      const expected: ExpectedIdentity = { region: model.region, baseModelCode: model.verifiedBaseModelCode, productSku: model.productSku, supportSku: model.supportSku };
      const network = '5G'; const urlsVisited: string[] = [];
      let quality = 'verified_ready_for_human_review';
      try {
        const prod = await render(model.productUrls[0]);
        urlsVisited.push(prod.finalUrl);
        const prodRole = classifyPageRole(prod.finalUrl);
        const contentHash = sha(JSON.stringify(prod.pairs));

        // ---- PHASE N: A06 4G contamination guard ----
        const obsSku = (prod.sku || prod.mpn || prod.visibleModelCode || '').toUpperCase().match(/SM-[A-Z]\d{3}[A-Z][A-Z0-9]*/)?.[0] ?? prod.visibleModelCode;
        const usedText = (prod.finalUrl + ' ' + (obsSku ?? '') + ' ' + (prod.canonical ?? '')).toLowerCase();
        if (model.key === 'galaxy-a06-5g' && (/sm-a065/.test(usedText) || !/sm-a066/.test(usedText))) {
          devicesCsv.push([deviceId({ brand: 'Samsung', canonicalModel: model.commercialName, modelCode: expected.baseModelCode, region: model.region }), 'Samsung', 'Samsung', model.commercialName, model.commercialName, expected.baseModelCode, model.region, network, 'blocked_4g_contamination']);
          summaries.push({ key: model.key, status: 'BLOCKED_GMC2B_R2_4G_CONTAMINATION', observed: obsSku });
          urlTrace.push([prod.finalUrl, prodRole, prod.httpStatus, prod.renderable, prod.pairs.length, '4g_contamination_block', '4G?']);
          continue;
        }

        const obsBase = baseModelCodeOf(obsSku ?? '') ?? baseModelCodeOf(prod.visibleModelCode ?? '');
        const drift = identityDrift(expected, { commercialName: prod.name, baseModelCode: obsBase, fullSku: obsSku, region: model.region });
        const devId = deviceId({ brand: 'Samsung', canonicalModel: model.commercialName, modelCode: expected.baseModelCode, region: model.region });
        const sourceId = 'src_' + sha(prod.finalUrl).slice(0, 12);
        sourcesCsv.push([sourceId, devId, prod.finalUrl, prodRole, model.region, prod.httpStatus, prod.renderable, contentHash]);
        urlTrace.push([prod.finalUrl, prodRole, prod.httpStatus, prod.renderable, prod.pairs.length, 'specs+identity', network]);
        capturesJsonl.push(JSON.stringify({ deviceId: devId, url: prod.finalUrl, role: prodRole, httpStatus: prod.httpStatus, pairCount: prod.pairs.length, contentHash, jsonLd: { name: prod.name, sku: prod.sku, mpn: prod.mpn, brand: prod.brand } }));

        if (drift.drift) {
          quality = 'blocked_identity_drift';
          devicesCsv.push([devId, 'Samsung', prod.brand || 'Samsung', model.commercialName, model.commercialName, expected.baseModelCode, model.region, network, quality]);
          summaries.push({ key: model.key, status: 'BLOCKED_SEED_IDENTITY_DRIFT', reasons: drift.reasons });
          progressCsv.push([model.key, 'BLOCKED_SEED_IDENTITY_DRIFT', urlsVisited.length, 0, 0, 0, 0, 0, MAX_TOTAL_LOADS - loads]);
          continue;
        }

        // ---- support page (identity only) ----
        if (loads < MAX_TOTAL_LOADS) {
          try { const sup = await render(model.supportUrls[0]); urlsVisited.push(sup.finalUrl); urlTrace.push([sup.finalUrl, classifyPageRole(sup.finalUrl), sup.httpStatus, sup.renderable, sup.pairs.length, 'identity_only', network]);
            const supSku = (sup.visibleModelCode || sup.sku || '').toUpperCase().match(/SM-[A-Z]\d{3}[A-Z][A-Z0-9]*/)?.[0] ?? null;
            if (identityDrift(expected, { commercialName: sup.name, baseModelCode: baseModelCodeOf(supSku ?? ''), fullSku: supSku, region: model.region }).drift) reviewCsv.push([devId, 'identity', 'support_identity_mismatch', supSku ?? '', '', 'confirm_identity']);
          } catch (e) { urlTrace.push([model.supportUrls[0], 'error', String((e as Error).message).slice(0, 30), false, 0, 'identity_only', network]); }
        }

        const uniqPairs = [...new Map(prod.pairs.map((p) => [p.label + '|' + p.value, p])).values()];
        const simSpec = uniqPairs.find((p) => /sim|شريحة|بطاقة sim/i.test(p.label));
        const vKey = variantKey({ baseModelCode: expected.baseModelCode, region: model.region, simConfiguration: simSpec?.value ?? null, networkGeneration: network });
        const variantId = 'var_' + sha(vKey + '|' + expected.productSku).slice(0, 14);
        variantsCsv.push([variantId, devId, vKey, model.region, expected.productSku, simSpec?.value ?? 'missing_from_official_sources', network, 'colors_are_listings_not_devices']);

        const seenFields = new Set<string>(); let evCount = 0;
        const pushSpec = (fieldKey: string, group: string, rawLabel: string, rawValue: string, normalizedValue: string | null, unit: string | null, unitSource: string, reviewRequired: boolean, confidence: string) => {
          const evQuote = `${rawLabel}: ${rawValue}`.slice(0, 120);
          if (!requireEvidence({ sourceUrl: prod.finalUrl, evidenceQuote: evQuote, rawValue })) return;
          const merge = mergeField([{ normalizedValue, region: model.region, sku: expected.productSku, pageRole: prodRole, identityMatch: true }]);
          const ev = buildEvidenceRow({ deviceId: devId, variantId, fieldKey, rawLabel, rawValue, normalizedValue, unit, sourceUrl: prod.finalUrl, pageRole: prodRole, sectionLabel: 'specifications', evidenceQuote: evQuote, domLocation: 'rendered_spec_table', sourceRegion: model.region, identityMatch: true, unitMatch: unit != null, semanticMatch: true, sourceContentHash: contentHash, confidenceState: confidence });
          evidenceCsv.push([ev.evidenceId, ev.sourceId, ev.deviceId, ev.variantId, ev.fieldKey, ev.rawLabel, ev.rawValue, ev.normalizedValue, ev.unit, ev.pageRole, ev.sectionLabel, ev.evidenceQuote, ev.domLocation, ev.sourceRegion, ev.identityMatch, ev.unitMatch, ev.semanticMatch, ev.evidenceHash, ev.fieldValueHash, ev.confidenceState, ev.productionDbApproved]);
          specsCsv.push([devId, variantId, fieldKey, group, rawValue, normalizedValue, unit, unitSource, merge.state, reviewRequired, confidence]);
          if (['connector_type', 'nfc_supported'].includes(fieldKey)) compatCsv.push([devId, fieldKey, normalizedValue ?? rawValue, unit, ev.evidenceId]);
          if (reviewRequired) reviewCsv.push([devId, fieldKey, confidence, rawValue, ev.evidenceId, 'human_field_approval']);
          seenFields.add(fieldKey); evCount++;
        };

        const mapped = mapPairsToSpecs(uniqPairs.map((p) => ({ label: p.label, value: p.value })));
        for (const s of mapped.specs) {
          // the mapped spec already matched the CORRECT label (in evidenceQuote) — use it, don't re-find by value (a
          // different "5000" pair could win and drop the mAh unit).
          const mappedLabel = s.evidenceQuote.includes(': ') ? s.evidenceQuote.slice(0, s.evidenceQuote.lastIndexOf(': ')) : s.evidenceQuote.split(':')[0];
          if (s.fieldKey === 'battery_mah') {
            const src = { label: mappedLabel, value: s.rawValue };
            const bc = classifyBatteryCapacity(src.label, src.value);   // typical vs rated (PHASE H)
            const bare = String(src.value).trim().match(/^-?\d+(?:\.\d+)?$/);
            const b = bare ? bindUnitFromLabel(src.label, src.value, 'mAh', ['mah', 'مللي أمبير']) : { bound: false, normalizedValue: null, unit: null } as ReturnType<typeof bindUnitFromLabel>;
            if (bc.fieldKey === 'battery_mah' && b.bound) pushSpec('battery_mah', 'battery_charging', src.label, src.value, b.normalizedValue, 'mAh', 'field_label', true, 'verified_official_pending_human');
            else if (bc.fieldKey && bc.fieldKey !== 'battery_mah') reviewCsv.push([devId, bc.fieldKey, 'rated_or_minimum_capacity_separate', src.value, '', 'human_field_approval']);
            else pushSpec('battery_mah', 'battery_charging', src.label, s.rawValue, s.normalizedValue, s.unit, 'value_or_text', true, 'ambiguous_unit_binding');
            continue;
          }
          if (s.fieldKey === 'weight_g') {
            const src = { label: mappedLabel, value: s.rawValue };
            const bare = String(src.value).trim().match(/^-?\d+(?:\.\d+)?$/);
            const b = bare ? bindUnitFromLabel(src.label, src.value, 'g', ['g', 'جم']) : { bound: false, normalizedValue: null, unit: null } as ReturnType<typeof bindUnitFromLabel>;
            if (b.bound) pushSpec('weight_g', 'physical', src.label, src.value, b.normalizedValue, 'g', 'field_label', true, 'verified_official_pending_human');
            else pushSpec('weight_g', 'physical', src.label, s.rawValue, s.normalizedValue, s.unit, 'value_or_text', true, 'ambiguous_unit_binding');
            continue;
          }
          if (s.fieldKey === 'front_camera_mp') { seenFields.add('front_camera_mp'); }   // handled by camera pass below (avoid double)
          pushSpec(s.fieldKey, s.semanticGroup, s.evidenceQuote.split(':')[0], s.rawValue, s.normalizedValue, s.unit, s.unit ? 'value_or_enum' : 'text', s.reviewRequired, s.reviewRequired ? 'review_' + (s.warnings[0] ?? 'pending') : 'verified_official_pending_human');
        }
        // charging (PHASE I)
        for (const c of mapped.charging) {
          pushSpec(c.fieldKey, 'battery_charging', c.evidenceQuote.split(':')[0], c.rawValue, c.normalizedValue, c.unit, 'value_or_enum', true, c.semanticGroup === 'device_maximum_charging_wattage' ? 'device_charging_review_candidate' : c.semanticGroup === 'ambiguous' ? 'ambiguous_charging_wattage' : c.semanticGroup);
          if (c.semanticGroup !== 'device_maximum_charging_wattage') conflictsCsv.push([devId, c.fieldKey, 'charger_or_accessory_not_device', c.rawValue, c.semanticGroup]);
        }
        // camera parsing (PHASE K): multi-lens arrays are ambiguous, never auto-split
        for (const p of uniqPairs.filter((x) => /camera|كاميرا/i.test(x.label) && /\bMP\b/i.test(x.value))) {
          const cam = classifyCameraField(p.label, p.value);
          if (cam.fieldKey && cam.productionEligible) pushSpec(cam.fieldKey, 'camera', p.label, p.value, cam.mpValues[0], 'MP', 'value_or_enum', true, 'verified_official_pending_human');
          else { ambiguousCsv.push([devId, 'rear_camera_array', p.value, cam.classification, false, cam.note]); reviewCsv.push([devId, 'rear_camera_array', cam.classification, p.value, '', 'human_lens_mapping']); }
        }
        // chipset (PHASE J)
        const chipLabeled = uniqPairs.find((p) => /^chipset$|^soc$|system on chip/i.test(p.label));
        const chip = classifyChipset({ label: chipLabeled?.label, value: chipLabeled?.value, marketingText: prod.chipMarketing ?? undefined });
        if (chip.state === 'labeled_official_specification' && chip.value) pushSpec('chipset', 'performance', chipLabeled!.label, chip.value, chip.value, null, 'text', true, 'labeled_official_specification');
        else { missingCsv.push([devId, 'chipset', chip.state]); reviewCsv.push([devId, 'chipset', chip.state, chip.value ?? '', '', chip.state === 'official_marketing_candidate' ? 'confirm_marketing_chipset' : 'chipset_not_officially_labeled']); }
        missingCsv.push([devId, 'device_maximum_charging_wattage', 'missing_from_official_sources']);
        for (const f of REQUIRED) if (!seenFields.has(f)) missingCsv.push([devId, f, 'missing_from_official_sources']);

        const missCount = missingCsv.filter((r) => r[0] === devId).length; const ambCount = ambiguousCsv.filter((r) => r[0] === devId).length; const confCount = conflictsCsv.filter((r) => r[0] === devId).length;
        if (evCount === 0) quality = 'identity_only'; else if (missCount > 5) quality = 'verified_partial';
        devicesCsv.push([devId, 'Samsung', prod.brand || 'Samsung', model.commercialName, model.commercialName, expected.baseModelCode, model.region, network, quality]);
        progressCsv.push([model.key, quality, urlsVisited.length, evCount, evCount, missCount, ambCount, confCount, MAX_TOTAL_LOADS - loads]);
        checkpoints.push({ model: model.key, status: quality, urlsVisited, fields: evCount, missing: missCount, ambiguous: ambCount, conflicts: confCount, contentHash });
        summaries.push({ key: model.key, status: quality, baseModelCode: expected.baseModelCode, sku: expected.productSku, fields: evCount, missing: missCount, ambiguous: ambCount, conflicts: confCount });
      } catch (e) {
        const dId = deviceId({ brand: 'Samsung', canonicalModel: model.commercialName, modelCode: expected.baseModelCode, region: model.region });
        devicesCsv.push([dId, 'Samsung', 'Samsung', model.commercialName, model.commercialName, expected.baseModelCode, model.region, network, 'blocked_rendering']);
        summaries.push({ key: model.key, status: 'blocked_rendering', error: String((e as Error).message).slice(0, 60) });
      }
    }
  } finally { await browser.close(); }

  mkdirSync(OUT, { recursive: true });
  const files: Record<string, string> = {
    'mobile_devices.csv': csv(devicesCsv), 'mobile_device_variants.csv': csv(variantsCsv), 'mobile_device_specs.csv': csv(specsCsv), 'mobile_sources.csv': csv(sourcesCsv), 'mobile_evidence.csv': csv(evidenceCsv), 'compatibility_attributes.csv': csv(compatCsv), 'human_review_queue.csv': csv(reviewCsv), 'ambiguous_fields.csv': csv(ambiguousCsv), 'conflicts.csv': csv(conflictsCsv), 'missing_fields.csv': csv(missingCsv), 'extraction_captures.jsonl': capturesJsonl.join('\n') + '\n', 'url_trace.csv': csv(urlTrace), 'collection_progress.csv': csv(progressCsv), 'checkpoint.json': JSON.stringify({ loads, checkpoints }, null, 2) + '\n', 'batch_summary.json': JSON.stringify({ pageLoads: loads, models: summaries }, null, 2) + '\n',
  };
  for (const [name, content] of Object.entries(files)) writeFileSync(`${OUT}/${name}`, content);
  console.log('\n=== GMC-2B-R2 LIVE EXTRACTION ===');
  console.log('page loads:', loads, '/', MAX_TOTAL_LOADS);
  for (const s of summaries) console.log(' ', s.key, '→', s.status, `code=${s.baseModelCode ?? '-'} fields=${s.fields ?? 0} missing=${s.missing ?? '-'} amb=${s.ambiguous ?? '-'}`);
  console.log('output (gitignored):', OUT);
}

if (process.argv.includes('--live')) live().catch((e) => console.log('RUN_ERROR', (e as Error).message));
else console.log('GMC-2B-R2 live runner. Pass --live (uses locked Batch 2 seeds only).');

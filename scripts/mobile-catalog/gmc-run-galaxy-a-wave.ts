// GMC WAVE — accelerated governed extraction over the ENTIRE resolvable Samsung Galaxy A registry in one pass. For
// each model it renders the official product page (specs) + support page (identity), verifies the base-code family,
// guards A15 (A15 5G = SM-A156 accepted; ANY SM-A155/4G leak blocks; no A15 token allowed under non-A15 models),
// extracts officially-labeled fields with a full evidence record, AUTO-APPROVES the closed safe-field set (research
// only), keeps everything else review-only, preserves conflicts, and writes ONE unified dataset. NO Dev DB / Products /
// Claims / Provenance / Embeddings. Bounded to 40 page loads.
//   node scripts/run-tsx.mjs scripts/mobile-catalog/gmc-run-galaxy-a-wave.ts --live

import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import crypto from 'node:crypto';
import { mapPairsToSpecs } from './gmc-extract.js';
import { deviceId } from './gmc-validate.js';
import { bindUnitFromLabel } from './gmc-approval.js';
import { buildBatchApproval } from './gmc-batch-approval.js';
import { baseModelCodeOf, classifyPageRole, isSamsungHost } from './gmc-seed-resolve.js';
import { buildEvidenceRow, requireEvidence } from './gmc-evidence.js';
import { classifyChipset } from './gmc-chipset.js';
import { classifyCameraField } from './gmc-camera.js';
import { classifyBatteryCapacity } from './gmc-battery.js';
import { isAutoApprovable } from './gmc-auto-approve.js';
import { detectA15Contamination } from './gmc-a15-guard.js';
import { GALAXY_A_WAVE_MODELS, A15_IDENTITY_RESOLUTION, WAVE_DEFERRED } from './gmc-galaxy-a-master.js';

const OUT = 'data/mobile-catalog-research/samsung-galaxy-a-complete-wave';
const BATCH_ID = 'galaxy_a_wave';
const MAX_TOTAL_LOADS = 40;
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
    const r = await p.goto(url, { waitUntil: 'domcontentloaded', timeout: 40000 }); loads++;
    const finalUrl = p.url();
    if (!isSamsungHost(finalUrl)) { await p.close(); throw new Error('redirect_left_allowlist'); }
    await new Promise((x) => setTimeout(x, 4000));
    const data = await p.evaluate(() => {
      const pairs: Array<{ label: string; value: string }> = [];
      document.querySelectorAll('[class*="spec" i]').forEach((el) => { const lab = el.querySelector('[class*="tit" i],[class*="label" i],[class*="name" i],dt,strong'); const val = el.querySelector('[class*="desc" i],[class*="value" i],[class*="txt" i],dd,span'); if (lab && val) { const l = (lab as HTMLElement).innerText.trim(); const v = (val as HTMLElement).innerText.trim(); if (l && v && l.length < 60 && v.length < 90) pairs.push({ label: l, value: v }); } });
      const canonical = (document.querySelector('link[rel="canonical"]') as HTMLLinkElement | null)?.href ?? null;
      let name: string | null = null, sku: string | null = null, brand: string | null = null;
      document.querySelectorAll('script[type="application/ld+json"]').forEach((s) => { try { const walk = (o: unknown) => { if (!o || typeof o !== 'object') return; const r = o as Record<string, unknown>; const t = r['@type']; if (t === 'Product' || (Array.isArray(t) && t.includes('Product'))) { if (!name && typeof r.name === 'string') name = r.name; if (!sku && typeof r.sku === 'string') sku = r.sku; const b = r.brand as Record<string, unknown> | undefined; if (!brand && b && typeof b.name === 'string') brand = b.name; } for (const v of Object.values(r)) { if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v === 'object') walk(v); } }; walk(JSON.parse(s.textContent || 'null')); } catch { /* ignore */ } });
      const body = (document.body?.innerText || '');
      const code = /\bSM-[A-Z]\d{3}[A-Z][A-Z0-9]*/i.exec(body.toUpperCase());
      const chip = /\b(exynos|snapdragon|dimensity|helio|mediatek|tensor)\b[\w\s+-]{0,20}/i.exec(body);
      return { pairs, canonical, name, sku, brand, visibleModelCode: code ? code[0] : null, chipMarketing: chip ? chip[0].trim() : null, renderable: !!document.querySelector('[class*="spec" i]'), finalUrl: location.href, redirGeneric: /all-smartphones|\/smartphones\/?$/.test(location.href) };
    });
    await p.close();
    return { finalUrl, ...data };
  };
  const render = async (url: string, attempt = 0): Promise<Awaited<ReturnType<typeof renderOnce>>> => { try { return await renderOnce(url); } catch (e) { if (attempt < 1) return render(url, attempt + 1); throw e; } };

  const devicesCsv: (string | number | boolean | null)[][] = [['deviceId', 'commercial_name', 'base_model_code', 'network_generation', 'region', 'quality_state', 'spec_count', 'approved_count', 'review_count', 'missing_count', 'conflict_count']];
  const variantsCsv: (string | number | boolean | null)[][] = [['variantId', 'deviceId', 'region', 'full_sku', 'network_generation', 'note']];
  const specsCsv: (string | number | boolean | null)[][] = [['deviceId', 'fieldKey', 'rawValue', 'normalizedValue', 'unit', 'unit_source', 'confidence_state', 'route']];
  const sourcesCsv: (string | number | boolean | null)[][] = [['sourceId', 'deviceId', 'url', 'pageRole', 'region', 'sourceContentHash']];
  const evidenceCsv: (string | number | boolean | null)[][] = [['evidenceId', 'deviceId', 'fieldKey', 'rawLabel', 'rawValue', 'normalizedValue', 'unit', 'evidenceHash', 'fieldValueHash', 'confidenceState', 'productionDbApproved']];
  const approvalsCsv: (string | number | boolean | null)[][] = [['approvalId', 'batchId', 'deviceId', 'baseModelCode', 'fieldKey', 'normalizedValue', 'unit', 'unitSource', 'evidenceHash', 'fieldValueHash', 'sourceContentHash', 'approvalState', 'approvalScope', 'productionDbApproved']];
  const locksCsv: (string | number | boolean | null)[][] = [['approvalId', 'deviceId', 'fieldKey', 'evidenceHash', 'evidence_locked']];
  const reviewCsv: (string | number | boolean | null)[][] = [['deviceId', 'fieldKey', 'reason', 'rawValue']];
  const ambiguousCsv: (string | number | boolean | null)[][] = [['deviceId', 'fieldKey', 'rawValue', 'classification']];
  const conflictsCsv: (string | number | boolean | null)[][] = [['deviceId', 'fieldKey', 'note', 'value']];
  const missingCsv: (string | number | boolean | null)[][] = [['deviceId', 'fieldKey', 'status']];
  const blockedCsv: (string | number | boolean | null)[][] = [['model', 'reason', 'detail']];
  const regionCsv: (string | number | boolean | null)[][] = [['model', 'region', 'decision']];
  const progressCsv: (string | number | boolean | null)[][] = [['model', 'status', 'loads_after', 'remaining_budget']];
  const checkpoints: Record<string, unknown>[] = [];
  const summaries: Record<string, unknown>[] = [];
  const SAFE_ENUM = new Set(['connector_type', 'usb_standard', 'nfc_supported']);

  try {
    for (const model of GALAXY_A_WAVE_MODELS) {
      if (loads + 1 > MAX_TOTAL_LOADS) { blockedCsv.push([model.commercialName, 'wave_budget_exhausted', `loads=${loads}`]); summaries.push({ key: model.key, status: 'blocked_budget' }); continue; }
      const devId = deviceId({ brand: 'Samsung', canonicalModel: model.commercialName, modelCode: model.expectedModelFamily + 'E', region: model.region });
      try {
        const prod = await render(model.productUrl);
        if (prod.redirGeneric || !prod.renderable) { blockedCsv.push([model.commercialName, 'product_page_redirect_or_empty', prod.finalUrl]); regionCsv.push([model.commercialName, model.region, 'product_unavailable_generic_redirect']); summaries.push({ key: model.key, status: 'blocked_no_live_product' }); progressCsv.push([model.key, 'blocked_no_live_product', loads, MAX_TOTAL_LOADS - loads]); continue; }
        const obsSku = (prod.sku || prod.visibleModelCode || '').toUpperCase().match(/SM-[A-Z]\d{3}[A-Z][A-Z0-9]*/)?.[0] ?? prod.visibleModelCode;
        const obsBase = baseModelCodeOf(obsSku ?? '');
        const usedText = (prod.finalUrl + ' ' + (obsSku ?? '') + ' ' + (prod.canonical ?? '')).toLowerCase();

        // A15 governance: for the A15 5G model, a SM-A155 (4G) leak blocks; for every OTHER model any A15 token blocks.
        const a15Bad = model.key === 'galaxy-a15-5g' ? /sm-a155/.test(usedText) : detectA15Contamination(usedText).contaminated;
        if (a15Bad) { blockedCsv.push([model.commercialName, 'a15_contamination', obsSku ?? '']); summaries.push({ key: model.key, status: 'BLOCKED_A15_CONTAMINATION' }); progressCsv.push([model.key, 'blocked_a15', loads, MAX_TOTAL_LOADS - loads]); continue; }
        // family match (identity lock)
        if (!obsBase || !obsBase.toUpperCase().startsWith(model.expectedModelFamily)) { blockedCsv.push([model.commercialName, 'identity_drift', `${obsBase ?? 'none'}!=${model.expectedModelFamily}`]); summaries.push({ key: model.key, status: 'BLOCKED_IDENTITY_DRIFT' }); progressCsv.push([model.key, 'blocked_drift', loads, MAX_TOTAL_LOADS - loads]); continue; }

        const prodRole = classifyPageRole(prod.finalUrl);
        const contentHash = sha(JSON.stringify(prod.pairs));
        const sourceId = 'src_' + sha(prod.finalUrl).slice(0, 12);
        sourcesCsv.push([sourceId, devId, prod.finalUrl, prodRole, model.region, contentHash]);
        regionCsv.push([model.commercialName, model.region, 'product_and_support_same_region']);
        const variantId = 'var_' + sha(devId + '|' + (obsSku ?? '')).slice(0, 12);
        variantsCsv.push([variantId, devId, model.region, obsSku ?? '', model.networkGeneration, 'colors/storage are listings, not devices']);

        // support (identity confirmation only)
        if (model.supportUrl && loads < MAX_TOTAL_LOADS) { try { const sup = await render(model.supportUrl); const supBase = baseModelCodeOf((sup.visibleModelCode || sup.sku || '').toUpperCase().match(/SM-[A-Z]\d{3}[A-Z][A-Z0-9]*/)?.[0] ?? ''); if (supBase && !supBase.toUpperCase().startsWith(model.expectedModelFamily)) reviewCsv.push([devId, 'identity', 'support_family_mismatch', supBase]); } catch { /* support optional */ } }

        const uniqPairs = [...new Map(prod.pairs.map((p) => [p.label + '|' + p.value, p])).values()];
        const seen = new Set<string>(); let specCount = 0, approvedCount = 0, reviewCount = 0;
        const emit = (fieldKey: string, rawLabel: string, rawValue: string, normalizedValue: string | null, unit: string | null, unitSource: string, confidence: string) => {
          const evQuote = `${rawLabel}: ${rawValue}`.slice(0, 120);
          if (!requireEvidence({ sourceUrl: prod.finalUrl, evidenceQuote: evQuote, rawValue })) return;
          const ev = buildEvidenceRow({ deviceId: devId, variantId, fieldKey, rawLabel, rawValue, normalizedValue, unit, sourceUrl: prod.finalUrl, pageRole: prodRole, sectionLabel: 'specifications', evidenceQuote: evQuote, domLocation: 'rendered_spec_table', sourceRegion: model.region, identityMatch: true, unitMatch: unit != null, semanticMatch: true, sourceContentHash: contentHash, confidenceState: confidence });
          evidenceCsv.push([ev.evidenceId, devId, fieldKey, rawLabel, rawValue, normalizedValue, unit, ev.evidenceHash, ev.fieldValueHash, confidence, false]);
          const route = isAutoApprovable({ fieldKey, normalizedValue, confidenceState: confidence }) ? 'auto_approved' : 'review_only';
          specsCsv.push([devId, fieldKey, rawValue, normalizedValue, unit, unitSource, confidence, route]);
          if (route === 'auto_approved') {
            const a = buildBatchApproval({ batchId: BATCH_ID, deviceId: devId, variantId, baseModelCode: obsBase, fieldKey, rawLabel, rawValue, normalizedValue, unit, unitSource, normalizationMethod: unitSource === 'field_label' ? 'deterministic_label_value_pair' : 'enum_or_value', sourceId, evidenceId: ev.evidenceId, sourceUrl: prod.finalUrl, pageRole: prodRole, sectionLabel: 'specifications', domLocation: 'rendered_spec_table', sourceContentHash: contentHash, evidenceHash: ev.evidenceHash });
            approvalsCsv.push([a.approvalId, a.batchId, devId, obsBase, fieldKey, normalizedValue, unit ?? '', unitSource, ev.evidenceHash, a.fieldValueHash, contentHash, a.approvalState, a.approvalScope, 'false']);
            locksCsv.push([a.approvalId, devId, fieldKey, ev.evidenceHash, 'true']); approvedCount++;
          } else { reviewCsv.push([devId, fieldKey, confidence, rawValue]); reviewCount++; }
          seen.add(fieldKey); specCount++;
        };

        const mapped = mapPairsToSpecs(uniqPairs.map((p) => ({ label: p.label, value: p.value })));
        for (const s of mapped.specs) {
          const label = s.evidenceQuote.includes(': ') ? s.evidenceQuote.slice(0, s.evidenceQuote.lastIndexOf(': ')) : s.evidenceQuote.split(':')[0];
          if (s.fieldKey === 'battery_mah') {
            const bc = classifyBatteryCapacity(label, s.rawValue); const bare = String(s.rawValue).trim().match(/^-?\d+(?:\.\d+)?$/);
            const b = bare ? bindUnitFromLabel(label, s.rawValue, 'mAh', ['mah', 'مللي أمبير']) : { bound: false, normalizedValue: null };
            if (bc.fieldKey === 'battery_mah' && b.bound) emit('battery_mah', label, s.rawValue, b.normalizedValue, 'mAh', 'field_label', 'verified_official_pending_human');
            else if (bc.fieldKey && bc.fieldKey !== 'battery_mah') reviewCsv.push([devId, bc.fieldKey, 'rated_or_minimum_separate', s.rawValue]);
            else { reviewCsv.push([devId, 'battery_mah', 'ambiguous_runtime_value', s.rawValue]); reviewCount++; }
            continue;
          }
          if (s.fieldKey === 'weight_g') {
            const bare = String(s.rawValue).trim().match(/^-?\d+(?:\.\d+)?$/);
            const b = bare ? bindUnitFromLabel(label, s.rawValue, 'g', ['g', 'جم']) : { bound: false, normalizedValue: null };
            if (b.bound) emit('weight_g', label, s.rawValue, b.normalizedValue, 'g', 'field_label', 'verified_official_pending_human');
            else emit('weight_g', label, s.rawValue, s.normalizedValue, s.unit, 'value_or_text', 'ambiguous_unit_binding');
            continue;
          }
          emit(s.fieldKey, label, s.rawValue, s.normalizedValue, s.unit, SAFE_ENUM.has(s.fieldKey) ? 'value_or_enum' : (s.unit ? 'value_or_enum' : 'text'), s.reviewRequired ? 'review_' + (s.warnings[0] ?? 'pending') : 'verified_official_pending_human');
        }
        for (const c of mapped.charging) { reviewCsv.push([devId, c.fieldKey, c.semanticGroup === 'device_maximum_charging_wattage' ? 'device_charging_review' : 'charger_or_accessory', c.rawValue]); if (c.semanticGroup !== 'device_maximum_charging_wattage') conflictsCsv.push([devId, c.fieldKey, 'charger_not_device', c.rawValue]); reviewCount++; }
        for (const p of uniqPairs.filter((x) => /camera|كاميرا/i.test(x.label) && /\bMP\b/i.test(x.value))) { const cam = classifyCameraField(p.label, p.value); if (cam.fieldKey && cam.productionEligible) emit(cam.fieldKey, p.label, p.value, cam.mpValues[0], 'MP', 'value_or_enum', 'verified_official_pending_human'); else { ambiguousCsv.push([devId, 'rear_camera_array', p.value, cam.classification]); reviewCsv.push([devId, 'rear_camera_array', cam.classification, p.value]); reviewCount++; } }
        const chipLabeled = uniqPairs.find((p) => /^chipset$|^soc$|system on chip/i.test(p.label));
        const chip = classifyChipset({ label: chipLabeled?.label, value: chipLabeled?.value, marketingText: prod.chipMarketing ?? undefined });
        if (chip.state === 'labeled_official_specification' && chip.value) reviewCsv.push([devId, 'chipset', 'labeled_review_before_approval', chip.value]); else missingCsv.push([devId, 'chipset', chip.state]);
        missingCsv.push([devId, 'device_maximum_charging_wattage', 'missing_from_official_sources']);

        const missCount = missingCsv.filter((r) => r[0] === devId).length; const confCount = conflictsCsv.filter((r) => r[0] === devId).length;
        const quality = specCount === 0 ? 'identity_only' : approvedCount >= 6 ? 'verified_ready_for_human_review' : 'verified_partial';
        devicesCsv.push([devId, model.commercialName, obsBase, model.networkGeneration, model.region, quality, specCount, approvedCount, reviewCount, missCount, confCount]);
        progressCsv.push([model.key, quality, loads, MAX_TOTAL_LOADS - loads]);
        checkpoints.push({ model: model.key, deviceId: devId, baseModelCode: obsBase, region: model.region, specs: specCount, approved: approvedCount, review: reviewCount, contentHash });
        summaries.push({ key: model.key, status: quality, baseModelCode: obsBase, region: model.region, specs: specCount, approved: approvedCount, review: reviewCount, conflicts: confCount });
      } catch (e) { blockedCsv.push([model.commercialName, 'blocked_rendering', String((e as Error).message).slice(0, 50)]); summaries.push({ key: model.key, status: 'blocked_rendering' }); progressCsv.push([model.key, 'blocked_rendering', loads, MAX_TOTAL_LOADS - loads]); }
    }
  } finally { await browser.close(); }
  for (const d of WAVE_DEFERRED) blockedCsv.push([d.commercialName, 'deferred_no_confident_seed', d.reason]);

  mkdirSync(OUT, { recursive: true });
  const files: Record<string, string> = {
    'mobile_devices.csv': csv(devicesCsv), 'mobile_device_variants.csv': csv(variantsCsv), 'mobile_device_specs.csv': csv(specsCsv), 'mobile_sources.csv': csv(sourcesCsv), 'mobile_evidence.csv': csv(evidenceCsv), 'human_field_approvals.csv': csv(approvalsCsv), 'evidence_locks.csv': csv(locksCsv), 'review_only_fields.csv': csv(reviewCsv), 'ambiguous_fields.csv': csv(ambiguousCsv), 'conflicts.csv': csv(conflictsCsv), 'missing_fields.csv': csv(missingCsv), 'blocked_models.csv': csv(blockedCsv), 'regional_decisions.csv': csv(regionCsv), 'collection_progress.csv': csv(progressCsv),
    'checkpoint.json': JSON.stringify({ loads, checkpoints }, null, 2) + '\n',
    'catalog_summary.json': JSON.stringify({ batchId: BATCH_ID, pageLoads: loads, a15Identity: A15_IDENTITY_RESOLUTION, models: summaries }, null, 2) + '\n',
    'approval_manifest.json': JSON.stringify({ batchId: BATCH_ID, approvals: approvalsCsv.length - 1, locks: locksCsv.length - 1, autoApprovedFields: [...new Set(approvalsCsv.slice(1).map((r) => r[4]))] }, null, 2) + '\n',
  };
  for (const [n, c] of Object.entries(files)) writeFileSync(`${OUT}/${n}`, c);
  console.log('\n=== GALAXY A WAVE ===');
  console.log('page loads:', loads, '/', MAX_TOTAL_LOADS, '| devices:', devicesCsv.length - 1, '| approvals:', approvalsCsv.length - 1, '| blocked:', blockedCsv.length - 1);
  for (const s of summaries) console.log(' ', String(s.key).padEnd(16), '→', s.status, `${s.baseModelCode ?? ''} specs=${s.specs ?? 0} approved=${s.approved ?? 0}`);
  console.log('output (gitignored):', OUT);
}

if (process.argv.includes('--live')) live().catch((e) => console.log('RUN_ERROR', (e as Error).message));
else console.log('Galaxy A wave runner. Pass --live.');

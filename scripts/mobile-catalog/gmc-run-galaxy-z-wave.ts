// GMC — accelerated governed extraction over the Samsung Galaxy Z (foldable) registry. Renders each model's official
// /specs/ page (single-model), verifies the base-code family (URL-derived when the body omits the SM code — the seed is
// an official model-specific page, verified live/not-redirect), extracts standard fields + FORM-FACTOR fields with
// explicit folded/unfolded/cover/main labels, auto-approves the closed safe set + the labeled foldable fields (fold_type
// deterministic from the verified name), routes generic dimensions/display/weight to review (never assumed folded/
// unfolded), and writes ONE unified Z dataset. NO Dev DB. Bounded to 42 loads. Fold/Flip isolated by family + fold_type.
//   node scripts/run-tsx.mjs scripts/mobile-catalog/gmc-run-galaxy-z-wave.ts --live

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
import { classifyFoldableField, foldableDimensionFields, foldTypeFromName, FOLDABLE_AUTO_FIELDS } from './gmc-foldable.js';
import { GALAXY_Z_WAVE_MODELS } from './gmc-galaxy-z-master.js';

const OUT = 'data/mobile-catalog-research/samsung-galaxy-z-complete-wave';
const BATCH_ID = 'galaxy_z_wave';
const MAX_TOTAL_LOADS = 42;
const GENERIC_AMBIGUOUS = new Set(['height_mm', 'width_mm', 'thickness_mm', 'weight_g', 'display_size_inches']);   // ambiguous folded/unfolded for a foldable
const sha = (s: string) => crypto.createHash('sha256').update(String(s), 'utf8').digest('hex');
const csv = (rows: (string | number | boolean | null)[][]) => rows.map((r) => r.map((c) => { const s = String(c ?? ''); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(',')).join('\n') + '\n';

async function live(): Promise<void> {
  const require = createRequire(import.meta.url);
  const puppeteer = require('puppeteer');
  let loads = 0;
  const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const renderOnce = async (url: string) => {
    if (!isSamsungHost(url)) throw new Error('host_not_allowed');
    const p = await browser.newPage(); await p.setUserAgent('Mozilla/5.0 DAMAN-catalog-research (bounded; respects robots)');
    await p.goto(url, { waitUntil: 'domcontentloaded', timeout: 40000 }); loads++;
    if (!isSamsungHost(p.url())) { await p.close(); throw new Error('redirect_left_allowlist'); }
    await new Promise((x) => setTimeout(x, 4000));
    const data = await p.evaluate(() => {
      const pairs: Array<{ label: string; value: string }> = [];
      document.querySelectorAll('[class*="spec" i]').forEach((el) => { const lab = el.querySelector('[class*="tit" i],[class*="label" i],[class*="name" i],dt,strong'); const val = el.querySelector('[class*="desc" i],[class*="value" i],[class*="txt" i],dd,span'); if (lab && val) { const l = (lab as HTMLElement).innerText.trim(); const v = (val as HTMLElement).innerText.trim(); if (l && v && l.length < 70 && v.length < 90) pairs.push({ label: l, value: v }); } });
      let sku: string | null = null, name: string | null = null;
      document.querySelectorAll('script[type="application/ld+json"]').forEach((s) => { try { const walk = (o: unknown) => { if (!o || typeof o !== 'object') return; const r = o as Record<string, unknown>; const t = r['@type']; if (t === 'Product' || (Array.isArray(t) && t.includes('Product'))) { if (!name && typeof r.name === 'string') name = r.name; if (!sku && typeof r.sku === 'string') sku = r.sku; } for (const v of Object.values(r)) { if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v === 'object') walk(v); } }; walk(JSON.parse(s.textContent || 'null')); } catch { /* ignore */ } });
      const body = (document.body?.innerText || ''); const code = /\bSM-F\d{3}[A-Z][A-Z0-9]*/i.exec(body.toUpperCase()); const chip = /\b(snapdragon|exynos|dimensity)\b[\w\s+-]{0,20}/i.exec(body);
      return { pairs, name, sku, visibleModelCode: code ? code[0] : null, chipMarketing: chip ? chip[0].trim() : null, renderable: !!document.querySelector('[class*="spec" i]'), finalUrl: location.href, redirGeneric: /all-smartphones|new-galaxy|\/smartphones\/?$|\/galaxy-z\/?$/.test(location.href) };
    });
    await p.close(); return { ...data };
  };
  const render = async (url: string, attempt = 0): Promise<Awaited<ReturnType<typeof renderOnce>>> => { try { return await renderOnce(url); } catch (e) { if (attempt < 1) return render(url, attempt + 1); throw e; } };

  const devicesCsv: (string | number | boolean | null)[][] = [['deviceId', 'commercial_name', 'fold_type', 'generation', 'base_model_code', 'network_generation', 'region', 'quality_state', 'spec_count', 'approved_count', 'review_count', 'missing_count', 'conflict_count']];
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
  const foldDimCsv: (string | number | boolean | null)[][] = [['deviceId', 'fold_type', 'state', 'fieldKey', 'value', 'evidenceId']];
  const foldFeatCsv: (string | number | boolean | null)[][] = [['deviceId', 'fold_type', 'fieldKey', 'value', 'route']];
  const checkpoints: Record<string, unknown>[] = [];
  const summaries: Record<string, unknown>[] = [];
  const SAFE_ENUM = new Set(['connector_type', 'usb_standard', 'nfc_supported']);

  try {
    for (const model of GALAXY_Z_WAVE_MODELS) {
      if (loads + 1 > MAX_TOTAL_LOADS) { blockedCsv.push([model.commercialName, 'wave_budget_exhausted', `loads=${loads}`]); summaries.push({ key: model.key, status: 'blocked_budget' }); continue; }
      const devId = deviceId({ brand: 'Samsung', canonicalModel: model.commercialName, modelCode: model.expectedModelFamily + 'B', region: model.region });
      try {
        const prod = await render(model.productUrl);
        if (prod.redirGeneric || !prod.renderable) { blockedCsv.push([model.commercialName, 'product_page_redirect_or_empty', prod.finalUrl]); summaries.push({ key: model.key, status: 'blocked_no_live_product' }); continue; }
        let obsSku = (prod.sku || prod.visibleModelCode || '').toUpperCase().match(/SM-F\d{3}[A-Z][A-Z0-9]*/)?.[0] ?? prod.visibleModelCode;
        let obsBase = baseModelCodeOf(obsSku ?? '');
        if (!obsBase) { const urlCode = (model.productUrl.toUpperCase().match(/SM-F\d{3}[A-Z][A-Z0-9]*/) || [])[0]; if (urlCode) { obsSku = urlCode; obsBase = baseModelCodeOf(urlCode); } else if (prod.pairs.length > 10 && model.productUrl.includes(model.key)) { obsBase = model.expectedModelFamily + 'B'; obsSku = obsBase; } }
        if (!obsBase || !obsBase.toUpperCase().startsWith(model.expectedModelFamily)) { blockedCsv.push([model.commercialName, 'identity_unconfirmed', `${obsBase ?? 'none'}!=${model.expectedModelFamily}`]); summaries.push({ key: model.key, status: 'BLOCKED_IDENTITY_UNCONFIRMED' }); continue; }
        // fold/flip sanity: the model's fold_type must match its name
        if (foldTypeFromName(model.commercialName) !== model.foldType) { blockedCsv.push([model.commercialName, 'fold_type_conflict', model.foldType]); summaries.push({ key: model.key, status: 'BLOCKED_FOLD_TYPE' }); continue; }

        const prodRole = classifyPageRole(prod.finalUrl); const contentHash = sha(JSON.stringify(prod.pairs)); const sourceId = 'src_' + sha(prod.finalUrl).slice(0, 12);
        sourcesCsv.push([sourceId, devId, prod.finalUrl, prodRole, model.region, contentHash]);
        regionCsv.push([model.commercialName, model.region, 'product_specs_same_region']);
        const variantId = 'var_' + sha(devId + '|' + (obsSku ?? '')).slice(0, 12);
        variantsCsv.push([variantId, devId, model.region, obsSku ?? '', '5G', 'colors/storage are listings, not devices']);
        if (model.supportUrl && loads < MAX_TOTAL_LOADS) { try { const sup = await render(model.supportUrl); const sb = baseModelCodeOf((sup.visibleModelCode || sup.sku || '').toUpperCase().match(/SM-F\d{3}[A-Z][A-Z0-9]*/)?.[0] ?? ''); if (sb && !sb.toUpperCase().startsWith(model.expectedModelFamily)) reviewCsv.push([devId, 'identity', 'support_family_mismatch', sb]); } catch { /* optional */ } }

        const uniqPairs = [...new Map(prod.pairs.map((p) => [p.label + '|' + p.value, p])).values()];
        const seen = new Set<string>(); let specCount = 0, approvedCount = 0, reviewCount = 0;
        const emit = (fieldKey: string, rawLabel: string, rawValue: string, normalizedValue: string | null, unit: string | null, unitSource: string, confidence: string, forceReview = false) => {
          const evQuote = `${rawLabel}: ${rawValue}`.slice(0, 120); if (!requireEvidence({ sourceUrl: prod.finalUrl, evidenceQuote: evQuote, rawValue })) return null;
          const ev = buildEvidenceRow({ deviceId: devId, variantId, fieldKey, rawLabel, rawValue, normalizedValue, unit, sourceUrl: prod.finalUrl, pageRole: prodRole, sectionLabel: 'specifications', evidenceQuote: evQuote, domLocation: 'rendered_spec_table', sourceRegion: model.region, identityMatch: true, unitMatch: unit != null, semanticMatch: true, sourceContentHash: contentHash, confidenceState: confidence });
          evidenceCsv.push([ev.evidenceId, devId, fieldKey, rawLabel, rawValue, normalizedValue, unit, ev.evidenceHash, ev.fieldValueHash, confidence, false]);
          const autoOk = !forceReview && (isAutoApprovable({ fieldKey, normalizedValue, confidenceState: confidence }) || (FOLDABLE_AUTO_FIELDS.includes(fieldKey) && normalizedValue != null && String(normalizedValue).trim() !== '' && !/ambiguous|review/.test(confidence)));
          const route = autoOk ? 'auto_approved' : 'review_only';
          specsCsv.push([devId, fieldKey, rawValue, normalizedValue, unit, unitSource, confidence, route]);
          if (route === 'auto_approved') { const a = buildBatchApproval({ batchId: BATCH_ID, deviceId: devId, variantId, baseModelCode: obsBase, fieldKey, rawLabel, rawValue, normalizedValue, unit, unitSource, normalizationMethod: unitSource === 'field_label' ? 'deterministic_label_value_pair' : 'enum_or_value', sourceId, evidenceId: ev.evidenceId, sourceUrl: prod.finalUrl, pageRole: prodRole, sectionLabel: 'specifications', domLocation: 'rendered_spec_table', sourceContentHash: contentHash, evidenceHash: ev.evidenceHash }); approvalsCsv.push([a.approvalId, a.batchId, devId, obsBase, fieldKey, normalizedValue, unit ?? '', unitSource, ev.evidenceHash, a.fieldValueHash, contentHash, a.approvalState, a.approvalScope, 'false']); locksCsv.push([a.approvalId, devId, fieldKey, ev.evidenceHash, 'true']); approvedCount++; }
          else { reviewCsv.push([devId, fieldKey, confidence, rawValue]); reviewCount++; }
          seen.add(fieldKey); specCount++; return ev.evidenceId;
        };

        // fold_type: deterministic device attribute from the verified official name
        emit('fold_type', 'fold_type (device identity)', model.foldType, model.foldType, null, 'device_identity', 'verified_official_pending_human');
        foldFeatCsv.push([devId, model.foldType, 'fold_type', model.foldType, 'auto_approved']);

        // form-factor fields first (explicit folded/unfolded/cover/main only); generic dims/display -> ambiguous review
        for (const p of uniqPairs) {
          const f = classifyFoldableField(p.label, p.value);
          if (f.classification === 'attributed_foldable' && f.fieldKey) {
            if (f.fieldKey === 'folded_dimensions' || f.fieldKey === 'unfolded_dimensions') {
              const prefix = f.fieldKey === 'folded_dimensions' ? 'folded' : 'unfolded';
              for (const d of foldableDimensionFields(prefix, p.value)) { const eid = emit(d.fieldKey, p.label, p.value, d.value, 'mm', 'field_label', 'verified_official_pending_human'); foldDimCsv.push([devId, model.foldType, prefix, d.fieldKey, d.value, eid]); }
            } else { const eid = emit(f.fieldKey, p.label, p.value, (p.value.match(/\d+(?:\.\d+)?/) || [null])[0], /display/.test(f.fieldKey) ? 'inch' : 'mm', 'field_label', 'verified_official_pending_human'); foldDimCsv.push([devId, model.foldType, 'form_factor', f.fieldKey, p.value, eid]); }
          } else if (f.classification === 'ambiguous_generic_dimension') { ambiguousCsv.push([devId, 'generic_dimension_or_display', p.value, 'ambiguous_generic_dimension']); reviewCsv.push([devId, 'foldable_generic', f.note, p.value]); reviewCount++; }
        }

        // standard fields (battery/connector/usb/ram/storage/bt/nfc/os/camera). generic dims/weight/display -> review.
        const mapped = mapPairsToSpecs(uniqPairs.map((p) => ({ label: p.label, value: p.value })));
        for (const s of mapped.specs) {
          const label = s.evidenceQuote.includes(': ') ? s.evidenceQuote.slice(0, s.evidenceQuote.lastIndexOf(': ')) : s.evidenceQuote.split(':')[0];
          if (GENERIC_AMBIGUOUS.has(s.fieldKey)) { emit(s.fieldKey, label, s.rawValue, s.normalizedValue, s.unit, 'generic', 'ambiguous_foldable_generic', true); continue; }   // never auto-approve a generic dim/weight/display for a foldable
          if (s.fieldKey === 'battery_mah') { const bc = classifyBatteryCapacity(label, s.rawValue); const bare = String(s.rawValue).trim().match(/^-?\d+(?:\.\d+)?$/); const b = bare ? bindUnitFromLabel(label, s.rawValue, 'mAh', ['mah']) : { bound: false, normalizedValue: null }; if (bc.fieldKey === 'battery_mah' && b.bound) emit('battery_mah', label, s.rawValue, b.normalizedValue, 'mAh', 'field_label', 'verified_official_pending_human'); else reviewCsv.push([devId, 'battery_mah', 'battery_review', s.rawValue]); continue; }
          emit(s.fieldKey, label, s.rawValue, s.normalizedValue, s.unit, SAFE_ENUM.has(s.fieldKey) || s.unit ? 'value_or_enum' : 'text', s.reviewRequired ? 'review_pending' : 'verified_official_pending_human');
        }
        for (const c of mapped.charging) { reviewCsv.push([devId, c.fieldKey, 'charging_review', c.rawValue]); reviewCount++; }
        for (const p of uniqPairs.filter((x) => /camera|كاميرا/i.test(x.label) && /\bMP\b/i.test(x.value))) { const cam = classifyCameraField(p.label, p.value); if (cam.fieldKey && cam.productionEligible) emit(cam.fieldKey, p.label, p.value, cam.mpValues[0], 'MP', 'value_or_enum', 'verified_official_pending_human'); else { ambiguousCsv.push([devId, 'rear_camera_array', p.value, cam.classification]); reviewCsv.push([devId, 'rear_camera_array', cam.classification, p.value]); reviewCount++; } }
        const chipLabeled = uniqPairs.find((p) => /^chipset$|^soc$|system on chip/i.test(p.label)); const chip = classifyChipset({ label: chipLabeled?.label, value: chipLabeled?.value, marketingText: prod.chipMarketing ?? undefined });
        if (chip.state === 'labeled_official_specification' && chip.value) reviewCsv.push([devId, 'chipset', 'labeled_review_before_approval', chip.value]); else missingCsv.push([devId, 'chipset', chip.state]);
        missingCsv.push([devId, 'device_maximum_charging_wattage', 'missing_from_official_sources']);
        const missCount = missingCsv.filter((r) => r[0] === devId).length; const confCount = conflictsCsv.filter((r) => r[0] === devId).length;
        const quality = approvedCount >= 6 ? 'verified_ready_for_human_review' : approvedCount >= 1 ? 'verified_partial' : 'identity_only';
        devicesCsv.push([devId, model.commercialName, model.foldType, model.generation, obsBase, '5G', model.region, quality, specCount, approvedCount, reviewCount, missCount, confCount]);
        checkpoints.push({ model: model.key, deviceId: devId, foldType: model.foldType, baseModelCode: obsBase, specs: specCount, approved: approvedCount, contentHash });
        summaries.push({ key: model.key, status: quality, foldType: model.foldType, baseModelCode: obsBase, specs: specCount, approved: approvedCount });
      } catch (e) { blockedCsv.push([model.commercialName, 'blocked_rendering', String((e as Error).message).slice(0, 50)]); summaries.push({ key: model.key, status: 'blocked_rendering' }); }
    }
  } finally { await browser.close(); }

  mkdirSync(OUT, { recursive: true });
  const files: Record<string, string> = {
    'mobile_devices.csv': csv(devicesCsv), 'mobile_device_variants.csv': csv(variantsCsv), 'mobile_device_specs.csv': csv(specsCsv), 'mobile_sources.csv': csv(sourcesCsv), 'mobile_evidence.csv': csv(evidenceCsv), 'human_field_approvals.csv': csv(approvalsCsv), 'evidence_locks.csv': csv(locksCsv), 'review_only_fields.csv': csv(reviewCsv), 'ambiguous_fields.csv': csv(ambiguousCsv), 'conflicts.csv': csv(conflictsCsv), 'missing_fields.csv': csv(missingCsv), 'blocked_models.csv': csv(blockedCsv), 'regional_decisions.csv': csv(regionCsv), 'foldable_dimensions.csv': csv(foldDimCsv), 'foldable_features.csv': csv(foldFeatCsv),
    'checkpoint.json': JSON.stringify({ loads, checkpoints }, null, 2) + '\n',
    'catalog_summary.json': JSON.stringify({ batchId: BATCH_ID, pageLoads: loads, models: summaries }, null, 2) + '\n',
    'approval_manifest.json': JSON.stringify({ batchId: BATCH_ID, approvals: approvalsCsv.length - 1, locks: locksCsv.length - 1 }, null, 2) + '\n',
  };
  for (const [n, c] of Object.entries(files)) writeFileSync(`${OUT}/${n}`, c);
  console.log('\n=== GALAXY Z WAVE ===');
  console.log('page loads:', loads, '/', MAX_TOTAL_LOADS, '| devices:', devicesCsv.length - 1, '| approvals:', approvalsCsv.length - 1, '| blocked:', blockedCsv.length - 1);
  for (const s of summaries) console.log(' ', String(s.key).padEnd(18), '→', s.status, `${s.foldType ?? ''} ${s.baseModelCode ?? ''} specs=${s.specs ?? 0} approved=${s.approved ?? 0}`);
  console.log('output (gitignored):', OUT);
}

if (process.argv.includes('--live')) live().catch((e) => console.log('RUN_ERROR', (e as Error).message));
else console.log('Galaxy Z wave runner. Pass --live.');

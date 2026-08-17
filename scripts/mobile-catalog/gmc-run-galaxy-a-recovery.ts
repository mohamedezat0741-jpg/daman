// GMC — Galaxy A FINAL RECOVERY. Resolves + extracts the last recoverable models (A14 5G, A14 4G) and MERGES them
// idempotently into the existing wave dataset; records A54/A34/A24 as PERMANENTLY_DEFERRED (product pages delisted).
// Same governance: official host, A14 4G/5G separation, safe auto-approval only, evidence per spec, research-only.
// Idempotent merge: a device already present (same deterministic deviceId) is NOT duplicated; existing approvals
// (same hashes) are untouched. NO Dev DB / Products / Claims / Provenance / Embeddings.
//   node scripts/run-tsx.mjs scripts/mobile-catalog/gmc-run-galaxy-a-recovery.ts --live

import { createRequire } from 'node:module';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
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
import { GALAXY_A_RECOVERY_MODELS, GALAXY_A_PERMANENTLY_DEFERRED, type RecoveryModel } from './gmc-galaxy-a-master.js';

const DIR = 'data/mobile-catalog-research/samsung-galaxy-a-complete-wave';
const BATCH_ID = 'galaxy_a_wave';
const MAX_LOADS = 28;
const sha = (s: string) => crypto.createHash('sha256').update(String(s), 'utf8').digest('hex');
const cell = (c: unknown) => { const s = String(c ?? ''); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
const appendRows = (name: string, rows: unknown[][]) => { if (!rows.length) return; const path = `${DIR}/${name}`; const cur = existsSync(path) ? readFileSync(path, 'utf8').replace(/\n+$/, '') : ''; const add = rows.map((r) => r.map(cell).join(',')).join('\n'); writeFileSync(path, cur + '\n' + add + '\n'); };
const existingDeviceIds = () => existsSync(`${DIR}/mobile_devices.csv`) ? new Set(readFileSync(`${DIR}/mobile_devices.csv`, 'utf8').trim().split('\n').slice(1).map((l) => l.split(',')[0])) : new Set<string>();

async function live(): Promise<void> {
  const require = createRequire(import.meta.url);
  const puppeteer = require('puppeteer');
  let loads = 0;
  const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const render = async (url: string) => {
    if (!isSamsungHost(url)) throw new Error('host_not_allowed');
    const p = await browser.newPage(); await p.setUserAgent('Mozilla/5.0 DAMAN-catalog-research (bounded; respects robots)');
    await p.goto(url, { waitUntil: 'domcontentloaded', timeout: 40000 }); loads++;
    if (!isSamsungHost(p.url())) { await p.close(); throw new Error('redirect_left_allowlist'); }
    await new Promise((x) => setTimeout(x, 4000));
    const d = await p.evaluate(() => {
      const pairs: Array<{ label: string; value: string }> = [];
      document.querySelectorAll('[class*="spec" i]').forEach((el) => { const lab = el.querySelector('[class*="tit" i],[class*="label" i],[class*="name" i],dt,strong'); const val = el.querySelector('[class*="desc" i],[class*="value" i],[class*="txt" i],dd,span'); if (lab && val) { const l = (lab as HTMLElement).innerText.trim(); const v = (val as HTMLElement).innerText.trim(); if (l && v && l.length < 60 && v.length < 90) pairs.push({ label: l, value: v }); } });
      let name: string | null = null, sku: string | null = null;
      document.querySelectorAll('script[type="application/ld+json"]').forEach((s) => { try { const walk = (o: unknown) => { if (!o || typeof o !== 'object') return; const r = o as Record<string, unknown>; const t = r['@type']; if (t === 'Product' || (Array.isArray(t) && t.includes('Product'))) { if (!name && typeof r.name === 'string') name = r.name; if (!sku && typeof r.sku === 'string') sku = r.sku; } for (const v of Object.values(r)) { if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v === 'object') walk(v); } }; walk(JSON.parse(s.textContent || 'null')); } catch { /* ignore */ } });
      const body = (document.body?.innerText || ''); const code = /\bSM-[A-Z]\d{3}[A-Z][A-Z0-9]*/i.exec(body.toUpperCase()); const chip = /\b(exynos|snapdragon|dimensity|helio|mediatek|tensor)\b[\w\s+-]{0,20}/i.exec(body);
      return { pairs, canonical: (document.querySelector('link[rel="canonical"]') as HTMLLinkElement | null)?.href ?? null, name, sku, visibleModelCode: code ? code[0] : null, chipMarketing: chip ? chip[0].trim() : null, renderable: !!document.querySelector('[class*="spec" i]'), finalUrl: location.href, redirGeneric: /all-smartphones|new-galaxy|\/smartphones\/?$/.test(location.href) };
    });
    await p.close(); return d;
  };

  const devRows: unknown[][] = [], varRows: unknown[][] = [], specRows: unknown[][] = [], srcRows: unknown[][] = [], evRows: unknown[][] = [], apRows: unknown[][] = [], lockRows: unknown[][] = [], revRows: unknown[][] = [], ambRows: unknown[][] = [], conflRows: unknown[][] = [], missRows: unknown[][] = [], blockedRows: unknown[][] = [], regionRows: unknown[][] = [];
  const seenIds = existingDeviceIds();
  const summaries: Record<string, unknown>[] = [];
  const SAFE_ENUM = new Set(['connector_type', 'usb_standard', 'nfc_supported']);

  try {
    for (const model of GALAXY_A_RECOVERY_MODELS as readonly RecoveryModel[]) {
      if (loads >= MAX_LOADS) { blockedRows.push([model.commercialName, 'recovery_budget_exhausted', `loads=${loads}`]); continue; }
      const devId = deviceId({ brand: 'Samsung', canonicalModel: model.commercialName, modelCode: model.expectedModelFamily + (model.networkGeneration === '5G' ? 'P' : 'F'), region: model.region });
      if (seenIds.has(devId)) { summaries.push({ key: model.key, status: 'already_present_idempotent' }); continue; }
      // try candidate product URLs until one renders a real product page
      let prod: Awaited<ReturnType<typeof render>> | null = null;
      for (const u of model.productUrls) { if (loads >= MAX_LOADS) break; try { const r = await render(u); if (!r.redirGeneric && r.renderable) { prod = r; break; } } catch { /* try next */ } }
      if (!prod) { blockedRows.push([model.commercialName, 'PERMANENTLY_DEFERRED_OFFICIAL_PAGE_UNAVAILABLE', 'no live product variant rendered']); summaries.push({ key: model.key, status: 'permanently_deferred' }); continue; }

      const obsSku = (prod.sku || prod.visibleModelCode || '').toUpperCase().match(/SM-[A-Z]\d{3}[A-Z][A-Z0-9]*/)?.[0] ?? prod.visibleModelCode;
      const obsBase = baseModelCodeOf(obsSku ?? '');
      // A14 4G/5G separation: 5G must be SM-A146 (not SM-A145); 4G must be SM-A145 (not SM-A146)
      const wrongGen = model.networkGeneration === '5G' ? /sm-a145/i.test(obsSku ?? '') : /sm-a146/i.test(obsSku ?? '');
      if (wrongGen || !obsBase || !obsBase.toUpperCase().startsWith(model.expectedModelFamily)) { blockedRows.push([model.commercialName, 'identity_or_4g5g_conflict', `${obsBase ?? 'none'} vs ${model.expectedModelFamily}`]); summaries.push({ key: model.key, status: 'BLOCK_MODEL_AND_CONTINUE' }); continue; }

      const prodRole = classifyPageRole(prod.finalUrl); const contentHash = sha(JSON.stringify(prod.pairs)); const sourceId = 'src_' + sha(prod.finalUrl).slice(0, 12);
      srcRows.push([sourceId, devId, prod.finalUrl, prodRole, model.region, contentHash]);
      regionRows.push([model.commercialName, model.region, model.region === 'UAE' ? 'product_UAE_support_Levant_same_family' : 'product_and_support_same_region']);
      const variantId = 'var_' + sha(devId + '|' + (obsSku ?? '')).slice(0, 12);
      varRows.push([variantId, devId, model.region, obsSku ?? '', model.networkGeneration, 'colors/storage are listings, not devices']);
      if (model.supportUrl && loads < MAX_LOADS) { try { const sup = await render(model.supportUrl); const sb = baseModelCodeOf((sup.visibleModelCode || sup.sku || '').toUpperCase().match(/SM-[A-Z]\d{3}[A-Z][A-Z0-9]*/)?.[0] ?? ''); if (sb && !sb.toUpperCase().startsWith(model.expectedModelFamily)) revRows.push([devId, 'identity', 'support_family_mismatch', sb]); } catch { /* optional */ } }

      const uniqPairs = [...new Map(prod.pairs.map((p) => [p.label + '|' + p.value, p])).values()];
      const seen = new Set<string>(); let specCount = 0, approvedCount = 0, reviewCount = 0;
      const emit = (fieldKey: string, rawLabel: string, rawValue: string, normalizedValue: string | null, unit: string | null, unitSource: string, confidence: string) => {
        const evQuote = `${rawLabel}: ${rawValue}`.slice(0, 120); if (!requireEvidence({ sourceUrl: prod!.finalUrl, evidenceQuote: evQuote, rawValue })) return;
        const ev = buildEvidenceRow({ deviceId: devId, variantId, fieldKey, rawLabel, rawValue, normalizedValue, unit, sourceUrl: prod!.finalUrl, pageRole: prodRole, sectionLabel: 'specifications', evidenceQuote: evQuote, domLocation: 'rendered_spec_table', sourceRegion: model.region, identityMatch: true, unitMatch: unit != null, semanticMatch: true, sourceContentHash: contentHash, confidenceState: confidence });
        evRows.push([ev.evidenceId, devId, fieldKey, rawLabel, rawValue, normalizedValue, unit, ev.evidenceHash, ev.fieldValueHash, confidence, false]);
        const route = isAutoApprovable({ fieldKey, normalizedValue, confidenceState: confidence }) ? 'auto_approved' : 'review_only';
        specRows.push([devId, fieldKey, rawValue, normalizedValue, unit, unitSource, confidence, route]);
        if (route === 'auto_approved') { const a = buildBatchApproval({ batchId: BATCH_ID, deviceId: devId, variantId, baseModelCode: obsBase, fieldKey, rawLabel, rawValue, normalizedValue, unit, unitSource, normalizationMethod: unitSource === 'field_label' ? 'deterministic_label_value_pair' : 'enum_or_value', sourceId, evidenceId: ev.evidenceId, sourceUrl: prod!.finalUrl, pageRole: prodRole, sectionLabel: 'specifications', domLocation: 'rendered_spec_table', sourceContentHash: contentHash, evidenceHash: ev.evidenceHash }); apRows.push([a.approvalId, a.batchId, devId, obsBase, fieldKey, normalizedValue, unit ?? '', unitSource, ev.evidenceHash, a.fieldValueHash, contentHash, a.approvalState, a.approvalScope, 'false']); lockRows.push([a.approvalId, devId, fieldKey, ev.evidenceHash, 'true']); approvedCount++; }
        else { revRows.push([devId, fieldKey, confidence, rawValue]); reviewCount++; }
        seen.add(fieldKey); specCount++;
      };
      const mapped = mapPairsToSpecs(uniqPairs.map((p) => ({ label: p.label, value: p.value })));
      for (const s of mapped.specs) {
        const label = s.evidenceQuote.includes(': ') ? s.evidenceQuote.slice(0, s.evidenceQuote.lastIndexOf(': ')) : s.evidenceQuote.split(':')[0];
        if (s.fieldKey === 'battery_mah') { const bc = classifyBatteryCapacity(label, s.rawValue); const bare = String(s.rawValue).trim().match(/^-?\d+(?:\.\d+)?$/); const b = bare ? bindUnitFromLabel(label, s.rawValue, 'mAh', ['mah', 'مللي أمبير']) : { bound: false, normalizedValue: null }; if (bc.fieldKey === 'battery_mah' && b.bound) emit('battery_mah', label, s.rawValue, b.normalizedValue, 'mAh', 'field_label', 'verified_official_pending_human'); else if (bc.fieldKey && bc.fieldKey !== 'battery_mah') revRows.push([devId, bc.fieldKey, 'rated_or_minimum_separate', s.rawValue]); else revRows.push([devId, 'battery_mah', 'ambiguous_runtime_value', s.rawValue]); continue; }
        if (s.fieldKey === 'weight_g') { const bare = String(s.rawValue).trim().match(/^-?\d+(?:\.\d+)?$/); const b = bare ? bindUnitFromLabel(label, s.rawValue, 'g', ['g', 'جم']) : { bound: false, normalizedValue: null }; if (b.bound) emit('weight_g', label, s.rawValue, b.normalizedValue, 'g', 'field_label', 'verified_official_pending_human'); else emit('weight_g', label, s.rawValue, s.normalizedValue, s.unit, 'value_or_text', 'ambiguous_unit_binding'); continue; }
        emit(s.fieldKey, label, s.rawValue, s.normalizedValue, s.unit, SAFE_ENUM.has(s.fieldKey) || s.unit ? 'value_or_enum' : 'text', s.reviewRequired ? 'review_' + (s.warnings[0] ?? 'pending') : 'verified_official_pending_human');
      }
      for (const c of mapped.charging) { revRows.push([devId, c.fieldKey, c.semanticGroup === 'device_maximum_charging_wattage' ? 'device_charging_review' : 'charger_or_accessory', c.rawValue]); if (c.semanticGroup !== 'device_maximum_charging_wattage') conflRows.push([devId, c.fieldKey, 'charger_not_device', c.rawValue]); reviewCount++; }
      for (const p of uniqPairs.filter((x) => /camera|كاميرا/i.test(x.label) && /\bMP\b/i.test(x.value))) { const cam = classifyCameraField(p.label, p.value); if (cam.fieldKey && cam.productionEligible) emit(cam.fieldKey, p.label, p.value, cam.mpValues[0], 'MP', 'value_or_enum', 'verified_official_pending_human'); else { ambRows.push([devId, 'rear_camera_array', p.value, cam.classification]); revRows.push([devId, 'rear_camera_array', cam.classification, p.value]); reviewCount++; } }
      const chipLabeled = uniqPairs.find((p) => /^chipset$|^soc$|system on chip/i.test(p.label)); const chip = classifyChipset({ label: chipLabeled?.label, value: chipLabeled?.value, marketingText: prod.chipMarketing ?? undefined });
      if (chip.state === 'labeled_official_specification' && chip.value) revRows.push([devId, 'chipset', 'labeled_review_before_approval', chip.value]); else missRows.push([devId, 'chipset', chip.state]);
      missRows.push([devId, 'device_maximum_charging_wattage', 'missing_from_official_sources']);
      const quality = specCount === 0 ? 'identity_only' : approvedCount >= 6 ? 'verified_ready_for_human_review' : 'verified_partial';
      devRows.push([devId, model.commercialName, obsBase, model.networkGeneration, model.region, quality, specCount, approvedCount, reviewCount, missRows.filter((r) => r[0] === devId).length, 0]);
      seenIds.add(devId);
      summaries.push({ key: model.key, status: quality, baseModelCode: obsBase, region: model.region, specs: specCount, approved: approvedCount });
    }
  } finally { await browser.close(); }
  for (const d of GALAXY_A_PERMANENTLY_DEFERRED) blockedRows.push([d.commercialName, d.reason, `${d.identity}; ${d.detail}`]);

  appendRows('mobile_devices.csv', devRows); appendRows('mobile_device_variants.csv', varRows); appendRows('mobile_device_specs.csv', specRows); appendRows('mobile_sources.csv', srcRows); appendRows('mobile_evidence.csv', evRows); appendRows('human_field_approvals.csv', apRows); appendRows('evidence_locks.csv', lockRows); appendRows('review_only_fields.csv', revRows); appendRows('ambiguous_fields.csv', ambRows); appendRows('conflicts.csv', conflRows); appendRows('missing_fields.csv', missRows); appendRows('blocked_models.csv', blockedRows); appendRows('regional_decisions.csv', regionRows);
  console.log('\n=== GALAXY A RECOVERY ===');
  console.log('page loads:', loads, '/', MAX_LOADS, '| new devices:', devRows.length, '| new approvals:', apRows.length, '| permanently deferred:', GALAXY_A_PERMANENTLY_DEFERRED.length);
  for (const s of summaries) console.log(' ', String(s.key).padEnd(16), '→', s.status, `${s.baseModelCode ?? ''} specs=${s.specs ?? 0} approved=${s.approved ?? 0}`);
  console.log('merged into (gitignored):', DIR);
}

if (process.argv.includes('--live')) live().catch((e) => console.log('RUN_ERROR', (e as Error).message));
else console.log('Galaxy A recovery runner. Pass --live.');

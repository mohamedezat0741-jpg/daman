// GMC — Samsung V1 consolidation runner (PURE DATA — no network, no re-extraction, no Dev DB). Reads the four Samsung
// wave datasets (A / S / M-F / Z), normalizes their (slightly different) device schemas, de-duplicates deterministically,
// applies device-scoped integrity + import-readiness classification, and writes ONE unified Samsung Catalog V1 +
// import-preview (research only; production_db_approved=false throughout). Nothing is imported; this is a PREVIEW.
//   node scripts/run-tsx.mjs scripts/mobile-catalog/gmc-run-consolidate.ts --run

import { readFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { seriesOf, dedupeDevices, classifyReadiness, importPreviewEligible, type UnifiedDevice } from './gmc-consolidate.js';
import { foldTypeFromName } from './gmc-foldable.js';

const ROOT = 'data/mobile-catalog-research';
const OUT = `${ROOT}/samsung-unified-v1`;
const WAVES = ['samsung-galaxy-a-complete-wave', 'samsung-galaxy-s-complete-wave', 'samsung-galaxy-mf-complete-wave', 'samsung-galaxy-z-complete-wave'];
const csv = (rows: (string | number | boolean | null)[][]) => rows.map((r) => r.map((c) => { const s = String(c ?? ''); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(',')).join('\n') + '\n';

function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = []; let row: string[] = []; let cur = ''; let q = false;
  for (let i = 0; i < text.length; i++) { const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"') q = true; else if (c === ',') { row.push(cur); cur = ''; } else if (c === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; } else if (c !== '\r') cur += c;
  }
  if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
  const data = rows.filter((r) => r.length > 1 || (r.length === 1 && r[0] !== ''));
  if (!data.length) return []; const head = data[0];
  return data.slice(1).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]])));
}
const read = (wave: string, name: string): Record<string, string>[] => { const p = `${ROOT}/${wave}/${name}`; return existsSync(p) ? parseCsv(readFileSync(p, 'utf8')) : []; };

function run(): void {
  const uDevices: UnifiedDevice[] = [];
  const allSpecs: (string | number | boolean | null)[][] = [['sourceWave', 'deviceId', 'fieldKey', 'rawValue', 'normalizedValue', 'unit', 'confidence_state', 'route']];
  const allEvidence: (string | number | boolean | null)[][] = [['sourceWave', 'evidenceId', 'deviceId', 'fieldKey', 'evidenceHash', 'fieldValueHash', 'confidenceState', 'productionDbApproved']];
  const allApprovals: (string | number | boolean | null)[][] = [['sourceWave', 'approvalId', 'deviceId', 'baseModelCode', 'fieldKey', 'normalizedValue', 'unit', 'evidenceHash', 'fieldValueHash', 'approvalScope', 'productionDbApproved']];
  const allLocks: (string | number | boolean | null)[][] = [['sourceWave', 'approvalId', 'deviceId', 'fieldKey', 'evidenceHash', 'evidence_locked']];
  const allReview: (string | number | boolean | null)[][] = [['sourceWave', 'deviceId', 'fieldKey', 'reason']];
  const allMissing: (string | number | boolean | null)[][] = [['sourceWave', 'deviceId', 'fieldKey', 'status']];
  const allConflicts: (string | number | boolean | null)[][] = [['sourceWave', 'deviceId', 'fieldKey', 'note']];
  const allVariants: (string | number | boolean | null)[][] = [['sourceWave', 'variantId', 'deviceId', 'region', 'full_sku', 'network_generation']];
  const allGaps: (string | number | boolean | null)[][] = [['sourceWave', 'model', 'reason', 'detail']];
  const scopeApprovals: Array<{ deviceId: string; baseModelCode: string }> = [];

  for (const wave of WAVES) {
    const devices = read(wave, 'mobile_devices.csv');
    const specs = read(wave, 'mobile_device_specs.csv');
    const evidence = read(wave, 'mobile_evidence.csv');
    const approvals = read(wave, 'human_field_approvals.csv');
    const locks = read(wave, 'evidence_locks.csv');
    const review = read(wave, 'review_only_fields.csv');
    const missing = read(wave, 'missing_fields.csv');
    const conflicts = read(wave, 'conflicts.csv');
    const variants = read(wave, 'mobile_device_variants.csv');
    const blocked = read(wave, 'blocked_models.csv');
    const evByDev = new Map<string, number>(); evidence.forEach((e) => evByDev.set(e.deviceId, (evByDev.get(e.deviceId) || 0) + 1));
    const apByDev = new Map<string, number>(); approvals.forEach((a) => apByDev.set(a.deviceId, (apByDev.get(a.deviceId) || 0) + 1));
    const lkByDev = new Map<string, number>(); locks.forEach((l) => lkByDev.set(l.deviceId, (lkByDev.get(l.deviceId) || 0) + 1));

    for (const d of devices) {
      const family = d.base_model_code || d.baseModelCode || '';
      const name = d.commercial_name || d.commercialName || '';
      const dev: UnifiedDevice = {
        brand: 'Samsung', commercialModel: name, series: seriesOf(family, name), foldType: (d.fold_type as UnifiedDevice['foldType']) || (foldTypeFromName(name) ?? 'none'),
        family, network: d.network_generation || '5G', region: d.region || '', deviceId: d.deviceId,
        specCount: +(d.spec_count || 0), approvedCount: +(d.approved_count || 0), reviewCount: +(d.review_count || 0), missingCount: +(d.missing_count || 0), conflictCount: +(d.conflict_count || 0),
        hasEvidence: (evByDev.get(d.deviceId) || 0) > 0, allApprovalsLocked: (apByDev.get(d.deviceId) || 0) === (lkByDev.get(d.deviceId) || 0), identityConfirmed: !!(family && d.deviceId), sourceWave: wave,
      };
      uDevices.push(dev);
    }
    for (const s of specs) allSpecs.push([wave, s.deviceId, s.fieldKey, s.rawValue, s.normalizedValue, s.unit, s.confidence_state, s.route]);
    for (const e of evidence) allEvidence.push([wave, e.evidenceId, e.deviceId, e.fieldKey, e.evidenceHash, e.fieldValueHash, e.confidenceState, e.productionDbApproved]);
    for (const a of approvals) { allApprovals.push([wave, a.approvalId, a.deviceId, a.baseModelCode, a.fieldKey, a.normalizedValue, a.unit, a.evidenceHash, a.fieldValueHash, a.approvalScope, a.productionDbApproved]); scopeApprovals.push({ deviceId: a.deviceId, baseModelCode: a.baseModelCode }); }
    for (const l of locks) allLocks.push([wave, l.approvalId, l.deviceId, l.fieldKey, l.evidenceHash, l.evidence_locked]);
    for (const r of review) allReview.push([wave, r.deviceId, r.fieldKey, r.reason]);
    for (const m of missing) allMissing.push([wave, m.deviceId, m.fieldKey, m.status]);
    for (const c of conflicts) allConflicts.push([wave, c.deviceId, c.fieldKey, c.note]);
    for (const v of variants) allVariants.push([wave, v.variantId, v.deviceId, v.region, v.full_sku, v.network_generation]);
    for (const b of blocked) allGaps.push([wave, b.model, b.reason, b.detail]);
  }

  // deterministic de-dup + device-scoped integrity + readiness classification
  const { unique, duplicates, conflicts: dedupConflicts } = dedupeDevices(uDevices);
  // device-scoped integrity: every approval's baseModelCode must equal its device's own family (no cross-device leak)
  const famByDev = new Map(unique.map((d) => [d.deviceId, d.family]));
  const scopeViolations = scopeApprovals.filter((a) => { const fam = famByDev.get(a.deviceId); return fam != null && a.baseModelCode !== fam; }).map((a) => `${a.deviceId}:${a.baseModelCode}`);
  const scope = { ok: scopeViolations.length === 0, violations: scopeViolations };
  const devicesCsv: (string | number | boolean | null)[][] = [['brand', 'commercialModel', 'series', 'foldType', 'family', 'network', 'region', 'deviceId', 'specCount', 'approvedCount', 'reviewCount', 'missingCount', 'conflictCount', 'hasEvidence', 'allApprovalsLocked', 'readiness']];
  const previewCsv: (string | number | boolean | null)[][] = [['deviceId', 'commercialModel', 'series', 'family', 'network', 'region', 'approvedCount', 'readiness']];
  const blockersCsv: (string | number | boolean | null)[][] = [['deviceId', 'commercialModel', 'readiness', 'blockers']];
  const byReadiness: Record<string, number> = {};
  for (const d of unique) {
    const readiness = classifyReadiness(d); byReadiness[readiness] = (byReadiness[readiness] || 0) + 1;
    devicesCsv.push([d.brand, d.commercialModel, d.series, d.foldType, d.family, d.network, d.region, d.deviceId, d.specCount, d.approvedCount, d.reviewCount, d.missingCount, d.conflictCount, d.hasEvidence, d.allApprovalsLocked, readiness]);
    const pv = importPreviewEligible(d);
    if (readiness === 'READY_FOR_IMPORT_PREVIEW' && pv.eligible) previewCsv.push([d.deviceId, d.commercialModel, d.series, d.family, d.network, d.region, d.approvedCount, readiness]);
    else blockersCsv.push([d.deviceId, d.commercialModel, readiness, pv.blockers.join(';') || 'not_ready']);
  }

  mkdirSync(OUT, { recursive: true });
  const totalApprovals = allApprovals.length - 1, totalSpecs = allSpecs.length - 1, totalEvidence = allEvidence.length - 1;
  const files: Record<string, string> = {
    'samsung_devices.csv': csv(devicesCsv), 'samsung_variants.csv': csv(allVariants), 'samsung_specs.csv': csv(allSpecs), 'samsung_evidence.csv': csv(allEvidence), 'samsung_approvals.csv': csv(allApprovals), 'samsung_evidence_locks.csv': csv(allLocks), 'samsung_review_only.csv': csv(allReview), 'samsung_missing.csv': csv(allMissing), 'samsung_conflicts.csv': csv(allConflicts), 'samsung_documented_gaps.csv': csv(allGaps), 'samsung_import_preview.csv': csv(previewCsv), 'samsung_import_blockers.csv': csv(blockersCsv),
    'samsung_catalog_manifest.json': JSON.stringify({ waves: WAVES, dedup: { input: uDevices.length, unique: unique.length, duplicatesCollapsed: duplicates.length, dedupConflicts }, deviceScopeIntegrity: scope, byReadiness }, null, 2) + '\n',
    'samsung_catalog_summary.json': JSON.stringify({ devices: unique.length, specs: totalSpecs, evidence: totalEvidence, approvals: totalApprovals, locks: allLocks.length - 1, reviewOnly: allReview.length - 1, missing: allMissing.length - 1, conflicts: allConflicts.length - 1, documentedGaps: allGaps.length - 1, byReadiness, importPreviewReady: previewCsv.length - 1 }, null, 2) + '\n',
  };
  for (const [n, c] of Object.entries(files)) writeFileSync(`${OUT}/${n}`, c);
  console.log('\n=== SAMSUNG UNIFIED CATALOG V1 ===');
  console.log('devices:', unique.length, '| duplicates collapsed:', duplicates.length, '| dedup conflicts:', dedupConflicts.length, '| device-scope integrity:', scope.ok ? 'OK' : 'VIOLATIONS(' + scope.violations.length + ')');
  console.log('specs:', totalSpecs, '| evidence:', totalEvidence, '| approvals:', totalApprovals, '| documented gaps:', allGaps.length - 1);
  console.log('readiness:', JSON.stringify(byReadiness));
  console.log('import-preview ready:', previewCsv.length - 1);
  console.log('output (gitignored):', OUT);
}

if (process.argv.includes('--run')) run();
else console.log('Samsung V1 consolidation. Pass --run.');

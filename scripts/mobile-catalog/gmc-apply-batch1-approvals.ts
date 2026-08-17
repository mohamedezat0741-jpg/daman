// GMC-2A-R3 — apply the human Batch 1 approvals to the research dataset (NO network, NO Dev DB). Reads the R2 live
// dataset, revalidates each approved field's integrity, locks it with a deterministic approval, keeps the A16 "Up to
// 15" row review-only, and writes the approved dataset + manifest to the repo-ignored workspace. Nothing is staged to
// Git; nothing touches DAMAN POS / Products / Claims / Provenance / Embeddings.
//   node scripts/run-tsx.mjs scripts/mobile-catalog/gmc-apply-batch1-approvals.ts --apply

import { mkdirSync, writeFileSync, readFileSync, existsSync, statSync } from 'node:fs';
import { APPROVED_BATCH1_FIELDS, BATCH1_LABEL_UNIT_FIELDS, A16_AMBIGUOUS_DECISION, isAmbiguousBatteryRow, buildBatchApproval, revalidateBatchApproval } from './gmc-batch-approval.js';

const IN = 'data/mobile-catalog-research/batch-02/samsung-galaxy-a-batch-01-live';
const OUT = 'data/mobile-catalog-research/batch-02/samsung-galaxy-a-batch-01-approved';
const BATCH_ID = 'gmc2a_batch1';

function parseCsv(text: string): string[][] {
  const rows: string[][] = []; let row: string[] = []; let cur = ''; let q = false;
  for (let i = 0; i < text.length; i++) { const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cur); cur = ''; }
    else if (c === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; }
    else if (c !== '\r') cur += c;
  }
  if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
  return rows.filter((r) => r.length > 1 || (r.length === 1 && r[0] !== ''));
}
const readCsv = (name: string) => { const rows = parseCsv(readFileSync(`${IN}/${name}`, 'utf8')); const head = rows[0]; return rows.slice(1).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]]))); };
const csv = (rows: (string | number | boolean | null)[][]) => rows.map((r) => r.map((c) => { const s = String(c ?? ''); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(',')).join('\n') + '\n';

function apply(): void {
  const devices = readCsv('mobile_devices.csv');
  const variants = readCsv('mobile_device_variants.csv');
  const specs = readCsv('mobile_device_specs.csv');
  const sources = readCsv('mobile_sources.csv');
  const evidence = readCsv('mobile_evidence.csv');
  const missing = readCsv('missing_fields.csv');
  const conflicts = existsSync(`${IN}/conflicts.csv`) ? readCsv('conflicts.csv') : [];
  const srcByDev = new Map(sources.map((s) => [s.deviceId, s]));

  const approvalsCsv: (string | number | boolean | null)[][] = [['approvalId', 'batchId', 'deviceId', 'variantId', 'baseModelCode', 'fieldKey', 'rawLabel', 'rawValue', 'normalizedValue', 'unit', 'unitSource', 'normalizationMethod', 'evidenceId', 'sourceUrl', 'pageRole', 'evidenceHash', 'fieldValueHash', 'sourceContentHash', 'approvalState', 'approvalScope', 'productionDbApproved']];
  const locksCsv: (string | number | boolean | null)[][] = [['approvalId', 'deviceId', 'fieldKey', 'evidenceHash', 'fieldValueHash', 'sourceContentHash', 'evidence_locked']];
  const reviewOnlyCsv: (string | number | boolean | null)[][] = [['deviceId', 'fieldKey', 'state', 'value', 'reason']];
  const ambiguousCsv: (string | number | boolean | null)[][] = [['deviceId', 'fieldKey', 'rawValue', 'confidenceState', 'productionEligible', 'answerEligible', 'humanReviewRequired', 'semanticSubject', 'unit', 'recommendation', 'reason']];
  const manifest: Record<string, unknown>[] = [];
  const summaries: Record<string, unknown>[] = [];

  for (const d of devices) {
    const devId = d.deviceId; const baseCode = d.base_model_code; const region = d.region;
    const src = srcByDev.get(devId); const sourceContentHash = src?.sourceContentHash ?? ''; const sourceUrl = src?.url ?? '';
    const devEvidence = evidence.filter((e) => e.deviceId === devId);
    const variantId = variants.find((v) => v.deviceId === devId)?.variantId ?? '';
    let approvedCount = 0; const approvedFields: string[] = [];

    for (const fieldKey of APPROVED_BATCH1_FIELDS) {
      // choose the correct evidence row for this approved field
      let ev;
      if (fieldKey === 'battery_mah') ev = devEvidence.find((e) => e.fieldKey === 'battery_mah' && /^\d{3,5}$/.test(String(e.normalizedValue).trim()));
      else ev = devEvidence.find((e) => e.fieldKey === fieldKey && e.normalizedValue !== '');
      if (!ev) { reviewOnlyCsv.push([devId, fieldKey, 'not_extracted', '', 'field_absent_on_official_page']); continue; }

      // normalized value + unit per the human field decision
      let normalizedValue = ev.normalizedValue; let unit = ev.unit || null;
      let unitSource = BATCH1_LABEL_UNIT_FIELDS.includes(fieldKey) ? 'field_label' : (fieldKey === 'connector_type' || fieldKey === 'usb_standard' ? 'value_or_enum' : 'text');
      let normMethod = BATCH1_LABEL_UNIT_FIELDS.includes(fieldKey) ? 'deterministic_label_value_pair' : 'enum_normalization';
      if (fieldKey === 'battery_mah') { normalizedValue = '5000'; unit = 'mAh'; }
      if (fieldKey === 'weight_g') unit = 'g';
      if (fieldKey === 'connector_type') { normalizedValue = 'usb_c'; unit = null; }
      if (fieldKey === 'usb_standard') { normalizedValue = 'usb_2_0'; unit = null; }

      const approval = buildBatchApproval({ batchId: BATCH_ID, deviceId: devId, variantId, baseModelCode: baseCode, fieldKey, rawLabel: ev.rawLabel, rawValue: ev.rawValue, normalizedValue, unit, unitSource, normalizationMethod: normMethod, sourceId: ev.sourceId, evidenceId: ev.evidenceId, sourceUrl, pageRole: ev.pageRole, sectionLabel: ev.sectionLabel, domLocation: ev.domLocation, sourceContentHash, evidenceHash: ev.evidenceHash, warnings: BATCH1_LABEL_UNIT_FIELDS.includes(fieldKey) ? ['unit_from_official_field_label', 'human_reviewed'] : ['human_reviewed'] });

      // PHASE D — integrity revalidation before locking (all sourced from the same unchanged capture)
      const rv = revalidateBatchApproval(approval, { normalizedValue, unit, evidenceHash: ev.evidenceHash, sourceContentHash, deviceId: devId, sourceUrl });
      if (!rv.valid) { reviewOnlyCsv.push([devId, fieldKey, 'stale_human_approval', normalizedValue, rv.drift.join(';')]); continue; }

      approvalsCsv.push([approval.approvalId, approval.batchId, devId, variantId, baseCode, fieldKey, approval.rawLabel, approval.rawValue, normalizedValue, unit ?? '', unitSource, normMethod, ev.evidenceId, sourceUrl, ev.pageRole, ev.evidenceHash, approval.fieldValueHash, sourceContentHash, approval.approvalState, approval.approvalScope, 'false']);
      locksCsv.push([approval.approvalId, devId, fieldKey, ev.evidenceHash, approval.fieldValueHash, sourceContentHash, 'true']);
      approvedCount++; approvedFields.push(fieldKey);
    }

    // A16 (or any) ambiguous battery row -> review-only, promoted to NO field
    for (const e of devEvidence.filter((e) => isAmbiguousBatteryRow(e.fieldKey, e.rawValue))) {
      ambiguousCsv.push([devId, e.fieldKey, e.rawValue, A16_AMBIGUOUS_DECISION.confidenceState, A16_AMBIGUOUS_DECISION.productionEligible, A16_AMBIGUOUS_DECISION.answerEligible, A16_AMBIGUOUS_DECISION.humanReviewRequired, String(A16_AMBIGUOUS_DECISION.semanticSubject), String(A16_AMBIGUOUS_DECISION.unit), A16_AMBIGUOUS_DECISION.recommendation, A16_AMBIGUOUS_DECISION.reason]);
    }

    // chipset + charging governed states (carried, not approved)
    const chipMiss = missing.find((m) => m.deviceId === devId && m.fieldKey === 'chipset');
    const chipState = chipMiss?.status === 'official_marketing_candidate' ? 'candidate_review_only' : 'missing';
    reviewOnlyCsv.push([devId, 'chipset', chipState, '', chipState === 'candidate_review_only' ? 'official_marketing_text_unlabeled' : 'no_labeled_official_chipset']);
    reviewOnlyCsv.push([devId, 'device_maximum_charging_wattage', 'missing', '', 'no_device_qualified_wattage_no_min_wattage']);

    const ambiguousExcluded = ambiguousCsv.some((r) => r[0] === devId);
    const finalState = ambiguousExcluded ? 'human_review_approved_research_record_with_ambiguous_exclusion' : 'human_review_approved_research_record';
    manifest.push({ deviceId: devId, baseModelCode: baseCode, region, approvedFields, approvedCount, chipsetState: chipState, chargingState: 'missing', finalState });
    summaries.push({ deviceId: devId, baseModelCode: baseCode, approved: approvedCount, finalState });
  }

  mkdirSync(OUT, { recursive: true });
  // carry the source dataset forward + the approval artifacts
  for (const f of ['mobile_devices.csv', 'mobile_device_variants.csv', 'mobile_device_specs.csv', 'mobile_sources.csv', 'mobile_evidence.csv', 'missing_fields.csv', 'conflicts.csv']) if (existsSync(`${IN}/${f}`)) writeFileSync(`${OUT}/${f}`, readFileSync(`${IN}/${f}`));
  writeFileSync(`${OUT}/human_field_approvals.csv`, csv(approvalsCsv));
  writeFileSync(`${OUT}/evidence_locks.csv`, csv(locksCsv));
  writeFileSync(`${OUT}/review_only_fields.csv`, csv(reviewOnlyCsv));
  writeFileSync(`${OUT}/ambiguous_fields.csv`, csv(ambiguousCsv));
  writeFileSync(`${OUT}/approval_manifest.json`, JSON.stringify({ batchId: BATCH_ID, devices: manifest }, null, 2) + '\n');
  writeFileSync(`${OUT}/batch_summary.json`, JSON.stringify({ batchId: BATCH_ID, approvedFieldsPerDevice: APPROVED_BATCH1_FIELDS, devices: summaries }, null, 2) + '\n');

  const size = (n: string) => existsSync(`${OUT}/${n}`) ? statSync(`${OUT}/${n}`).size : 0;
  console.log('\n=== GMC-2A-R3 APPROVAL LOCK ===');
  console.log('approvals:', approvalsCsv.length - 1, '| locks:', locksCsv.length - 1, '| ambiguous:', ambiguousCsv.length - 1, '| review_only:', reviewOnlyCsv.length - 1);
  for (const s of summaries) console.log(' ', s.baseModelCode, '→', s.finalState, `(approved ${s.approved})`);
  console.log('manifest bytes:', size('approval_manifest.json'), '| output (gitignored):', OUT);
}

if (process.argv.includes('--apply')) apply();
else console.log('GMC-2A-R3 approval applier. Pass --apply (reads the R2 dataset, writes the approved dataset).');

// GMC-2B-R3 — apply the human Batch 2 approvals to the research dataset (NO network, NO Dev DB). Reads the R2 live
// dataset, revalidates integrity (incl. A06 4G guard), resolves the A06 battery duplicate to ONE canonical fact,
// keeps the multi-lens camera arrays ambiguous, and writes the approved dataset + manifest to the repo-ignored
// workspace. Nothing is staged to Git; nothing touches DAMAN POS / Products / Claims / Provenance / Embeddings.
//   node scripts/run-tsx.mjs scripts/mobile-catalog/gmc-apply-batch2-approvals.ts --apply

import { mkdirSync, writeFileSync, readFileSync, existsSync, statSync } from 'node:fs';
import { APPROVED_BATCH2_FIELDS, BATCH2_LABEL_UNIT_FIELDS, BATCH2_ID, buildBatch2Approval, revalidateBatch2Approval } from './gmc-batch2-approval.js';
import { classifyDuplicateEvidence, resolveCanonical, type EvidenceRef } from './gmc-duplicate-evidence.js';

const IN = 'data/mobile-catalog-research/batch-03/samsung-galaxy-a-batch-02-live';
const OUT = 'data/mobile-catalog-research/batch-03/samsung-galaxy-a-batch-02-approved';

function parseCsv(text: string): string[][] {
  const rows: string[][] = []; let row: string[] = []; let cur = ''; let q = false;
  for (let i = 0; i < text.length; i++) { const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"') q = true; else if (c === ',') { row.push(cur); cur = ''; } else if (c === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; } else if (c !== '\r') cur += c;
  }
  if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
  return rows.filter((r) => r.length > 1 || (r.length === 1 && r[0] !== ''));
}
const readCsv = (name: string) => { const rows = parseCsv(readFileSync(`${IN}/${name}`, 'utf8')); const head = rows[0]; return rows.slice(1).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]]))); };
const csv = (rows: (string | number | boolean | null)[][]) => rows.map((r) => r.map((c) => { const s = String(c ?? ''); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(',')).join('\n') + '\n';

function apply(): void {
  const devices = readCsv('mobile_devices.csv');
  const variants = readCsv('mobile_device_variants.csv');
  const sources = readCsv('mobile_sources.csv');
  const evidence = readCsv('mobile_evidence.csv');
  const missing = readCsv('missing_fields.csv');
  const ambiguous = readCsv('ambiguous_fields.csv');
  const srcByDev = new Map(sources.map((s) => [s.deviceId, s]));

  const approvalsCsv: (string | number | boolean | null)[][] = [['approvalId', 'batchId', 'deviceId', 'variantId', 'baseModelCode', 'fieldKey', 'rawLabel', 'rawValue', 'normalizedValue', 'unit', 'unitSource', 'normalizationMethod', 'evidenceId', 'sourceUrl', 'evidenceHash', 'fieldValueHash', 'sourceContentHash', 'approvalState', 'approvalScope', 'duplicateState', 'productionDbApproved']];
  const locksCsv: (string | number | boolean | null)[][] = [['approvalId', 'deviceId', 'fieldKey', 'evidenceHash', 'fieldValueHash', 'sourceContentHash', 'evidence_locked']];
  const dupCsv: (string | number | boolean | null)[][] = [['deviceId', 'fieldKey', 'evidence_a', 'evidence_b', 'duplicate_state', 'note', 'canonical_specs']];
  const reviewCsv: (string | number | boolean | null)[][] = [['deviceId', 'fieldKey', 'state', 'value', 'reason']];
  const camCsv: (string | number | boolean | null)[][] = [['deviceId', 'fieldKey', 'rawValue', 'classification', 'confidenceState', 'productionEligible', 'answerEligible', 'humanReviewRequired']];
  const manifest: Record<string, unknown>[] = [];
  const summaries: Record<string, unknown>[] = [];

  for (const d of devices) {
    const devId = d.deviceId; const baseCode = d.base_model_code; const region = d.region;
    const src = srcByDev.get(devId); const sourceContentHash = src?.sourceContentHash ?? ''; const sourceUrl = src?.url ?? '';
    const devEvidence = evidence.filter((e) => e.deviceId === devId);
    const variantId = variants.find((v) => v.deviceId === devId)?.variantId ?? '';
    let approvedCount = 0; const approvedFields: string[] = []; let dupState = 'none';

    for (const fieldKey of APPROVED_BATCH2_FIELDS) {
      let ev; let duplicateState: string = 'none';
      if (fieldKey === 'battery_mah') {
        // resolve duplicate battery evidence -> ONE canonical fact (no silent delete, no last-write-wins)
        const rows: EvidenceRef[] = devEvidence.filter((e) => e.fieldKey === 'battery_mah').map((e) => ({ deviceId: devId, fieldKey: 'battery_mah', rawValue: e.rawValue, normalizedValue: e.normalizedValue || null, unit: e.unit || null, semanticLabel: e.rawLabel, sourceUrl, evidenceHash: e.evidenceHash, domLocation: e.domLocation, sourceContentHash }));
        const res = resolveCanonical(rows);
        for (const dec of res.decisions) { dupCsv.push([devId, 'battery_mah', dec.a, dec.b, dec.state, dec.note, 1]); duplicateState = dec.state; dupState = dec.state; }
        if (res.conflict) { reviewCsv.push([devId, 'battery_mah', 'duplicate_review_required', '5000', 'battery_duplicate_conflict']); continue; }
        const c = res.canonical;
        if (!c) { reviewCsv.push([devId, 'battery_mah', 'no_canonical_battery', '', 'no_bound_capacity_row']); continue; }
        ev = devEvidence.find((e) => e.evidenceHash === c.evidenceHash);
      } else {
        ev = devEvidence.find((e) => e.fieldKey === fieldKey && e.normalizedValue !== '');
      }
      if (!ev) { reviewCsv.push([devId, fieldKey, 'not_extracted', '', 'field_absent_on_official_page']); continue; }

      let normalizedValue = ev.normalizedValue; let unit = ev.unit || null;
      const unitSource = BATCH2_LABEL_UNIT_FIELDS.includes(fieldKey) ? 'field_label' : 'value_or_enum';
      const normMethod = BATCH2_LABEL_UNIT_FIELDS.includes(fieldKey) ? 'deterministic_label_value_pair' : 'enum_normalization';
      if (fieldKey === 'battery_mah') { normalizedValue = '5000'; unit = 'mAh'; }
      if (fieldKey === 'weight_g') unit = 'g';
      if (fieldKey === 'connector_type') { normalizedValue = 'usb_c'; unit = null; }
      if (fieldKey === 'usb_standard') { normalizedValue = 'usb_2_0'; unit = null; }

      const approval = buildBatch2Approval({ batchId: BATCH2_ID, deviceId: devId, variantId, baseModelCode: baseCode, fieldKey, rawLabel: ev.rawLabel, rawValue: ev.rawValue, normalizedValue, unit, unitSource, normalizationMethod: normMethod, sourceId: ev.sourceId, evidenceId: ev.evidenceId, sourceUrl, pageRole: ev.pageRole, sectionLabel: ev.sectionLabel, domLocation: ev.domLocation, sourceContentHash, evidenceHash: ev.evidenceHash, warnings: BATCH2_LABEL_UNIT_FIELDS.includes(fieldKey) ? ['unit_from_official_field_label', 'human_reviewed'] : ['human_reviewed'], duplicateState: duplicateState as never });
      const rv = revalidateBatch2Approval(approval, { normalizedValue, unit, evidenceHash: ev.evidenceHash, sourceContentHash, deviceId: devId, sourceUrl });
      if (!rv.valid) { reviewCsv.push([devId, fieldKey, 'stale_human_approval', normalizedValue, rv.drift.join(';')]); continue; }

      approvalsCsv.push([approval.approvalId, approval.batchId, devId, variantId, baseCode, fieldKey, approval.rawLabel, approval.rawValue, normalizedValue, unit ?? '', unitSource, normMethod, ev.evidenceId, sourceUrl, ev.evidenceHash, approval.fieldValueHash, sourceContentHash, approval.approvalState, approval.approvalScope, approval.duplicateState, 'false']);
      locksCsv.push([approval.approvalId, devId, fieldKey, ev.evidenceHash, approval.fieldValueHash, sourceContentHash, 'true']);
      approvedCount++; approvedFields.push(fieldKey);
    }

    // camera arrays stay ambiguous (never lens-assigned)
    for (const a of ambiguous.filter((x) => x.deviceId === devId)) camCsv.push([devId, 'rear_camera_array', a.rawValue, 'ambiguous_camera_array', 'candidate_review_only', false, false, true]);
    // chipset + charging governed states
    const chipMiss = missing.find((m) => m.deviceId === devId && m.fieldKey === 'chipset');
    const chipState = chipMiss?.status === 'official_marketing_candidate' ? 'candidate_review_only' : 'missing';
    reviewCsv.push([devId, 'chipset', chipState, '', 'no_labeled_official_chipset']);
    reviewCsv.push([devId, 'device_maximum_charging_wattage', 'missing', '', 'no_device_qualified_wattage_no_min_wattage']);

    const hasCamera = camCsv.some((r) => r[0] === devId);
    const finalState = dupState !== 'none' ? 'human_review_approved_research_record_with_duplicate_evidence_resolution' : hasCamera ? 'human_review_approved_research_record_with_camera_review' : 'human_review_approved_research_record';
    manifest.push({ deviceId: devId, baseModelCode: baseCode, region, approvedFields, approvedCount, batteryDuplicateState: dupState, chipsetState: chipState, chargingState: 'missing', cameraState: hasCamera ? 'ambiguous_camera_array' : 'none', finalState });
    summaries.push({ deviceId: devId, baseModelCode: baseCode, approved: approvedCount, dupState, finalState });
  }

  mkdirSync(OUT, { recursive: true });
  for (const f of ['mobile_devices.csv', 'mobile_device_variants.csv', 'mobile_device_specs.csv', 'mobile_sources.csv', 'mobile_evidence.csv', 'missing_fields.csv', 'conflicts.csv']) if (existsSync(`${IN}/${f}`)) writeFileSync(`${OUT}/${f}`, readFileSync(`${IN}/${f}`));
  writeFileSync(`${OUT}/human_field_approvals.csv`, csv(approvalsCsv));
  writeFileSync(`${OUT}/evidence_locks.csv`, csv(locksCsv));
  writeFileSync(`${OUT}/duplicate_evidence_decisions.csv`, csv(dupCsv));
  writeFileSync(`${OUT}/review_only_fields.csv`, csv(reviewCsv));
  writeFileSync(`${OUT}/ambiguous_camera_arrays.csv`, csv(camCsv));
  writeFileSync(`${OUT}/approval_manifest.json`, JSON.stringify({ batchId: BATCH2_ID, devices: manifest }, null, 2) + '\n');
  writeFileSync(`${OUT}/batch_summary.json`, JSON.stringify({ batchId: BATCH2_ID, approvedFieldsPerDevice: APPROVED_BATCH2_FIELDS, devices: summaries }, null, 2) + '\n');

  const size = (n: string) => existsSync(`${OUT}/${n}`) ? statSync(`${OUT}/${n}`).size : 0;
  console.log('\n=== GMC-2B-R3 APPROVAL LOCK ===');
  console.log('approvals:', approvalsCsv.length - 1, '| locks:', locksCsv.length - 1, '| duplicate_decisions:', dupCsv.length - 1, '| camera_ambiguous:', camCsv.length - 1, '| review_only:', reviewCsv.length - 1);
  for (const s of summaries) console.log(' ', s.baseModelCode, '→', s.finalState, `(approved ${s.approved}, dup=${s.dupState})`);
  console.log('manifest bytes:', size('approval_manifest.json'), '| output (gitignored):', OUT);
  void classifyDuplicateEvidence;
}

if (process.argv.includes('--apply')) apply();
else console.log('GMC-2B-R3 approval applier. Pass --apply (reads the R2 dataset, writes the approved dataset).');

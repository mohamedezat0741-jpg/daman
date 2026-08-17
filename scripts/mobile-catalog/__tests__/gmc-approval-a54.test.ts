// GMC-1-R3 — offline tests (no network, no browser, no Dev DB) for the human field approval + evidence lock contract
// and the bounded A54 same-host discovery logic. Proves: the approved-field allowlist is exact and closed, battery/
// weight are approved ONLY when the unit is deterministically bound from the official label, approval IDs/hashes are
// deterministic, any drift invalidates a locked approval, chipset/charging stay unapproved, and A54 discovery is
// host-bounded, model-family-bounded, deduped, and never treats a bare category/compare page as the product page.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  APPROVED_A55_FIELDS, APPROVED_A55_LABEL_UNIT_FIELDS, NOT_APPROVED_A55_FIELDS, isApprovedA55Field,
  bindUnitFromLabel, buildApproval, validateApprovalIntegrity,
} from '../gmc-approval.js';
import {
  A54_DISCOVERY_LIMITS, A54_START_SEEDS, isSamsungUrl, classifyA54Url, extractA54Links,
} from '../gmc-a54-discovery.js';

// ── approval allowlist (closed) ──
test('01 approved allowlist is the exact closed R3 list (25 plain fields)', () => {
  assert.equal(APPROVED_A55_FIELDS.length, 25);
  for (const f of ['brand', 'display_size_inches', 'connector_type', 'front_camera_mp', 'video_resolution']) assert.ok(APPROVED_A55_FIELDS.includes(f), f);
});
test('02 chipset + charging are explicitly NOT approved', () => {
  assert.deepEqual([...NOT_APPROVED_A55_FIELDS], ['chipset', 'device_maximum_charging_wattage']);
  assert.ok(!isApprovedA55Field('chipset'));
  assert.ok(!isApprovedA55Field('device_maximum_charging_wattage'));
});
test('03 battery/weight are approvable but only via label-unit binding', () => {
  assert.deepEqual([...APPROVED_A55_LABEL_UNIT_FIELDS], ['battery_mah', 'weight_g']);
  assert.ok(isApprovedA55Field('battery_mah') && isApprovedA55Field('weight_g'));
});
test('04 an unknown field is never approved', () => { assert.ok(!isApprovedA55Field('secret_field')); assert.ok(!isApprovedA55Field('')); });

// ── label-unit binding ──
test('05 weight binds when unit is in the label and value is bare numeric', () => {
  const b = bindUnitFromLabel('Weight (g)', '213', 'g', ['g']);
  assert.ok(b.bound); assert.equal(b.unit, 'g'); assert.equal(b.normalizedValue, '213'); assert.equal(b.unitSource, 'field_label');
});
test('06 battery binds from "Battery Capacity (mAh, Typical)" + bare 5000', () => {
  const b = bindUnitFromLabel('Battery Capacity (mAh, Typical)', '5000', 'mAh', ['mah']);
  assert.ok(b.bound); assert.equal(b.unit, 'mAh'); assert.equal(b.normalizedValue, '5000');
});
test('07 binding REJECTS when the unit is not in the label', () => {
  const b = bindUnitFromLabel('Battery Capacity', '5000', 'mAh', ['mah']);
  assert.ok(!b.bound); assert.equal(b.reason, 'unit_not_in_label');
});
test('08 binding REJECTS when the value carries its own unit/text (not bare)', () => {
  const b = bindUnitFromLabel('Weight (g)', '213 g', 'g', ['g']);
  assert.ok(!b.bound); assert.equal(b.reason, 'value_not_bare_numeric');
});
test('09 binding REJECTS a range/ambiguous value', () => {
  assert.ok(!bindUnitFromLabel('Weight (g)', '210-213', 'g', ['g']).bound);
  assert.ok(!bindUnitFromLabel('Battery (mAh)', 'up to 5000', 'mAh', ['mah']).bound);
});
test('10 binding accepts a decimal bare value', () => {
  const b = bindUnitFromLabel('Thickness (mm)', '8.2', 'mm', ['mm']); assert.ok(b.bound); assert.equal(b.normalizedValue, '8.2');
});

// ── approval build determinism + lock ──
const baseIn = { deviceId: 'dev_a55', fieldKey: 'weight_g', rawLabel: 'Weight (g)', rawValue: '213', normalizedValue: '213', unit: 'g', unitSource: 'field_label', sourceId: 'src_1', evidenceId: 'ev_1', sourceUrl: 'https://www.samsung.com/levant/x/', pageRole: 'product_page', sectionLabel: 'specifications', domLocation: 'label_value_pair', sourceContentHash: 'HASHc0' };
test('11 buildApproval is deterministic (same input → same approvalId/hashes)', () => {
  const a = buildApproval(baseIn); const b = buildApproval({ ...baseIn });
  assert.equal(a.approvalId, b.approvalId); assert.equal(a.evidenceHash, b.evidenceHash); assert.equal(a.fieldValueHash, b.fieldValueHash);
  assert.ok(a.approvalId.startsWith('appr_'));
});
test('12 approval is research-only and human-verified-official', () => {
  const a = buildApproval(baseIn); assert.equal(a.productionDbApproved, false); assert.equal(a.approvalState, 'human_approved_verified_official');
});
test('13 a different value produces a different approvalId + fieldValueHash', () => {
  const a = buildApproval(baseIn); const b = buildApproval({ ...baseIn, normalizedValue: '214' });
  assert.notEqual(a.approvalId, b.approvalId); assert.notEqual(a.fieldValueHash, b.fieldValueHash);
});
test('14 a different evidence URL produces a different evidenceHash', () => {
  const a = buildApproval(baseIn); const b = buildApproval({ ...baseIn, sourceUrl: 'https://www.samsung.com/eg/x/' });
  assert.notEqual(a.evidenceHash, b.evidenceHash);
});

// ── integrity / drift ──
const appr = buildApproval(baseIn);
const currentOk = { normalizedValue: '213', unit: 'g', evidenceHash: appr.evidenceHash, sourceContentHash: 'HASHc0', deviceId: 'dev_a55' };
test('15 unchanged capture keeps the approval valid', () => {
  const r = validateApprovalIntegrity(appr, currentOk); assert.ok(r.valid); assert.equal(r.state, 'human_approved_verified_official'); assert.equal(r.drift.length, 0);
});
test('16 a value drift invalidates the approval (stale_human_approval)', () => {
  const r = validateApprovalIntegrity(appr, { ...currentOk, normalizedValue: '999' });
  assert.ok(!r.valid); assert.equal(r.state, 'stale_human_approval'); assert.ok(r.drift.includes('value_drift'));
});
test('17 a unit drift invalidates', () => { assert.ok(validateApprovalIntegrity(appr, { ...currentOk, unit: 'oz' }).drift.includes('unit_drift')); });
test('18 an evidence-hash drift invalidates', () => { assert.ok(validateApprovalIntegrity(appr, { ...currentOk, evidenceHash: 'X' }).drift.includes('evidence_hash_drift')); });
test('19 a source-content drift invalidates', () => { assert.ok(validateApprovalIntegrity(appr, { ...currentOk, sourceContentHash: 'X' }).drift.includes('source_content_hash_drift')); });
test('20 a device-identity drift invalidates', () => { assert.ok(validateApprovalIntegrity(appr, { ...currentOk, deviceId: 'dev_other' }).drift.includes('device_identity_drift')); });

// ── A54 discovery: host + model-family + role bounds ──
test('21 discovery limits are bounded (depth 1, capped URLs/loads)', () => {
  assert.equal(A54_DISCOVERY_LIMITS.maxDepth, 1);
  assert.ok(A54_DISCOVERY_LIMITS.maxDiscoveredUrls <= 10 && A54_DISCOVERY_LIMITS.maxPageLoads <= 12);
  assert.equal(A54_DISCOVERY_LIMITS.concurrency, 1);
});
test('22 all seeds are same-host samsung.com A54 URLs', () => {
  assert.ok(A54_START_SEEDS.length <= A54_DISCOVERY_LIMITS.maxStartingPages);
  for (const s of A54_START_SEEDS) { assert.ok(isSamsungUrl(s), s); assert.match(s.toLowerCase(), /a54|sm-a546e/); }
});
test('23 host guard rejects non-samsung + look-alike hosts', () => {
  assert.ok(!isSamsungUrl('https://samsung.com.evil.com/a54'));
  assert.ok(!isSamsungUrl('https://gsmarena.com/galaxy-a54-5g'));
  assert.ok(isSamsungUrl('https://www.samsung.com/eg/x'));
});
test('24 an exact product page is recognized', () => {
  assert.equal(classifyA54Url('https://www.samsung.com/levant/smartphones/galaxy-a/galaxy-a54-5g-awesome-graphite-256gb-sm-a546elgdmea/'), 'exact_product_page');
});
test('25 a specifications page ranks as specifications', () => {
  assert.equal(classifyA54Url('https://www.samsung.com/levant/smartphones/galaxy-a/galaxy-a54-5g/specs/'), 'exact_specifications_page');
});
test('26 a compare page (with family token) is category_only, NEVER the product; a token-less category is unrelated', () => {
  assert.equal(classifyA54Url('https://www.samsung.com/levant/smartphones/galaxy-a54-5g/compare/', { canonicalToA54: true }), 'category_only');
  assert.equal(classifyA54Url('https://www.samsung.com/levant/smartphones/galaxy-a/'), 'unrelated');   // no A54 family token at all
});
test('27 a non-A54-family URL on samsung is unrelated (never mislabeled A54)', () => {
  assert.equal(classifyA54Url('https://www.samsung.com/levant/smartphones/galaxy-a/galaxy-a55-5g/'), 'unrelated');
});
test('28 extractA54Links is host+family bounded, deduped, and caps discovery', () => {
  const budget = { discovered: new Set<string>() };
  const links = extractA54Links([
    'https://www.samsung.com/levant/smartphones/galaxy-a/galaxy-a54-5g/specs/',
    'https://www.samsung.com/levant/smartphones/galaxy-a/galaxy-a54-5g/specs/',   // dup
    'https://www.samsung.com/eg/support/model/SM-A546ELGCMEA/',
    'https://gsmarena.com/galaxy-a54',                     // off-host → dropped
    'https://www.samsung.com/levant/smartphones/galaxy-a/',   // category_only → dropped
    'https://www.samsung.com/levant/smartphones/galaxy-a/galaxy-a55-5g/',   // A55 → unrelated → dropped
  ], budget);
  assert.equal(links.length, 2);
  assert.equal(links[0].relevance, 'exact_specifications_page');   // specs ranked first
  assert.ok(budget.discovered.size <= A54_DISCOVERY_LIMITS.maxDiscoveredUrls);
});

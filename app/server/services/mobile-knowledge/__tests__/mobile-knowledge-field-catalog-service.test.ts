// MKI-16J: Governed Field Catalog — registry/readiness tests. Proves the closed field taxonomy (8 groups),
// canonical keys/units/types/validation/aliases/Arabic labels/evidence tiers, destination readiness, that EVERY
// authoritative publishable field is present (superset), deterministic alias resolution, pure value validation,
// no arbitrary fields, and that the service is pure (no DB handle, no writes, readiness-only).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MobileKnowledgeFieldCatalogService } from '../mobile-knowledge-field-catalog.service.js';
import { FIELD_CATALOG, FIELD_GROUPS, resolveCanonicalKey } from '../mobile-knowledge-field-catalog.js';
import { PUBLISHABLE_FIELDS } from '../mobile-knowledge-field-registry.js';

const svc = () => new MobileKnowledgeFieldCatalogService();

test('16J-01 the catalog covers the closed 8 field groups', () => {
  assert.equal(FIELD_GROUPS.length, 8);
  const groups = new Set([...FIELD_CATALOG.values()].map((f) => f.group));
  for (const g of FIELD_GROUPS) assert.ok(groups.has(g), `group ${g} has at least one field`);
});
test('16J-02 EVERY authoritative publishable field is present in the catalog (superset)', () => {
  for (const key of PUBLISHABLE_FIELDS.keys()) assert.ok(FIELD_CATALOG.has(key), `catalog must include publishable field ${key}`);
});
test('16J-03 coverage summary is computed (publishable + readiness) and consistent', () => {
  const s = svc().getFieldCoverageSummary();
  assert.equal(s.total, FIELD_CATALOG.size);
  assert.equal(s.publishable + s.destinationReady + s.readinessOnly, s.total);
  assert.equal(s.publishable, PUBLISHABLE_FIELDS.size);   // publishable == the authoritative set
});
test('16J-04 per-group coverage totals sum to the catalog size', () => {
  const g = svc().getFieldGroups().groups;
  assert.equal(g.reduce((a, x) => a + x.total, 0), FIELD_CATALOG.size);
  assert.equal(g.reduce((a, x) => a + x.publishable, 0), PUBLISHABLE_FIELDS.size);
});
test('16J-05 alias resolution is deterministic; unknown keys resolve to null (never guessed)', () => {
  assert.equal(resolveCanonicalKey('screen_size'), 'display_size');
  assert.equal(resolveCanonicalKey('SCREEN-SIZE'), 'display_size');   // normalized
  assert.equal(resolveCanonicalKey('qi'), 'wireless_charging');
  assert.equal(resolveCanonicalKey('totally_unknown'), null);
  assert.equal(svc().resolveKey({ key: 'manufacturer' }).canonicalKey, 'brand');
});
test('16J-06 pure validation: number range, enum, boolean, maxLen, unit mismatch, unknown', () => {
  const s = svc();
  assert.equal(s.validateFieldValue({ key: 'battery_mah', value: '5000', unit: 'mAh' }).valid, true);
  assert.equal(s.validateFieldValue({ key: 'battery_mah', value: '99999' }).reason, 'above_max');
  assert.equal(s.validateFieldValue({ key: 'battery_mah', value: 'abc' }).reason, 'not_a_number');
  assert.equal(s.validateFieldValue({ key: 'connector_type', value: 'usb_c' }).valid, true);
  assert.equal(s.validateFieldValue({ key: 'connector_type', value: 'thunderbolt' }).reason, 'not_in_enum');
  assert.equal(s.validateFieldValue({ key: 'nfc', value: 'true' }).valid, true);
  assert.equal(s.validateFieldValue({ key: 'battery_mah', value: '5000', unit: 'W' }).reason, 'unit_mismatch');
  assert.equal(s.validateFieldValue({ key: 'arbitrary_field', value: 'x' }).reason, 'unknown_field');
});
test('16J-07 readiness fields validate but are NOT publishable', () => {
  const r = svc().validateFieldValue({ key: 'wireless_charging', value: 'true' });
  assert.equal(r.valid, true); assert.equal(r.publishable, false);   // readiness-only until a future phase
  const w = svc().validateFieldValue({ key: 'weight', value: '180', unit: 'g' });
  assert.equal(w.valid, true); assert.equal(w.publishable, false);
});
test('16J-08 destination readiness flags are consistent (publishable => a destination exists)', () => {
  for (const f of svc().getFieldCatalog().fields) {
    if (f.coverageStatus === 'publishable' || f.coverageStatus === 'destination_ready') assert.ok(f.destinationReady && f.destinationTable, `${f.canonicalKey} must have a destination`);
    if (f.coverageStatus === 'readiness_only') assert.equal(f.destinationReady, false, `${f.canonicalKey} readiness-only has no destination`);
  }
});
test('16J-09 filters: by group, by coverageStatus, publishableOnly', () => {
  const s = svc();
  assert.ok(s.getFieldCatalog({ group: 'battery_charging' }).fields.every((f) => f.group === 'battery_charging'));
  assert.ok(s.getFieldCatalog({ coverageStatus: 'readiness_only' }).fields.every((f) => f.coverageStatus === 'readiness_only'));
  assert.ok(s.getFieldCatalog({ publishableOnly: true }).fields.every((f) => f.publishable));
  assert.equal(s.getFieldCatalog({ publishableOnly: true }).total, PUBLISHABLE_FIELDS.size);
});
test('16J-10 the service is PURE (no DB handle, no writes possible)', () => {
  // constructing with no deps + repeated calls are deterministic and side-effect free
  const a = svc().getFieldCoverageSummary(); const b = svc().getFieldCoverageSummary();
  assert.deepEqual(a, b);
  assert.ok(!('db' in (svc() as unknown as Record<string, unknown>)), 'service holds no db handle');
});

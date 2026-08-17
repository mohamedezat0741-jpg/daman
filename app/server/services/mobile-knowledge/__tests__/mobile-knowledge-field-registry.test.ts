import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PUBLISHABLE_FIELDS, isPublishableField, getPublishableFieldSpec, validateFieldValue } from '../mobile-knowledge-field-registry.js';

// MKI-16A: the Canonical Publishable Field Registry — code decides the publish target, never the extractor.

test('1. every spec is complete: entityKind, approved publisher, valueType, normalize, validation, policies', () => {
  assert.ok(PUBLISHABLE_FIELDS.size >= 15, 'registry has a real field set');
  for (const [key, s] of PUBLISHABLE_FIELDS) {
    assert.equal(s.fieldKey, key);
    assert.ok(['device_profile', 'accessory_fact'].includes(s.entityKind), `${key}: controlled entityKind`);
    assert.ok(['device_profile_writer', 'mki9d_accessory_importer'].includes(s.publisher), `${key}: approved publisher only`);
    assert.ok(['number', 'text', 'enum', 'boolean'].includes(s.valueType), `${key}: valueType`);
    assert.equal(typeof s.normalize, 'function', `${key}: normalize fn`);
    assert.equal(s.replacementPolicy, 'version_and_supersede', `${key}: single replacement policy`);
    assert.equal(s.conflictRequirement, 'block_until_resolved', `${key}: conflicts block publishing`);
    if (s.entityKind === 'device_profile') assert.ok(s.targetColumn, `${key}: device fields declare their column in CODE`);
    assert.ok(Object.isFrozen(s), `${key}: spec frozen`);
  }
});

test('2. unknown field keys are permanently unpublishable', () => {
  for (const k of ['price', 'stock_qty', 'random_field', 'product_id', '']) {
    assert.equal(isPublishableField(k), false, `${k} must be unpublishable`);
    assert.equal(getPublishableFieldSpec(k), null);
    assert.deepEqual(validateFieldValue(k, { value: 'x' }), { ok: false, reason: 'unpublishable_field' });
  }
});

test('3. no business/money/stock/POS field can ever be in the registry', () => {
  const FORBIDDEN = /price|cost|stock|qty|quantity|inventory|invoice|payment|cashbox|ledger|balance|product_?id/i;
  for (const key of PUBLISHABLE_FIELDS.keys()) assert.doesNotMatch(key, FORBIDDEN, `forbidden business field in registry: ${key}`);
});

test('4. normalization + validation behave (number bounds, enum, boolean, Arabic values)', () => {
  const battery = getPublishableFieldSpec('battery_mah')!;
  assert.deepEqual(battery.normalize('5,000 mAh'), { value: '5000' });
  assert.deepEqual(validateFieldValue('battery_mah', { value: '5000' }), { ok: true });
  assert.equal(validateFieldValue('battery_mah', { value: '100' }).reason, 'below_min');
  assert.equal(validateFieldValue('battery_mah', { value: '99999' }).reason, 'above_max');
  const connector = getPublishableFieldSpec('connector_type')!;
  assert.deepEqual(connector.normalize('USB-C'), { value: 'usb_c' });
  assert.equal(connector.normalize('firewire'), null, 'unknown connector is unparseable, never guessed');
  assert.equal(validateFieldValue('connector_type', { value: 'usb_c' }).ok, true);
  assert.equal(validateFieldValue('connector_type', { value: 'hdmi' }).reason, 'not_in_enum');
  const nfc = getPublishableFieldSpec('nfc')!;
  assert.deepEqual(nfc.normalize('نعم'), { value: 'true' });
  assert.deepEqual(nfc.normalize('لا'), { value: 'false' });
  assert.equal(nfc.normalize('ربما'), null);
});

test('6. MKI-16C-R1: connector_type alias normalization (closed table; unknown fails, no broad partial match)', () => {
  const connector = getPublishableFieldSpec('connector_type')!;
  // every listed surface spelling maps to the canonical usb_c
  for (const raw of ['USB Type-C', 'USB-C', 'USB C', 'Type-C', 'Type C', 'usb type c', 'usb-c', 'type-c', 'usbc', 'TypeC']) {
    assert.deepEqual(connector.normalize(raw), { value: 'usb_c' }, `"${raw}" -> usb_c`);
  }
  // other canonical members
  for (const raw of ['micro USB', 'microUSB', 'micro-usb', 'Micro USB B']) assert.deepEqual(connector.normalize(raw), { value: 'micro_usb' }, `"${raw}" -> micro_usb`);
  for (const raw of ['Lightning', 'lightning port', 'Apple Lightning']) assert.deepEqual(connector.normalize(raw), { value: 'lightning' }, `"${raw}" -> lightning`);
  // unknown / near-miss values FAIL (never a wrong canonical via broad includes)
  for (const raw of ['firewire', 'hdmi', 'usb', 'type', 'c', 'usb type d', 'thunderbolt', '']) {
    assert.equal(connector.normalize(raw), null, `"${raw}" must be unparseable`);
    assert.equal(validateFieldValue('connector_type', { value: String(raw).toLowerCase() }).ok, false, `"${raw}" fails validation`);
  }
});

test('5. the registry never exposes SQL/table names to callers beyond the code contract', () => {
  for (const s of PUBLISHABLE_FIELDS.values()) {
    const json = JSON.stringify({ ...s, normalize: undefined });
    assert.doesNotMatch(json, /INSERT|UPDATE|DELETE|SELECT|mk_|mobile_device_/i, 'no SQL or physical table names in specs');
  }
});

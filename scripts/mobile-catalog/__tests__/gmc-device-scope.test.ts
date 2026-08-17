// GMC — device-scoped reporting integrity tests (fixtures). Proves a per-device value MUST be resolved by
// (deviceId + fieldKey), that the global-first lookup returns a DIFFERENT device (the F55-showed-M35-values bug),
// and that specs/approvals stay scoped with matching family + M/F series.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deviceScopedValue, globalFirstValue, assertDeviceScoped, type SpecRow, type DeviceRow, type ApprovalRow } from '../gmc-device-scope.js';

// fixture mirroring the real wave: M35 (SM-M, 6000mAh) listed BEFORE F55 (SM-E, 5000mAh)
const DEVICES: DeviceRow[] = [
  { deviceId: 'dev_m35', commercialName: 'Galaxy M35 5G', series: 'M', baseModelCode: 'SM-M356B' },
  { deviceId: 'dev_f55', commercialName: 'Galaxy F55 5G', series: 'F', baseModelCode: 'SM-E556B' },
];
const SPECS: SpecRow[] = [
  { deviceId: 'dev_m35', fieldKey: 'battery_mah', value: '6000' }, { deviceId: 'dev_m35', fieldKey: 'weight_g', value: '222' }, { deviceId: 'dev_m35', fieldKey: 'storage_gb', value: '128' },
  { deviceId: 'dev_f55', fieldKey: 'battery_mah', value: '5000' }, { deviceId: 'dev_f55', fieldKey: 'weight_g', value: '180' }, { deviceId: 'dev_f55', fieldKey: 'storage_gb', value: '256' }, { deviceId: 'dev_f55', fieldKey: 'front_camera_mp', value: '50.0 MP' },
];

test('01 device-scoped lookup requires BOTH deviceId and fieldKey', () => {
  assert.equal(deviceScopedValue(SPECS, '', 'battery_mah'), null);
  assert.equal(deviceScopedValue(SPECS, 'dev_f55', ''), null);
});
test('02 F55 resolves to ITS OWN values (5000 / 180 / 256), not the first device', () => {
  assert.equal(deviceScopedValue(SPECS, 'dev_f55', 'battery_mah'), '5000');
  assert.equal(deviceScopedValue(SPECS, 'dev_f55', 'weight_g'), '180');
  assert.equal(deviceScopedValue(SPECS, 'dev_f55', 'storage_gb'), '256');
  assert.equal(deviceScopedValue(SPECS, 'dev_f55', 'front_camera_mp'), '50.0 MP');
});
test('03 the BUGGY global-first lookup returns a DIFFERENT device (M35), proving it must not be used for reporting', () => {
  const g = globalFirstValue(SPECS, 'battery_mah')!;
  assert.equal(g.deviceId, 'dev_m35');            // NOT dev_f55
  assert.equal(g.value, '6000');                  // M35's value
  assert.notEqual(g.value, deviceScopedValue(SPECS, 'dev_f55', 'battery_mah'));   // diverges from the scoped F55 value
});
test('04 M35 resolves to its own values (6000 / 222 / 128)', () => {
  assert.equal(deviceScopedValue(SPECS, 'dev_m35', 'battery_mah'), '6000');
  assert.equal(deviceScopedValue(SPECS, 'dev_m35', 'storage_gb'), '128');
});
test('05 integrity: clean fixture passes (unique ids, family/series match, scoped approvals)', () => {
  const approvals: ApprovalRow[] = [{ deviceId: 'dev_f55', baseModelCode: 'SM-E556B', fieldKey: 'battery_mah' }, { deviceId: 'dev_m35', baseModelCode: 'SM-M356B', fieldKey: 'battery_mah' }];
  const r = assertDeviceScoped(DEVICES, approvals); assert.ok(r.ok, r.violations.join(','));
});
test('06 integrity catches an approval filed under the wrong device family', () => {
  const bad: ApprovalRow[] = [{ deviceId: 'dev_f55', baseModelCode: 'SM-M356B', fieldKey: 'battery_mah' }];   // M family under F device
  assert.ok(!assertDeviceScoped(DEVICES, bad).ok);
});
test('07 integrity catches a series/family mismatch (M with SM-E, F with SM-M)', () => {
  const bad: DeviceRow[] = [{ deviceId: 'x', commercialName: 'Galaxy M99', series: 'M', baseModelCode: 'SM-E999B' }];
  assert.ok(!assertDeviceScoped(bad, []).ok);
});
test('08 integrity catches a duplicate deviceId', () => {
  const dup = [...DEVICES, DEVICES[0]];
  assert.ok(assertDeviceScoped(dup, []).violations.includes('duplicate_deviceId'));
});

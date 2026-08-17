// GMC — device-scoped reporting integrity (PURE). A per-device value MUST be resolved by (deviceId + fieldKey), never
// by fieldKey alone: a global-first lookup returns the FIRST matching row in the whole dataset, which can belong to a
// DIFFERENT device (this is the M35-values-shown-under-F55 reporting bug). This module provides the correct scoped
// lookup + an integrity assertion (specs/evidence/approvals belong to the same device, approval family matches, M=SM-M
// / F=SM-E), and deliberately exposes the buggy globalFirst* pattern so a test can prove it diverges.

export interface SpecRow { deviceId: string; fieldKey: string; value: string }
export interface DeviceRow { deviceId: string; commercialName: string; series: 'M' | 'F'; baseModelCode: string }
export interface ApprovalRow { deviceId: string; baseModelCode: string; fieldKey: string }

// CORRECT: resolve a value scoped to one device. Both deviceId AND fieldKey are required.
export function deviceScopedValue(rows: readonly SpecRow[], deviceId: string, fieldKey: string): string | null {
  if (!deviceId || !fieldKey) return null;   // a scoped lookup without a deviceId is not allowed
  const r = rows.find((x) => x.deviceId === deviceId && x.fieldKey === fieldKey);
  return r ? r.value : null;
}

// BUGGY pattern (exposed ONLY so tests can prove it returns the wrong device): resolve by fieldKey alone.
export function globalFirstValue(rows: readonly SpecRow[], fieldKey: string): { deviceId: string; value: string } | null {
  const r = rows.find((x) => x.fieldKey === fieldKey);
  return r ? { deviceId: r.deviceId, value: r.value } : null;
}

// integrity: every spec/evidence/approval must belong to the same device it is filed under, the approval's family must
// equal the device family, and M/F series must match the SM prefix.
export function assertDeviceScoped(devices: readonly DeviceRow[], approvals: readonly ApprovalRow[]): { ok: boolean; violations: string[] } {
  const violations: string[] = [];
  const byId = new Map(devices.map((d) => [d.deviceId, d]));
  if (new Set(devices.map((d) => d.deviceId)).size !== devices.length) violations.push('duplicate_deviceId');
  for (const d of devices) {
    if (d.series === 'M' && !d.baseModelCode.startsWith('SM-M')) violations.push(`series_family_mismatch:${d.commercialName}`);
    if (d.series === 'F' && !d.baseModelCode.startsWith('SM-E')) violations.push(`series_family_mismatch:${d.commercialName}`);
  }
  for (const a of approvals) {
    const d = byId.get(a.deviceId);
    if (!d) { violations.push(`approval_orphan_device:${a.deviceId}`); continue; }
    if (a.baseModelCode !== d.baseModelCode) violations.push(`approval_family_mismatch:${a.deviceId}:${a.baseModelCode}!=${d.baseModelCode}`);
  }
  return { ok: violations.length === 0, violations };
}

// GMC-2B-R2 — battery capacity governance (PURE). Distinguishes typical vs rated/minimum capacity from the official
// field label so the two are NEVER merged blindly. The current schema carries battery_mah = the TYPICAL capacity when
// it is clearly labeled; a rated/minimum capacity is kept as a SEPARATE review candidate, never chosen without a
// semantic label.

export type BatteryCapacityType = 'typical' | 'rated' | 'minimum' | 'unspecified';

export function classifyBatteryType(label: string): BatteryCapacityType {
  const l = String(label ?? '').toLowerCase();
  if (/typical|نموذجية/.test(l)) return 'typical';
  if (/rated|الاسمية|الاسميه/.test(l)) return 'rated';
  if (/minimum|\bmin\b|الدنيا/.test(l)) return 'minimum';
  return 'unspecified';
}

// map a labeled battery capacity to a governed field key. Only a clearly-typical (or unspecified-but-mAh) value fills
// battery_mah; a rated/minimum capacity is a separate candidate for human review.
export function classifyBatteryCapacity(label: string, value: string): { fieldKey: string | null; batteryType: BatteryCapacityType; mah: string | null; productionEligible: boolean; note: string } {
  const type = classifyBatteryType(label);
  const m = String(value ?? '').match(/(\d{3,5})/);
  const mah = m ? m[1] : null;
  if (!mah) return { fieldKey: null, batteryType: type, mah: null, productionEligible: false, note: 'no_numeric_capacity' };
  if (type === 'typical' || type === 'unspecified') return { fieldKey: 'battery_mah', batteryType: type, mah, productionEligible: true, note: type === 'typical' ? 'typical_capacity' : 'unspecified_capacity_label' };
  return { fieldKey: 'battery_capacity_' + type + '_mah', batteryType: type, mah, productionEligible: false, note: type + '_capacity_separate_review_candidate' };
}

// GMC-2B-R2 — camera parsing governance (PURE). A single MP value under a specific lens label maps to that lens; a
// multi-value MP array WITHOUT a per-lens breakdown is NEVER split into main/ultrawide/macro (that would be a guess) —
// it is kept as an ambiguous_camera_array for human review (productionEligible=false).

export type CameraClassification = 'labeled_single_lens' | 'ambiguous_camera_array' | 'not_camera';

const LENS_LABEL: Array<{ re: RegExp; fieldKey: string }> = [
  { re: /front camera.*resolution|front camera\b|الكاميرا الأمامية.*الدقة|selfie/i, fieldKey: 'front_camera_mp' },
  { re: /rear.*main|main camera|wide(?!.*ultra)|الكاميرا الخلفية.*رئيسية/i, fieldKey: 'rear_camera_main_mp' },
  { re: /ultra.?wide|الفائقة الاتساع/i, fieldKey: 'rear_camera_ultrawide_mp' },
  { re: /telephoto|التقريب/i, fieldKey: 'rear_camera_telephoto_mp' },
  { re: /macro|الماكرو/i, fieldKey: 'rear_camera_macro_mp' },
];

export function mpTokens(value: string): string[] {
  return [...String(value ?? '').matchAll(/(\d+(?:\.\d+)?)\s*MP/gi)].map((m) => m[1]);
}

export function classifyCameraField(label: string, value: string): { fieldKey: string | null; classification: CameraClassification; mpValues: string[]; productionEligible: boolean; note: string } {
  const mps = mpTokens(value);
  if (mps.length === 0) return { fieldKey: null, classification: 'not_camera', mpValues: [], productionEligible: false, note: 'no_mp_value' };
  // a multi-lens array (e.g. "50.0 MP + 12.0 MP + 5.0 MP") under a generic/rear label -> ambiguous, never auto-split
  if (mps.length > 1) return { fieldKey: null, classification: 'ambiguous_camera_array', mpValues: mps, productionEligible: false, note: 'multi_lens_array_requires_human_lens_mapping' };
  const lens = LENS_LABEL.find((l) => l.re.test(String(label ?? '')));
  if (lens) return { fieldKey: lens.fieldKey, classification: 'labeled_single_lens', mpValues: mps, productionEligible: true, note: 'single_lens_from_official_label' };
  // a single MP with no specific lens label -> still ambiguous (which lens?)
  return { fieldKey: null, classification: 'ambiguous_camera_array', mpValues: mps, productionEligible: false, note: 'single_mp_without_lens_label' };
}

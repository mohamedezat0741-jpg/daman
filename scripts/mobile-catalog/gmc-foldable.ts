// GMC — Galaxy Z foldable form-factor governance (PURE). Binds a value to a foldable field ONLY when the official label
// explicitly says folded / unfolded / cover / main — a generic "Dimensions" or "Display" row is NOT enough (never
// assume the generic dimension is folded or unfolded). fold_type is a deterministic device attribute (fold | flip) from
// the verified commercial identity. Everything unclear is review_only (productionEligible=false).

export const FOLDABLE_AUTO_FIELDS: readonly string[] = Object.freeze([
  'fold_type', 'main_display_size_inches', 'cover_display_size_inches',
  'folded_height_mm', 'folded_width_mm', 'folded_thickness_mm',
  'unfolded_height_mm', 'unfolded_width_mm', 'unfolded_thickness_mm', 'folded_weight_g',
]);
export const FOLDABLE_REVIEW_FIELDS: readonly string[] = Object.freeze(['hinge_generation', 'flex_mode_supported', 's_pen_supported', 'water_resistance_rating', 'dust_resistance_rating', 'body_material']);

export function foldTypeFromName(commercialName: string): 'fold' | 'flip' | null {
  const n = String(commercialName ?? '').toLowerCase();
  if (/\bfold/.test(n)) return 'fold';   // matches "Fold", "Fold7" (no trailing boundary — a generation digit may follow)
  if (/\bflip/.test(n)) return 'flip';
  return null;
}

// classify a single spec row into a foldable field, ONLY with an explicit folded/unfolded/cover/main label.
export function classifyFoldableField(label: string, value: string): { fieldKey: string | null; classification: 'attributed_foldable' | 'ambiguous_generic_dimension' | 'not_foldable'; productionEligible: boolean; note: string } {
  const l = String(label ?? '').toLowerCase();
  const isCover = /cover (display|screen)|flex window|external display|sub[- ]?display/.test(l);
  const isMain = /main (display|screen)|inner (display|screen)|infinity flex|unfolded (display|screen)/.test(l);
  const isFolded = /\bfolded\b|closed/.test(l);
  const isUnfolded = /\bunfolded\b|\bopen(ed)?\b|main body/.test(l);
  const nums = (String(value ?? '').match(/\d+(?:\.\d+)?/g) || []).map(Number);

  if (/display size|screen size|size \(/.test(l)) {
    if (isCover) return { fieldKey: 'cover_display_size_inches', classification: 'attributed_foldable', productionEligible: true, note: 'cover_display_labeled' };
    if (isMain) return { fieldKey: 'main_display_size_inches', classification: 'attributed_foldable', productionEligible: true, note: 'main_display_labeled' };
    return { fieldKey: null, classification: 'ambiguous_generic_dimension', productionEligible: false, note: 'display_size_without_cover_main_label' };
  }
  if (/dimension|\bwidth\b|\bheight\b|thickness|\bdepth\b/.test(l) && nums.length >= 3) {
    const sorted = [...nums].sort((a, b) => b - a);   // [height, width, thickness] by magnitude
    if (isFolded) return { fieldKey: 'folded_dimensions', classification: 'attributed_foldable', productionEligible: true, note: `folded:${sorted.join('x')}` };
    if (isUnfolded) return { fieldKey: 'unfolded_dimensions', classification: 'attributed_foldable', productionEligible: true, note: `unfolded:${sorted.join('x')}` };
    return { fieldKey: null, classification: 'ambiguous_generic_dimension', productionEligible: false, note: 'dimensions_without_folded_unfolded_label' };
  }
  if (/weight/.test(l) && isFolded) return { fieldKey: 'folded_weight_g', classification: 'attributed_foldable', productionEligible: true, note: 'folded_weight_labeled' };
  return { fieldKey: null, classification: 'not_foldable', productionEligible: false, note: 'not_a_foldable_field' };
}

// expand a labeled folded/unfolded dimension triple to the three governed fields (by magnitude: height>width>thickness).
export function foldableDimensionFields(prefix: 'folded' | 'unfolded', value: string): Array<{ fieldKey: string; value: string }> {
  const nums = (String(value ?? '').match(/\d+(?:\.\d+)?/g) || []).map(Number);
  if (nums.length < 3) return [];
  const s = [...nums].sort((a, b) => b - a);
  return [{ fieldKey: `${prefix}_height_mm`, value: String(s[0]) }, { fieldKey: `${prefix}_width_mm`, value: String(s[1]) }, { fieldKey: `${prefix}_thickness_mm`, value: String(s[2]) }];
}

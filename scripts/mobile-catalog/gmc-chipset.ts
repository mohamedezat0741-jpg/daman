// GMC-2A-R2 — chipset governance (PURE). A chipset is accepted ONLY from an explicitly labeled official specification.
// CPU clock frequencies alone are NOT a chipset; unlabeled marketing text is a review candidate, never an accepted
// fact; external knowledge and sibling-device inference are forbidden. Two disagreeing labeled values are a conflict.

export type ChipsetState = 'labeled_official_specification' | 'official_marketing_candidate' | 'cpu_frequency_only' | 'missing' | 'conflict';

const CHIPSET_LABEL = /^chipset$|^soc$|system on chip|processor name/i;
const FREQ_ONLY = /^[\d.,\s]*(ghz|mhz)([\s,+&]|$)/i;   // e.g. "2.75GHz, 2GHz" — clock speeds, not a chipset name
const CHIPSET_NAME = /\b(exynos|snapdragon|dimensity|helio|mediatek|tensor|kirin)\b[\w\s+-]*/i;

export function classifyChipset(input: { label?: string; value?: string; labeledValues?: string[]; marketingText?: string }): { state: ChipsetState; value: string | null; note: string } {
  const label = String(input.label ?? '');
  const value = String(input.value ?? '').trim();

  // two (or more) DIFFERENT labeled official values -> conflict, preserved for human review (never auto-resolved)
  if (input.labeledValues && input.labeledValues.length > 1) {
    const uniq = [...new Set(input.labeledValues.map((v) => v.trim().toLowerCase()))];
    if (uniq.length > 1) return { state: 'conflict', value: null, note: `conflicting_labeled_values:${uniq.join('|')}` };
  }

  if (CHIPSET_LABEL.test(label) && value) {
    if (FREQ_ONLY.test(value) && !CHIPSET_NAME.test(value)) return { state: 'cpu_frequency_only', value: null, note: 'labeled_field_holds_only_clock_speeds' };
    return { state: 'labeled_official_specification', value, note: 'accepted_from_labeled_official_spec' };
  }
  // a "Processor"/"CPU Speed" cell that is only frequencies -> explicitly NOT a chipset
  if (value && FREQ_ONLY.test(value) && !CHIPSET_NAME.test(value)) return { state: 'cpu_frequency_only', value: null, note: 'cpu_frequency_not_chipset' };
  // an unlabeled chipset NAME appearing in marketing copy -> review candidate, never an accepted fact
  const mk = input.marketingText && CHIPSET_NAME.exec(input.marketingText);
  if (mk) return { state: 'official_marketing_candidate', value: mk[0].trim(), note: 'unlabeled_marketing_name_requires_human_review' };
  return { state: 'missing', value: null, note: 'no_labeled_chipset_on_official_page' };
}

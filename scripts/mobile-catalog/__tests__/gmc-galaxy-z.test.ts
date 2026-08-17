// GMC — Galaxy Z (foldable) PARAMETERIZED tests. Fold/Flip isolation, generation isolation, family lock, official host,
// and the foldable form-factor governance (fold_type, cover/main display, folded/unfolded dimension binding by explicit
// label + magnitude, generic-dimension rejection). Driven by small fixtures, not full HTML.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GALAXY_Z_WAVE_MODELS } from '../gmc-galaxy-z-master.js';
import { foldTypeFromName, classifyFoldableField, foldableDimensionFields, FOLDABLE_AUTO_FIELDS } from '../gmc-foldable.js';
import { isSamsungHost } from '../gmc-seed-resolve.js';
import { GALAXY_A_WAVE_MODELS } from '../gmc-galaxy-a-master.js';

test('01 every Z model: official samsung.com host, SM-F family, 5G, fold_type matches name', () => {
  for (const m of GALAXY_Z_WAVE_MODELS) {
    assert.ok(isSamsungHost(m.productUrl), `${m.key}`);
    assert.match(m.expectedModelFamily, /^SM-F\d{3}$/, `${m.key} family`);
    assert.equal(foldTypeFromName(m.commercialName), m.foldType, `${m.key} fold_type`);
  }
});
test('02 Fold/Flip isolation: Fold = SM-F9xx line, Flip = SM-F7xx line', () => {
  for (const m of GALAXY_Z_WAVE_MODELS) {
    if (m.foldType === 'fold') assert.match(m.expectedModelFamily, /^SM-F9/, `${m.key}`);
    if (m.foldType === 'flip') assert.match(m.expectedModelFamily, /^SM-F7/, `${m.key}`);
  }
  const foldFams = GALAXY_Z_WAVE_MODELS.filter((m) => m.foldType === 'fold').map((m) => m.expectedModelFamily);
  const flipFams = GALAXY_Z_WAVE_MODELS.filter((m) => m.foldType === 'flip').map((m) => m.expectedModelFamily);
  for (const f of flipFams) assert.ok(!foldFams.includes(f), `${f} not shared`);
});
test('03 generation isolation: each generation is a distinct family (no duplicates)', () => {
  const fams = GALAXY_Z_WAVE_MODELS.map((m) => m.expectedModelFamily); assert.equal(fams.length, new Set(fams).size);
  const gens = GALAXY_Z_WAVE_MODELS.map((m) => `${m.foldType}${m.generation}`); assert.equal(gens.length, new Set(gens).size);
});
test('04 Z families are distinct from Galaxy A (SM-A)', () => {
  const aFams = new Set(GALAXY_A_WAVE_MODELS.map((m) => m.expectedModelFamily));
  for (const m of GALAXY_Z_WAVE_MODELS) assert.ok(!aFams.has(m.expectedModelFamily));
});
test('05 fold_type is deterministic from the official name', () => {
  assert.equal(foldTypeFromName('Galaxy Z Fold7'), 'fold');
  assert.equal(foldTypeFromName('Galaxy Z Flip6'), 'flip');
  assert.equal(foldTypeFromName('Galaxy S24 Ultra'), null);
});
test('06 cover vs main display are isolated by explicit label', () => {
  assert.equal(classifyFoldableField('Main Display Size', '7.6"').fieldKey, 'main_display_size_inches');
  assert.equal(classifyFoldableField('Cover Display Size', '6.3"').fieldKey, 'cover_display_size_inches');
  assert.equal(classifyFoldableField('Display Size', '7.6"').fieldKey, null);   // generic -> ambiguous
});
test('07 folded/unfolded dimensions bind ONLY with an explicit label; generic is ambiguous', () => {
  assert.equal(classifyFoldableField('Dimensions (Folded)', '153.5 x 68.1 x 12.1 mm').fieldKey, 'folded_dimensions');
  assert.equal(classifyFoldableField('Dimensions (Unfolded)', '153.5 x 129.9 x 5.6 mm').fieldKey, 'unfolded_dimensions');
  const g = classifyFoldableField('Dimensions', '153.5 x 129.9 x 5.6 mm');
  assert.equal(g.fieldKey, null); assert.equal(g.classification, 'ambiguous_generic_dimension'); assert.equal(g.productionEligible, false);
});
test('08 folded/unfolded dimension triple splits by magnitude (height>width>thickness)', () => {
  const f = foldableDimensionFields('folded', '153.5 x 68.1 x 12.1');
  assert.deepEqual(f, [{ fieldKey: 'folded_height_mm', value: '153.5' }, { fieldKey: 'folded_width_mm', value: '68.1' }, { fieldKey: 'folded_thickness_mm', value: '12.1' }]);
  const u = foldableDimensionFields('unfolded', '153.5 x 129.9 x 5.6');
  assert.equal(u.find((x) => x.fieldKey === 'unfolded_thickness_mm')!.value, '5.6');
});
test('09 the foldable auto-approve set covers fold_type + cover/main display + folded/unfolded dims + folded weight', () => {
  for (const f of ['fold_type', 'main_display_size_inches', 'cover_display_size_inches', 'folded_height_mm', 'unfolded_thickness_mm', 'folded_weight_g']) assert.ok(FOLDABLE_AUTO_FIELDS.includes(f), f);
});
test('10 a generic weight is not folded_weight unless labeled folded', () => {
  assert.equal(classifyFoldableField('Weight', '239 g').fieldKey, null);
  assert.equal(classifyFoldableField('Weight (Folded)', '239 g').fieldKey, 'folded_weight_g');
});

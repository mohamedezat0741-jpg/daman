import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scoreSupplierPreview, detectCrossSupplierConflicts } from '../mobile-knowledge-supplier-quality.service.js';

test('1. clean supplier -> high coverage, ready_for_review', () => {
  const q = scoreSupplierPreview({
    rowCount: 3, detectedColumns: ['a', 'b', 'c', 'price'], unknownColumns: [], outOfScopeColumns: ['price'],
    accessoryRequirementCandidates: [{ knowledgeStatus: 'verified' }, { knowledgeStatus: 'verified' }], compatibilityFactCandidates: [], conflicts: [],
  });
  assert.equal(q.outOfScopeColumns, 1);
  assert.equal(q.mappingCoveragePercent, 100, 'all in-scope columns mapped');
  assert.equal(q.recommendedStatus, 'ready_for_review');
  assert.equal(q.safetyScore, 100);
});

test('2. messy supplier -> unknown columns reduce coverage, needs_mapping_improvement', () => {
  const q = scoreSupplierPreview({
    rowCount: 2, detectedColumns: ['a', 'b', 'c', 'd'], unknownColumns: ['c', 'd'], outOfScopeColumns: [],
    accessoryRequirementCandidates: [{ knowledgeStatus: 'needs_review' }], compatibilityFactCandidates: [], conflicts: [],
  });
  assert.equal(q.unknownColumns, 2);
  assert.ok(q.mappingCoveragePercent < 60, 'coverage reduced by unknown columns');
  assert.equal(q.needsReviewCount, 1);
  assert.equal(q.recommendedStatus, 'needs_mapping_improvement');
});

test('3. price/stock exclusion appears in out-of-scope and does not count as coverage', () => {
  const q = scoreSupplierPreview({ rowCount: 1, detectedColumns: ['price', 'stock', 'brand'], unknownColumns: [], outOfScopeColumns: ['price', 'stock'], accessoryRequirementCandidates: [{ knowledgeStatus: 'verified' }] });
  assert.equal(q.outOfScopeColumns, 2);
  assert.ok(q.notes.some((n) => /out-of-scope/.test(n)));
});

test('4. conflicts reduce safety and force low_confidence', () => {
  const q = scoreSupplierPreview({ rowCount: 1, detectedColumns: ['a'], unknownColumns: [], outOfScopeColumns: [], accessoryRequirementCandidates: [{ knowledgeStatus: 'verified' }], conflicts: ['x'] });
  assert.equal(q.conflictCount, 1);
  assert.ok(q.safetyScore < 100);
  assert.equal(q.recommendedStatus, 'low_confidence');
});

test('5. safetyScore never implies product/POS capability (advisory number only)', () => {
  const q = scoreSupplierPreview({ rowCount: 0, detectedColumns: [], unknownColumns: [], outOfScopeColumns: [] });
  assert.equal(q.recommendedStatus, 'unsafe_rejected');
  assert.ok(typeof q.safetyScore === 'number');
});

test('6. cross-supplier conflict detection groups by profile+type+key', () => {
  const conflicts = detectCrossSupplierConflicts([
    { supplier: 'alpha', preview: { accessoryRequirementCandidates: [{ mobileDeviceProfileId: 'mp1', accessoryType: 'cable', requirementKey: 'connector_type', requirementValue: 'usb_c', deviceLabel: 'Samsung Galaxy A15' }] } },
    { supplier: 'delta', preview: { accessoryRequirementCandidates: [{ mobileDeviceProfileId: 'mp1', accessoryType: 'cable', requirementKey: 'connector_type', requirementValue: 'lightning', deviceLabel: 'Samsung Galaxy A15' }] } },
  ]);
  assert.equal(conflicts.length, 1);
  assert.equal(conflicts[0].values.length, 2);
  assert.deepEqual(conflicts[0].values.map((v) => v.value).sort(), ['lightning', 'usb_c']);
});

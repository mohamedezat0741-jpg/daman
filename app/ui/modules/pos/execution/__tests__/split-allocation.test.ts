import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeSplitSummary, mergePaymentAllocation, normalizeAllocation } from '../split-allocation';
import { makeRow } from './_fixtures';

test('normalizeAllocation defaults status and source but preserves provided values', () => {
  assert.deepEqual(normalizeAllocation(makeRow({ status: undefined, source: undefined })), { id: 'row-1', method: 'cash', amount: '0', status: 'confirmed', source: 'checkout' });
  const kept = normalizeAllocation(makeRow({ status: 'pending', source: 'operation_sheet' }));
  assert.equal(kept.status, 'pending');
  assert.equal(kept.source, 'operation_sheet');
});

test('computeSplitSummary returns full-allocation when split is disabled', () => {
  assert.deepEqual(computeSplitSummary([], 100, 'cb-1', false), { allocated: 100, remaining: 0, issue: null, pending: 0, failed: 0, overPaid: 0 });
});

test('computeSplitSummary issue priority chain', () => {
  // empty
  assert.equal(computeSplitSummary([], 100, 'cb-1', true).issue, 'أضف طريقة دفع واحدة على الأقل.');
  // non-positive amount
  assert.equal(computeSplitSummary([makeRow({ method: 'cash', amount: '0', status: 'confirmed' })], 100, 'cb-1', true).issue, 'كل طريقة دفع يجب أن تكون أكبر من صفر.');
  // failed beats pending
  assert.equal(
    computeSplitSummary([
      makeRow({ id: 'a', method: 'cash', amount: '50', status: 'failed' }),
      makeRow({ id: 'b', method: 'cash', amount: '50', status: 'pending' })
    ], 100, 'cb-1', true).issue,
    'هناك عملية دفع فاشلة، احذفها أو أعد تنفيذها.'
  );
  // pending
  assert.equal(
    computeSplitSummary([
      makeRow({ id: 'a', method: 'cash', amount: '100', status: 'confirmed', source: 'operation_sheet' }),
      makeRow({ id: 'b', method: 'cash', amount: '50', status: 'pending' })
    ], 100, 'cb-1', true).issue,
    'هناك عملية دفع تنتظر التأكيد من ورقة العمليات.'
  );
  // under-paid
  assert.equal(computeSplitSummary([makeRow({ method: 'cash', amount: '50', status: 'confirmed', source: 'operation_sheet' })], 100, 'cb-1', true).issue, 'المدفوع أقل من المطلوب.');
  // over-paid
  assert.equal(computeSplitSummary([makeRow({ method: 'cash', amount: '150', status: 'confirmed', source: 'operation_sheet' })], 100, 'cb-1', true).issue, 'المدفوع أكبر من المطلوب ويحتاج مراجعة.');
  // wallet without channel
  assert.equal(computeSplitSummary([makeRow({ method: 'wallet', amount: '100', status: 'confirmed', source: 'checkout' })], 100, 'cb-1', true).issue, 'دفع المحفظة يجب أن يحدد قناة أو يأتي من ورقة العمليات.');
  // card/machine without channel
  assert.equal(computeSplitSummary([makeRow({ method: 'card', amount: '100', status: 'confirmed', source: 'checkout' })], 100, 'cb-1', true).issue, 'البطاقة أو الماكينة تحتاج قناة تنفيذ أو تأكيد من ورقة العمليات.');
  // cash without cashbox
  assert.equal(computeSplitSummary([makeRow({ method: 'cash', amount: '100', status: 'confirmed', source: 'operation_sheet' })], 100, null, true).issue, 'الدفع النقدي يحتاج خزنة مرتبطة.');
});

test('computeSplitSummary: under-paid precedes wallet-channel issue', () => {
  const summary = computeSplitSummary([makeRow({ method: 'wallet', amount: '50', status: 'confirmed', source: 'checkout' })], 100, 'cb-1', true);
  assert.equal(summary.issue, 'المدفوع أقل من المطلوب.');
  assert.equal(summary.remaining, 50);
  assert.equal(summary.allocated, 50);
});

test('computeSplitSummary: balanced is valid with no issue', () => {
  const summary = computeSplitSummary([makeRow({ method: 'cash', amount: '100', status: 'confirmed', source: 'operation_sheet' })], 100, 'cb-1', true);
  assert.equal(summary.issue, null);
  assert.equal(summary.allocated, 100);
  assert.equal(summary.remaining, 0);
});

test('mergePaymentAllocation prepends into empty list with defaults', () => {
  const next = mergePaymentAllocation([], { method: 'cash', amount: '100' }, 'new-1');
  assert.equal(next.length, 1);
  assert.equal(next[0].id, 'new-1');
  assert.equal(next[0].amount, '100');
  assert.equal(next[0].status, 'confirmed');
  assert.equal(next[0].source, 'operation_sheet');
});

test('mergePaymentAllocation replaces the explicitly requested row and keeps its id', () => {
  const current = [makeRow({ id: 'r1', method: 'card', amount: '40', status: 'pending', source: 'checkout' })];
  const next = mergePaymentAllocation(current, { method: 'cash', amount: '100' }, 'new', 'r1');
  assert.equal(next.length, 1);
  assert.equal(next[0].id, 'r1');
  assert.equal(next[0].method, 'cash');
  assert.equal(next[0].amount, '100');
});

test('mergePaymentAllocation replaces a same-method same-amount unconfirmed checkout row', () => {
  const current = [makeRow({ id: 'r1', method: 'cash', amount: '100', status: 'draft', source: 'checkout' })];
  const next = mergePaymentAllocation(current, { method: 'cash', amount: '100' }, 'new');
  assert.equal(next.length, 1);
  assert.equal(next[0].id, 'r1');
  assert.equal(next[0].source, 'operation_sheet');
});

test('mergePaymentAllocation treats card as equivalent to machine when matching', () => {
  const current = [makeRow({ id: 'r1', method: 'machine', amount: '100', status: 'draft', source: 'checkout' })];
  const next = mergePaymentAllocation(current, { method: 'card', amount: '100' }, 'new');
  assert.equal(next.length, 1);
  assert.equal(next[0].id, 'r1');
  assert.equal(next[0].method, 'card');
});

test('mergePaymentAllocation does not replace a confirmed row; it prepends', () => {
  const current = [makeRow({ id: 'r1', method: 'cash', amount: '100', status: 'confirmed', source: 'checkout' })];
  const next = mergePaymentAllocation(current, { method: 'cash', amount: '100' }, 'new');
  assert.equal(next.length, 2);
  assert.equal(next[0].id, 'new');
  assert.equal(next[1].id, 'r1');
});

test('mergePaymentAllocation filters empty checkout rows', () => {
  const current = [makeRow({ id: 'r1', method: 'cash', amount: '0', status: 'draft', source: 'checkout' })];
  const next = mergePaymentAllocation(current, { method: 'wallet', amount: '50' }, 'new');
  assert.equal(next.length, 1);
  assert.equal(next[0].id, 'new');
});

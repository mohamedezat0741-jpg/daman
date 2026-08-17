import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildCheckoutFingerprint, CHECKOUT_IN_FLIGHT_WINDOW_MS, isDuplicateInFlight, resolveCheckoutIntent } from '../checkout-intent';
import { makeContext, makeDraft, makeLine, makePayment, makePricing } from './_fixtures';

function fpInput(overrides: Partial<Parameters<typeof buildCheckoutFingerprint>[0]> = {}) {
  return {
    draft: makeDraft({ pricing: makePricing({ subtotal: 100, grandTotal: 100 }), lines: [makeLine()] }),
    context: makeContext(),
    payment: makePayment({ method: 'cash', amount: 100 }),
    splitEnabled: false,
    splitRows: [],
    ...overrides
  };
}

test('buildCheckoutFingerprint returns empty string when draft or context is null', () => {
  assert.equal(buildCheckoutFingerprint(fpInput({ draft: null })), '');
  assert.equal(buildCheckoutFingerprint(fpInput({ context: null })), '');
});

test('buildCheckoutFingerprint is deterministic for identical input', () => {
  assert.equal(buildCheckoutFingerprint(fpInput()), buildCheckoutFingerprint(fpInput()));
});

test('buildCheckoutFingerprint changes when the cart changes', () => {
  const a = buildCheckoutFingerprint(fpInput());
  const b = buildCheckoutFingerprint(fpInput({ draft: makeDraft({ pricing: makePricing({ subtotal: 100, grandTotal: 100 }), lines: [makeLine({ qty: 2 })] }) }));
  assert.notEqual(a, b);
});

test('buildCheckoutFingerprint defaults customer to cash and staff to auto', () => {
  const parts = buildCheckoutFingerprint(fpInput()).split('::');
  assert.equal(parts[3], 'cash');
  assert.equal(parts[4], 'auto');
});

test('resolveCheckoutIntent generates a key when prev is null', () => {
  let calls = 0;
  const makeId = () => { calls++; return `id-${calls}`; };
  const intent = resolveCheckoutIntent(null, 'fp-1', makeId);
  assert.deepEqual(intent, { fingerprint: 'fp-1', idempotencyKey: 'id-1' });
  assert.equal(calls, 1);
});

test('resolveCheckoutIntent regenerates the key on fingerprint mismatch', () => {
  let calls = 0;
  const makeId = () => { calls++; return `id-${calls}`; };
  const intent = resolveCheckoutIntent({ fingerprint: 'old', idempotencyKey: 'k0' }, 'fp-new', makeId);
  assert.deepEqual(intent, { fingerprint: 'fp-new', idempotencyKey: 'id-1' });
  assert.equal(calls, 1);
});

test('resolveCheckoutIntent returns prev unchanged and does NOT call makeId on match', () => {
  let calls = 0;
  const makeId = () => { calls++; return `id-${calls}`; };
  const prev = { fingerprint: 'fp-1', idempotencyKey: 'k-keep' };
  const intent = resolveCheckoutIntent(prev, 'fp-1', makeId);
  assert.equal(intent, prev);
  assert.equal(calls, 0);
});

test('isDuplicateInFlight boundary and fingerprint behavior', () => {
  assert.equal(CHECKOUT_IN_FLIGHT_WINDOW_MS, 30000);
  assert.equal(isDuplicateInFlight(null, 'fp', 1000), false);
  assert.equal(isDuplicateInFlight({ fingerprint: 'fp', startedAt: 1000, idempotencyKey: 'k' }, 'fp', 1000 + 29999), true);
  assert.equal(isDuplicateInFlight({ fingerprint: 'fp', startedAt: 0, idempotencyKey: 'k' }, 'fp', 30000), false);
  assert.equal(isDuplicateInFlight({ fingerprint: 'fp', startedAt: 1000, idempotencyKey: 'k' }, 'other', 1001), false);
});

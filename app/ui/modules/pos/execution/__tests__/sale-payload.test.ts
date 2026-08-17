import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSaleSubmissionPayload } from '../sale-payload';
import { makeContext, makeDraft, makeLine, makePayment, makePricing, makeRow } from './_fixtures';

const KEY = 'idem-1';

test('throws when actorUserId is missing', () => {
  const draft = makeDraft({ pricing: makePricing({ subtotal: 100, grandTotal: 100 }), lines: [makeLine()] });
  assert.throws(() => buildSaleSubmissionPayload(draft, makePayment(), makeContext(), '', KEY), /الجلسة الحالية غير صالحة/);
});

test('throws when store or warehouse context is incomplete', () => {
  const draft = makeDraft({ pricing: makePricing({ subtotal: 100, grandTotal: 100 }), lines: [makeLine()] });
  assert.throws(
    () => buildSaleSubmissionPayload(draft, makePayment(), makeContext({ storeId: null }), 'user-1', KEY),
    /السياق التشغيلي غير مكتمل/
  );
});

test('throws when split rows contain no confirmed payments', () => {
  const draft = makeDraft({ pricing: makePricing({ subtotal: 100, grandTotal: 100 }), lines: [makeLine()] });
  const rows = [makeRow({ method: 'cash', amount: '100', status: 'pending' })];
  assert.throws(
    () => buildSaleSubmissionPayload(draft, makePayment(), makeContext(), 'user-1', KEY, rows),
    /لا توجد دفعات مؤكدة/
  );
});

test('throws when a cash payment has no cashbox', () => {
  const draft = makeDraft({ paymentMethod: 'cash', pricing: makePricing({ subtotal: 100, grandTotal: 100 }), lines: [makeLine()] });
  assert.throws(
    () => buildSaleSubmissionPayload(draft, makePayment({ method: 'cash', amount: 100 }), makeContext({ cashboxId: null }), 'user-1', KEY),
    /لا يمكن تنفيذ جزء نقدي بدون خزنة/
  );
});

test('single cash payment shape', () => {
  const draft = makeDraft({ paymentMethod: 'cash', pricing: makePricing({ subtotal: 100, grandTotal: 100 }), lines: [makeLine({ unitPrice: 100 })] });
  const payload = buildSaleSubmissionPayload(draft, makePayment({ method: 'cash', amount: 100, reference: 'CASH-1' }), makeContext(), 'user-1', KEY);
  assert.equal(payload.payments.length, 1);
  assert.equal(payload.payments[0].method, 'cash');
  assert.equal(payload.payments[0].amount, 100);
  assert.equal(payload.terminalId, undefined);
  assert.equal(payload.idempotencyKey, KEY);
  assert.equal(payload.userId, 'user-1');
});

test('single card payment carries terminalId at line and top level', () => {
  const draft = makeDraft({ paymentMethod: 'card', terminalId: 'term-1', pricing: makePricing({ subtotal: 100, grandTotal: 100 }), lines: [makeLine()] });
  const payload = buildSaleSubmissionPayload(draft, makePayment({ method: 'card', amount: 100 }), makeContext(), 'user-1', KEY);
  assert.equal(payload.payments[0].method, 'card');
  assert.equal(payload.payments[0].terminalId, 'term-1');
  assert.equal(payload.terminalId, 'term-1');
});

test('single wallet payment carries walletId', () => {
  const draft = makeDraft({ paymentMethod: 'wallet', walletId: 'w-1', pricing: makePricing({ subtotal: 100, grandTotal: 100 }), lines: [makeLine()] });
  const payload = buildSaleSubmissionPayload(draft, makePayment({ method: 'wallet', amount: 100 }), makeContext(), 'user-1', KEY);
  assert.equal(payload.payments[0].method, 'wallet');
  assert.equal(payload.payments[0].walletId, 'w-1');
});

test('single machine payment maps to card method', () => {
  const draft = makeDraft({ paymentMethod: 'machine', terminalId: 'term-9', pricing: makePricing({ subtotal: 100, grandTotal: 100 }), lines: [makeLine()] });
  const payload = buildSaleSubmissionPayload(draft, makePayment({ method: 'machine', amount: 100 }), makeContext(), 'user-1', KEY);
  assert.equal(payload.payments[0].method, 'card');
  assert.equal(payload.terminalId, 'term-9');
});

test('split branch keeps only confirmed positive rows and maps machine to card', () => {
  const draft = makeDraft({ pricing: makePricing({ subtotal: 100, grandTotal: 100 }), lines: [makeLine()] });
  const rows = [
    makeRow({ id: 'a', method: 'cash', amount: '60', status: 'confirmed' }),
    makeRow({ id: 'b', method: 'machine', amount: '40', status: 'confirmed', terminalId: 't-1' }),
    makeRow({ id: 'c', method: 'card', amount: '30', status: 'pending', terminalId: 't-2' })
  ];
  const payload = buildSaleSubmissionPayload(draft, makePayment(), makeContext(), 'user-1', KEY, rows);
  assert.equal(payload.payments.length, 2);
  assert.deepEqual(payload.payments.map((p) => p.method), ['cash', 'card']);
});

test('distributes order discount proportionally across lines with 2dp rounding', () => {
  const draft = makeDraft({
    paymentMethod: 'cash',
    pricing: makePricing({ subtotal: 100, grandTotal: 90, orderDiscountTotal: 10 }),
    lines: [makeLine({ lineId: 'l1', productId: 'p1', qty: 1, unitPrice: 60 }), makeLine({ lineId: 'l2', productId: 'p2', qty: 1, unitPrice: 40 })]
  });
  const payload = buildSaleSubmissionPayload(draft, makePayment({ method: 'cash', amount: 90 }), makeContext(), 'user-1', KEY);
  assert.equal(payload.lines[0].discount, 6);
  assert.equal(payload.lines[1].discount, 4);
});

test('subtotal of zero yields zero line share without NaN', () => {
  const draft = makeDraft({
    paymentMethod: 'cash',
    pricing: makePricing({ subtotal: 0, grandTotal: 0, orderDiscountTotal: 0 }),
    lines: [makeLine({ unitPrice: 0, qty: 1, lineDiscount: 0 })]
  });
  const payload = buildSaleSubmissionPayload(draft, makePayment({ method: 'cash', amount: 0 }), makeContext(), 'user-1', KEY);
  assert.equal(payload.lines[0].discount, 0);
  assert.equal(Number.isNaN(payload.lines[0].discount), false);
});

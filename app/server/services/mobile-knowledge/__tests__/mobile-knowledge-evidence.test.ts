import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchEvidence, normalizeEvidenceText, EVIDENCE_NORMALIZATION_VERSION } from '../mobile-knowledge-evidence.js';

// MKI-16A: the evidence match contract — exact-first (repeated identical raw quote is NOT ambiguity), then the
// fix-6 normalized contract: 0 => not_found, 1 => normalized, >1 => ambiguous. Offsets always refer to RAW text.

test('1. exact match returns first-occurrence offsets; the quote slices back verbatim', () => {
  const doc = 'Battery: 5000 mAh typical. Fast charging 25W.';
  const r = matchEvidence(doc, '5000 mAh');
  assert.equal(r.method, 'exact');
  assert.equal(doc.slice(r.startOffset!, r.endOffset!), '5000 mAh');
});

test('2. REPEATED identical raw quote is NOT ambiguity: method=exact with the FIRST occurrence (fix-6 policy)', () => {
  const doc = 'USB-C port. USB-C charging supported.';
  const r = matchEvidence(doc, 'USB-C');
  assert.equal(r.method, 'exact');
  assert.equal(r.startOffset, 0);
  assert.equal(doc.slice(r.startOffset!, r.endOffset!), 'USB-C');
});

test('3. normalized contract: zero => not_found; exactly one => normalized with raw-projected offsets', () => {
  const doc = 'السعة: ٥٠٠٠ مللي أمبير';
  const none = matchEvidence(doc, 'شاشة أموليد');
  assert.equal(none.method, 'not_found');
  assert.equal(none.startOffset, null);
  const one = matchEvidence(doc, '5000 مللي أمبير'); // Arabic-Indic digits in doc, Latin in quote
  assert.equal(one.method, 'normalized');
  assert.equal(one.normalizedMatchCount, 1);
  assert.ok(one.startOffset != null && one.endOffset! > one.startOffset!, 'offsets projected onto raw text');
  assert.ok(doc.slice(one.startOffset!, one.endOffset!).includes('٥٠٠٠'), 'raw span covers the original Arabic digits');
});

test('4. normalized contract: more than one normalized occurrence => ambiguous with NULL offsets', () => {
  // the raw quote uses Arabic-Indic digits so the EXACT pass fails; normalized it matches BOTH spans => ambiguous
  const doc = 'شحن 25W سريع، ثم شحن 25w سريع أيضًا';
  const r = matchEvidence(doc, 'شحن ٢٥W سريع');
  assert.equal(r.method, 'ambiguous');
  assert.equal(r.normalizedMatchCount, 2);
  assert.equal(r.startOffset, null);
  assert.equal(r.endOffset, null);
});

test('5. Arabic normalization: tashkeel/tatweel stripped, digits unified, whitespace collapsed — deterministic', () => {
  const a = normalizeEvidenceText('بَطّاريـــة   ٥٠٠٠');
  const b = normalizeEvidenceText('بطارية 5000');
  assert.equal(a.normalized, b.normalized);
  assert.deepEqual(normalizeEvidenceText('بَطّاريـــة   ٥٠٠٠'), a, 'deterministic');
});

test('6. normalization keeps a raw-offset map consistent with the normalized string', () => {
  const raw = '  Fast   Charging  25W ';
  const { normalized, map } = normalizeEvidenceText(raw);
  assert.equal(normalized, 'fast charging 25w');
  assert.equal(map.length, normalized.length);
  // every mapped index points into the raw string
  for (const idx of map) assert.ok(idx >= 0 && idx < raw.length);
});

test('7. empty quote is not_found; version constant is stable', () => {
  assert.equal(matchEvidence('anything', '').method, 'not_found');
  assert.equal(EVIDENCE_NORMALIZATION_VERSION, 'evnorm-1');
});

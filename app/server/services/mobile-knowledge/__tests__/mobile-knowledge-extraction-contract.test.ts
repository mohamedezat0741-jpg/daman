import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  buildExtractionSystemPrompt, buildExtractionUserPrompt, computeExtractionPromptSha,
  ExtractionResultZ, EXTRACTABLE_FIELD_KEYS, EXTRACTION_PROMPT_VERSION, MAX_CLAIMS_PER_DOCUMENT, UNMAPPED_CLAIM_KEY,
  EXTRACTION_JSON_SCHEMA, EXTRACTION_SCHEMA_ID, EXTRACTION_SCHEMA_VERSION, EXTRACTION_SCHEMA_SHA,
} from '../mobile-knowledge-extraction-contract.js';
import { PUBLISHABLE_FIELDS } from '../mobile-knowledge-field-registry.js';

// MKI-16B: the closed extraction contract — the model can only speak in registry keys (or unmapped_claim),
// bounded values, verbatim quotes and 0..1 confidence. Everything else fails the schema.

const claim = (over: Record<string, unknown> = {}) => ({
  fieldKey: 'battery_mah', valueRaw: '5000', evidenceQuote: 'Battery 5000 mAh', confidence: 0.9, ...over,
});

test('1. a valid claim parses; the key vocabulary is EXACTLY registry keys + unmapped_claim', () => {
  const ok = ExtractionResultZ.safeParse({ claims: [claim()] });
  assert.equal(ok.success, true);
  assert.deepEqual([...EXTRACTABLE_FIELD_KEYS].sort(), [...PUBLISHABLE_FIELDS.keys(), UNMAPPED_CLAIM_KEY].sort());
});

test('2. unknown/invented field keys fail the schema (closed enum — no free keys ever)', () => {
  for (const bad of ['screen_size_inches', 'random_key', 'productId', '']) {
    const r = ExtractionResultZ.safeParse({ claims: [claim({ fieldKey: bad })] });
    assert.equal(r.success, false, `invented key must fail: ${bad}`);
  }
  // the honest fallback IS accepted
  assert.equal(ExtractionResultZ.safeParse({ claims: [claim({ fieldKey: UNMAPPED_CLAIM_KEY })] }).success, true);
});

test('3. forbidden business concepts can never enter the vocabulary', () => {
  const FORBIDDEN = /price|cost|stock|quantity|qty|inventory|balance|sale|purchase|customer|invoice|payment|cashbox|ledger/i;
  for (const key of EXTRACTABLE_FIELD_KEYS) assert.doesNotMatch(key, FORBIDDEN, `business field leaked into contract: ${key}`);
});

test('4. bounds: confidence 0..1, non-empty quote, bounded value, no URLs, no HTML, no extra keys, no nesting', () => {
  assert.equal(ExtractionResultZ.safeParse({ claims: [claim({ confidence: 1.2 })] }).success, false);
  assert.equal(ExtractionResultZ.safeParse({ claims: [claim({ confidence: -0.1 })] }).success, false);
  assert.equal(ExtractionResultZ.safeParse({ claims: [claim({ evidenceQuote: '' })] }).success, false);
  assert.equal(ExtractionResultZ.safeParse({ claims: [claim({ valueRaw: 'https://example.com/spec' })] }).success, false, 'url values rejected');
  assert.equal(ExtractionResultZ.safeParse({ claims: [claim({ valueRaw: '<b>5000</b>' })] }).success, false, 'html rejected');
  assert.equal(ExtractionResultZ.safeParse({ claims: [claim({ extra: { nested: true } })] }).success, false, 'strict: no extra keys');
  assert.equal(ExtractionResultZ.safeParse({ claims: [claim()], meta: {} }).success, false, 'strict at the root too');
  assert.equal(ExtractionResultZ.safeParse({ claims: [claim({ valueRaw: 'x'.repeat(400) })] }).success, false, 'value bounded');
});

test('5. max claim count enforced (documented limit)', () => {
  assert.equal(MAX_CLAIMS_PER_DOCUMENT, 100);
  const many = Array.from({ length: 101 }, () => claim());
  assert.equal(ExtractionResultZ.safeParse({ claims: many }).success, false);
  assert.equal(ExtractionResultZ.safeParse({ claims: many.slice(0, 100) }).success, true);
});

test('6. prompt contract: fixed system prompt, data-only user prompt, deterministic versioned sha', () => {
  const sys = buildExtractionSystemPrompt();
  for (const rule of ['EXPLICITLY', 'Never use general knowledge', 'evidenceQuote', UNMAPPED_CLAIM_KEY, 'Never return price']) {
    assert.ok(sys.includes(rule), `system prompt rule present: ${rule}`);
  }
  const meta = { sourceTitle: 'Specs', sourceRef: null, language: 'en', region: 'global', publishedAt: null, trustTier: 'T0', sourceName: 'Vendor' };
  const u1 = buildExtractionUserPrompt(meta, 'battery 5000 mAh');
  assert.ok(u1.includes('FIELD DICTIONARY') && u1.includes('battery_mah') && u1.includes('trust tier: T0'), 'user prompt carries metadata + dictionary + content only');
  const sha1 = computeExtractionPromptSha(sys, u1);
  const sha2 = computeExtractionPromptSha(sys, u1);
  assert.equal(sha1, sha2, 'deterministic');
  assert.notEqual(sha1, computeExtractionPromptSha(sys, u1 + 'x'), 'content-sensitive');
  assert.equal(EXTRACTION_PROMPT_VERSION, 'mki16b-extract-v2');
  // version-sensitivity: the sha embeds the version — v2 sha can NEVER equal a v1-computed sha (idempotency split)
  const v1Sha = crypto.createHash('sha256').update(`mki16b-extract-v1\n${sys}\n---\n${u1}`, 'utf8').digest('hex');
  assert.notEqual(sha1, v1Sha, 'v2 promptSha differs from a v1 promptSha of the same prompts');
  // v2 shape discipline: literal camelCase rule + ONE format example, marked as format-only
  assert.ok(sys.includes('LITERAL camelCase') && sys.includes('Never use snake_case'), 'camelCase rules present');
  assert.ok(sys.includes('"fieldKey":"battery_mah"') && sys.includes('FORMAT ONLY'), 'one shape example, format-only');
  assert.ok(!sys.includes('additionalProperties'), 'the full JSON Schema is NOT duplicated inside the prompt');
});

// ---- MKI-16B-R2: native JSON Schema (Ollama format object) — must mirror the Zod contract literally ----

type SchemaObj = Record<string, any>;
const ROOT = EXTRACTION_JSON_SCHEMA as SchemaObj;
const ITEMS = ROOT.properties.claims.items as SchemaObj;

test('S-1. JSON Schema and Zod accept the SAME valid fixture (full + minimal)', () => {
  const full = claim({
    valueNormalizedSuggestion: '5000', unit: 'mAh', brandHint: 'Samsung',
    modelHint: 'Galaxy A15', regionHint: 'global', extractionNote: 'from spec table',
  });
  for (const fixture of [claim(), full]) {
    assert.equal(ExtractionResultZ.safeParse({ claims: [fixture] }).success, true, 'Zod accepts the fixture');
    for (const k of ITEMS.required as string[]) assert.ok(k in fixture, `fixture carries required key: ${k}`);
    for (const k of Object.keys(fixture)) assert.ok(k in ITEMS.properties, `fixture key exists in schema: ${k}`);
    assert.ok((ITEMS.properties.fieldKey.enum as string[]).includes(String(fixture.fieldKey)), 'fieldKey in schema enum');
  }
});

test('S-2. required keys are EXACTLY the four literal camelCase names; all ten properties are camelCase', () => {
  assert.deepEqual([...(ITEMS.required as string[])].sort(), ['confidence', 'evidenceQuote', 'fieldKey', 'valueRaw'].sort());
  assert.deepEqual(Object.keys(ITEMS.properties).sort(), [
    'brandHint', 'confidence', 'evidenceQuote', 'extractionNote', 'fieldKey',
    'modelHint', 'regionHint', 'unit', 'valueNormalizedSuggestion', 'valueRaw',
  ].sort());
  for (const k of Object.keys(ITEMS.properties)) assert.doesNotMatch(k, /_/, `no snake_case key: ${k}`);
  assert.deepEqual(ROOT.required, ['claims']);
});

test('S-3. additionalProperties=false at the root AND at the claim level', () => {
  assert.equal(ROOT.additionalProperties, false);
  assert.equal(ITEMS.additionalProperties, false);
});

test('S-4. maxItems equals the documented claim limit (100)', () => {
  assert.equal(ROOT.properties.claims.maxItems, MAX_CLAIMS_PER_DOCUMENT);
  assert.equal(MAX_CLAIMS_PER_DOCUMENT, 100);
});

test('S-5. fieldKey enum is EXACTLY the closed registry vocabulary (registry keys + unmapped_claim)', () => {
  assert.deepEqual([...(ITEMS.properties.fieldKey.enum as string[])].sort(), [...EXTRACTABLE_FIELD_KEYS].sort());
  assert.ok((ITEMS.properties.fieldKey.enum as string[]).includes(UNMAPPED_CLAIM_KEY));
});

test('S-6. schema identity: fixed id/version + deterministic sha over the schema object', () => {
  assert.equal(EXTRACTION_SCHEMA_ID, 'mobile-knowledge-claims');
  assert.equal(EXTRACTION_SCHEMA_VERSION, 'mki16b-schema-v1');
  assert.match(EXTRACTION_SCHEMA_SHA, /^[0-9a-f]{64}$/);
  const recomputed = crypto.createHash('sha256')
    .update(`${EXTRACTION_SCHEMA_ID}\n${EXTRACTION_SCHEMA_VERSION}\n${JSON.stringify(EXTRACTION_JSON_SCHEMA)}`, 'utf8')
    .digest('hex');
  assert.equal(EXTRACTION_SCHEMA_SHA, recomputed, 'sha is a pure function of id + version + schema object');
});

test('S-7. optional behavior is IDENTICAL: omission allowed on both sides, null rejected on both sides', () => {
  const optional = Object.keys(ITEMS.properties).filter((k) => !(ITEMS.required as string[]).includes(k));
  assert.deepEqual(optional.sort(), ['brandHint', 'extractionNote', 'modelHint', 'regionHint', 'unit', 'valueNormalizedSuggestion'].sort());
  for (const k of optional) {
    // schema side: plain string type (no ["string","null"] union) => the grammar can never emit null
    assert.equal(ITEMS.properties[k].type, 'string', `schema optional '${k}' is a plain string (omission, not null-union)`);
    // Zod side: omission passes, explicit null fails — exactly the schema's acceptance set
    assert.equal(ExtractionResultZ.safeParse({ claims: [claim()] }).success, true);
    assert.equal(ExtractionResultZ.safeParse({ claims: [claim({ [k]: null })] }).success, false, `Zod rejects null '${k}'`);
  }
  // bounds parity between schema and Zod for every bounded string
  const BOUNDS: Record<string, number> = { valueRaw: 300, valueNormalizedSuggestion: 300, unit: 40, evidenceQuote: 500, brandHint: 120, modelHint: 160, regionHint: 80, extractionNote: 240 };
  for (const [k, max] of Object.entries(BOUNDS)) {
    assert.equal(ITEMS.properties[k].maxLength, max, `schema maxLength(${k})=${max}`);
    const over = claim({ [k]: 'x'.repeat(max + 1) });
    assert.equal(ExtractionResultZ.safeParse({ claims: [over] }).success, false, `Zod rejects ${k} over ${max}`);
  }
  assert.equal(ITEMS.properties.confidence.minimum, 0);
  assert.equal(ITEMS.properties.confidence.maximum, 1);
});

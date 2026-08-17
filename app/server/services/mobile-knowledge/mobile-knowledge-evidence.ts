// Mobile Knowledge — Evidence Normalization & Match Contract (MKI-16A). PURE — no DB, no network, no side effects.
//
// The contract that decides whether an extracted claim's evidence quote is REALLY present in its immutable raw
// document. Order: (1) EXACT raw match — a repeated identical raw quote is NOT ambiguity (identical text is the
// same evidence): method='exact' with the offsets of the FIRST occurrence. (2) NORMALIZED match on the versioned
// normalization pipeline: zero matches => 'not_found'; exactly one => 'normalized' (offsets mapped back to the RAW
// text); more than one => 'ambiguous'. not_found/ambiguous claims are TECHNICAL rejections — schema-level CHECKs
// in migration 124 make hybrid states impossible.

export const EVIDENCE_NORMALIZATION_VERSION = 'evnorm-1';
export const CAPTURE_PARSER_VERSION = 'capture-1';

export type EvidenceMatchMethod = 'exact' | 'normalized' | 'not_found' | 'ambiguous';

export interface EvidenceMatchResult {
  method: EvidenceMatchMethod;
  startOffset: number | null;   // offsets in the RAW content text
  endOffset: number | null;     // exclusive; end > start when method is decisive
  quoteNormalized: string;
  normalizedMatchCount: number; // number of normalized occurrences considered (fix-6 contract)
}

const TASHKEEL = /[ؐ-ًؚ-ٰٟۖ-ۜ۟-۪ۨ-ۭ]/;
const TATWEEL = 'ـ';
const ARABIC_DIGITS: Record<string, string> = { '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4', '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9', '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4', '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9' };
const QUOTES = new Set(['‘', '’', '“', '”', '«', '»']);
const DASHES = new Set(['‐', '‑', '‒', '–', '—', '―']);

// evnorm-1: NFKC -> Arabic-Indic digits to Latin -> strip tashkeel/tatweel -> unify quotes/dashes -> lowercase ->
// collapse whitespace runs to a single space. Returns the normalized string PLUS a map from each normalized char
// index to its originating RAW char index so normalized spans can be projected back onto the raw text.
export function normalizeEvidenceText(raw: string): { normalized: string; map: number[] } {
  const out: string[] = [];
  const map: number[] = [];
  let lastWasSpace = true; // leading whitespace is dropped
  for (let i = 0; i < raw.length; i += 1) {
    // NFKC per original char keeps the raw index mapping exact (multi-char expansions map to the same raw index)
    const nfkc = raw[i].normalize('NFKC');
    for (const chRaw of nfkc) {
      let ch = chRaw;
      if (TASHKEEL.test(ch) || ch === TATWEEL) continue;
      if (ARABIC_DIGITS[ch] != null) ch = ARABIC_DIGITS[ch];
      if (QUOTES.has(ch)) ch = "'";
      if (DASHES.has(ch)) ch = '-';
      if (/\s/.test(ch)) {
        if (lastWasSpace) continue;
        out.push(' '); map.push(i); lastWasSpace = true; continue;
      }
      out.push(ch.toLowerCase()); map.push(i); lastWasSpace = false;
    }
  }
  // trailing space
  while (out.length && out[out.length - 1] === ' ') { out.pop(); map.pop(); }
  return { normalized: out.join(''), map };
}

function allIndexesOf(hay: string, needle: string): number[] {
  const idxs: number[] = [];
  if (!needle) return idxs;
  let i = hay.indexOf(needle);
  while (i >= 0) { idxs.push(i); i = hay.indexOf(needle, i + 1); }
  return idxs;
}

export function matchEvidence(contentRaw: string, quoteRaw: string): EvidenceMatchResult {
  const content = String(contentRaw ?? '');
  const quote = String(quoteRaw ?? '');
  const { normalized: quoteNormalized } = normalizeEvidenceText(quote);

  // (1) exact raw match — first occurrence wins; repetition of the IDENTICAL raw quote is not ambiguity.
  if (quote.length > 0) {
    const at = content.indexOf(quote);
    if (at >= 0) {
      return { method: 'exact', startOffset: at, endOffset: at + quote.length, quoteNormalized, normalizedMatchCount: allIndexesOf(content, quote).length };
    }
  }

  // (2) normalized match — fix-6 contract: 0 => not_found, 1 => normalized, >1 => ambiguous.
  if (!quoteNormalized) return { method: 'not_found', startOffset: null, endOffset: null, quoteNormalized, normalizedMatchCount: 0 };
  const doc = normalizeEvidenceText(content);
  const hits = allIndexesOf(doc.normalized, quoteNormalized);
  if (hits.length === 0) return { method: 'not_found', startOffset: null, endOffset: null, quoteNormalized, normalizedMatchCount: 0 };
  if (hits.length > 1) return { method: 'ambiguous', startOffset: null, endOffset: null, quoteNormalized, normalizedMatchCount: hits.length };
  const n0 = hits[0];
  const nEnd = n0 + quoteNormalized.length - 1;
  const startOffset = doc.map[n0];
  const endOffset = doc.map[nEnd] + 1; // exclusive, projected onto RAW text
  return { method: 'normalized', startOffset, endOffset, quoteNormalized, normalizedMatchCount: 1 };
}

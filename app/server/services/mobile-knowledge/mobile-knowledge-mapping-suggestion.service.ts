// Mobile Knowledge — Header Mapping Suggestions (Phase MKI-15 Workstream B). PURE / READ-ONLY / ADVISORY.
//
// Suggests a canonical mapping target for supplier file headers (Arabic + English aliases) so a human can build or
// fix an MKI-11A mapping template faster. It performs NO DB access, NO network, NO writes, and NEVER persists a
// suggestion — creating/updating a template stays an explicit, confirmed action through the existing MKI-11A
// service (which re-validates every target against its own ALLOWED_TARGETS / FORBIDDEN_TARGET rules). Money/stock/
// business headers are ALWAYS classified out_of_scope (never mapped); compatibility claims are ALWAYS needs_review
// (advisory only — Compatibility Studio remains the governed authority); unknown headers stay unmapped — no
// guessing, no AI-generated facts. supplier_sku remains an external reference only.

export type SuggestionClassification = 'mapped' | 'out_of_scope' | 'needs_review' | 'unmapped';
export type SuggestionConfidence = 'high' | 'medium' | 'low';

export interface HeaderMappingSuggestion {
  sourceHeader: string;
  suggestedTarget: string | null;          // canonical MKI-11A target, or null when unmapped
  classification: SuggestionClassification;
  confidence: SuggestionConfidence;
  reasonAr: string;
  reasonEn: string;
  // low confidence / needs_review / unmapped must never be auto-applied — a human decides.
  requiresManualDecision: boolean;
  alreadyInTemplate: boolean;              // header already mapped by the provided existing template mapping
  duplicateTargetWith: string[];           // other headers suggesting the SAME canonical data target (informational)
}

export interface SuggestHeaderMappingsInput {
  headers?: unknown;
  // optional current template mapping (source header -> canonical target) — marks headers already covered.
  existingMapping?: Record<string, string>;
}

export interface SuggestHeaderMappingsResult {
  ok: true;
  suggestions: HeaderMappingSuggestion[];
  summary: {
    total: number; mapped: number; outOfScope: number; needsReview: number; unmapped: number;
    highConfidence: number; mediumConfidence: number; lowConfidence: number;
    duplicateTargets: Array<{ target: string; headers: string[] }>;
  };
  safety: {
    advisoryOnly: true; nothingPersisted: true; noNetwork: true;
    priceStockAlwaysOutOfScope: true; compatibilityClaimsNeedReview: true; supplierSkuExternalOnly: true;
  };
}

const MAX_HEADERS = 100; // mirrors MAX_COLS in the MKI-10B analyzer

// Normalize a header for alias lookup: Latin tokens collapse to snake_case; Arabic (non-Latin) headers keep their
// trimmed lowercased text with inner whitespace collapsed to a single space.
function aliasKey(h: string): string {
  const raw = String(h ?? '').trim().toLowerCase();
  const latin = raw.replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  return latin || raw.replace(/\s+/g, ' ');
}

// ---- exact alias dictionaries (Arabic + English), alias -> canonical MKI-11A target ----
const EXACT_ALIAS: Record<string, string> = {
  // supplier SKU — EXTERNAL reference only, never a product id
  'كود المورد': 'supplier_sku_external', 'رقم الصنف': 'supplier_sku_external',
  supplier_sku: 'supplier_sku_external', sku: 'supplier_sku_external', item_code: 'supplier_sku_external',
  source_sku: 'supplier_sku_external',
  // accessory type
  'نوع الملحق': 'accessory_type', 'نوع الإكسسوار': 'accessory_type', accessory_type: 'accessory_type', type: 'accessory_type', part_type: 'part_type',
  // brand
  'العلامة التجارية': 'brand', 'الماركة': 'brand', brand: 'brand', manufacturer: 'brand', make: 'brand',
  // model
  'الموديل': 'model', 'الطراز': 'model', model: 'model', device_model: 'model', device: 'model',
  // connector
  'نوع الموصل': 'connector', 'المنفذ': 'connector', connector: 'connector', port_type: 'connector', cable_type: 'cable_type', port: 'connector',
  // wattage
  'القدرة وات': 'wattage', 'القدرة': 'wattage', wattage: 'wattage', power: 'wattage', watt: 'wattage', charging_watts: 'wattage',
  // standard
  'معيار الشحن': 'standard', standard: 'standard', charging_standard: 'standard',
  // notes
  'ملاحظات المورد': 'notes', 'ملاحظات': 'notes', 'الوصف': 'notes', notes: 'notes', note: 'notes', description: 'notes', remarks: 'notes',
};

// money / stock / business headers — ALWAYS out_of_scope, exact aliases first…
const OUT_OF_SCOPE_ALIAS = new Set([
  'السعر', 'سعر الجملة', 'سعر البيع', 'التكلفة', 'price', 'cost', 'wholesale', 'retail', 'msrp',
  'الكمية', 'المخزون', 'الرصيد', 'quantity', 'qty', 'stock', 'inventory', 'availability', 'balance',
].map((s) => String(s)));
// …then a defensive pattern for composed headers (unit_price, stock_qty, …). Mirrors the MKI-10B analyzer intent.
const OUT_OF_SCOPE_PATTERN = /(^|_)(price|cost|wholesale|retail|msrp|stock|qty|quantity|inventory|availability|balance|invoice|payment|cashbox|ledger|product_?id)($|_)/;
const OUT_OF_SCOPE_AR_PATTERN = /سعر|تكلفة|كمية|مخزون|رصيد/;

// compatibility claims — advisory only, ALWAYS needs_review, never a governed write.
const NEEDS_REVIEW_ALIAS = new Set(['ادعاء التوافق', 'التوافق', 'متوافق مع', 'compatibility', 'compatible_with', 'fitment_claim', 'fitment', 'fits']);
const NEEDS_REVIEW_PATTERN = /(^|_)(compat|compatible|fitment)($|_|ibility)/;
const NEEDS_REVIEW_AR_PATTERN = /توافق|متوافق/;

// medium-confidence single-token hints (substring containment for composed Latin headers like supplier_item_code).
const CONTAINS_HINT: Array<{ token: string; target: string }> = [
  { token: 'sku', target: 'supplier_sku_external' }, { token: 'item_code', target: 'supplier_sku_external' },
  { token: 'brand', target: 'brand' }, { token: 'manufacturer', target: 'brand' },
  { token: 'model', target: 'model' },
  { token: 'accessory_type', target: 'accessory_type' },
  { token: 'connector', target: 'connector' }, { token: 'port', target: 'connector' },
  { token: 'watt', target: 'wattage' }, { token: 'power', target: 'wattage' },
  { token: 'note', target: 'notes' }, { token: 'description', target: 'notes' },
];

const AR_REASON: Record<SuggestionClassification, string> = {
  mapped: 'تطابق مع قاموس الأعمدة المعروف',
  out_of_scope: 'عمود مالي/مخزون — يُستبعد دائمًا ولا يُحفظ أبدًا',
  needs_review: 'ادعاء توافق — استشاري فقط ويحتاج مراجعة بشرية',
  unmapped: 'عمود غير معروف — لا تخمين؛ يتطلب قرارًا يدويًا',
};

function suggestion(sourceHeader: string, target: string | null, classification: SuggestionClassification, confidence: SuggestionConfidence, reasonEn: string, alreadyInTemplate: boolean): HeaderMappingSuggestion {
  return {
    sourceHeader, suggestedTarget: target, classification, confidence,
    reasonAr: AR_REASON[classification], reasonEn,
    requiresManualDecision: confidence === 'low' || classification !== 'mapped',
    alreadyInTemplate, duplicateTargetWith: [],
  };
}

export class MobileKnowledgeMappingSuggestionService {
  // PURE: no constructor deps, no DB handle, no filesystem, no network.
  suggestHeaderMappings(input: SuggestHeaderMappingsInput): SuggestHeaderMappingsResult {
    const rawHeaders = Array.isArray(input?.headers) ? input.headers : null;
    if (!rawHeaders) throw new Error('headers array is required');
    const headers = rawHeaders.map((h) => String(h ?? '').trim()).filter((h) => h.length > 0).slice(0, MAX_HEADERS);
    const existing = input?.existingMapping && typeof input.existingMapping === 'object' ? input.existingMapping : {};
    const existingByKey = new Map<string, string>();
    for (const [h, t] of Object.entries(existing)) existingByKey.set(aliasKey(h), String(t));

    const suggestions: HeaderMappingSuggestion[] = headers.map((h) => {
      const key = aliasKey(h);
      const already = existingByKey.has(key);

      // 1) explicit out-of-scope aliases/patterns win over everything (money/stock never map to data targets).
      if (OUT_OF_SCOPE_ALIAS.has(key) || OUT_OF_SCOPE_ALIAS.has(h.trim()) || OUT_OF_SCOPE_PATTERN.test(key) || OUT_OF_SCOPE_AR_PATTERN.test(h)) {
        return suggestion(h, 'out_of_scope', 'out_of_scope', 'high', 'price/stock/business column — always excluded, never persisted', already);
      }
      // 2) compatibility claims — advisory only.
      if (NEEDS_REVIEW_ALIAS.has(key) || NEEDS_REVIEW_ALIAS.has(h.trim()) || NEEDS_REVIEW_PATTERN.test(key) || NEEDS_REVIEW_AR_PATTERN.test(h)) {
        return suggestion(h, 'needs_review', 'needs_review', 'high', 'compatibility claim — advisory, requires human review (never a governed write)', already);
      }
      // 3) exact known alias (Arabic raw or normalized Latin).
      const exact = EXACT_ALIAS[key] ?? EXACT_ALIAS[h.trim()];
      if (exact) return suggestion(h, exact, 'mapped', 'high', `exact alias match → ${exact}`, already);
      // 4) contained token hint (composed Latin headers) — medium confidence, still manual to apply.
      for (const { token, target } of CONTAINS_HINT) {
        if (key.includes(token)) {
          const s = suggestion(h, target, 'mapped', 'medium', `header contains '${token}' → ${target}`, already);
          return s;
        }
      }
      // 5) weak single-word Latin header (short, alphabetic) — low confidence, NO target guess.
      if (/^[a-z]{2,12}$/.test(key)) return suggestion(h, null, 'unmapped', 'low', 'unrecognized short header — manual decision required', already);
      // 6) unknown — stays unmapped.
      return suggestion(h, null, 'unmapped', 'low', 'unknown header — no guess; requires manual mapping or out_of_scope/ignored', already);
    });

    // duplicate DATA-target detection (informational; out_of_scope/needs_review buckets naturally repeat).
    const byTarget = new Map<string, string[]>();
    for (const s of suggestions) {
      if (!s.suggestedTarget || s.classification !== 'mapped') continue;
      const list = byTarget.get(s.suggestedTarget) ?? [];
      list.push(s.sourceHeader);
      byTarget.set(s.suggestedTarget, list);
    }
    const duplicateTargets: Array<{ target: string; headers: string[] }> = [];
    for (const [target, hs] of byTarget) {
      if (hs.length > 1) {
        duplicateTargets.push({ target, headers: hs });
        for (const s of suggestions) if (s.suggestedTarget === target && s.classification === 'mapped') s.duplicateTargetWith = hs.filter((x) => x !== s.sourceHeader);
      }
    }

    const count = (f: (s: HeaderMappingSuggestion) => boolean) => suggestions.filter(f).length;
    return {
      ok: true,
      suggestions,
      summary: {
        total: suggestions.length,
        mapped: count((s) => s.classification === 'mapped'),
        outOfScope: count((s) => s.classification === 'out_of_scope'),
        needsReview: count((s) => s.classification === 'needs_review'),
        unmapped: count((s) => s.classification === 'unmapped'),
        highConfidence: count((s) => s.confidence === 'high'),
        mediumConfidence: count((s) => s.confidence === 'medium'),
        lowConfidence: count((s) => s.confidence === 'low'),
        duplicateTargets,
      },
      safety: {
        advisoryOnly: true, nothingPersisted: true, noNetwork: true,
        priceStockAlwaysOutOfScope: true, compatibilityClaimsNeedReview: true, supplierSkuExternalOnly: true,
      },
    };
  }
}

// Mobile Knowledge — Device Identity Suggestions (MKI-16C-R1). PURE — no DB, no network, no writes.
//
// Builds NON-BINDING device-identity suggestions for a claim from four ordered heuristic sources: extractor hints,
// the job's target_ref, and the trusted source name. Every suggestion is explicitly marked suggestionOnly + a
// heuristic confidence kind + requiresHumanConfirmation. Nothing here ever links, creates, or fuzzy-matches — the
// operator's explicit selection/confirmation is the ONLY authority (enforced in the review service).

export type SuggestionSource =
  | 'extractor_brand_hint' | 'extractor_model_hint' | 'target_ref' | 'source_name_brand_token';

export interface DeviceIdentitySuggestion {
  brandName: string | null;
  modelName: string | null;
  suggestionSources: SuggestionSource[];
  suggestionOnly: true;
  confidenceKind: 'heuristic';
  requiresHumanConfirmation: true;
}

// known brand tokens we may lift from a source name like "Samsung Official" — a CLOSED list, never a broad guess.
const KNOWN_BRAND_TOKENS = ['samsung', 'apple', 'xiaomi', 'oppo', 'realme', 'infinix', 'vivo', 'huawei', 'honor', 'nokia', 'motorola', 'google'] as const;

function clean(v: unknown): string | null {
  const s = v == null ? null : String(v).replace(/\s+/g, ' ').trim();
  return s ? s.slice(0, 160) : null;
}

// strip trailing qualifier words a source name commonly carries ("Official", "Store", …) to expose a brand token,
// but ONLY accept the result if it matches a known brand token — otherwise return null (never a blind guess).
function brandFromSourceName(sourceName: string | null): string | null {
  if (!sourceName) return null;
  const tokens = sourceName.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  for (const t of tokens) if ((KNOWN_BRAND_TOKENS as readonly string[]).includes(t)) {
    return t.charAt(0).toUpperCase() + t.slice(1);
  }
  return null;
}

export function buildDeviceIdentitySuggestion(input: {
  brandHint?: string | null; modelHint?: string | null; targetRef?: string | null; sourceName?: string | null;
}): DeviceIdentitySuggestion {
  const sources: SuggestionSource[] = [];
  let brandName: string | null = null;
  let modelName: string | null = null;

  const bHint = clean(input.brandHint);
  if (bHint) { brandName = bHint; sources.push('extractor_brand_hint'); }
  const mHint = clean(input.modelHint);
  if (mHint) { modelName = mHint; sources.push('extractor_model_hint'); }

  // target_ref is the operator-entered device LABEL on the job — a strong model suggestion when the model hint is absent
  const targetRef = clean(input.targetRef);
  if (!modelName && targetRef) { modelName = targetRef; sources.push('target_ref'); }

  // brand from the trusted source name (closed token list only)
  if (!brandName) {
    const b = brandFromSourceName(clean(input.sourceName));
    if (b) { brandName = b; sources.push('source_name_brand_token'); }
  }

  return { brandName, modelName, suggestionSources: sources, suggestionOnly: true, confidenceKind: 'heuristic', requiresHumanConfirmation: true };
}

// Mobile Knowledge Intelligence Center — pure normalization helpers (Phase MKI-3 skeleton).
// PURE functions only: string in -> string/number out. No DB, no network, no side effects. Used by adapters to
// normalize brand/model names so Arabic/English spelling variants and aliases resolve to the same identity when
// the importer (MKI-4) later matches against the existing device registry.

// Arabic diacritics + tatweel; collapse alef/hamza/ya/ta-marbuta variants to a canonical form.
const AR_DIACRITICS = /[ؗ-ًؚ-ْـ]/g;

export function normalizeName(input: string): string {
  return String(input ?? '')
    .trim()
    .toLowerCase()
    .replace(AR_DIACRITICS, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[^a-z0-9؀-ۿ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function deviceKey(brand: string, model: string): string {
  return `${normalizeName(brand)}::${normalizeName(model)}`;
}

// Split a delimited spec value ("6/8/12" or "128, 256 GB") into a clean options list.
export function splitOptions(raw: unknown): string[] {
  if (raw == null) return [];
  const text = Array.isArray(raw) ? raw.join(',') : String(raw);
  return text
    .split(/[\/,،|]+/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

export function toStringOrNull(raw: unknown): string | null {
  if (raw == null) return null;
  const text = String(raw).trim();
  return text.length ? text : null;
}

export function toYearOrNull(raw: unknown): number | null {
  if (raw == null) return null;
  const match = String(raw).match(/(19|20)\d{2}/);
  return match ? Number(match[0]) : null;
}

export function toBoolOrNull(raw: unknown): boolean | null {
  if (raw == null || raw === '') return null;
  const text = String(raw).trim().toLowerCase();
  if (['1', 'true', 'yes', 'y', 'نعم', 'available', 'مدعوم'].includes(text)) return true;
  if (['0', 'false', 'no', 'n', 'لا', 'غير متوفر', 'unavailable'].includes(text)) return false;
  return null;
}

// Completeness-based confidence in [0,1]: fraction of key knowledge fields present, blended with the best source
// confidence. Deterministic and side-effect free (no Date/random).
export function scoreCompleteness(present: number, total: number, bestSourceConfidence: number): number {
  const completeness = total > 0 ? present / total : 0;
  const blended = completeness * 0.7 + Math.min(1, Math.max(0, bestSourceConfidence)) * 0.3;
  return Math.round(blended * 100) / 100;
}

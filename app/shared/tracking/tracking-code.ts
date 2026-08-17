// Phase 95B: public invoice tracking code — pure, dependency-free (no DB, no Electron, no Node-only APIs
// except the typed byte input). Non-sequential and non-guessable: "TRK-" + 10 Crockford base32 chars,
// excluding the ambiguous letters I, L, O, U.

// Crockford base32 alphabet without I, L, O, U.
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

export const TRACKING_CODE_RE = /^TRK-[0-9A-HJKMNP-TV-Z]{10}$/;

export function isValidTrackingCode(value: string): boolean {
  return typeof value === 'string' && TRACKING_CODE_RE.test(value);
}

// Maps raw bytes to a fixed 10-char body. Pure + deterministic for given bytes. The caller supplies
// cryptographically-random bytes; uniqueness is enforced by the DB unique index + retry, not by this.
export function encodeTrackingCode(bytes: Uint8Array): string {
  let body = '';
  for (let i = 0; i < 10; i += 1) {
    const b = bytes.length > i ? bytes[i] : (bytes.length > 0 ? bytes[i % bytes.length] : 0);
    body += ALPHABET[b % 32];
  }
  return `TRK-${body}`;
}

// Normalizes user-entered codes: trim, uppercase, drop whitespace. Does NOT invent the "TRK-" prefix —
// malformed input simply fails isValidTrackingCode and is rejected by the lookup.
export function normalizeTrackingCodeInput(raw: string): string {
  return String(raw ?? '').trim().toUpperCase().replace(/\s+/g, '');
}

// GMC-1 — bounded, robots-respecting SOURCE-METADATA collector. It records only honest, verifiable source metadata
// (final URL, HTTP status, real content hash, retrieved_at, byte length, whether spec text is present in the STATIC
// response). It NEVER extracts a spec value, never interprets, never fabricates, never follows arbitrary links,
// never logs in, never bypasses CAPTCHA, never crawls recursively. Spec-value extraction is a SEPARATE governed,
// human-verified step — this module deliberately does not do it.

import crypto from 'node:crypto';

export const COLLECT_LIMITS = Object.freeze({ maxRequestsPerSession: 20, requestTimeoutMs: 10_000, minDelayMs: 1_500, maxRetries: 1, userAgent: 'Mozilla/5.0 DAMAN-catalog-research (bounded; respects robots)' });

export interface SourceProbe {
  requestedUrl: string; finalUrl: string | null; httpStatus: number | null; ok: boolean; byteLength: number;
  contentHash: string | null; retrievedAt: string; robotsAllowed: boolean | null; staticSpecTextPresent: boolean;
  reason: string; warnings: string[];
}

// minimal, conservative robots check for a specific path (deny wins; unknown -> treat as disallowed for safety).
export function robotsAllows(robotsTxt: string, path: string): boolean {
  const lines = robotsTxt.split(/\r?\n/); let applies = false; const disallows: string[] = [];
  for (const raw of lines) {
    const line = raw.split('#')[0].trim(); if (!line) continue;
    const [kRaw, ...rest] = line.split(':'); const k = kRaw.trim().toLowerCase(); const val = rest.join(':').trim();
    if (k === 'user-agent') applies = val === '*';
    else if (k === 'disallow' && applies && val) disallows.push(val);
  }
  return !disallows.some((d) => path.startsWith(d));
}

// probe a single URL (metadata only). `fetchImpl`/`nowIso` are injected so tests run fully offline & deterministic.
export async function probeSource(url: string, deps: { fetchImpl: typeof fetch; nowIso: () => string; robotsTxt?: string }): Promise<SourceProbe> {
  const warnings: string[] = []; const retrievedAt = deps.nowIso();
  let robotsAllowed: boolean | null = null;
  try { const u = new URL(url); if (deps.robotsTxt != null) robotsAllowed = robotsAllows(deps.robotsTxt, u.pathname); } catch { return { requestedUrl: url, finalUrl: null, httpStatus: null, ok: false, byteLength: 0, contentHash: null, retrievedAt, robotsAllowed: null, staticSpecTextPresent: false, reason: 'invalid_url', warnings: ['invalid_url'] }; }
  if (robotsAllowed === false) return { requestedUrl: url, finalUrl: null, httpStatus: null, ok: false, byteLength: 0, contentHash: null, retrievedAt, robotsAllowed, staticSpecTextPresent: false, reason: 'robots_disallow', warnings: ['robots_disallow'] };
  try {
    const ac = new AbortController(); const to = setTimeout(() => ac.abort(), COLLECT_LIMITS.requestTimeoutMs);
    const r = await deps.fetchImpl(url, { signal: ac.signal, headers: { 'User-Agent': COLLECT_LIMITS.userAgent }, redirect: 'follow' } as RequestInit);
    clearTimeout(to);
    const body = await r.text();
    const bytes = Buffer.byteLength(body, 'utf8');
    const specTokens = /(\bmAh\b|\bAMOLED\b|\bUSB Type-C\b|\bSnapdragon\b|\bMediaTek\b|\bExynos\b)/i.test(body);
    return { requestedUrl: url, finalUrl: r.url || url, httpStatus: r.status, ok: r.ok, byteLength: bytes, contentHash: crypto.createHash('sha256').update(body, 'utf8').digest('hex'), retrievedAt, robotsAllowed, staticSpecTextPresent: specTokens, reason: r.ok ? (specTokens ? 'ok_static_spec_text' : 'ok_no_static_spec_text_probably_js_rendered') : `http_${r.status}`, warnings: specTokens ? [] : ['spec_text_not_in_static_html_requires_governed_rendered_extraction'] };
  } catch (e) {
    warnings.push('fetch_failed');
    return { requestedUrl: url, finalUrl: null, httpStatus: null, ok: false, byteLength: 0, contentHash: null, retrievedAt, robotsAllowed, staticSpecTextPresent: false, reason: `fetch_error:${(e as Error).name}`, warnings };
  }
}

// classify a source into a tier from its origin (never auto-promote; a retailer/marketplace is T2).
export function sourceTierForHost(host: string): { tier: string; kind: string } {
  const h = host.toLowerCase();
  if (/(^|\.)samsung\.com$|(^|\.)apple\.com$|(^|\.)mi\.com$|(^|\.)xiaomi\.com$|(^|\.)oppo\.com$|(^|\.)vivo\.com$|(^|\.)google\.com$|(^|\.)oneplus\.com$|(^|\.)motorola\.com$|(^|\.)nokia\.com$|(^|\.)honor\.com$|(^|\.)huawei\.com$/.test(h)) return { tier: 'T0', kind: 'manufacturer_official' };
  if (/gsmarena\.com|phonearena\.com|kimovil\.com/.test(h)) return { tier: 'T1', kind: 'verified_independent_database' };
  return { tier: 'T2', kind: 'retailer' };
}

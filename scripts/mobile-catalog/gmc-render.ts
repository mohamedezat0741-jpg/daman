// GMC-1-R1 — governed local headless RENDER control + capture contract. This module holds NO browser dependency: the
// headless browser is INJECTED (the pilot passes puppeteer; tests pass a fake). It enforces the host allowlist and
// bounded caps BEFORE any navigation, forbids login/CAPTCHA/proxy/stealth by construction (it exposes none), stores
// NO full HTML / image / long marketing text, and produces a deterministic capture record with a content hash.

import crypto from 'node:crypto';

export const RENDER_LIMITS = Object.freeze({ maxDevices: 2, maxPagesPerDevice: 3, maxPageLoads: 10, retries: 1, concurrency: 1, navTimeoutMs: 20_000, settleMs: 3_500, extractionVersion: 'gmc-extract-1', rendererVersion: 'headless-chromium' });
// closed host allowlist — official Samsung only. A redirect that leaves this set is rejected.
export const ALLOWED_HOST = /^(www\.)?samsung\.com$/i;
export function hostAllowed(host: string): boolean { return ALLOWED_HOST.test(String(host ?? '').trim()); }
export function urlAllowed(url: string): boolean { try { return hostAllowed(new URL(url).host); } catch { return false; } }

export interface RenderedOfficialPageCapture {
  captureId: string; requestedUrl: string; finalUrl: string | null; hostname: string | null; region: string | null;
  pageTitle: string | null; publisher: string; httpStatus: number | null; rendered: boolean; renderCompleted: boolean;
  capturedAt: string; contentHash: string | null; visibleTextHash: string | null; structuredDataFound: boolean;
  specificationSections: number; blockedResources: number; warnings: string[];
}

// the minimal shape the injected page must provide (a subset of puppeteer's Page). Keeps this module browser-free.
export interface RenderPageLike {
  setUserAgent(ua: string): Promise<void>;
  goto(url: string, opts: { waitUntil: string; timeout: number }): Promise<{ status(): number; url(): string } | null>;
  url(): string;
  title(): Promise<string>;
  content(): Promise<string>;                                   // rendered HTML (used only to hash + extract, never stored)
  evaluate<T>(fn: () => T): Promise<T>;
  close(): Promise<void>;
}
export interface RenderBrowserLike { newPage(): Promise<RenderPageLike>; close(): Promise<void>; }

function regionFromUrl(url: string): string | null { try { const p = new URL(url).pathname.split('/').filter(Boolean); return /^[a-z]{2}$/.test(p[0] ?? '') ? p[0] : (p[0] === 'global' ? 'global' : null); } catch { return null; } }

// render a single allowlisted page and return a capture record (metadata + hashes only). Never follows links.
export async function renderOfficialPage(url: string, deps: { browser: RenderBrowserLike; nowIso: () => string; userAgent?: string; loadBudget: { used: number } }): Promise<{ capture: RenderedOfficialPageCapture; renderedHtml: string | null; visibleText: string | null }> {
  const capturedAt = deps.nowIso(); const warnings: string[] = [];
  const empty = (reason: string): { capture: RenderedOfficialPageCapture; renderedHtml: null; visibleText: null } => ({ capture: { captureId: crypto.createHash('sha256').update(`${url}|${reason}`).digest('hex').slice(0, 16), requestedUrl: url, finalUrl: null, hostname: null, region: null, pageTitle: null, publisher: 'samsung_official', httpStatus: null, rendered: false, renderCompleted: false, capturedAt, contentHash: null, visibleTextHash: null, structuredDataFound: false, specificationSections: 0, blockedResources: 0, warnings: [reason] }, renderedHtml: null, visibleText: null });
  if (!urlAllowed(url)) return empty('host_not_in_allowlist');
  if (deps.loadBudget.used >= RENDER_LIMITS.maxPageLoads) return empty('page_load_budget_exhausted');
  const page = await deps.browser.newPage();
  try {
    await page.setUserAgent(deps.userAgent ?? 'Mozilla/5.0 DAMAN-catalog-research (bounded; respects robots)');
    const resp = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: RENDER_LIMITS.navTimeoutMs });
    deps.loadBudget.used += 1;
    const finalUrl = page.url();
    if (!urlAllowed(finalUrl)) { warnings.push('redirect_left_allowlist'); return { capture: { ...empty('redirect_left_allowlist').capture, requestedUrl: url, finalUrl, httpStatus: resp?.status() ?? null }, renderedHtml: null, visibleText: null }; }
    const html = await page.content();
    const info = await page.evaluate(() => {
      const t = (document.body ? document.body.innerText : '') || '';
      return { text: t, jsonLd: document.querySelectorAll('script[type="application/ld+json"]').length, specNodes: document.querySelectorAll('table,dl,[class*="spec" i],[class*="Spec" i]').length, textLen: t.length };
    });
    const httpStatus = resp?.status() ?? null; const rendered = httpStatus != null && httpStatus < 400;
    const renderCompleted = rendered && (info.specNodes > 0 || info.jsonLd > 0);
    if (!renderCompleted) warnings.push('render_incomplete_or_no_spec_container_no_facts_extracted');
    const capture: RenderedOfficialPageCapture = {
      captureId: crypto.createHash('sha256').update([finalUrl, crypto.createHash('sha256').update(info.text).digest('hex'), RENDER_LIMITS.rendererVersion, RENDER_LIMITS.extractionVersion].join('|')).digest('hex').slice(0, 16),
      requestedUrl: url, finalUrl, hostname: (() => { try { return new URL(finalUrl).host; } catch { return null; } })(), region: regionFromUrl(finalUrl),
      pageTitle: (await page.title().catch(() => '')) || null, publisher: 'samsung_official', httpStatus, rendered, renderCompleted, capturedAt,
      contentHash: crypto.createHash('sha256').update(html).digest('hex'), visibleTextHash: crypto.createHash('sha256').update(info.text).digest('hex'),
      structuredDataFound: info.jsonLd > 0, specificationSections: info.specNodes, blockedResources: 0, warnings,
    };
    return { capture, renderedHtml: renderCompleted ? html : null, visibleText: renderCompleted ? info.text : null };   // html kept only in-memory for extraction, never persisted
  } catch (e) {
    return { capture: { ...empty(`render_error:${(e as Error).name}`).capture, requestedUrl: url }, renderedHtml: null, visibleText: null };
  } finally { await page.close().catch(() => undefined); }
}

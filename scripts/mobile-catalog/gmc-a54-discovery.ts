// GMC-1-R3 — bounded, same-host A54 official-page discovery (PURE logic). It classifies candidate URLs by their
// relevance to the Galaxy A54 5G model family (SM-A546E) and by page role, enforces the samsung.com host, dedups,
// and never follows arbitrary/external/recursive links. The actual fetching/rendering is injected by the runner.

export const A54_DISCOVERY_LIMITS = Object.freeze({ maxStartingPages: 3, maxDiscoveredUrls: 10, maxPageLoads: 12, maxDepth: 1, retries: 1, concurrency: 1 });
export const A54_START_SEEDS: readonly string[] = Object.freeze([
  'https://www.samsung.com/levant/smartphones/galaxy-a/galaxy-a54-5g/buy/',
  'https://www.samsung.com/eg/support/model/SM-A546ELGCMEA/',
  'https://www.samsung.com/levant/support/model/SM-A546EZWDMEA/',
]);
export const SAMSUNG_HOST = /^(www\.)?samsung\.com$/i;
export function isSamsungUrl(url: string): boolean { try { return SAMSUNG_HOST.test(new URL(url).host); } catch { return false; } }

export type A54Relevance = 'exact_product_page' | 'exact_specifications_page' | 'exact_support_page' | 'exact_buy_page' | 'related_manual_candidate' | 'category_only' | 'unrelated' | 'ambiguous';

// classify a candidate URL's relevance to A54 5G (SM-A546E). A bare "a54" on a category/compare page is NOT enough.
export function classifyA54Url(url: string, opts?: { structuredModelMatch?: boolean; canonicalToA54?: boolean }): A54Relevance {
  if (!isSamsungUrl(url)) return 'unrelated';
  const u = url.toLowerCase();
  const hasFamily = /sm-a546e/.test(u) || /galaxy-a54-5g/.test(u) || opts?.structuredModelMatch === true || opts?.canonicalToA54 === true;
  if (!hasFamily) return 'unrelated';
  if (/\/support\/model\//.test(u)) return 'exact_support_page';
  if (/\/buy\/?$/.test(u) || /\/buy\//.test(u)) return 'exact_buy_page';
  if (/spec|specification/.test(u)) return 'exact_specifications_page';
  if (/\/smartphones\/galaxy-a\/galaxy-a54-5g-[a-z]/.test(u) || /sm-a546e[a-z0-9]+/.test(u)) return 'exact_product_page';
  if (/\/smartphones\/galaxy-a\/?$|\/galaxy-a\/?$|compare/.test(u)) return 'category_only';
  return 'ambiguous';
}

// extract same-host A54-relevant links from a rendered page, bounded + deduped (never arbitrary/recursive).
export function extractA54Links(hrefs: string[], budget: { discovered: Set<string> }): Array<{ url: string; relevance: A54Relevance }> {
  const out: Array<{ url: string; relevance: A54Relevance }> = [];
  for (const href of hrefs) {
    if (budget.discovered.size >= A54_DISCOVERY_LIMITS.maxDiscoveredUrls) break;
    if (!isSamsungUrl(href)) continue;
    const rel = classifyA54Url(href);
    if (rel === 'unrelated' || rel === 'category_only') continue;
    if (budget.discovered.has(href)) continue;
    budget.discovered.add(href); out.push({ url: href, relevance: rel });
  }
  // prefer product/specifications pages first
  const rank: Record<string, number> = { exact_specifications_page: 0, exact_product_page: 1, exact_buy_page: 2, exact_support_page: 3, related_manual_candidate: 4, ambiguous: 5, category_only: 6, unrelated: 7 };
  return out.sort((a, b) => rank[a.relevance] - rank[b.relevance]);
}

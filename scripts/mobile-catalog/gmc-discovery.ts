// GMC-2A — generalized, bounded, same-host official-page discovery (PURE). Given a model family (its official URL slug
// + a public model-code hint), it classifies candidate URLs by relevance and role, enforces the samsung.com host,
// dedups, depth-1, and never follows arbitrary/external/recursive links. Fetching/rendering is injected by the runner.
// This generalizes the A54-specific R3 discovery to any Galaxy A model; the A54 module stays frozen for its R3 tests.

export const DISCOVERY_LIMITS = Object.freeze({ maxStartingPages: 3, maxDiscoveredUrls: 12, maxPageLoads: 6, maxDepth: 1, retries: 1, concurrency: 1 });
export const SAMSUNG_HOST = /^(www\.)?samsung\.com$/i;
export function isSamsungUrl(url: string): boolean { try { return SAMSUNG_HOST.test(new URL(url).host); } catch { return false; } }

export interface ModelFamily { slug: string; modelCodeHint?: string }
export type Relevance = 'exact_product_page' | 'exact_specifications_page' | 'exact_support_page' | 'exact_buy_page' | 'category_only' | 'unrelated' | 'ambiguous';

// classify a candidate URL's relevance to a model family. A bare category/compare page is NEVER the product page.
export function classifyUrl(url: string, fam: ModelFamily): Relevance {
  if (!isSamsungUrl(url)) return 'unrelated';
  const u = url.toLowerCase();
  const slug = String(fam.slug ?? '').toLowerCase();
  // match on the region-agnostic model-code STEM (e.g. 'sm-a566'), since regional SKUs vary by trailing letter
  // (levant SM-A566E vs global SM-A566B) — the stem is what all regional variants share.
  const codeStem = String(fam.modelCodeHint ?? '').toLowerCase().replace(/[a-z]$/, '');
  const hasFamily = (slug.length > 0 && u.includes(slug)) || (codeStem.length >= 6 && u.includes(codeStem));
  if (!hasFamily) return 'unrelated';
  if (/\/support\/model\//.test(u)) return 'exact_support_page';
  if (/\/buy\/?($|[?#/])/.test(u)) return 'exact_buy_page';
  if (/spec|specification/.test(u)) return 'exact_specifications_page';
  // a product page = the family slug followed by a variant suffix (-<color>/-<storage>) OR a concrete model-code SKU
  if (new RegExp(`${slug}-[a-z0-9]`).test(u) || (codeStem.length >= 6 && new RegExp(`${codeStem}[a-z0-9]+`).test(u))) return 'exact_product_page';
  if (new RegExp(`/${slug}/?$`).test(u) || /compare/.test(u)) return 'category_only';
  return 'ambiguous';
}

// extract same-host, family-relevant links from a rendered page, bounded + deduped (never arbitrary/recursive).
export function extractLinks(hrefs: string[], fam: ModelFamily, budget: { discovered: Set<string> }): Array<{ url: string; relevance: Relevance }> {
  const out: Array<{ url: string; relevance: Relevance }> = [];
  for (const href of hrefs) {
    if (budget.discovered.size >= DISCOVERY_LIMITS.maxDiscoveredUrls) break;
    if (!isSamsungUrl(href)) continue;
    const rel = classifyUrl(href, fam);
    if (rel === 'unrelated' || rel === 'category_only') continue;
    if (budget.discovered.has(href)) continue;
    budget.discovered.add(href); out.push({ url: href, relevance: rel });
  }
  const rank: Record<string, number> = { exact_specifications_page: 0, exact_product_page: 1, exact_buy_page: 2, exact_support_page: 3, ambiguous: 4, category_only: 5, unrelated: 6 };
  return out.sort((a, b) => rank[a.relevance] - rank[b.relevance]);
}

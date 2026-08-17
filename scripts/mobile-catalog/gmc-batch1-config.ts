// GMC-2A — Batch 1 model registry (current-generation Samsung Galaxy A 5G). This holds IDENTITIES + operator-supplied
// official seed slots ONLY. The authoritative model_code and all specs come from the official rendered page — never
// fabricated here. `modelCodeHint` is a PUBLIC discovery hint used only to classify same-host URLs; the governed
// model_code written to the dataset is whatever the official page reports (a mismatch is flagged, never overwritten).
//   exactProductUrls  → rendered + extracted directly (safest path)
//   categorySeeds     → official category/buy URLs fed to the bounded same-host discovery (may find nothing → honest)

export interface Batch1Model {
  key: string;                          // stable slug key (also the per-model dataset folder name)
  brand: 'Samsung';
  canonicalModel: string;               // e.g. 'Galaxy A56 5G'
  slug: string;                         // official URL slug token, e.g. 'galaxy-a56-5g'
  modelCodeHint: string;                // PUBLIC candidate (confirmed against the page's official model_code)
  region: string;
  exactProductUrls: readonly string[];  // official product/specs URLs → rendered + extracted directly
  categorySeeds: readonly string[];     // official category/buy URLs → bounded same-host discovery
}

// Batch 1 = the three current-gen models the operator approved. Seeds were LOCKED by GMC-2A-R1: each exactProductUrl
// below is an official samsung.com product page that was live-verified (HTTP 200, identity matched from the page's own
// canonical + visible model code — never guessed, never filename-only). Regions follow the R1 regional priority
// (Egypt first; A16 5G has no Egypt page so its verified Levant page is used). modelCodeHint now carries the R1-
// CONFIRMED regional base code. Support seeds live in gmc-batch1-seeds.preview.json (identity seeds, not extraction).
export const BATCH1_MODELS: readonly Batch1Model[] = Object.freeze([
  Object.freeze({ key: 'galaxy-a56-5g', brand: 'Samsung', canonicalModel: 'Galaxy A56 5G', slug: 'galaxy-a56-5g', modelCodeHint: 'SM-A566B', region: 'Egypt', exactProductUrls: Object.freeze(['https://www.samsung.com/eg/smartphones/galaxy-a/galaxy-a56-5g-awesome-graphite-256gb-sm-a566bzkwmea/']), categorySeeds: Object.freeze([]) }),
  Object.freeze({ key: 'galaxy-a36-5g', brand: 'Samsung', canonicalModel: 'Galaxy A36 5G', slug: 'galaxy-a36-5g', modelCodeHint: 'SM-A366B', region: 'Egypt', exactProductUrls: Object.freeze(['https://www.samsung.com/eg/smartphones/galaxy-a/galaxy-a36-5g-awesome-lime-128gb-sm-a366blgpmea/']), categorySeeds: Object.freeze([]) }),
  Object.freeze({ key: 'galaxy-a16-5g', brand: 'Samsung', canonicalModel: 'Galaxy A16 5G', slug: 'galaxy-a16-5g', modelCodeHint: 'SM-A166E', region: 'Levant', exactProductUrls: Object.freeze(['https://www.samsung.com/levant/smartphones/galaxy-a/galaxy-a16-5g-light-green-256gb-sm-a166elgimea/']), categorySeeds: Object.freeze([]) }) as Batch1Model,
]) as readonly Batch1Model[];

export const BATCH1_LIMITS = Object.freeze({ maxModels: 3, maxPageLoadsPerModel: 6, maxPageLoadsTotal: 18, concurrency: 1 });

export function batch1SeedReadiness(models: readonly Batch1Model[] = BATCH1_MODELS): Array<{ key: string; hasSeeds: boolean; exact: number; category: number }> {
  return models.map((m) => ({ key: m.key, hasSeeds: m.exactProductUrls.length > 0 || m.categorySeeds.length > 0, exact: m.exactProductUrls.length, category: m.categorySeeds.length }));
}

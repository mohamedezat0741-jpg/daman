// GMC WAVE — master Samsung Galaxy A registry (PURE data). Every seed below is an official samsung.com URL discovered
// via a samsung.com-restricted search and verified live in the wave runner (HTTP 200, identity from the page's own
// canonical + visible model code). SEPARATE from the per-batch configs (batch1/2/3 are not touched). Regions follow
// the priority Egypt -> Levant; a model whose Egypt product page was discontinued is resolved in Levant.
// A15 CLOSED IDENTITY: A15 5G = SM-A156 (name says 5G) is DISTINCT from A15 4G = SM-A155 (no 5G) — proven separable,
// so A15 5G is included; A15 4G is NOT (a different device, out of this wave's 5G-line scope for A15).

export interface WaveModel {
  key: string; commercialName: string; networkGeneration: '5G' | '4G'; expectedModelFamily: string; region: string;
  productUrl: string; supportUrl: string;   // supportUrl may be '' (product-only)
}

export const GALAXY_A_WAVE_MODELS: readonly WaveModel[] = Object.freeze([
  Object.freeze({ key: 'galaxy-a56-5g', commercialName: 'Galaxy A56 5G', networkGeneration: '5G', expectedModelFamily: 'SM-A566', region: 'Egypt', productUrl: 'https://www.samsung.com/eg/smartphones/galaxy-a/galaxy-a56-5g-awesome-graphite-256gb-sm-a566bzkwmea/', supportUrl: 'https://www.samsung.com/eg/support/model/SM-A566BZKVMEA/' }),
  Object.freeze({ key: 'galaxy-a55-5g', commercialName: 'Galaxy A55 5G', networkGeneration: '5G', expectedModelFamily: 'SM-A556', region: 'Levant', productUrl: 'https://www.samsung.com/levant/smartphones/galaxy-a/galaxy-a55-5g-awesome-iceblue-256gb-sm-a556elbwmea/', supportUrl: 'https://www.samsung.com/levant/support/model/SM-A556ELBWMEA/' }),
  Object.freeze({ key: 'galaxy-a54-5g', commercialName: 'Galaxy A54 5G', networkGeneration: '5G', expectedModelFamily: 'SM-A546', region: 'Levant', productUrl: 'https://www.samsung.com/levant/smartphones/galaxy-a/galaxy-a54-5g-awesome-lime-256gb-sm-a546elgdmea/', supportUrl: 'https://www.samsung.com/levant/support/model/SM-A546EZWDMEA/' }),
  Object.freeze({ key: 'galaxy-a36-5g', commercialName: 'Galaxy A36 5G', networkGeneration: '5G', expectedModelFamily: 'SM-A366', region: 'Egypt', productUrl: 'https://www.samsung.com/eg/smartphones/galaxy-a/galaxy-a36-5g-awesome-lime-128gb-sm-a366blgpmea/', supportUrl: 'https://www.samsung.com/eg/support/model/SM-A366BLVPMEA/' }),
  Object.freeze({ key: 'galaxy-a35-5g', commercialName: 'Galaxy A35 5G', networkGeneration: '5G', expectedModelFamily: 'SM-A356', region: 'Levant', productUrl: 'https://www.samsung.com/levant/smartphones/galaxy-a/galaxy-a35-5g-awesome-lemon-256gb-sm-a356ezyvmea/', supportUrl: 'https://www.samsung.com/levant/support/model/SM-A356EZYVMEA/' }),
  Object.freeze({ key: 'galaxy-a34-5g', commercialName: 'Galaxy A34 5G', networkGeneration: '5G', expectedModelFamily: 'SM-A346', region: 'Levant', productUrl: 'https://www.samsung.com/levant/smartphones/galaxy-a/galaxy-a34-5g-awesome-graphite-256gb-sm-a346ezkemea/', supportUrl: 'https://www.samsung.com/levant/support/model/SM-A346EZKEMEA/' }),
  Object.freeze({ key: 'galaxy-a26-5g', commercialName: 'Galaxy A26 5G', networkGeneration: '5G', expectedModelFamily: 'SM-A266', region: 'Egypt', productUrl: 'https://www.samsung.com/eg/smartphones/galaxy-a/galaxy-a26-5g-black-256gb-sm-a266bzkjmea/', supportUrl: 'https://www.samsung.com/eg/support/model/SM-A266BZIJMEA/' }),
  Object.freeze({ key: 'galaxy-a25-5g', commercialName: 'Galaxy A25 5G', networkGeneration: '5G', expectedModelFamily: 'SM-A256', region: 'Levant', productUrl: 'https://www.samsung.com/levant/smartphones/galaxy-a/galaxy-a25-5g-blue-black-256gb-sm-a256ezkhmea/', supportUrl: 'https://www.samsung.com/levant/support/model/SM-A256EZKHMEA/' }),
  Object.freeze({ key: 'galaxy-a24', commercialName: 'Galaxy A24', networkGeneration: '4G', expectedModelFamily: 'SM-A245', region: 'Levant', productUrl: 'https://www.samsung.com/levant/smartphones/galaxy-a/galaxy-a24-silver-128gb-sm-a245fzswmea/', supportUrl: 'https://www.samsung.com/levant/support/model/SM-A245FZSWMEA/' }),
  Object.freeze({ key: 'galaxy-a16-5g', commercialName: 'Galaxy A16 5G', networkGeneration: '5G', expectedModelFamily: 'SM-A166', region: 'Levant', productUrl: 'https://www.samsung.com/levant/smartphones/galaxy-a/galaxy-a16-5g-light-green-256gb-sm-a166elgimea/', supportUrl: 'https://www.samsung.com/levant/support/model/SM-A166ELGIMEA/' }),
  Object.freeze({ key: 'galaxy-a15-5g', commercialName: 'Galaxy A15 5G', networkGeneration: '5G', expectedModelFamily: 'SM-A156', region: 'Levant', productUrl: 'https://www.samsung.com/levant/smartphones/galaxy-a/galaxy-a15-5g-blue-black-128gb-sm-a156ezkgmea/', supportUrl: 'https://www.samsung.com/levant/support/model/SM-A156EZKGMEA/' }),
  Object.freeze({ key: 'galaxy-a06-5g', commercialName: 'Galaxy A06 5G', networkGeneration: '5G', expectedModelFamily: 'SM-A066', region: 'Levant', productUrl: 'https://www.samsung.com/levant/smartphones/galaxy-a/galaxy-a06-5g-light-green-128gb-sm-a066elgvmea/', supportUrl: 'https://www.samsung.com/levant/support/model/SM-A066EZAVMEA/' }),
  Object.freeze({ key: 'galaxy-a05s', commercialName: 'Galaxy A05s', networkGeneration: '4G', expectedModelFamily: 'SM-A057', region: 'Levant', productUrl: 'https://www.samsung.com/levant/smartphones/galaxy-a/galaxy-a05s-black-64gb-sm-a057fzkdmea/', supportUrl: 'https://www.samsung.com/levant/support/model/SM-A057FZSHMEA/' }),
  Object.freeze({ key: 'galaxy-a05', commercialName: 'Galaxy A05', networkGeneration: '4G', expectedModelFamily: 'SM-A055', region: 'Levant', productUrl: 'https://www.samsung.com/levant/smartphones/galaxy-a/galaxy-a05-black-128gb-sm-a055fzkgmea/', supportUrl: '' }) as WaveModel,
]) as readonly WaveModel[];

// the A15 closed-identity resolution outcome (recorded, not an active seed for the 4G side).
export const A15_IDENTITY_RESOLUTION = Object.freeze({
  a15_5g: { family: 'SM-A156', example: 'SM-A156EZKGMEA', nameHas5G: true, accepted: true, region: 'Levant' },
  a15_4g: { family: 'SM-A155', example: 'SM-A155FZKGMEA', nameHas5G: false, accepted: false, note: 'distinct 4G device; out of the A15 5G line scope' },
  separationProven: true,
});

// models that could NOT be confidently resolved to an official Levant/Egypt product page within the first wave budget.
export const WAVE_DEFERRED = Object.freeze([
  { commercialName: 'Galaxy A14 5G', family: 'SM-A146', reason: 'no live Egypt/Levant product page found (only US/Gulf-business); defer to a dedicated region-consistent resolution' },
  { commercialName: 'Galaxy A14 4G', family: 'SM-A145', reason: 'support-only in Levant; no confirmed live product page in priority regions' },
]);

// ── FINAL RECOVERY WAVE (5 remaining) ──
// A14 5G: live UAE product (SM-A146P, name says 5G) + Levant support (same family). A14 4G: live product candidates
// tried in order until one renders (the delisted ones 302 to a generic page and are rejected). productUrls is a
// candidate LIST — the runner picks the FIRST that renders a real product page (never a generic redirect).
export interface RecoveryModel { key: string; commercialName: string; networkGeneration: '5G' | '4G'; expectedModelFamily: string; region: string; productUrls: readonly string[]; supportUrl: string }
export const GALAXY_A_RECOVERY_MODELS: readonly RecoveryModel[] = Object.freeze([
  Object.freeze({ key: 'galaxy-a14-5g', commercialName: 'Galaxy A14 5G', networkGeneration: '5G', expectedModelFamily: 'SM-A146', region: 'UAE', productUrls: Object.freeze(['https://www.samsung.com/ae/smartphones/galaxy-a/galaxy-a14-5g-black-128gb-sm-a146pzkgmea/']), supportUrl: 'https://www.samsung.com/levant/support/model/SM-A146PZKGMEA/' }),
  Object.freeze({ key: 'galaxy-a14-4g', commercialName: 'Galaxy A14', networkGeneration: '4G', expectedModelFamily: 'SM-A145', region: 'Levant', productUrls: Object.freeze(['https://www.samsung.com/levant/smartphones/galaxy-a/galaxy-a14-silver-128gb-sm-a145pzshmea/', 'https://www.samsung.com/levant/smartphones/galaxy-a/galaxy-a14-black-mist-128gb-sm-a145pzkhmea/', 'https://www.samsung.com/lb/smartphones/galaxy-a/galaxy-a14-black-mist-128gb-sm-a145pzkgmea/']), supportUrl: 'https://www.samsung.com/levant/support/model/SM-A145FZSGMEA/' }) as RecoveryModel,
]) as readonly RecoveryModel[];

// PERMANENTLY DEFERRED (identity proven from official support, but every priority-region PRODUCT page is delisted /
// 302s to the generic all-smartphones listing — no live product surface to extract specs from). Identity retained.
export const GALAXY_A_PERMANENTLY_DEFERRED = Object.freeze([
  { commercialName: 'Galaxy A54 5G', family: 'SM-A546', identity: 'SM-A546E (support-confirmed)', reason: 'PERMANENTLY_DEFERRED_OFFICIAL_PAGE_UNAVAILABLE', detail: 'all Egypt+Levant product variants 302 to all-smartphones' },
  { commercialName: 'Galaxy A34 5G', family: 'SM-A346', identity: 'SM-A346E (support-confirmed)', reason: 'PERMANENTLY_DEFERRED_OFFICIAL_PAGE_UNAVAILABLE', detail: 'all Levant product variants 302 to all-smartphones' },
  { commercialName: 'Galaxy A24', family: 'SM-A245', identity: 'SM-A245F (support-confirmed)', reason: 'PERMANENTLY_DEFERRED_OFFICIAL_PAGE_UNAVAILABLE', detail: 'all Levant product variants 302 to all-smartphones' },
]);

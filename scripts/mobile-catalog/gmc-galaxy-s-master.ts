// GMC — Samsung Galaxy S registry (PURE data). Official samsung.com seeds discovered via samsung.com-restricted search
// and verified live in the wave runner. Galaxy S uses per-model landing slugs with a /specs/ specifications page (clean
// per-model for Ultra + FE) and SKU-specific product pages; the base/+ models share COMBINED specs pages (S25 & S25+
// on one page), which cannot be attributed per-model without a per-SKU page — those are recorded as documented gaps
// rather than risk misattribution. All Galaxy S flagships are 5G. SEPARATE from every batch/A config (none touched).

export interface WaveSModel {
  key: string; commercialName: string; expectedModelFamily: string; region: string; productUrl: string; supportUrl: string;
}

export const GALAXY_S_WAVE_MODELS: readonly WaveSModel[] = Object.freeze([
  Object.freeze({ key: 'galaxy-s25-ultra', commercialName: 'Galaxy S25 Ultra', expectedModelFamily: 'SM-S938', region: 'Levant', productUrl: 'https://www.samsung.com/levant/smartphones/galaxy-s25-ultra/specs/', supportUrl: 'https://www.samsung.com/levant/support/model/SM-S938BZDPMEA/' }),
  Object.freeze({ key: 'galaxy-s24-ultra', commercialName: 'Galaxy S24 Ultra', expectedModelFamily: 'SM-S928', region: 'Levant', productUrl: 'https://www.samsung.com/levant/smartphones/galaxy-s/galaxy-s24-ultra-titanium-orange-256gb-sm-s928bzocmea/', supportUrl: '' }),
  Object.freeze({ key: 'galaxy-s24-fe', commercialName: 'Galaxy S24 FE', expectedModelFamily: 'SM-S721', region: 'Levant', productUrl: 'https://www.samsung.com/levant/smartphones/galaxy-s/galaxy-s24-fe-graphite-256gb-sm-s721bzkcmea/', supportUrl: '' }),
  Object.freeze({ key: 'galaxy-s23-ultra', commercialName: 'Galaxy S23 Ultra', expectedModelFamily: 'SM-S918', region: 'Levant', productUrl: 'https://www.samsung.com/levant/smartphones/galaxy-s23-ultra/specs/', supportUrl: 'https://www.samsung.com/levant/support/model/SM-S918BZKQMEA/' }),
  Object.freeze({ key: 'galaxy-s23-fe', commercialName: 'Galaxy S23 FE', expectedModelFamily: 'SM-S711', region: 'Levant', productUrl: 'https://www.samsung.com/levant/smartphones/galaxy-s23-fe/specs/', supportUrl: '' }),
  Object.freeze({ key: 'galaxy-s22-ultra', commercialName: 'Galaxy S22 Ultra', expectedModelFamily: 'SM-S908', region: 'Levant', productUrl: 'https://www.samsung.com/levant/smartphones/galaxy-s22-ultra/specs/', supportUrl: 'https://www.samsung.com/levant/support/model/SM-S908EDRHMEA/' }),
  Object.freeze({ key: 'galaxy-s21-fe', commercialName: 'Galaxy S21 FE 5G', expectedModelFamily: 'SM-G990', region: 'Levant', productUrl: 'https://www.samsung.com/levant/smartphones/galaxy-s21-fe/specs/', supportUrl: 'https://www.samsung.com/levant/support/model/SM-G990EZWGMEA/' }) as WaveSModel,
]) as readonly WaveSModel[];

// base + Plus models share a COMBINED specs page (e.g. galaxy-s25/specs shows S25 and S25+ together); extracting per-
// model from a combined page would mix two devices, so they are documented gaps pending a per-SKU product page.
export const GALAXY_S_COMBINED_PAGE_GAPS = Object.freeze([
  { commercialName: 'Galaxy S25+', family: 'SM-S936', reason: 'combined S25/S25+ specs page; needs a per-SKU product page' },
  { commercialName: 'Galaxy S25', family: 'SM-S931', reason: 'combined S25/S25+ specs page; needs a per-SKU product page' },
  { commercialName: 'Galaxy S24+', family: 'SM-S926', reason: 'combined S24/S24+ specs page; needs a per-SKU product page' },
  { commercialName: 'Galaxy S24', family: 'SM-S921', reason: 'combined S24/S24+ specs page; needs a per-SKU product page' },
  { commercialName: 'Galaxy S23+', family: 'SM-S916', reason: 'combined S23/S23+ specs page; needs a per-SKU product page' },
  { commercialName: 'Galaxy S23', family: 'SM-S911', reason: 'combined S23/S23+ specs page; needs a per-SKU product page' },
  { commercialName: 'Galaxy S22+', family: 'SM-S906', reason: 'combined S22/S22+ specs page; needs a per-SKU product page' },
  { commercialName: 'Galaxy S22', family: 'SM-S901', reason: 'combined S22/S22+ specs page; needs a per-SKU product page' },
]);

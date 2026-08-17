// GMC — Samsung Galaxy M + F registry (PURE data). Official samsung.com seeds discovered via samsung.com-restricted
// search and verified live in the wave runner. Galaxy M = SM-M family, Galaxy F = SM-E family (clean M/F isolation).
// Galaxy F is India-centric (samsung.com/in); Galaxy M spans Levant + India. SEPARATE from every A/S/batch config.
// Each model is single-model page (like Galaxy A); family match is the identity lock. 4G/5G are distinct families.

export interface WaveMFModel {
  key: string; commercialName: string; series: 'M' | 'F'; networkGeneration: '5G' | '4G'; expectedModelFamily: string; region: string; productUrl: string; supportUrl: string;
}

export const GALAXY_MF_WAVE_MODELS: readonly WaveMFModel[] = Object.freeze([
  // ── Galaxy M ──
  Object.freeze({ key: 'galaxy-m55-5g', commercialName: 'Galaxy M55 5G', series: 'M', networkGeneration: '5G', expectedModelFamily: 'SM-M556', region: 'Levant', productUrl: 'https://www.samsung.com/levant/smartphones/galaxy-m/galaxy-m55-5g-black-256gb-sm-m556bzkymid/', supportUrl: 'https://www.samsung.com/levant/support/model/SM-M556BLGYMID/' }),
  Object.freeze({ key: 'galaxy-m54-5g', commercialName: 'Galaxy M54 5G', series: 'M', networkGeneration: '5G', expectedModelFamily: 'SM-M546', region: 'Levant', productUrl: 'https://www.samsung.com/levant/smartphones/galaxy-m/galaxy-m54-silver-256gb-sm-m546bzshmea/', supportUrl: 'https://www.samsung.com/levant/support/model/SM-M546BZSHMEA/' }),
  Object.freeze({ key: 'galaxy-m35-5g', commercialName: 'Galaxy M35 5G', series: 'M', networkGeneration: '5G', expectedModelFamily: 'SM-M356', region: 'India', productUrl: 'https://www.samsung.com/in/smartphones/galaxy-m/galaxy-m35-5g-dark-blue-128gb-sm-m356bdbdins/', supportUrl: 'https://www.samsung.com/in/support/model/SM-M356BDBDINS/' }),
  Object.freeze({ key: 'galaxy-m33-5g', commercialName: 'Galaxy M33 5G', series: 'M', networkGeneration: '5G', expectedModelFamily: 'SM-M336', region: 'Saudi', productUrl: 'https://www.samsung.com/sa_en/business/smartphones/galaxy-m/galaxy-m33-5g-sm-m336bzgimea/', supportUrl: '' }),
  Object.freeze({ key: 'galaxy-m15-5g', commercialName: 'Galaxy M15 5G', series: 'M', networkGeneration: '5G', expectedModelFamily: 'SM-M156', region: 'Levant', productUrl: 'https://www.samsung.com/levant/smartphones/galaxy-m/galaxy-m15-5g-dark-blue-128gb-sm-m156bdbumid/', supportUrl: 'https://www.samsung.com/levant/support/model/SM-M156BLBUMID/' }),
  Object.freeze({ key: 'galaxy-m14-5g', commercialName: 'Galaxy M14', series: 'M', networkGeneration: '5G', expectedModelFamily: 'SM-M146', region: 'Levant', productUrl: 'https://www.samsung.com/levant/smartphones/galaxy-m/galaxy-m14-dark-blue-128gb-sm-m146bdbvmea/', supportUrl: 'https://www.samsung.com/levant/support/model/SM-M146BDBVMEA/' }),
  // ── Galaxy F (India-centric) ──
  Object.freeze({ key: 'galaxy-f55-5g', commercialName: 'Galaxy F55 5G', series: 'F', networkGeneration: '5G', expectedModelFamily: 'SM-E556', region: 'India', productUrl: 'https://www.samsung.com/in/smartphones/galaxy-f/galaxy-f55-phantom-black-256gb-sm-e556bzkcins/', supportUrl: 'https://www.samsung.com/in/support/model/SM-E556BZKAINS/' }),
  Object.freeze({ key: 'galaxy-f15-5g', commercialName: 'Galaxy F15 5G', series: 'F', networkGeneration: '5G', expectedModelFamily: 'SM-E156', region: 'India', productUrl: 'https://www.samsung.com/in/smartphones/galaxy-f/galaxy-f15-5g-black-128gb-sm-e156bzkhins/', supportUrl: 'https://www.samsung.com/in/support/model/SM-E156BLGHINS/' }),
  Object.freeze({ key: 'galaxy-f14-5g', commercialName: 'Galaxy F14 5G', series: 'F', networkGeneration: '5G', expectedModelFamily: 'SM-E146', region: 'India', productUrl: 'https://www.samsung.com/in/smartphones/galaxy-f/galaxy-f14-5g-black-128gb-sm-e146bzkhins/', supportUrl: '' }) as WaveMFModel,
]) as readonly WaveMFModel[];

// models not resolved to a confirmed live product page within the bounded search (identity family known from lineup).
export const GALAXY_MF_DEFERRED = Object.freeze([
  { commercialName: 'Galaxy M34 5G', family: 'SM-M346', reason: 'no confirmed live product page in priority regions within budget' },
  { commercialName: 'Galaxy M13', family: 'SM-M135', reason: 'no confirmed live product page' },
  { commercialName: 'Galaxy M05', family: 'SM-M055', reason: 'no confirmed live product page' },
  { commercialName: 'Galaxy F54 5G', family: 'SM-E546', reason: 'no confirmed live product page' },
  { commercialName: 'Galaxy F34 5G', family: 'SM-E346', reason: 'no confirmed live product page' },
  { commercialName: 'Galaxy F23 5G', family: 'SM-E236', reason: 'no confirmed live product page' },
  { commercialName: 'Galaxy F13', family: 'SM-E135', reason: 'no confirmed live product page' },
  { commercialName: 'Galaxy F05', family: 'SM-E055', reason: 'no confirmed live product page' },
]);

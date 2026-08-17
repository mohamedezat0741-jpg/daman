// GMC — Samsung Galaxy Z (foldable) registry (PURE data). Galaxy Z uses per-model landing slugs with a /specs/ page
// (single-model, unlike the S base/+ comparison pages). Fold = SM-F9xx line, Flip = SM-F7xx line (Fold/Flip isolation +
// generation isolation via the exact family). All Galaxy Z are 5G. SEPARATE from every A/S/M/F config (none touched).
// The /specs/ URL is derived from the confirmed official model slug (verified live in the runner, never a redirect).

export interface WaveZModel {
  key: string; commercialName: string; foldType: 'fold' | 'flip'; generation: number; expectedModelFamily: string; region: string; productUrl: string; supportUrl: string;
}

export const GALAXY_Z_WAVE_MODELS: readonly WaveZModel[] = Object.freeze([
  Object.freeze({ key: 'galaxy-z-fold7', commercialName: 'Galaxy Z Fold7', foldType: 'fold', generation: 7, expectedModelFamily: 'SM-F966', region: 'Levant', productUrl: 'https://www.samsung.com/levant/smartphones/galaxy-z-fold7/specs/', supportUrl: '' }),
  Object.freeze({ key: 'galaxy-z-flip7', commercialName: 'Galaxy Z Flip7', foldType: 'flip', generation: 7, expectedModelFamily: 'SM-F766', region: 'Levant', productUrl: 'https://www.samsung.com/levant/smartphones/galaxy-z-flip7/specs/', supportUrl: '' }),
  Object.freeze({ key: 'galaxy-z-fold6', commercialName: 'Galaxy Z Fold6', foldType: 'fold', generation: 6, expectedModelFamily: 'SM-F956', region: 'Levant', productUrl: 'https://www.samsung.com/levant/smartphones/galaxy-z-fold6/specs/', supportUrl: 'https://www.samsung.com/levant/support/model/SM-F956BZSGMEA/' }),
  Object.freeze({ key: 'galaxy-z-flip6', commercialName: 'Galaxy Z Flip6', foldType: 'flip', generation: 6, expectedModelFamily: 'SM-F741', region: 'Levant', productUrl: 'https://www.samsung.com/levant/smartphones/galaxy-z-flip6/specs/', supportUrl: '' }),
  Object.freeze({ key: 'galaxy-z-fold5', commercialName: 'Galaxy Z Fold5', foldType: 'fold', generation: 5, expectedModelFamily: 'SM-F946', region: 'Levant', productUrl: 'https://www.samsung.com/levant/smartphones/galaxy-z-fold5/specs/', supportUrl: '' }),
  Object.freeze({ key: 'galaxy-z-flip5', commercialName: 'Galaxy Z Flip5', foldType: 'flip', generation: 5, expectedModelFamily: 'SM-F731', region: 'Levant', productUrl: 'https://www.samsung.com/levant/smartphones/galaxy-z-flip5/specs/', supportUrl: '' }),
  Object.freeze({ key: 'galaxy-z-fold4', commercialName: 'Galaxy Z Fold4', foldType: 'fold', generation: 4, expectedModelFamily: 'SM-F936', region: 'Levant', productUrl: 'https://www.samsung.com/levant/smartphones/galaxy-z-fold4/specs/', supportUrl: '' }),
  Object.freeze({ key: 'galaxy-z-flip4', commercialName: 'Galaxy Z Flip4', foldType: 'flip', generation: 4, expectedModelFamily: 'SM-F721', region: 'Levant', productUrl: 'https://www.samsung.com/levant/smartphones/galaxy-z-flip4/specs/', supportUrl: '' }),
  Object.freeze({ key: 'galaxy-z-fold3-5g', commercialName: 'Galaxy Z Fold3 5G', foldType: 'fold', generation: 3, expectedModelFamily: 'SM-F926', region: 'Levant', productUrl: 'https://www.samsung.com/levant/smartphones/galaxy-z-fold3-5g/specs/', supportUrl: '' }),
  Object.freeze({ key: 'galaxy-z-flip3-5g', commercialName: 'Galaxy Z Flip3 5G', foldType: 'flip', generation: 3, expectedModelFamily: 'SM-F711', region: 'Levant', productUrl: 'https://www.samsung.com/levant/smartphones/galaxy-z-flip3-5g/specs/', supportUrl: '' }),
  Object.freeze({ key: 'galaxy-z-fold2-5g', commercialName: 'Galaxy Z Fold2 5G', foldType: 'fold', generation: 2, expectedModelFamily: 'SM-F916', region: 'Levant', productUrl: 'https://www.samsung.com/levant/smartphones/galaxy-z-fold2-5g/specs/', supportUrl: '' }),
  Object.freeze({ key: 'galaxy-z-flip-5g', commercialName: 'Galaxy Z Flip 5G', foldType: 'flip', generation: 1, expectedModelFamily: 'SM-F707', region: 'Levant', productUrl: 'https://www.samsung.com/levant/smartphones/galaxy-z-flip-5g/specs/', supportUrl: '' }) as WaveZModel,
]) as readonly WaveZModel[];

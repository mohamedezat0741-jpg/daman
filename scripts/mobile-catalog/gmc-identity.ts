// GMC-2A-R2 — device identity + variant governance (PURE). A color or a storage size is NEVER a separate device; a
// regional SKU / SIM / network / hardware difference IS a variant. Live identity is checked against the LOCKED R1
// identity — any drift in the base model code or the product SKU stops the model (BLOCKED_SEED_IDENTITY_DRIFT).

export interface ExpectedIdentity { region: string; baseModelCode: string; productSku: string; supportSku: string }
export interface ObservedIdentity { commercialName: string | null; baseModelCode: string | null; fullSku: string | null; region: string }

export function identityDrift(expected: ExpectedIdentity, observed: ObservedIdentity): { drift: boolean; reasons: string[] } {
  const reasons: string[] = [];
  const norm = (s: string | null | undefined) => String(s ?? '').toUpperCase().trim();
  if (norm(observed.baseModelCode) !== norm(expected.baseModelCode)) reasons.push(`base_code_drift:${observed.baseModelCode ?? 'none'}!=${expected.baseModelCode}`);
  // the observed SKU must be one of the locked SKUs for this model (product or support)
  const sku = norm(observed.fullSku);
  if (sku && sku !== norm(expected.productSku) && sku !== norm(expected.supportSku)) reasons.push(`sku_drift:${observed.fullSku}`);
  return { drift: reasons.length > 0, reasons };
}

// a variant axis is a REAL device-distinguishing difference. color/storage are NOT (same device, different listing).
const VARIANT_AXES = new Set(['regional_sku', 'sim_configuration', 'network_generation', 'hardware']);
const NON_VARIANT_AXES = new Set(['color', 'storage_gb', 'sku_suffix']);
export function isVariantAxis(axis: string): boolean { return VARIANT_AXES.has(axis) && !NON_VARIANT_AXES.has(axis); }

// a deterministic variant key: base code + region + the distinguishing SIM/network — NOT color or storage.
export function variantKey(input: { baseModelCode: string; region: string; simConfiguration?: string | null; networkGeneration?: string | null }): string {
  return [input.baseModelCode, input.region, input.simConfiguration ?? 'sim?', input.networkGeneration ?? 'net?'].join('|').toUpperCase();
}

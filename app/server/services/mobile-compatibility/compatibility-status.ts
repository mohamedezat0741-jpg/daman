// Mobile Compatibility Center — pure status + warning logic (no DB, no IO; fully unit-testable).
//
// GOVERNANCE INVARIANT (enforced here, not just in data): a Tier-3 supplier-feed claim can NEVER be presented as
// "متوافق ومتحقق" (VERIFIED_COMPATIBLE). Even if an upstream row somehow carried a VERIFIED string, the presentation
// layer clamps it to an unverified supplier-claim status. UNKNOWN_MISSING_DATA stays unverified. Fail-closed.

export type CompatibilityLevel =
  | 'VERIFIED_COMPATIBLE'
  | 'LIKELY_COMPATIBLE'
  | 'PARTIAL_FIT'
  | 'UNKNOWN_MISSING_DATA'
  | 'NOT_COMPATIBLE'
  | 'UNRESOLVED'
  | 'SUPPLIER_CLAIM_UNVERIFIED';

export type WarningSeverity = 'critical' | 'warning' | 'info';

export interface CompatibilityWarning {
  code: string;
  severity: WarningSeverity;
  messageAr: string;
}

export interface StatusView {
  level: CompatibilityLevel;
  labelAr: string;
  tooltipAr: string;
  verified: boolean;
}

const TIER3 = 'TIER_3_SUPPLIER_FITMENT_CLAIM';

const LABEL_AR: Record<CompatibilityLevel, string> = {
  VERIFIED_COMPATIBLE: 'متوافق ومتحقق',
  LIKELY_COMPATIBLE: 'متوافق على الأرجح',
  PARTIAL_FIT: 'توافق جزئي',
  UNKNOWN_MISSING_DATA: 'غير مؤكد — بيانات فنية ناقصة',
  NOT_COMPATIBLE: 'غير متوافق',
  UNRESOLVED: 'الموديل غير محسوم',
  SUPPLIER_CLAIM_UNVERIFIED: 'غير مؤكد — ادعاء مورد',
};

const TOOLTIP_AR: Record<CompatibilityLevel, string> = {
  VERIFIED_COMPATIBLE: 'تم اختبار التركيب فنيًا وتأكيد التوافق.',
  LIKELY_COMPATIBLE: 'مؤشرات قوية على التوافق لكنه غير مُختبَر نهائيًا.',
  PARTIAL_FIT: 'يتوافق جزئيًا مع وجود قيد أو اختلاف معروف.',
  UNKNOWN_MISSING_DATA: 'لا توجد بيانات فنية كافية (موصّل/فلاتة/عدد بنات) لتأكيد التوافق.',
  NOT_COMPATIBLE: 'يوجد دليل صريح على عدم التوافق.',
  UNRESOLVED: 'لم يتم حسم هوية الموديل بعد — بانتظار المراجعة.',
  SUPPLIER_CLAIM_UNVERIFIED: 'ادعاء توافق من المورّد فقط ولم يتم اختباره فنيًا — لا يُعتمد قبل الفحص.',
};

export interface EdgeLike {
  compatibility_level?: string | null;
  verification_status?: string | null;
  strongest_evidence_tier?: string | null;
  compatibility_type?: string | null;
}

/** Map a raw edge to a user-facing status, clamping any Tier-3 claim away from VERIFIED (fail-closed). */
export function deriveStatus(edge: EdgeLike): StatusView {
  const rawLevel = String(edge.compatibility_level ?? '').toUpperCase();
  const verification = String(edge.verification_status ?? '').toUpperCase();
  const tier = String(edge.strongest_evidence_tier ?? '').toUpperCase();

  const isSupplierTier3 = tier === TIER3;
  const claimsVerified = verification.includes('VERIFIED') || rawLevel.startsWith('VERIFIED');

  // A Tier-3 supplier claim is never shown as verified, regardless of upstream strings.
  let level: CompatibilityLevel;
  if (isSupplierTier3) {
    level = 'SUPPLIER_CLAIM_UNVERIFIED';
  } else if (claimsVerified && verification === 'VERIFIED') {
    level = rawLevel === 'VERIFIED_COMPATIBLE' ? 'VERIFIED_COMPATIBLE' : 'LIKELY_COMPATIBLE';
  } else if ((['LIKELY_COMPATIBLE', 'PARTIAL_FIT', 'NOT_COMPATIBLE', 'UNKNOWN_MISSING_DATA', 'UNRESOLVED'] as string[]).includes(rawLevel)) {
    level = rawLevel as CompatibilityLevel;
  } else {
    level = 'UNKNOWN_MISSING_DATA';
  }

  return { level, labelAr: LABEL_AR[level], tooltipAr: TOOLTIP_AR[level], verified: level === 'VERIFIED_COMPATIBLE' };
}

export function statusLabel(level: CompatibilityLevel): string {
  return LABEL_AR[level] ?? LABEL_AR.UNKNOWN_MISSING_DATA;
}

const TIER_WORDS = ['pro max', 'pro+', 'pro plus', 'ultra', 'pro', 'plus', 'max', 'fe', 'lite', 'mini', 'neo'];

function tierToken(text: string): string {
  const t = text.toLowerCase();
  for (const w of TIER_WORDS) {
    if (new RegExp(`\\b${w.replace('+', '\\+')}\\b`).test(t)) return w;
  }
  return 'base';
}

function networkToken(text: string): '4G' | '5G' | '' {
  const t = text.toLowerCase();
  if (/\b5g\b/.test(t)) return '5G';
  if (/\b4g\b/.test(t)) return '4G';
  return '';
}

export interface WarningInput {
  deviceModel: string;
  deviceNetworkVariant?: string | null;
  productTitle: string;
  compatibilityType?: string | null;
  strongestTier?: string | null;
  hasConnectorData?: boolean;
}

/**
 * Generate meaningful, non-noisy compatibility warnings for a device↔product pairing.
 * Only genuine risks are emitted (the UI shows the panel only when this returns rows).
 */
export function evaluateWarnings(input: WarningInput): CompatibilityWarning[] {
  const warnings: CompatibilityWarning[] = [];
  const devNet = (input.deviceNetworkVariant || networkToken(input.deviceModel)) as '4G' | '5G' | '';
  const prodNet = networkToken(input.productTitle);

  // 4G vs 5G are different devices — critical, shown before selection.
  if (devNet && prodNet && devNet !== prodNet) {
    warnings.push({
      code: 'NETWORK_VARIANT_MISMATCH',
      severity: 'critical',
      messageAr: `انتبه: هذا المنتج مذكور لموديل ${prodNet} وليس ${devNet}.`,
    });
  }

  // Pro / Plus / Ultra / Pro Max mismatch — critical.
  const devTier = tierToken(input.deviceModel);
  const prodTier = tierToken(input.productTitle);
  if (devTier !== prodTier && (devTier !== 'base' || prodTier !== 'base')) {
    // only warn when the product explicitly names a different tier of a phone model
    if (prodTier !== 'base') {
      warnings.push({
        code: 'MODEL_TIER_MISMATCH',
        severity: 'critical',
        messageAr: `انتبه: قد يختلف موديل (${prodTier}) عن جهازك (${devTier === 'base' ? 'الإصدار الأساسي' : devTier}).`,
      });
    }
  }

  // Display fits with no connector/pinout/flex evidence — critical (fail-closed screen rule).
  if ((input.compatibilityType || '').toUpperCase() === 'DISPLAY_MODULE_FIT' && !input.hasConnectorData) {
    warnings.push({
      code: 'MISSING_CONNECTOR_DATA',
      severity: 'critical',
      messageAr: 'لا توجد بيانات كافية عن الموصّل أو الفلاتة أو عدد البنات — لا يُعتمد توافق الشاشة قبل الفحص.',
    });
  }

  // Every Tier-3 supplier-feed claim carries the supplier-claim caveat.
  if ((input.strongestTier || '').toUpperCase() === TIER3) {
    warnings.push({
      code: 'SUPPLIER_TITLE_CLAIM_ONLY',
      severity: 'warning',
      messageAr: 'ادعاء التوافق صادر من المورّد ولم يتم اختباره فنيًا. لا تستخدم هذا التوافق كاعتماد نهائي قبل فحص القطعة.',
    });
  }

  return warnings;
}

export function hasCriticalWarning(warnings: CompatibilityWarning[]): boolean {
  return warnings.some((w) => w.severity === 'critical');
}

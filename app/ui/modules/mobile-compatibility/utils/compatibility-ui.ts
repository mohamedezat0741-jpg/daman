// Mobile Compatibility Center — shared renderer types + presentation helpers.
// Mirrors the backend response shapes and the fail-closed status rules (a Tier-3 claim is «غير مؤكد — ادعاء مورد»,
// never «متوافق ومتحقق»). Badges use icon + text + tooltip (never color alone).

export type CompatibilityLevel =
  | 'VERIFIED_COMPATIBLE'
  | 'LIKELY_COMPATIBLE'
  | 'PARTIAL_FIT'
  | 'UNKNOWN_MISSING_DATA'
  | 'NOT_COMPATIBLE'
  | 'UNRESOLVED'
  | 'SUPPLIER_CLAIM_UNVERIFIED';

export interface StatusView {
  level: CompatibilityLevel;
  labelAr: string;
  tooltipAr: string;
  verified: boolean;
}

export interface CompatibilityWarning {
  code: string;
  severity: 'critical' | 'warning' | 'info';
  messageAr: string;
}

export interface DeviceHit {
  catalogRowId: string;
  brand: string;
  commercialModel: string;
  networkVariant: string;
  modelCodes: string[];
  productClaimCount: number;
}

export interface ProductResult {
  partId: string;
  title: string;
  supplier: string;
  sku: string;
  category: string;
  categoryLabelAr: string;
  compatibilityType: string;
  productUrl: string;
  deviceCount: number;
  status: StatusView;
  warnings: CompatibilityWarning[];
}

export interface SearchResults {
  available: boolean;
  query: string;
  devices: DeviceHit[];
  products: ProductResult[];
}

export interface DeviceCategory {
  category: string;
  labelAr: string;
  count: number;
}

export interface DeviceProfileResult {
  available: boolean;
  device: DeviceHit | null;
  categories: DeviceCategory[];
  totalClaims: number;
}

export interface DeviceProductsPage {
  available: boolean;
  total: number;
  limit: number;
  offset: number;
  products: ProductResult[];
}

export interface WorkshopRecord {
  id: string;
  catalog_row_id: string;
  device_model: string;
  part_id: string;
  product_title: string;
  overall_result: string;
  needs_review: number;
  operator_user_id: string;
  created_at: string;
  notes: string;
}

export type Tone = 'emerald' | 'teal' | 'amber' | 'slate' | 'rose' | 'violet';

interface BadgeStyle {
  tone: Tone;
  icon: string;
  className: string;
}

const BADGE: Record<CompatibilityLevel, BadgeStyle> = {
  VERIFIED_COMPATIBLE: { tone: 'emerald', icon: '✓', className: 'border-emerald-600/50 bg-emerald-950/40 text-emerald-200' },
  LIKELY_COMPATIBLE: { tone: 'teal', icon: '≈', className: 'border-teal-600/50 bg-teal-950/40 text-teal-200' },
  PARTIAL_FIT: { tone: 'amber', icon: '◑', className: 'border-amber-600/50 bg-amber-950/30 text-amber-200' },
  UNKNOWN_MISSING_DATA: { tone: 'slate', icon: '?', className: 'border-slate-600/60 bg-slate-800/60 text-slate-200' },
  NOT_COMPATIBLE: { tone: 'rose', icon: '✕', className: 'border-rose-600/50 bg-rose-950/40 text-rose-200' },
  UNRESOLVED: { tone: 'violet', icon: '⋯', className: 'border-violet-600/50 bg-violet-950/30 text-violet-200' },
  SUPPLIER_CLAIM_UNVERIFIED: { tone: 'amber', icon: '⚠', className: 'border-amber-600/50 bg-amber-950/30 text-amber-100' },
};

export function badgeStyle(level: CompatibilityLevel): BadgeStyle {
  return BADGE[level] ?? BADGE.UNKNOWN_MISSING_DATA;
}

export const CATEGORY_LABEL_AR: Record<string, string> = {
  display_module_supplier: 'الشاشات',
  screen_protector_supplier: 'واقيات الشاشة والهيدروجيل',
  hydrogel_template_system: 'واقيات الشاشة والهيدروجيل',
  case_accessory_supplier: 'الجرابات',
  spare_parts_catalog: 'قطع الغيار الأخرى',
};

// Short, scannable labels for the category tabs (الكل / الشاشات / الجرابات / واقيات الشاشة / قطع الغيار).
export const CATEGORY_TAB_LABEL: Record<string, string> = {
  display_module_supplier: 'الشاشات',
  screen_protector_supplier: 'واقيات الشاشة',
  hydrogel_template_system: 'واقيات الشاشة',
  case_accessory_supplier: 'الجرابات',
  spare_parts_catalog: 'قطع الغيار',
};

// Supplementary category glyphs (never the sole status indicator; text always accompanies them).
export const CATEGORY_ICON: Record<string, string> = {
  display_module_supplier: '🖥️',
  screen_protector_supplier: '🛡️',
  hydrogel_template_system: '🛡️',
  case_accessory_supplier: '📱',
  spare_parts_catalog: '🔧',
};

export function categoryTabLabel(category: string): string {
  return CATEGORY_TAB_LABEL[category] ?? CATEGORY_LABEL_AR[category] ?? 'أخرى';
}
export function categoryIcon(category: string): string {
  return CATEGORY_ICON[category] ?? '🔧';
}

export const WARNING_TONE: Record<CompatibilityWarning['severity'], string> = {
  critical: 'border-rose-700/50 bg-rose-950/30 text-rose-100',
  warning: 'border-amber-700/50 bg-amber-950/25 text-amber-100',
  info: 'border-slate-700/60 bg-slate-900/60 text-slate-200',
};

/** Unwrap the { ok, data, error } IPC envelope, throwing a readable Arabic error on failure. */
export async function unwrap<T>(p: Promise<{ ok: boolean; data?: unknown; error?: string }>): Promise<T> {
  const r = await p;
  if (!r.ok) throw new Error(r.error || 'تعذّر تنفيذ الطلب.');
  return (r.data ?? null) as T;
}

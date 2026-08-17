import { useMemo, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { AlertPanel } from '../../common/ModuleShell';
import { PageHeader } from './workspace-shared';

// MKI-15R «معرفة الأجهزة»: the device-knowledge page of the Mobile Knowledge workspace (search, profiles,
// compare, compatible accessories, accessory intelligence, device import, manual product↔profile links).
// Carried over from MKI-4D..9G with Arabic-only headers. It ONLY calls the mobileKnowledge* bridges, strictly on
// user click (never on mount / never in a useEffect). It creates no products, mutates no stock/price, runs no
// network/scrape, and never downloads images (URLs shown as text references only). Approve always sends
// approve:true; link create/remove always send confirm:true.

type SourceType = 'manual' | 'csv' | 'json' | 'website' | 'official';

interface PreviewRow {
  device: {
    brand: string; model: string; releaseYear: number | null; chipset: string | null;
    battery: { capacity: string | null; chargingWatts: string | null };
    cameras: { rearSummary: string | null; frontSummary: string | null };
    colors: string[]; confidenceScore: number;
    images: Array<{ imageUrl: string | null; sourceName: string; licenseStatus: string }>;
    sources: Array<{ sourceName: string; sourceUrl: string | null }>;
  };
  missingFields: string[];
  duplicateOf: string | null;
}
interface AnalyzeResult {
  sessionId: string;
  expiresAt: string;
  summary: { total: number; newDevices: number; duplicates: number; withMissingFields: number };
  rows: PreviewRow[];
}
interface ApproveResult {
  created: number; updated: number; skippedDuplicates: number; reusedModels: number; sourceCount: number; imageReferenceCount: number;
}

// --- MKI-5C read-only search view models ---
interface KeySpecs {
  os: string | null; chipset: string | null; display: string | null; battery: string | null; charging: string | null;
  rearCamera: string | null; frontCamera: string | null; network: string | null; nfc: boolean | null; fingerprint: string | null; waterResistance: string | null;
}
interface SearchImageRef { imageUrl: string | null; imageType: string; color: string | null; sourceName: string | null; licenseStatus: string }
interface SearchSourceRef { sourceName: string; sourceUrl: string | null; sourceType: string; confidenceScore: number; fetchedAt: string | null }
interface SearchResult {
  deviceModelId: string; mobileProfileId: string | null; brand: string; model: string; family: string | null;
  aliases: string[]; releaseYear: number | null; confidenceScore: number; matchType: string;
  keySpecs?: KeySpecs; imageReferences?: SearchImageRef[]; sourceReferences?: SearchSourceRef[]; missingData: string[]; explanation: string;
}
interface DeviceProfileView {
  deviceModelId: string; mobileProfileId: string | null; brand: string; model: string; family: string | null; aliases: string[];
  variants: Array<{ name: string; specs: unknown }>; releaseYear: number | null; deviceType: string | null;
  specs: Record<string, unknown>; strengths: string[]; weaknesses: string[]; useCases: string[]; colors: string[];
  imageReferences: SearchImageRef[]; sourceReferences: SearchSourceRef[]; confidenceScore: number; linkedProductsCount: number;
}
interface SimilarResult { deviceModelId: string; brand: string; model: string; family: string | null; reason: string }

// --- MKI-8F5 read-only compatible-accessories view models (from the MKI-8F4 bridge) ---
interface CompatItem {
  productId: string; productName: string; productBrand: string | null; categoryId: string | null;
  compatibilityProfileId: string; compatibilityProfileName: string; compatibilityType: string; relationType: string;
  fitPrecision: string | null; confidenceScore: number | null; approvalState: string | null; source: string | null;
  notes: string | null; reason: string | null; isVariantSpecific: boolean; deviceVariantId: string | null; riskLabel: string;
}
interface CompatResult {
  deviceModelId?: string;
  items: CompatItem[];
  groups: { recommended: CompatItem[]; exactFit: CompatItem[]; sharedFit: CompatItem[]; repairParts: CompatItem[]; riskyVerify: CompatItem[]; other: CompatItem[] };
  summary: { total: number; exactFitCount: number; sharedFitCount: number; repairPartsCount: number; riskyVerifyCount: number };
  warnings: string[];
}

// --- MKI-6D product ↔ profile link view models ---
interface LinkProductSummary { id: string; sku: string; name: string; categoryId: string | null; brandName: string | null }
interface LinkRow { id: string; productId: string; mobileProfileId: string; variantRam: string | null; variantStorage: string | null; color: string | null; conditionType: string; imeiRequired: number; warrantyType: string | null; warrantyMonths: number | null; notes: string | null; brand?: string; model?: string }
interface LinkPreview { canCreate: boolean; reason: string; product: LinkProductSummary | null; profile: { mobileProfileId: string; brand: string; model: string } | null; duplicate: LinkRow | null }

function ensureOk<T>(result: { ok: boolean; data?: unknown; error?: string }): T {
  if (!result.ok) throw new Error(result.error || 'حدث خطأ غير متوقع');
  return result.data as T;
}

const daman = () => (window as unknown as { daman: Record<string, (input: unknown) => Promise<{ ok: boolean; data?: unknown; error?: string }>> }).daman;

type BadgeTone = 'slate' | 'cyan' | 'emerald' | 'amber' | 'rose' | 'violet';
const BADGE_TONES: Record<BadgeTone, string> = {
  slate: 'border-slate-700 bg-slate-800/60 text-slate-200',
  cyan: 'border-cyan-700 bg-cyan-900/40 text-cyan-100',
  emerald: 'border-emerald-700 bg-emerald-900/40 text-emerald-100',
  amber: 'border-amber-700 bg-amber-900/40 text-amber-100',
  rose: 'border-rose-700 bg-rose-900/40 text-rose-100',
  violet: 'border-violet-700 bg-violet-900/40 text-violet-100',
};
function Badge({ label, value, tone = 'slate' }: { label?: string; value: string; tone?: BadgeTone }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold ${BADGE_TONES[tone]}`}>
      {label ? <span className="opacity-60">{label}</span> : null}{value}
    </span>
  );
}
// Copyable identifier chip. Uses the clipboard API only (no network, no download). Shows a short prefix.
function CopyChip({ label, value, onCopied }: { label: string; value: string | null; onCopied: (msg: string) => void }) {
  if (!value) return null;
  return (
    <button type="button" title={value}
      onClick={() => { void navigator.clipboard?.writeText(value); onCopied(`تم نسخ ${label}.`); }}
      className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-900 px-2 py-0.5 font-mono text-[10px] text-slate-300 hover:bg-slate-800">
      <span className="opacity-60">{label}</span>{value.slice(0, 8)}…<span className="opacity-60">نسخ</span>
    </button>
  );
}
// Stringify a profile spec value (arrays joined, null/empty → '') — used by the grouped spec cards. No data
// is invented: empty inputs render as an em dash.
function sv(v: unknown): string {
  if (v == null || v === '') return '';
  return Array.isArray(v) ? v.filter((x) => x != null && x !== '').join(' / ') : String(v);
}
function SpecCard({ title, rows }: { title: string; rows: Array<[string, string]> }) {
  const shown = rows.filter(([, v]) => v && v !== '—');
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-950/40 p-3">
      <div className="text-[11px] font-black text-slate-200">{title}</div>
      <div className="mt-1 grid gap-0.5 text-[11px] text-slate-300">
        {shown.length ? shown.map(([k, v]) => <span key={k}><span className="text-slate-500">{k}: </span>{v}</span>) : <span className="text-slate-600">—</span>}
      </div>
    </div>
  );
}
// MKI-8D compare helpers — pure, read-only, no invented data.
function mah(s: string): number | null { const m = /(\d{3,5})\s*mah/i.exec(s || ''); return m ? Number(m[1]) : null; }
function diffMark(a: string, b: string): 'same' | 'different' | 'missing' {
  const aa = (a || '').trim(); const bb = (b || '').trim();
  if (!aa || !bb) return 'missing';
  return aa.toLowerCase() === bb.toLowerCase() ? 'same' : 'different';
}
// Cautious "better if…" notes: only claims the parsed data supports (5G present, AMOLED present, larger mAh).
// Never a blanket "objectively better" — callers fall back to neutral wording when this returns [].
function betterIf(base: DeviceProfileView, target: DeviceProfileView): string[] {
  const notes: string[] = [];
  const bNet = String(base.specs.network ?? ''); const tNet = String(target.specs.network ?? '');
  if (/5g/i.test(tNet) && !/5g/i.test(bNet)) notes.push('الجهاز المقارَن يدعم 5G (target supports 5G).');
  const bDisp = String(base.specs.display ?? ''); const tDisp = String(target.specs.display ?? '');
  if (/amoled/i.test(tDisp) && !/amoled/i.test(bDisp)) notes.push('الجهاز المقارَن بشاشة AMOLED (target has AMOLED).');
  const bMah = mah(String(base.specs.battery ?? '')); const tMah = mah(String(target.specs.battery ?? ''));
  if (bMah != null && tMah != null && tMah > bMah) notes.push(`بطارية أكبر (${tMah}mAh مقابل ${bMah}mAh).`);
  return notes;
}
const REASON_HINT: Record<string, string> = {
  'same brand': 'بديل جيد ضمن نفس العلامة/العائلة. (Good alternative in the same family/brand.)',
  'same chipset': 'فئة أداء قريبة. (Close performance class.)',
};

// --- MKI-9G read-only accessory-intelligence view models (from the MKI-9F matching bridge). Read shapes only. ---
type AccessoryMatchStatus =
  | 'governed_compatible' | 'governed_incompatible' | 'candidate' | 'universal_candidate'
  | 'missing_requirement' | 'needs_review' | 'conflict' | 'unknown';
type AccessoryNextAction =
  | 'open_compatibility_studio' | 'open_product' | 'copy_requirement' | 'mark_for_review' | 'collect_source' | 'none';
interface AccessoryMatchItem {
  group: string; accessoryType: string | null; productId: string | null; productName: string | null;
  requirementId: string | null; factId: string | null; matchStatus: AccessoryMatchStatus; confidenceScore: number | null;
  reasonAr: string; reasonEn: string; sourceRefs: string[]; nextSafeAction: AccessoryNextAction;
}
interface AccessoryMatchGroups {
  governedCompatibleProducts: AccessoryMatchItem[]; candidateCatalogProducts: AccessoryMatchItem[];
  universalCandidates: AccessoryMatchItem[]; missingRequiredAccessories: AccessoryMatchItem[];
  conflicts: AccessoryMatchItem[]; unknownRequirements: AccessoryMatchItem[];
}
interface AccessoryMatchesResult {
  mobileDeviceProfileId: string; deviceModelId: string | null; groups: AccessoryMatchGroups; items: AccessoryMatchItem[]; warnings: string[];
}
interface AccessorySummary {
  governedCompatibleCount: number; candidateCount: number; universalCandidateCount: number; missingRequiredCount: number;
  conflictCount: number; unknownCount: number; hasCatalogCoverage: boolean; hasMissingOpportunities: boolean;
  hasUnsafeUnknowns: boolean; topReasons: string[]; warnings: string[];
}
interface AccessoryExplainResult {
  matchStatus: AccessoryMatchStatus; explanationAr: string; explanationEn: string; sourceRefs: string[];
  confidenceScore: number | null; governedByCompatibilityStudio: boolean; requiresReview: boolean; nextSafeAction: AccessoryNextAction;
}
// Arabic badge label per matchStatus. Candidate/universal wording is deliberately cautious — NEVER "final approval".
const ACCESSORY_STATUS_AR: Record<AccessoryMatchStatus, string> = {
  governed_compatible: 'معتمد',
  governed_incompatible: 'غير متوافق معتمد',
  candidate: 'مرشح يحتاج مراجعة',
  universal_candidate: 'عام محتمل',
  missing_requirement: 'ناقص من الكتالوج',
  needs_review: 'يحتاج مراجعة',
  conflict: 'تعارض',
  unknown: 'غير معروف',
};
const ACCESSORY_STATUS_TONE: Record<AccessoryMatchStatus, BadgeTone> = {
  governed_compatible: 'emerald', governed_incompatible: 'rose', candidate: 'amber', universal_candidate: 'amber',
  missing_requirement: 'violet', needs_review: 'amber', conflict: 'rose', unknown: 'slate',
};
const ACCESSORY_NEXT_ACTION_AR: Record<AccessoryNextAction, string> = {
  open_compatibility_studio: 'افتح Compatibility Studio',
  open_product: 'افتح المنتج',
  copy_requirement: 'انسخ المتطلب',
  mark_for_review: 'علِّم للمراجعة',
  collect_source: 'اجمع مصدرًا',
  none: 'لا إجراء',
};
const ACCESSORY_GROUPS: ReadonlyArray<readonly [keyof AccessoryMatchGroups, string, string]> = [
  ['governedCompatibleProducts', 'منتجات متوافقة معتمدة', 'Governed Compatible Products'],
  ['candidateCatalogProducts', 'مرشحات من الكتالوج تحتاج مراجعة', 'Candidate Catalog Products'],
  ['universalCandidates', 'إكسسوارات عامة محتملة', 'Universal Candidates'],
  ['missingRequiredAccessories', 'إكسسوارات مطلوبة وغير موجودة', 'Missing Required Accessories'],
  ['conflicts', 'تعارضات تحتاج مراجعة', 'Conflicts'],
  ['unknownRequirements', 'بيانات غير معروفة وتحتاج مصدر', 'Unknown Requirements'],
];

export function DeviceKnowledgePage() {
  const [text, setText] = useState('');
  const [sourceName, setSourceName] = useState('manual-import');
  const [sourceUrl, setSourceUrl] = useState('');
  const [sourceType, setSourceType] = useState<SourceType>('json');
  const [session, setSession] = useState<AnalyzeResult | null>(null);
  const [approved, setApproved] = useState<ApproveResult | null>(null);
  const [status, setStatus] = useState<{ tone: 'success' | 'warning' | 'error' | 'neutral'; message: string } | null>(null);

  // MKI-8B: collapsible admin sections. Local state ONLY — expanding shows tools, it never calls a bridge.
  const [dataMgmtOpen, setDataMgmtOpen] = useState(false);
  const [linkToolsOpen, setLinkToolsOpen] = useState(false);

  const analyzeMutation = useMutation({
    mutationFn: async (): Promise<AnalyzeResult> => {
      const trimmed = text.trim();
      if (!trimmed) throw new Error('أدخل بيانات JSON أو CSV أولًا.');
      const base: Record<string, unknown> = { sourceName: sourceName.trim() || 'manual-import' };
      if (sourceType === 'csv') {
        base.csv = trimmed;
      } else {
        let parsed: unknown;
        try { parsed = JSON.parse(trimmed); } catch { throw new Error('نص JSON غير صالح. تحقق من التنسيق أو اختر CSV.'); }
        if (!Array.isArray(parsed)) throw new Error('JSON يجب أن يكون مصفوفة أجهزة.');
        base.json = sourceUrl.trim() ? parsed.map((r) => ({ ...(r as object), source_url: sourceUrl.trim() })) : parsed;
      }
      return ensureOk<AnalyzeResult>(await daman().mobileKnowledgeAnalyzeImportSession(base));
    },
    onSuccess: (data) => { setSession(data); setApproved(null); setStatus({ tone: 'neutral', message: `تمت المعاينة: ${data.summary.total} جهاز (${data.summary.duplicates} مكرر).` }); },
    onError: (error) => setStatus({ tone: 'error', message: (error as Error).message }),
  });

  const approveMutation = useMutation({
    mutationFn: async (): Promise<ApproveResult> => {
      if (!session?.sessionId) throw new Error('لا توجد جلسة معاينة لاعتمادها.');
      return ensureOk<ApproveResult>(await daman().mobileKnowledgeApproveImportSession({ sessionId: session.sessionId, approve: true }));
    },
    onSuccess: (data) => { setApproved(data); setSession(null); setStatus({ tone: 'success', message: `تم اعتماد المعرفة: ${data.created} ملف جديد، ${data.skippedDuplicates} مكرر متخطى، ${data.imageReferenceCount} مرجع صورة.` }); },
    onError: (error) => setStatus({ tone: 'error', message: (error as Error).message }),
  });

  const rejectMutation = useMutation({
    mutationFn: async (): Promise<void> => {
      if (!session?.sessionId) return;
      await daman().mobileKnowledgeRejectImportSession({ sessionId: session.sessionId });
    },
    onSuccess: () => { setSession(null); setStatus({ tone: 'warning', message: 'تم إلغاء جلسة المعاينة.' }); },
    onError: (error) => setStatus({ tone: 'error', message: (error as Error).message }),
  });

  // --- MKI-5C read-only search state + mutations (all click-gated; no useEffect execution) ---
  const [searchQuery, setSearchQuery] = useState('');
  const [searchLimit, setSearchLimit] = useState(20);
  const [searchIncludeImages, setSearchIncludeImages] = useState(true);
  const [searchIncludeSources, setSearchIncludeSources] = useState(false);
  const [searchResults, setSearchResults] = useState<SearchResult[] | null>(null);
  const [profile, setProfile] = useState<DeviceProfileView | null>(null);
  const [similar, setSimilar] = useState<{ forModel: string; results: SimilarResult[] } | null>(null);
  // MKI-8D: side-by-side compare target (base = the currently loaded `profile`). Fetched only on Compare click.
  const [compareTarget, setCompareTarget] = useState<DeviceProfileView | null>(null);
  // MKI-8F5: read-only compatible accessories/parts for the loaded profile. Loaded ONLY on explicit click.
  const [compat, setCompat] = useState<CompatResult | null>(null);

  const searchMutation = useMutation({
    mutationFn: async (): Promise<SearchResult[]> => {
      const q = searchQuery.trim();
      if (!q) throw new Error('اكتب اسم هاتف للبحث.');
      const res = ensureOk<{ results: SearchResult[] }>(await daman().mobileKnowledgeSearchDevices({ query: q, limit: searchLimit, includeImages: searchIncludeImages, includeSources: searchIncludeSources, includeSpecs: true }));
      return res.results;
    },
    onSuccess: (rows) => { setSearchResults(rows); setProfile(null); setSimilar(null); setCompareTarget(null); setCompat(null); setStatus({ tone: 'neutral', message: `نتائج البحث: ${rows.length}.` }); },
    onError: (error) => setStatus({ tone: 'error', message: (error as Error).message }),
  });

  const profileMutation = useMutation({
    mutationFn: async (deviceModelId: string): Promise<DeviceProfileView | null> =>
      ensureOk<DeviceProfileView | null>(await daman().mobileKnowledgeGetDeviceProfile({ deviceModelId })),
    onSuccess: (data) => { setProfile(data); setSimilar(null); setCompareTarget(null); setCompat(null); },
    onError: (error) => setStatus({ tone: 'error', message: (error as Error).message }),
  });

  const similarMutation = useMutation({
    mutationFn: async (device: { deviceModelId: string; label: string }): Promise<{ forModel: string; results: SimilarResult[] }> => {
      const res = ensureOk<{ results: SimilarResult[] }>(await daman().mobileKnowledgeSuggestSimilarDevices({ deviceModelId: device.deviceModelId }));
      return { forModel: device.label, results: res.results };
    },
    // Keep `profile` as the compare base — only clear a stale compare target.
    onSuccess: (data) => { setSimilar(data); setCompareTarget(null); },
    onError: (error) => setStatus({ tone: 'error', message: (error as Error).message }),
  });

  // MKI-8D: fetch a comparison target via the EXISTING read-only profile bridge (explicit Compare click only).
  const compareMutation = useMutation({
    mutationFn: async (deviceModelId: string): Promise<DeviceProfileView | null> =>
      ensureOk<DeviceProfileView | null>(await daman().mobileKnowledgeGetDeviceProfile({ deviceModelId })),
    onSuccess: (data) => { setCompareTarget(data); if (!profile) setStatus({ tone: 'warning', message: 'افتح ملف جهاز أساسي أولًا للمقارنة.' }); },
    onError: (error) => setStatus({ tone: 'error', message: (error as Error).message }),
  });

  // MKI-8F5: read-only compatible accessories/parts via the MKI-8F4 bridge. Click-gated; never on mount.
  const compatMutation = useMutation({
    mutationFn: async (mobileProfileId: string): Promise<CompatResult> =>
      ensureOk<CompatResult>(await daman().mobileKnowledgeGetCompatibleAccessories({ mobileProfileId, includeRepairParts: true, includeGraphEdges: true, approvalState: 'approved', limit: 50 })),
    onSuccess: (data) => { setCompat(data); setStatus({ tone: 'neutral', message: `التوافق: ${data.summary.total} عنصر.` }); },
    onError: (error) => setStatus({ tone: 'error', message: (error as Error).message }),
  });

  // MKI-9G: read-only Accessory Intelligence. Local UI state only; loaded strictly on click (never on mount /
  // never in a useEffect). It only READS via the MKI-9F matching bridges — it approves nothing, creates nothing,
  // adds nothing to invoice/cart, and mutates no stock/price/POS.
  const [accessoryMatches, setAccessoryMatches] = useState<AccessoryMatchesResult | null>(null);
  const [accessorySummary, setAccessorySummary] = useState<AccessorySummary | null>(null);
  const [accessoryExplain, setAccessoryExplain] = useState<Record<string, AccessoryExplainResult>>({});
  const accessoryMutation = useMutation({
    mutationFn: async (mobileDeviceProfileId: string): Promise<{ matches: AccessoryMatchesResult; summary: AccessorySummary }> => {
      const matches = ensureOk<AccessoryMatchesResult>(await daman().mobileKnowledgeGetAccessoryMatches({
        mobileDeviceProfileId, includeCandidates: true, includeUniversalCandidates: true,
        includeMissingRequirements: true, includeUnknown: true, includeRepairParts: true, limit: 50,
      }));
      const summary = ensureOk<AccessorySummary>(await daman().mobileKnowledgeGetAccessoryMatchingSummary({ mobileDeviceProfileId, includeRepairParts: true }));
      return { matches, summary };
    },
    onSuccess: ({ matches, summary }) => { setAccessoryMatches(matches); setAccessorySummary(summary); setAccessoryExplain({}); setStatus({ tone: 'neutral', message: `ذكاء الإكسسوارات: ${matches.items.length} عنصر.` }); },
    onError: (error) => setStatus({ tone: 'error', message: (error as Error).message }),
  });
  const accessoryExplainMutation = useMutation({
    mutationFn: async (vars: { key: string; mobileDeviceProfileId: string; productId?: string | null; requirementId?: string | null; factId?: string | null }): Promise<{ key: string; result: AccessoryExplainResult }> => {
      const result = ensureOk<AccessoryExplainResult>(await daman().mobileKnowledgeExplainAccessoryMatch({
        mobileDeviceProfileId: vars.mobileDeviceProfileId,
        productId: vars.productId ?? undefined, requirementId: vars.requirementId ?? undefined, factId: vars.factId ?? undefined,
      }));
      return { key: vars.key, result };
    },
    onSuccess: ({ key, result }) => setAccessoryExplain((prev) => ({ ...prev, [key]: result })),
    onError: (error) => setStatus({ tone: 'error', message: (error as Error).message }),
  });

  const avgConfidence = useMemo(() => {
    if (!session?.rows.length) return 0;
    return Math.round((session.rows.reduce((s, r) => s + (r.device.confidenceScore || 0), 0) / session.rows.length) * 100);
  }, [session]);

  const busy = analyzeMutation.isPending || approveMutation.isPending || rejectMutation.isPending;
  const searchBusy = searchMutation.isPending || profileMutation.isPending || similarMutation.isPending || compareMutation.isPending;

  // --- MKI-6D product ↔ profile link state + mutations (click-gated; create/remove send confirm:true) ---
  const [linkProductId, setLinkProductId] = useState('');
  const [linkProfileId, setLinkProfileId] = useState('');
  const [linkRam, setLinkRam] = useState('');
  const [linkStorage, setLinkStorage] = useState('');
  const [linkColor, setLinkColor] = useState('');
  const [linkCondition, setLinkCondition] = useState<'new' | 'used' | 'open_box' | 'refurbished'>('new');
  const [linkImei, setLinkImei] = useState(false);
  const [linkWarrantyType, setLinkWarrantyType] = useState('');
  const [linkWarrantyMonths, setLinkWarrantyMonths] = useState('');
  const [linkNotes, setLinkNotes] = useState('');
  const [linkPreview, setLinkPreview] = useState<LinkPreview | null>(null);
  const [linksByProduct, setLinksByProduct] = useState<LinkRow[] | null>(null);
  const [linkedProducts, setLinkedProducts] = useState<Array<{ linkId: string; product: LinkProductSummary; conditionType: string }> | null>(null);

  const linkPayload = () => ({
    productId: linkProductId.trim(), mobileProfileId: linkProfileId.trim(),
    variantRam: linkRam.trim() || undefined, variantStorage: linkStorage.trim() || undefined, color: linkColor.trim() || undefined,
    conditionType: linkCondition, imeiRequired: linkImei, warrantyType: linkWarrantyType.trim() || undefined,
    warrantyMonths: linkWarrantyMonths.trim() ? Number(linkWarrantyMonths) : undefined, notes: linkNotes.trim() || undefined,
  });

  const linkPreviewMutation = useMutation({
    mutationFn: async (): Promise<LinkPreview> => ensureOk<LinkPreview>(await daman().mobileKnowledgePreviewProductProfileLink(linkPayload())),
    onSuccess: (data) => { setLinkPreview(data); setStatus({ tone: data.canCreate ? 'neutral' : 'warning', message: `المعاينة: ${data.reason}` }); },
    onError: (error) => setStatus({ tone: 'error', message: (error as Error).message }),
  });
  const linkCreateMutation = useMutation({
    mutationFn: async (): Promise<LinkRow> => ensureOk<LinkRow>(await daman().mobileKnowledgeCreateProductProfileLink({ ...linkPayload(), confirm: true })),
    onSuccess: () => { setLinkPreview(null); setStatus({ tone: 'success', message: 'تم إنشاء الربط (معرفة فقط — بدون تغيير مخزون أو سعر).' }); },
    onError: (error) => setStatus({ tone: 'error', message: (error as Error).message }),
  });
  const linkRemoveMutation = useMutation({
    mutationFn: async (linkId: string): Promise<{ removed: number }> => ensureOk<{ removed: number }>(await daman().mobileKnowledgeRemoveProductProfileLink({ linkId, confirm: true })),
    onSuccess: (r) => { setStatus({ tone: 'success', message: `تم حذف الربط (${r.removed}).` }); },
    onError: (error) => setStatus({ tone: 'error', message: (error as Error).message }),
  });
  const linksByProductMutation = useMutation({
    mutationFn: async (): Promise<LinkRow[]> => ensureOk<{ links: LinkRow[] }>(await daman().mobileKnowledgeListProductProfileLinks({ productId: linkProductId.trim() })).links,
    onSuccess: (rows) => setLinksByProduct(rows),
    onError: (error) => setStatus({ tone: 'error', message: (error as Error).message }),
  });
  const linkedProductsMutation = useMutation({
    mutationFn: async (): Promise<Array<{ linkId: string; product: LinkProductSummary; conditionType: string }>> =>
      ensureOk<{ products: Array<{ linkId: string; product: LinkProductSummary; conditionType: string }> }>(await daman().mobileKnowledgeListProfileLinkedProducts({ mobileProfileId: linkProfileId.trim() })).products,
    onSuccess: (rows) => setLinkedProducts(rows),
    onError: (error) => setStatus({ tone: 'error', message: (error as Error).message }),
  });
  const linkBusy = linkPreviewMutation.isPending || linkCreateMutation.isPending || linkRemoveMutation.isPending || linksByProductMutation.isPending || linkedProductsMutation.isPending;
  const useSelectedProfile = () => { if (profile?.mobileProfileId) setLinkProfileId(profile.mobileProfileId); };
  // MKI-8B: "Use for Link" fills mobileProfileId ONLY and opens the manual-link panel visually. It never calls a
  // link bridge and never creates a link.
  const useResultForLink = (mobileProfileId: string | null) => {
    if (!mobileProfileId) return;
    setLinkProfileId(mobileProfileId);
    setLinkToolsOpen(true);
    setStatus({ tone: 'neutral', message: 'تم تعبئة معرّف الملف في أدوات الربط اليدوي (لم يتم إنشاء أي ربط).' });
  };
  const copied = (message: string) => setStatus({ tone: 'neutral', message });

  return (
    <div className="space-y-5">
      <PageHeader
        page="devices"
        title="معرفة الأجهزة والمواصفات"
        description="ابحث في ملفات الهواتف المعروفة ومواصفاتها ومصادرها والمعرفة المتوافقة، واستورد بيانات الأجهزة، واربطها يدويًا بالمنتجات — قراءة فقط، بدون منتجات أو مخزون أو أسعار."
        accent="cyan"
      />
      <div className="space-y-5">
        {status ? <AlertPanel tone={status.tone}>{status.message}</AlertPanel> : null}

        {/* MKI-5C read-only search — promoted to the top (hero) in MKI-8B */}
        <section className="rounded-2xl border border-slate-800 bg-slate-900/50 p-4">
          <h3 className="text-sm font-black text-slate-100">البحث في معرفة الهواتف (قراءة فقط)</h3>
          <AlertPanel tone="neutral">البحث قراءة فقط. لا يُنشئ منتجات ولا مخزونًا ولا أسعارًا ولا مبيعات ولا مشتريات ولا رسائل واتساب ولا بحثًا عبر الإنترنت.</AlertPanel>
          <div className="mt-3 grid gap-3 md:grid-cols-4">
            <input value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && searchQuery.trim() && !searchBusy) searchMutation.mutate(); }}
              placeholder="ايفون 13 / iPhone 13 / سامسونج A15 / Redmi Note 13"
              className="md:col-span-2 rounded-xl border border-slate-700 bg-slate-950/70 px-3 py-2 text-sm text-slate-100" />
            <label className="text-xs text-slate-300">الحد
              <select value={searchLimit} onChange={(e) => setSearchLimit(Number(e.target.value))} className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950/70 px-3 py-2 text-sm text-slate-100">
                <option value={10}>10</option><option value={20}>20</option><option value={50}>50</option>
              </select>
            </label>
            <div className="flex items-end gap-3 text-xs text-slate-300">
              <label className="flex items-center gap-1"><input type="checkbox" checked={searchIncludeImages} onChange={(e) => setSearchIncludeImages(e.target.checked)} /> صور</label>
              <label className="flex items-center gap-1"><input type="checkbox" checked={searchIncludeSources} onChange={(e) => setSearchIncludeSources(e.target.checked)} /> مصادر</label>
            </div>
          </div>
          <button type="button" onClick={() => searchMutation.mutate()} disabled={searchBusy || !searchQuery.trim()}
            className="mt-3 rounded-xl bg-cyan-600 px-4 py-2 text-sm font-black text-white hover:bg-cyan-500 disabled:opacity-50">
            {searchMutation.isPending ? 'جارٍ البحث…' : 'بحث'}
          </button>

          {/* Empty state: before any search */}
          {searchResults === null ? (
            <div className="mt-4 rounded-xl border border-dashed border-slate-700 bg-slate-950/30 p-4 text-center text-xs text-slate-400">
              ابحث عن A15، Samsung، iPhone… واعرض المواصفات والمزايا والأجهزة المشابهة.
            </div>
          ) : null}

          {searchResults ? (
            <div className="mt-4 space-y-3">
              {/* Empty state: no matches */}
              {searchResults.length === 0 ? (
                <div className="rounded-xl border border-dashed border-amber-800/60 bg-amber-950/10 p-4 text-center text-xs text-amber-200">
                  لا توجد معرفة هواتف مطابقة. استورد البيانات من إدارة البيانات (Data Management) بالأسفل.
                </div>
              ) : null}
              {searchResults.map((r) => {
                const s = r.keySpecs;
                return (
                  <div key={r.deviceModelId} className="rounded-xl border border-slate-800 bg-slate-950/40 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-sm font-black text-slate-100">{r.brand} {r.model} {r.family ? <span className="text-slate-400">• {r.family}</span> : null}</div>
                      <div className="flex flex-wrap items-center gap-1">
                        <Badge label="تطابق" value={r.matchType} tone="violet" />
                        <Badge label="ثقة" value={`${Math.round((r.confidenceScore || 0) * 100)}%`} tone="cyan" />
                        {r.releaseYear != null ? <Badge label="سنة" value={String(r.releaseYear)} /> : null}
                        {r.missingData.length ? <Badge label="ناقص" value={String(r.missingData.length)} tone="rose" /> : <Badge value="مكتمل" tone="emerald" />}
                      </div>
                    </div>
                    <div className="mt-1 text-[11px] text-slate-400">{r.explanation}</div>
                    {/* Quick badges (only fields the search bridge already returns) */}
                    <div className="mt-2 flex flex-wrap gap-1">
                      {s?.os ? <Badge label="OS" value={s.os} /> : null}
                      {s?.network ? <Badge label="شبكة" value={s.network} /> : null}
                      {s?.battery ? <Badge label="بطارية" value={s.battery} /> : null}
                      {s?.charging ? <Badge label="شحن" value={s.charging} /> : null}
                      {s?.display ? <Badge label="شاشة" value={s.display} /> : null}
                      {s?.chipset ? <Badge label="معالج" value={s.chipset} /> : null}
                      {s?.nfc != null ? <Badge label="NFC" value={s.nfc ? 'نعم' : 'لا'} tone={s.nfc ? 'emerald' : 'slate'} /> : null}
                      {r.imageReferences?.length ? <Badge label="صور" value={String(r.imageReferences.filter((im) => im.imageUrl).length)} tone="cyan" /> : null}
                      {r.sourceReferences?.length ? <Badge label="مصادر" value={String(r.sourceReferences.length)} /> : null}
                    </div>
                    {r.missingData.length ? <div className="mt-1 text-[11px] text-rose-300">حقول ناقصة: {r.missingData.join('، ')}</div> : null}
                    {/* Reference links (never downloaded) */}
                    {r.imageReferences?.length ? <div className="mt-1 text-[11px] text-cyan-300">صور: {r.imageReferences.filter((im) => im.imageUrl).map((im, i) => <a key={i} href={im.imageUrl as string} target="_blank" rel="noreferrer" className="ms-2 underline">رابط{i + 1}</a>)}</div> : null}
                    {r.sourceReferences?.length ? <div className="mt-1 text-[11px] text-slate-400">مصادر: {r.sourceReferences.map((sr, i) => sr.sourceUrl ? <a key={i} href={sr.sourceUrl} target="_blank" rel="noreferrer" className="ms-2 underline">{sr.sourceName}</a> : <span key={i} className="ms-2">{sr.sourceName}</span>)}</div> : null}
                    {/* Copyable identifier chips */}
                    <div className="mt-2 flex flex-wrap items-center gap-1">
                      <CopyChip label="profileId" value={r.mobileProfileId} onCopied={copied} />
                      <CopyChip label="modelId" value={r.deviceModelId} onCopied={copied} />
                    </div>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <button type="button" onClick={() => profileMutation.mutate(r.deviceModelId)} disabled={searchBusy} className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1 text-xs text-slate-200 hover:bg-slate-800 disabled:opacity-50">عرض الملف</button>
                      <button type="button" onClick={() => similarMutation.mutate({ deviceModelId: r.deviceModelId, label: `${r.brand} ${r.model}` })} disabled={searchBusy} className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1 text-xs text-slate-200 hover:bg-slate-800 disabled:opacity-50">أجهزة مشابهة</button>
                      <button type="button" onClick={() => useResultForLink(r.mobileProfileId)} disabled={!r.mobileProfileId} className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1 text-xs text-slate-200 hover:bg-slate-800 disabled:opacity-40">استخدم للربط</button>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : null}

          {profile ? (() => {
            const sp = profile.specs as Record<string, unknown>;
            const nfcText = sp.nfc == null ? '' : sp.nfc ? 'نعم' : 'لا';
            return (
              <div className="mt-4 space-y-3">
                {/* A. Header card */}
                <div data-section="header" className="rounded-xl border border-cyan-800 bg-cyan-950/20 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-sm font-black text-cyan-100">{profile.brand} {profile.model} {profile.family ? <span className="text-slate-400">• {profile.family}</span> : null}</div>
                    <div className="flex flex-wrap items-center gap-1">
                      {profile.releaseYear != null ? <Badge label="سنة" value={String(profile.releaseYear)} /> : null}
                      <Badge label="ثقة" value={`${Math.round((profile.confidenceScore || 0) * 100)}%`} tone="cyan" />
                      {profile.deviceType ? <Badge label="نوع" value={profile.deviceType} tone="violet" /> : null}
                      <Badge label="منتجات" value={String(profile.linkedProductsCount)} tone={profile.linkedProductsCount ? 'emerald' : 'slate'} />
                    </div>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-1">
                    <CopyChip label="profileId" value={profile.mobileProfileId} onCopied={copied} />
                    <CopyChip label="modelId" value={profile.deviceModelId} onCopied={copied} />
                    <button type="button" onClick={() => useResultForLink(profile.mobileProfileId)} disabled={!profile.mobileProfileId} className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1 text-[11px] text-slate-200 hover:bg-slate-800 disabled:opacity-40">استخدم للربط</button>
                  </div>
                  <div className="mt-2 text-[10px] text-slate-500">ملف معرفة فقط — لا يُنشئ منتجات ولا يغيّر مخزونًا أو أسعارًا. (Knowledge profile only — does not create products or change stock/prices.)</div>
                </div>

                {/* B. Overview */}
                <div data-section="overview" className="rounded-xl border border-slate-800 bg-slate-900/40 p-3">
                  <div className="text-[11px] font-black text-slate-100">نظرة عامة (Overview)</div>
                  <div className="mt-1 text-[11px] text-emerald-300">مناسب لـ (Best for): {profile.useCases.length ? profile.useCases.join('، ') : 'لم تُسجّل استخدامات بعد.'}</div>
                  <div className="mt-1 text-[11px] text-slate-200">أبرز المزايا (Top strengths): {profile.strengths.length ? profile.strengths.slice(0, 3).join('، ') : 'لم تُسجّل بعد.'}</div>
                  <div className="mt-1 text-[11px] text-amber-300">انتبه إلى (Watch-outs): {profile.weaknesses.length ? profile.weaknesses.slice(0, 3).join('، ') : 'لا شيء مسجّل.'}</div>
                </div>

                {/* C. Grouped key specs */}
                <div data-section="specs">
                  <div className="text-[11px] font-black text-slate-100">المواصفات (Specs)</div>
                  <div className="mt-2 grid gap-2 md:grid-cols-2 lg:grid-cols-3">
                    <SpecCard title="الأداء (Performance)" rows={[['المعالج', sv(sp.chipset)], ['CPU', sv(sp.cpu)], ['GPU', sv(sp.gpu)], ['RAM', sv(sp.ramOptions)], ['التخزين', sv(sp.storageOptions)]]} />
                    <SpecCard title="الشاشة (Display)" rows={[['الشاشة', sv(sp.display)]]} />
                    <SpecCard title="البطارية والشحن (Battery)" rows={[['البطارية', sv(sp.battery)], ['الشحن', sv(sp.charging)]]} />
                    <SpecCard title="الكاميرات (Cameras)" rows={[['الخلفية', sv(sp.rearCamera)], ['الأمامية', sv(sp.frontCamera)]]} />
                    <SpecCard title="الاتصال (Connectivity)" rows={[['الشبكة', sv(sp.network)], ['SIM', sv(sp.sim)], ['NFC', nfcText]]} />
                    <SpecCard title="البنية والأمان (Build/Security)" rows={[['البصمة', sv(sp.fingerprint)], ['مقاومة الماء', sv(sp.waterResistance)], ['الألوان', profile.colors.join('، ')]]} />
                  </div>
                </div>

                {/* D. Selling points */}
                <div data-section="selling" className="rounded-xl border border-slate-800 bg-slate-900/40 p-3">
                  <div className="text-[11px] font-black text-slate-100">نقاط البيع (Selling Points)</div>
                  {profile.strengths.length ? <ul className="mt-1 space-y-0.5 text-[11px] text-emerald-300">{profile.strengths.map((s, i) => <li key={i}>✓ {s}</li>)}</ul> : <div className="mt-1 text-[11px] text-slate-600">لا توجد مزايا مسجّلة.</div>}
                  {profile.weaknesses.length ? <ul className="mt-1 space-y-0.5 text-[11px] text-amber-300">{profile.weaknesses.map((w, i) => <li key={i}>⚠ {w}</li>)}</ul> : null}
                  {profile.useCases.length ? <div className="mt-2 flex flex-wrap gap-1">{profile.useCases.map((u, i) => <Badge key={i} value={u} tone="violet" />)}</div> : null}
                </div>

                {/* E. Variants */}
                <div data-section="variants" className="rounded-xl border border-slate-800 bg-slate-900/40 p-3">
                  <div className="text-[11px] font-black text-slate-100">المتغيرات (Variants)</div>
                  {profile.variants.length ? <div className="mt-1 text-[11px] text-slate-300">{profile.variants.map((v) => v.name).join('، ')}</div> : <div className="mt-1 text-[11px] text-slate-600">لا توجد متغيرات مسجلة بعد. (No variants recorded yet.)</div>}
                </div>

                {/* F. Sources + image references (links only, never downloaded) */}
                <div data-section="sources" className="rounded-xl border border-slate-800 bg-slate-900/40 p-3">
                  <div className="text-[11px] font-black text-slate-100">المصادر والمراجع (Sources)</div>
                  {profile.sourceReferences.length ? (
                    <div className="mt-1 text-[11px] text-slate-300">مصادر: {profile.sourceReferences.map((s, i) => s.sourceUrl ? <a key={i} href={s.sourceUrl} target="_blank" rel="noreferrer" className="ms-2 underline">{s.sourceName}</a> : <span key={i} className="ms-2">{s.sourceName}</span>)}</div>
                  ) : <div className="mt-1 text-[11px] text-slate-600">لا توجد مصادر مسجّلة.</div>}
                  {profile.imageReferences.filter((im) => im.imageUrl).length ? (
                    <div className="mt-1 text-[11px] text-cyan-300">صور (روابط فقط): {profile.imageReferences.filter((im) => im.imageUrl).map((im, i) => <a key={i} href={im.imageUrl as string} target="_blank" rel="noreferrer" className="ms-2 underline">رابط{i + 1}</a>)}</div>
                  ) : <div className="mt-1 text-[11px] text-slate-600">لا توجد روابط صور.</div>}
                </div>

                {/* F2. MKI-8F5: read-only compatible accessories & parts (from Compatibility Studio via the bridge) */}
                <div data-section="compat-accessories" className="rounded-xl border border-slate-800 bg-slate-900/40 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-[11px] font-black text-slate-100">Compatible Accessories &amp; Parts — الإكسسوارات وقطع الغيار المتوافقة</div>
                    <div className="flex items-center gap-2">
                      <button type="button" onClick={() => { if (profile.mobileProfileId) compatMutation.mutate(profile.mobileProfileId); }} disabled={!profile.mobileProfileId || compatMutation.isPending}
                        className="rounded-lg border border-cyan-700 bg-cyan-900/30 px-3 py-1 text-[11px] font-bold text-cyan-100 hover:bg-cyan-900/50 disabled:opacity-50">
                        {compatMutation.isPending ? '…' : 'Load compatible accessories / تحميل الإكسسوارات المتوافقة'}
                      </button>
                      <a href="#/compatibility-studio" className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1 text-[11px] text-slate-200 hover:bg-slate-800">Open Compatibility Studio</a>
                    </div>
                  </div>
                  <div className="mt-1 text-[10px] text-slate-500">قراءة فقط من Compatibility Studio — لا يضيف للفاتورة ولا يغيّر مخزونًا أو سعرًا. (Read-only; never adds to invoice or changes stock/price.)</div>
                  {compat ? (
                    compat.items.length === 0 ? (
                      <div className="mt-2 rounded-lg border border-dashed border-amber-800/60 bg-amber-950/10 p-3 text-center text-[11px] text-amber-200">
                        No governed compatibility data yet. Use Compatibility Studio to add approved rules.
                      </div>
                    ) : (
                      <div className="mt-2 space-y-3">
                        {([
                          ['recommended', 'موصى به (Recommended)'],
                          ['exactFit', 'مطابق تمامًا (Exact-fit)'],
                          ['sharedFit', 'توافق مشترك (Shared-fit)'],
                          ['repairParts', 'قطع غيار (Repair parts)'],
                          ['riskyVerify', 'تحقق من التركيب (Risky / verify)'],
                          ['other', 'أخرى (Other)'],
                        ] as const).map(([key, label]) => {
                          const rows = compat.groups[key] ?? [];
                          if (!rows.length) return null;
                          return (
                            <div key={key}>
                              <div className="text-[11px] font-black text-slate-200">{label} · {rows.length}</div>
                              <div className="mt-1 grid gap-2 md:grid-cols-2">
                                {rows.map((it, i) => (
                                  <div key={`${it.productId}-${i}`} className="rounded-lg border border-slate-800 bg-slate-950/40 p-2">
                                    <div className="text-[12px] font-black text-slate-100">{it.productName}{it.productBrand ? <span className="text-slate-400"> • {it.productBrand}</span> : null}</div>
                                    <div className="mt-1 flex flex-wrap gap-1">
                                      <Badge label="نوع" value={it.compatibilityType} tone="violet" />
                                      <Badge label="علاقة" value={it.relationType} />
                                      {it.fitPrecision ? <Badge label="دقة" value={it.fitPrecision} tone="cyan" /> : null}
                                      <Badge label="مخاطرة" value={it.riskLabel} tone={it.riskLabel === 'exact' ? 'emerald' : it.riskLabel === 'shared' ? 'cyan' : 'amber'} />
                                      {it.confidenceScore != null ? <Badge label="ثقة" value={`${Math.round((it.confidenceScore || 0) * 100)}%`} /> : null}
                                      {it.approvalState ? <Badge label="اعتماد" value={it.approvalState} tone="emerald" /> : null}
                                    </div>
                                    <div className="mt-1 text-[10px] text-slate-400">{it.compatibilityProfileName}{it.reason ? ` • ${it.reason}` : ''}{it.notes ? ` • ${it.notes}` : ''}{it.source ? ` • ${it.source}` : ''}</div>
                                    {(it.riskLabel === 'soft' || it.riskLabel === 'risky' || it.riskLabel === 'unknown') ? <div className="mt-1 text-[10px] text-amber-300">⚠ Verify fit before sale / تحقق من التركيب قبل البيع</div> : null}
                                    {it.isVariantSpecific ? <div className="mt-0.5 text-[10px] text-slate-400">Variant-specific fit{it.deviceVariantId ? ` (${it.deviceVariantId})` : ''}</div> : null}
                                    <div className="mt-1"><CopyChip label="productId" value={it.productId} onCopied={copied} /></div>
                                  </div>
                                ))}
                              </div>
                            </div>
                          );
                        })}
                        {compat.warnings.length ? <div className="text-[10px] text-slate-500">{compat.warnings.join(' • ')}</div> : null}
                      </div>
                    )
                  ) : null}
                </div>

                {/* F2. MKI-9G: read-only Accessory Intelligence (click-gated; never auto-loads) */}
                <div data-section="accessory-intelligence" className="rounded-xl border border-slate-800 bg-slate-900/40 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-[11px] font-black text-slate-100">Accessory Intelligence — ذكاء الإكسسوارات</div>
                      <div className="mt-0.5 text-[10px] text-slate-500">يعرض الإكسسوارات المتوافقة، المرشحة، الناقصة، والبيانات غير المعروفة بدون أي تنفيذ تلقائي.</div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button type="button" onClick={() => { if (profile.mobileProfileId) accessoryMutation.mutate(profile.mobileProfileId); }} disabled={!profile.mobileProfileId || accessoryMutation.isPending}
                        className="rounded-lg border border-cyan-700 bg-cyan-900/30 px-3 py-1 text-[11px] font-bold text-cyan-100 hover:bg-cyan-900/50 disabled:opacity-50">
                        {accessoryMutation.isPending ? '…' : 'Load accessory intelligence / تحميل ذكاء الإكسسوارات'}
                      </button>
                      <a href="#/compatibility-studio" className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1 text-[11px] text-slate-200 hover:bg-slate-800">Open Compatibility Studio</a>
                    </div>
                  </div>
                  <div className="mt-1 text-[10px] text-slate-500">قراءة فقط — لا اعتماد توافق، ولا إنشاء منتجات، ولا يضيف للفاتورة، ولا يعدّل مخزونًا أو سعرًا. المرشحات ليست اعتماد توافق نهائي.</div>

                  {accessoryMutation.isError ? (
                    <div className="mt-2 rounded-lg border border-rose-800/60 bg-rose-950/20 p-2 text-[11px] text-rose-200">{(accessoryMutation.error as Error)?.message}</div>
                  ) : null}

                  {accessoryMatches ? (
                    accessoryMatches.items.length === 0 ? (
                      <div className="mt-2 rounded-lg border border-dashed border-slate-700 bg-slate-950/40 p-3 text-center text-[11px] text-slate-300">
                        لا توجد بيانات ذكاء إكسسوارات محفوظة لهذا الجهاز حتى الآن.
                      </div>
                    ) : (
                      <div className="mt-2 space-y-3">
                        {accessorySummary ? (
                          <div className="flex flex-wrap gap-1">
                            <Badge label="معتمد" value={String(accessorySummary.governedCompatibleCount)} tone="emerald" />
                            <Badge label="مرشح" value={String(accessorySummary.candidateCount)} tone="amber" />
                            <Badge label="عام" value={String(accessorySummary.universalCandidateCount)} tone="amber" />
                            <Badge label="ناقص" value={String(accessorySummary.missingRequiredCount)} tone="violet" />
                            <Badge label="تعارض" value={String(accessorySummary.conflictCount)} tone="rose" />
                            <Badge label="غير معروف" value={String(accessorySummary.unknownCount)} tone="slate" />
                          </div>
                        ) : null}

                        {accessoryMatches.groups.governedCompatibleProducts.length ? (
                          <div className="text-[10px] text-emerald-300">النتائج المعتمدة تأتي من Compatibility Studio.</div>
                        ) : null}
                        {(accessoryMatches.groups.candidateCatalogProducts.length || accessoryMatches.groups.universalCandidates.length) ? (
                          <div className="rounded-lg border border-amber-800/60 bg-amber-950/10 p-2 text-[10px] text-amber-200">⚠ هذه مرشحات فقط وليست اعتماد توافق نهائي. راجع Compatibility Studio قبل البيع.</div>
                        ) : null}
                        {accessoryMatches.groups.unknownRequirements.length ? (
                          <div className="text-[10px] text-slate-400">هذه البيانات تحتاج مصدر أو مراجعة فنية.</div>
                        ) : null}

                        {ACCESSORY_GROUPS.map(([key, labelAr, labelEn]) => {
                          const rows = accessoryMatches.groups[key] ?? [];
                          if (!rows.length) return null;
                          return (
                            <div key={key}>
                              <div className="text-[11px] font-black text-slate-200">{labelAr} <span className="text-slate-500">({labelEn})</span> · {rows.length}</div>
                              <div className="mt-1 grid gap-2 md:grid-cols-2">
                                {rows.map((it, i) => {
                                  const itemKey = `${key}-${i}`;
                                  const explain = accessoryExplain[itemKey];
                                  return (
                                    <div key={itemKey} className="rounded-lg border border-slate-800 bg-slate-950/40 p-2">
                                      <div className="flex flex-wrap items-center gap-1">
                                        <Badge value={ACCESSORY_STATUS_AR[it.matchStatus]} tone={ACCESSORY_STATUS_TONE[it.matchStatus]} />
                                        {it.accessoryType ? <Badge label="نوع" value={it.accessoryType} tone="violet" /> : null}
                                        {it.confidenceScore != null ? <Badge label="ثقة" value={`${Math.round((it.confidenceScore || 0) * 100)}%`} /> : null}
                                      </div>
                                      {it.productName ? <div className="mt-1 text-[12px] font-black text-slate-100">{it.productName}</div> : null}
                                      <div className="mt-1 text-[11px] text-slate-300">{it.reasonAr}</div>
                                      {it.reasonEn ? <div className="mt-0.5 text-[10px] text-slate-500">{it.reasonEn}</div> : null}
                                      <div className="mt-1 text-[10px] text-slate-500">المصادر: {it.sourceRefs.length ? it.sourceRefs.slice(0, 3).join('، ') : '—'}</div>
                                      <div className="mt-1 flex flex-wrap items-center gap-1">
                                        <Badge label="إجراء آمن" value={ACCESSORY_NEXT_ACTION_AR[it.nextSafeAction]} tone="cyan" />
                                        {it.productId ? <CopyChip label="productId" value={it.productId} onCopied={copied} /> : null}
                                        {it.requirementId ? <CopyChip label="requirementId" value={it.requirementId} onCopied={copied} /> : null}
                                        <button type="button" disabled={accessoryExplainMutation.isPending}
                                          onClick={() => { if (profile.mobileProfileId) accessoryExplainMutation.mutate({ key: itemKey, mobileDeviceProfileId: profile.mobileProfileId, productId: it.productId, requirementId: it.requirementId, factId: it.factId }); }}
                                          className="rounded-md border border-slate-700 bg-slate-900 px-2 py-0.5 text-[10px] text-slate-200 hover:bg-slate-800 disabled:opacity-50">Explain / اشرح</button>
                                      </div>
                                      {explain ? (
                                        <div className="mt-1 rounded-md border border-slate-800 bg-slate-900/60 p-2 text-[10px] text-slate-300">
                                          <div>{explain.explanationAr}</div>
                                          {explain.explanationEn ? <div className="mt-0.5 text-slate-500">{explain.explanationEn}</div> : null}
                                          <div className="mt-1 flex flex-wrap gap-1">
                                            <Badge label="مصدر Compatibility Studio" value={explain.governedByCompatibilityStudio ? 'نعم' : 'لا'} tone={explain.governedByCompatibilityStudio ? 'emerald' : 'slate'} />
                                            <Badge label="يحتاج مراجعة" value={explain.requiresReview ? 'نعم' : 'لا'} tone={explain.requiresReview ? 'amber' : 'slate'} />
                                            <Badge label="إجراء آمن" value={ACCESSORY_NEXT_ACTION_AR[explain.nextSafeAction]} tone="cyan" />
                                          </div>
                                        </div>
                                      ) : null}
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          );
                        })}
                        {accessoryMatches.warnings.length ? <div className="text-[10px] text-slate-500">{accessoryMatches.warnings.join(' • ')}</div> : null}
                      </div>
                    )
                  ) : null}
                </div>

                {/* G. Raw IDs / metadata */}
                <div data-section="metadata" className="rounded-xl border border-slate-800 bg-slate-900/40 p-3">
                  <div className="text-[11px] font-black text-slate-100">المعرّفات (Metadata)</div>
                  <div className="mt-1 text-[11px] text-slate-300">الأسماء البديلة: {profile.aliases.join('، ') || '—'}</div>
                  <div className="mt-1 flex flex-wrap items-center gap-1">
                    <CopyChip label="profileId" value={profile.mobileProfileId} onCopied={copied} />
                    <CopyChip label="modelId" value={profile.deviceModelId} onCopied={copied} />
                  </div>
                  <div className="mt-1 text-[11px] text-slate-400">منتجات مرتبطة في المتجر: {profile.linkedProductsCount}</div>
                </div>
              </div>
            );
          })() : null}

          {similar ? (
            <div data-section="similar" className="mt-4 rounded-xl border border-violet-800 bg-violet-950/20 p-3">
              <div className="text-sm font-black text-violet-100">Similar Devices — أجهزة مشابهة لـ {similar.forModel}</div>
              <div className="mt-1 text-[10px] text-slate-400">اقتراحات للقراءة فقط مبنية على بيانات المعرفة الحالية. (Read-only suggestions based on existing knowledge data.)</div>
              {!profile ? <div className="mt-1 text-[10px] text-amber-300">للمقارنة: افتح ملف جهاز أساسي عبر «عرض الملف» أولًا. (Open a base profile via View Profile to compare.)</div> : null}
              {similar.results.length === 0 ? <div className="mt-2 text-[11px] text-slate-500">لا توجد أجهزة مشابهة.</div> : null}
              <div className="mt-2 grid gap-2 md:grid-cols-2">
                {similar.results.map((sr) => (
                  <div key={sr.deviceModelId} className="rounded-lg border border-slate-800 bg-slate-950/40 p-2">
                    <div className="flex flex-wrap items-center justify-between gap-1">
                      <span className="text-[12px] font-black text-slate-100">{sr.brand} {sr.model} {sr.family ? <span className="text-slate-400">• {sr.family}</span> : null}</span>
                      <Badge label="سبب" value={sr.reason} tone="violet" />
                    </div>
                    <div className="mt-1 text-[10px] text-slate-400">لماذا مشابه: {sr.reason}</div>
                    <div className="mt-0.5 text-[10px] text-slate-300">{REASON_HINT[sr.reason] ?? 'بديل من المعرفة المتاحة. (Alternative from available knowledge.)'}</div>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <button type="button" onClick={() => profileMutation.mutate(sr.deviceModelId)} disabled={searchBusy} className="rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-200 hover:bg-slate-800 disabled:opacity-50">عرض الملف</button>
                      <button type="button" onClick={() => compareMutation.mutate(sr.deviceModelId)} disabled={searchBusy || !profile} className="rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-200 hover:bg-slate-800 disabled:opacity-40">مقارنة</button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {/* MKI-8D: side-by-side compare panel — base = loaded profile, target = compare fetch */}
          {profile && compareTarget ? (() => {
            const b = profile; const t = compareTarget;
            const bs = b.specs as Record<string, unknown>; const ts = t.specs as Record<string, unknown>;
            const nfc = (v: unknown): string => v == null ? '' : v ? 'نعم' : 'لا';
            const rows: Array<{ label: string; bv: string; tv: string }> = [
              { label: 'الموديل', bv: `${b.brand} ${b.model}`, tv: `${t.brand} ${t.model}` },
              { label: 'سنة الإصدار', bv: String(b.releaseYear ?? ''), tv: String(t.releaseYear ?? '') },
              { label: 'المعالج', bv: sv(bs.chipset), tv: sv(ts.chipset) },
              { label: 'الشاشة', bv: sv(bs.display), tv: sv(ts.display) },
              { label: 'البطارية', bv: sv(bs.battery), tv: sv(ts.battery) },
              { label: 'الشحن', bv: sv(bs.charging), tv: sv(ts.charging) },
              { label: 'الكاميرا الخلفية', bv: sv(bs.rearCamera), tv: sv(ts.rearCamera) },
              { label: 'الكاميرا الأمامية', bv: sv(bs.frontCamera), tv: sv(ts.frontCamera) },
              { label: 'الشبكة', bv: sv(bs.network), tv: sv(ts.network) },
              { label: 'NFC', bv: nfc(bs.nfc), tv: nfc(ts.nfc) },
              { label: 'مقاومة الماء', bv: sv(bs.waterResistance), tv: sv(ts.waterResistance) },
              { label: 'عدد المزايا', bv: String(b.strengths.length), tv: String(t.strengths.length) },
              { label: 'عدد العيوب', bv: String(b.weaknesses.length), tv: String(t.weaknesses.length) },
              { label: 'الاستخدامات', bv: b.useCases.join('، '), tv: t.useCases.join('، ') },
            ];
            const notes = betterIf(b, t);
            const markLabel: Record<string, string> = { same: '= متطابق', different: '≠ مختلف', missing: '— ناقص' };
            const markTone: Record<string, string> = { same: 'text-emerald-300', different: 'text-amber-300', missing: 'text-slate-500' };
            return (
              <div data-section="compare" className="mt-4 rounded-xl border border-cyan-800 bg-cyan-950/10 p-3">
                <div className="text-sm font-black text-cyan-100">مقارنة جنبًا إلى جنب (Compare)</div>
                <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-400">
                  <span>مقارنة للقراءة فقط بين ملفين معروفين. (Read-only comparison of two known profiles.)</span>
                  <button type="button" onClick={() => setCompareTarget(null)} className="rounded border border-slate-700 px-2 py-0.5 text-slate-300 hover:bg-slate-800">إغلاق المقارنة</button>
                </div>
                <div className="mt-2 overflow-x-auto">
                  <table className="w-full text-right text-[11px] text-slate-200">
                    <thead className="text-slate-400">
                      <tr><th className="px-2 py-1 font-bold">الحقل</th><th className="px-2 py-1 font-bold">{b.brand} {b.model} (الأساس)</th><th className="px-2 py-1 font-bold">{t.brand} {t.model} (المقارَن)</th><th className="px-2 py-1 font-bold">الفرق</th></tr>
                    </thead>
                    <tbody>
                      {rows.map((r) => { const mk = diffMark(r.bv, r.tv); return (
                        <tr key={r.label} className="border-t border-slate-800">
                          <td className="px-2 py-1 text-slate-400">{r.label}</td>
                          <td className="px-2 py-1">{r.bv || '—'}</td>
                          <td className="px-2 py-1">{r.tv || '—'}</td>
                          <td className={`px-2 py-1 ${markTone[mk]}`}>{markLabel[mk]}</td>
                        </tr>
                      ); })}
                    </tbody>
                  </table>
                </div>
                <div className="mt-2 text-[11px]">
                  <span className="font-black text-slate-200">قد يكون أفضل إذا (Better if…): </span>
                  {notes.length ? <ul className="mt-1 space-y-0.5 text-emerald-300">{notes.map((n, i) => <li key={i}>• {n}</li>)}</ul>
                    : <span className="text-slate-400">راجع الفروقات قبل التوصية. (Review differences before recommending.)</span>}
                </div>
              </div>
            );
          })() : null}
        </section>

        {/* MKI-8B: Data Management (importer) — collapsed by default */}
        <section className="rounded-2xl border border-slate-800 bg-slate-900/40 p-4">
          <button type="button" onClick={() => setDataMgmtOpen((v) => !v)} className="flex w-full items-center justify-between text-start">
            <span className="text-sm font-black text-slate-100">إدارة البيانات — الاستيراد (Data Management)</span>
            <span className="text-xs text-slate-400">{dataMgmtOpen ? '▲ إخفاء' : '▼ عرض'}</span>
          </button>
          {dataMgmtOpen ? (
            <div className="mt-4 space-y-4">
              <AlertPanel tone="warning">
                هذه الأداة تستورد معرفة الهواتف فقط. لا تُنشئ منتجات ولا مخزونًا ولا أسعارًا ولا مبيعات ولا مشتريات ولا رسائل واتساب.
              </AlertPanel>

              {/* 1. Import input */}
              <section className="rounded-2xl border border-slate-800 bg-slate-900/50 p-4">
                <h3 className="text-sm font-black text-slate-100">1) إدخال البيانات</h3>
                <div className="mt-3 grid gap-3 md:grid-cols-3">
                  <label className="text-xs text-slate-300">اسم المصدر
                    <input value={sourceName} onChange={(e) => setSourceName(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950/70 px-3 py-2 text-sm text-slate-100" />
                  </label>
                  <label className="text-xs text-slate-300">رابط المصدر (اختياري)
                    <input value={sourceUrl} onChange={(e) => setSourceUrl(e.target.value)} placeholder="https://…" className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950/70 px-3 py-2 text-sm text-slate-100" />
                  </label>
                  <label className="text-xs text-slate-300">نوع المصدر
                    <select value={sourceType} onChange={(e) => setSourceType(e.target.value as SourceType)} className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950/70 px-3 py-2 text-sm text-slate-100">
                      <option value="json">JSON</option>
                      <option value="csv">CSV</option>
                      <option value="manual">manual</option>
                      <option value="website">website</option>
                      <option value="official">official</option>
                    </select>
                  </label>
                </div>
                <textarea value={text} onChange={(e) => setText(e.target.value)} rows={8} placeholder='[{"brand":"Samsung","model":"Galaxy A15","os":"Android 14","chipset":"Helio G99","ram":"4/6/8","storage":"128/256","battery":"5000mAh","charging":"25W"}]'
                  className="mt-3 w-full rounded-xl border border-slate-700 bg-slate-950/70 px-3 py-2 font-mono text-xs text-slate-100" />
                <div className="mt-3 flex flex-wrap gap-2">
                  <button type="button" onClick={() => analyzeMutation.mutate()} disabled={busy || !text.trim()}
                    className="rounded-xl bg-cyan-600 px-4 py-2 text-sm font-black text-white hover:bg-cyan-500 disabled:opacity-50">
                    {analyzeMutation.isPending ? 'جارٍ المعاينة…' : 'تحليل ومعاينة'}
                  </button>
                  <button type="button" onClick={() => { setText(''); setSession(null); setApproved(null); setStatus(null); }} disabled={busy}
                    className="rounded-xl border border-slate-700 bg-slate-900 px-4 py-2 text-sm text-slate-200 hover:bg-slate-800 disabled:opacity-50">
                    مسح المسودة
                  </button>
                </div>
              </section>

              {/* 2 & 3. Preview summary + table */}
              {session ? (
                <section className="rounded-2xl border border-slate-800 bg-slate-900/50 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <h3 className="text-sm font-black text-slate-100">2) معاينة ({session.summary.total} جهاز)</h3>
                    <div className="text-xs text-slate-300">جديد: {session.summary.newDevices} • مكرر: {session.summary.duplicates} • ناقص الحقول: {session.summary.withMissingFields} • متوسط الثقة: {avgConfidence}%</div>
                  </div>
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full text-right text-xs text-slate-200">
                      <thead className="text-slate-400">
                        <tr>{['العلامة', 'الموديل', 'السنة', 'المعالج', 'البطارية', 'الشحن', 'الكاميرا', 'الألوان', 'الثقة', 'الحالة', 'حقول ناقصة', 'المصدر'].map((h) => <th key={h} className="px-2 py-1 font-bold">{h}</th>)}</tr>
                      </thead>
                      <tbody>
                        {session.rows.map((r, i) => (
                          <tr key={i} className="border-t border-slate-800">
                            <td className="px-2 py-1">{r.device.brand}</td>
                            <td className="px-2 py-1">{r.device.model}</td>
                            <td className="px-2 py-1">{r.device.releaseYear ?? '—'}</td>
                            <td className="px-2 py-1">{r.device.chipset ?? '—'}</td>
                            <td className="px-2 py-1">{r.device.battery.capacity ?? '—'}</td>
                            <td className="px-2 py-1">{r.device.battery.chargingWatts ?? '—'}</td>
                            <td className="px-2 py-1">{r.device.cameras.rearSummary ?? '—'}</td>
                            <td className="px-2 py-1">{r.device.colors.join('، ') || '—'}</td>
                            <td className="px-2 py-1">{Math.round((r.device.confidenceScore || 0) * 100)}%</td>
                            <td className="px-2 py-1">{r.duplicateOf ? <span className="text-amber-300">مكرر</span> : <span className="text-emerald-300">جديد</span>}</td>
                            <td className="px-2 py-1 text-rose-300">{r.missingFields.join('، ') || '—'}</td>
                            <td className="px-2 py-1">{r.device.sources[0]?.sourceName ?? '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* 5. Image references (link only, never downloaded) */}
                  <div className="mt-4">
                    <h4 className="text-xs font-black text-slate-200">مراجع الصور (روابط فقط — لا يتم تنزيلها)</h4>
                    <ul className="mt-2 space-y-1">
                      {session.rows.flatMap((r) => r.device.images).filter((im) => im.imageUrl).map((im, i) => (
                        <li key={i} className="text-xs text-cyan-300">
                          <a href={im.imageUrl as string} target="_blank" rel="noreferrer" className="underline">{im.imageUrl}</a>
                          <span className="ms-2 text-slate-500">[{im.licenseStatus}]</span>
                        </li>
                      ))}
                      {session.rows.every((r) => !r.device.images.some((im) => im.imageUrl)) ? <li className="text-xs text-slate-500">لا توجد روابط صور.</li> : null}
                    </ul>
                  </div>

                  {/* 6. Actions */}
                  <div className="mt-4 flex flex-wrap gap-2">
                    <button type="button" onClick={() => approveMutation.mutate()} disabled={busy || !session.sessionId}
                      className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-black text-white hover:bg-emerald-500 disabled:opacity-50">
                      {approveMutation.isPending ? 'جارٍ الاعتماد…' : 'اعتماد الاستيراد'}
                    </button>
                    <button type="button" onClick={() => rejectMutation.mutate()} disabled={busy}
                      className="rounded-xl border border-rose-700 bg-rose-900/30 px-4 py-2 text-sm font-bold text-rose-100 hover:bg-rose-900/50 disabled:opacity-50">
                      إلغاء الجلسة
                    </button>
                  </div>
                </section>
              ) : null}

              {approved ? (
                <AlertPanel tone="success">تم الاعتماد: {approved.created} ملف معرفة جديد، {approved.reusedModels} موديل مُعاد استخدامه، {approved.sourceCount} مصدر، {approved.imageReferenceCount} مرجع صورة. لم يتم إنشاء أي منتج أو مخزون أو سعر.</AlertPanel>
              ) : null}
            </div>
          ) : null}
        </section>

        {/* MKI-8B: Manual Link Tools (product ↔ profile linking) — collapsed by default */}
        <section className="rounded-2xl border border-slate-800 bg-slate-900/40 p-4">
          <button type="button" onClick={() => setLinkToolsOpen((v) => !v)} className="flex w-full items-center justify-between text-start">
            <span className="text-sm font-black text-slate-100">أدوات الربط اليدوي (Manual Link Tools)</span>
            <span className="text-xs text-slate-400">{linkToolsOpen ? '▲ إخفاء' : '▼ عرض'}</span>
          </button>
          {linkToolsOpen ? (
            <div className="mt-4">
              <AlertPanel tone="warning">ربط معرفة يدوي فقط. لا يُنشئ منتجات ولا يغيّر مخزونًا ولا أسعارًا ولا يُنشئ مبيعات أو مشتريات أو مدفوعات أو رسائل واتساب.</AlertPanel>
              <div className="mt-3 grid gap-3 md:grid-cols-4">
                <label className="text-xs text-slate-300 md:col-span-2">معرّف المنتج (productId)
                  <input value={linkProductId} onChange={(e) => setLinkProductId(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950/70 px-3 py-2 text-sm text-slate-100" />
                </label>
                <label className="text-xs text-slate-300 md:col-span-2">معرّف ملف الهاتف (mobileProfileId)
                  <div className="mt-1 flex gap-2">
                    <input value={linkProfileId} onChange={(e) => setLinkProfileId(e.target.value)} className="w-full rounded-xl border border-slate-700 bg-slate-950/70 px-3 py-2 text-sm text-slate-100" />
                    <button type="button" onClick={useSelectedProfile} disabled={!profile?.mobileProfileId} className="whitespace-nowrap rounded-lg border border-slate-700 bg-slate-900 px-2 text-xs text-slate-200 disabled:opacity-40">استخدم المحدد</button>
                  </div>
                </label>
                <label className="text-xs text-slate-300">RAM<input value={linkRam} onChange={(e) => setLinkRam(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950/70 px-3 py-2 text-sm text-slate-100" /></label>
                <label className="text-xs text-slate-300">التخزين<input value={linkStorage} onChange={(e) => setLinkStorage(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950/70 px-3 py-2 text-sm text-slate-100" /></label>
                <label className="text-xs text-slate-300">اللون<input value={linkColor} onChange={(e) => setLinkColor(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950/70 px-3 py-2 text-sm text-slate-100" /></label>
                <label className="text-xs text-slate-300">الحالة
                  <select value={linkCondition} onChange={(e) => setLinkCondition(e.target.value as typeof linkCondition)} className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950/70 px-3 py-2 text-sm text-slate-100">
                    <option value="new">new</option><option value="used">used</option><option value="open_box">open_box</option><option value="refurbished">refurbished</option>
                  </select>
                </label>
                <label className="text-xs text-slate-300">نوع الضمان<input value={linkWarrantyType} onChange={(e) => setLinkWarrantyType(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950/70 px-3 py-2 text-sm text-slate-100" /></label>
                <label className="text-xs text-slate-300">شهور الضمان<input value={linkWarrantyMonths} onChange={(e) => setLinkWarrantyMonths(e.target.value)} inputMode="numeric" className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950/70 px-3 py-2 text-sm text-slate-100" /></label>
                <label className="flex items-end gap-1 text-xs text-slate-300"><input type="checkbox" checked={linkImei} onChange={(e) => setLinkImei(e.target.checked)} /> يتطلب IMEI</label>
                <label className="text-xs text-slate-300 md:col-span-4">ملاحظات<input value={linkNotes} onChange={(e) => setLinkNotes(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950/70 px-3 py-2 text-sm text-slate-100" /></label>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" onClick={() => linkPreviewMutation.mutate()} disabled={linkBusy || !linkProductId.trim() || !linkProfileId.trim()} className="rounded-xl bg-cyan-600 px-4 py-2 text-sm font-black text-white hover:bg-cyan-500 disabled:opacity-50">{linkPreviewMutation.isPending ? '…' : 'معاينة الربط'}</button>
                <button type="button" onClick={() => linkCreateMutation.mutate()} disabled={linkBusy || !linkProductId.trim() || !linkProfileId.trim()} className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-black text-white hover:bg-emerald-500 disabled:opacity-50">{linkCreateMutation.isPending ? '…' : 'إنشاء الربط'}</button>
                <button type="button" onClick={() => linksByProductMutation.mutate()} disabled={linkBusy || !linkProductId.trim()} className="rounded-xl border border-slate-700 bg-slate-900 px-4 py-2 text-sm text-slate-200 hover:bg-slate-800 disabled:opacity-50">روابط المنتج</button>
                <button type="button" onClick={() => linkedProductsMutation.mutate()} disabled={linkBusy || !linkProfileId.trim()} className="rounded-xl border border-slate-700 bg-slate-900 px-4 py-2 text-sm text-slate-200 hover:bg-slate-800 disabled:opacity-50">منتجات الملف</button>
              </div>

              {linkPreview ? (
                <div className={`mt-3 rounded-xl border p-3 text-[11px] ${linkPreview.canCreate ? 'border-emerald-800 bg-emerald-950/20 text-emerald-200' : 'border-amber-800 bg-amber-950/20 text-amber-200'}`}>
                  المعاينة: {linkPreview.reason} — المنتج: {linkPreview.product?.name ?? '—'} • الملف: {linkPreview.profile ? `${linkPreview.profile.brand} ${linkPreview.profile.model}` : '—'} {linkPreview.duplicate ? '• يوجد ربط مطابق مسبقًا' : ''}
                </div>
              ) : null}

              {linksByProduct ? (
                <div className="mt-3">
                  <h4 className="text-xs font-black text-slate-200">روابط هذا المنتج</h4>
                  {linksByProduct.length === 0 ? <div className="text-[11px] text-slate-500">لا توجد روابط.</div> : null}
                  <ul className="mt-1 space-y-1">
                    {linksByProduct.map((l) => (
                      <li key={l.id} className="flex items-center justify-between gap-2 text-[11px] text-slate-200">
                        <span>{l.brand} {l.model} • {l.conditionType} {l.variantStorage ? `• ${l.variantStorage}` : ''} {l.color ? `• ${l.color}` : ''} {l.imeiRequired ? '• IMEI' : ''}</span>
                        <button type="button" onClick={() => linkRemoveMutation.mutate(l.id)} disabled={linkBusy} className="rounded border border-rose-700 px-2 py-0.5 text-rose-200 disabled:opacity-40">حذف</button>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {linkedProducts ? (
                <div className="mt-3">
                  <h4 className="text-xs font-black text-slate-200">منتجات مرتبطة بهذا الملف (قراءة فقط)</h4>
                  {linkedProducts.length === 0 ? <div className="text-[11px] text-slate-500">لا توجد منتجات مرتبطة.</div> : null}
                  <ul className="mt-1 space-y-1">
                    {linkedProducts.map((lp) => <li key={lp.linkId} className="text-[11px] text-slate-200">{lp.product.name} <span className="text-slate-500">({lp.product.sku})</span> • {lp.conditionType}</li>)}
                  </ul>
                </div>
              ) : null}
            </div>
          ) : null}
        </section>
      </div>
    </div>
  );
}

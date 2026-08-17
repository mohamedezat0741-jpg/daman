import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { AlertPanel } from '../../../common/ModuleShell';
import { ProductMediaPreview } from '../../../products/shared';
import type {
  CompatibilityGraphResult,
  CompatibilityGraphWarning,
  CompatibilityProfileType,
  CompatibilityValidationResult,
  ProductCompatibilityRelationType,
  ProductCompatibilitySuggestion
} from '../../../../../shared/types/domain';
import type { Product } from '../../shared';
import { formatMoney } from '../../shared';

type ProductLike = Product & Record<string, unknown>;
type ViewMode = 'grid' | 'list';
type DetailTab = 'overview' | 'marketing' | 'technical' | 'media' | 'compatibility';
type QuickAddState = { product: Product; qty: number } | null;
type ScanMatchResult = { product: Product | null; qty: number; message: string; tone: 'idle' | 'ok' | 'warn' | 'error' };

function normalizeScan(value: unknown) {
  return clean(value).toLowerCase().replace(/\s+/g, '');
}

function parseScanValue(raw: string): { code: string; qty: number } {
  const value = raw.trim();
  if (!value) return { code: '', qty: 1 };
  const qtyFirst = value.match(/^(\d+)\s*[x×*]\s*(.+)$/i);
  if (qtyFirst) return { code: qtyFirst[2].trim(), qty: Math.max(1, Number(qtyFirst[1] || 1)) };
  const qtyLast = value.match(/^(.+?)\s*[x×*]\s*(\d+)$/i);
  if (qtyLast) return { code: qtyLast[1].trim(), qty: Math.max(1, Number(qtyLast[2] || 1)) };
  return { code: value, qty: 1 };
}

function matchScannedProduct(products: Product[], raw: string): ScanMatchResult {
  const parsed = parseScanValue(raw);
  const target = normalizeScan(parsed.code);
  if (!target) return { product: null, qty: 1, tone: 'idle', message: 'Scan Mode جاهز. اسكان الباركود يضيف المنتج فوراً.' };
  const exact = products.find((product) => {
    const row = product as ProductLike;
    return [row.barcode, row.sku, row.id].some((value) => normalizeScan(value) === target);
  });
  if (exact) return { product: exact, qty: Math.min(parsed.qty, Math.max(1, exact.qtyOnHand || parsed.qty)), tone: 'ok', message: `تمت إضافة ${exact.name}` };
  const contains = products.filter((product) => {
    const row = product as ProductLike;
    return [row.barcode, row.sku, row.name].some((value) => normalizeScan(value).includes(target));
  });
  if (contains.length === 1) return { product: contains[0], qty: Math.min(parsed.qty, Math.max(1, contains[0].qtyOnHand || parsed.qty)), tone: 'ok', message: `تمت إضافة ${contains[0].name}` };
  if (contains.length > 1) return { product: null, qty: parsed.qty, tone: 'warn', message: `${contains.length} نتائج. اكتب كود أدق.` };
  return { product: null, qty: parsed.qty, tone: 'error', message: 'لم يتم العثور على منتج بهذا الكود.' };
}

type MediaItem = {
  id?: string;
  assetPath: string;
  mediaKind: 'image' | 'video';
  isPrimary?: boolean;
  caption?: string;
  marketingNote?: string;
  variantType?: string;
  variantValue?: string;
};

type Props = {
  isLoading: boolean;
  isError: boolean;
  errorMessage: string;
  products: Product[];
  cart: Array<{ id: string; qty: number }>;
  mutationPending: boolean;
  searchValue: string;
  onSearchChange: (value: string) => void;
  onClearSearch: () => void;
  searchRef?: RefObject<HTMLInputElement | null>;
  addToCart: (product: Product) => void;
};

function clean(value: unknown): string {
  if (value === undefined || value === null) return '';
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return String(value).trim();
  if (Array.isArray(value)) return value.map(clean).filter(Boolean).join('، ');
  if (typeof value === 'object') {
    const row = value as Record<string, unknown>;
    return clean(row.text ?? row.title ?? row.label ?? row.value ?? row.note ?? row.caption ?? row.marketingNote ?? row.description ?? row.name);
  }
  return '';
}

function uniqueCleanList(values: unknown[], limit = 8) {
  const seen = new Set<string>();
  const result: string[] = [];
  values.flatMap((value) => Array.isArray(value) ? value : [value]).forEach((value) => {
    const text = clean(value);
    if (!text || text === '[object Object]' || seen.has(text)) return;
    seen.add(text);
    result.push(text);
  });
  return result.slice(0, limit);
}

function productCategory(product: ProductLike) {
  const raw = clean(product.categoryName ?? product.category ?? product.groupName ?? product.type);
  if (raw) return raw;
  const text = `${product.name} ${product.sku}`.toLowerCase();
  if (/(perf|عطر|برفان|parfum|spray)/i.test(text)) return 'عطور';
  if (/(head|سماعة|ear|speaker)/i.test(text)) return 'سماعات';
  if (/(charg|شاحن|cable|type-c|usb)/i.test(text)) return 'شواحن';
  if (/(phone|هاتف|android)/i.test(text)) return 'هواتف';
  return 'أخرى';
}

function mediaValue(item: unknown) {
  if (typeof item === 'string') return item;
  if (typeof item === 'object' && item) {
    const row = item as Record<string, unknown>;
    return clean(row.assetPath ?? row.url ?? row.path ?? row.src ?? row.filePath ?? row.imagePath);
  }
  return '';
}

function getProductMedia(product: ProductLike): MediaItem[] {
  const rows: unknown[] = [
    ...(Array.isArray(product.images) ? product.images : []),
    ...(Array.isArray(product.media) ? product.media : []),
    ...(Array.isArray(product.gallery) ? product.gallery : []),
    ...(Array.isArray(product.photos) ? product.photos : []),
    product.imagePath,
    product.imageUrl,
    product.coverImage,
    product.thumbnail,
    product.mainImage,
    product.photo,
  ];

  const seen = new Set<string>();
  const media: MediaItem[] = [];
  rows.forEach((item) => {
    const assetPath = mediaValue(item);
    if (!assetPath || seen.has(assetPath)) return;
    seen.add(assetPath);
    const row = typeof item === 'object' && item ? item as Record<string, unknown> : {};
    const kindRaw = clean(row.mediaKind ?? row.assetKind ?? row.kind).toLowerCase();
    const isVideo = kindRaw === 'video' || /\.(mp4|webm|mov)$/i.test(assetPath);
    media.push({
      id: clean(row.id) || assetPath,
      assetPath,
      mediaKind: isVideo ? 'video' : 'image',
      isPrimary: Boolean(row.isPrimary),
      caption: clean(row.caption),
      marketingNote: clean(row.marketingNote),
      variantType: clean(row.variantType),
      variantValue: clean(row.variantValue),
    });
  });
  return media.sort((a, b) => Number(Boolean(b.isPrimary)) - Number(Boolean(a.isPrimary)));
}

function getProductImages(product: ProductLike) {
  return getProductMedia(product).filter((item) => item.mediaKind === 'image').map((item) => item.assetPath);
}

function productLocationLabel(product: Product) {
  return product.bestPickLocationCode ? `المكان: ${product.bestPickLocationCode}` : 'المكان غير محدد';
}

function pickText(product: ProductLike, keys: string[]) {
  for (const key of keys) {
    const value = clean(product[key]);
    if (value) return value;
  }
  return '';
}

function getDescription(product: ProductLike) {
  return pickText(product, ['description', 'fullDescription', 'longDescription', 'details', 'notes']) || 'لا يوجد وصف تفصيلي محفوظ لهذا المنتج. أضف وصفًا واضحًا من شاشة المنتجات ليظهر هنا للبائع بدل الجمل العامة.';
}

function getMarketing(product: ProductLike) {
  const marketing = product.marketing as { highlights?: unknown[]; tags?: unknown[] } | string | undefined;
  if (marketing && typeof marketing === 'object' && !Array.isArray(marketing)) {
    const highlights = uniqueCleanList((marketing as { highlights?: unknown[] }).highlights ?? []);
    if (highlights.length) return highlights;
  }

  const mediaNotes = uniqueCleanList(getProductMedia(product).flatMap((item) => [item.marketingNote, item.caption]));
  if (mediaNotes.length) return mediaNotes;

  const raw = product.sellingPoints ?? product.marketingPoints ?? product.features ?? product.tags ?? product.keywords;
  if (Array.isArray(raw)) {
    const items = uniqueCleanList(raw);
    if (items.length) return items;
  }

  const text = pickText(product, ['marketingDescription', 'salesPitch', 'shortDescription']);
  if (text) return text.split(/[\n،,•-]+/).map((item) => item.trim()).filter(Boolean).slice(0, 8);

  const marketingText = typeof marketing === 'string' ? marketing : '';
  if (marketingText) return marketingText.split(/[\n،,•-]+/).map((item) => item.trim()).filter(Boolean).slice(0, 8);

  return [];
}

function productDetailRows(product: ProductLike) {
  const specs = (typeof product.specs === 'object' && product.specs ? product.specs as Record<string, unknown> : {}) as Record<string, unknown>;
  const pick = (...keys: string[]) => {
    for (const key of keys) {
      const value = clean(specs[key] ?? product[key]);
      if (value) return value;
    }
    return '';
  };
  const rows: Array<[string, string]> = [
    ['SKU', pick('sku') || '—'],
    ['الباركود', pick('barcode') || '—'],
    ['القسم', pick('categoryName', 'category') || productCategory(product)],
    ['المخزون', pick('qtyOnHand', 'stock') || '0'],
    ['الوحدة', pick('unitName') || 'قطعة'],
    ['نوع المنتج', pick('productType') || 'قياسي'],
  ];
  rows.splice(4, 0, ['المكان', pick('bestPickLocationCode') || 'المكان غير محدد']);
  ([
    ['brand', 'العلامة'],
    ['manufacturer', 'الشركة'],
    ['model', 'الموديل'],
    ['material', 'الخامة'],
    ['color', 'اللون'],
    ['size', 'المقاس'],
    ['weight', 'الوزن'],
    ['warranty', 'الضمان'],
    ['originCountry', 'بلد المنشأ'],
    ['costPrice', 'التكلفة'],
    ['wholesalePrice', 'سعر الجملة'],
    ['minStock', 'حد التنبيه'],
  ] as Array<[string, string]>).forEach(([key, label]) => {
    const value = pick(key);
    if (value) rows.push([label, value]);
  });
  return rows;
}

function ProductImage({ product, className = '' }: { product: Product; className?: string }) {
  const image = getProductImages(product as ProductLike)[0];
  return image ? (
    <ProductMediaPreview assetPath={image} alt={product.name} mediaKind="image" className={`h-full w-full object-cover ${className}`} />
  ) : (
    <div className="flex h-full w-full items-center justify-center rounded-xl border border-dashed border-slate-700 bg-slate-950/55 text-xs text-slate-500">لا توجد صورة</div>
  );
}

function DetailBox({ label, value, tone = 'default' }: { label: string; value: string; tone?: 'default' | 'green' | 'cyan' | 'amber' }) {
  const toneClass = {
    default: 'text-slate-100',
    green: 'text-emerald-300',
    cyan: 'text-cyan-300',
    amber: 'text-amber-300',
  }[tone];
  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-3">
      <div className="text-[11px] text-slate-500">{label}</div>
      <div className={`mt-1 truncate text-sm font-black ${toneClass}`} title={value}>{value}</div>
    </div>
  );
}

function confidenceBadgeClass(level?: ProductCompatibilitySuggestion['confidenceLevel']) {
  if (level === 'high') return 'border-emerald-500/40 bg-emerald-950/35 text-emerald-200';
  if (level === 'medium') return 'border-cyan-500/35 bg-cyan-950/30 text-cyan-200';
  if (level === 'blocked') return 'border-rose-500/40 bg-rose-950/35 text-rose-200';
  return 'border-amber-500/35 bg-amber-950/25 text-amber-200';
}

function ConfidenceBadge({ suggestion }: { suggestion: ProductCompatibilitySuggestion }) {
  const score = Math.round(Number(suggestion.confidenceScore ?? 0) * 100);
  return (
    <span className={`rounded-xl border px-2.5 py-1 text-[11px] font-black ${confidenceBadgeClass(suggestion.confidenceLevel)}`}>
      {suggestion.confidenceLevel ?? 'low'} {score}%
    </span>
  );
}

function CompatibilitySuggestionCard({ suggestion }: { suggestion: ProductCompatibilitySuggestion }) {
  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="truncate text-sm font-black text-white" title={suggestion.name}>{suggestion.name}</div>
          <div className="mt-1 text-xs text-slate-400">{suggestion.sku || 'SKU'} · {suggestion.relationType} · {suggestion.source}</div>
        </div>
        <ConfidenceBadge suggestion={suggestion} />
      </div>
      {suggestion.compatibilityProfileName ? <div className="mt-2 text-xs text-cyan-300">{suggestion.compatibilityProfileName}</div> : null}
      {suggestion.reason ? <div className="mt-2 text-xs leading-5 text-slate-400">{suggestion.reason}</div> : null}
      {suggestion.warning ? <div className="mt-2 text-xs font-semibold text-amber-300">{suggestion.warning}</div> : null}
    </div>
  );
}

function QuantityStepper({ value, onChange, max = 999 }: { value: number; onChange: (value: number) => void; max?: number }) {
  const setSafe = (next: number) => onChange(Math.max(1, Math.min(max, Math.floor(next || 1))));
  return (
    <div className="inline-flex items-center overflow-hidden rounded-2xl border border-slate-800 bg-slate-950/80">
      <button type="button" onClick={() => setSafe(value - 1)} className="h-11 w-11 text-lg text-slate-300 hover:bg-slate-800">−</button>
      <input value={value} onChange={(event) => setSafe(Number(event.target.value))} className="h-11 w-16 border-x border-slate-800 bg-transparent text-center text-sm font-black text-white outline-none" />
      <button type="button" onClick={() => setSafe(value + 1)} className="h-11 w-11 text-lg text-slate-300 hover:bg-slate-800">+</button>
    </div>
  );
}

function addProductMany(product: Product, qty: number, addToCart: (product: Product) => void) {
  const safeQty = Math.max(1, Math.min(Number(product.qtyOnHand || qty || 1), Math.floor(qty || 1)));
  for (let index = 0; index < safeQty; index += 1) addToCart(product);
}

function QuickAddSheet({ state, mutationPending, onQtyChange, onClose, onConfirm }: { state: QuickAddState; mutationPending: boolean; onQtyChange: (qty: number) => void; onClose: () => void; onConfirm: () => void }) {
  if (!state) return null;
  const product = state.product;
  const total = product.price * state.qty;
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/72 p-5" onClick={onClose}>
      <div className="w-full max-w-[520px] rounded-[28px] border border-slate-800 bg-slate-950 p-5 shadow-2xl" onClick={(event) => event.stopPropagation()}>
        <div className="flex items-start gap-4">
          <div className="h-24 w-24 shrink-0 overflow-hidden rounded-2xl border border-slate-800 bg-slate-900"><ProductImage product={product} /></div>
          <div className="min-w-0 flex-1 text-right">
            <div className="text-xs font-black tracking-[0.2em] text-cyan-300">QUICK ADD</div>
            <div className="mt-1 truncate text-2xl font-black text-white" title={product.name}>{product.name}</div>
            <div className="mt-1 text-sm text-slate-400">{product.sku || 'بدون SKU'} • المخزون {product.qtyOnHand}</div>
            <div className="mt-3 text-xl font-black text-emerald-300">{formatMoney(product.price)}</div>
          </div>
        </div>
        <div className="mt-5 grid grid-cols-[auto_minmax(0,1fr)] items-center gap-4 rounded-2xl border border-slate-800 bg-slate-900/50 p-4">
          <QuantityStepper value={state.qty} max={Math.max(1, product.qtyOnHand)} onChange={onQtyChange} />
          <div className="text-right">
            <div className="text-xs text-slate-500">إجمالي الإضافة</div>
            <div className="mt-1 text-2xl font-black text-white">{formatMoney(total)}</div>
          </div>
        </div>
        <div className="mt-4 grid grid-cols-4 gap-2">
          {[1, 2, 5, 10].map((qty) => <button key={qty} type="button" onClick={() => onQtyChange(Math.min(qty, Math.max(1, product.qtyOnHand)))} className="h-11 rounded-2xl border border-slate-800 bg-slate-900 text-sm font-black text-slate-200 hover:border-emerald-700/50">+{qty}</button>)}
        </div>
        <div className="mt-5 flex gap-3">
          <button type="button" disabled={mutationPending || product.qtyOnHand <= 0} onClick={onConfirm} className="h-12 flex-1 rounded-2xl bg-emerald-600 text-sm font-black text-white disabled:opacity-45">إضافة {state.qty} إلى السلة</button>
          <button type="button" onClick={onClose} className="h-12 rounded-2xl border border-slate-800 px-6 text-sm font-black text-slate-300 hover:bg-slate-900">إلغاء</button>
        </div>
      </div>
    </div>
  );
}

function ProductDetailsModal({ product: selectedProduct, cart, mutationPending, addToCart, onClose, products }: { product: Product; cart: Array<{ id: string; qty: number }>; mutationPending: boolean; addToCart: (product: Product) => void; onClose: () => void; products: Product[] }) {
  const [activeMedia, setActiveMedia] = useState(0);
  const [detailTab, setDetailTab] = useState<DetailTab>('overview');
  const [qty, setQty] = useState(1);
  const [profileName, setProfileName] = useState('');
  const [profileType, setProfileType] = useState<CompatibilityProfileType>('accessory_fit');
  const [relationType, setRelationType] = useState<ProductCompatibilityRelationType>('compatible');
  const [targetProductId, setTargetProductId] = useState('');
  const [validationTargetProductId, setValidationTargetProductId] = useState('');
  const [compatibilityGraph, setCompatibilityGraph] = useState<CompatibilityGraphResult | null>(null);
  const [compatibilityLoading, setCompatibilityLoading] = useState(false);
  const [compatibilityError, setCompatibilityError] = useState<string | null>(null);
  const [compatibilityValidationResult, setCompatibilityValidationResult] = useState<CompatibilityValidationResult | null>(null);
  const [formMessage, setFormMessage] = useState<{ tone: 'success' | 'error' | 'info'; text: string } | null>(null);
  const [creatingProfile, setCreatingProfile] = useState(false);
  const product = selectedProduct as ProductLike;
  const media = getProductMedia(product);
  const currentMedia = media[activeMedia] ?? media[0];
  const rows = productDetailRows(product);
  const marketing = getMarketing(product);
  const description = getDescription(product);
  const inCartQty = cart.find((line) => line.id === selectedProduct.id)?.qty ?? 0;
  const productOptions = useMemo(() => products.filter((item) => item.id !== selectedProduct.id).sort((a, b) => a.name.localeCompare(b.name, 'ar')), [products, selectedProduct.id]);
  const compatibilitySuggestionGroups = useMemo(() => {
    if (!compatibilityGraph) return [];
    return [
      { key: 'required', title: 'مطلوب', items: compatibilityGraph.requiredProducts },
      { key: 'recommended', title: 'موصى به', items: compatibilityGraph.recommendedProducts },
      { key: 'compatible', title: 'متوافق', items: compatibilityGraph.compatibleProducts },
      { key: 'alternative', title: 'بدائل', items: compatibilityGraph.alternatives },
      { key: 'blocked', title: 'محظور', items: compatibilityGraph.incompatibleProducts }
    ].filter((group) => group.items.length);
  }, [compatibilityGraph]);

  useEffect(() => {
    setCompatibilityGraph(null);
    setCompatibilityError(null);
    setCompatibilityValidationResult(null);
    setFormMessage(null);
    setProfileName(`ملحق ${selectedProduct.name}`);
    setTargetProductId(productOptions[0]?.id ?? '');
    setValidationTargetProductId(productOptions[0]?.id ?? '');

    async function loadCompatibilityGraph() {
      setCompatibilityLoading(true);
      try {
        const result = await window.daman.resolveCompatibilityGraph(selectedProduct.id);
        if (result.ok) {
          setCompatibilityGraph(result.data ?? null);
        } else {
          setCompatibilityError(result.error || 'فشل تحميل بيانات التوافق');
        }
      } catch (error) {
        setCompatibilityError((error as Error)?.message || 'فشل تحميل بيانات التوافق');
      } finally {
        setCompatibilityLoading(false);
      }
    }

    loadCompatibilityGraph();
  }, [selectedProduct.id, selectedProduct.name, productOptions]);

  const handleCreateCompatibility = async () => {
    setFormMessage(null);
    if (!targetProductId) {
      setFormMessage({ tone: 'error', text: 'اختر منتجًا لإقرانه.' });
      return;
    }
    if (!profileName.trim()) {
      setFormMessage({ tone: 'error', text: 'اكتب اسم ملف التوافق.' });
      return;
    }

    setCreatingProfile(true);
    try {
      const profileCode = `compat-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
      const profileResult = await window.daman.createCompatibilityProfile({
        code: profileCode,
        name: profileName.trim(),
        type: profileType,
        fitPrecision: 'verified_shared_fit',
        confidenceScore: 0.8,
        notes: 'إنشاء من واجهة البيع',
        status: 'active'
      });
      if (!profileResult.ok) throw new Error(profileResult.error || 'فشل إنشاء ملف التوافق');

      const profileId = profileResult.data.id;
      const linkResult = await window.daman.linkProductCompatibility({
        productId: selectedProduct.id,
        compatibilityProfileId: profileId,
        relationType,
        confidenceScore: 0.8,
        notes: 'رابط منتج من واجهة البيع'
      });
      if (!linkResult.ok) throw new Error(linkResult.error || 'فشل ربط المنتج الأول');

      const targetLinkResult = await window.daman.linkProductCompatibility({
        productId: targetProductId,
        compatibilityProfileId: profileId,
        relationType: relationType === 'incompatible' ? 'incompatible' : 'compatible',
        confidenceScore: 0.8,
        notes: 'رابط منتج من واجهة البيع'
      });
      if (!targetLinkResult.ok) throw new Error(targetLinkResult.error || 'فشل ربط المنتج الثاني');

      setFormMessage({ tone: 'success', text: 'تم إنشاء ملف التوافق وربط المنتجات بنجاح.' });
      const graphResult = await window.daman.resolveCompatibilityGraph(selectedProduct.id);
      if (graphResult.ok) {
        setCompatibilityGraph(graphResult.data ?? null);
        setCompatibilityError(null);
      } else {
        setCompatibilityError(graphResult.error || 'فشل تحديث بيانات التوافق');
      }
    } catch (error) {
      setFormMessage({ tone: 'error', text: (error as Error)?.message || 'خطأ غير متوقع أثناء إنشاء التوافق.' });
    } finally {
      setCreatingProfile(false);
    }
  };

  const handleValidateCompatibility = async () => {
    setCompatibilityValidationResult(null);
    setFormMessage(null);
    if (!validationTargetProductId) {
      setFormMessage({ tone: 'error', text: 'اختر منتجًا للفحص.' });
      return;
    }

    try {
      const result = await window.daman.validateCompatibility({ sourceProductId: selectedProduct.id, targetProductId: validationTargetProductId });
      if (!result.ok) throw new Error(result.error || 'فشل فحص التوافق');
      setCompatibilityValidationResult(result.data);
    } catch (error) {
      setFormMessage({ tone: 'error', text: (error as Error)?.message || 'خطأ غير متوقع أثناء فحص التوافق.' });
    }
  };

  const tags = Array.from(new Set([productCategory(product), clean(product.unitName), clean(product.productType), ...(product.marketing && typeof product.marketing === 'object' && Array.isArray((product.marketing as { tags?: string[] }).tags) ? (product.marketing as { tags?: string[] }).tags ?? [] : [])].filter(Boolean))).slice(0, 6);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/78 p-5" onClick={onClose}>
      <div className="grid h-[88vh] w-[92vw] max-w-[1320px] gap-5 overflow-hidden rounded-[32px] border border-slate-800 bg-slate-950 p-5 shadow-2xl xl:grid-cols-[520px_minmax(0,1fr)]" onClick={(event) => event.stopPropagation()}>
        <div className="flex min-h-0 flex-col gap-3">
          <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-3xl border border-slate-800 bg-slate-900/60">
            {currentMedia ? <ProductMediaPreview assetPath={currentMedia.assetPath} alt={selectedProduct.name} mediaKind={currentMedia.mediaKind} className="h-full w-full object-cover" /> : <span className="text-sm text-slate-500">لا توجد صورة أو فيديو</span>}
            {currentMedia?.caption ? <div className="absolute bottom-3 right-3 rounded-2xl border border-slate-700 bg-slate-950/80 px-3 py-2 text-xs text-slate-200">{currentMedia.caption}</div> : null}
          </div>
          <div className="rounded-2xl border border-slate-800 bg-slate-900/45 p-3">
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="text-xs font-black text-slate-400">معرض المنتج</span>
              <span className="text-xs text-slate-500">{media.length ? `${media.length} وسيط` : 'لا توجد صور إضافية'}</span>
            </div>
            <div className="grid max-h-28 grid-cols-6 gap-2 overflow-y-auto">
              {(media.length ? media : [{ assetPath: '', mediaKind: 'image' as const }]).map((item, index) => (
                <button key={`${item.assetPath}-${index}`} type="button" onClick={() => setActiveMedia(index)} className={activeMedia === index ? 'relative h-20 overflow-hidden rounded-xl border border-emerald-500 bg-slate-900' : 'relative h-20 overflow-hidden rounded-xl border border-slate-800 bg-slate-900 hover:border-slate-700'}>
                  {item.assetPath ? <ProductMediaPreview assetPath={item.assetPath} alt={selectedProduct.name} mediaKind={item.mediaKind} className="h-full w-full object-cover" /> : <span className="flex h-full items-center justify-center text-xs text-slate-500">لا توجد</span>}
                  {item.mediaKind === 'video' ? <span className="absolute left-1 top-1 rounded bg-black/70 px-1.5 py-0.5 text-[10px] text-white">فيديو</span> : null}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="flex min-h-0 min-w-0 flex-col">
          <div className="flex items-start justify-between gap-4 border-b border-slate-800 pb-4">
            <div className="min-w-0">
              <div className="text-xs font-black tracking-[0.2em] text-cyan-300">PRODUCT EXPERIENCE</div>
              <h3 className="mt-1 text-4xl font-black text-white" title={selectedProduct.name}>{selectedProduct.name}</h3>
              <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-400">واجهة بائع كاملة: صور المنتج، وصفه، نقاط البيع، المواصفات، والمخزون قبل إضافة المنتج للفاتورة.</p>
              <div className="mt-3 flex flex-wrap gap-2">
                {tags.map((tag) => <span key={tag} className="rounded-full border border-slate-700 bg-slate-900 px-3 py-1 text-xs text-slate-300">{tag}</span>)}
              </div>
            </div>
            <button type="button" onClick={onClose} className="h-11 w-11 shrink-0 rounded-xl border border-slate-800 text-slate-300 hover:bg-slate-900">×</button>
          </div>

          <div className="mt-4 grid grid-cols-4 gap-3">
            <DetailBox label="السعر" value={formatMoney(selectedProduct.price)} tone="green" />
            <DetailBox label="المخزون" value={String(selectedProduct.qtyOnHand)} tone={selectedProduct.qtyOnHand <= 5 ? 'amber' : 'default'} />
            <DetailBox label="في السلة" value={String(inCartQty)} tone="cyan" />
            <DetailBox label="القسم" value={productCategory(product)} tone="amber" />
          </div>

          <div className="mt-4 flex gap-2 rounded-2xl border border-slate-800 bg-slate-900/40 p-1">
            {([
              ['overview', 'نظرة عامة'],
              ['marketing', 'معلومات التسويق'],
              ['technical', 'بيانات دقيقة'],
              ['compatibility', 'Compatibility'],
              ['media', 'الصور والفيديو'],
            ] as Array<[DetailTab, string]>).map(([key, label]) => (
              <button key={key} type="button" onClick={() => setDetailTab(key)} className={detailTab === key ? 'flex-1 rounded-xl bg-emerald-600 px-3 py-2 text-sm font-black text-white' : 'flex-1 rounded-xl px-3 py-2 text-sm text-slate-300 hover:bg-slate-800'}>{label}</button>
            ))}
          </div>

          <div className="mt-4 min-h-0 flex-1 overflow-y-auto rounded-3xl border border-slate-800 bg-slate-900/35 p-4">
            {detailTab === 'overview' ? (
              <div className="space-y-5">
                <div>
                  <div className="mb-2 text-sm font-black text-white">الوصف الكامل</div>
                  <p className="whitespace-pre-line text-sm leading-8 text-slate-300">{description}</p>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {rows.slice(0, 8).map(([label, value]) => <DetailBox key={label} label={label} value={value} />)}
                </div>
              </div>
            ) : null}

            {detailTab === 'marketing' ? (
              <div className="space-y-4">
                <div className="text-sm font-black text-white">نقاط تساعد البائع في الشرح</div>
                {marketing.length ? (
                  <div className="grid gap-2">
                    {marketing.map((item, index) => <div key={`${item}-${index}`} className="rounded-2xl border border-emerald-800/30 bg-emerald-950/15 p-3 text-sm leading-6 text-emerald-100">• {item}</div>)}
                  </div>
                ) : (
                  <div className="rounded-2xl border border-dashed border-slate-800 bg-slate-950/60 p-6 text-center text-sm leading-7 text-slate-500">
                    لا توجد نقاط تسويقية محفوظة. أضف فوائد المنتج أو ضمانه أو طريقة استخدامه من شاشة إدارة المنتجات.
                  </div>
                )}
                <div className="rounded-2xl border border-cyan-800/30 bg-cyan-950/15 p-4 text-sm leading-7 text-cyan-100">نصيحة للبائع: ابدأ بالسعر والمخزون، ثم اذكر فائدة واحدة واضحة من نقاط البيع بدل قراءة الوصف كاملًا للعميل.</div>
              </div>
            ) : null}

            {detailTab === 'technical' ? (
              <div className="space-y-3">
                <div className="text-sm font-black text-white">مواصفات المنتج</div>
                <div className="grid grid-cols-2 gap-2">{rows.map(([label, value]) => <DetailBox key={label} label={label} value={value} />)}</div>
              </div>
            ) : null}

            {detailTab === 'media' ? (
              <div className="grid grid-cols-2 gap-3">
                {media.length ? media.map((item, index) => <button key={`${item.assetPath}-${index}`} type="button" onClick={() => setActiveMedia(index)} className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-950 text-right hover:border-emerald-700/50"><div className="h-40"><ProductMediaPreview assetPath={item.assetPath} alt={selectedProduct.name} mediaKind={item.mediaKind} className="h-full w-full object-cover" /></div><div className="p-3"><div className="text-xs text-slate-500">{item.mediaKind === 'video' ? 'فيديو' : 'صورة'} {item.isPrimary ? '• رئيسية' : ''}</div><div className="mt-1 text-sm text-slate-200">{item.caption || item.variantValue || 'وسيط بدون وصف'}</div>{item.marketingNote ? <div className="mt-1 text-xs text-emerald-300">{item.marketingNote}</div> : null}</div></button>) : <div className="col-span-2 rounded-2xl border border-dashed border-slate-800 p-8 text-center text-sm text-slate-500">لا توجد وسائط مربوطة بهذا المنتج.</div>}
              </div>
            ) : null}

            {detailTab === 'compatibility' ? (
              <div className="space-y-4">
                <div className="grid gap-3 lg:grid-cols-[1.1fr_0.9fr]">
                  <div className="space-y-3 rounded-3xl border border-slate-800 bg-slate-950/70 p-4">
                    <div className="text-sm font-black text-white">إنشاء ملف توافق جديد</div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <label className="grid gap-1 text-sm text-slate-300">
                        اسم الملف
                        <input value={profileName} onChange={(event) => setProfileName(event.target.value)} className="rounded-2xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white outline-none" placeholder="اسم الملف" />
                      </label>
                      <label className="grid gap-1 text-sm text-slate-300">
                        نوع التوافق
                        <select value={profileType} onChange={(event) => setProfileType(event.target.value as CompatibilityProfileType)} className="rounded-2xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white outline-none">
                          <option value="accessory_fit">ملحق</option>
                          <option value="cable_fit">كيبل</option>
                          <option value="charger_fit">شاحن</option>
                          <option value="screen_fit">شاشة</option>
                          <option value="case_fit">جراب</option>
                          <option value="battery_fit">بطارية</option>
                          <option value="repair_fit">إصلاح</option>
                        </select>
                      </label>
                      <label className="grid gap-1 text-sm text-slate-300 sm:col-span-2">
                        اختر منتجًا مرتبطًا
                        <select value={targetProductId} onChange={(event) => setTargetProductId(event.target.value)} className="rounded-2xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white outline-none">
                          <option value="">— اختر منتجًا —</option>
                          {productOptions.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                        </select>
                      </label>
                      <label className="grid gap-1 text-sm text-slate-300 sm:col-span-2">
                        علاقة التوافق
                        <select value={relationType} onChange={(event) => setRelationType(event.target.value as ProductCompatibilityRelationType)} className="rounded-2xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white outline-none">
                          <option value="compatible">متوافق</option>
                          <option value="recommended">موصى به</option>
                          <option value="required">مطلوب</option>
                          <option value="alternative">بديل</option>
                          <option value="incompatible">غير متوافق</option>
                        </select>
                      </label>
                    </div>
                    <div className="flex flex-wrap gap-3">
                      <button type="button" disabled={creatingProfile} onClick={handleCreateCompatibility} className="rounded-2xl bg-emerald-600 px-4 py-3 text-sm font-black text-white disabled:opacity-50">إنشاء وربط</button>
                      <button type="button" disabled={creatingProfile} onClick={() => setCompatibilityValidationResult(null)} className="rounded-2xl border border-slate-700 px-4 py-3 text-sm font-black text-slate-200 hover:bg-slate-900">مسح الحالة</button>
                    </div>
                    {formMessage ? (
                      <div className={`rounded-2xl border px-4 py-3 text-sm ${formMessage.tone === 'success' ? 'border-emerald-500 bg-emerald-950/30 text-emerald-200' : 'border-rose-500 bg-rose-950/30 text-rose-200'}`}>{formMessage.text}</div>
                    ) : null}
                  </div>

                  <div className="space-y-3 rounded-3xl border border-slate-800 bg-slate-950/70 p-4">
                    <div className="text-sm font-black text-white">فحص التوافق الفوري</div>
                    <label className="grid gap-1 text-sm text-slate-300">
                      اختر منتجًا للفحص
                      <select value={validationTargetProductId} onChange={(event) => setValidationTargetProductId(event.target.value)} className="rounded-2xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white outline-none">
                        <option value="">— اختر منتجًا —</option>
                        {productOptions.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                      </select>
                    </label>
                    <button type="button" onClick={handleValidateCompatibility} className="rounded-2xl bg-cyan-600 px-4 py-3 text-sm font-black text-white">تحقق</button>
                    {compatibilityValidationResult ? (
                      <div className="rounded-2xl border border-slate-700 bg-slate-900/80 p-4 text-sm text-slate-200">
                        <div className="font-black text-white">النتيجة: {compatibilityValidationResult.compatible ? 'متوافق' : 'غير متوافق'}</div>
                        <div className="mt-2">العلاقة: {compatibilityValidationResult.relationType} · المصدر: {compatibilityValidationResult.source}</div>
                        <div className="mt-2">الثقة: {Math.round(compatibilityValidationResult.confidenceScore * 100)}% · {compatibilityValidationResult.confidenceLevel}</div>
                        <div className="mt-2">السبب: {compatibilityValidationResult.reason}</div>
                        <div className="mt-2">الملفات: {compatibilityValidationResult.profiles.map((profile) => profile.name).join('، ') || 'لا توجد'}</div>
                      </div>
                    ) : null}
                  </div>
                </div>

                <div className="rounded-3xl border border-slate-800 bg-slate-950/70 p-4">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <div className="text-sm font-black text-white">اقتراحات التوافق</div>
                      <div className="text-xs text-slate-500">تستند إلى السجلات الموجودة في قاعدة البيانات.</div>
                    </div>
                    {compatibilityLoading ? <span className="text-xs text-cyan-300">جارٍ التحميل...</span> : null}
                  </div>
                  {compatibilityError ? (
                    <div className="mt-4 rounded-2xl border border-rose-700/30 bg-rose-950/10 p-4 text-sm text-rose-200">{compatibilityError}</div>
                  ) : null}
                  {compatibilityGraph ? (
                    <div className="mt-4 grid gap-3">
                      {compatibilityGraph.warnings?.length ? (
                        <div className="space-y-3 rounded-2xl border border-amber-600/30 bg-amber-950/10 p-4 text-sm text-amber-100">
                          <div className="font-black text-white">تحذيرات التوافق</div>
                          {compatibilityGraph.warnings.map((warning: CompatibilityGraphWarning, index: number) => (
                            <div key={index} className="rounded-xl border border-amber-700/20 bg-amber-950/20 p-3">
                              <div className="font-semibold">{warning.code.replaceAll('_', ' ')}</div>
                              <div className="text-xs text-slate-400">{warning.message}</div>
                              {warning.details ? <div className="mt-1 text-xs text-slate-500">{warning.details}</div> : null}
                            </div>
                          ))}
                        </div>
                      ) : null}

                      {compatibilitySuggestionGroups.length ? (
                        compatibilitySuggestionGroups.map((group) => (
                          <div key={group.key} className="space-y-2">
                            <div className="text-xs font-black text-slate-400">{group.title}</div>
                            <div className="grid gap-2">
                              {group.items.map((suggestion) => (
                                <CompatibilitySuggestionCard key={`${group.key}-${suggestion.productId}-${suggestion.relationType}-${suggestion.source}`} suggestion={suggestion} />
                              ))}
                            </div>
                          </div>
                        ))
                      ) : (
                        <div className="mt-4 rounded-2xl border border-dashed border-slate-800 p-5 text-sm text-slate-500">لا توجد نتائج متوافقة موثوقة. تحقق من قواعد التوافق أو أنشئ ملف توافق.</div>
                      )}
                    </div>
                  ) : (
                    <div className="mt-4 rounded-2xl border border-dashed border-slate-800 p-5 text-sm text-slate-500">لا توجد نتائج حالية. أنشئ ملف توافق للبدء.</div>
                  )}
                </div>
              </div>
            ) : null}
          </div>

          <div className="mt-5 flex gap-3">
            <div className="flex items-center gap-2"><QuantityStepper value={qty} max={Math.max(1, selectedProduct.qtyOnHand)} onChange={setQty} /></div><button type="button" disabled={mutationPending || selectedProduct.qtyOnHand <= 0} onClick={() => { addProductMany(selectedProduct, qty, addToCart); onClose(); }} className="h-12 flex-1 rounded-2xl bg-emerald-600 text-sm font-black text-white disabled:opacity-50">إضافة {qty} إلى السلة</button>
            <button type="button" onClick={onClose} className="h-12 rounded-2xl border border-slate-800 px-7 text-sm font-black text-slate-300 hover:bg-slate-900">إغلاق</button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function PosCatalogPanel({ isLoading, isError, errorMessage, products, cart, mutationPending, searchValue, onSearchChange, onClearSearch, searchRef, addToCart }: Props) {
  const [activeCategory, setActiveCategory] = useState('الكل');
  const [visibleRows, setVisibleRows] = useState(3);
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>(() => (localStorage.getItem('daman-pos-product-view') as ViewMode) || 'grid');
  const [scanMode, setScanMode] = useState(() => localStorage.getItem('daman-pos-scan-mode') === '1');
  const [scanStatus, setScanStatus] = useState<ScanMatchResult>({ product: null, qty: 1, tone: 'idle', message: 'Scan Mode متوقف. فعّله لو بتستخدم الباركود.' });

  useEffect(() => {
    const focus = () => { searchRef?.current?.focus(); searchRef?.current?.select(); };
    window.addEventListener('daman-pos-focus-product-search', focus);
    return () => window.removeEventListener('daman-pos-focus-product-search', focus);
  }, [searchRef]);

  useEffect(() => {
    localStorage.setItem('daman-pos-scan-mode', scanMode ? '1' : '0');
    setTimeout(() => searchRef?.current?.focus(), 30);
    setScanStatus(scanMode
      ? { product: null, qty: 1, tone: 'idle', message: 'Scan Mode يعمل داخل مربع البحث. اسكان + Enter يضيف المنتج فوراً.' }
      : { product: null, qty: 1, tone: 'idle', message: 'Scan Mode متوقف. البحث يعمل بالاسم أو SKU.' }
    );
  }, [scanMode, searchRef]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'F2') {
        event.preventDefault();
        setScanMode(false);
        searchRef?.current?.focus();
        searchRef?.current?.select();
      }
      if (event.altKey && event.key.toLowerCase() === 's') {
        event.preventDefault();
        setScanMode((value) => !value);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [searchRef]);

  const categories = useMemo(() => {
    const unique = Array.from(new Set(products.map((product) => productCategory(product as ProductLike))));
    return ['الكل', ...unique.filter(Boolean).sort((a, b) => a.localeCompare(b, 'ar'))];
  }, [products]);

  const categoryProducts = useMemo(() => {
    if (activeCategory === 'الكل') return products;
    return products.filter((product) => productCategory(product as ProductLike) === activeCategory);
  }, [products, activeCategory]);

  useEffect(() => { if (!categories.includes(activeCategory)) setActiveCategory('الكل'); }, [activeCategory, categories]);

  if (isLoading) return <section className="rounded-[28px] border border-slate-800 bg-slate-950/95 p-6 text-slate-400">جارٍ تحميل المنتجات...</section>;
  if (isError) return <AlertPanel tone="error" title="تعذر تحميل المنتجات">{errorMessage}</AlertPanel>;

  const visibleCount = viewMode === 'grid' ? visibleRows * 3 : visibleRows + 4;
  const visibleProducts = categoryProducts.slice(0, visibleCount);
  const canShowMore = visibleProducts.length < categoryProducts.length;
  const changeView = (mode: ViewMode) => { setViewMode(mode); setVisibleRows(3); localStorage.setItem('daman-pos-product-view', mode); };

  const submitScan = (raw = searchValue) => {
    const result = matchScannedProduct(products, raw);
    setScanStatus(result);
    if (result.product) {
      addProductMany(result.product, result.qty, addToCart);
      onSearchChange('');
      setTimeout(() => searchRef?.current?.focus(), 20);
      return;
    }
    if (raw.trim()) onSearchChange(parseScanValue(raw).code);
  };

  const statusClass = scanStatus.tone === 'ok'
    ? 'border-emerald-700/30 bg-emerald-950/20 text-emerald-200'
    : scanStatus.tone === 'error'
      ? 'border-rose-700/30 bg-rose-950/20 text-rose-200'
      : scanStatus.tone === 'warn'
        ? 'border-amber-700/30 bg-amber-950/20 text-amber-200'
        : 'border-slate-800 bg-slate-900/60 text-slate-400';

  return (
    <section className="flex min-h-[650px] flex-col rounded-[28px] border border-slate-800 bg-slate-950/95 p-4 shadow-2xl shadow-black/20">
      <div className="mb-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2"><h2 className="text-2xl font-black text-white">المنتجات</h2><span className="rounded-xl border border-slate-800 bg-slate-900/70 px-2.5 py-1 text-xs text-slate-400">{categoryProducts.length}</span></div>
        <div className="flex items-center gap-2">
          <button type="button" title="Alt+S" onClick={() => setScanMode((value) => !value)} className={scanMode ? 'rounded-xl border border-cyan-500/60 bg-cyan-950/40 px-3 py-2 text-xs font-black text-cyan-100' : 'rounded-xl border border-slate-800 bg-slate-900/70 px-3 py-2 text-xs font-black text-slate-300 hover:border-cyan-700/50'}>{scanMode ? 'Scan يعمل' : 'Scan متوقف'}</button>
          <div className="flex rounded-xl border border-slate-800 bg-slate-900/60 p-1"><button type="button" onClick={() => changeView('grid')} className={viewMode === 'grid' ? 'rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-black text-white' : 'rounded-lg px-3 py-1.5 text-xs text-slate-300'}>شبكة</button><button type="button" onClick={() => changeView('list')} className={viewMode === 'list' ? 'rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-black text-white' : 'rounded-lg px-3 py-1.5 text-xs text-slate-300'}>قائمة</button></div>
        </div>
      </div>

      <form onSubmit={(event) => { event.preventDefault(); if (scanMode) submitScan(searchValue); }} className="grid grid-cols-[minmax(0,1fr)_76px] gap-2">
        <div className="relative">
          <input
            ref={searchRef}
            value={searchValue}
            onChange={(e) => onSearchChange(e.target.value)}
            onKeyDown={(event) => { if (event.key === 'Enter' && scanMode) { event.preventDefault(); submitScan(searchValue); } }}
            placeholder={scanMode ? 'Scan: Barcode / SKU / 3*Barcode' : 'ابحث باسم المنتج أو SKU...'}
            className={scanMode ? 'h-12 w-full rounded-2xl border border-cyan-500/35 bg-cyan-950/10 px-4 pl-24 text-left text-sm font-black tracking-wide text-cyan-100 outline-none focus:border-cyan-400' : 'h-12 w-full rounded-2xl border border-slate-800 bg-slate-900/70 px-4 pl-10 text-sm text-slate-100 outline-none focus:border-emerald-600'}
            dir={scanMode ? 'ltr' : 'rtl'}
          />
          {searchValue ? <button type="button" onClick={onClearSearch} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-white">×</button> : <span className={scanMode ? 'absolute left-3 top-1/2 -translate-y-1/2 rounded-lg border border-cyan-500/30 bg-cyan-950/40 px-2 py-1 text-[10px] font-black text-cyan-200' : 'absolute left-3 top-1/2 -translate-y-1/2 text-slate-500'}>{scanMode ? 'ENTER' : '⌕'}</span>}
        </div>
        <button type="button" onClick={() => { onClearSearch(); setActiveCategory('الكل'); }} className="rounded-2xl border border-slate-800 bg-slate-900/70 text-sm font-bold text-slate-200">مسح</button>
      </form>
      {scanMode ? <div className={`mt-2 rounded-xl border px-3 py-2 text-xs ${statusClass}`}>{scanStatus.message}</div> : null}

      <div className="mt-3 flex gap-2 overflow-x-auto pb-1">{categories.map((category) => <button key={category} type="button" onClick={() => { setActiveCategory(category); setVisibleRows(3); }} className={activeCategory === category ? 'shrink-0 rounded-xl border border-emerald-600 bg-emerald-950/30 px-4 py-2 text-sm font-bold text-emerald-100' : 'shrink-0 rounded-xl border border-slate-800 bg-slate-900/70 px-4 py-2 text-sm text-slate-300 hover:border-slate-700'}>{category}</button>)}</div>

      <div className={viewMode === 'grid' ? 'mt-4 grid max-h-[560px] auto-rows-max grid-cols-3 gap-3 overflow-y-auto pr-1' : 'mt-4 flex max-h-[560px] flex-col gap-2 overflow-y-auto pr-1'}>
        {visibleProducts.map((product) => {
          const inCartQty = cart.find((line) => line.id === product.id)?.qty ?? 0;
          const disabled = mutationPending || product.qtyOnHand <= 0;
          if (viewMode === 'list') {
            return <div key={product.id} className="group grid grid-cols-[74px_minmax(0,1fr)_auto] items-center gap-3 rounded-2xl border border-slate-800 bg-slate-900/65 p-2 transition hover:border-emerald-700/50"><button type="button" onClick={() => setSelectedProduct(product)} className="h-16 overflow-hidden rounded-xl bg-slate-950"><ProductImage product={product} /></button><button type="button" onClick={() => setSelectedProduct(product)} className="min-w-0 text-right"><div className="truncate text-sm font-black text-white">{product.name}</div><div className="mt-1 text-xs text-slate-500">SKU: {product.sku || '—'} • مخزون {product.qtyOnHand}</div><div className="mt-1 text-xs text-cyan-300">{productLocationLabel(product)}</div><div className="mt-1 text-sm font-black text-emerald-300">{formatMoney(product.price)}</div></button><div className="flex gap-2"><button type="button" disabled={disabled} onClick={() => addToCart(product)} className="h-10 rounded-xl bg-emerald-600 px-4 text-xs font-black text-white disabled:opacity-40">إضافة</button><button type="button" onClick={() => setSelectedProduct(product)} className="h-10 rounded-xl border border-slate-700 px-3 text-xs font-black text-slate-200">تفاصيل</button></div></div>;
          }
          return <div key={product.id} className="group overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/65 text-right transition hover:-translate-y-0.5 hover:border-emerald-700/50 hover:bg-slate-900"><div className="relative h-36 overflow-hidden bg-slate-950/60"><button type="button" disabled={disabled} onClick={() => addToCart(product)} className="block h-full w-full disabled:opacity-55"><ProductImage product={product} /></button><div className="absolute inset-x-2 bottom-2 grid translate-y-3 grid-cols-2 gap-2 opacity-0 transition group-hover:translate-y-0 group-hover:opacity-100"><button type="button" disabled={disabled} onClick={() => addToCart(product)} className="h-9 rounded-xl bg-emerald-600 text-xs font-black text-white shadow-lg disabled:opacity-40">إضافة</button><button type="button" onClick={() => setSelectedProduct(product)} className="h-9 rounded-xl border border-slate-700 bg-slate-950/85 px-3 text-xs font-black text-slate-200">تفاصيل</button></div></div><div className="p-3"><div className="truncate text-sm font-black text-white" title={product.name}>{product.name}</div><div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-slate-500"><span className="truncate">SKU: {product.sku || '—'}</span>{inCartQty ? <span className="rounded-full border border-emerald-700/40 bg-emerald-950/30 px-2 py-0.5 text-emerald-200">×{inCartQty}</span> : null}</div><div className="mt-3 text-lg font-black text-emerald-300">{formatMoney(product.price)}</div><div className="mt-1 text-sm text-slate-400">المخزون: <span className={product.qtyOnHand <= 5 ? 'text-amber-300' : 'text-slate-200'}>{product.qtyOnHand}</span></div><div className="mt-1 truncate text-xs text-cyan-300" title={product.bestPickLocationName || product.bestPickLocationCode || ''}>{productLocationLabel(product)}</div></div></div>;
        })}
      </div>

      {categoryProducts.length === 0 ? <div className="mt-4 rounded-2xl border border-dashed border-slate-800 bg-slate-900/50 p-6 text-center text-sm text-slate-500">لا توجد منتجات في هذا القسم.</div> : null}
      <button type="button" onClick={() => setVisibleRows((value) => value + 3)} disabled={!canShowMore} className="mt-4 h-12 rounded-2xl border border-slate-800 bg-slate-900/70 text-sm font-bold text-slate-200 hover:border-slate-700 disabled:cursor-not-allowed disabled:opacity-45">{canShowMore ? `عرض المزيد (${Math.min(viewMode === 'grid' ? 9 : 3, categoryProducts.length - visibleProducts.length)})` : 'تم عرض كل المنتجات'}</button>
      {selectedProduct ? <ProductDetailsModal product={selectedProduct} cart={cart} mutationPending={mutationPending} addToCart={addToCart} onClose={() => setSelectedProduct(null)} products={products} /> : null}
    </section>
  );
}

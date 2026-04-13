import type { ProductListRow, ProductMediaRow, ProductMediaVariantType } from '@shared/types/ipc';
import { formatCount, formatMoney } from '../shared';

type UploadMeta = {
  variantType: ProductMediaVariantType;
  variantValue: string;
  caption: string;
  marketingNote: string;
};

type ProductsToolbarSectionProps = {
  count: number;
  qty: number;
  retailValue: number;
  products: ProductListRow[];
  selectedProductId: string;
  pendingMediaPaths: string[];
  productMedia: ProductMediaRow[];
  search: string;
  busy: 'analyze' | 'import' | 'export' | 'save' | null;
  message: string;
  canCreateProduct: boolean;
  canEditProduct: boolean;
  uploadMeta: UploadMeta;
  onUploadMetaChange: <K extends keyof UploadMeta>(key: K, value: UploadMeta[K]) => void;
  onSearchChange: (value: string) => void;
  onSelectedProductIdChange: (value: string) => void;
  onPickMedia: () => void;
  onSaveMedia: () => void;
  onRemovePendingMedia: (assetPath: string) => void;
  onSetPrimaryMedia: (mediaId: string) => void;
  onDeleteMedia: (mediaId: string) => void;
  onUpdateMediaMeta: (mediaId: string, meta: UploadMeta) => void;
  onAnalyze: () => void;
  onImport: () => void;
  onExport: () => void;
  onOpenCreateProduct: () => void;
};

function kindLabel(kind: ProductMediaRow['mediaKind']) {
  return kind === 'video' ? 'فيديو' : 'صورة';
}

function variantTypeLabel(kind: ProductMediaVariantType) {
  switch (kind) {
    case 'size': return 'حجم';
    case 'color': return 'لون';
    case 'edition': return 'إصدار';
    case 'package': return 'تغليف';
    default: return 'عام';
  }
}

function MediaMetaEditor({ item, canEditProduct, onSave }: { item: ProductMediaRow; canEditProduct: boolean; onSave: (meta: UploadMeta) => void }) {
  const meta: UploadMeta = {
    variantType: item.variantType,
    variantValue: item.variantValue || '',
    caption: item.caption || '',
    marketingNote: item.marketingNote || ''
  };

  return (
    <details className="rounded-lg border border-slate-800 bg-slate-900 p-2">
      <summary className="cursor-pointer text-xs font-semibold text-slate-300">بيانات التسويق والربط</summary>
      <div className="mt-2 space-y-2 text-xs">
        <select defaultValue={meta.variantType} className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-2" id={`variant-type-${item.id}`}>
          <option value="general">عام</option>
          <option value="size">حجم</option>
          <option value="color">لون</option>
          <option value="edition">إصدار</option>
          <option value="package">تغليف</option>
        </select>
        <input defaultValue={meta.variantValue} className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-2" placeholder="مثال: 100ml أو ذهبي أو إصدار صيف 2026" id={`variant-value-${item.id}`} />
        <input defaultValue={meta.caption} className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-2" placeholder="عنوان قصير للصورة/الفيديو" id={`caption-${item.id}`} />
        <textarea defaultValue={meta.marketingNote} className="min-h-[72px] w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-2" placeholder="استخدام تسويقي: واجهة - قصة - إعلان - مميزات..." id={`marketing-note-${item.id}`} />
        {canEditProduct ? (
          <button
            className="w-full rounded-lg border border-sky-700 px-2 py-2 font-semibold text-sky-300"
            onClick={() => onSave({
              variantType: (document.getElementById(`variant-type-${item.id}`) as HTMLSelectElement).value as ProductMediaVariantType,
              variantValue: (document.getElementById(`variant-value-${item.id}`) as HTMLInputElement).value,
              caption: (document.getElementById(`caption-${item.id}`) as HTMLInputElement).value,
              marketingNote: (document.getElementById(`marketing-note-${item.id}`) as HTMLTextAreaElement).value
            })}
          >
            حفظ بيانات الوسيط
          </button>
        ) : null}
      </div>
    </details>
  );
}

export function ProductsToolbarSection(props: ProductsToolbarSectionProps) {
  const {
    count,
    qty,
    retailValue,
    products,
    selectedProductId,
    pendingMediaPaths,
    productMedia,
    search,
    busy,
    message,
    canCreateProduct,
    canEditProduct,
    uploadMeta,
    onUploadMetaChange,
    onSearchChange,
    onSelectedProductIdChange,
    onPickMedia,
    onSaveMedia,
    onRemovePendingMedia,
    onSetPrimaryMedia,
    onDeleteMedia,
    onUpdateMediaMeta,
    onAnalyze,
    onImport,
    onExport,
    onOpenCreateProduct
  } = props;

  const imagesCount = productMedia.filter((item) => item.mediaKind === 'image').length;
  const videosCount = productMedia.filter((item) => item.mediaKind === 'video').length;

  return (
    <>
      <div className="flex flex-col gap-4 rounded-2xl border border-slate-800 bg-slate-900 p-5 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h2 className="text-2xl font-bold">المنتجات</h2>
          <p className="text-sm text-slate-400">إدارة كتالوج المنتجات مع معرض وسائط تسويقي وربط كل وسيط بحجم أو لون أو إصدار أو تغليف.</p>
        </div>
        <div className="grid gap-3 md:grid-cols-3">
          <div className="rounded-xl border border-slate-800 bg-slate-950 px-4 py-3 text-center"><div className="text-xs text-slate-400">عدد الأصناف</div><div className="text-xl font-bold">{formatCount(count)}</div></div>
          <div className="rounded-xl border border-slate-800 bg-slate-950 px-4 py-3 text-center"><div className="text-xs text-slate-400">إجمالي الكمية</div><div className="text-xl font-bold">{formatCount(qty)}</div></div>
          <div className="rounded-xl border border-slate-800 bg-slate-950 px-4 py-3 text-center"><div className="text-xs text-slate-400">قيمة البيع</div><div className="text-xl font-bold">{formatMoney(retailValue)}</div></div>
        </div>
      </div>

      <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="font-semibold">وسائط المنتج</div>
          {canCreateProduct ? <button className="rounded-xl bg-emerald-600 px-4 py-2 font-semibold text-white" onClick={onOpenCreateProduct}>إضافة منتج جديد</button> : null}
        </div>
        <div className="grid gap-3 lg:grid-cols-[320px_1fr]">
          <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-950 p-4">
            <select className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2" value={selectedProductId} onChange={(e) => onSelectedProductIdChange(e.target.value)}>
              <option value="">اختر صنفًا لإدارة وسائطه</option>
              {products.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
            <div className="grid gap-2">
              <select className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2" value={uploadMeta.variantType} onChange={(e) => onUploadMetaChange('variantType', e.target.value as ProductMediaVariantType)}>
                <option value="general">عام</option>
                <option value="size">حجم</option>
                <option value="color">لون</option>
                <option value="edition">إصدار</option>
                <option value="package">تغليف</option>
              </select>
              <input className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2" placeholder="قيمة الربط: 100ml / أسود / إصدار رمضان" value={uploadMeta.variantValue} onChange={(e) => onUploadMetaChange('variantValue', e.target.value)} />
              <input className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2" placeholder="عنوان قصير للوسائط" value={uploadMeta.caption} onChange={(e) => onUploadMetaChange('caption', e.target.value)} />
              <textarea className="min-h-[84px] w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2" placeholder="ملاحظة تسويقية: فيديو افتتاحي، لقطة تغليف، صورة مقربة، استخدام قصة..." value={uploadMeta.marketingNote} onChange={(e) => onUploadMetaChange('marketingNote', e.target.value)} />
            </div>
            <button className="w-full rounded-xl border border-slate-700 px-4 py-2 font-semibold disabled:opacity-60" onClick={onPickMedia} disabled={!selectedProductId || !canEditProduct || busy !== null}>اختيار صور أو فيديو</button>
            <button className="w-full rounded-xl bg-violet-600 px-4 py-2 font-semibold disabled:opacity-60" onClick={onSaveMedia} disabled={!selectedProductId || !pendingMediaPaths.length || !canEditProduct || busy !== null}>حفظ الوسائط المحددة</button>
            <div className="rounded-xl border border-slate-800 bg-slate-900 p-3 text-xs text-slate-400">
              الحد الأقصى: 5 صور + فيديو قصير واحد فقط لكل منتج.
              <div className="mt-2">الموجود الآن: {imagesCount} صورة / {videosCount} فيديو.</div>
            </div>
            {pendingMediaPaths.length ? (
              <div className="space-y-2">
                <div className="text-sm font-semibold">ملفات جاهزة للحفظ</div>
                {pendingMediaPaths.map((file) => (
                  <div key={file} className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-900 px-3 py-2 text-xs">
                    <span className="truncate">{file}</span>
                    <button className="rounded-lg border border-rose-700 px-2 py-1 text-rose-300" onClick={() => onRemovePendingMedia(file)}>حذف</button>
                  </div>
                ))}
              </div>
            ) : null}
          </div>

          <div className="space-y-3">
            {!selectedProductId ? <div className="rounded-xl border border-dashed border-slate-700 bg-slate-950 px-4 py-10 text-center text-sm text-slate-400">اختر منتجًا أولًا لإدارة الصور والفيديو التسويقي.</div> : null}
            {selectedProductId && !productMedia.length ? <div className="rounded-xl border border-dashed border-slate-700 bg-slate-950 px-4 py-10 text-center text-sm text-slate-400">لا توجد وسائط محفوظة لهذا المنتج حتى الآن.</div> : null}
            {productMedia.length ? (
              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                {productMedia.map((item) => (
                  <div key={item.id} className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-950">
                    <div className="aspect-square bg-slate-900">
                      {item.mediaKind === 'video' ? <video src={item.assetPath} className="h-full w-full object-cover" controls preload="metadata" /> : <img src={item.assetPath} alt={item.caption || 'product media'} className="h-full w-full object-cover" />}
                    </div>
                    <div className="space-y-2 p-3 text-xs text-slate-400">
                      <div className="flex items-center justify-between gap-2">
                        <span>{kindLabel(item.mediaKind)}</span>
                        {item.isPrimary ? <span className="rounded-full bg-emerald-600/20 px-2 py-1 text-emerald-300">رئيسية</span> : null}
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <span className="rounded-full border border-slate-700 px-2 py-1 text-slate-300">{variantTypeLabel(item.variantType)}</span>
                        {item.variantValue ? <span className="rounded-full border border-violet-700 px-2 py-1 text-violet-300">{item.variantValue}</span> : null}
                      </div>
                      {item.caption ? <div className="font-semibold text-slate-200">{item.caption}</div> : null}
                      {item.marketingNote ? <div className="line-clamp-3">{item.marketingNote}</div> : null}
                      <div className="truncate">{item.assetPath}</div>
                      {item.durationSeconds ? <div>المدة: {item.durationSeconds.toFixed(1)} ثانية</div> : null}
                      <MediaMetaEditor item={item} canEditProduct={canEditProduct} onSave={(meta) => onUpdateMediaMeta(item.id, meta)} />
                      {canEditProduct ? (
                        <div className="flex gap-2 pt-1">
                          <button className="flex-1 rounded-lg border border-slate-700 px-2 py-1 font-semibold disabled:opacity-50" disabled={Boolean(item.isPrimary)} onClick={() => onSetPrimaryMedia(item.id)}>تعيين كرئيسية</button>
                          <button className="rounded-lg border border-rose-700 px-2 py-1 font-semibold text-rose-300" onClick={() => onDeleteMedia(item.id)}>حذف</button>
                        </div>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <input className="w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 outline-none md:max-w-md" placeholder="ابحث بالاسم أو SKU أو الباركود" value={search} onChange={(e) => onSearchChange(e.target.value)} />
        <div className="flex flex-wrap gap-2">
          <button className="rounded-xl bg-amber-600 px-4 py-3 font-semibold hover:bg-amber-500 disabled:opacity-60" onClick={onAnalyze} disabled={busy !== null}>فحص ملفات الاستيراد</button>
          <button className="rounded-xl bg-sky-600 px-4 py-3 font-semibold hover:bg-sky-500 disabled:opacity-60" onClick={onImport} disabled={busy !== null}>استيراد المنتجات</button>
          <button className="rounded-xl bg-slate-700 px-4 py-3 font-semibold hover:bg-slate-600 disabled:opacity-60" onClick={onExport} disabled={busy !== null}>تصدير الجرد</button>
        </div>
      </div>

      {message ? <div className="rounded-xl border border-slate-800 bg-slate-950 px-4 py-3 text-sm text-slate-300">{message}</div> : null}
    </>
  );
}

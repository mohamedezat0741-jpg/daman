import { Drawer } from './Drawer';
import { CompatibilityStatusBadge } from './CompatibilityStatusBadge';
import { CompatibilityWarnings } from './CompatibilityWarnings';
import { useProductDevices } from '../hooks/useMobileCompatibility';
import type { ProductResult } from '../utils/compatibility-ui';

export function CompatibilityDetailsDrawer({
  product,
  onClose,
  onWorkshop,
  onLink,
  canReview,
  canLink,
}: {
  product: ProductResult | null;
  onClose: () => void;
  onWorkshop: (p: ProductResult) => void;
  onLink: (p: ProductResult) => void;
  canReview: boolean;
  canLink: boolean;
}) {
  const { data, isLoading } = useProductDevices(product?.partId ?? null);
  return (
    <Drawer open={Boolean(product)} onClose={onClose} title="تفاصيل التوافق" widthClass="max-w-[420px]">
      {product ? (
        <div className="space-y-5">
          <div>
            <div className="text-xs text-slate-500">{product.categoryLabelAr} · {product.supplier}</div>
            <h4 className="mt-1 text-lg font-bold text-slate-100">{product.title}</h4>
            <div className="mt-2 flex items-center gap-2">
              <CompatibilityStatusBadge status={product.status} />
              {product.sku ? <span dir="ltr" className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-0.5 text-xs text-slate-300">{product.sku}</span> : null}
            </div>
          </div>

          <dl className="grid grid-cols-2 gap-2 rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-xs">
            <Row k="نوع التوافق" v={typeAr(product.compatibilityType)} />
            <Row k="مصدر الدليل" v="ادعاء مورّد (Tier‑3)" />
            <Row k="عدد الأجهزة المذكورة" v={String(product.deviceCount)} />
            <Row k="حالة التحقق" v="غير مُتحقَّق فنيًا" />
          </dl>

          <CompatibilityWarnings warnings={product.warnings} />

          <div>
            <div className="mb-2 text-sm font-semibold text-slate-200">الأجهزة المذكورة لهذا المنتج</div>
            {isLoading ? (
              <div className="space-y-2">{[0, 1].map((i) => <div key={i} className="h-8 animate-pulse rounded-lg bg-slate-800/60" />)}</div>
            ) : (data?.devices.length ?? 0) === 0 ? (
              <div className="text-xs text-slate-500">لا توجد أجهزة محسومة مرتبطة.</div>
            ) : (
              <ul className="max-h-48 space-y-1 overflow-auto">
                {data!.devices.map((d, i) => (
                  <li key={`${d.model}-${i}`} className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-1.5 text-sm">
                    <span className="text-slate-200">{d.model}</span>
                    <CompatibilityStatusBadge status={d.status} size="sm" />
                  </li>
                ))}
              </ul>
            )}
          </div>

          {product.productUrl ? (
            <a href={product.productUrl} target="_blank" rel="noreferrer" className="block truncate text-xs text-sky-300/80 hover:text-sky-200" dir="ltr">{product.productUrl}</a>
          ) : null}

          <div className="flex flex-wrap gap-2 border-t border-slate-800 pt-4">
            {canReview ? (
              <button type="button" onClick={() => onWorkshop(product)} className="rounded-xl border border-emerald-700/50 bg-emerald-950/40 px-3 py-2 text-sm text-emerald-100 hover:bg-emerald-900/40">تسجيل فحص فني</button>
            ) : null}
            {canLink ? (
              <button type="button" onClick={() => onLink(product)} className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-200 hover:bg-slate-900">ربط المنتج بجهاز</button>
            ) : null}
          </div>
        </div>
      ) : null}
    </Drawer>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div>
      <dt className="text-slate-500">{k}</dt>
      <dd className="mt-0.5 text-slate-200">{v}</dd>
    </div>
  );
}

function typeAr(t: string): string {
  return { DISPLAY_MODULE_FIT: 'وحدة شاشة', SCREEN_PROTECTOR_FIT: 'واقي شاشة', CASE_FIT: 'جراب/غطاء', PART_FIT: 'قطعة غيار' }[t] ?? t;
}

import { useMemo, useState } from 'react';
import { useDeviceProducts } from '../hooks/useMobileCompatibility';
import { categoryIcon, categoryTabLabel, type DeviceCategory, type ProductResult } from '../utils/compatibility-ui';
import { CompatibilityStatusBadge } from './CompatibilityStatusBadge';

const PAGE_SIZE = 20;

export function CompatibleProductsList({
  catalogRowId,
  deviceModel,
  categories,
  onOpenDetails,
}: {
  catalogRowId: string;
  deviceModel?: string;
  categories: DeviceCategory[];
  onOpenDetails: (p: ProductResult) => void;
}) {
  const [category, setCategory] = useState<string>('');
  const [supplier, setSupplier] = useState<string>('');
  const [page, setPage] = useState(0);

  const { data, isLoading, isError, refetch } = useDeviceProducts(catalogRowId, { category: category || undefined, sourceOrg: supplier || undefined }, page, PAGE_SIZE);

  const suppliers = useMemo(() => {
    const set = new Set<string>();
    (data?.products ?? []).forEach((p) => set.add(p.supplier));
    return [...set].sort();
  }, [data]);

  const total = data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="space-y-3">
      {/* category tabs */}
      <div className="flex flex-wrap gap-1.5">
        <Tab active={category === ''} onClick={() => { setCategory(''); setPage(0); }} icon="📦" label="الكل" />
        {categories.map((c) => (
          <Tab
            key={c.category}
            active={category === c.category}
            onClick={() => { setCategory(c.category); setPage(0); }}
            icon={categoryIcon(c.category)}
            label={categoryTabLabel(c.category)}
            count={c.count}
          />
        ))}
      </div>

      {/* filter bar */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-800/80 bg-slate-950/50 px-3 py-2 text-xs">
        <label className="flex items-center gap-1.5 text-slate-400">
          <span>المورّد</span>
          <select
            value={supplier}
            onChange={(e) => { setSupplier(e.target.value); setPage(0); }}
            className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-slate-200 focus:border-emerald-600/60 focus:outline-none"
          >
            <option value="">كل الموردين</option>
            {suppliers.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </label>
        <span className="ms-auto rounded-lg bg-slate-900 px-2 py-1 text-slate-400">{total.toLocaleString('ar-EG')} منتج</span>
      </div>

      {isError ? (
        <div className="rounded-2xl border border-rose-700/40 bg-rose-950/20 p-4 text-center text-sm text-rose-100">
          تعذّر تحميل المنتجات. <button className="font-medium underline hover:text-rose-50" onClick={() => refetch()}>إعادة المحاولة</button>
        </div>
      ) : isLoading ? (
        <div className="space-y-2">
          {[0, 1, 2, 3, 4].map((i) => <div key={i} className="h-[62px] animate-pulse rounded-2xl border border-slate-800/70 bg-slate-950/60" />)}
        </div>
      ) : (data?.products.length ?? 0) === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-700 bg-slate-950/60 p-8 text-center text-sm text-slate-500">
          لا توجد منتجات متوافقة ضمن هذا التصنيف.
        </div>
      ) : (
        <ul className="space-y-2">
          {data!.products.map((p) => {
            const critical = p.warnings.some((w) => w.severity === 'critical');
            return (
              <li key={p.partId}>
                <button
                  type="button"
                  onClick={() => onOpenDetails(p)}
                  title={p.title}
                  className="group flex w-full items-center gap-3 rounded-2xl border border-slate-800/80 bg-slate-950/70 p-2.5 text-right transition-colors hover:border-emerald-700/40 hover:bg-slate-900/70 focus:border-emerald-700/50 focus:outline-none"
                >
                  {/* category icon */}
                  <span aria-hidden className="grid h-9 w-9 flex-none place-items-center rounded-xl border border-slate-800 bg-slate-900 text-base">
                    {categoryIcon(p.category)}
                  </span>

                  {/* concise title (single line, full title in tooltip/details) + separated meta chips */}
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium leading-snug text-slate-100" dir="auto" title={p.title}>{p.title}</div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px]">
                      {deviceModel ? (
                        <span dir="auto" title={`مذكور لموديل ${deviceModel}`} className="inline-flex max-w-[150px] items-center gap-1 truncate rounded-md border border-emerald-800/40 bg-emerald-950/30 px-1.5 py-0.5 text-emerald-200">
                          <span aria-hidden>✓</span>{deviceModel}
                        </span>
                      ) : null}
                      <span title={p.supplier} className="max-w-[130px] truncate rounded-md border border-slate-800 bg-slate-900 px-1.5 py-0.5 text-slate-300">{p.supplier}</span>
                      {p.sku ? <span dir="ltr" className="max-w-[130px] truncate rounded-md border border-slate-800 bg-slate-900 px-1.5 py-0.5 text-slate-400">{p.sku}</span> : null}
                    </div>
                  </div>

                  {/* status + warning + details affordance */}
                  <div className="flex flex-none items-center gap-2">
                    {critical ? (
                      <span title="يوجد تحذير هام" aria-label="يوجد تحذير هام" className="text-rose-300">⛔</span>
                    ) : p.warnings.length ? (
                      <span title="يوجد تنبيه" aria-label="يوجد تنبيه" className="text-amber-300">⚠</span>
                    ) : null}
                    <CompatibilityStatusBadge status={p.status} size="sm" />
                    <span aria-hidden className="text-slate-600 transition-colors group-hover:text-emerald-300">‹</span>
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {pages > 1 ? (
        <div className="flex items-center justify-center gap-3 pt-1 text-sm">
          <button disabled={page === 0} onClick={() => setPage((p) => Math.max(0, p - 1))} className="rounded-lg border border-slate-700 px-3 py-1 text-slate-300 transition-colors hover:bg-slate-800 disabled:opacity-40 disabled:hover:bg-transparent">السابق</button>
          <span className="text-slate-400">صفحة {page + 1} من {pages}</span>
          <button disabled={page >= pages - 1} onClick={() => setPage((p) => Math.min(pages - 1, p + 1))} className="rounded-lg border border-slate-700 px-3 py-1 text-slate-300 transition-colors hover:bg-slate-800 disabled:opacity-40 disabled:hover:bg-transparent">التالي</button>
        </div>
      ) : null}
    </div>
  );
}

function Tab({ active, onClick, icon, label, count }: { active: boolean; onClick: () => void; icon: string; label: string; count?: number }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
        active
          ? 'border-emerald-500/60 bg-emerald-950/50 text-emerald-100 shadow-sm shadow-emerald-950/40'
          : 'border-slate-700 bg-slate-950 text-slate-300 hover:border-slate-600 hover:bg-slate-900'
      }`}
    >
      <span aria-hidden>{icon}</span>
      <span>{label}</span>
      {typeof count === 'number' ? (
        <span className={`rounded-full px-1.5 text-[10px] ${active ? 'bg-emerald-800/50 text-emerald-100' : 'bg-slate-800 text-slate-400'}`}>{count.toLocaleString('ar-EG')}</span>
      ) : null}
    </button>
  );
}

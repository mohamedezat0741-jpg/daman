import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../../../auth/AuthContext';
import { CompatibilitySearch } from '../../mobile-compatibility/components/CompatibilitySearch';
import { Drawer } from '../../mobile-compatibility/components/Drawer';
import { useCatalogSearch, useDebouncedValue, useLinkProductToDevice } from '../../mobile-compatibility/hooks/useMobileCompatibility';
import { unwrap } from '../../mobile-compatibility/utils/compatibility-ui';

interface LinkRow { id: string; catalog_row_id: string; device_model: string; relation_type: string }

// Compact, collapsible compatibility panel for the product editor. Read + explicit, permission-gated linking. Never
// changes price/stock; linking requires a user action + permission.
export function ProductCompatibilityPanel({ mode, productId }: { mode: 'create' | 'edit'; productId?: string | null }) {
  const navigate = useNavigate();
  const { hasPermission } = useAuth();
  const canLink = hasPermission('mobile_compatibility', 'link_product');
  const canReview = hasPermission('mobile_compatibility', 'review');
  const [linkOpen, setLinkOpen] = useState(false);
  const [query, setQuery] = useState('');
  const search = useCatalogSearch(useDebouncedValue(query, 250));
  const linkMutation = useLinkProductToDevice();

  const links = useQuery({
    queryKey: ['product-compat-links', productId],
    enabled: Boolean(productId),
    queryFn: () => unwrap<{ rows: LinkRow[] }>(window.daman.mobileCompatibilityGetProductLinks({ productId, limit: 50 })),
  });

  if (mode === 'create' || !productId) {
    return (
      <div className="mt-4 rounded-2xl border border-slate-800 bg-slate-950 p-4">
        <div className="mb-1 font-semibold text-slate-200">التوافق مع أجهزة الموبايل</div>
        <p className="text-sm text-slate-500">احفظ المنتج أولاً لإدارة ربط التوافق مع الأجهزة.</p>
      </div>
    );
  }

  const rows = links.data?.rows ?? [];

  return (
    <details className="mt-4 rounded-2xl border border-slate-800 bg-slate-950 p-4" open>
      <summary className="cursor-pointer font-semibold text-slate-200">التوافق مع أجهزة الموبايل</summary>
      <div className="mt-3 space-y-3">
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <span className="rounded-lg border border-slate-800 bg-slate-900 px-3 py-1 text-slate-300">الأجهزة المرتبطة: <b className="text-emerald-300">{rows.length}</b></span>
          <span className="rounded-lg border border-slate-800 bg-slate-900 px-3 py-1 text-slate-300">تحذيرات غير محسومة: <b className="text-amber-300">{rows.filter((r) => r.relation_type === 'needs_review').length}</b></span>
        </div>

        {rows.length ? (
          <ul className="space-y-1">
            {rows.slice(0, 8).map((r) => (
              <li key={r.id} className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-900/60 px-3 py-1.5 text-sm">
                <span className="text-slate-200">{r.device_model || r.catalog_row_id}</span>
                <span className="text-xs text-slate-400">{relationAr(r.relation_type)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-slate-500">لا توجد أجهزة مرتبطة بعد.</p>
        )}

        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => navigate('/mobile-compatibility')} className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-200 hover:bg-slate-800">فتح مركز التوافق</button>
          {canLink ? <button type="button" onClick={() => setLinkOpen(true)} className="rounded-xl border border-emerald-700/50 bg-emerald-950/40 px-3 py-2 text-sm text-emerald-100 hover:bg-emerald-900/40">ربط المنتج بجهاز</button> : null}
          {canReview ? (
            <button
              type="button"
              onClick={() => { setLinkOpen(true); }}
              className="rounded-xl border border-amber-700/50 bg-amber-950/30 px-3 py-2 text-sm text-amber-100 hover:bg-amber-900/30"
            >
              إرسال للمراجعة
            </button>
          ) : null}
        </div>
      </div>

      <Drawer open={linkOpen} onClose={() => setLinkOpen(false)} title="ربط المنتج بجهاز">
        <div className="space-y-3">
          <p className="text-sm text-slate-400">ابحث عن الجهاز ثم اختره لإنشاء الربط.</p>
          <CompatibilitySearch
            query={query}
            onQueryChange={setQuery}
            results={search.data}
            isLoading={search.isFetching}
            onSelectDevice={(d) => {
              linkMutation.mutate(
                { productId, catalogRowId: d.catalogRowId, deviceModel: d.commercialModel, relationType: 'compatible' },
                { onSuccess: () => { setQuery(''); links.refetch(); } },
              );
            }}
            onSelectProduct={() => { /* products not linkable to products here */ }}
          />
          {linkMutation.isError ? <div className="rounded-lg border border-rose-700/40 bg-rose-950/20 p-2 text-sm text-rose-100">{(linkMutation.error as Error).message}</div> : null}
          {linkMutation.isSuccess ? <div className="rounded-lg border border-emerald-700/40 bg-emerald-950/20 p-2 text-sm text-emerald-100">تم إنشاء الربط.</div> : null}
        </div>
      </Drawer>
    </details>
  );
}

function relationAr(r: string): string {
  return { compatible: 'متوافق', incompatible: 'غير متوافق', needs_review: 'يحتاج مراجعة' }[r] ?? r;
}

import { useState } from 'react';
import { useAuth } from '../../../auth/AuthContext';
import { CompatibilitySearch } from '../../mobile-compatibility/components/CompatibilitySearch';
import { CompatibilityWarnings } from '../../mobile-compatibility/components/CompatibilityWarnings';
import { useCatalogSearch, useDebouncedValue } from '../../mobile-compatibility/hooks/useMobileCompatibility';
import { unwrap, type DeviceHit, type CompatibilityWarning } from '../../mobile-compatibility/utils/compatibility-ui';

interface CheckResult {
  status: 'compatible' | 'incompatible' | 'needs_review' | 'unknown';
  relationType: string | null;
  deviceModel: string;
  warnings: CompatibilityWarning[];
}

const STATUS_AR: Record<CheckResult['status'], { label: string; cls: string }> = {
  compatible: { label: 'متوافق', cls: 'border-emerald-600/50 bg-emerald-950/40 text-emerald-200' },
  incompatible: { label: 'غير متوافق', cls: 'border-rose-600/50 bg-rose-950/40 text-rose-200' },
  needs_review: { label: 'يحتاج مراجعة', cls: 'border-violet-600/50 bg-violet-950/30 text-violet-200' },
  unknown: { label: 'غير مؤكد', cls: 'border-slate-600/60 bg-slate-800/60 text-slate-200' },
};

// Optional, NON-BLOCKING POS helper. No device selected -> POS flow is untouched. Selecting a device lets the
// operator check a product before adding it: UNKNOWN/NEEDS_REVIEW require an explicit acknowledgment; INCOMPATIBLE
// requires override permission. It never auto-adds, never changes price/stock, never creates an invoice.
export function PosCompatibilityHelper() {
  const { hasPermission } = useAuth();
  const canOverride = hasPermission('mobile_compatibility', 'override_warning');
  const [open, setOpen] = useState(false);
  const [device, setDevice] = useState<DeviceHit | null>(null);
  const [query, setQuery] = useState('');
  const search = useCatalogSearch(useDebouncedValue(query, 250));
  const [productId, setProductId] = useState('');
  const [result, setResult] = useState<CheckResult | null>(null);
  const [checking, setChecking] = useState(false);
  const [acknowledged, setAcknowledged] = useState(false);

  async function check() {
    if (!device || !productId.trim()) return;
    setChecking(true);
    setAcknowledged(false);
    try {
      const r = await unwrap<CheckResult>(
        window.daman.mobileCompatibilityCheckProductForDevice({ productId: productId.trim(), catalogRowId: device.catalogRowId }),
      );
      setResult(r);
    } catch {
      setResult(null);
    } finally {
      setChecking(false);
    }
  }

  const needsAck = result && result.status !== 'compatible';
  const blockedByPermission = result?.status === 'incompatible' && !canOverride;

  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-950/70">
      <button type="button" onClick={() => setOpen((v) => !v)} className="flex w-full items-center justify-between px-4 py-2.5 text-sm font-semibold text-slate-200" aria-expanded={open}>
        <span>مساعد التوافق مع جهاز العميل <span className="text-xs font-normal text-slate-500">(اختياري)</span></span>
        <span aria-hidden>{open ? '▾' : '▸'}</span>
      </button>
      {open ? (
        <div className="space-y-3 border-t border-slate-800 p-4">
          {!device ? (
            <>
              <p className="text-xs text-slate-500">اختر جهاز العميل لتفعيل فحص التوافق (لا يؤثر على البيع العادي).</p>
              <CompatibilitySearch query={query} onQueryChange={setQuery} results={search.data} isLoading={search.isFetching} onSelectDevice={(d) => { setDevice(d); setQuery(d.commercialModel); setResult(null); }} onSelectProduct={() => {}} />
            </>
          ) : (
            <>
              <div className="flex items-center justify-between rounded-lg border border-sky-700/40 bg-sky-950/20 px-3 py-2 text-sm">
                <span className="text-sky-100">جهاز العميل: <b>{device.commercialModel}</b>{device.networkVariant ? ` · ${device.networkVariant}` : ''}</span>
                <button type="button" onClick={() => { setDevice(null); setResult(null); setQuery(''); }} className="text-xs text-slate-400 hover:text-slate-200">تغيير</button>
              </div>
              <div className="flex items-center gap-2">
                <input value={productId} onChange={(e) => setProductId(e.target.value)} dir="ltr" placeholder="مُعرّف/كود المنتج" className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100" />
                <button type="button" onClick={check} disabled={checking || !productId.trim()} className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-200 disabled:opacity-50">{checking ? '...' : 'فحص'}</button>
              </div>

              {result ? (
                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    <span className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium ${STATUS_AR[result.status].cls}`}>{STATUS_AR[result.status].label}</span>
                  </div>
                  <CompatibilityWarnings warnings={result.warnings} title="" />
                  {needsAck ? (
                    blockedByPermission ? (
                      <div className="rounded-lg border border-rose-700/50 bg-rose-950/30 p-2 text-xs text-rose-100">هذا المنتج غير متوافق — يتطلب تجاوز التحذير صلاحية مشرف.</div>
                    ) : acknowledged ? (
                      <div className="rounded-lg border border-emerald-700/40 bg-emerald-950/20 p-2 text-xs text-emerald-100">تم الإقرار بالمخاطرة — يمكنك متابعة البيع يدويًا.</div>
                    ) : (
                      <button type="button" onClick={() => setAcknowledged(true)} className="w-full rounded-lg border border-amber-700/50 bg-amber-950/30 px-3 py-2 text-xs text-amber-100">أُقر بالمخاطرة ومتابعة البيع</button>
                    )
                  ) : (
                    <div className="rounded-lg border border-emerald-700/40 bg-emerald-950/20 p-2 text-xs text-emerald-100">المنتج متوافق مع الجهاز المختار.</div>
                  )}
                </div>
              ) : null}
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}

import { useMemo, useState } from 'react';
import { ModuleShell } from '../common/ModuleShell';
import { useAuth } from '../../auth/AuthContext';
import { CompatibilitySearch } from './components/CompatibilitySearch';
import { DeviceSummary } from './components/DeviceSummary';
import { CompatibleProductsList } from './components/CompatibleProductsList';
import { CompatibilityWarnings } from './components/CompatibilityWarnings';
import { CompatibilityDetailsDrawer } from './components/CompatibilityDetailsDrawer';
import { WorkshopVerificationDrawer } from './components/WorkshopVerificationDrawer';
import { LinkProductDrawer } from './components/LinkProductDrawer';
import { useCatalogSearch, useCompatibilityWarnings, useDebouncedValue, useDeviceProfile } from './hooks/useMobileCompatibility';
import type { DeviceHit, ProductResult } from './utils/compatibility-ui';

export function MobileCompatibilityPage() {
  const { hasPermission } = useAuth();
  const canReview = hasPermission('mobile_compatibility', 'review');
  const canLink = hasPermission('mobile_compatibility', 'link_product');

  const [query, setQuery] = useState('');
  const debouncedQuery = useDebouncedValue(query, 250);
  const search = useCatalogSearch(debouncedQuery);

  const [device, setDevice] = useState<DeviceHit | null>(null);
  const profile = useDeviceProfile(device?.catalogRowId ?? null);
  const deviceWarnings = useCompatibilityWarnings(device?.catalogRowId ?? null, null);

  const [detailsProduct, setDetailsProduct] = useState<ProductResult | null>(null);
  const [workshopProduct, setWorkshopProduct] = useState<ProductResult | null>(null);
  const [workshopOpen, setWorkshopOpen] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);

  const readModelUnavailable = search.data?.available === false || profile.data?.available === false;

  const categories = useMemo(() => profile.data?.categories ?? [], [profile.data]);

  function selectDevice(d: DeviceHit) {
    setDevice(d);
    setQuery(d.commercialModel);
    setDetailsProduct(null);
  }
  function selectProduct(p: ProductResult) {
    setDetailsProduct(p);
  }

  return (
    <ModuleShell title="مركز توافق الموبايلات" subtitle="ابحث عن جهاز أو قطعة، واطّلع على المنتجات المتوافقة وحالة التحقق والتحذيرات، وسجّل الفحص الفني — بشكل آمن ودون اعتماد ادعاءات المورّدين تلقائيًا.">
      {readModelUnavailable ? (
        <div className="rounded-2xl border border-amber-700/40 bg-amber-950/20 p-4 text-sm text-amber-100">
          كتالوج التوافق غير متاح على هذا الجهاز بعد. شغّل بناء نموذج القراءة لعرض البيانات.
        </div>
      ) : null}

      {/* 1) البحث الذكي */}
      <section aria-label="البحث الذكي" className="mb-5">
        <CompatibilitySearch
          query={query}
          onQueryChange={setQuery}
          results={search.data}
          isLoading={search.isFetching}
          onSelectDevice={selectDevice}
          onSelectProduct={selectProduct}
        />
      </section>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="space-y-5">
          {/* 2) بيانات الجهاز */}
          <section aria-label="بيانات الجهاز">
            <SectionTitle>بيانات الجهاز</SectionTitle>
            <DeviceSummary
              profile={profile.data}
              loading={Boolean(device) && profile.isLoading}
              warningsCount={deviceWarnings.data?.warnings?.length ?? 0}
            />
          </section>

          {/* 3) المنتجات المتوافقة */}
          {device ? (
            <section aria-label="المنتجات المتوافقة">
              <SectionTitle>المنتجات المتوافقة</SectionTitle>
              <CompatibleProductsList catalogRowId={device.catalogRowId} deviceModel={device.commercialModel} categories={categories} onOpenDetails={selectProduct} />
            </section>
          ) : null}
        </div>

        {/* side column: 4) التحذيرات + 5) مراجعة فنية */}
        <aside className="space-y-5 xl:sticky xl:top-2 xl:self-start">
          <section aria-label="التحذيرات والاختلافات">
            <SectionTitle>التحذيرات والاختلافات</SectionTitle>
            {device ? (
              (deviceWarnings.data?.warnings?.length ?? 0) > 0 ? (
                <CompatibilityWarnings warnings={deviceWarnings.data!.warnings} title="" />
              ) : (
                <div className="rounded-2xl border border-slate-800 bg-slate-950/60 p-3.5 text-xs text-slate-400">
                  لا توجد تحذيرات عامة لهذا الجهاز. افتح منتجًا لعرض تحذيراته الخاصة.
                </div>
              )
            ) : (
              <div className="rounded-2xl border border-dashed border-slate-700 bg-slate-950/60 p-3.5 text-center text-xs text-slate-500">
                اختر جهازًا لعرض التحذيرات.
              </div>
            )}
          </section>

          <section aria-label="مراجعة فنية">
            <SectionTitle>مراجعة فنية</SectionTitle>
            <div className="rounded-2xl border border-slate-800 bg-slate-950/60 p-3.5 text-sm">
              {device ? (
                <div className="mb-2 flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-900/60 px-2.5 py-1.5 text-xs">
                  <span aria-hidden className="text-emerald-300">🔧</span>
                  <span className="truncate text-slate-200">لجهاز: <b className="text-slate-100">{device.commercialModel}</b></span>
                </div>
              ) : null}
              <p className="text-xs leading-5 text-slate-400">سجّل نتيجة فحص الورشة لقطعة على هذا الجهاز — دون اعتماد ادعاء المورّد تلقائيًا.</p>
              <button
                type="button"
                disabled={!device || !canReview}
                onClick={() => { setWorkshopProduct(null); setWorkshopOpen(true); }}
                className="mt-2.5 w-full rounded-xl border border-emerald-700/50 bg-emerald-950/40 px-3 py-2 text-sm font-medium text-emerald-100 transition-colors hover:bg-emerald-900/40 disabled:opacity-40 disabled:hover:bg-emerald-950/40"
              >
                فتح نموذج الفحص الفني
              </button>
              {!canReview ? <p className="mt-2 text-[11px] text-slate-500">يتطلب صلاحية «مراجعة فنية».</p> : null}
            </div>
          </section>
        </aside>
      </div>

      <CompatibilityDetailsDrawer
        product={detailsProduct}
        onClose={() => setDetailsProduct(null)}
        onWorkshop={(p) => { setWorkshopProduct(p); setWorkshopOpen(true); }}
        onLink={() => setLinkOpen(true)}
        canReview={canReview}
        canLink={canLink}
      />
      <WorkshopVerificationDrawer
        open={workshopOpen}
        onClose={() => setWorkshopOpen(false)}
        catalogRowId={device?.catalogRowId ?? ''}
        deviceModel={device?.commercialModel ?? ''}
        product={workshopProduct}
      />
      <LinkProductDrawer
        open={linkOpen}
        onClose={() => setLinkOpen(false)}
        catalogRowId={device?.catalogRowId ?? ''}
        deviceModel={device?.commercialModel ?? ''}
      />
    </ModuleShell>
  );
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return <h3 className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-emerald-300/70">{children}</h3>;
}

export default MobileCompatibilityPage;

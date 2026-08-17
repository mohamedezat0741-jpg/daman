import { useState } from 'react';
import type { DeviceProfileResult } from '../utils/compatibility-ui';

export function DeviceSummary({ profile, loading, warningsCount = 0 }: { profile?: DeviceProfileResult; loading: boolean; warningsCount?: number }) {
  const [showTech, setShowTech] = useState(false);
  if (loading) {
    return <div className="h-24 animate-pulse rounded-2xl border border-slate-800 bg-slate-950/70" />;
  }
  if (!profile?.device) {
    return (
      <div className="rounded-2xl border border-dashed border-slate-700 bg-slate-950/60 p-6 text-center text-sm text-slate-500">
        اختر جهازًا من البحث لعرض بياناته والمنتجات المتوافقة.
      </div>
    );
  }
  const d = profile.device;
  return (
    <div className="rounded-2xl border border-slate-800 bg-gradient-to-l from-slate-950/90 to-slate-900/70 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[11px] font-medium tracking-wide text-slate-500">{d.brand}</div>
          <h3 className="mt-0.5 truncate text-2xl font-bold leading-tight text-slate-50">{d.commercialModel}</h3>
          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
            {d.networkVariant ? (
              <span className="rounded-md border border-sky-700/50 bg-sky-950/40 px-1.5 py-0.5 font-semibold text-sky-200">{d.networkVariant}</span>
            ) : null}
            {d.modelCodes.slice(0, 3).map((c) => (
              <span key={c} dir="ltr" className="rounded-md border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-slate-300">{c}</span>
            ))}
          </div>
        </div>

        {/* compact inline summary (replaces isolated metric boxes) */}
        <div className="flex items-stretch gap-2">
          <Metric label="ادعاءات التوافق" value={profile.totalClaims} tone="emerald" />
          <Metric label="فئات المنتجات" value={profile.categories.length} tone="slate" />
          <Metric label="التحذيرات" value={warningsCount} tone={warningsCount ? 'amber' : 'slate'} />
        </div>
      </div>

      <button
        type="button"
        onClick={() => setShowTech((v) => !v)}
        className="mt-3 text-[11px] text-emerald-300/70 transition-colors hover:text-emerald-200"
        aria-expanded={showTech}
      >
        {showTech ? '▾ إخفاء التفاصيل الفنية' : '▸ التفاصيل الفنية'}
      </button>
      {showTech ? (
        <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1.5 rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-[11px] md:grid-cols-3">
          <Tech k="متغير الشبكة" v={d.networkVariant || '—'} />
          <Tech k="أكواد الموديل" v={d.modelCodes.join('، ') || '—'} ltr />
          <Tech k="معرّف الكتالوج" v={d.catalogRowId} ltr />
        </dl>
      ) : null}
    </div>
  );
}

function Metric({ label, value, tone }: { label: string; value: number; tone: 'emerald' | 'slate' | 'amber' }) {
  const color = tone === 'emerald' ? 'text-emerald-300' : tone === 'amber' ? 'text-amber-300' : 'text-slate-200';
  return (
    <div className="flex min-w-[78px] flex-col items-center justify-center rounded-xl border border-slate-800 bg-slate-950/70 px-2.5 py-1.5">
      <div className={`text-lg font-bold leading-none ${color}`}>{value.toLocaleString('ar-EG')}</div>
      <div className="mt-1 text-[10px] leading-tight text-slate-500">{label}</div>
    </div>
  );
}

function Tech({ k, v, ltr = false }: { k: string; v: string; ltr?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-slate-500">{k}</dt>
      <dd className="mt-0.5 truncate text-slate-200" dir={ltr ? 'ltr' : undefined} title={v}>{v}</dd>
    </div>
  );
}

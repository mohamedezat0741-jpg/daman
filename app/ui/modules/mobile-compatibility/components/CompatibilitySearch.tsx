import { useMemo, useRef, useState } from 'react';
import type { SearchResults, DeviceHit, ProductResult } from '../utils/compatibility-ui';
import { CompatibilityStatusBadge } from './CompatibilityStatusBadge';

type FlatItem =
  | { kind: 'device'; device: DeviceHit }
  | { kind: 'product'; product: ProductResult };

function highlight(text: string, query: string) {
  const q = query.trim();
  if (!q) return text;
  const idx = text.toLowerCase().indexOf(q.toLowerCase());
  if (idx < 0) return text;
  return (
    <>
      {text.slice(0, idx)}
      <mark className="rounded bg-emerald-500/30 px-0.5 text-emerald-100">{text.slice(idx, idx + q.length)}</mark>
      {text.slice(idx + q.length)}
    </>
  );
}

export function CompatibilitySearch({
  query,
  onQueryChange,
  results,
  isLoading,
  onSelectDevice,
  onSelectProduct,
}: {
  query: string;
  onQueryChange: (v: string) => void;
  results?: SearchResults;
  isLoading: boolean;
  onSelectDevice: (d: DeviceHit) => void;
  onSelectProduct: (p: ProductResult) => void;
}) {
  const [active, setActive] = useState(0);
  const [open, setOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const flat = useMemo<FlatItem[]>(() => {
    if (!results) return [];
    return [
      ...results.devices.map((device) => ({ kind: 'device', device }) as FlatItem),
      ...results.products.map((product) => ({ kind: 'product', product }) as FlatItem),
    ];
  }, [results]);

  const productGroups = useMemo(() => {
    const groups = new Map<string, ProductResult[]>();
    (results?.products ?? []).forEach((p) => {
      const arr = groups.get(p.categoryLabelAr) ?? [];
      arr.push(p);
      groups.set(p.categoryLabelAr, arr);
    });
    return groups;
  }, [results]);

  function choose(item: FlatItem) {
    setOpen(false);
    if (item.kind === 'device') onSelectDevice(item.device);
    else onSelectProduct(item.product);
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (!open || flat.length === 0) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(a + 1, flat.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
    else if (e.key === 'Enter') { e.preventDefault(); if (flat[active]) choose(flat[active]); }
    else if (e.key === 'Escape') { setOpen(false); }
  }

  const showPanel = open && query.trim().length >= 1;
  let runningIndex = 0;

  return (
    <div className="relative">
      <label className="sr-only" htmlFor="compat-search">البحث الذكي</label>
      <div className="flex items-center gap-2 rounded-2xl border border-slate-700 bg-slate-950 px-4 py-3 focus-within:border-emerald-600/70">
        <span aria-hidden className="text-slate-400">🔍</span>
        <input
          id="compat-search"
          ref={inputRef}
          value={query}
          onChange={(e) => { onQueryChange(e.target.value); setOpen(true); setActive(0); }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
          placeholder="ابحث بالاسم العربي/الإنجليزي، كود الموديل، SKU، أو عنوان المنتج…  مثال: سامسونج A14 · SM-A145F · شاشة A12"
          className="w-full bg-transparent text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none"
          autoComplete="off"
          role="combobox"
          aria-expanded={showPanel}
          aria-controls="compat-search-results"
        />
        {isLoading ? <span className="text-xs text-slate-500">جارٍ البحث…</span> : null}
      </div>

      {showPanel ? (
        <div
          id="compat-search-results"
          role="listbox"
          className="absolute z-20 mt-2 max-h-[60vh] w-full overflow-auto rounded-2xl border border-slate-700 bg-slate-950/98 p-2 shadow-2xl shadow-black/40"
        >
          {isLoading && !results ? (
            <div className="space-y-2 p-2">
              {[0, 1, 2].map((i) => <div key={i} className="h-8 animate-pulse rounded-lg bg-slate-800/70" />)}
            </div>
          ) : flat.length === 0 ? (
            <div className="p-4 text-center text-sm text-slate-500">لا نتائج مطابقة. جرّب اسمًا أو كود موديل مختلفًا.</div>
          ) : (
            <>
              {results && results.devices.length > 0 ? (
                <Group label="الأجهزة">
                  {results.devices.map((d) => {
                    const idx = runningIndex++;
                    return (
                      <Row key={d.catalogRowId} activeRow={idx === active} onClick={() => choose({ kind: 'device', device: d })}>
                        <span className="font-medium text-slate-100">{highlight(d.commercialModel, query)}</span>
                        <span className="text-xs text-slate-400">{d.brand}{d.networkVariant ? ` · ${d.networkVariant}` : ''} · {d.productClaimCount} ادعاء</span>
                      </Row>
                    );
                  })}
                </Group>
              ) : null}
              {[...productGroups.entries()].map(([label, items]) => (
                <Group key={label} label={label}>
                  {items.map((p) => {
                    const idx = runningIndex++;
                    return (
                      <Row key={p.partId} activeRow={idx === active} onClick={() => choose({ kind: 'product', product: p })}>
                        <span className="font-medium text-slate-100">{highlight(p.title, query)}</span>
                        <span className="flex items-center gap-2 text-xs text-slate-400">
                          <span>{p.supplier}</span>
                          <CompatibilityStatusBadge status={p.status} size="sm" />
                        </span>
                      </Row>
                    );
                  })}
                </Group>
              ))}
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}

function Group({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="mb-1">
      <div className="px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-emerald-300/70">{label}</div>
      {children}
    </div>
  );
}

function Row({ activeRow, onClick, children }: { activeRow: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      role="option"
      aria-selected={activeRow}
      onClick={onClick}
      className={`flex w-full flex-col items-start gap-0.5 rounded-lg px-3 py-2 text-right ${activeRow ? 'bg-emerald-950/40' : 'hover:bg-slate-800/60'}`}
    >
      {children}
    </button>
  );
}

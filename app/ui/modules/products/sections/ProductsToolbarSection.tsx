import { formatCount, formatMoney } from '../shared';

type ProductsToolbarSectionProps = {
  count: number;
  qty: number;
  retailValue: number;
  search: string;
  busy: 'analyze' | 'import' | 'export' | 'save' | null;
  message: string;
  canCreateProduct: boolean;
  onSearchChange: (value: string) => void;
  onAnalyze: () => void;
  onImport: () => void;
  onExport: () => void;
  onOpenCreateProduct: () => void;
};

export function ProductsToolbarSection(props: ProductsToolbarSectionProps) {
  const {
    count,
    qty,
    retailValue,
    search,
    busy,
    message,
    canCreateProduct,
    onSearchChange,
    onAnalyze,
    onImport,
    onExport,
    onOpenCreateProduct
  } = props;

  return (
    <>
      <div className="flex flex-col gap-4 rounded-2xl border border-slate-800 bg-slate-900 p-5 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h2 className="text-2xl font-bold">المنتجات</h2>
          <p className="text-sm text-slate-400">إدارة كتالوج المنتجات: البحث، الإضافة، الاستيراد والتصدير.</p>
        </div>
        <div className="grid gap-3 md:grid-cols-3">
          <div className="rounded-xl border border-slate-800 bg-slate-950 px-4 py-3 text-center"><div className="text-xs text-slate-400">عدد الأصناف</div><div className="text-xl font-bold">{formatCount(count)}</div></div>
          <div className="rounded-xl border border-slate-800 bg-slate-950 px-4 py-3 text-center"><div className="text-xs text-slate-400">إجمالي الكمية</div><div className="text-xl font-bold">{formatCount(qty)}</div></div>
          <div className="rounded-xl border border-slate-800 bg-slate-950 px-4 py-3 text-center"><div className="text-xs text-slate-400">قيمة البيع</div><div className="text-xl font-bold">{formatMoney(retailValue)}</div></div>
        </div>
      </div>

      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <input className="w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 outline-none md:max-w-md" placeholder="ابحث بالاسم أو SKU أو الباركود" value={search} onChange={(e) => onSearchChange(e.target.value)} />
        <div className="flex flex-wrap gap-2">
          {canCreateProduct ? <button className="rounded-xl bg-emerald-600 px-4 py-3 font-semibold text-white hover:bg-emerald-500" onClick={onOpenCreateProduct}>إضافة منتج جديد</button> : null}
          <button className="rounded-xl bg-amber-600 px-4 py-3 font-semibold hover:bg-amber-500 disabled:opacity-60" onClick={onAnalyze} disabled={busy !== null}>فحص ملفات الاستيراد</button>
          <button className="rounded-xl bg-sky-600 px-4 py-3 font-semibold hover:bg-sky-500 disabled:opacity-60" onClick={onImport} disabled={busy !== null}>استيراد المنتجات</button>
          <button className="rounded-xl bg-slate-700 px-4 py-3 font-semibold hover:bg-slate-600 disabled:opacity-60" onClick={onExport} disabled={busy !== null}>تصدير الجرد</button>
        </div>
      </div>

      {message ? <div className="rounded-xl border border-slate-800 bg-slate-950 px-4 py-3 text-sm text-slate-300">{message}</div> : null}
    </>
  );
}

import type { CartLine } from '../../shared';
import { formatMoney } from '../../shared';

type Props = {
  lines: CartLine[];
  totalItems: number;
  onQtyChange: (lineId: string, qty: number) => void;
  onDiscountChange: (lineId: string, discount: number) => void;
  onQuickDiscount: (lineId: string, value: number) => void;
  onRemove: (lineId: string) => void;
};

export function CartPanel({ lines, totalItems, onQtyChange, onRemove }: Props) {
  const subtotal = lines.reduce((sum, line) => sum + line.qty * line.price, 0);
  const discount = lines.reduce((sum, line) => sum + (line.discount || 0), 0);
  const total = Math.max(0, subtotal - discount);

  return (
    <section className="flex min-h-[650px] flex-col rounded-[28px] border border-slate-800 bg-slate-950/95 p-4 shadow-2xl shadow-black/20">
      <div className="mb-4 flex items-center justify-between">
        <h2 className="flex items-center gap-2 text-2xl font-black text-white">السلة <span className="text-slate-500">🛒</span></h2>
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 px-4 py-2 text-xs text-slate-300">
          {lines.length} صنف • {totalItems} قطعة
        </div>
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)_88px_105px_38px] rounded-2xl border border-slate-800 bg-slate-900/70 px-3 py-3 text-xs font-bold text-slate-400">
        <div className="text-right">الصنف</div>
        <div className="text-center">الكمية</div>
        <div className="text-center">الإجمالي</div>
        <div />
      </div>

      <div className="mt-2 min-h-0 flex-1 overflow-y-auto pr-1">
        {lines.length ? (
          <div className="divide-y divide-slate-800/80">
            {lines.map((line) => {
              const rowTotal = Math.max(0, line.qty * line.price - (line.discount || 0));
              return (
                <div key={line.id} className="grid grid-cols-[minmax(0,1fr)_88px_105px_38px] items-center gap-2 py-3">
                  <div className="min-w-0 text-right">
                    <div className="truncate text-sm font-black text-white" title={line.name}>{line.name}</div>
                    <div className="mt-1 flex flex-wrap gap-2 text-[11px] text-slate-500">
                      <span>{line.sku || '—'}</span>
                      <span>{formatMoney(line.price)}</span>
                      {line.discount ? <span className="text-amber-300">خصم {formatMoney(line.discount)}</span> : null}
                    </div>
                    <div className="mt-1 truncate text-[11px] text-cyan-300" title={line.bestPickLocationName || line.bestPickLocationCode || ''}>
                      {line.bestPickLocationCode ? `المكان: ${line.bestPickLocationCode}` : 'المكان غير محدد'}
                    </div>
                  </div>
                  <div className="flex items-center justify-center gap-1 rounded-xl border border-slate-800 bg-slate-900/60 p-1">
                    <button type="button" onClick={() => onQtyChange(line.id, Math.max(1, line.qty - 1))} className="h-7 w-7 rounded-lg border border-slate-700 text-slate-300 hover:bg-slate-800">−</button>
                    <span className="w-6 text-center text-sm font-black text-white">{line.qty}</span>
                    <button type="button" onClick={() => onQtyChange(line.id, line.qty + 1)} className="h-7 w-7 rounded-lg border border-slate-700 text-slate-300 hover:bg-slate-800">+</button>
                  </div>
                  <div className="text-center text-sm font-black text-white">{formatMoney(rowTotal)}</div>
                  <button type="button" onClick={() => onRemove(line.id)} className="h-9 w-9 rounded-xl border border-rose-900/50 bg-rose-950/20 text-rose-300 hover:bg-rose-900/30">×</button>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="mt-3 flex h-[340px] flex-col items-center justify-center rounded-3xl border border-dashed border-slate-800 bg-slate-900/35 text-center">
            <div className="text-5xl opacity-40">🛒</div>
            <div className="mt-4 text-xl font-black text-white">السلة فارغة</div>
            <div className="mt-2 text-sm text-slate-500">اضغط على منتج لإضافته مباشرة.</div>
          </div>
        )}
      </div>

      <div className="mt-4 rounded-3xl border border-slate-800 bg-slate-900/65 p-4">
        <div className="grid grid-cols-3 gap-3 text-center">
          <div className="rounded-2xl border border-slate-800 bg-slate-950/70 p-3">
            <div className="text-xs text-slate-500">الأصناف</div>
            <div className="mt-1 text-xl font-black text-white">{lines.length}</div>
          </div>
          <div className="rounded-2xl border border-slate-800 bg-slate-950/70 p-3">
            <div className="text-xs text-slate-500">الخصم</div>
            <div className="mt-1 text-xl font-black text-amber-300">{formatMoney(discount)}</div>
          </div>
          <div className="rounded-2xl border border-emerald-800/40 bg-emerald-950/20 p-3">
            <div className="text-xs text-slate-400">الإجمالي</div>
            <div className="mt-1 text-xl font-black text-emerald-300">{formatMoney(total)}</div>
          </div>
        </div>
      </div>
    </section>
  );
}

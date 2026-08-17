import { useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { RefundMethod, ReturnableSaleItem, SaleDetailsPayload, SaleListRow } from '../../../../../shared/types/ipc';
import { formatMoney } from '../../shared';

// Stable idempotency key per return submission attempt. The key is regenerated only when the return content
// (sale + selected lines/qtys + refund method) changes, so a retry of the SAME submission reuses it and the
// server replays instead of creating a duplicate return/refund. crypto.randomUUID with a safe fallback.
function makeReturnIdempotencyToken(): string {
  const uuid = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
  return uuid;
}

type Props = {
  actorUserId: string;
  onStatus: (tone: 'success' | 'warning' | 'error' | 'neutral', message: string) => void;
};

function ensureOk<T>(result: { ok: boolean; data?: T; error?: string }) {
  if (!result.ok) throw new Error(result.error || 'حدث خطأ غير متوقع');
  return result.data as T;
}

function lineUnitPrice(item: ReturnableSaleItem) {
  return Number(item.qty || 0) > 0 ? Number(item.lineTotal || 0) / Number(item.qty || 1) : 0;
}

export function PosReturnsWorkspace({ actorUserId, onStatus }: Props) {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [selectedSaleId, setSelectedSaleId] = useState('');
  const [refundMethod, setRefundMethod] = useState<RefundMethod>('cash');
  const [selectedItems, setSelectedItems] = useState<Record<string, number>>({});
  const returnIntentRef = useRef<{ fingerprint: string; idempotencyKey: string } | null>(null);

  // Resolve a stable idempotency key: same fingerprint -> same key (retry-safe); changed content -> new key.
  const resolveReturnIdempotencyKey = (saleId: string, fingerprint: string): string => {
    if (returnIntentRef.current?.fingerprint !== fingerprint) {
      returnIntentRef.current = { fingerprint, idempotencyKey: `return-${saleId}-${makeReturnIdempotencyToken()}` };
    }
    return returnIntentRef.current.idempotencyKey;
  };

  const salesQuery = useQuery<SaleListRow[]>({
    queryKey: ['pos-returns-sales', search],
    queryFn: async () => ensureOk<SaleListRow[]>(await window.daman.listSales(search))
  });

  const detailsQuery = useQuery<SaleDetailsPayload>({
    enabled: !!selectedSaleId,
    queryKey: ['pos-return-sale-details', selectedSaleId],
    queryFn: async () => ensureOk<SaleDetailsPayload>(await window.daman.getSaleDetails(selectedSaleId))
  });

  const items = detailsQuery.data?.items ?? [];
  const selectedSummary = useMemo(() => items.reduce((acc, item) => {
    const qty = Number(selectedItems[item.id] ?? 0);
    if (qty <= 0) return acc;
    acc.count += qty;
    acc.total += lineUnitPrice(item) * qty;
    return acc;
  }, { count: 0, total: 0 }), [items, selectedItems]);

  const sendInvoiceMutation = useMutation({
    mutationFn: async (saleId: string) => {
      const result = await window.daman.sendInvoiceWhatsApp(saleId, actorUserId);
      if (!result.ok) throw new Error(result.error || 'فشل إرسال الفاتورة عبر واتساب');
      return saleId;
    },
    onSuccess: () => onStatus('success', 'تم إرسال الفاتورة عبر واتساب.'),
    onError: (error) => onStatus('error', (error as Error).message)
  });

  const returnMutation = useMutation({
    mutationFn: async () => {
      if (!detailsQuery.data?.sale || !items.length) throw new Error('اختر فاتورة أولًا');
      if (!actorUserId) throw new Error('جلسة المستخدم غير متاحة');
      const payload = items.map((item) => {
        const qty = Number(selectedItems[item.id] ?? 0);
        if (qty <= 0) return null;
        return { saleItemId: item.id, qty, refundTotal: Number((lineUnitPrice(item) * qty).toFixed(2)) };
      }).filter((item): item is { saleItemId: string; qty: number; refundTotal: number } => Boolean(item));
      if (!payload.length) throw new Error('اختر عنصرًا واحدًا على الأقل وحدد كمية صالحة');
      const saleId = detailsQuery.data.sale.id;
      const fingerprint = `${saleId}|${refundMethod}|${payload.map((line) => `${line.saleItemId}:${line.qty}:${line.refundTotal}`).sort().join(',')}`;
      const idempotencyKey = resolveReturnIdempotencyKey(saleId, fingerprint);
      return ensureOk(await window.daman.createReturn({
        saleId,
        customerId: detailsQuery.data.sale.customerId,
        userId: actorUserId,
        refundMethod,
        walletId: refundMethod === 'wallet' ? 'wallet-main' : undefined,
        cashboxId: 'cashbox-main',
        idempotencyKey,
        items: payload
      }));
    },
    onSuccess: async () => {
      onStatus('success', 'تم تسجيل المرتجع بنجاح.');
      setSelectedItems({});
      await queryClient.invalidateQueries({ queryKey: ['pos-return-sale-details', selectedSaleId] });
    },
    onError: (error) => onStatus('error', (error as Error).message)
  });

  return (
    <section className="rounded-[28px] border border-slate-800 bg-slate-950/95 p-4 shadow-2xl shadow-black/20">
      <div className="mb-4 flex items-start justify-between gap-3">
        <div>
          <div className="text-xs font-semibold tracking-[0.22em] text-amber-300/80">RETURNS WORKFLOW</div>
          <h3 className="mt-2 text-xl font-bold text-white">مسار المرتجعات</h3>
          <p className="mt-1 text-sm text-slate-400">بحث عن فاتورة، اختيار العناصر المرتجعة، ثم اعتماد المرتجع أو إرسال الفاتورة واتساب.</p>
        </div>
        <select value={refundMethod} onChange={(e) => setRefundMethod(e.target.value as RefundMethod)} className="rounded-2xl border border-slate-700 bg-slate-900 px-4 py-3 text-sm text-slate-100">
          <option value="cash">استرجاع نقدي</option>
          <option value="wallet">استرجاع إلى محفظة</option>
          <option value="credit">رد إلى رصيد العميل</option>
        </select>
      </div>

      <div className="grid gap-4 xl:grid-cols-[340px_minmax(0,1fr)]">
        <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
          <div className="mb-3 text-sm font-semibold text-slate-100">البحث عن فاتورة</div>
          <input className="w-full rounded-2xl border border-slate-700 bg-slate-950 px-4 py-3 text-slate-100" placeholder="ابحث برقم الفاتورة أو العميل" value={search} onChange={(e) => setSearch(e.target.value)} />
          <div className="mt-3 max-h-[520px] space-y-3 overflow-auto">
            {(salesQuery.data ?? []).map((sale) => (
              <button key={sale.id} type="button" onClick={() => { setSelectedSaleId(sale.id); setSelectedItems({}); }} className={selectedSaleId === sale.id ? 'w-full rounded-2xl border border-amber-600 bg-amber-950/20 p-4 text-right' : 'w-full rounded-2xl border border-slate-800 bg-slate-950 p-4 text-right'}>
                <div className="font-bold text-white">{sale.invoiceNo}</div>
                <div className="mt-1 text-xs text-slate-400">{sale.customerName}</div>
                <div className="mt-2 text-sm text-emerald-300">{formatMoney(sale.total)}</div>
              </button>
            ))}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
          {!detailsQuery.data?.sale ? (
            <div className="rounded-2xl border border-dashed border-slate-700 bg-slate-950 p-10 text-center text-sm text-slate-500">اختر فاتورة من القائمة لبدء المرتجع.</div>
          ) : (
            <>
              <div className="mb-4 rounded-2xl border border-slate-800 bg-slate-950 p-4 text-sm text-slate-300">
                <div>الفاتورة: <strong>{detailsQuery.data.sale.invoiceNo}</strong></div>
                <div className="mt-1">العميل: <strong>{detailsQuery.data.sale.customerName}</strong></div>
                <div className="mt-1">الإجمالي: <strong>{formatMoney(detailsQuery.data.sale.total)}</strong></div>
              </div>

              <div className="space-y-3">
                {items.map((item) => {
                  const qty = Number(selectedItems[item.id] ?? 0);
                  const returnableQty = Number(item.returnableQty ?? 0);
                  const unit = lineUnitPrice(item);
                  return (
                    <div key={item.id} className="rounded-2xl border border-slate-800 bg-slate-950 p-4">
                      <div className="font-semibold text-slate-100">{item.name}</div>
                      <div className="mt-1 text-xs text-slate-500">{item.sku}</div>
                      <div className="mt-3 grid gap-2 text-sm md:grid-cols-4">
                        <div>الأصلية: <strong>{item.qty}</strong></div>
                        <div>المرتجع سابقًا: <strong>{item.returnedQty}</strong></div>
                        <div>المتاح للمرتجع: <strong>{returnableQty}</strong></div>
                        <div>قيمة الوحدة: <strong>{formatMoney(unit)}</strong></div>
                      </div>
                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        <input className="w-28 rounded-2xl border border-slate-700 bg-slate-900 px-3 py-2 text-slate-100" type="number" min="0" max={returnableQty} value={qty} onChange={(e) => setSelectedItems((current) => ({ ...current, [item.id]: Math.min(returnableQty, Math.max(0, Number(e.target.value || 0))) }))} />
                        {[1, 2].map((quickQty) => <button key={quickQty} type="button" className="rounded-xl border border-slate-700 px-3 py-2 text-xs text-slate-200" onClick={() => setSelectedItems((current) => ({ ...current, [item.id]: Math.min(returnableQty, quickQty) }))}>{quickQty}</button>)}
                        <button type="button" className="rounded-xl border border-slate-700 px-3 py-2 text-xs text-slate-200" onClick={() => setSelectedItems((current) => ({ ...current, [item.id]: returnableQty }))}>كامل</button>
                        <button type="button" className="rounded-xl border border-slate-700 px-3 py-2 text-xs text-slate-200" onClick={() => setSelectedItems((current) => ({ ...current, [item.id]: 0 }))}>إلغاء</button>
                        <span className="text-xs text-slate-400">قيمة هذا السطر: {formatMoney(unit * qty)}</span>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="mt-4 rounded-2xl border border-slate-800 bg-slate-950 p-4 text-sm text-slate-300">
                <div>عدد الوحدات المرتجعة: <strong>{selectedSummary.count}</strong></div>
                <div className="mt-1">إجمالي قيمة المرتجع: <strong>{formatMoney(selectedSummary.total)}</strong></div>
              </div>

              <div className="mt-4 grid gap-3 md:grid-cols-2">
                <button type="button" onClick={() => returnMutation.mutate()} disabled={returnMutation.isPending || selectedSummary.count <= 0} className="rounded-2xl bg-amber-600 px-4 py-4 text-sm font-bold text-white disabled:opacity-60">{returnMutation.isPending ? 'جارٍ التنفيذ...' : 'تنفيذ المرتجع'}</button>
                <button type="button" onClick={() => sendInvoiceMutation.mutate(detailsQuery.data.sale!.id)} disabled={sendInvoiceMutation.isPending} className="rounded-2xl bg-emerald-700 px-4 py-4 text-sm font-bold text-white disabled:opacity-60">{sendInvoiceMutation.isPending ? 'جارٍ الإرسال...' : 'إرسال الفاتورة واتساب'}</button>
              </div>
            </>
          )}
        </div>
      </div>
    </section>
  );
}

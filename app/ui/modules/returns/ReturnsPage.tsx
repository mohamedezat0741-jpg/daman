import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../auth/AuthContext';
import { StaffSessionHeader } from '../common/StaffSessionHeader';
import type { RefundMethod, ReturnableSaleItem, SaleDetailsPayload, SaleListRow } from '../../../shared/types/ipc';

function formatMoney(value: number) {
  return new Intl.NumberFormat('ar-EG', { style: 'currency', currency: 'EGP', maximumFractionDigits: 2 }).format(value);
}

function ensureOk<T>(result: { ok: boolean; data?: T; error?: string }) {
  if (!result.ok) throw new Error(result.error || 'حدث خطأ غير متوقع');
  return result.data as T;
}

function lineUnitPrice(item: ReturnableSaleItem) {
  return Number(item.qty || 0) > 0 ? Number(item.lineTotal || 0) / Number(item.qty || 1) : 0;
}

export function ReturnsPage() {
  const queryClient = useQueryClient();
  const { session } = useAuth();
  const actorUserId = session?.user.id ?? '';
  const [search, setSearch] = useState('');
  const [selectedSaleId, setSelectedSaleId] = useState('');
  const [status, setStatus] = useState('');
  const [refundMethod, setRefundMethod] = useState<RefundMethod>('cash');
  const [selectedItems, setSelectedItems] = useState<Record<string, number>>({});

  const salesQuery = useQuery<SaleListRow[]>({
    queryKey: ['sales', search],
    queryFn: async () => ensureOk<SaleListRow[]>(await window.daman.listSales(search))
  });

  const detailsQuery = useQuery<SaleDetailsPayload>({
    enabled: !!selectedSaleId,
    queryKey: ['sale-details', selectedSaleId],
    queryFn: async () => ensureOk<SaleDetailsPayload>(await window.daman.getSaleDetails(selectedSaleId))
  });

  const items = detailsQuery.data?.items ?? [];
  const selectedSummary = useMemo(() => {
    return items.reduce((acc, item) => {
      const qty = Number(selectedItems[item.id] ?? 0);
      if (qty <= 0) return acc;
      acc.count += qty;
      acc.total += lineUnitPrice(item) * qty;
      return acc;
    }, { count: 0, total: 0 });
  }, [items, selectedItems]);

  const sendInvoiceMutation = useMutation({
    mutationFn: async (saleId: string) => {
      const result = await window.daman.sendInvoiceWhatsApp(saleId, actorUserId);
      if (!result.ok) throw new Error(result.error || 'فشل إرسال الفاتورة عبر واتساب');
      return saleId;
    },
    onSuccess: () => setStatus('تم إرسال الفاتورة عبر واتساب.'),
    onError: (error) => setStatus((error as Error).message)
  });

  const mutation = useMutation({
    mutationFn: async () => {
      if (!detailsQuery.data?.sale || !items.length) throw new Error('اختر فاتورة أولًا');
      if (!actorUserId) throw new Error('جلسة المستخدم غير متاحة');
      const payload = items
        .map((item) => {
          const qty = Number(selectedItems[item.id] ?? 0);
          if (qty <= 0) return null;
          return { saleItemId: item.id, qty, refundTotal: Number((lineUnitPrice(item) * qty).toFixed(2)) };
        })
        .filter((item): item is { saleItemId: string; qty: number; refundTotal: number } => Boolean(item));
      if (!payload.length) throw new Error('اختر عنصرًا واحدًا على الأقل وحدد كمية صالحة');
      return ensureOk(await window.daman.createReturn({
        saleId: detailsQuery.data.sale.id,
        customerId: detailsQuery.data.sale.customerId,
        userId: actorUserId,
        refundMethod,
        walletId: refundMethod === 'wallet' ? 'wallet-main' : undefined,
        cashboxId: 'cashbox-main',
        items: payload
      }));
    },
    onSuccess: async () => {
      setStatus('تم تسجيل المرتجع بنجاح.');
      setSelectedItems({});
      await queryClient.invalidateQueries({ queryKey: ['sale-details', selectedSaleId] });
      await queryClient.invalidateQueries({ queryKey: ['reports'] });
    },
    onError: (error) => setStatus((error as Error).message)
  });

  const setAllFull = () => {
    const next: Record<string, number> = {};
    for (const item of items) {
      const qty = Number(item.returnableQty ?? 0);
      if (qty > 0) next[item.id] = qty;
    }
    setSelectedItems(next);
  };

  return (
    <div className="space-y-4">
      <StaffSessionHeader mode="returns" />
      <div className="grid gap-4 xl:grid-cols-[0.9fr_1.1fr]">
      <section className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
        <h2 className="text-2xl font-bold">البحث عن فاتورة</h2>
        <input className="mt-4 w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 outline-none" placeholder="ابحث برقم الفاتورة أو العميل" value={search} onChange={(e) => setSearch(e.target.value)} />
        <div className="mt-4 space-y-3">
          {(salesQuery.data ?? []).map((sale) => (
            <div key={sale.id} className={`rounded-xl border p-4 ${selectedSaleId === sale.id ? 'border-emerald-600 bg-emerald-950/20' : 'border-slate-800 bg-slate-950'}`}>
              <button className="w-full text-right" onClick={() => { setSelectedSaleId(sale.id); setSelectedItems({}); }}>
                <div className="font-bold">{sale.invoiceNo}</div>
                <div className="mt-1 text-xs text-slate-400">{sale.customerName}</div>
                <div className="mt-2 text-sm">{formatMoney(sale.total)}</div>
              </button>
              <button
                onClick={() => sendInvoiceMutation.mutate(sale.id)}
                disabled={sendInvoiceMutation.isPending}
                className="mt-3 w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm font-bold text-slate-200 transition hover:border-slate-500 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {sendInvoiceMutation.isPending && selectedSaleId === sale.id ? 'جارٍ الإرسال...' : 'إرسال الفاتورة واتساب'}
              </button>
            </div>
          ))}
        </div>
      </section>
      <section className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
        <h2 className="text-2xl font-bold">تفاصيل المرتجع</h2>
        {!detailsQuery.data?.sale && <div className="mt-4 rounded-xl border border-dashed border-slate-700 bg-slate-950 p-6 text-slate-500">اختر فاتورة من القائمة لعرض عناصرها.</div>}
        {detailsQuery.data?.sale && (
          <>
            <div className="mt-4 rounded-xl border border-slate-800 bg-slate-950 p-4 text-sm">
              <div>الفاتورة: {detailsQuery.data.sale.invoiceNo}</div>
              <div>العميل: {detailsQuery.data.sale.customerName}</div>
              <div>الإجمالي: {formatMoney(detailsQuery.data.sale.total)}</div>
            </div>
            <div className="mt-4 grid gap-3 md:grid-cols-[1fr_auto_auto]">
              <select className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2" value={refundMethod} onChange={(e) => setRefundMethod(e.target.value as RefundMethod)}>
                <option value="cash">استرجاع نقدي</option>
                <option value="wallet">استرجاع إلى محفظة</option>
                <option value="credit">رد إلى رصيد العميل</option>
              </select>
              <button onClick={setAllFull} className="rounded-xl border border-slate-700 px-4 py-2 font-bold text-slate-200">استرجاع كامل</button>
              <button onClick={() => setSelectedItems({})} className="rounded-xl border border-slate-700 px-4 py-2 font-bold text-slate-200">تصفير</button>
            </div>
            <div className="mt-4 space-y-3">
              {items.map((item) => {
                const qty = Number(selectedItems[item.id] ?? 0);
                const returnableQty = Number(item.returnableQty ?? 0);
                const unit = lineUnitPrice(item);
                return (
                  <div key={item.id} className="rounded-xl border border-slate-800 bg-slate-950 p-4">
                    <div className="font-medium">{item.name}</div>
                    <div className="mt-1 text-xs text-slate-500">{item.sku}</div>
                    <div className="mt-2 grid gap-2 text-sm md:grid-cols-4">
                      <div>الكمية الأصلية: <strong>{item.qty}</strong></div>
                      <div>تم إرجاعه: <strong>{item.returnedQty}</strong></div>
                      <div>المتبقي: <strong>{returnableQty}</strong></div>
                      <div>قيمة الوحدة: <strong>{formatMoney(unit)}</strong></div>
                    </div>
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <input
                        className="w-28 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2"
                        type="number"
                        min="0"
                        max={returnableQty}
                        value={qty}
                        onChange={(e) => setSelectedItems((current) => ({ ...current, [item.id]: Math.min(returnableQty, Math.max(0, Number(e.target.value || 0))) }))}
                      />
                      <button className="rounded-lg border border-slate-700 px-3 py-1 text-xs" onClick={() => setSelectedItems((current) => ({ ...current, [item.id]: returnableQty }))}>كامل</button>
                      <button className="rounded-lg border border-slate-700 px-3 py-1 text-xs" onClick={() => setSelectedItems((current) => ({ ...current, [item.id]: Math.min(returnableQty, 1) }))}>1</button>
                      <button className="rounded-lg border border-slate-700 px-3 py-1 text-xs" onClick={() => setSelectedItems((current) => ({ ...current, [item.id]: Math.min(returnableQty, 2) }))}>2</button>
                      <button className="rounded-lg border border-slate-700 px-3 py-1 text-xs" onClick={() => setSelectedItems((current) => ({ ...current, [item.id]: 0 }))}>إلغاء السطر</button>
                      <span className="text-xs text-slate-400">قيمة هذا السطر: {formatMoney(unit * qty)}</span>
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="mt-5 rounded-xl border border-slate-800 bg-slate-950 p-4 text-sm">
              <div>عدد الوحدات المرتجعة: <strong>{selectedSummary.count}</strong></div>
              <div className="mt-1">إجمالي قيمة المرتجع: <strong>{formatMoney(selectedSummary.total)}</strong></div>
            </div>
            <div className="mt-5 grid gap-3 md:grid-cols-2">
              <button onClick={() => mutation.mutate()} disabled={mutation.isPending || selectedSummary.count <= 0} className="w-full rounded-xl bg-amber-600 px-4 py-3 font-bold transition hover:bg-amber-500 disabled:opacity-60">{mutation.isPending ? 'جارٍ التنفيذ...' : 'تنفيذ المرتجع'}</button>
              <button onClick={() => sendInvoiceMutation.mutate(detailsQuery.data.sale.id)} disabled={sendInvoiceMutation.isPending} className="w-full rounded-xl bg-emerald-600 px-4 py-3 font-bold transition hover:bg-emerald-500 disabled:opacity-60">{sendInvoiceMutation.isPending ? 'جارٍ الإرسال...' : 'إرسال الفاتورة عبر واتساب'}</button>
            </div>
            {status && <div className="mt-4 rounded-xl border border-slate-800 bg-slate-950 p-3 text-sm text-slate-300">{status}</div>}
          </>
        )}
      </section>
      </div>
    </div>
  );
}

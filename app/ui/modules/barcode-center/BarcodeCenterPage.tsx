import { useEffect, useState } from 'react';
import { useAuth } from '@ui/auth/AuthContext';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertPanel, ModuleShell, StatGrid, TableShell, formatMoney } from '../common/ModuleShell';

type Product = { id: string; sku: string; name: string; price: number; barcode: string };

export function BarcodeCenterPage() {
  const qc = useQueryClient();
  const { session } = useAuth();
  const actorUserId = session?.user?.id ?? '';
  const [search, setSearch] = useState('');
  const [prefix, setPrefix] = useState('6223000');
  const [next, setNext] = useState('1');
  const [paperType, setPaperType] = useState<'A4' | 'thermal80'>('A4');
  const [defaultQty, setDefaultQty] = useState('1');
  const [selected, setSelected] = useState<Record<string, number>>({});
  const [status, setStatus] = useState<{ tone: 'success' | 'warning' | 'error' | 'neutral'; message: string } | null>(null);

  const { data } = useQuery({ queryKey: ['barcode-overview', search], queryFn: async () => {
    const result = await window.daman.getBarcodeOverview(search);
    if (!result.ok) throw new Error(result.error);
    return result.data as { config: { prefix: string; next: number; paperType: 'A4' | 'thermal80'; defaultQty: number }; products: Product[]; missingCount: number };
  }});

  useEffect(() => {
    if (!data?.config) return;
    setPrefix(data.config.prefix);
    setNext(String(data.config.next));
    setPaperType(data.config.paperType);
    setDefaultQty(String(data.config.defaultQty));
  }, [data?.config]);

  const saveConfig = useMutation({
    mutationFn: async () => {
      const result = await window.daman.saveBarcodeConfig({ prefix, next: Number(next), paperType, defaultQty: Number(defaultQty), actorUserId });
      if (!result.ok) throw new Error(result.error);
      return result.data;
    },
    onSuccess: async () => {
      setStatus({ tone: 'success', message: 'تم حفظ إعدادات الباركود.' });
      await qc.invalidateQueries({ queryKey: ['barcode-overview'] });
    },
    onError: (error) => setStatus({ tone: 'error', message: (error as Error).message })
  });

  const generateMissing = useMutation({
    mutationFn: async () => {
      const result = await window.daman.generateMissingBarcodes({ limit: 500, actorUserId });
      if (!result.ok) throw new Error(result.error);
      return result.data;
    },
    onSuccess: async (result) => {
      setStatus({ tone: 'success', message: `تم توليد ${result.generated} باركود جديد.` });
      await qc.invalidateQueries({ queryKey: ['barcode-overview'] });
      await qc.invalidateQueries({ queryKey: ['products'] });
    },
    onError: (error) => setStatus({ tone: 'error', message: (error as Error).message })
  });

  const buildLabels = useMutation({
    mutationFn: async () => {
      const selections = Object.entries(selected).filter(([, qty]) => qty > 0).map(([productId, qty]) => ({ productId, qty }));
      const result = await window.daman.buildBarcodeLabels({ selections, paperType });
      if (!result.ok) throw new Error(result.error);
      return result.data as { paperType: 'A4' | 'thermal80'; labels: Array<{ productName: string; sku: string; barcode: string; price: number }> };
    },
    onSuccess: async (result) => {
      const printResult = await window.daman.printDocument({ kind: 'barcode-sheet', title: 'ملصقات الباركود', payload: result });
      if (!printResult.ok) {
        setStatus({ tone: 'warning', message: `تم تجهيز ${result.labels.length} ملصق لكن الطباعة فشلت: ${printResult.error}` });
        return;
      }
      setStatus({ tone: 'success', message: `تم طباعة ${result.labels.length} ملصق على ${result.paperType}.` });
    },
    onError: (error) => setStatus({ tone: 'error', message: (error as Error).message })
  });

  const products = data?.products ?? [];
  return (
    <ModuleShell title="مركز الباركود" subtitle="إدارة إعدادات الباركود وتوليد الأكواد الناقصة وتجهيز الملصقات الجماعية.">
      <StatGrid items={[
        { label: 'منتجات البحث', value: products.length },
        { label: 'منتجات بدون باركود', value: data?.missingCount ?? 0 },
        { label: 'الرقم التالي', value: data?.config?.next ?? 1 },
        { label: 'عدد المختار للطباعة', value: Object.values(selected).reduce((sum, qty) => sum + qty, 0) }
      ]} />
      {status && <div className="mb-4"><AlertPanel tone={status.tone}>{status.message}</AlertPanel></div>}

      <div className="mb-5 grid gap-4 xl:grid-cols-[0.9fr_1.1fr]">
        <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4">
          <h3 className="mb-4 text-lg font-bold">إعدادات الباركود</h3>
          <div className="grid gap-3 md:grid-cols-2">
            <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={prefix} onChange={(e) => setPrefix(e.target.value)} placeholder="بادئة الباركود" />
            <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={next} onChange={(e) => setNext(e.target.value)} placeholder="الرقم التالي" />
            <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={paperType} onChange={(e) => setPaperType(e.target.value as 'A4' | 'thermal80')}>
              <option value="A4">A4</option>
              <option value="thermal80">Thermal 80mm</option>
            </select>
            <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={defaultQty} onChange={(e) => setDefaultQty(e.target.value)} placeholder="الكمية الافتراضية" />
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <button onClick={() => saveConfig.mutate()} className="rounded-xl bg-sky-600 px-4 py-2 font-bold text-white">حفظ</button>
            <button onClick={() => generateMissing.mutate()} className="rounded-xl bg-emerald-600 px-4 py-2 font-bold text-white">توليد الباركودات الناقصة</button>
            <button onClick={() => buildLabels.mutate()} className="rounded-xl border border-slate-700 px-4 py-2 font-bold text-slate-200">تجهيز الملصقات</button>
          </div>
        </div>
        <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4">
          <h3 className="mb-4 text-lg font-bold">بحث المنتجات</h3>
          <input className="mb-3 w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="ابحث بالاسم / SKU / الباركود" />
          <TableShell headers={['اختيار', 'SKU', 'الصنف', 'الباركود', 'السعر']} emptyText="لا توجد منتجات" rows={products.map((product) => [
            <input key={product.id} type="number" min="0" value={selected[product.id] ?? 0} onChange={(e) => setSelected((current) => ({ ...current, [product.id]: Number(e.target.value || 0) }))} className="w-20 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1" />,
            product.sku,
            product.name,
            product.barcode || '—',
            formatMoney(product.price)
          ])} />
        </div>
      </div>
    </ModuleShell>
  );
}

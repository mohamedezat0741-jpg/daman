import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  CompatibilityConflict,
  CompatibilityGraphRuntimeEdge,
  CompatibilityProfile,
  CompatibilityRule,
  CompatibilityRuleEntityType,
  CompatibilityRuleType,
  CompatibilityStudioOverview,
  DeviceModel
} from '../../../shared/types/domain';
import type { ProductListRow } from '../../../shared/types/ipc';

type TabKey = 'devices' | 'products' | 'graph' | 'rules' | 'conflicts' | 'approvals' | 'confidence' | 'import';

const tabs: Array<{ key: TabKey; label: string }> = [
  { key: 'devices', label: 'Device Explorer' },
  { key: 'products', label: 'Product Explorer' },
  { key: 'graph', label: 'Graph Viewer' },
  { key: 'rules', label: 'Rule Editor' },
  { key: 'conflicts', label: 'Conflict Center' },
  { key: 'approvals', label: 'Approval Queue' },
  { key: 'confidence', label: 'Confidence Dashboard' },
  { key: 'import', label: 'Bulk Import' }
];

const ruleTypes: CompatibilityRuleType[] = ['exact_fit', 'compatible', 'partial_fit', 'risky_fit', 'incompatible', 'replacement', 'upgrade', 'requires_adapter'];
const entityTypes: CompatibilityRuleEntityType[] = ['product', 'device_model', 'device_generation', 'profile'];

function pct(value: number | null | undefined) {
  return `${Math.round(Number(value ?? 0) * 100)}%`;
}

function useProducts() {
  return useQuery({
    queryKey: ['compatibility-studio-products'],
    queryFn: async () => {
      const result = await window.daman.listProducts('');
      if (!result.ok) throw new Error(result.error);
      return (result.data ?? []) as ProductListRow[];
    }
  });
}

function StatusLine({ message, tone = 'neutral' }: { message?: string | null; tone?: 'neutral' | 'success' | 'error' }) {
  if (!message) return null;
  const classes = tone === 'success'
    ? 'border-emerald-700/40 bg-emerald-950/20 text-emerald-200'
    : tone === 'error'
      ? 'border-rose-700/40 bg-rose-950/20 text-rose-200'
      : 'border-slate-700 bg-slate-950/40 text-slate-300';
  return <div className={`rounded-xl border px-3 py-2 text-sm ${classes}`}>{message}</div>;
}

function VirtualRows<T>({ rows, render, rowHeight = 56 }: { rows: T[]; rowHeight?: number; render: (row: T, index: number) => JSX.Element }) {
  const [start, setStart] = useState(0);
  const visible = 14;
  const safeStart = Math.min(start, Math.max(0, rows.length - visible));
  const page = rows.slice(safeStart, safeStart + visible);
  return (
    <div>
      <div className="h-[620px] overflow-y-auto rounded-xl border border-slate-800" onScroll={(event) => setStart(Math.floor(event.currentTarget.scrollTop / rowHeight))}>
        <div style={{ height: rows.length * rowHeight, position: 'relative' }}>
          <div style={{ transform: `translateY(${safeStart * rowHeight}px)` }} className="divide-y divide-slate-800">
            {page.map((row, index) => render(row, safeStart + index))}
          </div>
        </div>
      </div>
      <div className="mt-2 text-xs text-slate-500">{rows.length} rows</div>
    </div>
  );
}

const deviceFieldLabels: Record<'brand' | 'model' | 'generation' | 'releaseYear' | 'screenSize' | 'connectorType' | 'dimensions' | 'chipset' | 'aliases', string> = {
  brand: 'العلامة التجارية',
  model: 'الموديل',
  generation: 'الجيل',
  releaseYear: 'سنة الإصدار',
  screenSize: 'حجم الشاشة',
  connectorType: 'نوع الموصل',
  dimensions: 'الأبعاد',
  chipset: 'المعالج',
  aliases: 'أسماء بديلة (افصل بفاصلة)'
};

function ProductExplorer({ products }: { products: ProductListRow[] }) {
  return (
    <section className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
      <div className="mb-3">
        <h2 className="text-lg font-black text-white">مستكشف المنتجات</h2>
        <p className="mt-1 text-sm text-slate-400">عرض المنتجات المرتبطة بفحص التوافق دون تعديل بيانات المنتج.</p>
      </div>
      {products.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-700 bg-slate-900/40 px-4 py-10 text-center text-sm text-slate-400">لا توجد منتجات لعرضها.</div>
      ) : (
        <>
          <div className="grid grid-cols-[1fr_140px_100px_100px] items-center gap-3 border-b border-slate-800 px-3 pb-2 text-xs font-bold text-slate-400">
            <div>المنتج</div>
            <div>SKU</div>
            <div>السعر</div>
            <div>المتاح</div>
          </div>
          <VirtualRows rows={products} render={(product) => (
            <div key={product.id} className="grid h-14 grid-cols-[1fr_140px_100px_100px] items-center gap-3 px-3 text-sm">
              <div className="truncate font-bold text-white">{product.name}</div>
              <div className="text-slate-400">{product.sku}</div>
              <div className="text-cyan-200">{product.price}</div>
              <div className="text-slate-300">{Number(product.qtyOnHand ?? 0)}</div>
            </div>
          )} />
        </>
      )}
    </section>
  );
}

function DeviceExplorer() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [form, setForm] = useState({ brand: '', model: '', generation: '', releaseYear: '', screenSize: '', connectorType: '', dimensions: '', chipset: '', aliases: '' });
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const devices = useQuery({
    queryKey: ['compatibility-devices', search],
    queryFn: async () => {
      const result = await window.daman.listCompatibilityDevices({ search, limit: 500 });
      if (!result.ok) throw new Error(result.error);
      return (result.data ?? []) as DeviceModel[];
    }
  });
  const saveDevice = useMutation({
    mutationFn: async () => {
      const result = await window.daman.upsertCompatibilityDevice({
        ...form,
        releaseYear: form.releaseYear ? Number(form.releaseYear) : null,
        aliases: form.aliases.split(',').map((item) => item.trim()).filter(Boolean)
      });
      if (!result.ok) throw new Error(result.error);
      return result.data;
    },
    onSuccess: () => {
      setMessage({ tone: 'success', text: 'Device saved with duplicate prevention.' });
      setForm({ brand: '', model: '', generation: '', releaseYear: '', screenSize: '', connectorType: '', dimensions: '', chipset: '', aliases: '' });
      void queryClient.invalidateQueries({ queryKey: ['compatibility-devices'] });
    },
    onError: (error) => setMessage({ tone: 'error', text: (error as Error).message })
  });
  return (
    <div className="grid grid-cols-[380px_minmax(0,1fr)] gap-4">
      <section className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
        <h2 className="text-lg font-black text-white">مستكشف الأجهزة</h2>
        <p className="mt-1 text-sm text-slate-400">تسجيل واستعراض الأجهزة المستخدمة في قواعد التوافق.</p>
        <div className="mt-4 grid gap-3">
          {(['brand', 'model', 'generation', 'releaseYear', 'screenSize', 'connectorType', 'dimensions', 'chipset', 'aliases'] as const).map((key) => (
            <label key={key} className="block space-y-1">
              <span className="text-xs text-slate-400">{deviceFieldLabels[key]}</span>
              <input value={form[key]} onChange={(event) => setForm((current) => ({ ...current, [key]: event.target.value }))} placeholder={deviceFieldLabels[key]} className="h-10 w-full rounded-lg border border-slate-800 bg-slate-900 px-3 text-sm text-white outline-none focus:border-cyan-600" />
            </label>
          ))}
          <button type="button" onClick={() => saveDevice.mutate()} disabled={saveDevice.isPending} className="h-11 rounded-lg bg-cyan-600 text-sm font-black text-white disabled:opacity-50">حفظ الجهاز</button>
          <StatusLine message={message?.text} tone={message?.tone} />
        </div>
      </section>
      <section className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
        <div className="mb-3 flex items-center gap-3">
          <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="ابحث بالعلامة أو الموديل أو الاسم البديل" className="h-10 flex-1 rounded-lg border border-slate-800 bg-slate-900 px-3 text-sm text-white outline-none focus:border-cyan-600" />
        </div>
        {(devices.data ?? []).length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-700 bg-slate-900/40 px-4 py-10 text-center text-sm text-slate-400">لا توجد أجهزة مسجلة بعد.</div>
        ) : (
          <>
            <div className="grid grid-cols-[minmax(0,1.3fr)_120px_120px_90px] items-center gap-3 border-b border-slate-800 px-3 pb-2 text-xs font-bold text-slate-400">
              <div>الجهاز</div>
              <div>الجيل</div>
              <div>نوع الموصل</div>
              <div>الثقة</div>
            </div>
            <VirtualRows rows={devices.data ?? []} render={(device) => (
              <div key={device.id} className="grid h-14 grid-cols-[minmax(0,1.3fr)_120px_120px_90px] items-center gap-3 px-3 text-sm">
                <div className="min-w-0">
                  <div className="truncate font-bold text-white">{device.brandName} {device.name}</div>
                  <div className="truncate text-xs text-slate-500">{device.aliases?.join(', ') || 'لا أسماء بديلة'}</div>
                </div>
                <div className="text-slate-300">{device.generationName || '-'}</div>
                <div className="text-slate-300">{device.connectorType || '-'}</div>
                <div className="font-bold text-cyan-200">{pct(device.confidenceScore)}</div>
              </div>
            )} />
          </>
        )}
      </section>
    </div>
  );
}

function RuleEditor({ products, profiles, devices }: { products: ProductListRow[]; profiles: CompatibilityProfile[]; devices: DeviceModel[] }) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState({
    sourceEntityType: 'product' as CompatibilityRuleEntityType,
    sourceEntityId: '',
    targetEntityType: 'product' as CompatibilityRuleEntityType,
    targetEntityId: '',
    ruleType: 'compatible' as CompatibilityRuleType,
    confidence: '0.8',
    evidence: '',
    priority: '100'
  });
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const rules = useQuery({
    queryKey: ['compatibility-rules'],
    queryFn: async () => {
      const result = await window.daman.listCompatibilityRules({ limit: 500 });
      if (!result.ok) throw new Error(result.error);
      return (result.data ?? []) as CompatibilityRule[];
    }
  });
  const createRule = useMutation({
    mutationFn: async () => {
      const result = await window.daman.createCompatibilityRule({ ...form, confidence: Number(form.confidence), priority: Number(form.priority) });
      if (!result.ok) throw new Error(result.error);
      return result.data;
    },
    onSuccess: () => {
      setMessage({ tone: 'success', text: 'تم إرسال القاعدة للمراجعة.' });
      void queryClient.invalidateQueries({ queryKey: ['compatibility-rules'] });
      void queryClient.invalidateQueries({ queryKey: ['compatibility-overview'] });
    },
    onError: (error) => setMessage({ tone: 'error', text: (error as Error).message })
  });
  const optionsFor = (type: CompatibilityRuleEntityType) => {
    if (type === 'product') return products.map((item) => ({ id: item.id, name: item.name }));
    if (type === 'profile') return profiles.map((item) => ({ id: item.id, name: item.code }));
    if (type === 'device_model') return devices.map((item) => ({ id: item.id, name: `${item.brandName} ${item.name}` }));
    return [];
  };
  return (
    <div className="grid grid-cols-[420px_minmax(0,1fr)] gap-4">
      <section className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
        <h2 className="text-lg font-black text-white">محرر قواعد التوافق</h2>
        <p className="mt-1 text-sm text-slate-400">إنشاء قاعدة توافق جديدة وإرسالها للمراجعة دون تعديل القواعد المعتمدة مباشرة.</p>
        <div className="mt-4 grid gap-3">
          <label className="block space-y-1">
            <span className="text-xs text-slate-400">نوع المصدر</span>
            <select value={form.sourceEntityType} onChange={(event) => setForm((current) => ({ ...current, sourceEntityType: event.target.value as CompatibilityRuleEntityType, sourceEntityId: '' }))} className="h-10 w-full rounded-lg border border-slate-800 bg-slate-900 px-3 text-sm text-white">
              {entityTypes.map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
          </label>
          <label className="block space-y-1">
            <span className="text-xs text-slate-400">المصدر</span>
            <select value={form.sourceEntityId} onChange={(event) => setForm((current) => ({ ...current, sourceEntityId: event.target.value }))} className="h-10 w-full rounded-lg border border-slate-800 bg-slate-900 px-3 text-sm text-white">
              <option value="">اختر المصدر</option>
              {optionsFor(form.sourceEntityType).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>
          <label className="block space-y-1">
            <span className="text-xs text-slate-400">نوع العلاقة</span>
            <select value={form.ruleType} onChange={(event) => setForm((current) => ({ ...current, ruleType: event.target.value as CompatibilityRuleType }))} className="h-10 w-full rounded-lg border border-slate-800 bg-slate-900 px-3 text-sm text-white">
              {ruleTypes.map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
          </label>
          <label className="block space-y-1">
            <span className="text-xs text-slate-400">نوع الهدف</span>
            <select value={form.targetEntityType} onChange={(event) => setForm((current) => ({ ...current, targetEntityType: event.target.value as CompatibilityRuleEntityType, targetEntityId: '' }))} className="h-10 w-full rounded-lg border border-slate-800 bg-slate-900 px-3 text-sm text-white">
              {entityTypes.map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
          </label>
          <label className="block space-y-1">
            <span className="text-xs text-slate-400">الهدف</span>
            <select value={form.targetEntityId} onChange={(event) => setForm((current) => ({ ...current, targetEntityId: event.target.value }))} className="h-10 w-full rounded-lg border border-slate-800 bg-slate-900 px-3 text-sm text-white">
              <option value="">اختر الهدف</option>
              {optionsFor(form.targetEntityType).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="block space-y-1">
              <span className="text-xs text-slate-400">الثقة</span>
              <input value={form.confidence} onChange={(event) => setForm((current) => ({ ...current, confidence: event.target.value }))} className="h-10 w-full rounded-lg border border-slate-800 bg-slate-900 px-3 text-sm text-white" />
            </label>
            <label className="block space-y-1">
              <span className="text-xs text-slate-400">الأولوية</span>
              <input value={form.priority} onChange={(event) => setForm((current) => ({ ...current, priority: event.target.value }))} className="h-10 w-full rounded-lg border border-slate-800 bg-slate-900 px-3 text-sm text-white" />
            </label>
          </div>
          <label className="block space-y-1">
            <span className="text-xs text-slate-400">الدليل / الملاحظة</span>
            <textarea value={form.evidence} onChange={(event) => setForm((current) => ({ ...current, evidence: event.target.value }))} placeholder="اكتب سبب القاعدة أو الدليل" className="min-h-24 w-full rounded-lg border border-slate-800 bg-slate-900 px-3 py-2 text-sm text-white" />
          </label>
          <button type="button" onClick={() => createRule.mutate()} disabled={createRule.isPending} className="h-11 rounded-lg bg-cyan-600 text-sm font-black text-white disabled:opacity-50">إرسال القاعدة للمراجعة</button>
          <StatusLine message={message?.text} tone={message?.tone} />
        </div>
      </section>
      <section className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="text-lg font-black text-white">القواعد المسجلة</h2>
          <span className="text-xs text-slate-500">{(rules.data ?? []).length} قاعدة</span>
        </div>
        {(rules.data ?? []).length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-700 bg-slate-900/40 px-4 py-10 text-center text-sm text-slate-400">لا توجد قواعد توافق مسجلة بعد.</div>
        ) : (
          <>
            <div className="grid grid-cols-[1fr_120px_90px_100px] items-center gap-3 border-b border-slate-800 px-3 pb-2 text-xs font-bold text-slate-400">
              <div>القاعدة</div>
              <div>النوع</div>
              <div>الثقة</div>
              <div>الاعتماد</div>
            </div>
            <VirtualRows rows={rules.data ?? []} render={(rule) => (
              <div key={rule.id} className="grid h-14 grid-cols-[1fr_120px_90px_100px] items-center gap-3 px-3 text-sm">
                <div className="min-w-0">
                  <div className="truncate font-bold text-white">{rule.sourceEntityType}:{rule.sourceEntityId} {'->'} {rule.targetEntityType}:{rule.targetEntityId}</div>
                  <div className="truncate text-xs text-slate-500">{rule.evidence || 'لا يوجد دليل'}</div>
                </div>
                <div className="text-cyan-200">{rule.ruleType}</div>
                <div className="text-slate-200">{pct(rule.confidence)}</div>
                <div className={rule.approvalState === 'approved' ? 'text-emerald-300' : rule.approvalState === 'rejected' ? 'text-rose-300' : 'text-amber-300'}>{rule.approvalState}</div>
              </div>
            )} />
          </>
        )}
      </section>
    </div>
  );
}

function ConflictCenter() {
  const queryClient = useQueryClient();
  const conflicts = useQuery({
    queryKey: ['compatibility-conflicts'],
    queryFn: async () => {
      const result = await window.daman.listCompatibilityConflicts({ limit: 500 });
      if (!result.ok) throw new Error(result.error);
      return (result.data ?? []) as CompatibilityConflict[];
    }
  });
  const scan = useMutation({
    mutationFn: async () => {
      const result = await window.daman.scanCompatibilityConflicts({ autoSuppress: true });
      if (!result.ok) throw new Error(result.error);
      return result.data;
    },
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['compatibility-conflicts'] })
  });
  const resolve = useMutation({
    mutationFn: async (input: { conflictId: string; action: 'approve_suppression' | 'reject_suppression' | 'resolve' }) => {
      const result = await window.daman.resolveCompatibilityConflict(input);
      if (!result.ok) throw new Error(result.error);
      return result.data;
    },
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['compatibility-conflicts'] })
  });
  const conflictRows = conflicts.data ?? [];
  return (
    <section className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-black text-white">مركز تعارضات التوافق</h2>
          <p className="mt-1 text-sm text-slate-400">فحص وعرض تعارضات قواعد التوافق الحالية دون تغيير منطق الفحص أو الحل.</p>
        </div>
        <button type="button" onClick={() => scan.mutate()} className="h-10 rounded-lg bg-amber-600 px-4 text-sm font-black text-white">فحص التعارضات</button>
      </div>
      <p className="mb-3 text-xs text-slate-500">يستخدم الفحص إعدادات النظام الحالية ويحدّث قائمة التعارضات بعد الانتهاء.</p>
      {conflicts.isLoading ? (
        <div className="rounded-xl border border-dashed border-slate-700 bg-slate-900/40 px-4 py-10 text-center text-sm text-slate-400">جاري تحميل التعارضات...</div>
      ) : conflicts.isError ? (
        <div className="rounded-xl border border-rose-800 bg-rose-950/20 px-4 py-10 text-center text-sm text-rose-200">تعذر تحميل التعارضات.</div>
      ) : conflictRows.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-700 bg-slate-900/40 px-4 py-10 text-center text-sm text-slate-400">لا توجد تعارضات مسجلة حاليًا.</div>
      ) : (
        <>
          <div className="grid grid-cols-[1fr_110px_120px_250px] items-center gap-3 border-b border-slate-800 px-3 pb-2 text-xs font-bold text-slate-400">
            <div>التعارض</div>
            <div>الخطورة</div>
            <div>الحالة</div>
            <div>الإجراءات</div>
          </div>
          <VirtualRows rows={conflicts.data ?? []} render={(conflict) => (
            <div key={conflict.id} className="grid h-14 grid-cols-[1fr_110px_120px_250px] items-center gap-3 px-3 text-sm">
              <div className="min-w-0">
                <div className="truncate font-bold text-white">{conflict.conflictType}</div>
                <div className="truncate text-xs text-slate-500">{conflict.sourceEntityId} {'->'} {conflict.targetEntityId}</div>
              </div>
              <div className={conflict.severity === 'critical' ? 'text-rose-300' : conflict.severity === 'high' ? 'text-amber-300' : 'text-slate-300'}>{conflict.severity}</div>
              <div className="text-cyan-200">{conflict.approvalState}</div>
              <div className="flex gap-2">
                <button type="button" onClick={() => resolve.mutate({ conflictId: conflict.id, action: 'approve_suppression' })} className="rounded-lg border border-emerald-700 px-3 py-1 text-xs text-emerald-200">قبول الكتم</button>
                <button type="button" onClick={() => resolve.mutate({ conflictId: conflict.id, action: 'reject_suppression' })} className="rounded-lg border border-rose-700 px-3 py-1 text-xs text-rose-200">رفض الكتم</button>
                <button type="button" onClick={() => resolve.mutate({ conflictId: conflict.id, action: 'resolve' })} className="rounded-lg border border-slate-700 px-3 py-1 text-xs text-slate-200">حل التعارض</button>
              </div>
            </div>
          )} />
        </>
      )}
    </section>
  );
}

function GraphViewer({ products }: { products: ProductListRow[] }) {
  const [productId, setProductId] = useState('');
  const graph = useQuery({
    queryKey: ['compatibility-graph-runtime', productId],
    enabled: Boolean(productId),
    queryFn: async () => {
      const result = await window.daman.getCompatibilityGraphRuntime({ productId, depth: 2, includeBlocked: true });
      if (!result.ok) throw new Error(result.error);
      return result.data as { productId: string; edges: CompatibilityGraphRuntimeEdge[] };
    }
  });
  const edges = graph.data?.edges ?? [];
  const canvasMessage = !productId
    ? 'اختر منتجًا لعرض شبكة التوافق الخاصة به.'
    : graph.isLoading
      ? 'جاري تحميل شبكة التوافق...'
      : graph.isError
        ? 'تعذر تحميل شبكة التوافق.'
        : edges.length === 0
          ? 'لا توجد علاقات توافق لهذا المنتج حتى الآن.'
          : null;
  return (
    <section className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
      <div className="mb-3">
        <h2 className="text-lg font-black text-white">عارض شبكة التوافق</h2>
        <p className="mt-1 text-sm text-slate-400">استعراض علاقات التوافق المرتبطة بمنتج محدد دون تعديل القواعد.</p>
      </div>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <select value={productId} onChange={(event) => setProductId(event.target.value)} className="h-10 min-w-[360px] rounded-lg border border-slate-800 bg-slate-900 px-3 text-sm text-white">
          <option value="">اختر منتجًا</option>
          {products.map((product) => <option key={product.id} value={product.id}>{product.name}</option>)}
        </select>
        <button type="button" onClick={() => void window.daman.rebuildCompatibilityGraph()} className="h-10 rounded-lg border border-cyan-700 px-4 text-sm font-black text-cyan-200">إعادة بناء الشبكة</button>
        <span className="text-xs text-slate-500">إعادة البناء تستخدم القواعد الحالية.</span>
      </div>
      <div className="grid min-h-[520px] grid-cols-[1fr_360px] gap-4">
        <div className="relative overflow-hidden rounded-xl border border-slate-800 bg-slate-900/60">
          {canvasMessage ? (
            <div className="absolute inset-0 flex items-center justify-center p-6">
              <div className="rounded-xl border border-dashed border-slate-700 bg-slate-950/60 px-5 py-4 text-center text-sm text-slate-300">{canvasMessage}</div>
            </div>
          ) : (
            edges.map((edge, index) => (
              <div key={edge.id} className="absolute rounded-lg border border-cyan-700/40 bg-cyan-950/40 px-3 py-2 text-xs text-cyan-100" style={{ top: 40 + (index % 8) * 58, right: 40 + Math.floor(index / 8) * 220 }}>
                <div className="font-bold">{edge.edgeType}</div>
                <div>{pct(edge.confidence)}</div>
              </div>
            ))
          )}
        </div>
        <div className="space-y-2 overflow-y-auto rounded-xl border border-slate-800 p-3">
          <div className="mb-1 flex items-center justify-between gap-2">
            <h3 className="text-sm font-black text-white">العلاقات المكتشفة</h3>
            <span className="text-xs text-slate-500">{edges.length} علاقة</span>
          </div>
          {edges.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-700 bg-slate-950/60 px-3 py-6 text-center text-sm text-slate-400">لا توجد علاقات.</div>
          ) : (
            edges.map((edge) => (
              <div key={edge.id} className="rounded-lg border border-slate-800 bg-slate-950/70 p-3 text-sm">
                <div className="font-bold text-white">{edge.sourceProductName} {'->'} {edge.targetProductName}</div>
                <div className="mt-1 text-xs text-slate-400">{edge.edgeType} | {pct(edge.confidence)} | {edge.sourceKind}</div>
              </div>
            ))
          )}
        </div>
      </div>
    </section>
  );
}

function ConfidenceDashboard({ overview }: { overview?: CompatibilityStudioOverview }) {
  const cards = [
    ['الأجهزة', overview?.counts.devices],
    ['الملفات التعريفية', overview?.counts.profiles],
    ['القواعد', overview?.counts.rules],
    ['علاقات الشبكة', overview?.counts.graphEdges],
    ['التعارضات المفتوحة', overview?.counts.openConflicts],
    ['الاعتمادات المعلقة', overview?.counts.pendingApprovals],
    ['القواعد القديمة', overview?.counts.staleRules],
    ['متوسط الثقة', pct(overview?.confidence.averageRuleConfidence)]
  ];
  return (
    <section className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
      <div className="mb-3">
        <h2 className="text-lg font-black text-white">لوحة ثقة التوافق</h2>
        <p className="mt-1 text-sm text-slate-400">ملخص سريع لحالة بيانات التوافق والقواعد والتعارضات.</p>
      </div>
      <div className="grid grid-cols-4 gap-3">{cards.map(([label, value]) => <div key={label} className="rounded-xl border border-slate-800 bg-slate-950/60 p-4"><div className="text-xs text-slate-500">{label}</div><div className="mt-2 text-2xl font-black text-white">{value ?? 0}</div></div>)}</div>
    </section>
  );
}

function ImportPreview() {
  const [text, setText] = useState('kind,brand,model,profileCode,sourceProductId,targetProductId,confidence\n');
  const [result, setResult] = useState<Record<string, unknown> | null>(null);
  const preview = useMutation({
    mutationFn: async () => {
      const [headerLine, ...lines] = text.split(/\r?\n/).filter(Boolean);
      const headers = headerLine.split(',').map((item) => item.trim());
      const rows = lines.map((line) => Object.fromEntries(line.split(',').map((value, index) => [headers[index], value.trim()])));
      const response = await window.daman.previewCompatibilityImport({ sourceType: 'csv', sourceName: 'pasted.csv', rows });
      if (!response.ok) throw new Error(response.error);
      return response.data as Record<string, unknown>;
    },
    onSuccess: setResult
  });
  return (
    <section className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
      <div className="mb-3">
        <h2 className="text-lg font-black text-white">استيراد قواعد التوافق</h2>
        <p className="mt-1 text-sm text-slate-400">الصق بيانات CSV لمعاينة الاستيراد قبل تطبيقه. هذه الشاشة لا تطبق الاستيراد مباشرة.</p>
        <p className="mt-1 text-xs text-slate-500">الأعمدة المتوقعة: kind, brand, model, profileCode, sourceProductId, targetProductId, confidence</p>
      </div>
      <textarea value={text} onChange={(event) => setText(event.target.value)} className="min-h-[420px] w-full rounded-xl border border-slate-800 bg-slate-900 p-3 font-mono text-sm text-white" />
      <div className="mt-3 flex items-center gap-3">
        <button type="button" onClick={() => preview.mutate()} className="h-10 rounded-lg bg-cyan-600 px-4 text-sm font-black text-white">معاينة الاستيراد</button>
      </div>
      {preview.isPending ? (
        <div className="mt-3 rounded-lg border border-dashed border-slate-700 bg-slate-900/40 px-4 py-3 text-sm text-slate-400">جاري معاينة بيانات الاستيراد...</div>
      ) : preview.isError ? (
        <div className="mt-3 rounded-lg border border-rose-800 bg-rose-950/20 px-4 py-3 text-sm text-rose-200">تعذر إنشاء معاينة الاستيراد.</div>
      ) : result ? (
        <pre className="mt-3 max-h-[320px] overflow-auto rounded-lg border border-slate-800 bg-slate-900/60 p-3 text-xs text-slate-200">{JSON.stringify(result, null, 2)}</pre>
      ) : null}
    </section>
  );
}

function ApprovalQueuePlaceholder() {
  return (
    <section className="rounded-xl border border-slate-800 bg-slate-950/60 p-6">
      <h2 className="text-lg font-black text-white">طابور الاعتماد</h2>
      <p className="mt-2 max-w-2xl text-sm text-slate-400">
        لم تُفعّل قائمة الاعتماد كواجهة مستقلة بعد. حاليًا تُدار حالة اعتماد القواعد من تبويب «محرر قواعد التوافق»، حيث تظهر حالة كل قاعدة (قيد المراجعة / معتمدة / مرفوضة) ضمن قائمة القواعد المسجلة.
      </p>
      <div className="mt-4 rounded-lg border border-dashed border-slate-700 bg-slate-900/40 px-4 py-6 text-sm text-slate-300">
        سيتم لاحقًا توفير طابور اعتماد مخصّص لعرض القواعد المعلّقة واتخاذ إجراء عليها. لا تتوفر إجراءات اعتماد أو رفض من هذه الشاشة في الإصدار الحالي.
      </div>
    </section>
  );
}

export function CompatibilityStudioPage() {
  const [activeTab, setActiveTab] = useState<TabKey>('devices');
  const overview = useQuery({
    queryKey: ['compatibility-overview'],
    queryFn: async () => {
      const result = await window.daman.getCompatibilityStudioOverview();
      if (!result.ok) throw new Error(result.error);
      return result.data as CompatibilityStudioOverview;
    }
  });
  const products = useProducts();
  const profiles = useQuery({
    queryKey: ['compatibility-profiles'],
    queryFn: async () => {
      const result = await window.daman.listCompatibilityProfiles({ limit: 500 });
      if (!result.ok) throw new Error(result.error);
      return (result.data ?? []) as CompatibilityProfile[];
    }
  });
  const devices = useQuery({
    queryKey: ['compatibility-devices-all'],
    queryFn: async () => {
      const result = await window.daman.listCompatibilityDevices({ limit: 500 });
      if (!result.ok) throw new Error(result.error);
      return (result.data ?? []) as DeviceModel[];
    }
  });
  const productRows = useMemo(() => products.data ?? [], [products.data]);
  const profileRows = useMemo(() => profiles.data ?? [], [profiles.data]);
  const deviceRows = useMemo(() => devices.data ?? [], [devices.data]);
  return (
    <div className="space-y-4 text-right" dir="rtl">
      <header className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-black text-white">Compatibility Studio</h1>
          <div className="mt-1 text-sm text-slate-400">Device registry, rules, graph runtime, approvals, conflicts, and import governance.</div>
        </div>
        <div className="rounded-xl border border-cyan-700/40 bg-cyan-950/20 px-4 py-3 text-sm text-cyan-100">Runtime cache: 30s</div>
      </header>
      <div className="flex gap-2 overflow-x-auto rounded-xl border border-slate-800 bg-slate-950/50 p-2">
        {tabs.map((tab) => <button key={tab.key} type="button" onClick={() => setActiveTab(tab.key)} className={activeTab === tab.key ? 'shrink-0 rounded-lg bg-cyan-600 px-4 py-2 text-sm font-black text-white' : 'shrink-0 rounded-lg px-4 py-2 text-sm text-slate-300 hover:bg-slate-800'}>{tab.label}</button>)}
      </div>
      {activeTab === 'devices' ? <DeviceExplorer /> : null}
      {activeTab === 'products' ? <ProductExplorer products={productRows} /> : null}
      {activeTab === 'graph' ? <GraphViewer products={productRows} /> : null}
      {activeTab === 'rules' ? <RuleEditor products={productRows} profiles={profileRows} devices={deviceRows} /> : null}
      {activeTab === 'conflicts' ? <ConflictCenter /> : null}
      {activeTab === 'approvals' ? <ApprovalQueuePlaceholder /> : null}
      {activeTab === 'confidence' ? <ConfidenceDashboard overview={overview.data} /> : null}
      {activeTab === 'import' ? <ImportPreview /> : null}
    </div>
  );
}

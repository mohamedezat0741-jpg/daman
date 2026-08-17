import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocation } from 'react-router-dom';
import { HandoffReviewContextPanel } from '@ui/components/handoffs/HandoffReviewContextPanel';
import { AlertPanel, ModuleShell, StatGrid, TableShell, formatDateTime } from '../common/ModuleShell'
import type { HandoffReviewContext, SaveFileResult, StockCountOverview, StockCountSessionDetail, StockCountSessionMutationResult, StockCountSessionRow } from '../../../shared/types/ipc';

const ACTOR_USER_ID = 'user-admin';

type Product = StockCountOverview['products'][number];
type SessionRow = StockCountSessionRow;
type DraftLine = { productId: string; sku: string; name: string; expectedQty: number; countedQty: number };

function ensureOk<T>(result: { ok: boolean; data?: T; error?: string }) {
  if (!result.ok) throw new Error(result.error);
  return result.data as T;
}

export function StockCountPage() {
  const qc = useQueryClient();
  const location = useLocation();
  const routeHandoffReviewContext = (location.state as { handoffReviewContext?: HandoffReviewContext } | null)?.handoffReviewContext ?? null;
  const [dismissedHandoffId, setDismissedHandoffId] = useState<string | null>(null);
  const [selectedSessionId, setSelectedSessionId] = useState('');
  const [editingSessionId, setEditingSessionId] = useState('');
  const [productId, setProductId] = useState('');
  const [countedQty, setCountedQty] = useState('0');
  const [note, setNote] = useState('');
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [status, setStatus] = useState<{ tone: 'success' | 'warning' | 'error' | 'neutral'; message: string } | null>(null);

  const overviewQuery = useQuery({
    queryKey: ['stock-count'],
    queryFn: async () => ensureOk<StockCountOverview>(await window.daman.getStockCountOverview())
  });
  const data = overviewQuery.data;

  const detailsQuery = useQuery({
    queryKey: ['stock-count-details', selectedSessionId],
    enabled: Boolean(selectedSessionId),
    queryFn: async () => ensureOk<StockCountSessionDetail>(await window.daman.getStockCountSessionDetails(selectedSessionId))
  });
  const details = detailsQuery.data;
  const selectedProduct = (data?.products ?? []).find((item) => item.id === productId) ?? null;

  const refresh = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['stock-count'] }),
      qc.invalidateQueries({ queryKey: ['stock-count-details'] }),
      qc.invalidateQueries({ queryKey: ['products'] }),
      qc.invalidateQueries({ queryKey: ['reports'] }),
      qc.invalidateQueries({ queryKey: ['summary'] })
    ]);
  };

  const resetEditor = () => {
    setEditingSessionId('');
    setSelectedSessionId('');
    setProductId('');
    setCountedQty('0');
    setNote('');
    setLines([]);
  };

  const addLine = () => {
    if (!selectedProduct) return setStatus({ tone: 'warning', message: 'اختر الصنف أولًا.' });
    setLines((current) => [
      ...current.filter((item) => item.productId !== selectedProduct.id),
      { productId: selectedProduct.id, sku: selectedProduct.sku, name: selectedProduct.name, expectedQty: Number(selectedProduct.qtyOnHand || 0), countedQty: Number(countedQty || 0) }
    ]);
    setProductId('');
    setCountedQty('0');
  };

  const saveSession = useMutation({
    mutationFn: async () => {
      if (!lines.length) throw new Error('الجلسة تحتاج أسطرًا');
      if (editingSessionId) {
        return ensureOk(await window.daman.updateStockCountSession({ sessionId: editingSessionId, actorUserId: ACTOR_USER_ID, note, lines: lines.map((line) => ({ productId: line.productId, countedQty: line.countedQty })) }));
      }
      return ensureOk(await window.daman.createStockCountSession({ warehouseId: 'wh-main', actorUserId: ACTOR_USER_ID, note, lines: lines.map((line) => ({ productId: line.productId, countedQty: line.countedQty })) }));
    },
    onSuccess: async (result: StockCountSessionMutationResult) => {
      setStatus({ tone: 'success', message: editingSessionId ? 'تم تحديث جلسة الجرد' : `تم إنشاء جلسة الجرد ${result.sessionNo}.` });
      resetEditor();
      await refresh();
    },
    onError: (error) => setStatus({ tone: 'error', message: (error as Error).message })
  });

  const postSession = useMutation({
    mutationFn: async (sessionId: string) => ensureOk(await window.daman.postStockCountSession({ sessionId, actorUserId: ACTOR_USER_ID })),
    onSuccess: async (result: StockCountSessionMutationResult) => { setStatus({ tone: 'success', message: `تم ترحيل جلسة الجرد. عدد سطور الفرق: ${result.varianceLines ?? 0}.` }); await refresh(); },
    onError: (error) => setStatus({ tone: 'error', message: (error as Error).message })
  });

  const approveSession = useMutation({
    mutationFn: async (sessionId: string) => ensureOk(await window.daman.approveStockCountSession({ sessionId, actorUserId: ACTOR_USER_ID })),
    onSuccess: async () => { setStatus({ tone: 'success', message: 'تم اعتماد الجلسة' }); await refresh(); },
    onError: (error) => setStatus({ tone: 'error', message: (error as Error).message })
  });

  const recountSession = useMutation({
    mutationFn: async (sessionId: string) => ensureOk(await window.daman.recountStockCountSession({ sessionId, actorUserId: ACTOR_USER_ID })),
    onSuccess: async (result: StockCountSessionMutationResult) => { setStatus({ tone: 'success', message: `تم إنشاء جلسة إعادة عد ${result.sessionNo ?? ''}` }); await refresh(); },
    onError: (error) => setStatus({ tone: 'error', message: (error as Error).message })
  });

  const exportSheet = useMutation({
    mutationFn: async () => ensureOk(await window.daman.exportStockCountSheet(selectedSessionId, ACTOR_USER_ID)),
    onSuccess: (result: SaveFileResult) => setStatus({ tone: 'success', message: `تم تصدير ورقة الجرد إلى ${result.filePath}` }),
    onError: (error) => setStatus({ tone: 'error', message: (error as Error).message })
  });

  const exportPdf = useMutation({
    mutationFn: async () => ensureOk(await window.daman.exportStockCountSheetPdf(selectedSessionId, ACTOR_USER_ID)),
    onSuccess: (result: SaveFileResult) => setStatus({ tone: 'success', message: `تم تصدير ورقة الجرد PDF إلى ${result.filePath}` }),
    onError: (error) => setStatus({ tone: 'error', message: (error as Error).message })
  });

  const importSheet = useMutation({
    mutationFn: async () => ensureOk(await window.daman.importStockCountSheet(selectedSessionId, ACTOR_USER_ID)),
    onSuccess: async () => { setStatus({ tone: 'success', message: 'تم استيراد ورقة الجرد وتحديث الجلسة' }); await refresh(); },
    onError: (error) => setStatus({ tone: 'error', message: (error as Error).message })
  });

  const openSessionForEdit = async (sessionId: string) => {
    try {
      const payload = ensureOk<StockCountSessionDetail>(await window.daman.getStockCountSessionDetails(sessionId));
      setEditingSessionId(sessionId);
      setSelectedSessionId(sessionId);
      setNote(payload.session.note || '');
      setLines((payload.lines ?? []).map((line) => ({ productId: line.productId, sku: line.sku, name: line.name, expectedQty: Number(line.expectedQty || 0), countedQty: Number(line.countedQty || 0) })));
      setStatus({ tone: 'neutral', message: `تم فتح الجلسة ${payload.session.sessionNo} للتعديل` });
    } catch (error) {
      setStatus({ tone: 'error', message: (error as Error).message });
    }
  };
  const inventoryReviewContext = routeHandoffReviewContext?.targetModule === 'inventory' && routeHandoffReviewContext.handoffId !== dismissedHandoffId
    ? routeHandoffReviewContext
    : null;

  return (
    <ModuleShell title="الجرد" subtitle="جلسات جرد قابلة للتعديل والاستكمال والاعتماد وإعادة العد واستيراد/تصدير ورقة الجرد.">
      <StatGrid items={[
        { label: 'جلسات الجرد', value: data?.sessions.length ?? 0 },
        { label: 'المسودات', value: (data?.sessions ?? []).filter((row) => row.status === 'draft').length },
        { label: 'الجلسات المعتمدة', value: (data?.sessions ?? []).filter((row) => row.status === 'approved').length },
        { label: 'الجلسات المرحلة', value: (data?.sessions ?? []).filter((row) => row.status === 'posted').length }
      ]} />
      {inventoryReviewContext ? (
        <div className="mb-5">
          <HandoffReviewContextPanel
            handoffReviewContext={inventoryReviewContext}
            onDismiss={() => setDismissedHandoffId(inventoryReviewContext.handoffId)}
          />
        </div>
      ) : null}
      {status ? <div className="mb-4"><AlertPanel tone={status.tone}>{status.message}</AlertPanel></div> : null}

      <div className="mb-5 grid gap-4 xl:grid-cols-[1.2fr_0.8fr]">
        <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="text-lg font-bold">{editingSessionId ? 'تعديل جلسة جرد' : 'جلسة جرد جديدة'}</h3>
            {editingSessionId ? <button onClick={resetEditor} className="rounded-xl border border-slate-700 px-3 py-2 text-sm">إلغاء</button> : null}
          </div>
          <div className="grid gap-3 md:grid-cols-3">
            <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={productId} onChange={(e) => setProductId(e.target.value)}>
              <option value="">اختر الصنف</option>
              {(data?.products ?? []).map((product) => <option key={product.id} value={product.id}>{product.name} · {product.sku}</option>)}
            </select>
            <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" type="number" step="0.01" value={countedQty} onChange={(e) => setCountedQty(e.target.value)} placeholder="الكمية المعدودة" />
            <button onClick={addLine} className="rounded-xl border border-sky-700 bg-sky-950/30 px-4 py-2 font-bold text-sky-200">إضافة للجلسة</button>
          </div>
          <textarea className="mt-3 min-h-24 w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="ملاحظات الجرد" value={note} onChange={(e) => setNote(e.target.value)} />
          <button disabled={!lines.length || saveSession.isPending} onClick={() => saveSession.mutate()} className="mt-3 rounded-xl bg-emerald-600 px-4 py-2 font-bold text-white disabled:opacity-50">{editingSessionId ? 'حفظ التعديل' : 'إنشاء جلسة الجرد'}</button>
        </div>
        <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4">
          <h3 className="mb-4 text-lg font-bold">معاينة أسطر الجرد</h3>
          <TableShell headers={['SKU', 'الصنف', 'المتوقع', 'المعدود', 'الفرق', 'حذف']} emptyText="لا توجد أسطر جرد" rows={lines.map((line) => [line.sku, line.name, line.expectedQty, line.countedQty, line.countedQty - line.expectedQty, <button key={line.productId} onClick={() => setLines((current) => current.filter((item) => item.productId !== line.productId))} className="rounded-xl border border-rose-700 px-3 py-1 text-xs text-rose-200">حذف</button>])} />
        </div>
      </div>

      <div className="mb-5">
        <h3 className="mb-3 text-lg font-bold">جلسات الجرد السابقة</h3>
        <TableShell headers={['رقم الجلسة', 'الحالة', 'عدد السطور', 'سطور الفرق', 'إجمالي الفرق', 'التاريخ', 'إجراءات']} emptyText="لا توجد جلسات جرد" rows={(data?.sessions ?? []).map((row) => [
          <button key={`${row.id}-view`} onClick={() => setSelectedSessionId(row.id)} className="font-bold text-emerald-300 hover:underline">{row.sessionNo}</button>,
          row.status,
          row.linesCount,
          row.varianceLines,
          row.totalVariance,
          formatDateTime(row.createdAt),
          <div key={`${row.id}-actions`} className="flex flex-wrap gap-2">
            {row.status === 'draft' ? <button onClick={() => openSessionForEdit(row.id)} className="rounded-xl border border-slate-700 px-3 py-1 text-xs">فتح</button> : null}
            {row.status === 'draft' ? <button onClick={() => approveSession.mutate(row.id)} className="rounded-xl border border-violet-700 px-3 py-1 text-xs text-violet-200">اعتماد</button> : null}
            {(row.status === 'draft' || row.status === 'approved') ? <button onClick={() => postSession.mutate(row.id)} className="rounded-xl border border-emerald-700 px-3 py-1 text-xs text-emerald-200">ترحيل</button> : null}
            <button onClick={() => recountSession.mutate(row.id)} className="rounded-xl border border-amber-700 px-3 py-1 text-xs text-amber-200">إعادة عد</button>
          </div>
        ])} />
      </div>

      {details?.session ? (
        <div className="space-y-5">
          <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4">
            <div className="mb-3 flex flex-wrap items-center gap-2 justify-between">
              <h3 className="text-lg font-bold">تفاصيل الجلسة</h3>
              <div className="flex flex-wrap gap-2">
                <button onClick={() => exportSheet.mutate()} className="rounded-xl border border-slate-700 px-3 py-2 text-sm">تصدير Excel</button>
                <button onClick={() => exportPdf.mutate()} className="rounded-xl border border-violet-700 px-3 py-2 text-sm text-violet-200">ورقة PDF</button>
                {details.session.status !== 'posted' ? <button onClick={() => importSheet.mutate()} className="rounded-xl border border-sky-700 px-3 py-2 text-sm text-sky-200">استيراد الورقة</button> : null}
              </div>
            </div>
            <div className="space-y-2 text-sm text-slate-300">
              <div><span className="text-slate-500">الرقم:</span> {details.session.sessionNo}</div>
              <div><span className="text-slate-500">الحالة:</span> {details.session.status}</div>
              <div><span className="text-slate-500">الملاحظات:</span> {details.session.note || '-'}</div>
              <div><span className="text-slate-500">الإنشاء:</span> {formatDateTime(details.session.createdAt)}</div>
              {details.session.postedAt ? <div><span className="text-slate-500">الترحيل:</span> {formatDateTime(details.session.postedAt)}</div> : null}
            </div>
          </div>
          <div>
            <h3 className="mb-3 text-lg font-bold">سطور الجلسة</h3>
            <TableShell headers={['SKU', 'الصنف', 'المتوقع', 'المعدود', 'الفرق']} emptyText="لا توجد سطور" rows={(details.lines ?? []).map((line) => [line.sku, line.name, line.expectedQty, line.countedQty, line.varianceQty])} />
          </div>

          <div>
            <h3 className="mb-3 text-lg font-bold">سجل التصدير</h3>
            <TableShell
              headers={['نوع الإخراج', 'اسم الملف', 'المستخدم', 'التاريخ']}
              emptyText="لا توجد عمليات تصدير مسجلة"
              rows={(details.outputLogs ?? []).map((row) => [row.outputKind, row.fileName || '-', row.actorUserId || '-', formatDateTime(row.createdAt)])}
            />
          </div>
        </div>
      ) : null}
    </ModuleShell>
  );
}

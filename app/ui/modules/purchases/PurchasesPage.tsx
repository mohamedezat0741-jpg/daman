import { Suspense, lazy, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocation } from 'react-router-dom';
import type { HandoffReviewContext, PurchaseDetailsPayload, PurchasePaymentMethod, PurchasesOverview, SupplierReturnRefundMethod } from '@shared/types/ipc';
import { useAuth } from '@ui/auth/AuthContext';
import { HandoffReviewContextPanel } from '@ui/components/handoffs/HandoffReviewContextPanel';
import { AlertPanel, ModuleShell, StatGrid, formatMoney } from '../common/ModuleShell';
import { ensureOk, PurchaseSectionFallback, type DraftLine, type StatusState } from './shared';

const PurchaseDraftSection = lazy(async () => import('./sections/PurchaseDraftSection').then((m) => ({ default: m.PurchaseDraftSection })));
const PurchasesListSection = lazy(async () => import('./sections/PurchasesListSection').then((m) => ({ default: m.PurchasesListSection })));
const PurchaseDetailsSidebarSection = lazy(async () => import('./sections/PurchaseDetailsSidebarSection').then((m) => ({ default: m.PurchaseDetailsSidebarSection })));
const PurchaseDetailsTablesSection = lazy(async () => import('./sections/PurchaseDetailsTablesSection').then((m) => ({ default: m.PurchaseDetailsTablesSection })));

export function PurchasesPage() {
  const qc = useQueryClient();
  const location = useLocation();
  const { session } = useAuth();
  const actorUserId = session?.user?.id || 'system';
  const routeHandoffReviewContext = (location.state as { handoffReviewContext?: HandoffReviewContext } | null)?.handoffReviewContext ?? null;
  const [dismissedHandoffId, setDismissedHandoffId] = useState<string | null>(null);
  const [supplierId, setSupplierId] = useState('');
  const [productId, setProductId] = useState('');
  const [qty, setQty] = useState('1');
  const [cost, setCost] = useState('0');
  const [discountTotal, setDiscountTotal] = useState('0');
  const [taxTotal, setTaxTotal] = useState('0');
  const [cashPaid, setCashPaid] = useState('0');
  const [creditPaid, setCreditPaid] = useState('0');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [editingPurchaseId, setEditingPurchaseId] = useState('');
  const [selectedPurchaseId, setSelectedPurchaseId] = useState('');
  const [latePaymentAmount, setLatePaymentAmount] = useState('0');
  const [latePaymentMethod, setLatePaymentMethod] = useState<'cash' | 'wallet' | 'card' | 'credit'>('cash');
  const [refundMethod, setRefundMethod] = useState<'cash' | 'wallet' | 'credit'>('cash');
  const [returnQtyMap, setReturnQtyMap] = useState<Record<string, string>>({});
  const [status, setStatus] = useState<StatusState>(null);

  const overviewQuery = useQuery({
    queryKey: ['purchases'],
    queryFn: async () => ensureOk<PurchasesOverview>(await window.daman.getPurchasesOverview())
  });
  const data = overviewQuery.data;

  const detailsQuery = useQuery({
    queryKey: ['purchase-details', selectedPurchaseId],
    enabled: Boolean(selectedPurchaseId),
    queryFn: async () => ensureOk<PurchaseDetailsPayload>(await window.daman.getPurchaseDetails(selectedPurchaseId))
  });
  const selectedDetails = detailsQuery.data;

  const selectedProduct = useMemo(() => (data?.products ?? []).find((item) => item.id === productId) ?? null, [data?.products, productId]);
  const purchaseReviewContext = routeHandoffReviewContext?.targetModule === 'purchases' && routeHandoffReviewContext.handoffId !== dismissedHandoffId
    ? routeHandoffReviewContext
    : null;
  const subtotal = lines.reduce((sum, line) => sum + line.qty * line.cost, 0);
  const total = subtotal - Number(discountTotal || 0) + Number(taxTotal || 0);

  const refresh = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['purchases'] }),
      qc.invalidateQueries({ queryKey: ['purchase-details'] }),
      qc.invalidateQueries({ queryKey: ['products'] }),
      qc.invalidateQueries({ queryKey: ['reports'] }),
      qc.invalidateQueries({ queryKey: ['invoice-archive'] })
    ]);
  };

  const resetDraft = () => {
    setEditingPurchaseId('');
    setSupplierId('');
    setProductId('');
    setQty('1');
    setCost('0');
    setDiscountTotal('0');
    setTaxTotal('0');
    setCashPaid('0');
    setCreditPaid('0');
    setNotes('');
    setLines([]);
  };

  const addLine = () => {
    if (!selectedProduct) return setStatus({ tone: 'warning', message: 'اختر الصنف أولًا.' });
    const parsedQty = Number(qty || 0);
    const parsedCost = Number(cost || 0);
    if (parsedQty <= 0) return setStatus({ tone: 'warning', message: 'كمية الشراء يجب أن تكون أكبر من صفر.' });
    if (parsedCost < 0) return setStatus({ tone: 'warning', message: 'تكلفة الشراء غير صالحة.' });
    setLines((current) => {
      const existing = current.find((row) => row.productId === selectedProduct.id);
      if (existing) {
        return current.map((row) => row.productId === selectedProduct.id ? { ...row, qty: row.qty + parsedQty, cost: parsedCost || row.cost } : row);
      }
      return [...current, { productId: selectedProduct.id, sku: selectedProduct.sku, name: selectedProduct.name, qty: parsedQty, cost: parsedCost || selectedProduct.costPrice || 0 }];
    });
    setProductId('');
    setQty('1');
    setCost('0');
  };

  const savePurchase = useMutation({
    mutationFn: async (mode: 'draft' | 'posted') => {
      const payload = {
        supplierId,
        warehouseId: 'wh-main',
        userId: actorUserId,
        notes,
        mode,
        discountTotal: Number(discountTotal || 0),
        taxTotal: Number(taxTotal || 0),
        lines: lines.map((line) => ({ productId: line.productId, qty: line.qty, cost: line.cost })),
        payments: [
          Number(cashPaid) > 0 ? { method: 'cash', amount: Number(cashPaid), cashboxId: 'cashbox-main' } : null,
          Number(creditPaid) > 0 ? { method: 'credit', amount: Number(creditPaid) } : null
        ].filter(Boolean)
      };
      if (editingPurchaseId) {
        if (mode !== 'draft') throw new Error('عدّل المسودة أولًا ثم رحّلها من الجدول');
        return ensureOk(await window.daman.updatePurchaseDraft({ purchaseId: editingPurchaseId, ...payload }));
      }
      return ensureOk(await window.daman.createPurchase(payload));
    },
    onSuccess: async (result: { purchaseNo?: string; status?: string }) => {
      setStatus({ tone: 'success', message: editingPurchaseId ? 'تم تحديث مسودة الشراء' : `تم ${result.status === 'draft' ? 'حفظ' : 'ترحيل'} فاتورة الشراء ${result.purchaseNo}.` });
      resetDraft();
      await refresh();
    },
    onError: (error) => setStatus({ tone: 'error', message: (error as Error).message })
  });

  const postDraft = useMutation({
    mutationFn: async (purchaseId: string) => ensureOk(await window.daman.postPurchase({ purchaseId, actorUserId })),
    onSuccess: async (result: { purchaseNo?: string }) => { setStatus({ tone: 'success', message: `تم ترحيل الفاتورة ${result.purchaseNo}.` }); await refresh(); },
    onError: (error) => setStatus({ tone: 'error', message: (error as Error).message })
  });

  const cancelDraft = useMutation({
    mutationFn: async (purchaseId: string) => ensureOk(await window.daman.cancelPurchaseDraft({ purchaseId, actorUserId })),
    onSuccess: async () => { setStatus({ tone: 'success', message: 'تم إلغاء المسودة' }); if (selectedPurchaseId) setSelectedPurchaseId(''); await refresh(); },
    onError: (error) => setStatus({ tone: 'error', message: (error as Error).message })
  });

  const addLatePayment = useMutation({
    mutationFn: async () => ensureOk(await window.daman.addPurchasePayment({ purchaseId: selectedPurchaseId, actorUserId, method: latePaymentMethod, amount: Number(latePaymentAmount || 0), cashboxId: 'cashbox-main', walletId: latePaymentMethod === 'wallet' ? 'wallet-main' : undefined })),
    onSuccess: async () => { setLatePaymentAmount('0'); setStatus({ tone: 'success', message: 'تم إضافة السداد اللاحق' }); await refresh(); },
    onError: (error) => setStatus({ tone: 'error', message: (error as Error).message })
  });

  const createSupplierReturn = useMutation({
    mutationFn: async () => {
      const items = (selectedDetails?.lines ?? [])
        .map((line) => ({ purchaseItemId: line.id, qty: Number(returnQtyMap[line.id] || 0), refundTotal: Number(returnQtyMap[line.id] || 0) * Number(line.cost || 0) }))
        .filter((row) => row.qty > 0);
      return ensureOk(await window.daman.createSupplierReturn({ purchaseId: selectedPurchaseId, userId: actorUserId, refundMethod, cashboxId: 'cashbox-main', walletId: refundMethod === 'wallet' ? 'wallet-main' : undefined, items }));
    },
    onSuccess: async (result: { returnNo?: string }) => { setReturnQtyMap({}); setStatus({ tone: 'success', message: `تم إنشاء مرتجع المورد ${result.returnNo ?? ''}` }); await refresh(); },
    onError: (error) => setStatus({ tone: 'error', message: (error as Error).message })
  });

  const openDraftForEdit = async (purchaseId: string) => {
    try {
      const payload = ensureOk<PurchaseDetailsPayload>(await window.daman.getPurchaseDetails(purchaseId));
      setEditingPurchaseId(purchaseId);
      setSelectedPurchaseId(purchaseId);
      setSupplierId(payload.header.supplierId);
      setNotes(payload.header.notes || '');
      setDiscountTotal(String(payload.header.discountTotal ?? 0));
      setTaxTotal(String(payload.header.taxTotal ?? 0));
      const cash = (payload.payments ?? []).filter((row) => row.method === 'cash').reduce((sum, row) => sum + Number(row.amount || 0), 0);
      const credit = (payload.payments ?? []).filter((row) => row.method === 'credit').reduce((sum, row) => sum + Number(row.amount || 0), 0);
      setCashPaid(String(cash || 0));
      setCreditPaid(String(credit || 0));
      setLines((payload.lines ?? []).map((line) => ({ productId: line.productId, sku: line.sku, name: line.name, qty: Number(line.qty), cost: Number(line.cost) })));
      setStatus({ tone: 'neutral', message: `تم فتح المسودة ${payload.header.docNo} للتعديل` });
    } catch (error) {
      setStatus({ tone: 'error', message: (error as Error).message });
    }
  };

  const printPurchase = async () => {
    if (!selectedDetails?.header) return;
    const printResult = await window.daman.printDocument({
      kind: 'purchase-invoice',
      title: `فاتورة شراء ${selectedDetails.header.docNo}`,
      payload: selectedDetails
    });
    if (!printResult.ok) setStatus({ tone: 'error', message: printResult.error || 'تعذر تنفيذ الطباعة' });
  };

  return (
    <ModuleShell title="المشتريات" subtitle="إغلاق دورة الشراء فعليًا: إنشاء وتعديل مسودة وترحيل وسداد لاحق ومرتجع مورد وطباعة.">
      <StatGrid items={[
        { label: 'فواتير الشراء', value: data?.purchases.length ?? 0 },
        { label: 'المسودات', value: (data?.purchases ?? []).filter((row) => row.status === 'draft').length },
        { label: 'مرتجعات الموردين', value: data?.supplierReturns.length ?? 0 },
        { label: 'إجمالي الشراء', value: formatMoney((data?.purchases ?? []).reduce((sum, row) => sum + Number(row.total || 0), 0)) }
      ]} />

      {purchaseReviewContext ? (
        <div className="mb-5">
          <HandoffReviewContextPanel
            handoffReviewContext={purchaseReviewContext}
            onDismiss={() => setDismissedHandoffId(purchaseReviewContext.handoffId)}
          />
        </div>
      ) : null}

      {status ? <div className="mb-4"><AlertPanel tone={status.tone}>{status.message}</AlertPanel></div> : null}

      <Suspense fallback={<PurchaseSectionFallback>جارٍ تحميل نموذج المشتريات...</PurchaseSectionFallback>}>
        <PurchaseDraftSection
          editingPurchaseId={editingPurchaseId}
          supplierId={supplierId}
          productId={productId}
          qty={qty}
          cost={cost}
          discountTotal={discountTotal}
          taxTotal={taxTotal}
          cashPaid={cashPaid}
          creditPaid={creditPaid}
          notes={notes}
          lines={lines}
          products={data?.products ?? []}
          suppliers={data?.suppliers ?? []}
          subtotal={subtotal}
          total={total}
          isSaving={savePurchase.isPending}
          onReset={resetDraft}
          onAddLine={addLine}
          onRemoveLine={(lineProductId) => setLines((current) => current.filter((item) => item.productId !== lineProductId))}
          onSaveDraft={() => savePurchase.mutate('draft')}
          onPostNow={() => savePurchase.mutate('posted')}
          setSupplierId={setSupplierId}
          setProductId={setProductId}
          setQty={setQty}
          setCost={setCost}
          setDiscountTotal={setDiscountTotal}
          setTaxTotal={setTaxTotal}
          setCashPaid={setCashPaid}
          setCreditPaid={setCreditPaid}
          setNotes={setNotes}
        />
      </Suspense>

      <Suspense fallback={<PurchaseSectionFallback>جارٍ تحميل قائمة المشتريات...</PurchaseSectionFallback>}>
        <PurchasesListSection
          purchases={data?.purchases ?? []}
          isLoading={overviewQuery.isLoading}
          onSelectPurchase={setSelectedPurchaseId}
          onOpenDraft={openDraftForEdit}
          onPostDraft={(purchaseId) => postDraft.mutate(purchaseId)}
          onCancelDraft={(purchaseId) => cancelDraft.mutate(purchaseId)}
        />
      </Suspense>

      {selectedDetails?.header ? (
        <div className="grid gap-5 xl:grid-cols-[0.95fr_1.05fr]">
          <Suspense fallback={<PurchaseSectionFallback>جارٍ تحميل ملخص الفاتورة...</PurchaseSectionFallback>}>
            <PurchaseDetailsSidebarSection
              details={selectedDetails}
              latePaymentAmount={latePaymentAmount}
              latePaymentMethod={latePaymentMethod}
              refundMethod={refundMethod}
              returnQtyMap={returnQtyMap}
              isAddingLatePayment={addLatePayment.isPending}
              isCreatingReturn={createSupplierReturn.isPending}
              onPrint={printPurchase}
              onAddLatePayment={() => addLatePayment.mutate()}
              onCreateReturn={() => createSupplierReturn.mutate()}
              setLatePaymentAmount={setLatePaymentAmount}
              setLatePaymentMethod={setLatePaymentMethod}
              setRefundMethod={setRefundMethod}
              setReturnQty={(lineId, value) => setReturnQtyMap((current) => ({ ...current, [lineId]: value }))}
            />
          </Suspense>

          <Suspense fallback={<PurchaseSectionFallback>جارٍ تحميل جداول الفاتورة...</PurchaseSectionFallback>}>
            <PurchaseDetailsTablesSection details={selectedDetails} supplierReturns={data?.supplierReturns ?? []} />
          </Suspense>
        </div>
      ) : (
        <div className="mt-6">
          <h3 className="mb-3 text-lg font-bold">مرتجعات الموردين</h3>
          <div className="rounded-2xl border border-slate-800 bg-slate-950/50 p-4 text-sm text-slate-400">اختر فاتورة شراء لعرض تفاصيلها أو إنشاء مرتجع مرتبط بها.</div>
        </div>
      )}
    </ModuleShell>
  );
}

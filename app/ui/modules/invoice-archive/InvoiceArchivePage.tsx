import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertPanel, ModuleShell, StatGrid, TableShell, formatMoney, formatDateTime } from '../common/ModuleShell'
import type { ArchiveDocumentDetail, InvoiceArchiveOverview } from '../../../shared/types/ipc';

const ACTOR_USER_ID = 'user-admin';

function docTypeLabel(docType: string) {
  return {
    sale: 'بيع',
    return: 'مرتجع بيع',
    purchase: 'شراء',
    supplier_return: 'مرتجع مورد'
  }[docType] ?? docType;
}

export function InvoiceArchivePage() {
  const [search, setSearch] = useState('');
  const [docType, setDocType] = useState('');
  const [status, setStatus] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [party, setParty] = useState('');
  const [selectedDoc, setSelectedDoc] = useState<{ docType: string; id: string } | null>(null);
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(30);

  const filters = useMemo(() => ({ search, docType, status, from, to, party, page, pageSize }), [search, docType, status, from, to, party, page, pageSize]);

  const overviewQuery = useQuery({
    queryKey: ['invoice-archive', filters],
    queryFn: async () => {
      const result = await window.daman.getInvoiceArchiveOverview(filters);
      if (!result.ok || !result.data) throw new Error(result.error || 'تعذر تحميل الأرشيف');
      return result.data;
    }
  });

  const detailsQuery = useQuery({
    queryKey: ['invoice-archive-document', selectedDoc?.docType, selectedDoc?.id],
    enabled: Boolean(selectedDoc),
    queryFn: async () => {
      const result = await window.daman.getArchiveDocument(selectedDoc!.docType, selectedDoc!.id);
      if (!result.ok || !result.data) throw new Error(result.error || 'تعذر تحميل تفاصيل المستند');
      return result.data;
    }
  });

  const docsPayload: InvoiceArchiveOverview | undefined = overviewQuery.data;
  const docs = docsPayload?.documents ?? [];
  const totalPages = Number(docsPayload?.totalPages ?? 1);
  const selectedDocs = docs.filter((row) => selectedKeys.includes(`${row.docType}:${row.id}`));
  const detail: ArchiveDocumentDetail | undefined = detailsQuery.data;

  const resetToFirstPage = () => {
    setPage(1);
    setSelectedKeys([]);
  };

  const toggleSelected = (key: string) => setSelectedKeys((current) => current.includes(key) ? current.filter((item) => item !== key) : [...current, key]);
  const toggleSelectAll = () => setSelectedKeys((current) => current.length === docs.length ? [] : docs.map((row) => `${row.docType}:${row.id}`));

  const exportCurrentPdf = async () => {
    if (!selectedDoc) return setFeedback('اختر مستندًا أولًا');
    const result = await window.daman.exportArchiveDocumentPdf(selectedDoc.docType, selectedDoc.id, ACTOR_USER_ID);
    setFeedback(result.ok ? 'تم حفظ PDF للمستند' : result.error || 'فشل استخراج PDF');
    if (result.ok) await detailsQuery.refetch();
  };

  const exportBundlePdf = async () => {
    if (!selectedDocs.length) return setFeedback('اختر مستندًا واحدًا على الأقل');
    const result = await window.daman.exportArchiveBundlePdf(selectedDocs.map((row) => ({ docType: row.docType, entityId: row.id })), ACTOR_USER_ID);
    setFeedback(result.ok ? 'تم حفظ ملف PDF مجمع للمستندات المحددة' : result.error || 'فشل إنشاء PDF المجمع');
    if (selectedDoc && result.ok) await detailsQuery.refetch();
  };

  const printCurrent = async () => {
    if (!selectedDoc || !detail) return;
    const printResult = await window.daman.printDocument({
      kind: 'archive-document',
      title: `${docTypeLabel(selectedDoc.docType)} ${detail.header?.docNo || ''}`.trim(),
      payload: { docType: selectedDoc.docType, detail }
    });
    if (!printResult.ok) setFeedback(printResult.error || 'تعذر تنفيذ الطباعة');
  };

  const bulkPrint = async () => {
    if (!docs.length) return setFeedback('لا توجد مستندات للطباعة');
    const printResult = await window.daman.printDocument({
      kind: 'archive-overview',
      title: 'أرشيف المستندات',
      payload: { documents: docs }
    });
    if (!printResult.ok) setFeedback(printResult.error || 'تعذر تنفيذ الطباعة');
  };

  const exportCsv = () => {
    if (!docs.length) return setFeedback('لا توجد مستندات للتصدير');
    const rows = [['type', 'docNo', 'party', 'staff', 'total', 'status', 'createdAt'], ...docs.map((row) => [row.docType, row.docNo, row.partyName, row.staffName || '', String(row.total), row.status, formatDateTime(row.createdAt)])];
    const csv = rows.map((row) => row.map((cell) => `"${String(cell ?? '').replaceAll('"', '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `invoice-archive-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    setFeedback('تم تجهيز ملف CSV للأرشيف');
  };

  return (
    <ModuleShell title="أرشيف الفواتير" subtitle="أرشيف موحد مع فلترة وتفاصيل وطباعة وتصدير للمستندات التشغيلية.">
      <div className="mb-5 grid gap-3 md:grid-cols-3 xl:grid-cols-6">
        <input className="rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 outline-none" value={search} onChange={(e) => { setSearch(e.target.value); resetToFirstPage(); }} placeholder="بحث عام" />
        <select className="rounded-xl border border-slate-700 bg-slate-950 px-4 py-3" value={docType} onChange={(e) => { setDocType(e.target.value); resetToFirstPage(); }}>
          <option value="">كل الأنواع</option>
          <option value="sale">بيع</option>
          <option value="return">مرتجع بيع</option>
          <option value="purchase">شراء</option>
          <option value="supplier_return">مرتجع مورد</option>
        </select>
        <input className="rounded-xl border border-slate-700 bg-slate-950 px-4 py-3" value={party} onChange={(e) => { setParty(e.target.value); resetToFirstPage(); }} placeholder="الطرف" />
        <input className="rounded-xl border border-slate-700 bg-slate-950 px-4 py-3" value={status} onChange={(e) => { setStatus(e.target.value); resetToFirstPage(); }} placeholder="الحالة" />
        <input className="rounded-xl border border-slate-700 bg-slate-950 px-4 py-3" type="date" value={from} onChange={(e) => { setFrom(e.target.value); resetToFirstPage(); }} />
        <input className="rounded-xl border border-slate-700 bg-slate-950 px-4 py-3" type="date" value={to} onChange={(e) => { setTo(e.target.value); resetToFirstPage(); }} />
      </div>

      <div className="mb-4 flex flex-wrap gap-2">
        <button onClick={bulkPrint} className="rounded-xl border border-slate-700 px-4 py-2 text-sm font-bold">طباعة القائمة</button>
        <button onClick={exportCsv} className="rounded-xl border border-slate-700 px-4 py-2 text-sm font-bold">تصدير CSV</button>
        <button onClick={exportBundlePdf} className="rounded-xl border border-violet-700 px-4 py-2 text-sm font-bold text-violet-200">PDF مجمع للمحدد</button>
      </div>

      <StatGrid items={[
        { label: 'عدد المستندات', value: Number(docsPayload?.summary?.documentsCount ?? 0) },
        { label: 'إجمالي البيع', value: formatMoney(Number(docsPayload?.summary?.salesTotal ?? 0)) },
        { label: 'إجمالي الشراء', value: formatMoney(Number(docsPayload?.summary?.purchasesTotal ?? 0)) },
        { label: 'إجمالي المرتجعات', value: formatMoney(Number(docsPayload?.summary?.returnsTotal ?? 0)) }
      ]} />

      {feedback ? <div className="my-4"><AlertPanel tone="success">{feedback}</AlertPanel></div> : null}

      <div className="mt-5 grid gap-5 xl:grid-cols-[1.2fr_0.8fr]">
        <div>
          <TableShell
            headers={[
              <input key="all" type="checkbox" checked={docs.length > 0 && selectedKeys.length === docs.length} onChange={toggleSelectAll} />,
              'النوع', 'الرقم', 'الطرف', 'المندوب', 'الإجمالي', 'الحالة', 'التاريخ'
            ]}
            emptyText="لا توجد مستندات"
            rows={docs.map((row) => {
              const key = `${row.docType}:${row.id}`;
              return [
                <input key={`${key}-checkbox`} type="checkbox" checked={selectedKeys.includes(key)} onChange={() => toggleSelected(key)} />,
                <button key={`${key}-open`} onClick={() => setSelectedDoc({ docType: row.docType, id: row.id })} className="font-bold text-emerald-300 hover:underline">{docTypeLabel(row.docType)}</button>,
                row.docNo,
                row.partyName,
                row.staffName || '-',
                formatMoney(Number(row.total || 0)),
                row.status,
                formatDateTime(row.createdAt)
              ];
            })}
          />
          <div className="mt-4 flex items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-950 p-3 text-sm text-slate-300">
            <div>الصفحة {page} من {totalPages}</div>
            <div className="flex items-center gap-2">
              <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={pageSize} onChange={(e) => { setPageSize(Number(e.target.value)); resetToFirstPage(); }}>
                {[20, 30, 50, 100].map((size) => <option key={size} value={size}>{size}</option>)}
              </select>
              <button disabled={page <= 1} onClick={() => setPage((current) => Math.max(1, current - 1))} className="rounded-xl border border-slate-700 px-3 py-2 disabled:opacity-50">السابق</button>
              <button disabled={page >= totalPages} onClick={() => setPage((current) => Math.min(totalPages, current + 1))} className="rounded-xl border border-slate-700 px-3 py-2 disabled:opacity-50">التالي</button>
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4">
          <div className="mb-4 flex flex-wrap gap-2">
            <button disabled={!selectedDoc} onClick={printCurrent} className="rounded-xl border border-slate-700 px-4 py-2 text-sm font-bold disabled:opacity-50">طباعة المستند</button>
            <button disabled={!selectedDoc} onClick={exportCurrentPdf} className="rounded-xl border border-violet-700 px-4 py-2 text-sm font-bold text-violet-200 disabled:opacity-50">PDF</button>
          </div>

          {!selectedDoc ? <AlertPanel tone="neutral">اختر مستندًا من القائمة لعرض التفاصيل.</AlertPanel> : null}
          {detailsQuery.isLoading ? <AlertPanel tone="neutral">جاري تحميل التفاصيل...</AlertPanel> : null}
          {detailsQuery.isError ? <AlertPanel tone="error">{(detailsQuery.error as Error).message}</AlertPanel> : null}

          {detail?.header ? (
            <div className="space-y-4">
              <div className="space-y-2 text-sm text-slate-300">
                <div><span className="text-slate-500">النوع:</span> {docTypeLabel(selectedDoc!.docType)}</div>
                <div><span className="text-slate-500">الرقم:</span> {detail.header.docNo}</div>
                <div><span className="text-slate-500">الطرف:</span> {detail.header.partyName || '-'}</div>
                <div><span className="text-slate-500">المندوب:</span> {detail.header.staffName || '-'}</div>
                <div><span className="text-slate-500">الحالة:</span> {detail.header.status || '-'}</div>
                <div><span className="text-slate-500">الإجمالي:</span> {formatMoney(Number(detail.header.total || 0))}</div>
                <div><span className="text-slate-500">التاريخ:</span> {formatDateTime(detail.header.createdAt)}</div>
              </div>

              <TableShell
                headers={['SKU', 'الصنف', 'الكمية', 'السعر/التكلفة', 'الإجمالي']}
                emptyText="لا توجد سطور"
                rows={(detail.lines ?? []).map((row) => [row.sku || '-', row.name || '-', row.qty || '-', row.price ?? row.cost ?? '-', row.lineTotal ?? '-'])}
              />

              <TableShell
                headers={['طريقة الدفع', 'القيمة', 'المرجع']}
                emptyText="لا توجد قيود سداد مرتبطة"
                rows={(detail.payments ?? []).map((row) => [row.method, formatMoney(Number(row.amount || 0)), row.referenceCode || row.walletId || row.cashboxId || row.terminalId || '-'])}
              />

              <TableShell
                headers={['نوع الإخراج', 'الملف', 'المستخدم', 'التاريخ']}
                emptyText="لا توجد عمليات تصدير مسجلة"
                rows={(detail.outputLogs ?? []).map((row) => [row.outputKind, row.fileName || '-', row.actorUserId || '-', formatDateTime(row.createdAt)])}
              />
            </div>
          ) : null}
        </div>
      </div>
    </ModuleShell>
  );
}

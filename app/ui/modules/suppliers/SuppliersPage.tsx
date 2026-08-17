import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import type { SupplierLedgerEntry, SupplierListRow, SuppliersOverview, SupplierStatementPayload } from '@shared/types/ipc';
import { useAuth } from '@ui/auth/AuthContext';
import { AlertPanel, ModuleShell, StatGrid, TableShell, formatMoney, formatDateTime } from '../common/ModuleShell'

function ensureOk<T>(result: { ok: boolean; data?: T; error?: string }) {
  if (!result.ok) throw new Error(result.error || 'حدث خطأ غير متوقع');
  return result.data as T;
}

export function SuppliersPage() {
  const queryClient = useQueryClient();
  const { session } = useAuth();
  const actorUserId = session?.user?.id || 'system';

  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [openingBalance, setOpeningBalance] = useState('0');
  const [status, setStatus] = useState<{ tone: 'success' | 'warning' | 'error' | 'neutral'; text: string } | null>(null);
  const [selectedSupplierId, setSelectedSupplierId] = useState('');
  const [supplierMessage, setSupplierMessage] = useState('');

  const supplierStatementQuery = useQuery({
    queryKey: ['supplier-statement', selectedSupplierId],
    enabled: Boolean(selectedSupplierId),
    queryFn: async () => ensureOk<SupplierStatementPayload>(await window.daman.getSupplierStatement(selectedSupplierId))
  });

  const { data } = useQuery({
    queryKey: ['suppliers'],
    queryFn: async () => ensureOk<SuppliersOverview>(await window.daman.listSuppliers())
  });

  const createSupplier = useMutation({
    mutationFn: async () => ensureOk(await window.daman.createSupplier({ code, name, phone, openingBalance: Number(openingBalance), actorUserId })),
    onSuccess: async () => {
      setCode('');
      setName('');
      setPhone('');
      setOpeningBalance('0');
      setStatus({ tone: 'success', text: 'تمت إضافة المورد وقيده الافتتاحي.' });
      await queryClient.invalidateQueries({ queryKey: ['suppliers'] });
    },
    onError: (error) => setStatus({ tone: 'error', text: (error as Error).message })
  });

  const sendSupplierStatement = useMutation({
    mutationFn: async (supplierId: string) => {
      await ensureOk(await window.daman.sendSupplierStatementWhatsApp(supplierId, actorUserId));
      return supplierId;
    },
    onSuccess: () => setStatus({ tone: 'success', text: 'تم إرسال كشف حساب المورد عبر واتساب.' }),
    onError: (error) => setStatus({ tone: 'error', text: (error as Error).message })
  });

  const sendSupplierMessage = useMutation({
    mutationFn: async (payload: { supplier: SupplierListRow; message: string }) => {
      await ensureOk(await window.daman.sendSupplierWhatsApp(payload.supplier.id, payload.message, actorUserId));
      return payload.supplier;
    },
    onSuccess: (supplier) => {
      setStatus({ tone: 'success', text: `تم إرسال رسالة واتساب إلى المورد ${supplier.name}.` });
      setSelectedSupplierId('');
      setSupplierMessage('');
    },
    onError: (error) => setStatus({ tone: 'error', text: (error as Error).message })
  });

  const rows = data?.items ?? [];
  const ledgers = data?.ledgers ?? [];
  const selectedSupplier = useMemo(() => rows.find((row) => row.id === selectedSupplierId) ?? null, [rows, selectedSupplierId]);

  const openSupplierStatement = (supplier: SupplierListRow) => {
    setSelectedSupplierId(supplier.id);
    setSupplierMessage(`مرحبًا ${supplier.name}، هذه رسالة من DAMAN POS بخصوص حساب المورد.`);
    setStatus(null);
  };

  const printStatement = async () => {
    if (!supplierStatementQuery.data) return;
    const printResult = await window.daman.printDocument({
      kind: 'supplier-statement',
      title: `كشف حساب ${supplierStatementQuery.data.supplier.name}`,
      payload: supplierStatementQuery.data
    });
    if (!printResult.ok) setStatus({ tone: 'error', text: printResult.error || 'تعذر تنفيذ الطباعة.' });
  };

  return (
    <ModuleShell title="الموردون" subtitle="إدارة الموردين مع الرصيد والقيود وخيارات التواصل من نفس الشاشة.">
      <StatGrid items={[
        { label: 'عدد الموردين', value: rows.length },
        { label: 'إجمالي الأرصدة', value: formatMoney(rows.reduce((sum, row) => sum + row.balance, 0)) },
        { label: 'إجمالي قيود الأستاذ', value: ledgers.length },
        { label: 'حالة النموذج', value: createSupplier.isPending ? 'جارٍ الحفظ' : 'جاهز' }
      ]} />

      <div className="mb-5 grid gap-3 rounded-2xl border border-slate-800 bg-slate-950 p-4 md:grid-cols-5">
        <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="الكود" value={code} onChange={(e) => setCode(e.target.value)} />
        <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="الاسم" value={name} onChange={(e) => setName(e.target.value)} />
        <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="الهاتف" value={phone} onChange={(e) => setPhone(e.target.value)} />
        <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="الرصيد الافتتاحي" value={openingBalance} onChange={(e) => setOpeningBalance(e.target.value)} />
        <button onClick={() => createSupplier.mutate()} className="rounded-xl bg-emerald-600 px-4 py-2 font-bold text-white hover:bg-emerald-500">إضافة مورد</button>
      </div>

      {status ? <div className="mb-4"><AlertPanel tone={status.tone}>{status.text}</AlertPanel></div> : null}

      <div className="mb-5">
        <h3 className="mb-3 text-lg font-bold">الموردون</h3>
        <TableShell
          headers={['الكود', 'الاسم', 'التواصل', 'الرصيد', 'قيود الأستاذ', 'إجراءات']}
          emptyText="لا يوجد موردون"
          rows={rows.map((row) => {
            const contact = row.whatsapp || row.phone;
            return [
              row.code,
              row.name,
              <div className="space-y-1 text-sm" key={`${row.id}-contact`}>
                <div>هاتف: {row.phone ?? '—'}</div>
                <div>واتساب: {row.whatsapp ?? '—'}</div>
              </div>,
              formatMoney(row.balance),
              row.ledgerEntries,
              <div key={`${row.id}-action`} className="flex flex-wrap gap-2">
                <button
                  onClick={() => openSupplierStatement(row)}
                  disabled={!contact}
                  className="rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white transition hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  مراسلة واتساب
                </button>
                <button
                  onClick={() => sendSupplierStatement.mutate(row.id)}
                  disabled={!contact || sendSupplierStatement.isPending}
                  className="rounded-xl border border-sky-700 px-3 py-2 text-xs font-bold text-sky-200 disabled:opacity-50"
                >
                  كشف حساب واتساب
                </button>
                <button
                  onClick={() => setSelectedSupplierId(row.id)}
                  className="rounded-xl border border-slate-700 px-3 py-2 text-xs font-bold text-slate-200"
                >
                  كشف الحساب
                </button>
              </div>
            ];
          })}
        />
      </div>

      {selectedSupplier && (
        <div className="mb-5 rounded-2xl border border-emerald-700/40 bg-slate-950 p-4">
          <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
            <div>
              <div className="text-lg font-bold">رسالة إلى {selectedSupplier.name}</div>
              <div className="text-sm text-slate-400">الرقم المستخدم: {selectedSupplier.whatsapp || selectedSupplier.phone || 'غير متوفر'}</div>
            </div>
            <button
              onClick={() => {
                setSelectedSupplierId('');
                setSupplierMessage('');
              }}
              className="rounded-xl border border-slate-700 bg-slate-900 px-4 py-2 text-sm font-bold text-slate-200"
            >
              إلغاء
            </button>
          </div>
          <textarea
            value={supplierMessage}
            onChange={(e) => setSupplierMessage(e.target.value)}
            rows={4}
            className="mt-4 w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm outline-none"
            placeholder="اكتب الرسالة هنا"
          />
          <button
            onClick={() => selectedSupplier && sendSupplierMessage.mutate({ supplier: selectedSupplier, message: supplierMessage })}
            disabled={!supplierMessage.trim() || sendSupplierMessage.isPending}
            className="mt-3 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-bold text-white transition hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {sendSupplierMessage.isPending ? 'جارٍ الإرسال...' : 'إرسال الرسالة'}
          </button>
        </div>
      )}

      {selectedSupplier && supplierStatementQuery.data ? (
        <div className="mb-5 rounded-2xl border border-slate-800 bg-slate-950 p-4">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h3 className="text-lg font-bold">كشف حساب المورد</h3>
              <button
                onClick={async () => {
                  const result = await window.daman.exportSupplierStatementPdf(selectedSupplierId, actorUserId);
                  setStatus({ tone: result.ok ? 'success' : 'error', text: result.ok ? 'تم استخراج كشف الحساب PDF.' : result.error || 'فشل استخراج PDF.' });
                }}
                className="rounded-xl border border-slate-700 px-3 py-2 text-sm"
              >
                PDF
              </button>
              <button onClick={printStatement} className="rounded-xl border border-slate-700 px-3 py-2 text-sm">طباعة كشف الحساب</button>
            </div>
            <div className="text-sm text-slate-400">آخر المشتريات المرتبطة بالمورد: {(supplierStatementQuery.data.purchases ?? []).length}</div>
          </div>
          <TableShell
            headers={['الوقت', 'النوع', 'القيمة', 'الرصيد بعد القيد', 'نوع المرجع', 'رقم المرجع']}
            emptyText="لا توجد قيود لهذا المورد"
            rows={(supplierStatementQuery.data.ledger ?? []).map((row) => [
              formatDateTime(row.createdAt),
              row.entryType,
              formatMoney(row.amount),
              formatMoney(row.balanceAfter),
              row.refType || '-',
              row.refId || '-'
            ])}
          />
        </div>
      ) : null}

      <h3 className="mb-3 text-lg font-bold">آخر قيود الأستاذ</h3>
      <TableShell
        headers={['المورد', 'النوع', 'القيمة', 'الرصيد بعد القيد', 'المرجع', 'التاريخ']}
        emptyText="لا توجد قيود"
        rows={ledgers.map((row: SupplierLedgerEntry) => [
          row.supplierName || '-',
          row.entryType,
          formatMoney(row.amount),
          formatMoney(row.balanceAfter),
          row.refType || '-',
          formatDateTime(row.createdAt)
        ])}
      />
    </ModuleShell>
  );
}

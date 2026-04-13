import { Suspense, lazy, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertPanel, ModuleShell, StatGrid, formatMoney } from '../common/ModuleShell';
import { useAuth } from '@ui/auth/AuthContext';
import type { CustomerActivityState, CustomerBalanceState, CustomerDetailsPayload, CustomerLoyaltyState, CustomersListResponse } from '@shared/types/ipc';
import { CustomerSectionFallback, ensureOk, normalizeTags, parseTagsText, type CustomerRow, type StatusState } from './shared';

const CustomerFormSection = lazy(async () => import('./sections/CustomerFormSection').then((m) => ({ default: m.CustomerFormSection })));
const CustomersListSection = lazy(async () => import('./sections/CustomersListSection').then((m) => ({ default: m.CustomersListSection })));
const CustomerProfileSection = lazy(async () => import('./sections/CustomerProfileSection').then((m) => ({ default: m.CustomerProfileSection })));
const CustomerActivitySection = lazy(async () => import('./sections/CustomerActivitySection').then((m) => ({ default: m.CustomerActivitySection })));

export function CustomersPage() {
  const qc = useQueryClient();
  const { session } = useAuth();
  const actorUserId = session?.user.id ?? '';

  const [search, setSearch] = useState('');
  const [filterType, setFilterType] = useState('all');
  const [balanceState, setBalanceState] = useState<CustomerBalanceState>('all');
  const [activity, setActivity] = useState<CustomerActivityState>('all');
  const [loyaltyState, setLoyaltyState] = useState<CustomerLoyaltyState>('all');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [editingCustomerId, setEditingCustomerId] = useState('');
  const [status, setStatus] = useState<StatusState>(null);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [openingBalance, setOpeningBalance] = useState('0');
  const [openingPoints, setOpeningPoints] = useState('0');
  const [customerType, setCustomerType] = useState('retail');
  const [creditLimit, setCreditLimit] = useState('0');
  const [autoBlockOnLimit, setAutoBlockOnLimit] = useState(false);
  const [notes, setNotes] = useState('');
  const [tagsText, setTagsText] = useState('');
  const [paymentAmount, setPaymentAmount] = useState('0');
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'wallet' | 'card'>('cash');
  const [loyaltyDelta, setLoyaltyDelta] = useState('0');
  const [loyaltyReason, setLoyaltyReason] = useState('');
  const [messageDraft, setMessageDraft] = useState('');

  const customersQuery = useQuery({
    queryKey: ['customers', search, filterType, balanceState, activity, loyaltyState, page, pageSize],
    queryFn: async () => ensureOk<CustomersListResponse>(await window.daman.listCustomers({ search, customerType: filterType, balanceState, activity, loyaltyState, page, pageSize, paginated: true }))
  });

  const selectedDetailsQuery = useQuery({
    queryKey: ['customer-details', selectedCustomerId],
    enabled: Boolean(selectedCustomerId),
    queryFn: async () => ensureOk<CustomerDetailsPayload>(await window.daman.getCustomerDetails(selectedCustomerId))
  });

  const customersPayload = customersQuery.data;
  const customers = customersPayload?.items ?? [];
  const selectedCustomer = customers.find((item) => item.id === selectedCustomerId) ?? null;
  const details = selectedDetailsQuery.data;
  const activeCount = Number(customersPayload?.summary?.activeCount ?? 0);
  const totalPages = Number(customersPayload?.totalPages ?? 1);
  const totalCustomers = Number(customersPayload?.total ?? 0);

  const refresh = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['customers'] }),
      qc.invalidateQueries({ queryKey: ['customer-details'] }),
      qc.invalidateQueries({ queryKey: ['summary'] }),
      qc.invalidateQueries({ queryKey: ['reports'] }),
      qc.invalidateQueries({ queryKey: ['whatsapp-logs'] }),
      qc.invalidateQueries({ queryKey: ['loyalty'] })
    ]);
  };

  const resetForm = () => {
    setEditingCustomerId('');
    setCode('');
    setName('');
    setPhone('');
    setWhatsapp('');
    setOpeningBalance('0');
    setOpeningPoints('0');
    setCustomerType('retail');
    setCreditLimit('0');
    setAutoBlockOnLimit(false);
    setNotes('');
    setTagsText('');
  };

  const startEdit = (row: CustomerRow) => {
    setEditingCustomerId(row.id);
    setCode(row.code);
    setName(row.name);
    setPhone(row.phone ?? '');
    setWhatsapp(row.whatsapp ?? '');
    setOpeningBalance('0');
    setOpeningPoints('0');
    setCustomerType(String(row.customerType ?? 'retail'));
    setCreditLimit(String(row.creditLimit ?? 0));
    setAutoBlockOnLimit(Boolean(Number(row.autoBlockOnLimit ?? 0)));
    setNotes(String(row.notes ?? ''));
    setTagsText(parseTagsText(row.tagsJson));
  };

  const selectCustomer = (row: CustomerRow) => {
    setSelectedCustomerId(row.id);
    setMessageDraft(`مرحبًا ${row.name}، نحيطك علمًا بأن رصيدك الحالي ${formatMoney(Number(row.balance || 0))} ونقاط الولاء ${Number(row.loyaltyPoints || 0)}. يسعدنا خدمتك دائمًا.`);
  };

  const saveCustomer = useMutation({
    mutationFn: async () => {
      if (editingCustomerId) {
        return ensureOk(await window.daman.updateCustomer({ customerId: editingCustomerId, code, name, phone, whatsapp, customerType, creditLimit: Number(creditLimit || 0), autoBlockOnLimit, notes, tags: normalizeTags(tagsText), actorUserId }));
      }
      return ensureOk(await window.daman.createCustomer({ code, name, phone, whatsapp, openingBalance: Number(openingBalance || 0), loyaltyPoints: Number(openingPoints || 0), customerType, creditLimit: Number(creditLimit || 0), autoBlockOnLimit, notes, tags: normalizeTags(tagsText), actorUserId }));
    },
    onSuccess: async () => {
      setStatus({ tone: 'success', text: editingCustomerId ? 'تم تحديث العميل' : 'تم إنشاء العميل' });
      resetForm();
      await refresh();
    },
    onError: (error) => setStatus({ tone: 'error', text: (error as Error).message })
  });

  const toggleActive = useMutation({
    mutationFn: async (row: CustomersListResponse['items'][number]) => ensureOk(await window.daman.setCustomerActive({ customerId: row.id, isActive: !row.isActive, actorUserId })),
    onSuccess: async () => { setStatus({ tone: 'success', text: 'تم تحديث حالة العميل' }); await refresh(); },
    onError: (error) => setStatus({ tone: 'error', text: (error as Error).message })
  });

  const addPayment = useMutation({
    mutationFn: async () => ensureOk(await window.daman.addCustomerPayment({
      customerId: selectedCustomerId,
      amount: Number(paymentAmount || 0),
      method: paymentMethod,
      actorUserId,
      cashboxId: 'cashbox-main',
      walletId: paymentMethod === 'wallet' ? 'wallet-main' : undefined,
      terminalId: paymentMethod === 'card' ? 'terminal-main' : undefined,
      note: 'سداد من شاشة العملاء'
    })),
    onSuccess: async () => {
      setPaymentAmount('0');
      setStatus({ tone: 'success', text: 'تم تسجيل السداد' });
      await refresh();
    },
    onError: (error) => setStatus({ tone: 'error', text: (error as Error).message })
  });

  const adjustLoyalty = useMutation({
    mutationFn: async () => ensureOk(await window.daman.adjustCustomerLoyalty({ customerId: selectedCustomerId, pointsDelta: Number(loyaltyDelta || 0), reason: loyaltyReason, actorUserId })),
    onSuccess: async () => {
      setLoyaltyDelta('0');
      setLoyaltyReason('');
      setStatus({ tone: 'success', text: 'تم تعديل نقاط الولاء' });
      await refresh();
    },
    onError: (error) => setStatus({ tone: 'error', text: (error as Error).message })
  });

  const sendStatement = useMutation({
    mutationFn: async () => ensureOk(await window.daman.sendCustomerStatementWhatsApp(selectedCustomerId, actorUserId)),
    onSuccess: async () => { setStatus({ tone: 'success', text: 'تم إرسال كشف الحساب واتساب' }); await refresh(); },
    onError: (error) => setStatus({ tone: 'error', text: (error as Error).message })
  });

  const sendMessage = useMutation({
    mutationFn: async () => ensureOk(await window.daman.sendCustomerWhatsApp(selectedCustomerId, messageDraft, actorUserId)),
    onSuccess: async () => {
      setMessageDraft('');
      setStatus({ tone: 'success', text: 'تم إرسال رسالة واتساب' });
      await refresh();
    },
    onError: (error) => setStatus({ tone: 'error', text: (error as Error).message })
  });

  return (
    <ModuleShell title="العملاء" subtitle="إدارة العملاء فعليًا: إنشاء وتعديل وتحصيل ومراجعة الأستاذ ونقاط الولاء وواتساب من نفس القسم.">
      <StatGrid items={[
        { label: 'عدد العملاء', value: totalCustomers },
        { label: 'العملاء النشطون', value: activeCount },
        { label: 'إجمالي المديونية', value: formatMoney(Number(customersPayload?.summary?.balanceTotal ?? 0)) },
        { label: 'إجمالي النقاط', value: Number(customersPayload?.summary?.loyaltyPointsTotal ?? 0) }
      ]} />

      {status ? <div className="mb-4"><AlertPanel tone={status.tone}>{status.text}</AlertPanel></div> : null}

      <div className="mb-5 grid gap-5 xl:grid-cols-[1.1fr_0.9fr]">
        <Suspense fallback={<CustomerSectionFallback>جارٍ تحميل نموذج العميل...</CustomerSectionFallback>}>
          <CustomerFormSection editingCustomerId={editingCustomerId} code={code} name={name} phone={phone} whatsapp={whatsapp} openingBalance={openingBalance} openingPoints={openingPoints} customerType={customerType} creditLimit={creditLimit} autoBlockOnLimit={autoBlockOnLimit} notes={notes} tagsText={tagsText} isSaving={saveCustomer.isPending} onReset={resetForm} onSave={() => saveCustomer.mutate()} setCode={setCode} setName={setName} setPhone={setPhone} setWhatsapp={setWhatsapp} setOpeningBalance={setOpeningBalance} setOpeningPoints={setOpeningPoints} setCustomerType={setCustomerType} setCreditLimit={setCreditLimit} setAutoBlockOnLimit={setAutoBlockOnLimit} setNotes={setNotes} setTagsText={setTagsText} />
        </Suspense>

        <Suspense fallback={<CustomerSectionFallback>جارٍ تحميل قائمة العملاء...</CustomerSectionFallback>}>
          <CustomersListSection customers={customers} isLoading={customersQuery.isLoading} search={search} filterType={filterType} balanceState={balanceState} activity={activity} loyaltyState={loyaltyState} page={page} pageSize={pageSize} totalPages={totalPages} totalCustomers={totalCustomers} onSearchChange={(value) => { setSearch(value); setPage(1); }} onFilterTypeChange={(value) => { setFilterType(value); setPage(1); }} onBalanceStateChange={(value) => { setBalanceState(value); setPage(1); }} onActivityChange={(value) => { setActivity(value); setPage(1); }} onLoyaltyStateChange={(value) => { setLoyaltyState(value); setPage(1); }} onPageSizeChange={(value) => { setPageSize(value); setPage(1); }} onPreviousPage={() => setPage((current) => Math.max(1, current - 1))} onNextPage={() => setPage((current) => Math.min(totalPages, current + 1))} onSelectCustomer={selectCustomer} onStartEdit={startEdit} onToggleActive={(row) => toggleActive.mutate(row)} />
        </Suspense>
      </div>

      {selectedCustomer ? (
        <div className="grid gap-5 xl:grid-cols-[0.95fr_1.05fr]">
          <Suspense fallback={<CustomerSectionFallback>جارٍ تحميل ملف العميل...</CustomerSectionFallback>}>
            <CustomerProfileSection details={details} selectedCustomer={selectedCustomer} selectedCustomerId={selectedCustomerId} actorUserId={actorUserId} paymentAmount={paymentAmount} paymentMethod={paymentMethod} loyaltyDelta={loyaltyDelta} loyaltyReason={loyaltyReason} messageDraft={messageDraft} isAddingPayment={addPayment.isPending} isAdjustingLoyalty={adjustLoyalty.isPending} isSendingStatement={sendStatement.isPending} isSendingMessage={sendMessage.isPending} setPaymentAmount={setPaymentAmount} setPaymentMethod={setPaymentMethod} setLoyaltyDelta={setLoyaltyDelta} setLoyaltyReason={setLoyaltyReason} setMessageDraft={setMessageDraft} onAddPayment={() => addPayment.mutate()} onAdjustLoyalty={() => adjustLoyalty.mutate()} onSendStatement={() => sendStatement.mutate()} onSendMessage={() => sendMessage.mutate()} onSetStatus={setStatus} />
          </Suspense>

          <Suspense fallback={<CustomerSectionFallback>جارٍ تحميل نشاط العميل...</CustomerSectionFallback>}>
            <CustomerActivitySection details={details} />
          </Suspense>
        </div>
      ) : null}
    </ModuleShell>
  );
}

import { useEffect, useMemo, useState } from 'react';
import { formatMoney, MACHINE_PROVIDER_LABELS, WALLET_PROVIDER_LABELS, type Terminal, type Wallet } from '../shared';
import type { ExecutionPayload } from './types';

type SheetTab = 'wallet' | 'machine' | 'terminal';
type MachineOperation = 'sell_service' | 'recharge' | 'settlement' | 'prepare_payment';
type WalletOperation = 'collect' | 'withdraw' | 'inquiry' | 'prepare_payment';

type MachineRow = {
  id: string;
  name: string;
  provider?: string | null;
  balance: number;
  agentLedgerBalance: number;
  outstandingPayable: number;
  commissionRate: number;
};

function providerLabel(value?: string | null) {
  return MACHINE_PROVIDER_LABELS[(value ?? '') as keyof typeof MACHINE_PROVIDER_LABELS] ?? value ?? 'قناة تشغيل';
}

function walletProviderLabel(value?: string | null) {
  return WALLET_PROVIDER_LABELS[(value ?? '') as keyof typeof WALLET_PROVIDER_LABELS] ?? value ?? 'محفظة إلكترونية';
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="space-y-2 text-sm">
      <span className="block text-slate-400">{label}</span>
      {children}
    </label>
  );
}

function Input(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={`w-full rounded-2xl border border-slate-700 bg-slate-950 px-3 py-3 text-sm text-slate-100 outline-none focus:border-cyan-500 ${props.className ?? ''}`} />;
}

function Select(props: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} className={`w-full rounded-2xl border border-slate-700 bg-slate-950 px-3 py-3 text-sm text-slate-100 outline-none focus:border-cyan-500 ${props.className ?? ''}`} />;
}

function Metric({ label, value, tone = 'slate' }: { label: string; value: string; tone?: 'slate' | 'emerald' | 'amber' | 'violet' | 'cyan' }) {
  const toneClass = {
    slate: 'border-slate-800 bg-slate-900/70 text-slate-100',
    emerald: 'border-emerald-800/50 bg-emerald-950/25 text-emerald-100',
    amber: 'border-amber-800/50 bg-amber-950/25 text-amber-100',
    violet: 'border-violet-800/50 bg-violet-950/25 text-violet-100',
    cyan: 'border-cyan-800/50 bg-cyan-950/25 text-cyan-100'
  }[tone];

  return (
    <div className={`rounded-2xl border px-4 py-3 ${toneClass}`}>
      <div className="text-[11px] text-slate-400">{label}</div>
      <div className="mt-1 text-sm font-bold">{value}</div>
    </div>
  );
}

function TabButton({ active, children, onClick, tone }: { active: boolean; children: React.ReactNode; onClick: () => void; tone: 'cyan' | 'violet' | 'amber' }) {
  const activeClass = tone === 'cyan' ? 'bg-cyan-600 shadow-cyan-950/40' : tone === 'violet' ? 'bg-violet-600 shadow-violet-950/40' : 'bg-amber-600 shadow-amber-950/40';
  return (
    <button type="button" onClick={onClick} className={`flex-1 rounded-xl px-3 py-2 text-sm font-semibold transition ${active ? `${activeClass} text-white shadow-lg` : 'text-slate-300 hover:bg-slate-900'}`}>
      {children}
    </button>
  );
}

export function ExecutionChannelsSheet({
  open,
  onClose,
  wallets,
  terminals,
  grandTotal,
  preferredTab,
  targetAmount,
  onExecute,
}: {
  open: boolean;
  onClose: () => void;
  wallets: Wallet[];
  terminals: Terminal[];
  grandTotal: number;
  preferredTab?: SheetTab | null;
  targetAmount?: number | null;
  onExecute: (payload: ExecutionPayload) => Promise<void> | void;
}) {
  const [tab, setTab] = useState<SheetTab>('wallet');
  const [machines, setMachines] = useState<MachineRow[]>([]);
  const [channelId, setChannelId] = useState('');
  const [machineOperation, setMachineOperation] = useState<MachineOperation>('sell_service');
  const [walletOperation, setWalletOperation] = useState<WalletOperation>('collect');
  const [amount, setAmount] = useState('');
  const [reference, setReference] = useState('');
  const [commission, setCommission] = useState('');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [machinesOverviewError, setMachinesOverviewError] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    (async () => {
      try {
        const response = await window.daman.getServiceMachinesOverview();
        if (!cancelled && response?.ok) {
          const rows = (response.data?.machines ?? []).map((row: any) => ({
            id: row.id,
            name: row.name,
            provider: row.provider,
            balance: Number(row.balance ?? 0),
            agentLedgerBalance: Number(row.agentLedgerBalance ?? 0),
            outstandingPayable: Number(row.outstandingPayable ?? 0),
            commissionRate: Number(row.commissionRate ?? 0),
          }));
          setMachines(rows);
          setMachinesOverviewError(false);
        } else if (!cancelled) {
          setMachinesOverviewError(true);
        }
      } catch (error) {
        console.warn('[execution-channels] failed to load service machines overview', error);
        if (!cancelled) setMachinesOverviewError(true);
      }
    })();
    return () => { cancelled = true; };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const startTab = preferredTab ?? 'wallet';
    setTab(startTab);
    setMachineOperation('sell_service');
    setWalletOperation('collect');
    setAmount(String(targetAmount ?? ''));
    setReference('');
    setCommission('');
    setNote('');
    setSubmitError(null);
  }, [open, grandTotal, preferredTab, targetAmount]);

  useEffect(() => {
    if (tab === 'wallet') {
      setChannelId((current) => wallets.some((item) => item.id === current) ? current : wallets[0]?.id || '');
      return;
    }
    if (tab === 'machine') {
      setMachineOperation((current) => current === 'prepare_payment' ? 'sell_service' : current);
      setChannelId((current) => machines.some((item) => item.id === current) ? current : machines[0]?.id || '');
      return;
    }
    setMachineOperation('prepare_payment');
    setChannelId((current) => terminals.some((item) => item.id === current) ? current : terminals[0]?.id || '');
  }, [tab, wallets, machines, terminals]);

  const selectedMachine = useMemo(() => machines.find((machine) => machine.id === channelId) ?? null, [machines, channelId]);
  const selectedTerminal = useMemo(() => terminals.find((terminal) => terminal.id === channelId) ?? null, [terminals, channelId]);
  const selectedWallet = useMemo(() => wallets.find((wallet) => wallet.id === channelId) ?? null, [wallets, channelId]);
  const focusedExecution = !!preferredTab;

  if (!open) return null;

  const lockedAmount = typeof targetAmount === 'number' && targetAmount > 0;
  const numericAmount = lockedAmount ? Number(targetAmount) : Math.max(0, Number(amount || 0));
  const missingFocusedAmount = focusedExecution && !lockedAmount;
  const defaultCommission = tab === 'machine' && machineOperation === 'sell_service'
    ? (numericAmount * Number(selectedMachine?.commissionRate ?? 0)) / 100
    : 0;
  const numericCommission = commission.trim() ? Math.max(0, Number(commission || 0)) : defaultCommission;
  const balanceBefore = Number(selectedMachine?.balance ?? 0);
  const machineDelta = machineOperation === 'recharge' ? numericAmount : -numericAmount;
  const balanceAfter = balanceBefore + machineDelta;
  const systemBalance = Number(selectedMachine?.agentLedgerBalance ?? selectedMachine?.outstandingPayable ?? 0);
  const difference = balanceBefore - systemBalance;

  async function handleSubmit() {
    if (!channelId) {
      setSubmitError('اختر قناة تنفيذ أولًا.');
      return;
    }
    if (!(numericAmount > 0) && !(tab === 'wallet' && walletOperation === 'inquiry')) {
      setSubmitError(missingFocusedAmount ? 'هذه قناة دفع بدون مبلغ مخصص. ارجع لصف الدفع واضغط نفذ هذا المبلغ فقط.' : 'المبلغ صفر. العملية لن تسمع في الدفع بدون مبلغ حقيقي.');
      return;
    }
    try {
      setSubmitError(null);
      setSubmitting(true);
      if (tab === 'wallet') {
        await onExecute({
          mode: 'wallet_operation',
          channelId,
          operationType: walletOperation,
          amount: walletOperation === 'inquiry' ? 0 : numericAmount,
          commission: walletOperation === 'inquiry' ? 0 : numericCommission,
          phoneOrAccount: reference,
          reference,
          notes: note,
        });
        onClose();
        return;
      }

      if (tab === 'terminal') {
        await onExecute({
          mode: 'payment',
          channelId,
          operationType: 'card_terminal',
          amount: numericAmount,
          reference,
          notes: note,
        });
        onClose();
        return;
      }

      await onExecute({
        mode: 'machine_service',
        channelId,
        operationType: machineOperation,
        amount: machineOperation === 'settlement' ? Math.abs(difference) : numericAmount,
        commission: numericCommission,
        reference,
        notes: note,
        actualBalance: balanceBefore,
        systemBalance,
        difference,
      });
      onClose();
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : 'فشل تنفيذ العملية.');
    } finally {
      setSubmitting(false);
    }
  }

  const channelTitle = tab === 'wallet'
    ? (selectedWallet?.name ?? '—')
    : tab === 'terminal'
      ? (selectedTerminal?.name ?? '—')
      : (selectedMachine?.name ?? '—');
  const operationLabel = tab === 'wallet'
    ? ({ collect: 'تحصيل محفظة', withdraw: 'سحب محفظة', inquiry: 'استعلام محفظة', prepare_payment: 'تهيئة دفع محفظة' }[walletOperation])
    : tab === 'terminal'
      ? 'تهيئة دفع بطاقة'
      : ({ sell_service: 'بيع خدمة', recharge: 'شحن رصيد ماكينة', settlement: 'تسوية المندوب' }[machineOperation]);

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm">
      <div className="absolute inset-y-0 right-0 w-full max-w-[620px] overflow-y-auto border-l border-slate-800 bg-slate-950 shadow-2xl shadow-black/40">
        <div className="border-b border-slate-800 px-5 py-5">
          <div className="flex items-start justify-between gap-4">
            <button type="button" onClick={onClose} className="rounded-2xl border border-slate-700 bg-slate-900 px-4 py-2 text-sm text-slate-300 hover:bg-slate-800">إغلاق</button>
            <div className="text-right">
              <div className="text-[11px] font-bold tracking-[0.22em] text-cyan-300/80">OPERATION SHEET</div>
              <h2 className="mt-1 text-2xl font-black text-white">{tab === 'wallet' ? 'نافذة المحافظ الإلكترونية' : tab === 'machine' ? 'نافذة خدمات الماكينات' : 'نافذة ترمينالات البطاقات'}</h2>
              <p className="mt-2 text-sm leading-6 text-slate-400">كل نافذة تنفذ قيمة قناة الدفع فقط. إجمالي الفاتورة للعرض العام وليس مسموحًا استخدامه كمبلغ تنفيذ داخل Split Payment.</p>
            </div>
          </div>
        </div>

        <div className="space-y-4 px-5 py-5">
          <section className="rounded-3xl border border-slate-800 bg-slate-900/50 p-4">
            <div className="text-sm font-bold text-white">اختيار نافذة التشغيل</div>
            <p className="mt-1 text-xs leading-6 text-slate-400">التقسيم هنا مقصود: المحافظ وحدها، خدمات الماكينات وحدها، وترمينالات البطاقات وحدها.</p>
            {focusedExecution ? (
              <div className="mt-4 rounded-2xl border border-cyan-400/20 bg-cyan-500/10 px-4 py-3 text-sm font-black text-cyan-100">
                نافذة مخصصة: {tab === 'wallet' ? 'محفظة إلكترونية' : tab === 'machine' ? 'خدمة ماكينة' : 'ترمينال بطاقة'}
              </div>
            ) : (
              <div className="mt-4 flex rounded-2xl border border-slate-800 bg-slate-950 p-1">
                <TabButton active={tab === 'wallet'} tone="cyan" onClick={() => setTab('wallet')}>المحافظ الإلكترونية</TabButton>
                <TabButton active={tab === 'machine'} tone="violet" onClick={() => setTab('machine')}>خدمات الماكينات</TabButton>
                <TabButton active={tab === 'terminal'} tone="amber" onClick={() => setTab('terminal')}>ترمينالات البطاقات</TabButton>
              </div>
            )}
          </section>

          <div className="grid grid-cols-2 gap-3">
            <Field label="القناة">
              <Select value={channelId} onChange={(e) => setChannelId(e.target.value)}>
                {tab === 'wallet'
                  ? wallets.map((wallet) => <option key={wallet.id} value={wallet.id}>{wallet.name} — {walletProviderLabel(wallet.provider)}</option>)
                  : tab === 'machine'
                    ? machines.map((machine) => <option key={machine.id} value={machine.id}>{machine.name} — {providerLabel(machine.provider)}</option>)
                    : terminals.map((terminal) => <option key={terminal.id} value={terminal.id}>{terminal.name}</option>)}
              </Select>
              {tab === 'machine' && machinesOverviewError && machines.length === 0 ? (
                <div className="mt-1 text-[11px] text-amber-300/80">تعذر تحميل حالة أجهزة الصيانة الآن.</div>
              ) : null}
            </Field>
            <Field label="نوع العملية">
              {tab === 'wallet' ? (
                <Select value={walletOperation} onChange={(e) => setWalletOperation(e.target.value as WalletOperation)}>
                  <option value="collect">تحصيل محفظة</option>
                  <option value="withdraw">سحب محفظة</option>
                  <option value="inquiry">استعلام محفظة</option>
                  <option value="prepare_payment">تهيئة دفع محفظة</option>
                </Select>
              ) : (
                <Select value={machineOperation} onChange={(e) => setMachineOperation(e.target.value as MachineOperation)} disabled={tab === 'terminal'}>
                  {tab === 'machine' ? (
                    <>
                      <option value="sell_service">بيع خدمة</option>
                      <option value="recharge">شحن رصيد ماكينة</option>
                      <option value="settlement">تسوية المندوب</option>
                    </>
                  ) : (
                    <option value="prepare_payment">تهيئة دفع بطاقة</option>
                  )}
                </Select>
              )}
            </Field>
            <Field label="المبلغ">
              <Input type="number" min="0" value={String(numericAmount)} onChange={(e) => setAmount(e.target.value)} disabled={lockedAmount || (tab === 'wallet' && walletOperation === 'inquiry')} />
            </Field>
            <Field label="رقم العميل / المرجع">
              <Input value={reference} onChange={(e) => setReference(e.target.value)} placeholder="010 أو REF" />
            </Field>
            <Field label="العمولة اليدوية">
              <Input type="number" min="0" value={commission} onChange={(e) => setCommission(e.target.value)} placeholder={String(defaultCommission || 0)} disabled={tab === 'wallet' && walletOperation === 'inquiry'} />
            </Field>
            <Field label="ملاحظة داخلية">
              <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="مثال: توضيح سريع للعملية" />
            </Field>
          </div>

          <div className="grid grid-cols-4 gap-3">
            <Metric label="القناة الحالية" value={channelTitle} tone={tab === 'wallet' ? 'cyan' : tab === 'machine' ? 'violet' : 'amber'} />
            <Metric label="نوع العملية" value={operationLabel} />
            <Metric label="العمولة النهائية" value={formatMoney(numericCommission)} tone="violet" />
            <Metric label={tab === 'machine' ? 'رصيد الماكينة بعد التنفيذ' : 'قيمة قناة الدفع'} value={tab === 'machine' ? formatMoney(balanceAfter) : formatMoney(tab === 'wallet' && walletOperation === 'inquiry' ? 0 : numericAmount)} tone="emerald" />
          </div>

          {lockedAmount ? <div className="rounded-2xl border border-cyan-400/20 bg-cyan-500/10 px-4 py-3 text-sm font-bold text-cyan-100">قيمة قناة الدفع المخصصة: {formatMoney(numericAmount)}. هذه هي القيمة الوحيدة التي سيتم تنفيذها.</div> : null}
          {missingFocusedAmount ? <div className="rounded-2xl border border-amber-400/25 bg-amber-500/10 px-4 py-3 text-sm font-bold text-amber-100">لا توجد قيمة مخصصة لهذه القناة. افتح النافذة من صف الدفع نفسه، وليس من مركز العمليات العام.</div> : null}

          {tab === 'machine' ? (
            <section className="rounded-3xl border border-emerald-800/40 bg-emerald-950/20 p-4 text-right">
              <div className="text-lg font-black text-white">{operationLabel}</div>
              <p className="mt-2 text-sm leading-7 text-emerald-100/80">القسم الموحد يخدم تشغيل الماكينات مع نفس لغة الكتالوج والسلة، بدون فصل بصري مشتت أو الاعتماد على شاشة قديمة مستقلة.</p>
              <div className="mt-3 flex flex-wrap gap-2 text-xs text-emerald-100/80">
                <span className="rounded-full border border-emerald-800/50 px-3 py-1">القناة: {channelTitle}</span>
                <span className="rounded-full border border-emerald-800/50 px-3 py-1">الرصيد قبل: {formatMoney(balanceBefore)}</span>
                <span className="rounded-full border border-emerald-800/50 px-3 py-1">الأثر: {formatMoney(machineDelta)}</span>
              </div>
            </section>
          ) : null}

          {tab === 'wallet' ? (
            <section className="rounded-3xl border border-cyan-800/40 bg-cyan-950/20 p-4 text-right">
              <div className="text-lg font-black text-white">{operationLabel}</div>
              <p className="mt-2 text-sm leading-7 text-cyan-100/80">عمليات المحافظ الإلكترونية أصبحت في نفس ورقة التنفيذ مع الماكينات والبطاقات، لكنها معزولة بصريًا عن العميل والمندوب.</p>
              <div className="mt-3 flex flex-wrap gap-2 text-xs text-cyan-100/80">
                <span className="rounded-full border border-cyan-800/50 px-3 py-1">المزود: {channelTitle}</span>
                <span className="rounded-full border border-cyan-800/50 px-3 py-1">المرجع: {reference || '—'}</span>
              </div>
            </section>
          ) : null}

          {tab === 'terminal' ? (
            <section className="rounded-3xl border border-amber-800/40 bg-amber-950/20 p-4 text-right">
              <div className="text-lg font-black text-white">تهيئة دفع بطاقة</div>
              <p className="mt-2 text-sm leading-7 text-amber-100/80">ترمينالات البطاقات موجودة هنا كقناة تشغيل، بينما قرار الدفع الأساسي يظل في لوحة الدفع.</p>
              <div className="mt-3 flex flex-wrap gap-2 text-xs text-amber-100/80">
                <span className="rounded-full border border-amber-800/50 px-3 py-1">الترمينال: {channelTitle}</span>
                <span className="rounded-full border border-amber-800/50 px-3 py-1">القيمة: {formatMoney(numericAmount)}</span>
              </div>
            </section>
          ) : null}

          <section className="rounded-3xl border border-slate-800 bg-slate-900/45 p-4 text-right">
            <div className="text-sm font-bold text-white">آخر عمليات القنوات</div>
            <div className="mt-3 rounded-2xl border border-cyan-800/40 bg-cyan-950/20 px-4 py-3 text-sm text-cyan-100">{tab === 'wallet' ? 'النتيجة الحقيقية تظهر بعد التنفيذ فقط. لا توجد رسالة نجاح وهمية هنا.' : tab === 'terminal' ? 'بعد اعتماد الترمينال يتم تسجيل مرجع البطاقة داخل دفعات الفاتورة.' : 'بعد نجاح بيع خدمة الماكينة يتم إنشاء allocation مؤكد بنفس مبلغ الصف.'}</div>
          </section>

          {submitError ? <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm font-bold text-rose-100">{submitError}</div> : null}

          <div className="sticky bottom-0 -mx-5 border-t border-slate-800 bg-slate-950/95 px-5 py-4 backdrop-blur">
            <div className="flex gap-3">
              <button type="button" disabled={submitting || !channelId || missingFocusedAmount || (!(numericAmount > 0) && !(tab === 'wallet' && walletOperation === 'inquiry'))} onClick={handleSubmit} className="flex-1 rounded-2xl bg-emerald-600 px-4 py-3 text-sm font-bold text-white hover:bg-emerald-500 disabled:opacity-60">{submitting ? 'جارٍ التنفيذ...' : 'تنفيذ العملية'}</button>
              <button type="button" onClick={onClose} className="rounded-2xl border border-slate-700 bg-slate-900 px-4 py-3 text-sm text-slate-300 hover:bg-slate-800">إغلاق</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

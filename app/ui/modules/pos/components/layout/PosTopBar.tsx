import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Customer, SalesStaff } from '../../shared';

const DEFAULT_LOGO = '/daman-store-logo.png';

type SessionContext = {
  storeName?: string | null;
  warehouseName?: string | null;
  blockedReasons: string[];
};

type Props = {
  customers: Customer[];
  salesStaff: SalesStaff[];
  selectedCustomerId: string;
  onCustomerChange: (value: string | null) => void;
  selectedSalesStaffId: string;
  onSalesStaffChange: (value: string) => void;
  selectedCustomer?: Customer;
  selectedStaff?: SalesStaff;
  sessionLabel: string;
  sessionContext: SessionContext;
  operationMode: 'sale' | 'return';
  onOperationModeChange: (mode: 'sale' | 'return') => void;
  onQuickCreateCustomer: (input: { code?: string; name: string; phone?: string }) => Promise<void>;
  onOpenExecution: () => void;
  onOpenReturns: () => void;
};

function cx(...parts: Array<string | false | undefined | null>) {
  return parts.filter(Boolean).join(' ');
}

function money(value?: number | null) {
  return new Intl.NumberFormat('ar-EG', { style: 'currency', currency: 'EGP', maximumFractionDigits: 2 }).format(value || 0);
}

function TopButton({ active, children, onClick, tone = 'default' }: { active?: boolean; children: ReactNode; onClick?: () => void; tone?: 'default' | 'green' | 'amber' | 'cyan' | 'purple' }) {
  const activeCls = {
    default: 'border-slate-600 bg-slate-800 text-white',
    green: 'border-emerald-500/60 bg-emerald-600 text-white',
    amber: 'border-amber-500/50 bg-amber-950/35 text-amber-100',
    cyan: 'border-cyan-500/50 bg-cyan-950/35 text-cyan-100',
    purple: 'border-violet-500/50 bg-violet-950/35 text-violet-100'
  }[tone];
  return <button type="button" onClick={onClick} className={cx('h-11 rounded-xl border px-4 text-sm font-black transition hover:translate-y-[-1px]', active ? activeCls : 'border-slate-800 bg-slate-900/75 text-slate-200 hover:border-slate-700 hover:bg-slate-800/80')}>{children}</button>;
}

function QuickPill({ label, icon, tone, onClick }: { label: string; icon: string; tone: 'cyan' | 'purple' | 'amber' | 'green'; onClick: () => void }) {
  const cls = { cyan: 'border-cyan-700/50 bg-cyan-950/25 text-cyan-100', purple: 'border-violet-700/50 bg-violet-950/25 text-violet-100', amber: 'border-amber-700/50 bg-amber-950/25 text-amber-100', green: 'border-emerald-700/50 bg-emerald-950/25 text-emerald-100' }[tone];
  return <button type="button" onClick={onClick} className={`inline-flex h-11 items-center gap-2 rounded-xl border px-4 text-sm font-black ${cls} hover:brightness-125`}><span className="flex h-7 w-7 items-center justify-center rounded-lg bg-slate-950/60 text-base">{icon}</span>{label}</button>;
}

function ContextCard({ label, value, sub, icon, children }: { label: string; value: string; sub?: string; icon: string; children: ReactNode }) {
  return (
    <div className="grid min-h-[76px] grid-cols-[46px_minmax(0,1fr)] overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/65">
      <div className="flex items-center justify-center border-l border-slate-800 bg-slate-950/55 text-xl text-slate-300">{icon}</div>
      <div className="min-w-0 p-3">
        <div className="mb-2 flex items-center justify-between gap-2"><span className="text-xs text-slate-500">{label}</span>{sub ? <span className="truncate text-xs text-slate-400">{sub}</span> : null}</div>
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3"><div className="min-w-0 truncate text-base font-black text-white">{value}</div>{children}</div>
      </div>
    </div>
  );
}

export function PosTopBar({ customers, salesStaff, selectedCustomerId, onCustomerChange, selectedSalesStaffId, onSalesStaffChange, selectedCustomer, selectedStaff, sessionContext, operationMode, onOperationModeChange, onQuickCreateCustomer, onOpenExecution, onOpenReturns }: Props) {
  const [logo, setLogo] = useState<string>(() => localStorage.getItem('daman-pos-logo') || DEFAULT_LOGO);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [customerPickerOpen, setCustomerPickerOpen] = useState(false);
  const [customerSearch, setCustomerSearch] = useState('');
  const [customerFilter, setCustomerFilter] = useState<'active' | 'recent' | 'all'>('active');
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newCode, setNewCode] = useState('');
  const [saving, setSaving] = useState(false);

  const sortedCustomers = useMemo(() => {
    return customers.filter((item) => item.id !== 'cust-cash' && String(item.code ?? '').toUpperCase() !== 'CASH').sort((a, b) => a.name.localeCompare(b.name, 'ar'));
  }, [customers]);

  const visibleCustomers = useMemo(() => {
    const q = customerSearch.trim().toLowerCase();
    if (q) return sortedCustomers.filter((customer) => `${customer.name} ${customer.phone ?? ''} ${customer.code ?? ''}`.toLowerCase().includes(q)).slice(0, 12);
    if (customerFilter === 'active') return sortedCustomers.filter((customer) => customer.id === selectedCustomerId || Math.abs(customer.balance || 0) > 0).slice(0, 8);
    if (customerFilter === 'recent') return sortedCustomers.slice(0, 8);
    return sortedCustomers.slice(0, 20);
  }, [sortedCustomers, customerSearch, customerFilter, selectedCustomerId]);

  useEffect(() => {
    const resetLogo = () => {
      setLogo(DEFAULT_LOGO);
      localStorage.removeItem('daman-pos-logo');
    };
    window.addEventListener('daman-pos-reset-logo', resetLogo);
    return () => window.removeEventListener('daman-pos-reset-logo', resetLogo);
  }, []);

  const handleLogoChange = (file?: File | null) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const value = String(reader.result || '');
      setLogo(value);
      localStorage.setItem('daman-pos-logo', value);
    };
    reader.readAsDataURL(file);
  };

  const handleCreate = async () => {
    if (!newName.trim()) return;
    setSaving(true);
    try {
      await onQuickCreateCustomer({ name: newName.trim(), phone: newPhone.trim(), code: newCode.trim() });
      setNewName(''); setNewPhone(''); setNewCode(''); setCreateOpen(false);
    } finally { setSaving(false); }
  };

  const focusSearch = () => window.dispatchEvent(new Event('daman-pos-focus-product-search'));
  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen?.();
  };
  const selectCustomer = (id: string) => { onCustomerChange(id); setCustomerPickerOpen(false); setCustomerSearch(''); };

  return (
    <section className="space-y-4 rounded-[28px] border border-slate-800 bg-slate-950/95 p-4 shadow-2xl shadow-black/20">
      <div className="grid gap-4 2xl:grid-cols-[220px_minmax(0,1fr)_170px] 2xl:items-center">
        <button type="button" onClick={() => fileRef.current?.click()} className="group flex items-center gap-3 rounded-2xl border border-slate-800 bg-slate-900/60 px-3 py-2 text-right transition hover:border-emerald-700/50">
          <img src={logo} alt="Daman Store" className="h-11 w-11 rounded-xl object-cover ring-1 ring-slate-700" onError={() => setLogo(DEFAULT_LOGO)} />
          <span><span className="block text-sm font-black text-white">DAMAN STORE</span><span className="block text-[10px] font-black tracking-[0.18em] text-emerald-300">POS</span></span>
          <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(event) => handleLogoChange(event.target.files?.[0])} />
        </button>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <TopButton tone="green" active={operationMode === 'sale'} onClick={() => onOperationModeChange('sale')}>بيع جديد</TopButton>
          <TopButton active={operationMode === 'return'} onClick={() => { onOperationModeChange('return'); onOpenReturns(); }}>مرتجع / إرجاع</TopButton>
          <TopButton onClick={onOpenExecution}>مركز العمليات</TopButton>
        </div>
        <div className="flex items-center justify-end gap-2">
          <button type="button" onClick={focusSearch} className="h-10 w-10 rounded-xl border border-slate-800 bg-slate-900/60 text-slate-300 hover:border-cyan-700/60" title="بحث المنتجات">⌕</button>
          <button type="button" onClick={() => setSettingsOpen((value) => !value)} className="h-10 w-10 rounded-xl border border-slate-800 bg-slate-900/60 text-slate-300 hover:border-cyan-700/60" title="إعدادات سريعة">⚙</button>
          <button type="button" onClick={toggleFullscreen} className="h-10 w-10 rounded-xl border border-slate-800 bg-slate-900/60 text-slate-300 hover:border-cyan-700/60" title="ملء الشاشة">⛶</button>
        </div>
      </div>

      {settingsOpen ? <div className="grid gap-3 rounded-2xl border border-slate-800 bg-slate-900/50 p-3 text-sm text-slate-300 xl:grid-cols-3"><button type="button" onClick={() => fileRef.current?.click()} className="rounded-xl border border-slate-700 px-4 py-2 hover:bg-slate-800">تغيير اللوجو</button><button type="button" onClick={() => window.dispatchEvent(new Event('daman-pos-reset-logo'))} className="rounded-xl border border-slate-700 px-4 py-2 hover:bg-slate-800">استعادة اللوجو الافتراضي</button><button type="button" onClick={focusSearch} className="rounded-xl border border-slate-700 px-4 py-2 hover:bg-slate-800">الذهاب لبحث المنتجات</button></div> : null}

      <div className="grid gap-3 xl:grid-cols-[minmax(220px,1fr)_minmax(220px,1fr)_minmax(230px,1fr)]">
        <ContextCard label="المخزن" value={sessionContext.storeName ?? 'Main Store'} sub={sessionContext.warehouseName ?? 'Main Warehouse'} icon="⌂"><span className="text-xs text-emerald-300">● نشط</span></ContextCard>
        <ContextCard label="نوع البيع" value={operationMode === 'sale' ? 'نقدي' : 'مرتجع'} icon="◇"><button type="button" onClick={onOpenReturns} className="rounded-xl border border-slate-700 px-3 py-2 text-xs text-slate-300">تغيير</button></ContextCard>
        <ContextCard label="المندوب" value={selectedStaff?.fullName ?? 'بدون مندوب'} icon="♙"><select value={selectedSalesStaffId} onChange={(e) => onSalesStaffChange(e.target.value)} className="w-36 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 outline-none"><option value="">بدون مندوب</option>{salesStaff.map((staff) => <option key={staff.id} value={staff.id}>{staff.fullName}</option>)}</select></ContextCard>

        <div className="hidden">
          <div className="mb-2 flex items-center justify-between gap-2"><span className="text-xs text-slate-500">العميل</span><span className="rounded-full border border-cyan-800/50 bg-cyan-950/25 px-2 py-0.5 text-[11px] text-cyan-200">{selectedCustomer?.phone ? 'حساب محفوظ' : 'نقدي'}</span></div>
          <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2">
            <button type="button" onClick={() => setCustomerPickerOpen((value) => !value)} className="min-w-0 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-right text-sm font-black text-white hover:border-cyan-700/60"><span className="block truncate">{selectedCustomer?.name ?? 'بيع سريع'}</span><span className="mt-0.5 block truncate text-[11px] font-normal text-slate-500">{selectedCustomer?.phone || `رصيد: ${money(selectedCustomer?.balance)}`}</span></button>
            <button type="button" onClick={() => setCreateOpen((value) => !value)} className="rounded-xl border border-emerald-700/40 bg-emerald-950/30 px-3 py-2 text-xs font-black text-emerald-100">+ عميل</button>
            <button type="button" onClick={() => setCustomerPickerOpen((value) => !value)} className="h-10 w-10 rounded-xl border border-slate-700 text-slate-300">⌄</button>
          </div>
          <div className="mt-2 grid grid-cols-3 gap-2 text-[11px]"><div className="rounded-xl border border-slate-800 bg-slate-950/50 p-2"><span className="block text-slate-500">الرصيد</span><b className="text-slate-100">{money(selectedCustomer?.balance)}</b></div><div className="rounded-xl border border-slate-800 bg-slate-950/50 p-2"><span className="block text-slate-500">النقاط</span><b className="text-slate-100">{selectedCustomer?.loyaltyPoints ?? 0}</b></div><div className="rounded-xl border border-slate-800 bg-slate-950/50 p-2"><span className="block text-slate-500">الكود</span><b className="truncate text-slate-100">{selectedCustomer?.code || '—'}</b></div></div>
          {customerPickerOpen ? <div className="absolute right-0 top-[calc(100%+8px)] z-50 w-full min-w-[420px] rounded-2xl border border-slate-800 bg-slate-950 p-3 shadow-2xl"><div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2"><input value={customerSearch} onChange={(e) => setCustomerSearch(e.target.value)} placeholder="ابحث بالاسم / الهاتف / الكود" className="h-10 rounded-xl border border-slate-700 bg-slate-900 px-3 text-sm text-slate-100 outline-none focus:border-cyan-600" /><button type="button" onClick={() => setCustomerSearch('')} className="h-10 rounded-xl border border-slate-700 px-3 text-xs text-slate-300">مسح</button></div><div className="mt-2 flex gap-2">{(['active', 'recent', 'all'] as const).map((item) => <button key={item} type="button" onClick={() => setCustomerFilter(item)} className={customerFilter === item ? 'rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-black text-white' : 'rounded-lg border border-slate-800 px-3 py-1.5 text-xs text-slate-300'}>{item === 'active' ? 'نشطين' : item === 'recent' ? 'آخر استخدام' : 'الكل'}</button>)}</div><div className="mt-3 max-h-72 space-y-2 overflow-y-auto">{visibleCustomers.map((customer) => <button key={customer.id} type="button" onClick={() => selectCustomer(customer.id)} className={customer.id === selectedCustomerId ? 'grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-xl border border-emerald-700/50 bg-emerald-950/30 p-3 text-right' : 'grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-xl border border-slate-800 bg-slate-900/60 p-3 text-right hover:border-slate-700'}><span className="min-w-0"><b className="block truncate text-sm text-white">{customer.name}</b><span className="block truncate text-xs text-slate-500">{customer.phone || customer.code || 'عميل بدون بيانات'}</span></span><span className="text-xs text-slate-300">{money(customer.balance)}</span></button>)}</div></div> : null}
        </div>
      </div>

      {createOpen ? <div className="grid gap-3 rounded-2xl border border-slate-800 bg-slate-900/50 p-3 xl:grid-cols-[minmax(0,1fr)_180px_160px_120px_auto]"><input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="اسم العميل" className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 outline-none focus:border-emerald-500" /><input value={newPhone} onChange={(e) => setNewPhone(e.target.value)} placeholder="الهاتف" className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 outline-none focus:border-emerald-500" /><input value={newCode} onChange={(e) => setNewCode(e.target.value)} placeholder="الكود" className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 outline-none focus:border-emerald-500" /><button disabled={saving || !newName.trim()} onClick={handleCreate} className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-black text-white disabled:opacity-50">{saving ? 'حفظ...' : 'حفظ'}</button><button onClick={() => setCreateOpen(false)} className="rounded-xl border border-slate-700 px-4 py-2 text-sm text-slate-300">إغلاق</button></div> : null}
    </section>
  );
}

import type { RefObject } from "react";
import type { Customer, PaymentMethod, SalesStaff, Terminal, Wallet } from '../shared';
import { formatMoney } from '../shared';

type Props = {
  search: string;
  setSearch: (value: string) => void;
  clearSearch: () => void;
  clearCart: () => void;
  searchRef: RefObject<HTMLInputElement | null>;
  customerId: string;
  setCustomerId: (value: string) => void;
  paymentMethod: PaymentMethod;
  setPaymentMethod: (value: PaymentMethod) => void;
  walletId: string;
  setWalletId: (value: string) => void;
  terminalId: string;
  setTerminalId: (value: string) => void;
  salesStaffId: string;
  setSalesStaffId: (value: string) => void;
  customers: Customer[];
  salesStaff: SalesStaff[];
  wallets: Wallet[];
  terminals: Terminal[];
  selectedCustomer?: Customer;
  selectedStaff?: SalesStaff;
};

export function PosHeaderSection({
  search,
  setSearch,
  clearSearch,
  clearCart,
  searchRef,
  customerId,
  setCustomerId,
  paymentMethod,
  setPaymentMethod,
  walletId,
  setWalletId,
  terminalId,
  setTerminalId,
  salesStaffId,
  setSalesStaffId,
  customers,
  salesStaff,
  wallets,
  terminals,
  selectedCustomer,
  selectedStaff
}: Props) {
  return (
    <>
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div>
          <h2 className="text-2xl font-bold">شاشة البيع</h2>
          <p className="text-sm text-slate-400">واجهة بيع أسرع: بحث، صورة المنتج، تحكم مباشر في السلة، وتحذيرات أوضح قبل الاعتماد.</p>
        </div>
        <div className="flex w-full gap-2 md:max-w-2xl">
          <input
            ref={searchRef}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="ابحث بالاسم أو SKU أو الباركود"
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 outline-none"
          />
          <button onClick={clearSearch} className="rounded-xl border border-slate-700 px-4 py-3 text-sm text-slate-200">مسح البحث</button>
          <button onClick={clearCart} className="rounded-xl border border-rose-700 px-4 py-3 text-sm text-rose-200">مسح السلة</button>
        </div>
      </div>

      <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-5">
        <button onClick={() => { setCustomerId('cust-cash'); setPaymentMethod('cash'); }} className="rounded-xl border border-amber-700/60 bg-amber-950/20 px-4 py-3 text-sm font-bold text-amber-200">عميل نقدي سريع</button>
        <select className="rounded-xl border border-slate-700 bg-slate-950 px-4 py-3" value={customerId} onChange={(e) => setCustomerId(e.target.value)}>
          {customers.map((customer) => <option key={customer.id} value={customer.id}>{customer.name}</option>)}
        </select>
        <select className="rounded-xl border border-slate-700 bg-slate-950 px-4 py-3" value={salesStaffId} onChange={(e) => setSalesStaffId(e.target.value)}>
          {salesStaff.map((staff) => <option key={staff.id} value={staff.id}>{staff.fullName}</option>)}
        </select>
        <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-4">
          <button onClick={() => setPaymentMethod('cash')} className={`rounded-xl border px-4 py-3 text-sm ${paymentMethod === 'cash' ? 'border-emerald-500 bg-emerald-950/20 text-emerald-200' : 'border-slate-700 bg-slate-950 text-slate-300'}`}>F4 نقدي</button>
          <button onClick={() => setPaymentMethod('wallet')} className={`rounded-xl border px-4 py-3 text-sm ${paymentMethod === 'wallet' ? 'border-emerald-500 bg-emerald-950/20 text-emerald-200' : 'border-slate-700 bg-slate-950 text-slate-300'}`}>محفظة</button>
          <button onClick={() => setPaymentMethod('card')} className={`rounded-xl border px-4 py-3 text-sm ${paymentMethod === 'card' ? 'border-emerald-500 bg-emerald-950/20 text-emerald-200' : 'border-slate-700 bg-slate-950 text-slate-300'}`}>بطاقة</button>
          <button onClick={() => setPaymentMethod('credit')} className={`rounded-xl border px-4 py-3 text-sm ${paymentMethod === 'credit' ? 'border-emerald-500 bg-emerald-950/20 text-emerald-200' : 'border-slate-700 bg-slate-950 text-slate-300'}`}>آجل</button>
        </div>
        <select className="rounded-xl border border-slate-700 bg-slate-950 px-4 py-3" value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}>
          <option value="cash">نقدي</option>
          <option value="wallet">محفظة</option>
          <option value="card">بطاقة</option>
          <option value="credit">آجل</option>
        </select>
        <select className="rounded-xl border border-slate-700 bg-slate-950 px-4 py-3" value={walletId} onChange={(e) => setWalletId(e.target.value)} disabled={paymentMethod !== 'wallet'}>
          {wallets.map((wallet) => <option key={wallet.id} value={wallet.id}>{wallet.name}</option>)}
        </select>
        <select className="rounded-xl border border-slate-700 bg-slate-950 px-4 py-3" value={terminalId} onChange={(e) => setTerminalId(e.target.value)} disabled={paymentMethod !== 'card'}>
          {terminals.map((terminal) => <option key={terminal.id} value={terminal.id}>{terminal.name}</option>)}
        </select>
      </div>

      <div className="mt-3 rounded-xl border border-slate-800 bg-slate-950 p-3 text-sm text-slate-300">
        <span className="text-slate-500">العميل الحالي:</span> {selectedCustomer?.name ?? '—'}
        {' · '}
        <span className="text-slate-500">الرصيد:</span> {formatMoney(selectedCustomer?.balance ?? 0)}
        {' · '}
        <span className="text-slate-500">نقاط الولاء:</span> {selectedCustomer?.loyaltyPoints ?? 0}
        {' · '}
        <span className="text-slate-500">المندوب:</span> {selectedStaff?.fullName ?? '—'}
        {' · '}
        <span className="text-slate-500">العمولة:</span> {selectedStaff ? `${selectedStaff.commissionRate}%` : '—'}
      </div>
      <div className="mt-2 rounded-xl border border-slate-800/80 bg-slate-950/70 p-3 text-xs text-slate-400">اختصارات سريعة: F2 للبحث، F3 للمحفظة، F4 للنقدي، F5 للبطاقة، F6 لعميل نقدي، Ctrl+Enter لاعتماد البيع بعد مراجعة السلة.</div>
      <div className="mt-3 flex flex-wrap gap-2">
        {[{ key: 'cash', label: 'دفع نقدي' }, { key: 'wallet', label: 'دفع محفظة' }, { key: 'card', label: 'دفع بطاقة' }, { key: 'credit', label: 'بيع آجل' }].map((method) => (
          <button
            key={method.key}
            onClick={() => setPaymentMethod(method.key as PaymentMethod)}
            className={`rounded-xl px-3 py-2 text-sm font-bold transition ${paymentMethod === method.key ? 'bg-emerald-600 text-white' : 'border border-slate-700 bg-slate-950 text-slate-300 hover:border-emerald-600'}`}
          >
            {method.label}
          </button>
        ))}
      </div>
    </>
  );
}

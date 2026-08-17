import type { PosPaymentMethod, PosPaymentRuntime } from '../../../../../shared/types/pos';
import type { Terminal, Wallet } from '../../shared';
import { formatMoney } from '../../shared';

export type SplitPaymentRow = {
  id: string;
  method: PosPaymentMethod;
  amount: string;
  walletId?: string;
  terminalId?: string;
  reference?: string;
  status?: 'draft' | 'pending' | 'confirmed' | 'failed';
  source?: 'checkout' | 'operation_sheet';
  channelId?: string;
  channelName?: string;
  note?: string;
};

type Props = {
  method: PosPaymentMethod;
  payment: PosPaymentRuntime;
  amount: number;
  wallets: Wallet[];
  terminals: Terminal[];
  splitEnabled: boolean;
  splitRows: SplitPaymentRow[];
  splitSummary?: { allocated: number; remaining: number; issue: string | null };
  onSplitToggle: (value: boolean) => void;
  onSplitRowsChange: (rows: SplitPaymentRow[]) => void;
  onMethodChange: (method: PosPaymentMethod) => void;
  onPrepareInline: () => void;
  onReset: () => void;
};

const labels: Record<PosPaymentMethod, string> = {
  cash: 'نقدي',
  card: 'بطاقة',
  wallet: 'محفظة',
  machine: 'ماكينة',
  credit: 'آجل'
};

const icons: Record<PosPaymentMethod | 'mixed', string> = {
  cash: '▰',
  card: '▣',
  wallet: '▤',
  machine: '▥',
  credit: '↷',
  mixed: 'تقسيم'
};

const methodHint: Record<PosPaymentMethod, string> = {
  cash: 'تحصيل نقدي مباشر من الخزنة الحالية.',
  card: 'الدفع بالبطاقة يتم من خلال مركز العمليات.',
  wallet: 'المحفظة تحتاج قناة تنفيذ وتأكيد مرجع.',
  machine: 'خدمات الماكينة تتم من مركز العمليات.',
  credit: 'تسجيل المبلغ كآجل على العميل الحالي.'
};

function cx(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(' ');
}

function MethodButton({ active, label, icon, onClick }: { active: boolean; label: string; icon: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cx(
        'group flex min-h-[74px] flex-col items-center justify-center gap-2 rounded-2xl border px-3 py-3 text-sm font-black transition',
        active ? 'border-emerald-500 bg-emerald-600/95 text-white shadow-lg shadow-emerald-950/30' : 'border-slate-800 bg-slate-900/75 text-slate-300 hover:border-slate-700 hover:bg-slate-900'
      )}
    >
      <span className={active ? 'text-lg text-white' : 'text-lg text-slate-400 group-hover:text-cyan-200'}>{icon}</span>
      {label}
    </button>
  );
}

export function PaymentPanel({ method, payment, amount, splitEnabled, splitSummary, onSplitToggle, onMethodChange, onPrepareInline, onReset }: Props) {
  const paid = splitEnabled ? (splitSummary?.allocated ?? 0) : (payment.status === 'prepared' ? amount : 0);
  const remaining = Math.max(0, amount - paid);
  const change = Math.max(0, paid - amount);
  const progress = amount > 0 ? Math.min(100, Math.round((paid / amount) * 100)) : 0;
  const canInlinePrepare = method === 'cash' || method === 'credit';
  const isPrepared = payment.status === 'prepared' || splitEnabled && remaining === 0 && amount > 0;

  return (
    <section className="rounded-[28px] border border-slate-800 bg-slate-950/95 p-4 shadow-2xl shadow-black/20">
      <div className="mb-4 flex items-center justify-between gap-3">
        <div>
          <h3 className="flex items-center gap-2 text-2xl font-black text-white"><span className="text-slate-400">▤</span> الدفع</h3>
          <p className="mt-1 text-xs text-slate-500">اختيار وسيلة الدفع وتثبيتها قبل إتمام البيع.</p>
        </div>
        <span className={isPrepared ? 'rounded-full border border-emerald-700/40 bg-emerald-950/30 px-3 py-1 text-xs font-black text-emerald-200' : 'rounded-full border border-amber-700/40 bg-amber-950/20 px-3 py-1 text-xs font-black text-amber-200'}>
          {isPrepared ? 'الدفع مثبت' : 'بانتظار الدفع'}
        </span>
      </div>

      <div className="rounded-3xl border border-slate-800 bg-gradient-to-br from-slate-900/90 to-slate-950 p-4">
        <div className="text-xs text-slate-500">المبلغ المطلوب</div>
        <div className="mt-2 text-center text-4xl font-black text-white">{formatMoney(amount)}</div>
        <div className="mt-4 h-2 overflow-hidden rounded-full bg-slate-800">
          <div className="h-full rounded-full bg-gradient-to-l from-emerald-400 to-cyan-400 transition-all" style={{ width: `${progress}%` }} />
        </div>
        <div className="mt-3 grid grid-cols-3 gap-2 text-center text-xs">
          <div className="rounded-2xl border border-slate-800 bg-slate-950/70 p-3"><div className="text-slate-500">مدفوع</div><div className="mt-1 font-black text-emerald-300">{formatMoney(paid)}</div></div>
          <div className="rounded-2xl border border-slate-800 bg-slate-950/70 p-3"><div className="text-slate-500">متبقي</div><div className="mt-1 font-black text-cyan-300">{formatMoney(remaining)}</div></div>
          <div className="rounded-2xl border border-slate-800 bg-slate-950/70 p-3"><div className="text-slate-500">باقي</div><div className="mt-1 font-black text-amber-300">{formatMoney(change)}</div></div>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-3 gap-2 2xl:grid-cols-5">
        <MethodButton active={!splitEnabled && method === 'cash'} icon={icons.cash} label="نقدي" onClick={() => { onSplitToggle(false); onMethodChange('cash'); }} />
        <MethodButton active={!splitEnabled && method === 'wallet'} icon={icons.wallet} label="محفظة" onClick={() => { onSplitToggle(false); onMethodChange('wallet'); }} />
        <MethodButton active={!splitEnabled && method === 'card'} icon={icons.card} label="بطاقة" onClick={() => { onSplitToggle(false); onMethodChange('card'); }} />
        <MethodButton active={!splitEnabled && method === 'machine'} icon={icons.machine} label="ماكينة" onClick={() => { onSplitToggle(false); onMethodChange('machine'); }} />
        <MethodButton active={splitEnabled} icon={icons.mixed} label="تقسيم" onClick={() => onSplitToggle(!splitEnabled)} />
      </div>

      <div className="mt-4 rounded-2xl border border-slate-800 bg-slate-900/55 p-3 text-sm leading-6 text-slate-300">
        {splitEnabled ? 'قسّم المبلغ على أكثر من وسيلة من مركز العمليات، ثم ثبّت الدفع قبل الإتمام.' : methodHint[method]}
      </div>

      {splitEnabled && splitSummary?.issue ? (
        <div className="mt-3 rounded-2xl border border-amber-700/35 bg-amber-950/20 px-4 py-3 text-sm text-amber-100">{splitSummary.issue}</div>
      ) : null}

      <div className="mt-4 grid grid-cols-[1fr_auto] gap-3">
        <button
          type="button"
          onClick={canInlinePrepare ? onPrepareInline : undefined}
          className={cx(
            'rounded-2xl px-4 py-4 text-sm font-black text-white transition',
            canInlinePrepare ? 'bg-emerald-600 hover:bg-emerald-500' : 'border border-cyan-800/45 bg-cyan-950/25 text-cyan-100'
          )}
        >
          {canInlinePrepare ? (payment.status === 'prepared' ? 'إعادة تثبيت الدفع' : 'تثبيت الدفع') : 'فتح مركز العمليات'}
        </button>
        <button type="button" onClick={onReset} className="rounded-2xl border border-slate-700 bg-slate-900 px-4 py-4 text-sm text-slate-200 hover:bg-slate-800">إعادة</button>
      </div>
    </section>
  );
}

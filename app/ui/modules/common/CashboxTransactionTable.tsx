import { useMemo, useState } from 'react';
import { formatDateTime, formatMoney } from './ModuleShell';

export type CashboxTransactionDirection = 'in' | 'out';

export interface CashboxTransactionViewRow {
  id: string;
  cashboxName: string;
  direction: CashboxTransactionDirection;
  amount: number;
  refType: string;
  note?: string | null;
  createdAt: string;
  balanceAfter?: number | null;
}

interface CashboxTransactionTableProps {
  title?: string;
  rows: CashboxTransactionViewRow[];
  balancesByCashboxName?: Record<string, number>;
  emptyText?: string;
  maxRows?: number;
}

const TYPE_MAP: Record<string, { label: string; tone: string }> = {
  sale: { label: 'بيع', tone: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/20' },
  cash_sale: { label: 'بيع', tone: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/20' },
  service_machine_sale: { label: 'خدمة ماكينة', tone: 'bg-cyan-500/10 text-cyan-300 border-cyan-500/20' },
  cashbox_transfer: { label: 'تحويل خزنة', tone: 'bg-sky-500/10 text-sky-300 border-sky-500/20' },
  expense: { label: 'مصروف', tone: 'bg-rose-500/10 text-rose-300 border-rose-500/20' },
  cashbox_adjustment: { label: 'تسوية', tone: 'bg-amber-500/10 text-amber-300 border-amber-500/20' },
  cashbox_reconciliation: { label: 'تسوية', tone: 'bg-amber-500/10 text-amber-300 border-amber-500/20' }
};

function normalizeType(refType: string) {
  const key = String(refType || '').toLowerCase();
  return TYPE_MAP[key] ?? { label: readableRefType(refType), tone: 'bg-slate-700/60 text-slate-300 border-slate-600/40' };
}

function readableRefType(refType: string) {
  const raw = String(refType || '').trim();
  if (!raw) return 'حركة';
  return raw
    .replace(/_/g, ' ')
    .replace('cashbox transfer', 'تحويل خزنة')
    .replace('service machine sale', 'خدمة ماكينة')
    .replace('cashbox adjustment', 'تسوية')
    .replace('sale', 'بيع');
}

function transactionDescription(row: CashboxTransactionViewRow) {
  const type = String(row.refType || '').toLowerCase();
  if (type === 'cashbox_transfer') {
    return row.direction === 'out'
      ? { title: 'تحويل إلى خزنة أخرى', sub: `من: ${row.cashboxName}` }
      : { title: 'تحويل وارد إلى الخزنة', sub: `إلى: ${row.cashboxName}` };
  }
  if (type === 'sale' || type === 'cash_sale') {
    return { title: 'تحصيل نقدي من بيع', sub: row.note || 'عملية بيع داخل نقطة البيع' };
  }
  if (type === 'service_machine_sale') {
    return { title: 'تحصيل خدمة ماكينة', sub: row.note || 'خدمة ماكينة من نقطة البيع' };
  }
  if (type === 'expense') {
    return { title: 'مصروف من الخزنة', sub: row.note || 'بدون وصف' };
  }
  if (type === 'cashbox_adjustment' || type === 'cashbox_reconciliation') {
    return { title: 'تسوية رصيد', sub: row.note || 'فرق تسوية' };
  }
  return { title: readableRefType(row.refType), sub: row.note || '—' };
}

function formatDayLabel(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'بدون تاريخ';
  return date.toLocaleDateString('ar-EG', { day: '2-digit', month: 'long', year: 'numeric' });
}

function signedAmount(row: CashboxTransactionViewRow) {
  const amount = Math.abs(Number(row.amount ?? 0));
  return row.direction === 'in' ? amount : -amount;
}

function computeBalanceAfter(
  rows: CashboxTransactionViewRow[],
  balancesByCashboxName: Record<string, number>
) {
  const running = new Map<string, number>();
  return rows.map((row) => {
    if (typeof row.balanceAfter === 'number') return row;
    const current = running.has(row.cashboxName)
      ? running.get(row.cashboxName) ?? 0
      : Number(balancesByCashboxName[row.cashboxName] ?? 0);
    const nextRow = { ...row, balanceAfter: current };
    running.set(row.cashboxName, current - signedAmount(row));
    return nextRow;
  });
}

function directionBadge(direction: CashboxTransactionDirection) {
  return (
    <span className={`inline-flex min-w-16 justify-center rounded-full px-2 py-1 text-xs font-bold ${direction === 'in' ? 'bg-emerald-500/10 text-emerald-300' : 'bg-rose-500/10 text-rose-300'}`}>
      {direction === 'in' ? '↑ داخل' : '↓ خارج'}
    </span>
  );
}

export function CashboxTransactionTable({
  title = 'سجل الحركات',
  rows,
  balancesByCashboxName = {},
  emptyText = 'لا توجد حركات مالية حتى الآن',
  maxRows
}: CashboxTransactionTableProps) {
  const [directionFilter, setDirectionFilter] = useState<'all' | CashboxTransactionDirection>('all');
  const [typeFilter, setTypeFilter] = useState('all');

  const typedRows = useMemo(() => computeBalanceAfter(rows, balancesByCashboxName), [rows, balancesByCashboxName]);
  const typeOptions = useMemo(() => Array.from(new Set(typedRows.map((row) => row.refType || 'movement'))), [typedRows]);
  const filteredRows = typedRows
    .filter((row) => directionFilter === 'all' || row.direction === directionFilter)
    .filter((row) => typeFilter === 'all' || row.refType === typeFilter)
    .slice(0, maxRows ?? typedRows.length);

  const groupedRows = filteredRows.reduce<Array<{ day: string; rows: CashboxTransactionViewRow[] }>>((groups, row) => {
    const day = formatDayLabel(row.createdAt);
    const last = groups[groups.length - 1];
    if (last?.day === day) last.rows.push(row);
    else groups.push({ day, rows: [row] });
    return groups;
  }, []);

  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-950/75 p-4 shadow-lg shadow-black/10">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-bold text-slate-100">{title}</h3>
          <p className="mt-1 text-xs text-slate-500">عرض تشغيلي واضح: نوع الحركة، التفاصيل، الاتجاه، المبلغ، والرصيد بعد الحركة.</p>
        </div>
        <div className="flex flex-wrap gap-2 text-xs">
          <select value={typeFilter} onChange={(event) => setTypeFilter(event.target.value)} className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-slate-100 outline-none focus:border-emerald-500">
            <option value="all">كل الأنواع</option>
            {typeOptions.map((type) => <option key={type} value={type}>{normalizeType(type).label}</option>)}
          </select>
          <select value={directionFilter} onChange={(event) => setDirectionFilter(event.target.value as 'all' | CashboxTransactionDirection)} className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-slate-100 outline-none focus:border-emerald-500">
            <option value="all">كل الاتجاهات</option>
            <option value="in">داخل الخزنة</option>
            <option value="out">خارج الخزنة</option>
          </select>
        </div>
      </div>

      {groupedRows.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-700 bg-slate-900/40 p-8 text-center text-sm text-slate-500">{emptyText}</div>
      ) : (
        <div className="space-y-5">
          {groupedRows.map((group) => (
            <div key={group.day} className="space-y-2">
              <div className="flex items-center gap-3 text-xs font-bold text-slate-400">
                <span>{group.day}</span>
                <span className="h-px flex-1 bg-slate-800" />
              </div>
              <div className="overflow-hidden rounded-2xl border border-slate-800">
                <table className="w-full text-right text-sm">
                  <thead className="bg-slate-950 text-xs text-slate-400">
                    <tr>
                      <th className="px-3 py-3">الوقت</th>
                      <th className="px-3 py-3">النوع</th>
                      <th className="px-3 py-3">التفاصيل</th>
                      <th className="px-3 py-3">الاتجاه</th>
                      <th className="px-3 py-3">المبلغ</th>
                      <th className="px-3 py-3">الرصيد بعد الحركة</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800 bg-slate-900/35">
                    {group.rows.map((row) => {
                      const type = normalizeType(row.refType);
                      const details = transactionDescription(row);
                      const amount = signedAmount(row);
                      return (
                        <tr key={row.id} className="align-top hover:bg-slate-800/35">
                          <td className="whitespace-nowrap px-3 py-3 text-xs text-slate-400">{formatDateTime(row.createdAt)}</td>
                          <td className="px-3 py-3"><span className={`inline-flex rounded-full border px-2 py-1 text-xs font-bold ${type.tone}`}>{type.label}</span></td>
                          <td className="px-3 py-3">
                            <div className="font-bold text-slate-100">{details.title}</div>
                            <div className="mt-1 text-xs text-slate-500">{details.sub}</div>
                          </td>
                          <td className="px-3 py-3">{directionBadge(row.direction)}</td>
                          <td className={`whitespace-nowrap px-3 py-3 font-black ${amount >= 0 ? 'text-emerald-300' : 'text-rose-300'}`}>{amount >= 0 ? '+' : '-'}{formatMoney(Math.abs(amount))}</td>
                          <td className="whitespace-nowrap px-3 py-3 font-bold text-slate-100">{typeof row.balanceAfter === 'number' ? formatMoney(row.balanceAfter) : '—'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

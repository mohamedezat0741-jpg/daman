// Presentational-only. Derives aggregate counts from the session-local history array.
// No data fetching, no actions, no side effects.
import type { DevHistoryItem } from '../dev-history.types';

export function AuditSummary({ items }: { items: DevHistoryItem[] }) {
  const total = items.length;
  const pass = items.filter((item) => item.status === 'pass').length;
  const fail = items.filter((item) => item.status === 'fail').length;
  const warning = items.filter((item) => item.status === 'warning').length;
  const lastRun = total ? items[0].timestamp : null;

  const cells: { label: string; value: string | number; tone?: string }[] = [
    { label: 'إجمالي العمليات', value: total },
    { label: 'ناجحة', value: pass, tone: 'text-emerald-300' },
    { label: 'فاشلة', value: fail, tone: 'text-red-300' },
    { label: 'تحذيرات', value: warning, tone: 'text-amber-300' }
  ];

  return (
    <div className="grid grid-cols-2 gap-2 text-center text-xs text-slate-300 md:grid-cols-4">
      {cells.map((cell) => (
        <div key={cell.label} className="rounded-xl border border-slate-800 bg-slate-900/70 px-2 py-2">
          <div className="text-slate-500">{cell.label}</div>
          <div className={`mt-1 text-lg font-bold ${cell.tone || 'text-slate-100'}`}>{cell.value}</div>
        </div>
      ))}
      <div className="col-span-2 rounded-xl border border-slate-800 bg-slate-900/40 px-3 py-2 text-[11px] text-slate-500 md:col-span-4">
        آخر تشغيل: {lastRun ? new Date(lastRun).toLocaleString('ar-EG') : 'لا يوجد بعد'} · السجل خاص بهذه الجلسة فقط ولا يتم حفظه.
      </div>
    </div>
  );
}

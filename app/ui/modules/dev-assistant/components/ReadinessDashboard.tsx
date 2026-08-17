// Presentational-only. A readiness checklist derived ONLY from this session's history
// (plus the current git state already fetched this session). It runs no commands and
// changes nothing — api-contract/pos-execution are not runnable from the UI and are shown
// as terminal-only. Clearly labeled "based on this session only".
import type { DevHistoryItem } from '../dev-history.types';

type RowState = 'ready' | 'fail' | 'warn' | 'unknown';

const STATE_META: Record<RowState, { icon: string; className: string }> = {
  ready: { icon: '✓', className: 'text-emerald-300' },
  fail: { icon: '✗', className: 'text-red-300' },
  warn: { icon: '!', className: 'text-amber-300' },
  unknown: { icon: '—', className: 'text-slate-500' }
};

export function ReadinessDashboard({ history, gitState }: { history: DevHistoryItem[]; gitState?: string }) {
  const buildRow = (target: string): { state: RowState; note: string } => {
    const item = history.find((entry) => entry.kind === 'build_check' && entry.label === `فحص البناء: ${target}`);
    if (!item) return { state: 'unknown', note: 'لم يُشغّل في هذه الجلسة' };
    return item.status === 'pass' ? { state: 'ready', note: 'ناجح' } : { state: 'fail', note: 'فشل' };
  };

  const gitRow = (): { state: RowState; note: string } => {
    if (gitState === 'clean') return { state: 'ready', note: 'نظيف' };
    if (gitState === 'dirty' || gitState === 'staged') return { state: 'warn', note: 'به تغييرات' };
    if (gitState === 'error') return { state: 'fail', note: 'تعذر الفحص' };
    return { state: 'unknown', note: 'لم يُفحص في هذه الجلسة' };
  };

  const failCount = history.filter((entry) => entry.status === 'fail').length;
  const filesChangedCount = history.filter((entry) => entry.filesChanged).length;

  const rows: { label: string; state: RowState; note: string }[] = [
    { label: 'حالة Git', ...gitRow() },
    { label: 'بناء الخادم (build:server)', ...buildRow('server') },
    { label: 'بناء الواجهة (build:ui)', ...buildRow('ui') },
    { label: 'بناء Electron (build:electron)', ...buildRow('electron') },
    { label: 'فحص عقد API (check:api-contract)', state: 'unknown', note: 'يُشغَّل من الطرفية فقط' },
    { label: 'اختبارات POS (test:pos-execution)', state: 'unknown', note: 'يُشغَّل من الطرفية فقط' },
    { label: 'لا أخطاء في السجل', state: failCount === 0 ? 'ready' : 'fail', note: failCount === 0 ? 'لا يوجد' : `${failCount} خطأ` },
    { label: 'لا تغييرات ملفات', state: filesChangedCount === 0 ? 'ready' : 'warn', note: filesChangedCount === 0 ? 'لا يوجد' : `${filesChangedCount}` }
  ];

  const overall: RowState = rows.some((row) => row.state === 'fail')
    ? 'fail'
    : rows.some((row) => row.state === 'warn' || row.state === 'unknown')
      ? 'warn'
      : 'ready';
  const overallLabel = overall === 'fail' ? 'غير جاهز' : overall === 'warn' ? 'جاهزية جزئية' : 'جاهز';

  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4">
      <div className="mb-1 flex items-center justify-between gap-2">
        <h3 className="text-lg font-bold">جاهزية التحقق</h3>
        <span className={`rounded-full border px-2 py-0.5 text-[11px] ${STATE_META[overall].className} border-slate-700`}>{overallLabel}</span>
      </div>
      <p className="mb-3 text-xs text-slate-400">بناءً على هذه الجلسة فقط. ليست بديلًا عن تشغيل الفحوص الكاملة في الطرفية.</p>
      <ul className="space-y-1 text-sm">
        {rows.map((row) => (
          <li key={row.label} className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-900/60 px-3 py-1.5">
            <span className="text-slate-200">{row.label}</span>
            <span className={`flex items-center gap-1 text-xs ${STATE_META[row.state].className}`}>
              <span className="font-bold">{STATE_META[row.state].icon}</span>
              <span>{row.note}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

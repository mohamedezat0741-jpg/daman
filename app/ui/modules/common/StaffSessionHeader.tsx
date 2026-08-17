import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';

type ActiveStaffSession = {
  staffId: string;
  staffName?: string;
  staffDisplayName?: string;
  role?: string;
  roleLabel?: string;
  cashboxId?: string | null;
  cashboxName?: string | null;
  openedAt?: string | null;
  activeMinutes?: number | null;
  isTestShift?: boolean | number;
  state?: string;
  canSell?: boolean;
  canHandleCash?: boolean;
};

function ensureOk<T>(result: { ok: boolean; data?: T; error?: string }) {
  if (!result.ok) throw new Error(result.error || 'تعذر قراءة سياق الموظف النشط');
  return result.data as T;
}

function formatDuration(minutes?: number | null) {
  const value = Math.max(0, Number(minutes ?? 0));
  if (!Number.isFinite(value) || value <= 0) return 'بدأ الآن';
  const hours = Math.floor(value / 60);
  const mins = Math.round(value % 60);
  if (hours <= 0) return `${mins} دقيقة`;
  return `${hours}س ${mins}د`;
}

function formatStart(value?: string | null) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' });
}

export function StaffSessionHeader({
  cashboxId,
  mode = 'financial',
  compact = false,
  className = ''
}: {
  cashboxId?: string | null;
  mode?: 'sale' | 'cashbox' | 'financial' | 'returns' | 'generic';
  compact?: boolean;
  className?: string;
}) {
  const { data, isLoading, error } = useQuery<ActiveStaffSession[]>({
    queryKey: ['active-staff-session-header'],
    queryFn: async () => ensureOk<ActiveStaffSession[]>(await window.daman.listActiveStaffSessions()),
    refetchInterval: 15000
  });

  const sessions = data ?? [];
  const relevantSessions = useMemo(() => {
    const base = cashboxId ? sessions.filter((item) => item.cashboxId === cashboxId) : sessions;
    if (mode === 'sale') return base.filter((item) => item.canSell !== false);
    if (mode === 'cashbox' || mode === 'financial') return base.filter((item) => item.canHandleCash !== false);
    return base;
  }, [cashboxId, mode, sessions]);

  const session = relevantSessions.length === 1 ? relevantSessions[0] : null;
  const hasConflict = relevantSessions.length > 1;
  const hasNone = !isLoading && relevantSessions.length === 0;
  const title = session?.staffDisplayName || session?.staffName || 'لا يوجد موظف نشط';
  const subtitle = session
    ? `${session.roleLabel || session.role || 'موظف'} — ${session.cashboxName || 'بدون خزنة'} — منذ ${formatDuration(session.activeMinutes)}`
    : hasConflict
      ? 'أكثر من موظف نشط على نفس السياق. أغلق الشيفت الزائد قبل أي حركة مالية.'
      : 'افتح حضور/شيفت من Workforce واربط خزنة قبل تنفيذ عملية مالية.';

  const tone = session
    ? 'border-emerald-500/40 bg-emerald-950/20 text-emerald-100'
    : hasConflict
      ? 'border-rose-500/40 bg-rose-950/20 text-rose-100'
      : 'border-amber-500/40 bg-amber-950/20 text-amber-100';

  return (
    <section className={`mb-4 rounded-2xl border p-3 ${tone} ${className}`}>
      <div className={`flex ${compact ? 'items-center' : 'items-start'} justify-between gap-3`}> 
        <div>
          <div className="text-[0.65rem] font-black uppercase tracking-[0.28em] text-slate-400">Staff Session</div>
          <div className="mt-1 text-base font-black">{isLoading ? 'جارٍ قراءة الموظف النشط...' : title}</div>
          <div className="mt-1 text-xs text-slate-300">{error ? (error as Error).message : subtitle}</div>
        </div>
        <div className="text-left text-xs text-slate-300">
          <div className="rounded-full border border-white/10 bg-black/20 px-3 py-1 font-bold">
            {session ? (session.isTestShift ? 'TEST SHIFT' : 'LIVE SHIFT') : hasConflict ? 'CONFLICT' : 'NO STAFF'}
          </div>
          {session && <div className="mt-2">بداية: {formatStart(session.openedAt)}</div>}
        </div>
      </div>
    </section>
  );
}

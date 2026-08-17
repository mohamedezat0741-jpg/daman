import type { ReactNode } from 'react';
import type { StaffIntelligenceActionRow, StaffIntelligenceSnapshot } from '@shared/types/ipc';

const actionButton = 'rounded-2xl px-4 py-3 text-sm font-black transition disabled:cursor-not-allowed disabled:opacity-40';

function formatMoney(value: number | string | null | undefined) {
  const amount = Number(value || 0);
  return new Intl.NumberFormat('ar-EG', { style: 'currency', currency: 'EGP', maximumFractionDigits: 2 }).format(Number.isFinite(amount) ? amount : 0);
}

function ReportMetric({ label, value, hint, strong = false }: { label: string; value: ReactNode; hint: string; strong?: boolean }) {
  return (
    <div className={`rounded-2xl border p-3 ${strong ? 'border-emerald-400/40 bg-emerald-950/20' : 'border-slate-800 bg-slate-950/70'}`}>
      <div className="text-[11px] text-slate-500">{label}</div>
      <div className="mt-1 text-lg font-black text-slate-100">{value}</div>
      <div className="mt-1 text-[11px] text-slate-500">{hint}</div>
    </div>
  );
}

export function StaffIntelligencePanel({
  snapshot,
  actions,
  resolveAction,
  isResolving
}: {
  snapshot: StaffIntelligenceSnapshot | null;
  actions: StaffIntelligenceActionRow[];
  resolveAction: (input: { actionId: string; status?: 'approved' | 'rejected' | 'resolved'; note?: string | null }) => void;
  isResolving: boolean;
}) {
  const severityClass = (severity: string) => {
    if (severity === 'critical') return 'border-rose-500/50 bg-rose-950/30 text-rose-100';
    if (severity === 'high') return 'border-orange-500/50 bg-orange-950/25 text-orange-100';
    if (severity === 'medium') return 'border-amber-500/45 bg-amber-950/20 text-amber-100';
    return 'border-slate-700 bg-slate-950 text-slate-300';
  };

  return (
    <section className="rounded-[28px] border border-violet-500/25 bg-violet-950/10 p-5">
      <p className="text-xs font-bold tracking-[0.25em] text-violet-300">WORKFORCE INTELLIGENCE</p>
      <h4 className="mt-2 text-xl font-black text-white">قرارات تلقائية</h4>
      <p className="mt-1 text-xs leading-5 text-slate-500">دي مش KPIs للفرجة. القرارات الحرجة تمنع الاعتماد أو التشغيل لحد ما تتحل.</p>

      {snapshot ? (
        <div className="mt-4 grid grid-cols-3 gap-3">
          <ReportMetric label="Performance" value={formatMoney(snapshot.performanceScore)} hint="مبيعات / ساعة" />
          <ReportMetric label="Efficiency" value={`${snapshot.efficiencyScore}x`} hint="إيراد / تكلفة" />
          <ReportMetric label="Risk" value={snapshot.riskScore} hint={snapshot.formulaVersion} strong={snapshot.riskScore > 25} />
        </div>
      ) : (
        <div className="mt-4 rounded-2xl border border-slate-800 bg-slate-950/70 p-4 text-sm text-slate-400">لم يتم توليد snapshot بعد. اضغط توليد قرارات الذكاء من رأس الشاشة.</div>
      )}

      <div className="mt-4 space-y-3">
        {actions.length ? actions.map((action) => (
          <div key={action.id} className={`rounded-2xl border p-4 ${severityClass(action.severity)}`}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-xs font-black uppercase tracking-[0.18em] opacity-70">{action.enforcementLevel}</div>
                <div className="mt-1 text-sm font-black">{action.title}</div>
              </div>
              <span className="rounded-full border border-white/20 px-2 py-1 text-[11px] font-black">{action.severity}</span>
            </div>
            <p className="mt-2 text-xs leading-5 opacity-80">{action.description}</p>
            {action.decision?.recommendation ? <p className="mt-2 rounded-xl bg-black/20 p-2 text-xs leading-5">قرار مقترح: {action.decision.recommendation}</p> : null}
            <div className="mt-3 grid grid-cols-3 gap-2">
              <button disabled={isResolving} onClick={() => resolveAction({ actionId: action.id, status: 'resolved', note: 'resolved from workforce drawer' })} className={`${actionButton} border border-slate-600 text-slate-100 hover:bg-slate-800`}>حل</button>
              <button disabled={isResolving} onClick={() => resolveAction({ actionId: action.id, status: 'approved', note: 'approved with management responsibility' })} className={`${actionButton} bg-emerald-400 text-slate-950 hover:bg-emerald-300`}>اعتماد</button>
              <button disabled={isResolving} onClick={() => resolveAction({ actionId: action.id, status: 'rejected', note: 'rejected by management' })} className={`${actionButton} bg-rose-400 text-slate-950 hover:bg-rose-300`}>رفض</button>
            </div>
          </div>
        )) : (
          <div className="rounded-2xl border border-slate-800 bg-slate-950/70 p-4 text-sm text-slate-500">لا توجد قرارات نشطة على هذا الموظف.</div>
        )}
      </div>
    </section>
  );
}

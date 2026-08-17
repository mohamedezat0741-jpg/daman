// Phase 117C: DAMAN Copilot command status badge — pure presentational. Maps a status to a short Arabic
// label. No logic, no execution.
export type CopilotCommandStatus = 'understood' | 'preview_ready' | 'needs_approval' | 'executed' | 'blocked' | 'canceled';

const STATUS_LABEL: Record<CopilotCommandStatus, string> = {
  understood: 'تم الفهم',
  preview_ready: 'المعاينة جاهزة',
  needs_approval: 'ينتظر الموافقة',
  executed: 'تم التنفيذ',
  blocked: 'متوقف',
  canceled: 'ملغي',
};

const STATUS_TONE: Record<CopilotCommandStatus, string> = {
  understood: 'border-slate-600 text-slate-300',
  preview_ready: 'border-cyan-700/40 text-cyan-200/90',
  needs_approval: 'border-amber-700/40 text-amber-200/90',
  executed: 'border-emerald-700/40 text-emerald-200/90',
  blocked: 'border-rose-700/40 text-rose-200/90',
  canceled: 'border-slate-700 text-slate-400',
};

export function CopilotCommandStatusBadge({ status }: { status: CopilotCommandStatus }) {
  return <span className={`rounded-full border px-1.5 py-0.5 text-[9px] ${STATUS_TONE[status] ?? 'border-slate-600 text-slate-300'}`}>{STATUS_LABEL[status] ?? status}</span>;
}

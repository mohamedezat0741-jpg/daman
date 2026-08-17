// Presentational-only. A subtle labeled divider used to group the Development Assistant
// workspace into clear sections without adding visual noise. No logic, no state.

export function GroupLabel({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="flex flex-wrap items-baseline gap-2 border-b border-slate-800 pb-1 pt-1">
      <span className="text-sm font-bold text-slate-200">{title}</span>
      {hint ? <span className="text-[11px] text-slate-500">{hint}</span> : null}
    </div>
  );
}

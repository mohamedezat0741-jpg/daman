// Presentational-only. Renders project/runtime status items passed in from
// DevAssistantPage (overview + validation data). No data fetching, no actions.
import type { ReactNode } from 'react';

export type SystemStatusItem = { label: string; value: ReactNode; wide?: boolean };

export function SystemStatus({ stats }: { stats: SystemStatusItem[] }) {
  return (
    <div className="grid gap-3 text-sm text-slate-300 md:grid-cols-2 xl:grid-cols-3">
      {stats.map((item, index) => (
        <div
          key={`${item.label}-${index}`}
          className={`rounded-xl border border-slate-800 bg-slate-900/70 p-3${item.wide ? ' md:col-span-2 xl:col-span-3' : ''}`}
        >
          <span className="text-slate-500">{item.label}</span>
          <div className="mt-1 break-all font-bold text-slate-100">{item.value}</div>
        </div>
      ))}
    </div>
  );
}

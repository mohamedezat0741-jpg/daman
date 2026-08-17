import type { ReactNode } from 'react';

type ReportsHeaderProps = {
  title: string;
  description: string;
  actions?: ReactNode;
};

export function ReportsHeader({ title, description, actions }: ReportsHeaderProps) {
  return (
    <div className="mb-5 rounded-[26px] border border-slate-800/80 bg-slate-900/70 p-5 shadow-xl shadow-black/10">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="text-xs font-medium tracking-[0.2em] text-emerald-300/80">SECTION</div>
          <h3 className="mt-2 text-2xl font-bold text-white">{title}</h3>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-300">{description}</p>
        </div>
        {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
      </div>
    </div>
  );
}

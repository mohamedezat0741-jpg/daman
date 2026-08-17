import type { ReactNode } from 'react';

export function formatMoney(value: number) {
  return new Intl.NumberFormat('ar-EG', { style: 'currency', currency: 'EGP', maximumFractionDigits: 2 }).format(value);
}

export function formatDateTime(value?: string | number | Date | null) {
  if (value === null || value === undefined || value === '') return '—';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('ar-EG', {
    calendar: 'gregory',
    numberingSystem: 'latn',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true
  }).format(date);
}

export function formatDate(value?: string | number | Date | null) {
  if (value === null || value === undefined || value === '') return '—';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('ar-EG', {
    calendar: 'gregory',
    numberingSystem: 'latn',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(date);
}


export function ModuleShell({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  return (
    <section className="overflow-hidden rounded-[26px] border border-slate-800/80 bg-slate-900/70 shadow-xl shadow-black/10">
      <header className="border-b border-slate-800/80 bg-gradient-to-l from-slate-900 via-slate-900 to-emerald-950/40 px-6 py-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="text-xs font-medium tracking-[0.2em] text-emerald-300/80">MODULE</div>
            <h2 className="mt-2 text-2xl font-bold">{title}</h2>
            <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-300">{subtitle}</p>
          </div>
        </div>
      </header>
      <div className="p-5 md:p-6">{children}</div>
    </section>
  );
}

export function StatGrid({ items = [] }: { items?: Array<{ label: string; value: string | number }> }) {
  const safeItems = Array.isArray(items) ? items : [];

  return (
    <div className="mb-5 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
      {safeItems.map((item) => (
        <div key={item.label} className="rounded-2xl border border-slate-800/80 bg-slate-950/85 p-4 shadow-lg shadow-black/10">
          <div className="text-xs text-slate-500">{item.label}</div>
          <div className="mt-2 text-xl font-bold text-emerald-300">{item.value}</div>
        </div>
      ))}
    </div>
  );
}

export function AlertPanel({
  tone = 'neutral',
  children
}: {
  tone?: 'neutral' | 'success' | 'warning' | 'error';
  children: ReactNode;
}) {
  const toneClasses = {
    neutral: 'border-slate-800 bg-slate-950 text-slate-300',
    success: 'border-emerald-700/40 bg-emerald-950/10 text-emerald-100',
    warning: 'border-amber-700/40 bg-amber-950/10 text-amber-100',
    error: 'border-rose-700/40 bg-rose-950/10 text-rose-100'
  } as const;

  return <div className={`rounded-xl border p-3 text-sm ${toneClasses[tone]}`}>{children}</div>;
}

type TableShellProps = {
  headers?: string[];
  columns?: string[];
  rows?: ReactNode[][];
  emptyText?: string;
  children?: ReactNode;
};

export function TableShell({ headers, columns, rows, emptyText = 'لا توجد بيانات', children }: TableShellProps) {
  const resolvedHeaders = Array.isArray(headers) ? headers : Array.isArray(columns) ? columns : [];
  const resolvedRows = Array.isArray(rows) ? rows : null;

  if (resolvedRows) {
    if (resolvedRows.length === 0) {
      return <div className="rounded-2xl border border-dashed border-slate-700 bg-slate-950/80 p-8 text-center text-slate-500">{emptyText}</div>;
    }
    return (
      <div className="overflow-hidden rounded-2xl border border-slate-800">
        <table className="min-w-full divide-y divide-slate-800 text-sm">
          <thead className="bg-slate-950 text-slate-300">
            <tr>
              {resolvedHeaders.map((header) => <th key={header} className="px-4 py-3 text-right font-medium">{header}</th>)}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800 bg-slate-900">
            {resolvedRows.map((row, index) => (
              <tr key={index} className="hover:bg-slate-800/60">
                {Array.isArray(row) ? row.map((cell, cellIndex) => <td key={cellIndex} className="px-4 py-3 align-top">{cell}</td>) : null}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-2xl border border-slate-800">
      <table className="min-w-full divide-y divide-slate-800 text-sm">
        {resolvedHeaders.length ? (
          <thead className="bg-slate-950 text-slate-300">
            <tr>
              {resolvedHeaders.map((header) => <th key={header} className="px-4 py-3 text-right font-medium">{header}</th>)}
            </tr>
          </thead>
        ) : null}
        <tbody className="divide-y divide-slate-800 bg-slate-900">
          {children ?? (
            <tr>
              <td className="px-4 py-6 text-center text-slate-500" colSpan={Math.max(resolvedHeaders.length, 1)}>{emptyText}</td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

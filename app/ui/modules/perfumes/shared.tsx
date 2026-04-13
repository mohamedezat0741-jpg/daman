import type { ReactNode } from 'react';

export const perfumeTabs = [
  ['list', 'Perfume List'],
  ['formula', 'Perfume Formula'],
  ['production', 'Production'],
  ['raw', 'Raw Materials'],
  ['purchases', 'Supply Purchases'],
  ['packaging', 'Packaging'],
  ['stock', 'Stock'],
  ['labels', 'Labels'],
  ['reports', 'Reports']
] as const;

export type PerfumeTabKey = (typeof perfumeTabs)[number][0];
export type PerfumeStatus = { tone: 'success' | 'error'; text: string } | null;

export async function ensureOk<T>(promise: Promise<{ ok: boolean; data?: T; error?: string }>) {
  const result = await promise;
  if (!result.ok) throw new Error(result.error);
  return result.data as T;
}

export function actionButton(label: string, onClick: () => void, tone: 'neutral' | 'primary' | 'danger' = 'neutral') {
  const cls = {
    neutral: 'bg-slate-800 text-slate-100',
    primary: 'bg-emerald-700 text-white',
    danger: 'bg-rose-700 text-white'
  } as const;

  return <button className={`rounded-lg px-3 py-1 text-xs font-bold ${cls[tone]}`} onClick={onClick}>{label}</button>;
}

export function PerfumeSectionFallback({ children }: { children?: ReactNode }) {
  return (
    <div className="rounded-2xl border border-dashed border-slate-700 bg-slate-950/80 p-6 text-sm text-slate-400">
      {children ?? 'جاري تحميل قسم العطور...'}
    </div>
  );
}

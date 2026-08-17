import type { ReactNode } from 'react';

export function cx(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(' ');
}

export function formatMoney(value?: number | null) {
  return new Intl.NumberFormat('ar-EG', {
    style: 'currency',
    currency: 'EGP',
    maximumFractionDigits: 0
  }).format(Number(value ?? 0));
}

export function formatNumber(value?: number | null, digits = 1) {
  return new Intl.NumberFormat('ar-EG', { maximumFractionDigits: digits }).format(Number(value ?? 0));
}

export function formatPct(value?: number | null) {
  return `${formatNumber(value ?? 0, 1)}%`;
}

export function formatStatusLabel(status?: string | null) {
  if (status === 'excellent') return 'ممتاز';
  if (status === 'profitable') return 'مربح';
  if (status === 'stable') return 'مستقر';
  if (status === 'weak') return 'ضعيف';
  if (status === 'stagnant') return 'راكد';
  if (status === 'risk' || status === 'risky') return 'خطر';
  if (status === 'loss') return 'خاسر';
  if (status === 'review') return 'يحتاج مراجعة';
  return 'غير متاح';
}

export function formatConfidenceLevel(level?: string | null) {
  if (level === 'high') return 'ثقة عالية';
  if (level === 'medium') return 'ثقة متوسطة';
  if (level === 'low') return 'ثقة منخفضة';
  if (level === 'critical') return 'ثقة حرجة';
  return 'ثقة غير معروفة';
}

export function formatCostSource(source?: string | null) {
  if (source === 'actual_purchase') return 'متوسط شراء فعلي';
  if (source === 'product_cost') return 'تكلفة المنتج المسجلة';
  if (source === 'missing') return 'تكلفة غير متاحة';
  return 'غير متاح';
}

export function formatDateTime(value?: string | null) {
  if (!value) return 'غير متاح';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'غير متاح';
  return new Intl.DateTimeFormat('ar-EG', {
    year: 'numeric',
    month: 'short',
    day: 'numeric'
  }).format(date);
}

export function statusClass(status?: string) {
  if (status === 'excellent') return 'border-emerald-500/30 bg-emerald-950/30 text-emerald-100';
  if (status === 'profitable') return 'border-lime-500/30 bg-lime-950/30 text-lime-100';
  if (status === 'stable') return 'border-cyan-500/30 bg-cyan-950/30 text-cyan-100';
  if (status === 'weak') return 'border-amber-500/30 bg-amber-950/30 text-amber-100';
  if (status === 'stagnant') return 'border-orange-500/30 bg-orange-950/30 text-orange-100';
  if (status === 'loss') return 'border-rose-500/30 bg-rose-950/30 text-rose-100';
  if (status === 'risk' || status === 'risky' || status === 'review') return 'border-red-500/30 bg-red-950/30 text-red-100';
  return 'border-slate-700 bg-slate-900/70 text-slate-100';
}

export function confidenceClass(level?: string) {
  if (level === 'high') return 'border-emerald-500/30 bg-emerald-950/30 text-emerald-100';
  if (level === 'medium') return 'border-amber-500/30 bg-amber-950/30 text-amber-100';
  if (level === 'low') return 'border-orange-500/30 bg-orange-950/30 text-orange-100';
  if (level === 'critical') return 'border-rose-500/30 bg-rose-950/30 text-rose-100';
  return 'border-slate-700 bg-slate-900/70 text-slate-400';
}

export function Section({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-950/75 p-5">
      <div className="mb-4">
        <h2 className="text-lg font-bold text-white">{title}</h2>
        {description ? <p className="mt-1 text-sm leading-6 text-slate-400">{description}</p> : null}
      </div>
      {children}
    </section>
  );
}

export function Metric({
  label,
  value,
  helper,
  tone = 'neutral'
}: {
  label: string;
  value: ReactNode;
  helper?: ReactNode;
  tone?: 'neutral' | 'good' | 'warn' | 'danger';
}) {
  const tones = {
    neutral: 'border-slate-800 bg-slate-900/70 text-slate-100',
    good: 'border-emerald-500/20 bg-emerald-950/20 text-emerald-100',
    warn: 'border-amber-500/20 bg-amber-950/20 text-amber-100',
    danger: 'border-rose-500/20 bg-rose-950/20 text-rose-100'
  };
  return (
    <div className={cx('rounded-xl border p-4', tones[tone])}>
      <div className="text-xs text-slate-400">{label}</div>
      <div className="mt-2 text-2xl font-bold">{value}</div>
      {helper ? <div className="mt-2 text-xs leading-5 text-slate-400">{helper}</div> : null}
    </div>
  );
}

export function EmptyState({ text }: { text: string }) {
  return (
    <div className="rounded-xl border border-dashed border-slate-700 bg-slate-950/40 p-5 text-center text-sm text-slate-400">
      {text}
    </div>
  );
}

export function ConfidenceBadge({ label, level }: { label: string; level?: string }) {
  return <span className={cx('rounded-full border px-2.5 py-1 text-xs', confidenceClass(level))}>{label}</span>;
}

export function StatusBadge({ label, status }: { label: string; status?: string }) {
  return <span className={cx('rounded-full border px-2.5 py-1 text-xs', statusClass(status))}>{label}</span>;
}

export function SimpleBarChart({
  items
}: {
  items: Array<{ label: string; value: number; status?: string }>;
}) {
  const max = Math.max(1, ...items.map((item) => item.value));
  return (
    <div className="space-y-3">
      {items.map((item) => (
        <div key={item.label} className="space-y-1">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>{item.label}</span>
            <span>{formatNumber(item.value, 0)}</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-slate-900">
            <div
              className={cx(
                'h-full rounded-full',
                item.status === 'excellent' ? 'bg-emerald-400' :
                  item.status === 'profitable' ? 'bg-lime-400' :
                    item.status === 'stable' ? 'bg-cyan-400' :
                      item.status === 'weak' ? 'bg-amber-400' :
                        item.status === 'stagnant' ? 'bg-orange-400' :
                          item.status === 'loss' ? 'bg-rose-400' :
                            'bg-red-400'
              )}
              style={{ width: `${Math.max(8, (item.value / max) * 100)}%` }}
            />
          </div>
        </div>
      ))}
    </div>
  );
}

export function SimpleDonut({
  items,
  centerLabel,
  centerValue
}: {
  items: Array<{ value: number; color: string }>;
  centerLabel: string;
  centerValue: string;
}) {
  const total = Math.max(1, items.reduce((sum, item) => sum + item.value, 0));
  let cursor = 0;
  const stops = items.map((item) => {
    const start = (cursor / total) * 360;
    cursor += item.value;
    const end = (cursor / total) * 360;
    return `${item.color} ${start}deg ${end}deg`;
  });
  return (
    <div className="relative mx-auto h-36 w-36">
      <div
        className="h-full w-full rounded-full"
        style={{ background: `conic-gradient(${stops.join(', ')})` }}
      />
      <div className="absolute inset-[18%] flex flex-col items-center justify-center rounded-full bg-slate-950 text-center">
        <div className="text-[11px] text-slate-400">{centerLabel}</div>
        <div className="mt-1 text-lg font-bold text-white">{centerValue}</div>
      </div>
    </div>
  );
}

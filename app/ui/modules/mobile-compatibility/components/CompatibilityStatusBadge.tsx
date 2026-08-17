import { badgeStyle, type StatusView } from '../utils/compatibility-ui';

// Icon + text + tooltip; never color alone. Accessible via title + aria-label.
export function CompatibilityStatusBadge({ status, size = 'md' }: { status: StatusView; size?: 'sm' | 'md' }) {
  const s = badgeStyle(status.level);
  const pad = size === 'sm' ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1 text-xs';
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-lg border font-medium ${pad} ${s.className}`}
      title={status.tooltipAr}
      aria-label={`${status.labelAr} — ${status.tooltipAr}`}
    >
      <span aria-hidden className="text-sm leading-none">{s.icon}</span>
      <span>{status.labelAr}</span>
    </span>
  );
}

import { WARNING_TONE, type CompatibilityWarning } from '../utils/compatibility-ui';

const ICON: Record<CompatibilityWarning['severity'], string> = { critical: '⛔', warning: '⚠', info: 'ℹ' };

// The warning panel renders ONLY when a meaningful risk exists (empty -> nothing).
export function CompatibilityWarnings({ warnings, title = 'التحذيرات والاختلافات' }: { warnings: CompatibilityWarning[]; title?: string }) {
  if (!warnings || warnings.length === 0) return null;
  const sorted = [...warnings].sort((a, b) => rank(b.severity) - rank(a.severity));
  return (
    <div className="space-y-1.5">
      {title ? <div className="text-xs font-semibold text-slate-200">{title}</div> : null}
      <ul className="space-y-1.5">
        {sorted.map((w, i) => (
          <li key={`${w.code}-${i}`} className={`flex items-start gap-2 rounded-lg border p-2.5 text-xs ${WARNING_TONE[w.severity]}`}>
            <span aria-hidden className="mt-px text-sm leading-none">{ICON[w.severity]}</span>
            <span className="leading-5">{w.messageAr}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function rank(sev: CompatibilityWarning['severity']): number {
  return sev === 'critical' ? 3 : sev === 'warning' ? 2 : 1;
}

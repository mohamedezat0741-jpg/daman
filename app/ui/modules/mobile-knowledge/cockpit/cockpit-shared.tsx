import type { ReactNode } from 'react';

// MKI-15X: shared primitives for the Operations Cockpit. A DIFFERENT visual language from admin-panel grids:
// wide canvases, list rows, inline stats with strong typography, one light space-switcher, state colors only.
// Pure presentation — no bridge calls, no persistence.

// ---- the five operation spaces (and only five) ----
export type CockpitSpace = 'cockpit' | 'queue' | 'processing' | 'partners' | 'insight';
export const COCKPIT_SPACES: ReadonlyArray<{ key: CockpitSpace; label: string }> = [
  { key: 'cockpit', label: 'مركز التشغيل' },
  { key: 'queue', label: 'قائمة العمل' },
  { key: 'processing', label: 'مساحة المعالجة' },
  { key: 'partners', label: 'الموردون والقوالب' },
  { key: 'insight', label: 'الجودة والسجل' },
];

// ---- bridge helpers (pages use them; this module never calls a bridge) ----
export const daman = () => (window as unknown as { daman: Record<string, (input: unknown) => Promise<{ ok: boolean; data?: unknown; error?: string }>> }).daman;
export function ensureOk<T>(result: { ok: boolean; data?: unknown; error?: string }): T {
  if (!result.ok) throw new Error(result.error || 'حدث خطأ غير متوقع');
  return result.data as T;
}

// ---- shared operations data (loaded once, click-gated, in the shell) ----
export interface OpsSupplier {
  supplierId: string; supplierName: string; supplierCode: string | null; sourceKind: string; isActive: boolean;
  activeTemplateCount: number; inactiveTemplateCount: number; lastUsedAt: string | null;
  qualityStatus: string | null; mappingCoveragePercent: number | null; safetyScore: number | null;
  unknownColumns: number | null; outOfScopeColumns: number | null; conflictCount: number;
  insertedFactCount: number | null; duplicateSkippedCount: number | null; recommendedAction: string;
}
export interface OpsTemplate { id: string; supplierId: string | null; templateName: string; sourceType: string; routeType: string; mappingJson: string | null; isActive: number | boolean; updatedAt: string }
export interface OpsEvent {
  id: string; at: string; actorId: string | null; templateId: string | null; event: string;
  fileName: string | null; fileSha256: string | null; supplierId: string | null; templateVersion: string | null;
  acceptedRowCount: number | null; acceptanceKey: string | null; inserted: number | null; skipped: number | null; error: string | null;
}
// MKI-16B: extraction snapshot (read-only aggregate from mk_extracted_claims + knowledge audit)
export interface OpsExtraction { claims: number; pending: number; technicalRejected: number; unmapped: number; documentsWithClaims: number; failedRuns: number; lastExtractionAt: string | null }
export interface OpsData { suppliers: OpsSupplier[]; templates: OpsTemplate[]; events: OpsEvent[]; extraction?: OpsExtraction | null }

export const EVENT_AR: Record<string, { label: string; tone: StateTone }> = {
  approval_started: { label: 'بدأ الاعتماد', tone: 'cyan' },
  facts_committed: { label: 'كُتبت الحقائق', tone: 'amber' },
  approval_completed: { label: 'اعتماد مكتمل', tone: 'emerald' },
  approval_failed: { label: 'فشل الاعتماد', tone: 'rose' },
  template_used: { label: 'استخدام قالب', tone: 'slate' },
};
export const eventBadge = (e: string) => EVENT_AR[e] ?? ({ label: e, tone: 'slate' } as { label: string; tone: StateTone });

export type StateTone = 'emerald' | 'rose' | 'amber' | 'cyan' | 'violet' | 'slate';
const TONE_TEXT: Record<StateTone, string> = {
  emerald: 'text-emerald-300', rose: 'text-rose-300', amber: 'text-amber-300',
  cyan: 'text-cyan-300', violet: 'text-violet-300', slate: 'text-slate-300',
};
const TONE_DOT: Record<StateTone, string> = {
  emerald: 'bg-emerald-400', rose: 'bg-rose-400', amber: 'bg-amber-400',
  cyan: 'bg-cyan-400', violet: 'bg-violet-400', slate: 'bg-slate-500',
};

export function StateDot({ tone }: { tone: StateTone }) {
  return <span aria-hidden className={`inline-block h-2.5 w-2.5 rounded-full ${TONE_DOT[tone]}`} />;
}

export function StatePill({ label, tone = 'slate' }: { label: string; tone?: StateTone }) {
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full bg-slate-800/80 px-3 py-1 text-xs font-bold ${TONE_TEXT[tone]}`}>
      <StateDot tone={tone} />{label}
    </span>
  );
}

// Inline stat: strong number + label — NOT a bordered grid card.
export function InlineStat({ value, label, tone = 'slate' }: { value: string | number; label: string; tone?: StateTone }) {
  return (
    <div className="min-w-[96px]">
      <div className={`text-3xl font-black leading-9 ${TONE_TEXT[tone]}`}>{value}</div>
      <div className="mt-0.5 text-xs text-slate-400">{label}</div>
    </div>
  );
}

// A canvas block: generous padding, light separation, no heavy border.
export function CanvasBlock({ title, hint, actions, children, tone }: { title?: string; hint?: string; actions?: ReactNode; children: ReactNode; tone?: StateTone }) {
  return (
    <section className="rounded-3xl bg-slate-900/45 p-6 ring-1 ring-slate-800/60">
      {(title || actions) ? (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            {tone ? <StateDot tone={tone} /> : null}
            <div>
              {title ? <h3 className="text-lg font-black text-slate-50">{title}</h3> : null}
              {hint ? <p className="mt-0.5 text-sm text-slate-400">{hint}</p> : null}
            </div>
          </div>
          {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
        </div>
      ) : null}
      {children}
    </section>
  );
}

// A work item / activity row — the cockpit list primitive.
export function ListRow({ onClick, children, active }: { onClick?: () => void; children: ReactNode; active?: boolean }) {
  const cls = `flex w-full flex-wrap items-center gap-x-4 gap-y-1.5 rounded-2xl px-4 py-3.5 text-start transition ${
    active ? 'bg-cyan-950/50 ring-1 ring-cyan-700/60' : 'bg-slate-950/45 hover:bg-slate-900/80'
  }`;
  if (!onClick) return <div className={cls}>{children}</div>;
  return <button type="button" onClick={onClick} className={cls}>{children}</button>;
}

export function PrimaryButton({ label, onClick, disabled, busy }: { label: string; onClick: () => void; disabled?: boolean; busy?: boolean }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled || busy}
      className="rounded-2xl bg-emerald-600 px-6 py-3 text-base font-black text-white shadow-lg shadow-emerald-950/40 transition hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-40">
      {busy ? '…' : label}
    </button>
  );
}
export function GhostButton({ label, onClick, disabled, tone = 'slate' }: { label: string; onClick: () => void; disabled?: boolean; tone?: 'slate' | 'rose' | 'cyan' }) {
  const cls = tone === 'rose' ? 'text-rose-200 hover:bg-rose-950/40' : tone === 'cyan' ? 'text-cyan-200 hover:bg-cyan-950/40' : 'text-slate-200 hover:bg-slate-800/80';
  return (
    <button type="button" onClick={onClick} disabled={disabled}
      className={`rounded-2xl bg-slate-900/70 px-5 py-3 text-sm font-bold transition disabled:opacity-40 ${cls}`}>
      {label}
    </button>
  );
}

export function CockpitEmpty({ title, hint, action }: { title: string; hint?: string; action?: ReactNode }) {
  return (
    <div data-state="empty" className="rounded-3xl bg-slate-950/40 px-8 py-14 text-center ring-1 ring-dashed ring-slate-700/70">
      <div className="text-base font-black text-slate-200">{title}</div>
      {hint ? <div className="mx-auto mt-2 max-w-lg text-sm leading-7 text-slate-500">{hint}</div> : null}
      {action ? <div className="mt-5 flex justify-center">{action}</div> : null}
    </div>
  );
}

export function CockpitError({ message }: { message: string }) {
  return <div data-state="error" className="rounded-2xl bg-rose-950/40 px-5 py-4 text-sm leading-7 text-rose-100 ring-1 ring-rose-800/60">{message}</div>;
}

export function CockpitLoading({ label = 'جارٍ التحميل…' }: { label?: string }) {
  return (
    <div data-state="loading" className="space-y-2.5 rounded-3xl bg-slate-950/40 p-6 ring-1 ring-slate-800/60">
      <div className="text-sm text-slate-400">{label}</div>
      <div className="h-3.5 w-2/3 animate-pulse rounded-full bg-slate-800" />
      <div className="h-3.5 w-1/2 animate-pulse rounded-full bg-slate-800" />
    </div>
  );
}

export function fmtBytes(n: number): string {
  if (n < 1024) return `${n} بايت`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} كيلوبايت`;
  return `${(n / (1024 * 1024)).toFixed(2)} ميجابايت`;
}

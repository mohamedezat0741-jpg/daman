import type { ReactNode } from 'react';

// MKI-15R: shared building blocks for the Mobile Knowledge professional workspace. Pure presentation + tiny
// helpers — NO bridge calls, NO persistence, NO network. Every page composes these so the section feels like one
// product while each page keeps its own functional identity.

// ---- internal routing ----
export type WorkspacePage =
  | 'dashboard' | 'intake' | 'suppliers' | 'templates' | 'review' | 'quality' | 'audit' | 'settings' | 'devices';

export const WORKSPACE_PAGES: ReadonlyArray<{ key: WorkspacePage; label: string; hint: string }> = [
  { key: 'dashboard', label: 'لوحة التحكم', hint: 'نظرة عامة وإجراءات سريعة' },
  { key: 'intake', label: 'استيراد الملفات', hint: 'مسار استيراد ملف مورد خطوة بخطوة' },
  { key: 'suppliers', label: 'الموردون', hint: 'دليل الموردين ومؤشراتهم' },
  { key: 'templates', label: 'قوالب الأعمدة', hint: 'قوالب المطابقة وتحريرها' },
  { key: 'review', label: 'مركز المراجعة', hint: 'مراجعة الصفوف واعتماد الملف' },
  { key: 'quality', label: 'جودة البيانات', hint: 'مشاكل الجودة والاتجاهات' },
  { key: 'audit', label: 'سجل العمليات', hint: 'تاريخ الأحداث والاعتمادات' },
  { key: 'settings', label: 'الإعدادات', hint: 'حدود وسياسات القسم (عرض فقط)' },
  { key: 'devices', label: 'معرفة الأجهزة', hint: 'بحث الأجهزة والمواصفات والربط' },
];

export function pageLabel(page: WorkspacePage): string {
  return WORKSPACE_PAGES.find((p) => p.key === page)?.label ?? page;
}

// ---- bridge helpers (used by pages; this module itself never calls them) ----
export const daman = () => (window as unknown as { daman: Record<string, (input: unknown) => Promise<{ ok: boolean; data?: unknown; error?: string }>> }).daman;
export function ensureOk<T>(result: { ok: boolean; data?: unknown; error?: string }): T {
  if (!result.ok) throw new Error(result.error || 'حدث خطأ غير متوقع');
  return result.data as T;
}

// ---- page scaffolding ----
export function PageHeader({ page, title, description, accent = 'cyan', actions }: {
  page: WorkspacePage; title: string; description: string;
  accent?: 'cyan' | 'emerald' | 'violet' | 'amber' | 'rose' | 'slate';
  actions?: ReactNode;
}) {
  const ACCENT: Record<string, string> = {
    cyan: 'from-cyan-950/50 border-cyan-800/50', emerald: 'from-emerald-950/50 border-emerald-800/50',
    violet: 'from-violet-950/50 border-violet-800/50', amber: 'from-amber-950/40 border-amber-800/50',
    rose: 'from-rose-950/40 border-rose-800/50', slate: 'from-slate-900 border-slate-800',
  };
  return (
    <header data-section="page-header" className={`rounded-2xl border bg-gradient-to-l to-slate-900/60 px-6 py-5 ${ACCENT[accent]}`}>
      <nav data-section="breadcrumb" className="text-xs text-slate-400">
        <span>مركز المعرفة</span>
        <span className="mx-1.5 text-slate-600">‹</span>
        <span className="font-bold text-slate-200">{pageLabel(page)}</span>
      </nav>
      <div className="mt-2 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-black text-slate-50">{title}</h2>
          <p className="mt-1 max-w-3xl text-sm leading-6 text-slate-300">{description}</p>
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
    </header>
  );
}

export type CardTone = 'slate' | 'cyan' | 'emerald' | 'amber' | 'rose' | 'violet';
const TONE_TEXT: Record<CardTone, string> = {
  slate: 'text-slate-200', cyan: 'text-cyan-300', emerald: 'text-emerald-300',
  amber: 'text-amber-300', rose: 'text-rose-300', violet: 'text-violet-300',
};
const TONE_BAR: Record<CardTone, string> = {
  slate: 'bg-slate-600', cyan: 'bg-cyan-500', emerald: 'bg-emerald-500',
  amber: 'bg-amber-500', rose: 'bg-rose-500', violet: 'bg-violet-500',
};

// Large KPI card — the dashboard/summary building block (no ten-tiny-chips rows).
export function SummaryCard({ label, value, tone = 'slate', hint }: { label: string; value: string | number; tone?: CardTone; hint?: string }) {
  return (
    <div data-card="summary" className="rounded-2xl border border-slate-800 bg-slate-950/70 p-4 shadow-lg shadow-black/10">
      <div className="flex items-center gap-2">
        <span className={`h-8 w-1 rounded-full ${TONE_BAR[tone]}`} aria-hidden />
        <div>
          <div className="text-xs text-slate-400">{label}</div>
          <div className={`mt-0.5 text-2xl font-black ${TONE_TEXT[tone]}`}>{value}</div>
        </div>
      </div>
      {hint ? <div className="mt-2 text-[11px] leading-5 text-slate-500">{hint}</div> : null}
    </div>
  );
}

export function StatusBadge({ label, tone = 'slate' }: { label: string; tone?: CardTone }) {
  const CLS: Record<CardTone, string> = {
    slate: 'border-slate-700 bg-slate-800/70 text-slate-200', cyan: 'border-cyan-700/70 bg-cyan-950/50 text-cyan-200',
    emerald: 'border-emerald-700/70 bg-emerald-950/50 text-emerald-200', amber: 'border-amber-700/70 bg-amber-950/50 text-amber-200',
    rose: 'border-rose-700/70 bg-rose-950/50 text-rose-200', violet: 'border-violet-700/70 bg-violet-950/50 text-violet-200',
  };
  return <span className={`inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-bold ${CLS[tone]}`}>{label}</span>;
}

export function SectionCard({ title, description, children, actions }: { title: string; description?: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900/50 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-black text-slate-100">{title}</h3>
          {description ? <p className="mt-1 text-xs leading-5 text-slate-400">{description}</p> : null}
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
      <div className="mt-4">{children}</div>
    </section>
  );
}

export function EmptyState({ title, description, action }: { title: string; description?: string; action?: ReactNode }) {
  return (
    <div data-state="empty" className="rounded-2xl border border-dashed border-slate-700 bg-slate-950/50 p-10 text-center">
      <div className="text-sm font-black text-slate-300">{title}</div>
      {description ? <div className="mx-auto mt-2 max-w-md text-xs leading-6 text-slate-500">{description}</div> : null}
      {action ? <div className="mt-4 flex justify-center">{action}</div> : null}
    </div>
  );
}

export function ErrorState({ message }: { message: string }) {
  return <div data-state="error" className="rounded-2xl border border-rose-800/60 bg-rose-950/20 p-4 text-sm leading-6 text-rose-200">{message}</div>;
}

export function LoadingState({ label = 'جارٍ التحميل…' }: { label?: string }) {
  return (
    <div data-state="loading" className="space-y-2 rounded-2xl border border-slate-800 bg-slate-950/50 p-5">
      <div className="text-xs text-slate-400">{label}</div>
      <div className="h-3 w-2/3 animate-pulse rounded bg-slate-800" />
      <div className="h-3 w-1/2 animate-pulse rounded bg-slate-800" />
      <div className="h-3 w-3/4 animate-pulse rounded bg-slate-800" />
    </div>
  );
}

// Slide-over drawer for details (RTL-aware: panel docks at the END side). Local state only.
export function DetailsDrawer({ open, title, onClose, children }: { open: boolean; title: string; onClose: () => void; children: ReactNode }) {
  if (!open) return null;
  return (
    <div data-section="details-drawer" className="fixed inset-0 z-50">
      <button type="button" aria-label="إغلاق" onClick={onClose} className="absolute inset-0 bg-black/60" />
      <aside className="absolute inset-y-0 left-0 flex w-full max-w-lg flex-col border-e border-slate-700 bg-slate-950 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <h4 className="text-sm font-black text-slate-100">{title}</h4>
          <button type="button" onClick={onClose} className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1 text-xs text-slate-300 hover:bg-slate-800">إغلاق ✕</button>
        </div>
        <div className="flex-1 overflow-y-auto p-5">{children}</div>
      </aside>
    </div>
  );
}

// Simple progress bar (no external chart library).
export function ProgressBar({ value, tone = 'cyan' }: { value: number; tone?: CardTone }) {
  const v = Math.max(0, Math.min(100, Math.round(value)));
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800" role="progressbar" aria-valuenow={v}>
      <div className={`h-full rounded-full ${TONE_BAR[tone]}`} style={{ width: `${v}%` }} />
    </div>
  );
}

export function fmtBytes(n: number): string {
  if (n < 1024) return `${n} بايت`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} كيلوبايت`;
  return `${(n / (1024 * 1024)).toFixed(2)} ميجابايت`;
}

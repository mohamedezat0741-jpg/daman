import type { HandoffReviewContext } from '@shared/types/ipc';

type Props = {
  handoffReviewContext?: HandoffReviewContext | null;
  onDismiss?: () => void;
};

function shortId(value?: string | null) {
  return value ? value.slice(0, 8) : '-';
}

function stringifyPreview(value: unknown) {
  if (value === null || value === undefined) return '-';
  if (typeof value === 'string') return value;
  try {
    const text = JSON.stringify(value, null, 2);
    return text.length > 1200 ? `${text.slice(0, 1200)}\n...` : text;
  } catch {
    return String(value);
  }
}

function pickPayloadRows(payload: Record<string, unknown>) {
  const preferredKeys = ['mode', 'noBusinessExecution', 'mapping', 'approval', 'draft', 'plan', 'approvalPayload'];
  const keys = preferredKeys.filter((key) => Object.prototype.hasOwnProperty.call(payload, key));
  const fallbackKeys = Object.keys(payload).filter((key) => !keys.includes(key)).slice(0, 5);
  return [...keys, ...fallbackKeys].slice(0, 8).map((key) => ({ key, value: payload[key] }));
}

function Field({ label, value }: { label: string; value?: string | null }) {
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-950/55 p-3">
      <div className="text-xs text-slate-500">{label}</div>
      <div className="mt-1 break-all text-sm font-semibold text-slate-100">{value || '-'}</div>
    </div>
  );
}

export function HandoffReviewContextPanel({ handoffReviewContext, onDismiss }: Props) {
  if (!handoffReviewContext) return null;

  const rows = pickPayloadRows(handoffReviewContext.payload ?? {});

  return (
    <section className="rounded-2xl border border-amber-700/40 bg-amber-950/10 p-4 text-right shadow-lg shadow-black/10" dir="rtl">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="text-xs font-bold tracking-[0.16em] text-amber-200/80">للمراجعة فقط — لا يوجد تنفيذ تلقائي.</div>
          <h3 className="mt-2 text-lg font-bold text-slate-50">{handoffReviewContext.title}</h3>
          <p className="mt-2 max-w-4xl text-sm leading-6 text-slate-300">{handoffReviewContext.summary}</p>
        </div>
        {onDismiss ? (
          <button
            type="button"
            onClick={onDismiss}
            className="rounded-xl border border-slate-700 bg-slate-950/70 px-3 py-2 text-sm font-semibold text-slate-200 hover:border-slate-500"
          >
            إخفاء
          </button>
        ) : null}
      </div>

      <div className="mt-4 rounded-xl border border-amber-700/30 bg-amber-950/15 p-3 text-sm font-semibold text-amber-100">
        هذه بيانات مراجعة فقط. لن يتم تنفيذ أي إجراء تلقائي.
      </div>

      <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        <Field label="Handoff" value={shortId(handoffReviewContext.handoffId)} />
        <Field label="النوع" value={handoffReviewContext.handoffType} />
        <Field label="Module الهدف" value={handoffReviewContext.targetModule} />
        <Field label="الحالة" value={handoffReviewContext.status} />
        <Field label="Plan" value={handoffReviewContext.planId} />
        <Field label="Draft" value={handoffReviewContext.draftId} />
        <Field label="Approval" value={handoffReviewContext.approvalRequestId} />
      </div>

      <div className="mt-4 grid gap-3 lg:grid-cols-2">
        {rows.length ? rows.map((row) => (
          <div key={row.key} className="rounded-xl border border-slate-800 bg-slate-950/55 p-3">
            <div className="text-xs font-bold text-emerald-300">{row.key}</div>
            <pre className="mt-2 max-h-52 overflow-auto whitespace-pre-wrap break-words text-xs leading-5 text-slate-300">{stringifyPreview(row.value)}</pre>
          </div>
        )) : (
          <div className="rounded-xl border border-slate-800 bg-slate-950/55 p-3 text-sm text-slate-400">لا توجد بيانات payload قابلة للعرض.</div>
        )}
      </div>
    </section>
  );
}

export default HandoffReviewContextPanel;

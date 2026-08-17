import { useMemo } from 'react';
import type { PreviewResult, ReviewRow } from '../components/supplier-acceptance-view-types';
import { buildReviewRows } from '../workspace/acceptance-flow';
import { CockpitEmpty, ListRow, StatePill, type StateTone } from './cockpit-shared';

// MKI-15X: EXCEPTION-FIRST issues panel. Problems come before healthy rows: seven issue categories with clear
// counts; opening a category shows ONLY its related rows. Healthy rows are never listed here. Presentational +
// pure derivation — no bridge, no persistence, no approve surface.

export type IssueCategory = 'rejected' | 'duplicate' | 'unknown_model' | 'unknown_brand' | 'missing_field' | 'review_required' | 'existing_db';

export const ISSUE_CATEGORIES: ReadonlyArray<{ key: IssueCategory; label: string; tone: StateTone }> = [
  { key: 'rejected', label: 'مرفوض', tone: 'rose' },
  { key: 'duplicate', label: 'مكرر', tone: 'amber' },
  { key: 'unknown_model', label: 'موديل غير معروف', tone: 'rose' },
  { key: 'unknown_brand', label: 'علامة غير معروفة', tone: 'rose' },
  { key: 'missing_field', label: 'حقل ناقص', tone: 'amber' },
  { key: 'review_required', label: 'يحتاج مراجعة', tone: 'violet' },
  { key: 'existing_db', label: 'موجود مسبقًا', tone: 'cyan' },
];

export interface IssueBuckets { buckets: Map<IssueCategory, ReviewRow[]>; total: number; healthy: ReviewRow[] }

// pure: bucket the preview's review rows into exception categories (a row may appear in one category only,
// the most specific first). Healthy rows are returned separately and stay collapsed by default in the UI.
export function bucketIssues(preview: PreviewResult | null): IssueBuckets {
  const buckets = new Map<IssueCategory, ReviewRow[]>();
  for (const c of ISSUE_CATEGORIES) buckets.set(c.key, []);
  const healthy: ReviewRow[] = [];
  if (!preview) return { buckets, total: 0, healthy };
  for (const r of buildReviewRows(preview)) {
    if (r.rejectionCode === 'model_not_found' || r.rejectionCode === 'ambiguous_model') buckets.get('unknown_model')!.push(r);
    else if (r.rejectionCode === 'brand_not_found') buckets.get('unknown_brand')!.push(r);
    else if (r.rejectionCode === 'invalid_required_field') buckets.get('missing_field')!.push(r);
    else if (r.classification === 'rejected') buckets.get('rejected')!.push(r);
    else if (r.classification === 'duplicate') buckets.get('duplicate')!.push(r);
    else if (r.classification === 'review_required') buckets.get('review_required')!.push(r);
    else if (r.classification === 'existing_db') buckets.get('existing_db')!.push(r);
    else healthy.push(r);
  }
  const total = [...buckets.values()].reduce((s, v) => s + v.length, 0);
  return { buckets, total, healthy };
}

// Compact side summary (always visible next to the canvas): counts only, click -> open the issues step filtered.
export function IssuesSideSummary({ preview, onOpenCategory }: { preview: PreviewResult | null; onOpenCategory: (c: IssueCategory) => void }) {
  const { buckets, total } = useMemo(() => bucketIssues(preview), [preview]);
  return (
    <aside data-section="issues-panel" className="rounded-3xl bg-slate-950/50 p-4 ring-1 ring-slate-800/60">
      <div className="flex items-center justify-between">
        <h4 className="text-sm font-black text-slate-200">المشكلات</h4>
        <StatePill label={String(total)} tone={total ? 'rose' : 'emerald'} />
      </div>
      {!preview ? (
        <p className="mt-3 text-xs leading-6 text-slate-500">تظهر المشكلات هنا بعد تشغيل المعاينة.</p>
      ) : total === 0 ? (
        <p className="mt-3 text-xs leading-6 text-emerald-300">لا مشكلات — كل الصفوف سليمة.</p>
      ) : (
        <ul className="mt-3 space-y-1">
          {ISSUE_CATEGORIES.map((c) => {
            const n = buckets.get(c.key)!.length;
            if (!n) return null;
            return (
              <li key={c.key}>
                <button type="button" onClick={() => onOpenCategory(c.key)}
                  className="flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-start text-sm text-slate-300 hover:bg-slate-900">
                  <span>{c.label}</span>
                  <span className={`rounded-full bg-slate-900 px-2.5 py-0.5 text-xs font-black ${c.tone === 'rose' ? 'text-rose-300' : c.tone === 'amber' ? 'text-amber-300' : c.tone === 'violet' ? 'text-violet-300' : 'text-cyan-300'}`}>{n}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </aside>
  );
}

// Full step-5 view: categories first; opening one shows ONLY its rows; healthy rows are not shown here at all.
export function SupplierIssuesPanel({ preview, activeCategory, onSelectCategory, onOpenRow }: {
  preview: PreviewResult | null;
  activeCategory: IssueCategory | null;
  onSelectCategory: (c: IssueCategory | null) => void;
  onOpenRow: (r: ReviewRow) => void;
}) {
  const { buckets, total } = useMemo(() => bucketIssues(preview), [preview]);
  if (!preview) return <CockpitEmpty title="لا معاينة بعد" hint="شغّل المعاينة من خطوة «الأعمدة» أولًا لعرض المشكلات." />;
  if (total === 0) return <CockpitEmpty title="لا مشكلات في هذا الملف" hint="كل الصفوف سليمة — يمكنك الانتقال مباشرة إلى خطوة الاعتماد." />;

  const rows = activeCategory ? buckets.get(activeCategory)! : [];
  return (
    <div data-section="exception-first" className="space-y-4">
      {/* categories FIRST — big counts, most severe first */}
      <div className="flex flex-wrap gap-2">
        {ISSUE_CATEGORIES.map((c) => {
          const n = buckets.get(c.key)!.length;
          if (!n) return null;
          const active = activeCategory === c.key;
          return (
            <button key={c.key} type="button" onClick={() => onSelectCategory(active ? null : c.key)}
              className={`rounded-2xl px-5 py-3 text-start transition ${active ? 'bg-rose-950/50 ring-1 ring-rose-700/60' : 'bg-slate-950/60 ring-1 ring-slate-800/70 hover:bg-slate-900'}`}>
              <div className="text-2xl font-black text-slate-50">{n}</div>
              <div className="mt-0.5 flex items-center gap-1.5 text-sm text-slate-300"><StatePill label={c.label} tone={c.tone} /></div>
            </button>
          );
        })}
      </div>

      {activeCategory == null ? (
        <p className="text-sm leading-7 text-slate-400">اختر فئة أعلاه لعرض عناصرها فقط — الصفوف السليمة لا تُعرض هنا (تجدها مطوية في خطوة «الصفوف»).</p>
      ) : rows.length === 0 ? (
        <CockpitEmpty title="لا عناصر في هذه الفئة" />
      ) : (
        <div className="space-y-1.5">
          {rows.map((r) => (
            <ListRow key={r.rowIndex} onClick={() => onOpenRow(r)}>
              <span className="w-12 text-sm font-black text-slate-400">#{r.rowIndex}</span>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-bold text-slate-100">{[r.brand, r.model].filter(Boolean).join(' ') || '(بدون جهاز)'} <span className="font-mono text-xs text-slate-500" dir="ltr">{r.supplierSku ?? ''}</span></div>
                <div className="mt-0.5 truncate text-sm text-slate-400">{r.reasonAr ?? (r.duplicateType ? `تكرار: ${r.duplicateType}` : r.existsInDb ? 'موجود مسبقًا في قاعدة المعرفة' : 'يحتاج مراجعة بشرية')}</div>
              </div>
              <span className="text-xs font-bold text-cyan-300">التفاصيل ←</span>
            </ListRow>
          ))}
        </div>
      )}
    </div>
  );
}

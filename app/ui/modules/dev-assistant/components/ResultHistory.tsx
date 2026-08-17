// Presentational-only. Renders the session-local history with review tools: filter by
// status/kind, search summaries/output, copy a single item or the full session report,
// collapse/expand all, and quick navigation (last run / failed runs). No persistence,
// no IPC, no execution. Copy uses the clipboard only (not a file write).
import { useMemo, useState } from 'react';
import type { DevHistoryItem, DevHistoryKind, DevHistoryStatus } from '../dev-history.types';
import { CommandResultViewer } from './CommandResultViewer';
import { HISTORY_KIND_LABEL, HISTORY_STATUS_LABEL, copyToClipboard, formatHandoffSummary, formatHistoryItemReport, formatSessionReport } from '../dev-history.report';

const STATUS_CLASS: Record<DevHistoryStatus, string> = {
  pass: 'border-emerald-700 bg-emerald-950/40 text-emerald-200',
  fail: 'border-red-700 bg-red-950/40 text-red-200',
  warning: 'border-amber-700 bg-amber-950/40 text-amber-200',
  info: 'border-slate-600 bg-slate-900/60 text-slate-200'
};

const STATUS_FILTERS: ('all' | DevHistoryStatus)[] = ['all', 'pass', 'fail', 'warning', 'info'];

export function ResultHistory({ items, onClear }: { items: DevHistoryItem[]; onClear?: () => void }) {
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const [statusFilter, setStatusFilter] = useState<'all' | DevHistoryStatus>('all');
  const [kindFilter, setKindFilter] = useState<'all' | DevHistoryKind>('all');
  const [search, setSearch] = useState('');
  const [copied, setCopied] = useState<string | null>(null);
  const [problemsOnly, setProblemsOnly] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);

  const kindsPresent = useMemo(() => Array.from(new Set(items.map((item) => item.kind))), [items]);

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return items.filter((item) => {
      if (problemsOnly && item.status !== 'fail' && item.status !== 'warning') return false;
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (kindFilter !== 'all' && item.kind !== kindFilter) return false;
      if (needle) {
        const haystack = `${item.label} ${item.summary} ${item.output || ''} ${item.command || ''}`.toLowerCase();
        if (!haystack.includes(needle)) return false;
      }
      return true;
    });
  }, [items, statusFilter, kindFilter, search, problemsOnly]);

  const problemsCount = useMemo(() => items.filter((item) => item.status === 'fail' || item.status === 'warning').length, [items]);

  const flash = (key: string) => {
    setCopied(key);
    if (typeof window !== 'undefined') window.setTimeout(() => setCopied((current) => (current === key ? null : current)), 1500);
  };

  const toggle = (id: string) =>
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const expandAll = () => setExpandedIds(new Set(filtered.map((item) => item.id)));
  const collapseAll = () => setExpandedIds(new Set());

  if (!items.length) {
    return (
      <div className="rounded-xl border border-dashed border-slate-700 px-3 py-6 text-center text-sm text-slate-400">
        لم يتم تشغيل أي أدوات في هذه الجلسة بعد.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {STATUS_FILTERS.map((value) => (
          <button
            key={value}
            onClick={() => setStatusFilter(value)}
            className={`rounded-full border px-2 py-1 text-[11px] ${statusFilter === value ? 'border-cyan-600 text-cyan-200' : 'border-slate-700 text-slate-400'}`}
          >
            {value === 'all' ? 'الكل' : HISTORY_STATUS_LABEL[value]}
          </button>
        ))}
        <select
          value={kindFilter}
          onChange={(e) => setKindFilter(e.target.value as 'all' | DevHistoryKind)}
          className="rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-slate-200"
        >
          <option value="all">كل الأنواع</option>
          {kindsPresent.map((kind) => <option key={kind} value={kind}>{HISTORY_KIND_LABEL[kind]}</option>)}
        </select>
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="بحث في الملخص والمخرجات..."
          className="min-w-[160px] flex-1 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-slate-200"
        />
      </div>

      <div className="flex flex-wrap items-center gap-2 text-[11px]">
        <button onClick={expandAll} className="rounded-lg border border-slate-700 px-2 py-1 text-slate-200">عرض الكل</button>
        <button onClick={collapseAll} className="rounded-lg border border-slate-700 px-2 py-1 text-slate-200">إخفاء الكل</button>
        <button onClick={() => { setProblemsOnly(false); setStatusFilter('all'); setKindFilter('all'); setExpandedIds(new Set(items.length ? [items[0].id] : [])); }} className="rounded-lg border border-slate-700 px-2 py-1 text-slate-200">آخر تشغيل</button>
        <button onClick={() => setProblemsOnly((value) => !value)} disabled={!problemsCount} className={`rounded-lg border px-2 py-1 disabled:opacity-40 ${problemsOnly ? 'border-amber-600 text-amber-200' : 'border-slate-700 text-slate-200'}`}>أخطاء وتحذيرات فقط ({problemsCount})</button>
        <button onClick={() => copyToClipboard(formatSessionReport(filtered)).then(() => flash('visible'))} className="rounded-lg border border-cyan-700 px-2 py-1 text-cyan-200">{copied === 'visible' ? 'تم النسخ' : 'نسخ النتائج الظاهرة'}</button>
        <button onClick={() => copyToClipboard(formatSessionReport(items)).then(() => flash('session'))} className="rounded-lg border border-cyan-700 px-2 py-1 text-cyan-200">{copied === 'session' ? 'تم النسخ' : 'نسخ تقرير الجلسة'}</button>
        <button onClick={() => copyToClipboard(formatHandoffSummary(items)).then(() => flash('handoff'))} className="rounded-lg border border-emerald-700 px-2 py-1 text-emerald-200">{copied === 'handoff' ? 'تم النسخ' : 'نسخ ملخص التسليم'}</button>
        {onClear ? (
          confirmClear ? (
            <span className="flex items-center gap-1">
              <span className="text-amber-200">تأكيد مسح السجل؟</span>
              <button onClick={() => { onClear(); setConfirmClear(false); setExpandedIds(new Set()); }} className="rounded-lg border border-red-700 px-2 py-1 text-red-200">نعم</button>
              <button onClick={() => setConfirmClear(false)} className="rounded-lg border border-slate-700 px-2 py-1 text-slate-200">إلغاء</button>
            </span>
          ) : (
            <button onClick={() => setConfirmClear(true)} className="rounded-lg border border-slate-700 px-2 py-1 text-slate-200">مسح سجل الجلسة</button>
          )
        ) : null}
      </div>

      <div className="text-[11px] text-slate-500">عرض {filtered.length} من {items.length} عملية</div>
      {(statusFilter !== 'all' || kindFilter !== 'all' || problemsOnly || search.trim()) ? (
        <div className="text-[11px] text-amber-300/80">
          فلتر نشط: {[
            problemsOnly ? 'أخطاء وتحذيرات' : null,
            statusFilter !== 'all' ? `الحالة=${HISTORY_STATUS_LABEL[statusFilter as DevHistoryStatus]}` : null,
            kindFilter !== 'all' ? `النوع=${HISTORY_KIND_LABEL[kindFilter as DevHistoryKind]}` : null,
            search.trim() ? `بحث=“${search.trim()}”` : null
          ].filter(Boolean).join(' · ')}
        </div>
      ) : null}

      {!filtered.length ? (
        <div className="rounded-xl border border-dashed border-slate-700 px-3 py-4 text-center text-sm text-slate-400">لا توجد عمليات مطابقة للفلتر الحالي.</div>
      ) : null}

      {filtered.map((item) => {
        const open = expandedIds.has(item.id);
        return (
          <div key={item.id} className="rounded-xl border border-slate-800 bg-slate-900/70">
            <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
              <button onClick={() => toggle(item.id)} className="flex flex-1 items-center gap-2 text-right">
                <span className={`rounded-full border px-2 py-0.5 text-[11px] ${STATUS_CLASS[item.status]}`}>{HISTORY_STATUS_LABEL[item.status]}</span>
                <span className="rounded-full border border-slate-700 px-2 py-0.5 text-[11px] text-slate-400">{HISTORY_KIND_LABEL[item.kind]}</span>
                <span className="text-sm font-bold text-slate-100">{item.label}</span>
              </button>
              <span className="flex items-center gap-2 text-[11px] text-slate-500">
                <button onClick={() => copyToClipboard(formatHistoryItemReport(item)).then(() => flash(item.id))} className="rounded-lg border border-slate-700 px-2 py-0.5 text-slate-300">{copied === item.id ? 'تم النسخ' : 'نسخ'}</button>
                <span>{new Date(item.timestamp).toLocaleString('ar-EG')}</span>
              </span>
            </div>
            {open ? <div className="px-3 pb-3"><CommandResultViewer item={item} /></div> : null}
          </div>
        );
      })}
    </div>
  );
}

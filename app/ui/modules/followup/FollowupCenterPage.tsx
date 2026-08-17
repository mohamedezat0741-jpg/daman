import { useEffect, useMemo, useState } from 'react';
import type { CreateFollowupTaskInput, FollowupSuggestion, FollowupTaskRow, FollowupWhatsappDraft, ListFollowupTasksFilters } from '../../../shared/types/ipc.js';

// Phase 107: Follow-up Center (manual lifecycle only). Lists tasks and supports create + status
// transitions. Shows task data only — NO customer balance/ledger/cost, NO payment/cashbox controls,
// NO WhatsApp/send, NO repair/sale status changes, NO assistant actions.

const TASK_TYPES = ['customer_followup', 'rep_followup', 'collection_reminder', 'repair_ready', 'repair_overdue', 'unpaid_invoice', 'inactive_customer', 'marketing_followup'] as const;
const TARGET_TYPES = ['customer', 'staff', 'repair', 'sale'] as const;
const PRIORITIES = ['low', 'medium', 'high'] as const;
const STATUSES = ['open', 'in_progress', 'done', 'dismissed', 'expired'] as const;

const TASK_TYPE_LABEL: Record<string, string> = {
  customer_followup: 'متابعة عميل', rep_followup: 'متابعة مندوب', collection_reminder: 'تذكير تحصيل',
  repair_ready: 'صيانة جاهزة', repair_overdue: 'صيانة متأخرة', unpaid_invoice: 'فاتورة غير مدفوعة',
  inactive_customer: 'عميل غير نشط', marketing_followup: 'متابعة تسويق',
};
const TARGET_LABEL: Record<string, string> = { customer: 'عميل', staff: 'موظف', repair: 'صيانة', sale: 'فاتورة' };
const PRIORITY_LABEL: Record<string, string> = { low: 'منخفضة', medium: 'متوسطة', high: 'عالية' };
const STATUS_LABEL: Record<string, string> = { open: 'مفتوحة', in_progress: 'قيد التنفيذ', done: 'منجزة', dismissed: 'ملغاة', expired: 'منتهية' };

const isOverdue = (t: FollowupTaskRow): boolean =>
  !!t.dueAt && (t.status === 'open' || t.status === 'in_progress') && new Date(t.dueAt).getTime() < Date.now();
const isToday = (t: FollowupTaskRow): boolean => !!t.dueAt && t.dueAt.slice(0, 10) === new Date().toISOString().slice(0, 10);

export function FollowupCenterPage() {
  const [tasks, setTasks] = useState<FollowupTaskRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filters, setFilters] = useState<ListFollowupTasksFilters>({});
  const [dueView, setDueView] = useState<'all' | 'today' | 'overdue'>('all');
  const [form, setForm] = useState<CreateFollowupTaskInput>({ taskType: 'customer_followup', targetType: 'customer', title: '', priority: 'medium' });
  const [formError, setFormError] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<FollowupSuggestion[]>([]);
  const [suggLoading, setSuggLoading] = useState(false);
  const [suggError, setSuggError] = useState<string | null>(null);
  const [waDraft, setWaDraft] = useState<FollowupWhatsappDraft | null>(null);
  const [waMessage, setWaMessage] = useState('');
  const [waError, setWaError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await window.daman.listFollowupTasks(filters);
      if (!res.ok) { setError('تعذّر تحميل المهام.'); return; }
      setTasks(res.data ?? []);
    } catch {
      setError('تعذّر تحميل المهام.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [filters.status, filters.priority, filters.targetType, filters.assignedTo]);

  const visible = useMemo(() => tasks.filter((t) => dueView === 'today' ? isToday(t) : dueView === 'overdue' ? isOverdue(t) : true), [tasks, dueView]);
  const counters = useMemo(() => ({
    open: tasks.filter((t) => t.status === 'open').length,
    overdue: tasks.filter(isOverdue).length,
    high: tasks.filter((t) => t.priority === 'high' && (t.status === 'open' || t.status === 'in_progress')).length,
  }), [tasks]);

  const transition = async (id: string, status: string) => {
    try {
      const res = await window.daman.transitionFollowupTask({ id, status });
      if (!res.ok) { setError('تعذّر تحديث الحالة.'); return; }
      await load();
    } catch { setError('تعذّر تحديث الحالة.'); }
  };

  const create = async () => {
    setFormError(null);
    if (!form.title.trim()) { setFormError('العنوان مطلوب.'); return; }
    try {
      const res = await window.daman.createFollowupTask({ ...form, source: 'manual' });
      if (!res.ok) { setFormError('تعذّر إنشاء المهمة.'); return; }
      setForm({ taskType: 'customer_followup', targetType: 'customer', title: '', priority: 'medium' });
      await load();
    } catch { setFormError('تعذّر إنشاء المهمة.'); }
  };

  // Read-only: load candidate suggestions (computed from signals). Persists nothing.
  const loadSuggestions = async () => {
    setSuggLoading(true);
    setSuggError(null);
    try {
      const res = await window.daman.suggestFollowups();
      if (!res.ok) { setSuggError('تعذّر تحميل الاقتراحات.'); return; }
      setSuggestions((res.data ?? []).filter((s) => !s.alreadyExists));
    } catch {
      setSuggError('تعذّر تحميل الاقتراحات.');
    } finally {
      setSuggLoading(false);
    }
  };

  // Materialize ONE suggestion into a task — only on explicit user click (reuses the manual create).
  const createFromSuggestion = async (s: FollowupSuggestion) => {
    try {
      const res = await window.daman.createFollowupTask({
        taskType: s.taskType, targetType: s.targetType, targetId: s.targetId ?? undefined,
        title: s.title, note: s.note ?? undefined, priority: s.priority,
        dueAt: s.dueAt ?? undefined, source: s.source, sourceRefId: s.sourceRefId ?? undefined,
      });
      if (!res.ok) { setSuggError('تعذّر إنشاء المهمة من الاقتراح.'); return; }
      setSuggestions((prev) => prev.filter((x) => x.suggestionId !== s.suggestionId));
      await load();
    } catch {
      setSuggError('تعذّر إنشاء المهمة من الاقتراح.');
    }
  };

  // Prepare a WhatsApp DRAFT for a task (text only). Opens a review panel; there is NO send from here.
  const prepareWa = async (taskId: string) => {
    setWaError(null);
    try {
      const res = await window.daman.prepareFollowupWhatsappDraft(taskId);
      if (!res.ok || !res.data) { setWaError('تعذّر تحضير المسودة.'); return; }
      setWaDraft(res.data);
      setWaMessage(res.data.message);
    } catch {
      setWaError('تعذّر تحضير المسودة.');
    }
  };

  return (
    <div className="space-y-4 text-slate-100">
      <div>
        <h1 className="text-lg font-black">مركز المتابعة — Follow-up Center</h1>
        <p className="mt-1 text-[12px] text-slate-400">إدارة مهام المتابعة يدويًا. عرض بيانات المهام فقط — بدون أرصدة أو تحصيل أو إرسال واتساب.</p>
      </div>

      <div className="flex flex-wrap gap-3 text-[13px]">
        <div className="rounded-xl border border-slate-700 bg-slate-900/60 px-4 py-2">مفتوحة: <strong>{counters.open}</strong></div>
        <div className="rounded-xl border border-amber-700/50 bg-amber-900/20 px-4 py-2">متأخرة: <strong>{counters.overdue}</strong></div>
        <div className="rounded-xl border border-rose-700/50 bg-rose-900/20 px-4 py-2">أولوية عالية: <strong>{counters.high}</strong></div>
      </div>

      {waError ? <div className="text-[12px] text-rose-200/90" role="status">{waError}</div> : null}
      {waDraft ? (
        <div className="space-y-2 rounded-2xl border border-emerald-700/40 bg-emerald-950/30 p-4">
          <div className="flex items-center justify-between">
            <div className="text-[13px] font-bold text-emerald-100">مسودة رسالة واتساب (مراجعة فقط)</div>
            <button type="button" onClick={() => { setWaDraft(null); setWaMessage(''); }} className="text-[12px] text-slate-400">إغلاق</button>
          </div>
          <div className="text-[12px] text-slate-300">الهاتف: {waDraft.targetPhone ?? 'غير متوفر'}</div>
          <textarea value={waMessage} onChange={(e) => setWaMessage(e.target.value)} rows={4} aria-label="نص الرسالة" className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100" />
          <button type="button" onClick={() => { void navigator.clipboard?.writeText(waMessage); }} className="rounded-lg border border-slate-600 px-3 py-1 text-[12px]">نسخ النص</button>
          <div className="text-[11px] text-amber-200/80">{waDraft.safetyNote}</div>
          <div className="text-[11px] text-slate-500">لا يوجد زر إرسال هنا. الإرسال اليدوي يتم فقط داخل مركز واتساب.</div>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-2 text-[12px]">
        <select value={filters.status ?? ''} onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value || undefined }))} className="rounded-lg border border-slate-700 bg-slate-900 px-2 py-1" aria-label="الحالة">
          <option value="">كل الحالات</option>
          {STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
        </select>
        <select value={filters.priority ?? ''} onChange={(e) => setFilters((f) => ({ ...f, priority: e.target.value || undefined }))} className="rounded-lg border border-slate-700 bg-slate-900 px-2 py-1" aria-label="الأولوية">
          <option value="">كل الأولويات</option>
          {PRIORITIES.map((p) => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}
        </select>
        <select value={filters.targetType ?? ''} onChange={(e) => setFilters((f) => ({ ...f, targetType: e.target.value || undefined }))} className="rounded-lg border border-slate-700 bg-slate-900 px-2 py-1" aria-label="نوع الهدف">
          <option value="">كل الأهداف</option>
          {TARGET_TYPES.map((t) => <option key={t} value={t}>{TARGET_LABEL[t]}</option>)}
        </select>
        <input value={filters.assignedTo ?? ''} onChange={(e) => setFilters((f) => ({ ...f, assignedTo: e.target.value || undefined }))} placeholder="المسؤول (id)" aria-label="المسؤول" className="w-32 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1" />
        <select value={dueView} onChange={(e) => setDueView(e.target.value as 'all' | 'today' | 'overdue')} className="rounded-lg border border-slate-700 bg-slate-900 px-2 py-1" aria-label="الاستحقاق">
          <option value="all">كل المواعيد</option>
          <option value="today">اليوم</option>
          <option value="overdue">متأخرة</option>
        </select>
      </div>

      <div className="rounded-2xl border border-slate-700 bg-slate-900/50 p-3">
        <div className="mb-2 text-[12px] font-bold text-slate-300">إنشاء مهمة يدوية</div>
        <div className="flex flex-wrap items-end gap-2 text-[12px]">
          <select value={form.taskType} onChange={(e) => setForm((f) => ({ ...f, taskType: e.target.value }))} className="rounded-lg border border-slate-700 bg-slate-900 px-2 py-1" aria-label="نوع المهمة">
            {TASK_TYPES.map((t) => <option key={t} value={t}>{TASK_TYPE_LABEL[t]}</option>)}
          </select>
          <select value={form.targetType} onChange={(e) => setForm((f) => ({ ...f, targetType: e.target.value }))} className="rounded-lg border border-slate-700 bg-slate-900 px-2 py-1" aria-label="نوع الهدف">
            {TARGET_TYPES.map((t) => <option key={t} value={t}>{TARGET_LABEL[t]}</option>)}
          </select>
          <input value={form.targetId ?? ''} onChange={(e) => setForm((f) => ({ ...f, targetId: e.target.value || undefined }))} placeholder="معرّف الهدف (اختياري)" aria-label="معرّف الهدف" className="w-40 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1" />
          <input value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} placeholder="العنوان" aria-label="العنوان" className="w-56 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1" />
          <select value={form.priority ?? 'medium'} onChange={(e) => setForm((f) => ({ ...f, priority: e.target.value }))} className="rounded-lg border border-slate-700 bg-slate-900 px-2 py-1" aria-label="الأولوية">
            {PRIORITIES.map((p) => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}
          </select>
          <input type="datetime-local" value={form.dueAt ?? ''} onChange={(e) => setForm((f) => ({ ...f, dueAt: e.target.value || undefined }))} aria-label="الاستحقاق" className="rounded-lg border border-slate-700 bg-slate-900 px-2 py-1" />
          <input value={form.assignedTo ?? ''} onChange={(e) => setForm((f) => ({ ...f, assignedTo: e.target.value || undefined }))} placeholder="المسؤول (id)" aria-label="المسؤول للإنشاء" className="w-28 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1" />
          <button type="button" onClick={() => void create()} className="rounded-lg border border-cyan-700 px-4 py-1 text-cyan-100">إنشاء</button>
        </div>
        {formError ? <div className="mt-2 text-[12px] text-rose-200/90">{formError}</div> : null}
      </div>

      <div className="rounded-2xl border border-slate-700 bg-slate-900/50 p-3">
        <div className="mb-2 flex items-center justify-between">
          <div className="text-[12px] font-bold text-slate-300">اقتراحات (قراءة فقط)</div>
          <button type="button" onClick={() => void loadSuggestions()} className="rounded-lg border border-slate-600 px-3 py-1 text-[12px]">تحميل الاقتراحات</button>
        </div>
        {suggError ? <div className="text-[12px] text-rose-200/90">{suggError}</div> : null}
        {suggLoading ? <div className="text-[12px] text-slate-400">جارٍ التحميل…</div> : null}
        {!suggLoading && suggestions.length === 0 ? <div className="text-[11px] text-slate-500">اضغط «تحميل الاقتراحات» لعرض المهام المقترحة من الإشارات.</div> : null}
        <div className="space-y-2">
          {suggestions.map((s) => (
            <div key={s.suggestionId} className="rounded-xl border border-slate-700 bg-slate-900/40 p-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-[12px] font-bold">{s.title}</div>
                <button type="button" onClick={() => void createFromSuggestion(s)} className="rounded-lg border border-cyan-700 px-3 py-1 text-[12px] text-cyan-100">إنشاء مهمة</button>
              </div>
              <div className="mt-1 text-[11px] text-slate-400">{s.reason} · {PRIORITY_LABEL[s.priority] ?? s.priority} · {TARGET_LABEL[s.targetType] ?? s.targetType}</div>
            </div>
          ))}
        </div>
      </div>

      {error ? <div className="text-[12px] text-rose-200/90" role="status">{error}</div> : null}
      {loading ? <div className="text-[12px] text-slate-400">جارٍ التحميل…</div> : null}
      {!loading && visible.length === 0 ? <div className="text-[12px] text-slate-400">لا توجد مهام مطابقة.</div> : null}

      <div className="space-y-2">
        {visible.map((t) => (
          <div key={t.id} className="rounded-2xl border border-slate-700 bg-slate-900/60 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-[13px] font-bold">{t.title}</div>
              <div className="text-[11px] text-slate-400">{STATUS_LABEL[t.status] ?? t.status} · {PRIORITY_LABEL[t.priority] ?? t.priority}</div>
            </div>
            <div className="mt-1 grid grid-cols-2 gap-1 text-[11px] text-slate-400">
              <div>النوع: {TASK_TYPE_LABEL[t.taskType] ?? t.taskType}</div>
              <div>الهدف: {TARGET_LABEL[t.targetType] ?? t.targetType}{t.targetId ? ` (${t.targetId})` : ''}</div>
              <div>الاستحقاق: {t.dueAt ?? '—'}{isOverdue(t) ? ' ⚠' : ''}</div>
              <div>المسؤول: {t.assignedTo ?? '—'}</div>
            </div>
            {t.note ? <div className="mt-1 text-[11px] text-slate-300">{t.note}</div> : null}
            {t.status === 'open' || t.status === 'in_progress' ? (
              <div className="mt-2 flex gap-2 text-[12px]">
                {t.status === 'open' ? <button type="button" onClick={() => void transition(t.id, 'in_progress')} className="rounded-lg border border-slate-600 px-3 py-1">قيد التنفيذ</button> : null}
                <button type="button" onClick={() => void transition(t.id, 'done')} className="rounded-lg border border-emerald-700 px-3 py-1 text-emerald-100">إنهاء</button>
                <button type="button" onClick={() => void transition(t.id, 'dismissed')} className="rounded-lg border border-slate-600 px-3 py-1">تجاهل</button>
              </div>
            ) : null}
            {t.targetType === 'customer' || t.targetType === 'repair' || t.targetType === 'sale' ? (
              <div className="mt-2">
                <button type="button" onClick={() => void prepareWa(t.id)} className="rounded-lg border border-emerald-700 px-3 py-1 text-[12px] text-emerald-100">تحضير رسالة واتساب</button>
              </div>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  );
}

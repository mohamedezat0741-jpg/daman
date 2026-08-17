import { useState } from 'react';
import { useCopilotImageAttachSession } from './useCopilotImageAttachSession';
import { CopilotImageAttachMappingTable } from './CopilotImageAttachMappingTable';
import { CopilotImageAttachSummary } from './CopilotImageAttachSummary';

// Phase 116C: DAMAN Copilot image-attach approval panel. Approval-gated; calls only the session bridge via
// the hook. No pickProductMedia, no addProductMedia, no file paths, no thumbnails, no file input.
const STATUS_LABEL: Record<string, string> = {
  idle: 'بانتظار اختيار صور',
  analyzing: 'جارٍ التحليل...',
  ready: 'جاهز للربط بعد الموافقة',
  blocked: 'غير قابل للربط',
  attaching: 'جارٍ الربط...',
  success: 'تم الربط',
  error: 'تعذّر التحليل',
  canceled: 'تم الإلغاء',
};

const REASON_LABEL: Record<string, string> = {
  no_session: 'لا توجد جلسة صالحة. أعد المعاينة.',
  no_approved_mappings: 'لم تحدد أي صورة مطابقة للربط.',
  session_not_found: 'انتهت الجلسة. أعد المعاينة.',
  session_consumed: 'تم تنفيذ هذه الجلسة مسبقًا. أعد المعاينة.',
  session_expired: 'انتهت صلاحية الجلسة. أعد المعاينة.',
  attach_failed: 'تعذّر الربط. أعد المحاولة.',
};

export function CopilotImageAttachPanel() {
  const { status, mappings, expiresAt, error, result, runImagePreview, executeImageAttach } = useCopilotImageAttachSession();
  const [approved, setApproved] = useState(false);
  const [deselected, setDeselected] = useState<Set<string>>(new Set());

  const matchedIds = mappings.filter((m) => m.status === 'matched').map((m) => m.mappingId);
  const approvedIds = matchedIds.filter((id) => !deselected.has(id));
  const matched = matchedIds.length;
  const needsReview = mappings.filter((m) => m.status === 'needs_review').length;
  const blocked = mappings.filter((m) => m.status === 'blocked').length;
  const attaching = status === 'attaching';
  const success = status === 'success';
  const canExecute = approved && approvedIds.length > 0 && !attaching && !success;

  const toggle = (id: string) => setDeselected((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  return (
    <div className="rounded-lg border border-slate-700/70 bg-slate-900/50 p-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12px] font-bold text-slate-200">ربط صور المنتجات</span>
        <span className="rounded-full border border-cyan-700/40 px-1.5 py-0.5 text-[9px] text-cyan-200/80">معاينة ثم موافقة</span>
      </div>
      <div className="mt-1 text-[10px] text-slate-400">يتم اختيار الصور مرة واحدة للمعاينة، ولا يتم ربط أي صورة إلا بعد موافقتك.</div>
      <div className="mt-1 text-[10px] text-slate-500">الحالة: {STATUS_LABEL[status] ?? status}</div>
      {expiresAt ? <div className="text-[10px] text-slate-500">الجلسة صالحة حتى {expiresAt}</div> : null}

      <div className="mt-2 flex flex-wrap gap-1.5">
        <button type="button" onClick={runImagePreview} disabled={attaching} className="rounded-lg border border-cyan-700/50 bg-cyan-900/40 px-2 py-1 text-[10px] text-cyan-100 hover:bg-cyan-800 disabled:opacity-50">اختيار صور للمعاينة</button>
      </div>

      {mappings.length > 0 ? (
        <div className="mt-2 space-y-1.5">
          <CopilotImageAttachSummary total={mappings.length} matched={matched} needsReview={needsReview} blocked={blocked} />
          <CopilotImageAttachMappingTable mappings={mappings} isSelected={(id) => !deselected.has(id)} onToggle={toggle} />
          <ul className="list-disc space-y-0.5 pr-4 text-[10px] text-slate-400">
            <li>راجعت الصور المطابقة.</li>
            <li>أعلم أن الصور المحظورة أو التي تحتاج مراجعة لن تُربط.</li>
            <li>أعلم أن الربط يتم عبر خدمات DAMAN الموجودة.</li>
          </ul>
          <label className="flex items-start gap-2 text-[10px] text-slate-200">
            <input type="checkbox" checked={approved} onChange={(event) => setApproved(event.target.checked)} disabled={success} className="mt-0.5" />
            <span>أوافق على ربط الصور المحددة بالمنتجات المعروضة</span>
          </label>
          <div>
            <button type="button" onClick={() => executeImageAttach(approvedIds)} disabled={!canExecute} className="rounded-lg bg-cyan-600 px-3 py-1.5 text-[11px] font-bold text-white disabled:opacity-50">ربط الصور الآن</button>
          </div>
        </div>
      ) : null}

      {success && result ? (
        <div className="mt-2 rounded border border-emerald-700/40 bg-emerald-950/20 px-2 py-1 text-[10px] text-emerald-200">تم الربط — مربوطة: {result.attached ?? '—'} · متخطّاة: {result.skipped ?? '—'} · محظورة: {result.blocked ?? '—'} · أخطاء: {result.errors ?? '—'}</div>
      ) : null}
      {(status === 'blocked' || status === 'error') && error ? (
        <div className="mt-2 rounded border border-rose-700/40 bg-rose-950/20 px-2 py-1 text-[10px] text-rose-200">{REASON_LABEL[error] ?? 'تعذّر الربط. أعد المعاينة.'}</div>
      ) : null}

      <div className="mt-2 space-y-0.5 text-[9px] text-amber-200/80">
        <div>لا يتم إرسال مسارات الملفات إلى الواجهة.</div>
        <div>لا يتم ربط الصور إلا عبر جلسة آمنة.</div>
        <div>لن يتم فتح اختيار صور جديد عند التنفيذ.</div>
        <div>لا يوجد تعديل مباشر في قاعدة البيانات من Copilot.</div>
      </div>
    </div>
  );
}

import { useMemo, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { formatDateTime } from '../../common/ModuleShell';
import type { AcceptanceFlowState } from '../workspace/acceptance-flow';
import {
  CanvasBlock, CockpitEmpty, daman, ensureOk, GhostButton, ListRow, StatePill, type OpsData, type StateTone,
} from './cockpit-shared';
import { pendingLifecycle } from './MobileKnowledgeCockpit';

// MKI-16A: acquisition jobs surface in the same central work queue (click-gated load; read-only here).
interface AcquisitionJobItem { id: string; targetRef: string; mode: string; status: string; error: string | null; updatedAt: string }
const JOB_STATUS_AR: Record<string, { label: string; tone: StateTone }> = {
  draft: { label: 'مسودة', tone: 'slate' }, captured: { label: 'التُقط مستند', tone: 'cyan' },
  extracting: { label: 'جارٍ الاستخراج', tone: 'amber' }, extracted: { label: 'استُخرج', tone: 'violet' },
  in_review: { label: 'قيد المراجعة', tone: 'amber' }, closed: { label: 'مغلقة', tone: 'emerald' }, failed: { label: 'فشلت', tone: 'rose' },
};

// MKI-15X «قائمة العمل»: ONE central work queue for supplier files. The LIVE item comes from the in-session
// acceptance flow (new/analyzing/needs mapping/needs review/ready); historical items derive from the read-only
// audit trail (completed/failed/stuck). Each item answers: what is it, where is it stuck, and what is the next
// action. No technical noise; details live in the processing workspace.

type QueueStatus = 'new' | 'analyzing' | 'needs_mapping' | 'needs_review' | 'ready' | 'stuck' | 'done' | 'failed';
const STATUS_AR: Record<QueueStatus, { label: string; tone: StateTone }> = {
  new: { label: 'جديد', tone: 'cyan' },
  analyzing: { label: 'جاري التحليل', tone: 'cyan' },
  needs_mapping: { label: 'يحتاج مطابقة أعمدة', tone: 'amber' },
  needs_review: { label: 'يحتاج مراجعة', tone: 'violet' },
  ready: { label: 'جاهز للاعتماد', tone: 'emerald' },
  stuck: { label: 'متوقف — لم يكتمل', tone: 'rose' },
  done: { label: 'مكتمل', tone: 'emerald' },
  failed: { label: 'مرفوض / فشل', tone: 'rose' },
};

interface QueueItem {
  id: string; fileName: string; supplier: string; status: QueueStatus; progress: number;
  blockReason: string | null; issues: number; lastActivity: string | null; nextAction: string; atStep?: number; live: boolean;
}

export function MobileKnowledgeWorkQueue({ ops, opsBusy, onRefresh, flow, onOpenProcessing, onOpenInbox }: {
  ops: OpsData | null; opsBusy: boolean; onRefresh: () => void;
  flow: AcceptanceFlowState; onOpenProcessing: (atStep?: number) => void; onOpenInbox: () => void;
}) {
  const [filter, setFilter] = useState<'all' | QueueStatus>('all');
  const [acqJobs, setAcqJobs] = useState<AcquisitionJobItem[] | null>(null);
  const loadAcqJobs = useMutation({
    mutationFn: async (): Promise<AcquisitionJobItem[]> => (ensureOk<{ jobs: AcquisitionJobItem[] }>(await daman().mobileKnowledgeListAcquisitionJobs({ limit: 30 }))).jobs,
    onSuccess: setAcqJobs,
  });

  const items = useMemo<QueueItem[]>(() => {
    const out: QueueItem[] = [];
    // the LIVE in-session file
    if (flow.intake || flow.preview) {
      const p = flow.preview;
      const issues = p ? p.diagnostics.rejectionDiagnostics.length + p.diagnostics.duplicateDiagnostics.length : 0;
      let status: QueueStatus = 'new'; let progress = 15; let blockReason: string | null = null; let nextAction = 'أكمل اختيار القالب والمعاينة'; let atStep = 1;
      if (p) {
        if (!p.diagnostics.reconciliation.holds) { status = 'needs_review'; progress = 70; blockReason = 'معادلة المطابقة غير متوازنة'; nextAction = 'افتح المشكلات'; atStep = 5; }
        else if (p.classification.unmappedColumns.length) { status = 'needs_mapping'; progress = 55; blockReason = `${p.classification.unmappedColumns.length} عمود بلا مطابقة`; nextAction = 'راجع المطابقة'; atStep = 3; }
        else if (p.diagnostics.rejectionDiagnostics.length) { status = 'needs_review'; progress = 75; blockReason = `${p.diagnostics.rejectionDiagnostics.length} صف مرفوض`; nextAction = 'افتح المشكلات'; atStep = 5; }
        else { status = 'ready'; progress = 90; nextAction = 'اعتمد الملف'; atStep = 6; }
      }
      out.push({
        id: 'live', live: true,
        fileName: flow.intake?.fileName ?? p?.provenance.fileName ?? '(ملف بلا اسم)',
        supplier: flow.suppliers.find((s) => s.id === flow.supplierId)?.supplierName ?? 'بدون مورد',
        status, progress, blockReason, issues, lastActivity: p?.createdAt ?? null, nextAction, atStep,
      });
    }
    // historical items from the audit trail (latest event per acceptance key)
    if (ops) {
      const stuckKeys = new Set(pendingLifecycle(ops).map((e) => e.acceptanceKey ?? e.id));
      const byKey = new Map<string, typeof ops.events[number]>();
      for (const e of ops.events) { const k = e.acceptanceKey ?? e.id; if (!byKey.has(k)) byKey.set(k, e); }
      for (const [k, e] of byKey) {
        if (!e.fileName) continue;
        const supplierName = ops.suppliers.find((s) => s.supplierId === e.supplierId)?.supplierName ?? 'غير محدد';
        const status: QueueStatus = e.event === 'approval_failed' ? 'failed' : stuckKeys.has(k) ? 'stuck' : e.event === 'approval_completed' ? 'done' : 'stuck';
        out.push({
          id: k, live: false, fileName: e.fileName, supplier: supplierName, status,
          progress: status === 'done' ? 100 : status === 'failed' ? 100 : 60,
          blockReason: status === 'stuck' ? 'كُتبت الحقائق أو بدأ الاعتماد دون إتمام السجل' : (e.error ?? null),
          issues: 0, lastActivity: e.at,
          nextAction: status === 'stuck' ? 'افحص المطابقة في السجل' : 'راجع التفاصيل في السجل',
        });
      }
    }
    return out;
  }, [flow, ops]);

  const filtered = filter === 'all' ? items : items.filter((i) => i.status === filter);
  const countOf = (s: QueueStatus) => items.filter((i) => i.status === s).length;

  return (
    <div className="space-y-4">
      <CanvasBlock
        title="قائمة العمل"
        hint="كل ملفات الموردين في مكان واحد: الجاري، المتوقف، الجاهز للقرار، والمكتمل."
        actions={
          <>
            <GhostButton label="صندوق القرارات" tone="cyan" onClick={onOpenInbox} />
            <GhostButton label={opsBusy ? 'جارٍ التحديث…' : 'تحديث'} onClick={onRefresh} disabled={opsBusy} />
          </>
        }
      >
        {/* status filter — light pills, counts inline */}
        <div data-section="queue-filters" className="mb-4 flex flex-wrap gap-1.5">
          <button type="button" onClick={() => setFilter('all')}
            className={`rounded-2xl px-4 py-2 text-sm font-bold ${filter === 'all' ? 'bg-cyan-950/70 text-cyan-100 ring-1 ring-cyan-700/60' : 'bg-slate-900/70 text-slate-400 hover:text-slate-200'}`}>
            الكل ({items.length})
          </button>
          {(Object.keys(STATUS_AR) as QueueStatus[]).map((s) => (
            <button key={s} type="button" onClick={() => setFilter(s)}
              className={`rounded-2xl px-4 py-2 text-sm font-bold ${filter === s ? 'bg-cyan-950/70 text-cyan-100 ring-1 ring-cyan-700/60' : 'bg-slate-900/70 text-slate-400 hover:text-slate-200'}`}>
              {STATUS_AR[s].label} ({countOf(s)})
            </button>
          ))}
        </div>

        {items.length === 0 ? (
          <CockpitEmpty
            title="قائمة العمل فارغة"
            hint="لا يوجد ملف جارٍ في هذه الجلسة، ولم يُحمَّل السجل بعد. ابدأ بمعالجة ملف جديد أو اضغط «تحديث» لعرض الملفات السابقة."
            action={<GhostButton label="بدء معالجة ملف" tone="cyan" onClick={() => onOpenProcessing(1)} />}
          />
        ) : filtered.length === 0 ? (
          <CockpitEmpty title="لا عناصر بهذه الحالة" hint="اختر حالة أخرى من الفلاتر أعلاه." />
        ) : (
          <div className="space-y-2">
            {filtered.map((i) => {
              const st = STATUS_AR[i.status];
              return (
                <ListRow key={i.id} active={i.live} onClick={i.live ? () => onOpenProcessing(i.atStep) : undefined}>
                  <StatePill label={st.label} tone={st.tone} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
                      <span className="text-base font-black text-slate-100" dir="ltr">{i.fileName}</span>
                      {i.live ? <span className="rounded-full bg-cyan-900/60 px-2 py-0.5 text-[11px] font-black text-cyan-200">الجلسة الحالية</span> : null}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-4 text-sm text-slate-400">
                      <span>المورد: {i.supplier}</span>
                      {i.blockReason ? <span className="text-rose-300">سبب التوقف: {i.blockReason}</span> : null}
                      {i.issues > 0 ? <span className="text-amber-300">{i.issues} مشكلة</span> : null}
                      {i.lastActivity ? <span>آخر نشاط: {formatDateTime(i.lastActivity)}</span> : null}
                    </div>
                  </div>
                  {/* progress — thin inline bar, not a card */}
                  <div className="hidden w-32 sm:block">
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                      <div className={`h-full rounded-full ${i.status === 'failed' || i.status === 'stuck' ? 'bg-rose-500' : i.progress >= 90 ? 'bg-emerald-500' : 'bg-cyan-500'}`} style={{ width: `${i.progress}%` }} />
                    </div>
                    <div className="mt-1 text-center text-[11px] text-slate-500">{i.progress}%</div>
                  </div>
                  <span className="text-sm font-bold text-cyan-300">{i.nextAction} ←</span>
                </ListRow>
              );
            })}
          </div>
        )}
      </CanvasBlock>

      {/* MKI-16A: acquisition jobs in the same central queue */}
      <CanvasBlock title="مهام اكتساب المعرفة" hint="مهام التقاط مستندات المصادر الموثوقة — تُدار من «الموردون والقوالب ← المصادر الموثوقة»." tone="cyan"
        actions={<GhostButton label={loadAcqJobs.isPending ? '…' : 'تحميل المهام'} onClick={() => loadAcqJobs.mutate()} disabled={loadAcqJobs.isPending} />}>
        {!acqJobs ? (
          <CockpitEmpty title="لم تُحمَّل مهام الاكتساب" hint="اضغط «تحميل المهام» — لا يتم أي تحميل تلقائي." />
        ) : acqJobs.length === 0 ? (
          <CockpitEmpty title="لا مهام اكتساب" hint="ابدأ من سجل المصادر الموثوقة بإنشاء مهمة والتقاط مستند." />
        ) : (
          <div className="space-y-1.5">
            {acqJobs.map((j) => {
              const st = JOB_STATUS_AR[j.status] ?? { label: j.status, tone: 'slate' as StateTone };
              return (
                <ListRow key={j.id}>
                  <StatePill label={st.label} tone={st.tone} />
                  <div className="min-w-0 flex-1">
                    {/* the target is a short LABEL — bounded, truncated, direction-aware; never a raw-content headline */}
                    <div className="max-w-[420px] truncate text-sm font-black text-slate-100" dir="auto" style={{ overflowWrap: 'anywhere' }} title={j.targetRef}>{j.targetRef}</div>
                    <div className="mt-0.5 text-xs text-slate-500">الوضع: {j.mode === 'manual_paste' ? 'لصق نصي' : j.mode === 'local_file' ? 'ملف محلي' : j.mode}{j.error ? <span className="text-rose-300"> · {j.error}</span> : null}</div>
                  </div>
                  <span className="text-xs text-slate-500">{formatDateTime(j.updatedAt)}</span>
                  {/* MKI-16B: next action per acquisition status (extraction runs from the document card) */}
                  <span className="text-xs font-bold text-cyan-300">
                    {j.status === 'captured' ? 'ابدأ الاستخراج من بطاقة المستند ←'
                      : j.status === 'extracting' ? 'جارٍ الاستخراج…'
                      : j.status === 'extracted' ? 'راجع الادعاءات ←'
                      : j.status === 'failed' ? 'افحص الخطأ في السجل ←' : ''}
                  </span>
                </ListRow>
              );
            })}
          </div>
        )}
      </CanvasBlock>
    </div>
  );
}

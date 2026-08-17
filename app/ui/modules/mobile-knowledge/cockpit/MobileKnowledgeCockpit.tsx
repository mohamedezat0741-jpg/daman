import { useMemo } from 'react';
import { formatDateTime } from '../../common/ModuleShell';
import type { AcceptanceFlowState } from '../workspace/acceptance-flow';
import {
  CanvasBlock, CockpitEmpty, CockpitError, CockpitLoading, eventBadge, GhostButton, InlineStat, ListRow,
  PrimaryButton, StatePill, type CockpitSpace, type OpsData,
} from './cockpit-shared';

// MKI-15X «مركز التشغيل»: answers immediately — what needs MY decision now, what is stuck, what is the biggest
// risk, what happened last, and what is the next step. Action-first: one primary CTA, an intervention list, a
// risk list, and the latest activity. No context-free KPI grids; numbers appear inline with their meaning.

export function MobileKnowledgeCockpit({ ops, opsError, opsBusy, onRefresh, flow, pendingDecisions, onOpenInbox, onNavigate, onOpenProcessing }: {
  ops: OpsData | null; opsError: string | null; opsBusy: boolean; onRefresh: () => void;
  flow: AcceptanceFlowState; pendingDecisions: number;
  onOpenInbox: () => void; onNavigate: (s: CockpitSpace) => void; onOpenProcessing: (atStep?: number) => void;
}) {
  const preview = flow.preview;
  const rec = preview?.diagnostics.reconciliation;

  // «يتطلب تدخلك» — concrete intervention items, most urgent first.
  const interventions = useMemo(() => {
    const items: Array<{ id: string; title: string; detail: string; tone: 'rose' | 'amber' | 'emerald' | 'violet'; action: string; go: () => void }> = [];
    if (preview) {
      if (rec && !rec.holds) items.push({ id: 'rec', title: 'معادلة المطابقة غير متوازنة', detail: `الملف «${preview.provenance.fileName ?? '—'}» محظور اعتماده حتى يُحل الخلل.`, tone: 'rose', action: 'افتح المشكلات', go: () => onOpenProcessing(5) });
      else items.push({ id: 'approve', title: 'ملف جاهز لقرار الاعتماد', detail: `«${preview.provenance.fileName ?? '—'}» — ${preview.expectedWriteCount} حقيقة جديدة بانتظار تأكيدك. تنتهي المعاينة ${preview.expiresAt.slice(11, 16)} UTC.`, tone: 'emerald', action: 'افتح الاعتماد', go: () => onOpenProcessing(6) });
      if (preview.classification.unmappedColumns.length) items.push({ id: 'unmapped', title: `${preview.classification.unmappedColumns.length} عمود بلا مطابقة في الملف الحالي`, detail: `أعمدة تحتاج قرار Mapping: ${preview.classification.unmappedColumns.slice(0, 3).join('، ')}${preview.classification.unmappedColumns.length > 3 ? '…' : ''}`, tone: 'amber', action: 'افتح المطابقة', go: () => onOpenProcessing(3) });
      if (preview.diagnostics.rejectionDiagnostics.length) items.push({ id: 'rejected', title: `${preview.diagnostics.rejectionDiagnostics.length} صف مرفوض يحتاج مراجعتك`, detail: 'راجع أسباب الرفض قبل الاعتماد — قد تكون موديلات أو علامات غير معروفة.', tone: 'violet', action: 'افتح المشكلات', go: () => onOpenProcessing(5) });
    }
    if (ops) {
      const stuck = pendingLifecycle(ops);
      if (stuck.length) items.push({ id: 'stuck', title: `${stuck.length} ملف بدأ اعتماده ولم يكتمل`, detail: `أحدثها «${stuck[0].fileName ?? '—'}» — يحتاج فحص مطابقة في السجل.`, tone: 'rose', action: 'افتح السجل', go: () => onNavigate('insight') });
      const weak = ops.suppliers.filter((s) => s.isActive && (s.recommendedAction === 'unsafe_rejected' || s.recommendedAction === 'conflict_review_required'));
      if (weak.length) items.push({ id: 'weak', title: `${weak.length} مورد بجودة ضعيفة أو تعارضات`, detail: weak.slice(0, 3).map((s) => s.supplierName).join('، '), tone: 'amber', action: 'افتح الموردين', go: () => onNavigate('partners') });
    }
    return items;
  }, [preview, rec, ops, onNavigate, onOpenProcessing]);

  const latest = ops?.events.slice(0, 6) ?? [];
  const lastCompleted = ops?.events.find((e) => e.event === 'approval_completed');

  return (
    <div className="space-y-4">
      {/* «ما الخطوة التالية؟» — one wide answer strip, not a KPI grid */}
      <CanvasBlock>
        <div className="flex flex-wrap items-center justify-between gap-6">
          <div className="min-w-0 flex-1">
            <div className="text-sm font-bold text-slate-400">الخطوة التالية</div>
            <div className="mt-1 text-2xl font-black leading-9 text-slate-50">
              {preview
                ? (rec && !rec.holds ? 'حل خلل المطابقة في الملف الحالي قبل أي اعتماد' : 'ملف جاهز — راجع المشكلات ثم اعتمد')
                : pendingDecisions > 0 ? 'افتح صندوق القرارات — لديك قرارات معلقة' : 'ابدأ بمعالجة ملف مورد جديد'}
            </div>
            <div className="mt-1.5 text-sm leading-6 text-slate-400">
              {lastCompleted
                ? <>آخر عملية ناجحة: <span className="font-bold text-slate-200" dir="ltr">{lastCompleted.fileName ?? '—'}</span> · {formatDateTime(lastCompleted.at)} · {lastCompleted.inserted ?? 0} حقيقة</>
                : 'لا عمليات ناجحة مسجلة بعد — اضغط «تحديث البيانات» في الشريط العلوي لعرض السجل.'}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <PrimaryButton label="بدء معالجة ملف" onClick={() => onOpenProcessing(1)} />
            <GhostButton label="فتح قائمة العمل" onClick={() => onNavigate('queue')} />
          </div>
        </div>
        {/* inline pulse — numbers WITH meaning, inline, no card grid */}
        <div className="mt-6 flex flex-wrap items-end gap-x-10 gap-y-4 border-t border-slate-800/60 pt-5">
          <InlineStat value={pendingDecisions} label="قرار معلق بانتظارك" tone={pendingDecisions ? 'amber' : 'emerald'} />
          <InlineStat value={ops ? pendingLifecycle(ops).length : '—'} label="ملف متوقف (بدأ ولم يكتمل)" tone={ops && pendingLifecycle(ops).length ? 'rose' : 'slate'} />
          <InlineStat value={preview ? 1 : 0} label="ملف جاهز للاعتماد الآن" tone={preview ? 'emerald' : 'slate'} />
          <InlineStat value={ops ? ops.suppliers.filter((s) => s.isActive && ((s.unknownColumns ?? 0) > 0 || s.conflictCount > 0)).length : '—'} label="مورد بجودة ضعيفة" tone="amber" />
          {/* MKI-16B: extraction pulse (read-only aggregate; Ollama status lives in the command bar) */}
          <InlineStat value={ops?.extraction ? ops.extraction.pending : '—'} label="ادعاء مستخرج بانتظار المراجعة" tone={ops?.extraction?.pending ? 'violet' : 'slate'} />
          <InlineStat value={ops?.extraction ? ops.extraction.technicalRejected : '—'} label="ادعاء مرفوض تقنيًا" tone={ops?.extraction?.technicalRejected ? 'rose' : 'slate'} />
          <InlineStat value={ops?.extraction ? ops.extraction.failedRuns : '—'} label="عملية استخراج فاشلة" tone={ops?.extraction?.failedRuns ? 'rose' : 'slate'} />
          <button type="button" onClick={onOpenInbox} className="ms-auto rounded-2xl bg-slate-900/80 px-5 py-2.5 text-sm font-bold text-cyan-200 hover:bg-slate-800">فتح صندوق القرارات ←</button>
        </div>
      </CanvasBlock>

      {opsError ? <CockpitError message={opsError} /> : null}
      {opsBusy && !ops ? <CockpitLoading label="جارٍ تجميع صورة التشغيل…" /> : null}
      {!ops && !opsBusy && !opsError ? (
        <CockpitEmpty title="صورة التشغيل غير محمّلة" hint="لا يتم تحميل أي بيانات تلقائيًا — اضغط «تحديث البيانات» في الشريط العلوي لعرض الملفات المتوقفة والمخاطر وآخر النشاط."
          action={<GhostButton label="تحديث البيانات" tone="cyan" onClick={onRefresh} />} />
      ) : null}

      {ops ? (
        <div className="grid gap-4 xl:grid-cols-5">
          {/* يتطلب تدخلك */}
          <div className="xl:col-span-3">
            <CanvasBlock title="يتطلب تدخلك" hint="أهم ما يحتاج قرارًا أو إصلاحًا الآن — الأخطر أولًا." tone="rose">
              {interventions.length === 0 ? (
                <CockpitEmpty title="لا شيء يحتاج تدخلك الآن" hint="كل الملفات والموردين ضمن الحدود الآمنة. يمكنك بدء معالجة ملف جديد." />
              ) : (
                <div className="space-y-2">
                  {interventions.map((i) => (
                    <ListRow key={i.id} onClick={i.go}>
                      <StatePill label={i.tone === 'rose' ? 'عاجل' : i.tone === 'amber' ? 'مهم' : i.tone === 'emerald' ? 'جاهز' : 'مراجعة'} tone={i.tone} />
                      <div className="min-w-0 flex-1">
                        <div className="text-base font-black text-slate-100">{i.title}</div>
                        <div className="mt-0.5 truncate text-sm text-slate-400">{i.detail}</div>
                      </div>
                      <span className="text-sm font-bold text-cyan-300">{i.action} ←</span>
                    </ListRow>
                  ))}
                </div>
              )}
            </CanvasBlock>
          </div>

          {/* آخر النشاط + أهم المخاطر */}
          <div className="space-y-4 xl:col-span-2">
            <CanvasBlock title="آخر النشاط" tone="cyan">
              {latest.length === 0 ? (
                <CockpitEmpty title="لا نشاط مسجلًا بعد" />
              ) : (
                <div className="space-y-1.5">
                  {latest.map((e) => {
                    const b = eventBadge(e.event);
                    return (
                      <ListRow key={e.id}>
                        <StatePill label={b.label} tone={b.tone} />
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm font-bold text-slate-200" dir="ltr">{e.fileName ?? '(بدون اسم)'}</div>
                          <div className="text-xs text-slate-500">{formatDateTime(e.at)}</div>
                        </div>
                      </ListRow>
                    );
                  })}
                </div>
              )}
            </CanvasBlock>

            <CanvasBlock title="أهم المخاطر" tone="amber">
              <RiskList ops={ops} onNavigate={onNavigate} />
            </CanvasBlock>
          </div>
        </div>
      ) : null}
    </div>
  );
}

// files whose lifecycle started but never completed (needs reconciliation attention)
export function pendingLifecycle(ops: OpsData) {
  const completed = new Set(ops.events.filter((e) => e.event === 'approval_completed').map((e) => e.acceptanceKey ?? ''));
  const seen = new Set<string>();
  return ops.events.filter((e) => {
    if (e.event !== 'approval_started' && e.event !== 'facts_committed') return false;
    const k = e.acceptanceKey ?? e.id;
    if (completed.has(k) || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

function RiskList({ ops, onNavigate }: { ops: OpsData; onNavigate: (s: CockpitSpace) => void }) {
  const risks: Array<{ id: string; label: string; tone: 'rose' | 'amber' | 'violet' }> = [];
  const conflicts = ops.suppliers.filter((s) => s.isActive && s.conflictCount > 0);
  if (conflicts.length) risks.push({ id: 'c', label: `تعارض قيم بين ${conflicts.length} مورد — قد يُدخل حقائق متضاربة`, tone: 'rose' });
  const failed = ops.events.filter((e) => e.event === 'approval_failed');
  if (failed.length) risks.push({ id: 'f', label: `${failed.length} محاولة اعتماد فاشلة في السجل الأخير`, tone: 'rose' });
  const unknown = ops.suppliers.filter((s) => s.isActive && (s.unknownColumns ?? 0) > 0);
  if (unknown.length) risks.push({ id: 'u', label: `${unknown.length} مورد بأعمدة بلا مطابقة — بياناتهم تُهدر عند الاستيراد`, tone: 'amber' });
  const stale = ops.suppliers.filter((s) => s.isActive && s.activeTemplateCount === 0);
  if (stale.length) risks.push({ id: 's', label: `${stale.length} مورد نشط بلا قالب — لا يمكن استقبال ملفاته`, tone: 'violet' });
  if (!risks.length) return <CockpitEmpty title="لا مخاطر مفتوحة" hint="آخر تحليل لا يظهر تعارضات أو إخفاقات أو فجوات قوالب." />;
  return (
    <div className="space-y-1.5">
      {risks.slice(0, 5).map((r) => (
        <ListRow key={r.id} onClick={() => onNavigate(r.id === 'f' ? 'insight' : 'partners')}>
          <StatePill label={r.tone === 'rose' ? 'خطر' : 'تنبيه'} tone={r.tone} />
          <span className="min-w-0 flex-1 text-sm leading-6 text-slate-200">{r.label}</span>
          <span className="text-xs font-bold text-cyan-300">فحص ←</span>
        </ListRow>
      ))}
    </div>
  );
}

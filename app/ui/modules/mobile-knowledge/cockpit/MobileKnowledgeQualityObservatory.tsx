import { useMemo, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { formatDateTime } from '../../common/ModuleShell';
import { SupplierQualityDashboard } from '../components/SupplierQualityDashboard';
import { SupplierAcceptanceAuditPanel } from '../components/SupplierAcceptanceAuditPanel';
import { DetailsDrawer, ProgressBar } from '../workspace/workspace-shared';
import type { AcceptanceFlowState } from '../workspace/acceptance-flow';
import {
  CanvasBlock, CockpitEmpty, daman, ensureOk, eventBadge, GhostButton, InlineStat, ListRow, StatePill, type OpsData, type OpsEvent,
} from './cockpit-shared';

// MKI-16A: the independent knowledge-platform audit trail (mk_knowledge_audit_events) is browsable here too.
interface PlatformAuditEvent { id: string; entityKind: string; entityId: string | null; eventType: string; actorId: string | null; detailsJson: string | null; correlationId: string | null; createdAt: string }
const PLATFORM_KIND_AR: Record<string, string> = {
  trusted_source: 'مصدر', acquisition_job: 'مهمة اكتساب', raw_document: 'مستند خام', claim: 'ادعاء', conflict: 'تعارض', provenance: 'نسب', platform: 'المنصة',
};

// MKI-15X «الجودة والسجل»: a real analysis surface. Quality: rejection causes (from the live preview), the most
// problematic suppliers, the most failing fields, duplicate volume, open risks and an honest success trend from
// the audit trail (no external chart library — inline numbers + progress bars). History: a filtered timeline with
// full event details in a drawer; the SHA-based lookup stays a collapsed secondary tool.

const REASON_LABEL: Record<string, string> = {
  brand_not_found: 'علامة تجارية غير معروفة',
  model_not_found: 'موديل غير معروف',
  ambiguous_model: 'موديل غير محدد (تطابق متعدد)',
  unsupported_accessory_type: 'نوع ملحق غير مدعوم',
  invalid_required_field: 'حقل مطلوب ناقص',
};

export function MobileKnowledgeQualityObservatory({ ops, opsBusy, onRefresh, flow }: {
  ops: OpsData | null; opsBusy: boolean; onRefresh: () => void; flow: AcceptanceFlowState;
}) {
  const [segment, setSegment] = useState<'quality' | 'history'>('quality');
  const [selectedEvent, setSelectedEvent] = useState<OpsEvent | null>(null);
  const [eventFilter, setEventFilter] = useState('');
  const [historySource, setHistorySource] = useState<'acceptance' | 'platform'>('acceptance');
  const [platformEvents, setPlatformEvents] = useState<PlatformAuditEvent[] | null>(null);
  const loadPlatformEvents = useMutation({
    mutationFn: async (): Promise<PlatformAuditEvent[]> => (ensureOk<{ events: PlatformAuditEvent[] }>(await daman().mobileKnowledgeListKnowledgeAuditEvents({ limit: 100 }))).events,
    onSuccess: setPlatformEvents,
  });
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [shaOpen, setShaOpen] = useState(false);

  const preview = flow.preview;
  // rejection causes from the LIVE preview (row-level truth), most frequent first
  const rejectionCauses = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of preview?.diagnostics.rejectionDiagnostics ?? []) m.set(r.rejectionCode, (m.get(r.rejectionCode) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [preview]);

  const active = (ops?.suppliers ?? []).filter((s) => s.isActive);
  const worstSuppliers = [...active].map((s) => ({ s, score: (s.unknownColumns ?? 0) * 2 + s.conflictCount * 3 + (s.duplicateSkippedCount ?? 0) }))
    .filter((x) => x.score > 0).sort((a, b) => b.score - a.score).slice(0, 5);
  const duplicates = active.reduce((n, s) => n + (s.duplicateSkippedCount ?? 0), 0);

  // honest global trend from audit runs: newer half vs older half success ratio
  const trend = useMemo(() => {
    const runs = (ops?.events ?? []).filter((e) => e.event === 'approval_completed' || e.event === 'approval_failed');
    if (runs.length < 4) return null;
    const half = Math.floor(runs.length / 2);
    const ok = (arr: typeof runs) => arr.filter((e) => e.event === 'approval_completed').length / arr.length;
    const newer = ok(runs.slice(0, half)); const older = ok(runs.slice(half));
    return { newer: Math.round(newer * 100), older: Math.round(older * 100), dir: newer > older ? 'تحسّن' : newer < older ? 'تراجع' : 'مستقر' };
  }, [ops]);

  const events = useMemo(() => (ops?.events ?? []).filter((e) => !eventFilter || e.event === eventFilter), [ops, eventFilter]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div data-section="insight-segment" className="inline-flex rounded-2xl bg-slate-950/70 p-1 ring-1 ring-slate-800">
          <button type="button" onClick={() => setSegment('quality')}
            className={`rounded-xl px-5 py-2 text-sm font-black ${segment === 'quality' ? 'bg-amber-950/80 text-amber-100' : 'text-slate-400 hover:text-slate-200'}`}>مرصد الجودة</button>
          <button type="button" onClick={() => setSegment('history')}
            className={`rounded-xl px-5 py-2 text-sm font-black ${segment === 'history' ? 'bg-amber-950/80 text-amber-100' : 'text-slate-400 hover:text-slate-200'}`}>سجل العمليات</button>
        </div>
        <GhostButton label={opsBusy ? 'جارٍ التحديث…' : 'تحديث'} onClick={onRefresh} disabled={opsBusy} />
      </div>

      {segment === 'quality' ? (
        !ops ? <CockpitEmpty title="بيانات الجودة غير محمّلة" hint="اضغط «تحديث البيانات» في الشريط العلوي أولًا." /> : (
          <div className="space-y-4">
            <CanvasBlock title="نبض الجودة" tone="amber">
              <div className="flex flex-wrap items-end gap-x-10 gap-y-4">
                <InlineStat value={active.filter((s) => (s.unknownColumns ?? 0) > 0 || s.conflictCount > 0).length} label="مورد بمشاكل مفتوحة" tone="rose" />
                <InlineStat value={duplicates} label="صف مكرر متخطى (آخر تحليل)" tone="amber" />
                <InlineStat value={(ops.events ?? []).filter((e) => e.event === 'approval_failed').length} label="محاولة اعتماد فاشلة" tone="rose" />
                <InlineStat value={trend ? `${trend.dir} (${trend.older}% ← ${trend.newer}%)` : 'بيانات غير كافية'} label="اتجاه نجاح الاعتماد بمرور الوقت" tone={trend?.dir === 'تحسّن' ? 'emerald' : trend?.dir === 'تراجع' ? 'rose' : 'slate'} />
              </div>
            </CanvasBlock>

            <div className="grid gap-4 xl:grid-cols-2">
              <CanvasBlock title="أسباب الرفض" hint={preview ? `من الملف الحي «${preview.provenance.fileName ?? ''}»` : 'تظهر من آخر معاينة حية — لا معاينة الآن'} tone="rose">
                {rejectionCauses.length === 0 ? (
                  <CockpitEmpty title={preview ? 'لا رفض في الملف الحالي' : 'لا معاينة حية'} hint={preview ? undefined : 'شغّل معاينة ملف من مساحة المعالجة لعرض أسباب الرفض صفًا صفًا.'} />
                ) : (
                  <div className="space-y-3">
                    {rejectionCauses.map(([code, n]) => {
                      const total = preview!.diagnostics.rejectionDiagnostics.length;
                      return (
                        <div key={code}>
                          <div className="mb-1 flex justify-between text-sm">
                            <span className="font-bold text-slate-200">{REASON_LABEL[code] ?? code}</span>
                            <span className="text-slate-400">{n} صف · {Math.round((n / total) * 100)}%</span>
                          </div>
                          <ProgressBar value={(n / total) * 100} tone="rose" />
                        </div>
                      );
                    })}
                  </div>
                )}
              </CanvasBlock>

              <CanvasBlock title="أكثر الموردين تسببًا في المشاكل" tone="amber">
                {worstSuppliers.length === 0 ? <CockpitEmpty title="لا موردين بمشاكل" /> : (
                  <div className="space-y-1.5">
                    {worstSuppliers.map(({ s }) => (
                      <ListRow key={s.supplierId}>
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-black text-slate-100">{s.supplierName}</div>
                          <div className="mt-0.5 text-xs text-slate-400">{s.unknownColumns ?? 0} عمود غير معروف · {s.conflictCount} تعارض · {s.duplicateSkippedCount ?? 0} تكرار</div>
                        </div>
                        <StatePill label={s.conflictCount > 0 ? 'خطر' : 'تنبيه'} tone={s.conflictCount > 0 ? 'rose' : 'amber'} />
                      </ListRow>
                    ))}
                  </div>
                )}
              </CanvasBlock>
            </div>

            <CanvasBlock title="المخاطر المفتوحة وادعاءات التوافق" tone="violet">
              <ul className="space-y-2 text-sm leading-7 text-slate-300">
                <li>• ادعاءات التوافق في ملفات الموردين تبقى استشارية (needs_review) — الاعتماد النهائي حصريًا في استوديو التوافق.</li>
                <li>• الحقول الأكثر فشلًا تظهر أعلاه من الملف الحي؛ تفاصيل كل صف في مساحة المعالجة ← المشكلات.</li>
                {active.filter((s) => s.activeTemplateCount === 0).length ? <li className="text-amber-200">• {active.filter((s) => s.activeTemplateCount === 0).length} مورد نشط بلا قالب — لا يمكن استقبال ملفاته.</li> : null}
              </ul>
              <div className="mt-4 border-t border-slate-800/60 pt-3">
                <button type="button" onClick={() => setAdvancedOpen((v) => !v)} className="text-sm font-bold text-slate-400 hover:text-slate-200">
                  {advancedOpen ? '▲ إخفاء أدوات تحليل العينات الحية' : '▼ أدوات تحليل العينات الحية (متقدم)'}
                </button>
                {advancedOpen ? <div className="mt-3"><SupplierQualityDashboard /></div> : null}
              </div>
            </CanvasBlock>
          </div>
        )
      ) : (
        <div className="space-y-4">
          <CanvasBlock title="سجل العمليات" hint="الأحدث أولًا — اضغط أي حدث للتفاصيل الكاملة."
            actions={
              <>
                <div data-section="history-source" className="inline-flex rounded-2xl bg-slate-950/70 p-1 ring-1 ring-slate-800">
                  <button type="button" onClick={() => setHistorySource('acceptance')} className={`rounded-xl px-3 py-1.5 text-xs font-black ${historySource === 'acceptance' ? 'bg-slate-800 text-slate-100' : 'text-slate-500'}`}>قبول الموردين</button>
                  <button type="button" onClick={() => setHistorySource('platform')} className={`rounded-xl px-3 py-1.5 text-xs font-black ${historySource === 'platform' ? 'bg-slate-800 text-slate-100' : 'text-slate-500'}`}>منصة المعرفة</button>
                </div>
                {historySource === 'platform' ? (
                  <GhostButton label={loadPlatformEvents.isPending ? '…' : 'تحميل سجل المنصة'} onClick={() => loadPlatformEvents.mutate()} disabled={loadPlatformEvents.isPending} />
                ) : (
                  <select value={eventFilter} onChange={(e) => setEventFilter(e.target.value)} className="rounded-2xl bg-slate-950/80 px-4 py-2.5 text-sm text-slate-200 ring-1 ring-slate-700">
                    <option value="">كل الأحداث</option>
                    <option value="approval_started">بدأ الاعتماد</option>
                    <option value="facts_committed">كُتبت الحقائق</option>
                    <option value="approval_completed">اعتماد مكتمل</option>
                    <option value="approval_failed">فشل الاعتماد</option>
                  </select>
                )}
              </>
            }>
            {historySource === 'platform' ? (
              !platformEvents ? (
                <CockpitEmpty title="سجل المنصة غير محمّل" hint="اضغط «تحميل سجل المنصة» — أحداث المصادر والمهام والمستندات (append-only)." />
              ) : platformEvents.length === 0 ? (
                <CockpitEmpty title="لا أحداث منصة بعد" hint="ابدأ بإنشاء مصدر موثوق أو مهمة اكتساب." />
              ) : (
                <div className="space-y-1.5">
                  {platformEvents.map((e) => (
                    <ListRow key={e.id}>
                      <StatePill label={PLATFORM_KIND_AR[e.entityKind] ?? e.entityKind} tone="cyan" />
                      <span className="font-mono text-xs font-bold text-slate-200" dir="ltr">{e.eventType}</span>
                      <span className="min-w-0 flex-1 truncate text-xs text-slate-500" dir="ltr">{e.entityId ? `${e.entityId.slice(0, 8)}…` : ''}{e.correlationId ? ` · corr:${e.correlationId.slice(0, 8)}…` : ''}</span>
                      <span className="text-xs text-slate-500">{formatDateTime(e.createdAt)} · <span dir="ltr">{e.actorId ?? '—'}</span></span>
                    </ListRow>
                  ))}
                </div>
              )
            ) : !ops ? <CockpitEmpty title="السجل غير محمّل" hint="اضغط «تحديث البيانات» في الشريط العلوي أولًا." /> : events.length === 0 ? (
              <CockpitEmpty title="لا أحداث مطابقة" hint="غيّر الفلتر أو حدّث البيانات." />
            ) : (
              <div className="space-y-1.5">
                {events.map((e) => {
                  const b = eventBadge(e.event);
                  return (
                    <ListRow key={e.id} onClick={() => setSelectedEvent(e)}>
                      <StatePill label={b.label} tone={b.tone} />
                      <span className="min-w-0 flex-1 truncate text-sm font-bold text-slate-200" dir="ltr">{e.fileName ?? '(بدون اسم)'}</span>
                      <span className="text-xs text-slate-500">{formatDateTime(e.at)}</span>
                      <span className="text-xs text-slate-500">المستخدم: <span dir="ltr">{e.actorId ?? '—'}</span></span>
                      {e.inserted != null ? <span className="text-xs font-bold text-emerald-300">{e.inserted} حقيقة</span> : null}
                    </ListRow>
                  );
                })}
              </div>
            )}
            <div className="mt-4 border-t border-slate-800/60 pt-3">
              <button type="button" onClick={() => setShaOpen((v) => !v)} className="text-sm font-bold text-slate-400 hover:text-slate-200">
                {shaOpen ? '▲ إخفاء البحث المتقدم بالمفاتيح' : '▼ بحث متقدم بمفاتيح الملف (SHA / إصدار القالب) — خيار ثانوي'}
              </button>
              {shaOpen ? <div className="mt-3"><SupplierAcceptanceAuditPanel /></div> : null}
            </div>
          </CanvasBlock>
        </div>
      )}

      <DetailsDrawer open={selectedEvent != null} title="تفاصيل الحدث" onClose={() => setSelectedEvent(null)}>
        {selectedEvent ? (
          <div className="space-y-3 text-sm">
            {([
              ['الحدث', eventBadge(selectedEvent.event).label, false],
              ['الوقت', formatDateTime(selectedEvent.at), false],
              ['المستخدم (actor)', selectedEvent.actorId ?? '—', true],
              ['اسم الملف', selectedEvent.fileName ?? '—', true],
              ['بصمة الملف SHA-256', selectedEvent.fileSha256 ?? '—', true],
              ['القالب', selectedEvent.templateId ?? '—', true],
              ['إصدار القالب', selectedEvent.templateVersion ?? '—', true],
              ['المورد', selectedEvent.supplierId ?? 'افتراضي', true],
              ['حقائق متوقعة', selectedEvent.acceptedRowCount == null ? '—' : String(selectedEvent.acceptedRowCount), false],
              ['حقائق مكتوبة', selectedEvent.inserted == null ? '—' : String(selectedEvent.inserted), false],
              ['متخطاة', selectedEvent.skipped == null ? '—' : String(selectedEvent.skipped), false],
              ['مفتاح القبول', selectedEvent.acceptanceKey ?? '—', true],
              ['الخطأ', selectedEvent.error ?? '—', true],
            ] as const).map(([label, value, ltr]) => (
              <div key={label} className="border-b border-slate-800/70 pb-2 last:border-b-0">
                <div className="text-[11px] text-slate-500">{label}</div>
                <div className="mt-0.5 break-all text-slate-200" dir={ltr ? 'ltr' : 'auto'}>{value}</div>
              </div>
            ))}
          </div>
        ) : null}
      </DetailsDrawer>
    </div>
  );
}

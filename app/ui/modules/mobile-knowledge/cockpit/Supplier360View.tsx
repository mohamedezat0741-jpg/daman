import { useMemo, useState } from 'react';
import { formatDateTime } from '../../common/ModuleShell';
import { SupplierOnboardingWizard } from '../components/SupplierOnboardingWizard';
import { CanvasBlock, CockpitEmpty, eventBadge, GhostButton, InlineStat, ListRow, StatePill, type OpsData, type OpsSupplier } from './cockpit-shared';

// MKI-15X «Supplier 360»: a real supplier profile — data health, acceptance/rejection ratio, template stability,
// top failure causes, latest files, trend and recommendations — with clear drill-down. Derived ONLY from the
// read-only ops snapshot (quality dashboard + audit trail). Numbers appear WITH meaning, not as bare card grids.

const ACTION_AR: Record<string, { label: string; tone: 'emerald' | 'cyan' | 'amber' | 'rose' | 'slate' }> = {
  ready_for_real_files_with_review: { label: 'جاهز لملفات حقيقية (بمراجعة)', tone: 'emerald' },
  ready_for_review: { label: 'جاهز للمراجعة', tone: 'cyan' },
  needs_mapping_improvement: { label: 'يحتاج تحسين مطابقة', tone: 'amber' },
  conflict_review_required: { label: 'تعارضات تحتاج مراجعة', tone: 'rose' },
  unsafe_rejected: { label: 'غير آمن — أوقف ملفاته', tone: 'rose' },
  inactive: { label: 'غير نشط', tone: 'slate' },
};

export function Supplier360View({ ops, onOpenTemplates, onOpenProcessing }: {
  ops: OpsData | null;
  onOpenTemplates: (supplierId: string) => void;
  onOpenProcessing: () => void;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [wizardOpen, setWizardOpen] = useState(false);
  const selected: OpsSupplier | null = ops?.suppliers.find((s) => s.supplierId === selectedId) ?? null;

  const supplierEvents = useMemo(() => (ops && selected ? ops.events.filter((e) => e.supplierId === selected.supplierId) : []), [ops, selected]);
  const completed = supplierEvents.filter((e) => e.event === 'approval_completed').length;
  const failed = supplierEvents.filter((e) => e.event === 'approval_failed').length;
  const totalRuns = completed + failed;
  const acceptRatio = totalRuns ? Math.round((completed / totalRuns) * 100) : null;
  // simple honest trend: compare success ratio of the newer half vs the older half of this supplier's runs
  const trend = useMemo(() => {
    const runs = supplierEvents.filter((e) => e.event === 'approval_completed' || e.event === 'approval_failed');
    if (runs.length < 4) return null;
    const half = Math.floor(runs.length / 2);
    const ok = (arr: typeof runs) => arr.filter((e) => e.event === 'approval_completed').length / arr.length;
    const newer = ok(runs.slice(0, half)); const older = ok(runs.slice(half));
    return newer > older ? 'تحسّن' : newer < older ? 'تراجع' : 'مستقر';
  }, [supplierEvents]);

  if (!ops) return <CockpitEmpty title="بيانات الموردين غير محمّلة" hint="اضغط «تحديث البيانات» في الشريط العلوي أولًا." />;

  return (
    <div className="space-y-4">
      {!selected ? (
        <CanvasBlock title="الموردون" hint="اختر موردًا لعرض ملفه الكامل (Supplier 360)."
          actions={<GhostButton label={wizardOpen ? 'إخفاء أدوات الإنشاء' : 'إضافة مورد / قالب'} onClick={() => setWizardOpen((v) => !v)} />}>
          {wizardOpen ? <div className="mb-4"><SupplierOnboardingWizard /></div> : null}
          {ops.suppliers.length === 0 ? (
            <CockpitEmpty title="لا موردون مسجلون" hint="أنشئ موردًا وقالبًا من «إضافة مورد / قالب» أعلاه." />
          ) : (
            <div className="space-y-1.5">
              {ops.suppliers.map((s) => {
                const a = ACTION_AR[s.recommendedAction] ?? { label: s.recommendedAction, tone: 'slate' as const };
                return (
                  <ListRow key={s.supplierId} onClick={() => setSelectedId(s.supplierId)}>
                    <StatePill label={s.isActive ? 'نشط' : 'موقوف'} tone={s.isActive ? 'emerald' : 'slate'} />
                    <div className="min-w-0 flex-1">
                      <div className="text-base font-black text-slate-100">{s.supplierName}</div>
                      <div className="mt-0.5 text-sm text-slate-400">{s.activeTemplateCount} قالب نشط · آخر استخدام: {s.lastUsedAt ? formatDateTime(s.lastUsedAt) : '—'}</div>
                    </div>
                    <StatePill label={a.label} tone={a.tone} />
                    <span className="text-sm font-bold text-cyan-300">الملف الكامل ←</span>
                  </ListRow>
                );
              })}
            </div>
          )}
        </CanvasBlock>
      ) : (
        <>
          <CanvasBlock
            title={selected.supplierName}
            hint={`نوع المصدر: ${selected.sourceKind} · الكود: ${selected.supplierCode ?? '—'}`}
            tone={selected.isActive ? 'emerald' : 'slate'}
            actions={
              <>
                <GhostButton label="→ كل الموردين" onClick={() => setSelectedId(null)} />
                <GhostButton label="قوالبه في الاستوديو" tone="cyan" onClick={() => onOpenTemplates(selected.supplierId)} />
                <GhostButton label="استيراد ملف له" tone="cyan" onClick={onOpenProcessing} />
              </>
            }
          >
            {/* صحة البيانات ونِسَب القبول — inline strong numbers */}
            <div className="flex flex-wrap items-end gap-x-10 gap-y-4">
              <InlineStat value={selected.safetyScore != null ? `${selected.safetyScore}%` : '—'} label="صحة البيانات (درجة الأمان)" tone={selected.safetyScore != null && selected.safetyScore >= 85 ? 'emerald' : 'amber'} />
              <InlineStat value={selected.mappingCoveragePercent != null ? `${selected.mappingCoveragePercent}%` : '—'} label="تغطية المطابقة" tone={selected.mappingCoveragePercent != null && selected.mappingCoveragePercent >= 85 ? 'emerald' : 'amber'} />
              <InlineStat value={acceptRatio != null ? `${acceptRatio}%` : '—'} label={`نسبة نجاح الاعتماد (${totalRuns} عملية)`} tone={acceptRatio == null ? 'slate' : acceptRatio >= 80 ? 'emerald' : 'rose'} />
              <InlineStat value={acceptRatio != null ? `${100 - acceptRatio}%` : '—'} label="نسبة الفشل/الرفض" tone={acceptRatio != null && acceptRatio < 80 ? 'rose' : 'slate'} />
              <InlineStat value={`${selected.activeTemplateCount}/${selected.activeTemplateCount + selected.inactiveTemplateCount}`} label="استقرار القوالب (نشط/الكل)" tone={selected.activeTemplateCount ? 'cyan' : 'rose'} />
              <InlineStat value={trend ?? 'بيانات غير كافية'} label="الاتجاه" tone={trend === 'تحسّن' ? 'emerald' : trend === 'تراجع' ? 'rose' : 'slate'} />
            </div>

            {/* أكثر الأخطاء + التوصية */}
            <div className="mt-6 grid gap-4 border-t border-slate-800/60 pt-5 lg:grid-cols-2">
              <div>
                <h4 className="text-sm font-black text-slate-300">أكثر المشاكل المفتوحة</h4>
                <ul className="mt-2 space-y-1.5 text-sm leading-6">
                  {(selected.unknownColumns ?? 0) > 0 ? <li className="text-amber-200">• {selected.unknownColumns} عمود بلا مطابقة — بياناته تُهمل عند الاستيراد</li> : null}
                  {selected.conflictCount > 0 ? <li className="text-rose-200">• {selected.conflictCount} تعارض قيم مع موردين آخرين</li> : null}
                  {(selected.duplicateSkippedCount ?? 0) > 0 ? <li className="text-slate-300">• {selected.duplicateSkippedCount} صف مكرر متخطى في آخر تحليل</li> : null}
                  {failed > 0 ? <li className="text-rose-200">• {failed} محاولة اعتماد فاشلة في السجل</li> : null}
                  {(selected.unknownColumns ?? 0) === 0 && selected.conflictCount === 0 && failed === 0 ? <li className="text-emerald-300">لا مشاكل مفتوحة لهذا المورد.</li> : null}
                </ul>
              </div>
              <div>
                <h4 className="text-sm font-black text-slate-300">التوصية</h4>
                <div className="mt-2"><StatePill label={(ACTION_AR[selected.recommendedAction] ?? { label: selected.recommendedAction, tone: 'slate' as const }).label} tone={(ACTION_AR[selected.recommendedAction] ?? { tone: 'slate' as const, label: '' }).tone} /></div>
                <p className="mt-2 text-sm leading-7 text-slate-400">
                  {selected.recommendedAction === 'unsafe_rejected' ? 'أوقف استقبال ملفات هذا المورد حتى إصلاح القالب ومراجعة الجودة.'
                    : selected.recommendedAction === 'conflict_review_required' ? 'راجع التعارضات في «الجودة والسجل» قبل قبول ملف جديد.'
                    : selected.recommendedAction === 'needs_mapping_improvement' ? 'حسّن قالب المطابقة من الاستوديو ثم أعد تحليل عينة.'
                    : 'يمكن متابعة استقبال ملفاته مع المراجعة البشرية المعتادة قبل كل اعتماد.'}
                </p>
              </div>
            </div>
          </CanvasBlock>

          <CanvasBlock title="آخر ملفات هذا المورد" tone="cyan">
            {supplierEvents.length === 0 ? (
              <CockpitEmpty title="لا ملفات مسجلة لهذا المورد" hint="تظهر الملفات هنا بعد أول عملية اعتماد." />
            ) : (
              <div className="space-y-1.5">
                {supplierEvents.slice(0, 8).map((e) => {
                  const b = eventBadge(e.event);
                  return (
                    <ListRow key={e.id}>
                      <StatePill label={b.label} tone={b.tone} />
                      <span className="min-w-0 flex-1 truncate text-sm font-bold text-slate-200" dir="ltr">{e.fileName ?? '(بدون اسم)'}</span>
                      <span className="text-xs text-slate-500">{formatDateTime(e.at)}</span>
                      {e.inserted != null ? <span className="text-xs font-bold text-emerald-300">{e.inserted} حقيقة</span> : null}
                    </ListRow>
                  );
                })}
              </div>
            )}
          </CanvasBlock>
        </>
      )}
    </div>
  );
}

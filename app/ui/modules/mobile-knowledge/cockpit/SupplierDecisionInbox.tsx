import { useMemo } from 'react';
import { DetailsDrawer } from '../workspace/workspace-shared';
import type { AcceptanceFlowState } from '../workspace/acceptance-flow';
import { CockpitEmpty, StatePill, type CockpitSpace, type OpsData, type StateTone } from './cockpit-shared';

// MKI-15X «صندوق القرارات»: a SEPARATE decision surface (drawer) listing every pending human decision with its
// source, a data sample, the system suggestion, confidence, and the decision's impact. There is NO auto-decision
// and NOTHING persists from here: «قبول» only navigates to the confirmed path that executes the decision (mapping
// step, approval step, supplier view); «رفض/تأجيل» are local session flags. Backend approval logic is untouched.

interface DecisionItem {
  id: string; problem: string; source: string; sample: string; suggestion: string;
  confidence: 'عالية' | 'متوسطة' | 'منخفضة'; impact: string; tone: StateTone;
  acceptLabel: string; onAccept: () => void;
}

export function SupplierDecisionInbox({ open, onClose, flow, ops, dismissed, deferred, onDismiss, onDefer, onOpenProcessing, onNavigate }: {
  open: boolean; onClose: () => void;
  flow: AcceptanceFlowState; ops: OpsData | null;
  dismissed: Set<string>; deferred: Set<string>;
  onDismiss: (id: string) => void; onDefer: (id: string) => void;
  onOpenProcessing: (atStep?: number) => void; onNavigate: (s: CockpitSpace) => void;
}) {
  const items = useMemo<DecisionItem[]>(() => {
    const out: DecisionItem[] = [];
    const p = flow.preview;
    if (p) {
      const rec = p.diagnostics.reconciliation;
      if (rec.holds) {
        out.push({
          id: 'approve-current',
          problem: 'اعتماد الملف الحالي',
          source: `الملف «${p.provenance.fileName ?? '—'}»`,
          sample: `${p.preview?.rowCount ?? 0} صف · ${p.expectedWriteCount} حقيقة جديدة · ${rec.rejectedRows} مرفوض · ${rec.skippedDuplicates} متخطى`,
          suggestion: 'جاهز للاعتماد — المعادلة متوازنة والبوابات سليمة',
          confidence: 'عالية',
          impact: `كتابة ${p.expectedWriteCount} حقيقة معرفة جديدة (بدون منتجات/مخزون/أسعار)`,
          tone: 'emerald', acceptLabel: 'فتح خطوة الاعتماد', onAccept: () => onOpenProcessing(6),
        });
      }
      const sug = new Map((flow.suggestions?.suggestions ?? []).map((s) => [s.sourceHeader, s]));
      for (const h of p.classification.unmappedColumns) {
        const s = sug.get(h);
        out.push({
          id: `map:${h}`,
          problem: `عمود بلا مطابقة: «${h}»`,
          source: `الملف «${p.provenance.fileName ?? '—'}» — القالب الحالي لا يعرف هذا العمود`,
          sample: 'افتح خطوة الأعمدة لعرض عينات القيم الفعلية',
          suggestion: s ? (s.suggestedTarget ? `اقتراح النظام: ${s.suggestedTarget}` : `تصنيف مقترح: ${s.classification}`) : 'شغّل تحليل الاقتراحات أولًا',
          confidence: s ? (s.confidence === 'high' ? 'عالية' : s.confidence === 'medium' ? 'متوسطة' : 'منخفضة') : 'منخفضة',
          impact: 'بدون قرار: قيم هذا العمود تُهمل في كل استيراد قادم',
          tone: 'amber', acceptLabel: 'فتح خطوة المطابقة', onAccept: () => onOpenProcessing(3),
        });
      }
    }
    if (ops) {
      for (const s of ops.suppliers) {
        if (!s.isActive) continue;
        if ((s.unknownColumns ?? 0) > 0 || s.conflictCount > 0 || s.recommendedAction === 'unsafe_rejected') {
          out.push({
            id: `supplier:${s.supplierId}`,
            problem: `مراجعة مورد: ${s.supplierName}`,
            source: 'مؤشرات الجودة المجمعة',
            sample: `${s.unknownColumns ?? 0} عمود غير معروف · ${s.conflictCount} تعارض · تغطية ${s.mappingCoveragePercent ?? '—'}%`,
            suggestion: s.recommendedAction === 'unsafe_rejected' ? 'إيقاف استقبال ملفاته حتى إصلاح القالب' : 'تحسين قالب المطابقة قبل الملف القادم',
            confidence: 'متوسطة',
            impact: 'قرار متأخر يعني حقائق ناقصة أو متضاربة في قاعدة المعرفة',
            tone: s.recommendedAction === 'unsafe_rejected' ? 'rose' : 'amber',
            acceptLabel: 'فتح ملف المورد', onAccept: () => onNavigate('partners'),
          });
        }
      }
    }
    return out.filter((i) => !dismissed.has(i.id));
  }, [flow, ops, dismissed, onOpenProcessing, onNavigate]);

  const active = items.filter((i) => !deferred.has(i.id));
  const postponed = items.filter((i) => deferred.has(i.id));

  return (
    <DetailsDrawer open={open} title="صندوق القرارات" onClose={onClose}>
      <div data-section="decision-inbox" className="space-y-4">
        <p className="text-sm leading-7 text-slate-400">
          كل قرار بشري معلق في مكان واحد. لا يوجد أي تنفيذ تلقائي: «قبول» يفتح المسار المؤكد المناسب،
          و«رفض/تأجيل» علامات محلية لهذه الجلسة فقط.
        </p>
        {active.length === 0 && postponed.length === 0 ? (
          <CockpitEmpty title="لا قرارات معلقة" hint="أنشئ معاينة ملف أو حدّث البيانات لتظهر القرارات المطلوبة هنا." />
        ) : null}
        {active.map((i) => (
          <div key={i.id} className="rounded-2xl bg-slate-950/60 p-4 ring-1 ring-slate-800/70">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-base font-black text-slate-100">{i.problem}</div>
              <StatePill label={`ثقة ${i.confidence}`} tone={i.confidence === 'عالية' ? 'emerald' : i.confidence === 'متوسطة' ? 'amber' : 'rose'} />
            </div>
            <dl className="mt-3 space-y-2 text-sm leading-6">
              <div><dt className="inline text-slate-500">المصدر: </dt><dd className="inline text-slate-300">{i.source}</dd></div>
              <div><dt className="inline text-slate-500">عينة البيانات: </dt><dd className="inline text-slate-300">{i.sample}</dd></div>
              <div><dt className="inline text-slate-500">اقتراح النظام: </dt><dd className="inline font-bold text-slate-200">{i.suggestion}</dd></div>
              <div><dt className="inline text-slate-500">أثر القرار: </dt><dd className="inline text-amber-200">{i.impact}</dd></div>
            </dl>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <button type="button" onClick={i.onAccept} className="rounded-xl bg-emerald-700/80 px-4 py-2 text-sm font-black text-white hover:bg-emerald-600">{i.acceptLabel}</button>
              <button type="button" onClick={() => onDefer(i.id)} className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-bold text-slate-300 hover:bg-slate-800">تأجيل</button>
              <button type="button" onClick={() => onDismiss(i.id)} className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-bold text-rose-300 hover:bg-rose-950/50">رفض</button>
            </div>
          </div>
        ))}
        {postponed.length ? (
          <div>
            <div className="mb-2 text-sm font-black text-slate-400">مؤجلة ({postponed.length})</div>
            <div className="space-y-1.5">
              {postponed.map((i) => (
                <div key={i.id} className="flex items-center justify-between gap-2 rounded-xl bg-slate-950/40 px-4 py-2.5 text-sm text-slate-500">
                  <span className="truncate">{i.problem}</span>
                  <button type="button" onClick={i.onAccept} className="text-xs font-bold text-cyan-300 hover:text-cyan-200">فتح ←</button>
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </div>
    </DetailsDrawer>
  );
}

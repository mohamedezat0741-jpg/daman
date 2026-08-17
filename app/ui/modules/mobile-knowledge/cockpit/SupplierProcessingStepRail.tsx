// MKI-15X: side step rail for the Focus Workspace. Pure navigation between the six processing steps — clicking
// only changes the parent's step state (no bridge). Shows per-step readiness and the open-issue count.

export const PROCESSING_STEPS = [
  { id: 1, title: 'الملف', hint: 'المورد والقالب والملف' },
  { id: 2, title: 'الأعمدة', hint: 'تصنيف الأعمدة وعيناتها' },
  { id: 3, title: 'المطابقة', hint: 'اقتراحات الأعمدة غير المعروفة' },
  { id: 4, title: 'الصفوف', hint: 'الصفوف السليمة (مطوية)' },
  { id: 5, title: 'المشكلات', hint: 'الاستثناءات أولًا' },
  { id: 6, title: 'الاعتماد', hint: 'القرار النهائي' },
] as const;

export function SupplierProcessingStepRail({ step, setStep, maxReached, issueCount }: {
  step: number; setStep: (s: number) => void; maxReached: number; issueCount: number;
}) {
  return (
    <nav data-section="processing-step-rail" aria-label="خطوات المعالجة" className="rounded-3xl bg-slate-950/50 p-2.5 ring-1 ring-slate-800/60">
      <ol className="flex gap-1.5 overflow-x-auto lg:flex-col lg:overflow-visible">
        {PROCESSING_STEPS.map((s) => {
          const reachable = s.id <= maxReached;
          const current = s.id === step;
          return (
            <li key={s.id} className="min-w-[130px] lg:min-w-0">
              <button type="button" disabled={!reachable} onClick={() => setStep(s.id)} aria-current={current ? 'step' : undefined}
                className={`w-full rounded-2xl px-4 py-3 text-start transition ${
                  current ? 'bg-emerald-950/60 text-emerald-100 ring-1 ring-emerald-700/60'
                  : reachable ? 'text-slate-300 hover:bg-slate-900' : 'cursor-not-allowed text-slate-600'
                }`}>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold opacity-75">خطوة {s.id}</span>
                  {s.id === 5 && issueCount > 0 ? <span className="rounded-full bg-rose-900/70 px-2 py-0.5 text-[11px] font-black text-rose-200">{issueCount}</span> : null}
                  {s.id < maxReached && s.id !== step ? <span className="text-emerald-400">✓</span> : null}
                </div>
                <div className="mt-0.5 text-sm font-black leading-5">{s.title}</div>
                <div className="mt-0.5 hidden text-[11px] leading-4 text-slate-500 lg:block">{s.hint}</div>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

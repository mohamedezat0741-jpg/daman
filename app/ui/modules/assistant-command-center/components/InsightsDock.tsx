import type { ReactNode } from 'react';

// Phase 114B: presentational dock that demotes the analytical sections below the chat workspace. UI-only
// wrapper — it does NOT change any section's content, state, or behavior; it only relocates them.
export function InsightsDock({ children }: { children: ReactNode }) {
  return (
    <section className="mt-6 space-y-3">
      <div>
        <h2 className="text-lg font-black text-slate-100">لوحة الرؤى — Insights Dock</h2>
        <p className="mt-1 text-[12px] text-slate-400">الأقسام التحليلية متاحة عند الحاجة ولا تؤثر على المحادثة.</p>
      </div>
      <div className="space-y-4">{children}</div>
    </section>
  );
}

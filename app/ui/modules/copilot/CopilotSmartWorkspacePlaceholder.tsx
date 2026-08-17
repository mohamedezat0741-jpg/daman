import type { ReactNode } from 'react';

// Phase 117B: DAMAN Copilot smart workspace — a calm task area. It hosts the existing functional panels
// (import / image attach) as children so they stay reachable, but they are NOT the visual center. UI-only.
export function CopilotSmartWorkspacePlaceholder({ children }: { children?: ReactNode }) {
  return (
    <div className="rounded-xl border border-slate-700/70 bg-slate-900/30 p-2">
      <div className="text-[11px] font-bold text-slate-300">مساحة العمل</div>
      <div className="mt-1 text-[10px] text-slate-500">اختر أمرًا أو اكتب ما تريد، وسأجهز لك المعاينة هنا.</div>
      {children ? <div className="mt-2 space-y-2">{children}</div> : null}
    </div>
  );
}

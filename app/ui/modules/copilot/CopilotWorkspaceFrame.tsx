import type { ReactNode } from 'react';

// Phase 117C: DAMAN Copilot workspace frame — hosts the existing functional panels (import / image attach)
// and future task previews. UI-only; it does not execute anything itself.
export function CopilotWorkspaceFrame({ children }: { children?: ReactNode }) {
  return (
    <div className="rounded-xl border border-slate-700/70 bg-slate-900/30 p-2">
      <div className="text-[11px] font-bold text-slate-300">مساحة المعاينة</div>
      <div className="mt-1 text-[10px] text-slate-500">ستظهر هنا تفاصيل الأمر قبل أي تنفيذ.</div>
      {children ? (
        <details className="mt-2 rounded-lg border border-slate-800 bg-slate-900/40 p-1">
          <summary className="cursor-pointer text-[10px] text-slate-400">استيراد وربط صور المنتجات</summary>
          <div className="mt-2 space-y-2">{children}</div>
        </details>
      ) : null}
    </div>
  );
}

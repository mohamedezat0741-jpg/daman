import type { ReactNode } from 'react';
import { AssistantSafetyRail } from './AssistantSafetyRail';

// Phase 114B/114G: chat-first workspace shell — a WIDE main chat column plus a COMPACT, sticky side rail
// (safety rail + light system context + voice reminder). UI-only: no data calls, no execution, no backend
// coupling, no bridge access. The capability cards live in the panel; the rail stays minimal to avoid
// repeating the same meanings.
interface AssistantWorkspaceShellProps {
  aiStatus?: { provider?: string | null; model?: string | null; status?: string | null; enabled?: boolean; latencyMs?: number | null };
  children: ReactNode;
}

export function AssistantWorkspaceShell({ aiStatus, children }: AssistantWorkspaceShellProps) {
  return (
    <div className="grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1fr)_240px]">
      <div className="min-w-0">{children}</div>
      <aside className="space-y-2 lg:sticky lg:top-4 lg:self-start">
        <AssistantSafetyRail />
        <div className="rounded-xl border border-slate-700/70 bg-slate-900/40 p-2 text-[11px] text-slate-400">
          <div className="mb-1 text-[11px] font-bold text-slate-300">سياق النظام</div>
          <div>المزود: <span className="text-slate-200">{aiStatus?.provider ?? 'غير معروف'}</span></div>
          <div>النموذج: <span className="text-slate-200">{aiStatus?.model ?? 'غير متاح'}</span></div>
          <div>الحالة: <span className="text-slate-200">{aiStatus?.status ?? 'غير معروفة'}</span> · {aiStatus?.enabled ? 'مفعّل' : 'معطّل'}</div>
        </div>
        <div className="rounded-xl border border-amber-700/30 bg-amber-950/20 p-2 text-[10px] text-amber-200/80">
          الإدخال الصوتي — تجريبي. لا حفظ ولا رفع ولا تحويل صوت إلى نص.
        </div>
      </aside>
    </div>
  );
}

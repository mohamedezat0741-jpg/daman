import { useCopilotContext } from './useCopilotContext';

// Phase 115C: DAMAN Copilot context chips — now reflect the REAL read-only page context (route/module/
// page label/entity type) from the router. UI-only: still no store/service/DB reads, no mutation.
export function CopilotContextChips() {
  const ctx = useCopilotContext();
  // Phase 119: compact — max 3 visible chips; route/entity moved into a subtle secondary line.
  return (
    <div className="rounded-lg border border-slate-700/70 bg-slate-900/40 px-2 py-1.5">
      <div className="flex flex-wrap items-center gap-1 text-[10px]">
        <span className="rounded-full border border-slate-700 bg-slate-900/60 px-2 py-0.5 text-slate-300">{ctx.pageLabel}</span>
        <span className="rounded-full border border-slate-700 bg-slate-900/60 px-2 py-0.5 text-slate-400">{ctx.currentModule}</span>
        <span className="rounded-full border border-emerald-700/40 bg-emerald-950/30 px-2 py-0.5 text-emerald-200/90">قراءة فقط</span>
      </div>
      <div className="mt-1 text-[9px] text-slate-500">المسار: {ctx.currentRoute || '—'}{ctx.entityType && ctx.entityType !== 'unknown' ? ` · ${ctx.entityType}` : ''}</div>
      <div className="text-[9px] text-slate-500">السياق للقراءة فقط ولا يسمح بتنفيذ أو تعديل البيانات.</div>
    </div>
  );
}

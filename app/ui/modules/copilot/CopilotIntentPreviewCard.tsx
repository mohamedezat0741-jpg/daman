import { CopilotCommandStatusBadge } from './CopilotCommandStatusBadge';
import type { CopilotIntentDraft } from './copilotIntentStub';
import { buildCopilotReadOnlyActionPilot } from './copilotReadOnlyActionPilot';
import { CopilotReadOnlyActionPreviewCard } from './CopilotReadOnlyActionPreviewCard';

// Phase 117D/117N/120: DAMAN Copilot intent preview card — pure presentational. Renders a LOCAL intent
// draft (no real AI, no execution) plus a read-only action pilot built from THIS draft (consumes the
// existing classification — no second classifier). Density-polished for Phase 120: a compact card with one
// intent/safety summary line; the read-only preview / blocked hierarchy sits naturally inside it. Read-only
// intents get a local preview; others are blocked.
export function CopilotIntentPreviewCard({ draft }: { draft: CopilotIntentDraft }) {
  const readOnlyPilot = buildCopilotReadOnlyActionPilot(draft, `${draft.id}-pilot`);
  const summaryLine = [draft.intent, draft.safetyNote].filter(Boolean).join(' · ');
  return (
    <div className="rounded-lg border border-slate-700/60 bg-slate-900/40 p-2 text-right" dir="rtl">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12px] font-bold text-slate-100">{draft.title}</span>
        <CopilotCommandStatusBadge status={draft.status} />
      </div>
      {summaryLine ? <div className="mt-1 text-[10px] text-slate-400">{summaryLine}</div> : null}
      <div className="mt-2"><CopilotReadOnlyActionPreviewCard pilot={readOnlyPilot} /></div>
      <div className="mt-1 text-[9px] text-slate-500">لا يوجد تنفيذ في هذه المرحلة</div>
    </div>
  );
}

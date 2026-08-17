import { CopilotCommandStatusBadge, type CopilotCommandStatus } from './CopilotCommandStatusBadge';
import { CopilotApprovalPreviewCard } from './CopilotApprovalPreviewCard';
import { CopilotResultCard } from './CopilotResultCard';

// Phase 117C / 120: DAMAN Copilot command card — pure presentational. Density-polished to a compact card:
// title + status badge, a single one-line intent/safety summary, and the visual result/approval preview
// when available. The heavier request/context/next-action lines were dropped to keep the drawer light. The
// data interface is unchanged. It performs NO execution and calls NO bridge.
export interface CopilotCommandCardData {
  id: string;
  title: string;
  request: string;
  intent?: string;
  status: CopilotCommandStatus;
  contextChips?: string[];
  previewSummary?: string;
  safetyNote?: string;
  nextAction?: string;
  result?: { success?: number; skipped?: number; warnings?: number; errors?: number };
}

export function CopilotCommandCard({ card }: { card: CopilotCommandCardData }) {
  const summaryLine = [card.intent, card.safetyNote].filter(Boolean).join(' · ');
  return (
    <div className="rounded-lg border border-slate-700/60 bg-slate-900/40 p-2 text-right" dir="rtl">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12px] font-bold text-slate-100">{card.title}</span>
        <CopilotCommandStatusBadge status={card.status} />
      </div>
      {summaryLine ? <div className="mt-1 text-[10px] text-slate-400">{summaryLine}</div> : null}
      {card.status === 'needs_approval' ? <div className="mt-2"><CopilotApprovalPreviewCard /></div> : null}
      {card.status === 'executed' ? <div className="mt-2"><CopilotResultCard {...(card.result ?? {})} /></div> : null}
      {card.nextAction ? <div className="mt-1 text-[9px] text-cyan-200/80">التالي: {card.nextAction}</div> : null}
    </div>
  );
}

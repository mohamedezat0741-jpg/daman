import { CopilotCommandCard, type CopilotCommandCardData } from './CopilotCommandCard';
import { CopilotEmptyCommandState } from './CopilotEmptyCommandState';

// Phase 117C / 120: DAMAN Copilot command timeline — pure presentational. The drawer must feel like an
// active assistant, not a long log, so only the newest card is shown as the primary "الأمر الحالي"; older
// cards fold into a collapsed "سجل الأوامر السابق (N)" history. In `historyOnly` mode the whole list is
// tucked inside that collapsed history (used when a live draft already owns the current-command slot).
// No execution, no bridge, no AI — presentation only.
export function CopilotCommandTimeline({ cards, historyOnly = false }: { cards: CopilotCommandCardData[]; historyOnly?: boolean }) {
  if (cards.length === 0) return historyOnly ? null : <CopilotEmptyCommandState />;

  if (historyOnly) {
    return (
      <details className="rounded-lg border border-slate-800 bg-slate-900/30 p-1">
        <summary className="cursor-pointer text-[10px] text-slate-500">سجل الأوامر السابق ({cards.length})</summary>
        <div className="mt-2 space-y-2">
          {cards.map((card) => <CopilotCommandCard key={card.id} card={card} />)}
        </div>
      </details>
    );
  }

  const latest = cards[cards.length - 1];
  const previous = cards.slice(0, -1);
  return (
    <div className="space-y-2">
      <div className="text-[10px] font-bold text-cyan-200/80">الأمر الحالي</div>
      <CopilotCommandCard card={latest} />
      {previous.length > 0 ? (
        <details className="rounded-lg border border-slate-800 bg-slate-900/30 p-1">
          <summary className="cursor-pointer text-[10px] text-slate-500">سجل الأوامر السابق ({previous.length})</summary>
          <div className="mt-2 space-y-2">
            {previous.map((card) => <CopilotCommandCard key={card.id} card={card} />)}
          </div>
        </details>
      ) : null}
    </div>
  );
}

import { useMemo, useState, type ReactNode } from 'react';
import { useCopilotContext } from './useCopilotContext';
import {
  CopilotConversationPanel,
  createDamanFactSource,
  toConversationScreenContext,
  useCopilotConversation,
} from './conversation';
import { CopilotVoiceOrb } from './CopilotVoiceOrb';
import { CopilotSafetyBar } from './CopilotSafetyBar';
import { CopilotContextChips } from './CopilotContextChips';
import { CopilotInputDock } from './CopilotInputDock';
import { CopilotVoicePanel } from './CopilotVoicePanel';
import { CopilotVoiceControls } from './voice/runtime/CopilotVoiceControls';
import { CopilotModeChips } from './CopilotModeChips';
import { CopilotCommandTimeline } from './CopilotCommandTimeline';
import { CopilotWorkspaceFrame } from './CopilotWorkspaceFrame';
import { CopilotIntentPreviewCard } from './CopilotIntentPreviewCard';
import { buildCopilotIntentDraft, type CopilotIntentDraft } from './copilotIntentStub';
import type { CopilotCommandCardData } from './CopilotCommandCard';

// Phase 117B/117C: DAMAN Copilot AI-first experience shell. The center is the assistant (orb + input dock)
// and a command timeline (instead of a long chat). Static sample command cards illustrate the future flow;
// typing "send for review" only appends a LOCAL draft card. No AI, no STT, no bridge, no execution here.
interface CopilotExperienceShellProps {
  onClose: () => void;
  children?: ReactNode;
}

// Local, static sample cards — clearly marked as examples. Not connected to any execution.
const SAMPLE_COMMAND_CARDS: CopilotCommandCardData[] = [
  { id: 'sample-import', title: 'استيراد منتجات وربط صور', request: 'استورد الملف ده واربط الصور', intent: 'استيراد + ربط صور', status: 'needs_approval', contextChips: ['صفحة: المنتجات', 'مثال'], previewSummary: 'مثال محلي للعرض', safetyNote: 'لا تنفيذ بدون موافقة', nextAction: 'راجع المعاينة' },
  { id: 'sample-inventory', title: 'تحليل المخزون', request: 'إيه الأصناف الناقصة؟', intent: 'تحليل مخزون', status: 'executed', contextChips: ['قراءة فقط', 'مثال'], previewSummary: 'مثال محلي للعرض', safetyNote: 'قراءة وتحليل فقط', nextAction: 'عرض النتيجة', result: { success: 12, skipped: 0, warnings: 0, errors: 0 } },
  { id: 'sample-whatsapp', title: 'مسودة واتساب', request: 'ابعتله واتساب', intent: 'مسودة رسالة', status: 'understood', contextChips: ['مسودة', 'مثال'], previewSummary: 'مثال محلي للعرض', safetyNote: 'لا إرسال بدون موافقة', nextAction: 'جهز مسودة' },
];

export function CopilotExperienceShell({ onClose, children }: CopilotExperienceShellProps) {
  const [drafts, setDrafts] = useState<CopilotIntentDraft[]>([]);

  // Natural Conversation: the multi-turn layer reuses the EXISTING read-only page context and the existing
  // read bridges. It remembers the discussion; it never gains authority — sensitive changes still go
  // through the intent draft → preview → approval path below.
  const pageContext = useCopilotContext();
  const screen = useMemo(() => toConversationScreenContext(pageContext), [pageContext]);
  const factSource = useMemo(() => createDamanFactSource(), []);
  const conversation = useCopilotConversation({ screen, factSource });

  // Local, deterministic intent classification only — NO AI, NO bridge, NO execution.
  const addIntentDraft = (text: string) => {
    setDrafts((prev) => [...prev, buildCopilotIntentDraft(text, `draft-${prev.length}`)]);
  };

  // ONE conversational brain: typed text and the voice FINAL transcript take the exact same path — the
  // existing intent-draft pipeline plus the conversation turn. Only `inputMode` differs.
  const submitTurn = (text: string, inputMode: 'text' | 'voice') => {
    addIntentDraft(text);
    void conversation.submit(text, inputMode);
  };

  const cards = SAMPLE_COMMAND_CARDS;

  return (
    <aside className="flex h-full w-full max-w-[460px] flex-col overflow-y-auto border-l border-slate-700 bg-slate-950 p-3 text-right shadow-2xl" dir="rtl">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2">
          <CopilotVoiceOrb state="idle" />
          <div>
            <h2 className="text-base font-black text-cyan-100">DAMAN Copilot</h2>
            <p className="mt-0.5 text-[10px] text-slate-400">مساعدك الذكي داخل DAMAN POS</p>
            <p className="mt-0.5 text-[9px] text-emerald-300/80">موافقة قبل التنفيذ</p>
          </div>
        </div>
        <button type="button" aria-label="إغلاق" onClick={onClose} className="rounded-lg border border-slate-700 px-2 py-1 text-xs text-slate-300 hover:bg-slate-800">إغلاق</button>
      </div>

      <div className="mt-3 space-y-2">
        <CopilotSafetyBar />
        <CopilotContextChips />
        <CopilotInputDock onSubmit={(text) => submitTurn(text, 'text')} />
        <CopilotConversationPanel controller={conversation} />
        <CopilotModeChips />

        <div className="flex items-center justify-between gap-2 pt-1">
          <span className="text-[11px] font-bold text-slate-300">سجل الأوامر</span>
          <div className="flex items-center gap-1">
            <span className="rounded-full border border-slate-700 px-1.5 py-0.5 text-[9px] text-slate-400">مسودة فقط</span>
            <span className="rounded-full border border-cyan-700/40 px-1.5 py-0.5 text-[9px] text-cyan-200/90">جاهز للمراجعة</span>
          </div>
        </div>
        {/* Phase 120: focus on the latest active command. When the user has issued live drafts, the newest
            one is the primary "الأمر الحالي"; older drafts and the static sample cards fold into collapsed
            history so the drawer stays short. With no drafts yet, the timeline itself carries the focus. */}
        {drafts.length > 0 ? (
          <div className="space-y-2">
            <div className="text-[10px] font-bold text-cyan-200/80">الأمر الحالي</div>
            <CopilotIntentPreviewCard draft={drafts[drafts.length - 1]} />
            {drafts.length > 1 ? (
              <details className="rounded-lg border border-slate-800 bg-slate-900/30 p-1">
                <summary className="cursor-pointer text-[10px] text-slate-500">سجل الأوامر السابق ({drafts.length - 1})</summary>
                <div className="mt-2 space-y-2">
                  {drafts.slice(0, -1).reverse().map((draft) => <CopilotIntentPreviewCard key={draft.id} draft={draft} />)}
                </div>
              </details>
            ) : null}
            <CopilotCommandTimeline cards={cards} historyOnly />
          </div>
        ) : (
          <CopilotCommandTimeline cards={cards} />
        )}

        <CopilotWorkspaceFrame>{children}</CopilotWorkspaceFrame>

        {/* Phase 118: voice is NOT a primary feature yet — kept as a collapsed secondary/developer panel. */}
        <details className="rounded-lg border border-slate-800 bg-slate-900/30 p-1">
          <summary className="cursor-pointer text-[10px] text-slate-500">التجربة الصوتية قريبًا</summary>
          <div className="mt-2 space-y-2">
            {/* Voice is optional and secondary; the FINAL transcript is routed through submitTurn — the exact
                same submit path as typed text (CopilotInputDock), including the conversation turn.
                Partials never submit. */}
            <CopilotVoiceControls onTranscript={(text) => submitTurn(text, 'voice')} />
            <CopilotVoicePanel onTranscriptSubmit={(text) => submitTurn(text, 'voice')} />
          </div>
        </details>
      </div>
    </aside>
  );
}

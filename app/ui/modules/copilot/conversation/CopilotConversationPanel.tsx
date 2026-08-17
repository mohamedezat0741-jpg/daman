import { useState } from 'react';
import type { useCopilotConversation } from './useCopilotConversation';
import type { CopilotConversationMessage } from './conversationTypes';

// §12 / §24 / §26 / §31 / §33 — the conversation surface inside the EXISTING Copilot drawer.
//
// It renders the multi-turn thread, removable context chips, progressive streaming with Stop, safe
// follow-up suggestions, a source label for business answers, and "محادثة جديدة". It holds no business
// logic of its own: everything comes from the conversation controller.

export type CopilotConversationController = ReturnType<typeof useCopilotConversation>;

const MODE_LABEL: Record<string, string> = {
  QUICK: 'مختصر',
  DETAILED: 'مفصّل',
  VOICE_FRIENDLY: 'مناسب للصوت',
};

function MessageBubble({ message }: { message: CopilotConversationMessage }) {
  const isUser = message.role === 'user';
  return (
    <div className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}>
      <div
        className={`max-w-[88%] rounded-2xl px-3 py-1.5 text-[12px] ${
          isUser
            ? 'rounded-tr-sm border border-cyan-800/40 bg-cyan-950/20 text-cyan-50'
            : 'rounded-tl-sm border border-slate-700 bg-slate-900 text-slate-100'
        }`}
      >
        {!isUser ? <div className="mb-0.5 text-[9px] font-bold text-slate-400">DAMAN</div> : null}
        {isUser && message.inputMode === 'voice' ? <div className="mb-0.5 text-[9px] text-cyan-300/70">🎙 صوت</div> : null}
        <div className="whitespace-pre-wrap leading-relaxed">{message.text}</div>
        {message.sourceLabel ? <div className="mt-1 text-[9px] text-emerald-300/70">{message.sourceLabel}</div> : null}
        {message.writeRequest ? (
          <div className="mt-1 rounded-lg border border-amber-700/40 bg-amber-950/20 px-2 py-1 text-[10px] text-amber-200/90">
            محتاج صلاحية وموافقة من شاشة DAMAN — المحادثة لوحدها لا تنفّذ.
          </div>
        ) : null}
        {message.providerFallback && message.facts && message.facts.length > 0 ? (
          <div className="mt-1 text-[9px] text-slate-500">رد محلي بدون محرك لغة.</div>
        ) : null}
      </div>
    </div>
  );
}

export function CopilotConversationPanel({ controller }: { controller: CopilotConversationController }) {
  const [input, setInput] = useState('');
  const trimmed = input.trim();
  const lastAssistant = [...controller.messages].reverse().find((m) => m.role === 'assistant');
  const suggestions = controller.busy ? [] : (lastAssistant?.suggestions ?? []);

  const send = (text: string) => {
    const value = text.trim();
    if (!value) return;
    setInput('');
    void controller.submit(value, 'text');
  };

  return (
    <div className="rounded-xl border border-slate-700/70 bg-slate-900/40 p-2 text-right" dir="rtl">
      <div className="mb-1 flex items-center justify-between gap-2">
        <span className="text-[11px] font-bold text-slate-300">محادثة طبيعية</span>
        <div className="flex items-center gap-1">
          <span className="rounded-full border border-slate-700 px-1.5 py-0.5 text-[9px] text-slate-400">{MODE_LABEL[controller.responseMode]}</span>
          <button
            type="button"
            onClick={controller.newConversation}
            className="rounded-lg border border-slate-700 px-2 py-0.5 text-[10px] text-slate-300 hover:bg-slate-800"
          >
            محادثة جديدة
          </button>
        </div>
      </div>

      {/* §12 — removable context chips derived from real structured context */}
      {controller.chips.length > 0 ? (
        <div className="mb-1 flex flex-wrap items-center gap-1">
          {controller.chips.map((chip) => (
            <span key={chip.id} className="flex items-center gap-1 rounded-full border border-slate-700 bg-slate-900/60 px-2 py-0.5 text-[10px] text-slate-300">
              {chip.label}
              <button
                type="button"
                aria-label={`إزالة ${chip.label}`}
                onClick={() => controller.removeChip(chip.kind)}
                className="text-slate-500 hover:text-slate-200"
              >
                ×
              </button>
            </span>
          ))}
        </div>
      ) : null}

      <div className="max-h-[300px] space-y-1.5 overflow-y-auto rounded-lg border border-slate-800 bg-slate-950/60 p-2">
        {controller.messages.length === 0 ? (
          <div className="text-[11px] text-slate-500">اسألني عن المبيعات، المخزون، العملاء أو الصيانة. أقدر أكمل معاك في نفس الموضوع.</div>
        ) : null}
        {controller.messages.map((message) => (
          <MessageBubble key={message.id} message={message} />
        ))}

        {/* §24 — progressive rendering while the provider is still generating */}
        {controller.busy ? (
          <div className="flex justify-start">
            <div className="max-w-[88%] rounded-2xl rounded-tl-sm border border-slate-700 bg-slate-900 px-3 py-1.5 text-[12px] text-slate-200">
              <div className="mb-0.5 text-[9px] font-bold text-slate-400">DAMAN</div>
              <div className="whitespace-pre-wrap leading-relaxed">{controller.streamingText || 'بجهزلك الإجابة…'}</div>
            </div>
          </div>
        ) : null}
      </div>

      {/* §26 — up to 3 safe, read-only follow-up suggestions */}
      {suggestions.length > 0 ? (
        <div className="mt-1 flex flex-wrap gap-1">
          {suggestions.map((suggestion) => (
            <button
              key={suggestion}
              type="button"
              onClick={() => send(suggestion)}
              className="rounded-full border border-cyan-800/40 bg-cyan-950/20 px-2 py-0.5 text-[10px] text-cyan-100 hover:bg-cyan-900/30"
            >
              {suggestion}
            </button>
          ))}
        </div>
      ) : null}

      <textarea
        value={input}
        onChange={(event) => setInput(event.target.value)}
        placeholder="اسألني… زي: مبيعات النهارده كام؟"
        aria-label="اكتب رسالتك للمساعد"
        className="mt-2 min-h-[56px] w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-[12px] leading-relaxed text-slate-100"
      />
      <div className="mt-1 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => send(input)}
          disabled={!trimmed}
          className="rounded-lg bg-cyan-600 px-3 py-1.5 text-[11px] font-bold text-white disabled:opacity-50"
        >
          إرسال
        </button>
        {/* §25 — Stop cancels the active generation; a new message also wins over a running one */}
        <button
          type="button"
            onClick={controller.stop}
          disabled={!controller.busy}
          className="rounded-lg border border-slate-700 px-3 py-1.5 text-[11px] text-slate-200 disabled:opacity-40"
        >
          إيقاف
        </button>
      </div>

      <div className="mt-1 text-[9px] text-slate-500">
        الأرقام كلها من بيانات DAMAN. أي تنفيذ أو تعديل بيفضل محتاج صلاحية وموافقة من شاشته.
      </div>
    </div>
  );
}

import { useState } from 'react';
import { useCopilotContext } from './useCopilotContext';
import { CopilotPromptLibrary } from './CopilotPromptLibrary';

// Phase 115D: DAMAN Copilot LOCAL chat — UI-only mock/shell. Messages live in React state only. There is
// NO AI call, NO bridge (window.daman), NO fetch, NO persistence, NO execution. Sending appends a local
// user message and a fixed safe local reply. Real analysis (preview + approval via existing services)
// arrives in later phases.
interface CopilotMessage {
  id: string;
  role: 'user' | 'copilot';
  text: string;
  createdAt: string;
  kind?: 'info' | 'draft' | 'warning';
}

const WELCOME_TEXT = 'أنا DAMAN Copilot. أستطيع مساعدتك في التحليل وتجهيز المسودات، والتنفيذ يتم فقط بعد موافقتك.';
const LOCAL_REPLY_TEXT = 'تم استلام طلبك كمسودة محلية. في المراحل القادمة سيتم ربط التحليل بالخدمات الموجودة مع المعاينة والموافقة.';

function welcomeMessage(): CopilotMessage {
  return { id: 'welcome', role: 'copilot', text: WELCOME_TEXT, createdAt: '', kind: 'info' };
}

export function CopilotChat() {
  const ctx = useCopilotContext();
  const [messages, setMessages] = useState<CopilotMessage[]>([welcomeMessage()]);
  const [input, setInput] = useState('');
  const [seq, setSeq] = useState(0);
  const trimmed = input.trim();

  const send = () => {
    if (!trimmed) return;
    const userMsg: CopilotMessage = { id: `u-${seq}`, role: 'user', text: trimmed, createdAt: '', kind: 'info' };
    const reply: CopilotMessage = { id: `c-${seq}`, role: 'copilot', text: LOCAL_REPLY_TEXT, createdAt: '', kind: 'draft' };
    setMessages((prev) => [...prev, userMsg, reply]);
    setSeq((n) => n + 1);
    setInput('');
  };

  const clear = () => {
    setMessages([welcomeMessage()]);
    setInput('');
  };

  return (
    <div className="rounded-xl border border-slate-700/70 bg-slate-900/40 p-2">
      <div className="mb-1 flex items-center justify-between gap-2">
        <span className="text-[11px] font-bold text-slate-300">المحادثة</span>
        <span className="text-[10px] text-slate-500">أنت الآن في: {ctx.pageLabel} · الوضع: قراءة فقط</span>
      </div>

      <div className="max-h-[280px] space-y-1.5 overflow-y-auto rounded-lg border border-slate-800 bg-slate-950/60 p-2">
        {messages.map((m) => (
          <div key={m.id} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
            <div className={`max-w-[85%] rounded-2xl px-3 py-1.5 text-[12px] ${m.role === 'user' ? 'rounded-tr-sm border border-cyan-800/40 bg-cyan-950/20 text-cyan-50' : 'rounded-tl-sm border border-slate-700 bg-slate-900 text-slate-100'}`}>
              {m.role === 'copilot' ? <div className="mb-0.5 text-[9px] font-bold text-slate-400">Copilot</div> : null}
              <div className="whitespace-pre-wrap">{m.text}</div>
            </div>
          </div>
        ))}
      </div>

      <div className="mt-2">
        <CopilotPromptLibrary onPick={(prompt) => setInput(prompt)} />
      </div>

      <textarea
        value={input}
        onChange={(event) => setInput(event.target.value)}
        placeholder="اكتب طلبك هنا..."
        aria-label="إدخال طلب المساعد المحلي"
        className="mt-2 min-h-[64px] w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-[12px] leading-relaxed text-slate-100"
      />
      <div className="mt-1 flex flex-wrap gap-2">
        <button type="button" onClick={send} disabled={!trimmed} className="rounded-lg bg-cyan-600 px-3 py-1.5 text-[12px] font-bold text-white disabled:opacity-50">إرسال للمراجعة</button>
        <button type="button" onClick={clear} className="rounded-lg border border-slate-700 px-3 py-1.5 text-[12px] text-slate-200 hover:bg-slate-800">مسح</button>
      </div>

      <div className="mt-2 rounded-lg border border-emerald-700/30 bg-emerald-950/20 p-2 text-[10px] text-emerald-200/80">
        هذا الشات محلي وآمن في هذه المرحلة. لا يتم الاتصال بأي خدمة أو تنفيذ أي إجراء. أي تنفيذ مستقبلي سيكون عبر معاينة وموافقة.
      </div>
    </div>
  );
}

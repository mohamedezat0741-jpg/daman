import { useState } from 'react';

// Phase 117B: DAMAN Copilot input dock — the conversational center. UI-only stub: text is local state, the
// "send for review" button only shows a local note (no AI, no execution, no bridge), and the voice button
// is a DISABLED stub. There is NO microphone, NO getUserMedia, NO SpeechRecognition, NO MediaRecorder.
export function CopilotInputDock({ onSubmit }: { onSubmit?: (text: string) => void }) {
  const [text, setText] = useState('');
  const [note, setNote] = useState('');
  const trimmed = text.trim();

  const submitForReview = () => {
    if (!trimmed) return;
    if (onSubmit) {
      onSubmit(trimmed);
      setText('');
    }
    setNote('مسودة محلية — لم يتم الاتصال بأي محرك AI بعد. لا تنفيذ بدون موافقة.');
  };

  return (
    <div className="rounded-xl border border-slate-700/70 bg-slate-900/40 p-2">
      <textarea
        value={text}
        onChange={(event) => setText(event.target.value)}
        placeholder="ماذا تريد أن أفعل؟"
        aria-label="اتكلم أو اكتب ماذا تريد"
        className="min-h-[64px] w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-[12px] leading-relaxed text-slate-100"
      />
      <div className="mt-1 flex flex-wrap gap-2">
        <button type="button" onClick={submitForReview} disabled={!trimmed} className="rounded-lg bg-cyan-600 px-3 py-1.5 text-[11px] font-bold text-white disabled:opacity-50">إرسال للمراجعة</button>
        <button type="button" disabled aria-disabled="true" title="الصوت غير مفعل بعد" className="cursor-not-allowed rounded-lg border border-slate-700 px-3 py-1.5 text-[11px] text-slate-400 opacity-60">تحدث — الصوت قريبًا</button>
      </div>
      {note ? <div className="mt-1 text-[10px] text-amber-200/80">{note}</div> : null}
      <div className="mt-1 text-[9px] text-slate-500">الصوت غير مفعل بعد.</div>
    </div>
  );
}

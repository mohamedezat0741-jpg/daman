import { useCopilotVoiceRuntime } from './useCopilotVoiceRuntime';
import type { VoiceRuntimeStatus } from './voiceRuntimeTypes';

// Arabic RTL voice controls for the Copilot drawer (push-to-talk). Consumes the typed voice runtime hook only —
// no audio APIs, no bridge, no execution here. The final transcript is handed to `onTranscript`, which the
// drawer routes into the existing Copilot text pipeline (permission / preview / approval unchanged).
const STATE_LABEL: Record<VoiceRuntimeStatus['state'], string> = {
  idle: 'جاهز',
  listening: 'بسمعك…',
  transcribing: 'بحوّل الكلام لنص…',
  speaking: 'بيتكلم…',
  interrupted: 'تم إيقاف الصوت',
  error: 'خدمة الصوت غير متاحة',
};
const ERROR_LABEL: Record<string, string> = {
  MIC_UNAVAILABLE: 'الميكروفون غير متاح.',
  MIC_PERMISSION_DENIED: 'تم رفض إذن الميكروفون.',
  MIC_START_FAILED: 'تعذّر تشغيل الميكروفون.',
  STT_UNAVAILABLE: 'التعرف على الصوت غير متاح حاليًا، تقدر تكمل بالكتابة.',
  TTS_UNAVAILABLE: 'نطق الصوت غير متاح، الرد ظاهر كنص.',
};

export function CopilotVoiceControls({ onTranscript }: { onTranscript: (text: string) => void }) {
  const v = useCopilotVoiceRuntime(onTranscript);
  const s = v.status;
  const listening = s.state === 'listening';
  const speaking = s.state === 'speaking';

  return (
    <div dir="rtl" className="rounded-xl border border-slate-700/60 bg-slate-900/40 p-2 text-right">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-label={listening ? 'إنهاء الاستماع' : 'تحدث'}
            onClick={() => (listening ? v.endSpeech() : v.activateMic())}
            className={`flex h-9 w-9 items-center justify-center rounded-full border text-sm ${listening ? 'border-rose-500/60 bg-rose-950/40 text-rose-200 animate-pulse' : 'border-emerald-600/60 bg-emerald-950/40 text-emerald-200'}`}
          >
            {listening ? '■' : '🎙'}
          </button>
          <span className="text-[12px] text-slate-200">{STATE_LABEL[s.state]}</span>
          {speaking ? (
            <span aria-hidden className="text-[10px] text-sky-300/80">▮▮▮</span>
          ) : null}
        </div>
        <div className="flex items-center gap-1">
          <button type="button" aria-label="إيقاف" onClick={() => v.stop()} className="rounded-lg border border-slate-700 px-2 py-1 text-[11px] text-slate-300">إيقاف</button>
          <button type="button" aria-label={s.muted ? 'إلغاء الكتم' : 'كتم'} onClick={() => v.setMuted(!s.muted)} className={`rounded-lg border px-2 py-1 text-[11px] ${s.muted ? 'border-amber-600/60 text-amber-200' : 'border-slate-700 text-slate-300'}`}>{s.muted ? 'مكتوم' : 'كتم'}</button>
          <button type="button" aria-label="إعادة" onClick={() => v.replay()} disabled={!s.lastSpokenText} className="rounded-lg border border-slate-700 px-2 py-1 text-[11px] text-slate-300 disabled:opacity-40">إعادة</button>
        </div>
      </div>

      {/* provider availability indicator — never blocks text Copilot */}
      <div className="mt-1 flex flex-wrap items-center gap-2 text-[10px] text-slate-500">
        <span>التعرف على الصوت: {s.stt === 'ready' ? 'متاح' : 'غير متاح'}</span>
        <span aria-hidden>·</span>
        <span>النطق: {s.tts === 'ready' ? (s.arabicSupported ? 'متاح (عربي)' : 'متاح') : 'غير متاح'}</span>
        {!s.micDeviceAvailable ? (<><span aria-hidden>·</span><span className="text-amber-300/80">لا يوجد ميكروفون</span></>) : null}
      </div>

      {/* live (partial) transcript — partial never submits anything */}
      {listening && s.partialTranscript ? (
        <div className="mt-1 text-[11px] text-slate-300">بسمعك: {s.partialTranscript}</div>
      ) : null}
      {s.state === 'error' && s.errorCode ? (
        <div className="mt-1 text-[11px] text-amber-300/90">{ERROR_LABEL[s.errorCode] ?? 'خدمة الصوت غير متاحة حاليًا.'}</div>
      ) : null}
    </div>
  );
}

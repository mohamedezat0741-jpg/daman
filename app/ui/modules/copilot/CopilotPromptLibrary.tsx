// Phase 115D: DAMAN Copilot prompt library — UI-only. Each chip ONLY fills the composer via onPick. No
// auto-submit, no execution, no data calls, no bridge.
interface CopilotPromptLibraryProps {
  onPick: (prompt: string) => void;
}

const COPILOT_PROMPTS = [
  'تحليل مبيعات الصفحة الحالية',
  'مراجعة مخاطر المخزون',
  'تجهيز مسودة منتجات من ملف',
  'ربط صور المنتجات',
  'تجهيز بيع مبدئي',
  'متابعة عميل',
  'مسودة واتساب',
  'طلب ترقية قدرة',
];

export function CopilotPromptLibrary({ onPick }: CopilotPromptLibraryProps) {
  return (
    <div className="rounded-xl border border-slate-700/70 bg-slate-900/40 p-2">
      <div className="mb-1 text-[11px] font-bold text-slate-300">مكتبة الأوامر</div>
      <div className="flex flex-wrap gap-1">
        {COPILOT_PROMPTS.map((prompt) => (
          <button
            key={prompt}
            type="button"
            onClick={() => onPick(prompt)}
            aria-label={`تعبئة الأمر: ${prompt}`}
            className="rounded-full border border-slate-700 bg-slate-900/60 px-2 py-0.5 text-[10px] text-slate-300 hover:bg-slate-800"
          >
            {prompt}
          </button>
        ))}
      </div>
    </div>
  );
}

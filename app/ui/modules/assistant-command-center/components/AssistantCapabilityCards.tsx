// Phase 114D: presentational capability cards (prompt library) for the assistant. UI-only — each card ONLY
// fills the composer via the onPick callback. No execution, no data calls, no backend coupling, no
// window.daman, no send/queue/create/mutation. The parent decides what to do with the picked prompt text.
interface AssistantCapabilityCardsProps {
  onPick: (prompt: string) => void;
}

const CAPABILITY_CARDS: Array<{ icon: string; title: string; desc: string; prompt: string }> = [
  { icon: '📊', title: 'Sales Insight', desc: 'تحليل مبيعات اليوم وأهم المنتجات والمخاطر', prompt: 'حلل مبيعات اليوم واذكر أهم المنتجات والمخاطر بدون تنفيذ أي إجراء.' },
  { icon: '📦', title: 'Inventory Risk', desc: 'مراجعة مخاطر المخزون والمنتجات القليلة أو الراكدة', prompt: 'راجع مخاطر المخزون ونبهني للمنتجات القليلة أو الراكدة بدون تعديل المخزون.' },
  { icon: '👥', title: 'Customer Follow-up', desc: 'اقتراح متابعات آمنة للعملاء كمسودات فقط', prompt: 'اقترح متابعات آمنة للعملاء بناءً على النشاط، كمسودات فقط وبدون إنشاء مهام تلقائيًا.' },
  { icon: '🔧', title: 'Repair Follow-up', desc: 'مراجعة حالات الصيانة التي تحتاج متابعة', prompt: 'راجع حالات الصيانة التي تحتاج متابعة، بدون تغيير حالة أي طلب.' },
  { icon: '🧾', title: 'Invoice Tracking Help', desc: 'فهم حالة فاتورة أو كود تتبّع بأمان', prompt: 'ساعدني في فهم حالة فاتورة أو كود تتبع بدون كشف بيانات حساسة.' },
  { icon: '🗒️', title: 'Daily Brief', desc: 'ملخص يومي تشغيلي للمبيعات والمتابعات والمخاطر', prompt: 'اعمل ملخص يومي تشغيلي للمبيعات والمتابعات والمخاطر بدون تنفيذ أي إجراء.' },
  { icon: '⚠️', title: 'Risk Review', desc: 'مراجعة المخاطر التشغيلية والمالية كتقرير قراءة فقط', prompt: 'راجع مخاطر النظام التشغيلية والمالية بصيغة تقرير قراءة فقط.' },
];

export function AssistantCapabilityCards({ onPick }: AssistantCapabilityCardsProps) {
  return (
    <div className="mt-3 rounded-lg border border-slate-700 bg-slate-900/40 p-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <div className="text-sm font-bold text-slate-100">قدرات المساعد</div>
          <div className="text-[11px] text-slate-400">اختصارات آمنة للتحليل والاقتراح فقط</div>
        </div>
        <span className="rounded-full border border-emerald-700/40 bg-emerald-950/20 px-2 py-0.5 text-[10px] text-emerald-200/90">Prompt فقط</span>
      </div>
      <div className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-4">
        {CAPABILITY_CARDS.map((card) => (
          <button
            key={card.title}
            type="button"
            onClick={() => onPick(card.prompt)}
            aria-label={`تعبئة سؤال: ${card.title}`}
            className="flex flex-col items-start rounded-lg border border-slate-700/70 bg-slate-900/50 px-2 py-1.5 text-right hover:bg-slate-800"
          >
            <span className="flex w-full items-center justify-between gap-2">
              <span className="text-[13px] font-bold text-slate-100">{card.icon} {card.title}</span>
              <span className="rounded-full border border-slate-600 px-1.5 py-0.5 text-[9px] text-slate-400">Prompt فقط</span>
            </span>
            <span className="mt-1 text-[11px] text-slate-400">{card.desc}</span>
          </button>
        ))}
      </div>
      <div className="mt-2 text-[10px] text-amber-200/80">هذه البطاقات تملأ نص السؤال فقط ولا تنفذ أي عملية.</div>
    </div>
  );
}

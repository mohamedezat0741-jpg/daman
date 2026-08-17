// Phase 114E: presentational awareness cards explaining the assistant's capabilities and HARD limits.
// UI-only and fully STATIC — no props, no onClick, no data calls, no window.daman, no execution.
const AWARENESS_CARDS: Array<{ icon: string; title: string; desc: string }> = [
  { icon: '🔍', title: 'Analysis only', desc: 'يحلل البيانات ويشرح النتائج بدون تنفيذ.' },
  { icon: '📝', title: 'Drafts only', desc: 'يجهز مسودات قابلة للمراجعة ولا ينفذها تلقائيًا.' },
  { icon: '✅', title: 'Approval required', desc: 'أي إجراء قابل للتنفيذ يحتاج مراجعة وموافقة.' },
  { icon: '🤝', title: 'Manual handoff', desc: 'الخطوات التنفيذية تنتقل لمسار يدوي واضح.' },
  { icon: '💬', title: 'WhatsApp draft only', desc: 'رسائل واتساب تُحضّر كنص فقط، بدون إرسال أو Queue.' },
  { icon: '🗂️', title: 'Follow-up safe', desc: 'اقتراحات المتابعة لا تنشئ مهام تلقائيًا.' },
  { icon: '🛡️', title: 'Financial safe', desc: 'لا يغير المدفوعات أو الصندوق أو أرصدة العملاء أو المخزون.' },
];

export function AssistantAwarenessCards() {
  return (
    <div className="mt-3 rounded-lg border border-slate-700 bg-slate-900/40 p-3">
      <div className="text-sm font-bold text-slate-100">ما الذي يستطيع المساعد فعله؟</div>
      <div className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-4">
        {AWARENESS_CARDS.map((card) => (
          <div key={card.title} className="rounded-lg border border-slate-700/70 bg-slate-900/50 px-2 py-1.5">
            <div className="text-[12px] font-bold text-slate-100">{card.icon} {card.title}</div>
            <div className="mt-0.5 text-[10px] text-slate-400">{card.desc}</div>
          </div>
        ))}
      </div>
      <div className="mt-2 text-[10px] text-amber-200/80">المساعد لا يرسل ولا ينشئ ولا يعدل أي بيانات تشغيلية بدون مراجعة بشرية.</div>
    </div>
  );
}

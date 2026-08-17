// Presentational-only. Static manual-smoke checklist for the Development Assistant.
// Items are fixed guidance; the checked state is session-local (useState) and never
// persisted. No actions, no IPC, no side effects beyond local toggle.
import { useState } from 'react';

const CHECKLIST: { id: string; label: string }[] = [
  { id: 'tools', label: 'تظهر «الأدوات المتاحة» وحالتها مكتشفة من البيئة.' },
  { id: 'git', label: 'تشغيل «فحص حالة Git» يضيف عنصرًا إلى السجل.' },
  { id: 'build', label: 'فحوص البناء (server/ui/electron) تضيف عناصر إلى السجل.' },
  { id: 'task', label: 'تشغيل المهمة يبقى اقتراح/تدقيق فقط (لا كتابة ملفات).' },
  { id: 'nowrite', label: 'لم تُكتب أي ملفات ولم تُنفّذ أوامر تلقائية.' },
  { id: 'console', label: 'لا توجد أخطاء حمراء في console المتصفح.' }
];

export function SmokeChecklist() {
  const [checked, setChecked] = useState<Set<string>>(new Set());

  const toggle = (id: string) =>
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4">
      <div className="mb-1 flex items-center justify-between gap-2">
        <h3 className="text-lg font-bold">قائمة الفحص اليدوي</h3>
        <span className="text-[11px] text-slate-500">{checked.size}/{CHECKLIST.length}</span>
      </div>
      <p className="mb-3 text-xs text-slate-400">قائمة إرشادية لما يجب التحقق منه يدويًا بعد أي تغيير. الحالة محلية لهذه الجلسة فقط ولا تُحفظ.</p>
      <ul className="space-y-2">
        {CHECKLIST.map((item) => (
          <li key={item.id}>
            <label className="flex items-start gap-2 text-sm text-slate-300">
              <input type="checkbox" checked={checked.has(item.id)} onChange={() => toggle(item.id)} className="mt-1" />
              <span>{item.label}</span>
            </label>
          </li>
        ))}
      </ul>
    </div>
  );
}

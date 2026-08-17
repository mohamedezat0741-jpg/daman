// Presentational-only. Collapsible safe-usage guidance: how to operate the assistant
// safely and what is forbidden. Static text, collapsed by default to avoid crowding.
// No actions, no state beyond the native <details> toggle.

export function UsageGuide() {
  return (
    <details className="rounded-2xl border border-slate-800 bg-slate-950 p-4">
      <summary className="cursor-pointer text-lg font-bold">دليل الاستخدام الآمن</summary>
      <div className="mt-3 grid gap-3 md:grid-cols-2">
        <div className="rounded-xl border border-emerald-900 bg-emerald-950/10 p-3">
          <h4 className="mb-2 text-sm font-bold text-emerald-200">طريقة الاستخدام الآمن</h4>
          <ol className="list-decimal space-y-1 pr-5 text-xs text-slate-300">
            <li>ابدأ بفحص حالة Git.</li>
            <li>شغّل فحوص البناء (server / ui / electron).</li>
            <li>استخدم «تشغيل المهمة» للتدقيق/الاقتراح فقط.</li>
            <li>راجع «السجل والمراجعة» وملخصات القرار.</li>
            <li>انسخ التقرير عند الحاجة للتسليم.</li>
            <li>نفّذ commit / tag يدويًا في الطرفية فقط.</li>
          </ol>
        </div>
        <div className="rounded-xl border border-red-900 bg-red-950/10 p-3">
          <h4 className="mb-2 text-sm font-bold text-red-200">إجراءات ممنوعة</h4>
          <ul className="list-disc space-y-1 pr-5 text-xs text-slate-300">
            <li>لا ترحيلات قاعدة بيانات.</li>
            <li>لا كتابة في قاعدة البيانات.</li>
            <li>لا تغييرات في النواة المالية أو نقطة البيع.</li>
            <li>لا commit / tag تلقائي من التطبيق.</li>
            <li>لا أوامر حرة أو تنفيذ تلقائي.</li>
          </ul>
        </div>
      </div>
    </details>
  );
}

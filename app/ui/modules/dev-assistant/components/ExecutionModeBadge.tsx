// Presentational-only. Surfaces the current execution mode and the safety posture
// already enforced by the backend. Renders no actions and changes no behavior.

type ResolvedMode = 'audit' | 'proposal' | 'implementation';

const MODE_LABEL: Record<ResolvedMode, string> = {
  audit: 'تدقيق فقط',
  proposal: 'اقتراح تعديل',
  implementation: 'تنفيذ مقترح'
};

const MODE_POSTURE: Record<ResolvedMode, string> = {
  audit: 'قراءة فقط — لا تعديلات ولا تطبيق.',
  proposal: 'اقتراح تعديل منظم بدون تطبيق أي تغيير.',
  implementation: 'يقترح تعديل ملفات محددة فقط — لا تتم كتابة الملفات تلقائيًا.'
};

export function ExecutionModeBadge({
  resolvedMode,
  forceExactFilesOnly,
  apiKeyPresent,
  fileWritesAllowed = false,
  migrationsAllowed = false,
  commandsAllowed = false
}: {
  resolvedMode: ResolvedMode;
  forceExactFilesOnly: boolean;
  apiKeyPresent: boolean;
  fileWritesAllowed?: boolean;
  migrationsAllowed?: boolean;
  commandsAllowed?: boolean;
}) {
  const scope = forceExactFilesOnly || resolvedMode === 'implementation' ? 'ملفات محددة فقط' : 'اكتشاف ذكي آمن';
  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-lg font-bold">وضع التنفيذ والأمان</h3>
        <span className="rounded-full border border-cyan-800 px-3 py-1 text-xs font-bold text-cyan-200">{MODE_LABEL[resolvedMode]}</span>
      </div>
      <p className="mb-3 text-sm text-slate-300">{MODE_POSTURE[resolvedMode]}</p>
      <div className="grid gap-2 text-sm text-slate-300 md:grid-cols-2">
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 px-3 py-2">النطاق: <span className="font-bold text-slate-100">{scope}</span></div>
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 px-3 py-2">كتابة الملفات: <span className="font-bold text-emerald-300">{fileWritesAllowed ? 'مسموحة' : 'متوقفة'}</span></div>
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 px-3 py-2">تشغيل الأوامر: <span className="font-bold text-emerald-300">{commandsAllowed ? 'مسموح' : 'متوقف حتى تضغط زر فحص صريح'}</span></div>
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 px-3 py-2">تعديلات قاعدة البيانات: <span className="font-bold text-emerald-300">{migrationsAllowed ? 'مسموحة' : 'غير مسموحة'}</span></div>
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 px-3 py-2">مفتاح API: <span className="font-bold text-slate-100">{apiKeyPresent ? 'موجود ومخفي' : 'غير محفوظ'}</span></div>
      </div>
      {resolvedMode === 'implementation' && !fileWritesAllowed ? (
        <div className="mt-3 rounded-xl border border-amber-800 bg-amber-950/20 px-3 py-2 text-xs text-amber-100">
          وضع التنفيذ المقترح يعرض التعديلات فقط — لا تتم كتابة أي ملف تلقائيًا في الإصدار الحالي.
        </div>
      ) : null}
      <div className="mt-3 text-xs text-slate-400">القراءة العميقة محصورة في الملفات المسموح بها داخل app وdocs وscripts وملفات الجذر المحددة.</div>
    </div>
  );
}

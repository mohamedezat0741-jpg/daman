import { ModuleShell } from '../common/ModuleShell';

export function ModuleComingSoonPage({ title }: { title: string }) {
  return (
    <ModuleShell title={title} subtitle="هذه الوحدة موجودة داخل المعمارية، لكنها ليست جاهزة مهنيًا قبل اكتمال منطق التشغيل، CRUD الكامل، والتحقق المحاسبي المرتبط بها.">
      <div className="rounded-2xl border border-dashed border-slate-700 bg-slate-950/80 p-10 text-center">
        <div className="mx-auto max-w-2xl">
          <div className="text-lg font-bold text-slate-100">الوحدة قيد الإكمال وليست مغلقة بعد.</div>
          <p className="mt-3 text-sm leading-7 text-slate-400">
            تم حذف النص العشوائي وغير المهني من هذه الشاشة. الوضع الصحيح الآن واضح: الواجهة موجودة، لكن اعتمادها يتطلب اكتمال العمليات الحساسة، القيود، وسيناريوهات الفشل قبل اعتبارها جزءًا نهائيًا من النظام.
          </p>
        </div>
      </div>
    </ModuleShell>
  );
}

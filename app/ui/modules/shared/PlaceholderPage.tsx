export function PlaceholderPage({ title }: { title: string }) {
  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-900 p-8">
      <h2 className="text-2xl font-bold">{title}</h2>
      <p className="mt-3 text-slate-400">
        هذا القسم محفوظ داخل البنية الجديدة كموديول مستقل وجاهز للتطوير المنظم عند الحاجة.
      </p>
    </div>
  );
}

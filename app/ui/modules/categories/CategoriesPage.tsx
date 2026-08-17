import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ModuleShell, StatGrid, TableShell } from '../common/ModuleShell';

export function CategoriesPage() {
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [parentId, setParentId] = useState('');
  const [status, setStatus] = useState('');

  const { data } = useQuery({ queryKey: ['categories'], queryFn: async () => {
    const result = await window.daman.listCategories();
    if (!result.ok) throw new Error(result.error);
    return result.data as Array<{ id: string; name: string; slug: string; parentName?: string; productsCount: number }>;
  }});

  const createCategory = useMutation({ mutationFn: async () => {
    const result = await window.daman.createCategory({ name, slug, parentId: parentId || null, actorUserId: 'user-admin' });
    if (!result.ok) throw new Error(result.error);
    return result.data;
  }, onSuccess: () => {
    setName('');
    setSlug('');
    setParentId('');
    setStatus('تمت إضافة القسم بنجاح');
    void queryClient.invalidateQueries({ queryKey: ['categories'] });
  }, onError: (error) => setStatus((error as Error).message) });

  const rows = data ?? [];
  return (
    <ModuleShell title="الأقسام" subtitle="إدارة التصنيفات الأساسية مع إظهار عدد المنتجات المرتبط بكل قسم.">
      <StatGrid items={[
        { label: 'إجمالي الأقسام', value: rows.length },
        { label: 'إجمالي المنتجات المرتبطة', value: rows.reduce((sum, row) => sum + row.productsCount, 0) },
        { label: 'أقسام رئيسية', value: rows.filter((row) => !row.parentName).length },
        { label: 'حالة النموذج', value: createCategory.isPending ? 'جارٍ الحفظ' : 'جاهز' }
      ]} />

      <div className="mb-5 grid gap-3 rounded-2xl border border-slate-800 bg-slate-950 p-4 md:grid-cols-4">
        <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="اسم القسم" value={name} onChange={(e) => setName(e.target.value)} />
        <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="المعرف المختصر" value={slug} onChange={(e) => setSlug(e.target.value)} />
        <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={parentId} onChange={(e) => setParentId(e.target.value)}>
          <option value="">قسم رئيسي</option>
          {rows.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
        </select>
        <button onClick={() => createCategory.mutate()} className="rounded-xl bg-emerald-600 px-4 py-2 font-bold text-white hover:bg-emerald-500">إضافة قسم</button>
      </div>

      {status && <div className="mb-4 rounded-xl border border-slate-800 bg-slate-950 p-3 text-sm text-slate-300">{status}</div>}
      <TableShell headers={['الاسم', 'Slug', 'القسم الأب', 'عدد المنتجات']} emptyText="لا توجد أقسام بعد" rows={rows.map((row) => [row.name, row.slug, row.parentName ?? '—', row.productsCount])} />
    </ModuleShell>
  );
}

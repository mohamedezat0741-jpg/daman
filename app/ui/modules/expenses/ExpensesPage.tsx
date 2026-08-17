import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '@ui/auth/AuthContext';
import type { ExpensesOverview } from '@shared/types/ipc';
import { ModuleShell, StatGrid, TableShell, formatMoney, formatDateTime } from '../common/ModuleShell'
import { StaffSessionHeader } from '../common/StaffSessionHeader'

export function ExpensesPage() {
  const queryClient = useQueryClient();
  const { session, hasPermission } = useAuth();
  const actorUserId = session?.user?.id ?? '';
  const canView = hasPermission('Expenses', 'view');
  const canCreateExpense = hasPermission('Expenses', 'create');
  const canCreateCategory = hasPermission('Expenses', 'create_category');

  const [categoryId, setCategoryId] = useState('');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [newCategoryName, setNewCategoryName] = useState('');
  const [status, setStatus] = useState('');

  const { data } = useQuery({
    queryKey: ['expenses'],
    enabled: canView,
    queryFn: async () => {
      const result = await window.daman.listExpenses();
      if (!result.ok) throw new Error(result.error);
      return result.data as ExpensesOverview;
    }
  });

  const selectedCategoryName = useMemo(() => (
    (data?.categories ?? []).find((category) => category.id === categoryId)?.name ?? '—'
  ), [data?.categories, categoryId]);

  useEffect(() => {
    if (!categoryId && (data?.categories?.[0]?.id ?? '')) setCategoryId(data.categories[0].id);
  }, [categoryId, data?.categories]);

  const createExpense = useMutation({
    mutationFn: async () => {
      if (!actorUserId) throw new Error('الجلسة الحالية غير صالحة. أعد تسجيل الدخول.');
      if (!categoryId) throw new Error('اختر بند المصروف أولًا');
      const parsedAmount = Number(amount);
      if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) throw new Error('قيمة المصروف يجب أن تكون أكبر من صفر');
      const result = await window.daman.createExpense({ categoryId, cashboxId: 'cashbox-main', amount: parsedAmount, note, userId: actorUserId });
      if (!result.ok) throw new Error(result.error);
      return result.data;
    },
    onSuccess: () => {
      setAmount('');
      setNote('');
      setStatus('تم تسجيل المصروف وربطه بالخزنة بنجاح');
      void queryClient.invalidateQueries({ queryKey: ['expenses'] });
      void queryClient.invalidateQueries({ queryKey: ['cashbox-overview'] });
      void queryClient.invalidateQueries({ queryKey: ['main-cashbox-overview'] });
    },
    onError: (error) => setStatus((error as Error).message)
  });

  const createCategory = useMutation({
    mutationFn: async () => {
      if (!actorUserId) throw new Error('الجلسة الحالية غير صالحة. أعد تسجيل الدخول.');
      const name = newCategoryName.trim();
      if (!name) throw new Error('اسم بند المصروف مطلوب');
      const result = await window.daman.createExpenseCategory({ name, userId: actorUserId });
      if (!result.ok) throw new Error(result.error);
      return result.data as { categoryId: string; name: string };
    },
    onSuccess: (payload) => {
      setNewCategoryName('');
      setCategoryId(payload.categoryId);
      setStatus(`تمت إضافة بند المصروف "${payload.name}" بنجاح`);
      void queryClient.invalidateQueries({ queryKey: ['expenses'] });
    },
    onError: (error) => setStatus((error as Error).message)
  });

  if (!canView) {
    return (
      <ModuleShell title="المصروفات" subtitle="الاطلاع على بنود المصروفات وحركاتها النقدية.">
        <div className="rounded-2xl border border-rose-900/60 bg-rose-950/40 p-4 text-sm text-rose-200">ليس لديك صلاحية عرض قسم المصروفات.</div>
      </ModuleShell>
    );
  }

  const categories = data?.categories ?? [];
  const safeCategoryId = categoryId || categories[0]?.id || '';

  return (
    <ModuleShell title="المصروفات" subtitle="تسجيل المصروفات وربطها مباشرة بحركة خزنة صحيحة، مع إمكانية إضافة بنود جديدة بدل الاكتفاء بالبنود المزروعة داخل النظام.">
      <StaffSessionHeader mode="financial" />
      <StatGrid items={[
        { label: 'عدد المصروفات', value: data?.summary.count ?? 0 },
        { label: 'إجمالي المصروفات', value: formatMoney(data?.summary.total ?? 0) },
        { label: 'عدد البنود', value: categories.length },
        { label: 'البند المختار', value: selectedCategoryName }
      ]} />

      <div className="mb-5 grid gap-4 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4">
          <div className="mb-3 text-sm font-semibold text-white">تسجيل مصروف</div>
          <div className="grid gap-3 md:grid-cols-4">
            <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={safeCategoryId} onChange={(e) => setCategoryId(e.target.value)} disabled={!canCreateExpense}>
              {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
            </select>
            <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="القيمة" value={amount} onChange={(e) => setAmount(e.target.value)} disabled={!canCreateExpense} />
            <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="ملاحظة" value={note} onChange={(e) => setNote(e.target.value)} disabled={!canCreateExpense} />
            <button onClick={() => createExpense.mutate()} disabled={!canCreateExpense || createExpense.isPending} className="rounded-xl bg-emerald-600 px-4 py-2 font-bold text-white hover:bg-emerald-500 disabled:cursor-not-allowed disabled:bg-slate-700">
              {createExpense.isPending ? 'جارٍ الحفظ' : 'تسجيل المصروف'}
            </button>
          </div>
          {!canCreateExpense && <div className="mt-3 text-xs text-amber-300">ليس لديك صلاحية تسجيل مصروف جديد.</div>}
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4">
          <div className="mb-3 text-sm font-semibold text-white">إضافة بند مصروف جديد</div>
          <div className="grid gap-3 md:grid-cols-[1fr_auto]">
            <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="مثال: كهرباء - صيانة - إيجار فرع جديد" value={newCategoryName} onChange={(e) => setNewCategoryName(e.target.value)} disabled={!canCreateCategory} />
            <button onClick={() => createCategory.mutate()} disabled={!canCreateCategory || createCategory.isPending} className="rounded-xl bg-sky-600 px-4 py-2 font-bold text-white hover:bg-sky-500 disabled:cursor-not-allowed disabled:bg-slate-700">
              {createCategory.isPending ? 'جارٍ الإضافة' : 'إضافة بند'}
            </button>
          </div>
          <div className="mt-3 text-xs text-slate-400">البند الجديد يظهر فورًا في قائمة المصروفات ويمكن استخدامه مباشرة بدل الاكتفاء ببنود النظام الجاهزة.</div>
          {!canCreateCategory && <div className="mt-2 text-xs text-amber-300">ليس لديك صلاحية إضافة بند مصروف جديد.</div>}
        </div>
      </div>

      {status && <div className="mb-4 rounded-xl border border-slate-800 bg-slate-950 p-3 text-sm text-slate-300">{status}</div>}

      <TableShell headers={['الفئة', 'الخزنة', 'القيمة', 'الملاحظة', 'التاريخ']} emptyText="لا توجد مصروفات" rows={(data?.items ?? []).map((row) => [row.categoryName, row.cashboxName, formatMoney(row.amount), row.note ?? '—', formatDateTime(row.createdAt)])} />
    </ModuleShell>
  );
}

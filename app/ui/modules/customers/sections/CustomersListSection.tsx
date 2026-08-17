import { TableShell, formatMoney } from '../../common/ModuleShell';
import type { CustomerActivityState, CustomerBalanceState, CustomerLoyaltyState, CustomersListResponse } from '@shared/types/ipc';
import type { CustomerRow } from '../shared';

export type CustomersListSectionProps = {
  customers: CustomerRow[];
  isLoading: boolean;
  search: string;
  filterType: string;
  balanceState: CustomerBalanceState;
  activity: CustomerActivityState;
  loyaltyState: CustomerLoyaltyState;
  page: number;
  pageSize: number;
  totalPages: number;
  totalCustomers: number;
  onSearchChange: (value: string) => void;
  onFilterTypeChange: (value: string) => void;
  onBalanceStateChange: (value: CustomerBalanceState) => void;
  onActivityChange: (value: CustomerActivityState) => void;
  onLoyaltyStateChange: (value: CustomerLoyaltyState) => void;
  onPageSizeChange: (value: number) => void;
  onPreviousPage: () => void;
  onNextPage: () => void;
  onSelectCustomer: (row: CustomerRow) => void;
  onStartEdit: (row: CustomerRow) => void;
  onToggleActive: (row: CustomersListResponse['items'][number]) => void;
};

export function CustomersListSection(props: CustomersListSectionProps) {
  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4">
      <div className="mb-4 text-lg font-bold">قائمة العملاء</div>
      <div className="mb-3 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 xl:col-span-2" placeholder="ابحث بالاسم أو الكود أو الهاتف" value={props.search} onChange={(event) => props.onSearchChange(event.target.value)} />
        <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={props.filterType} onChange={(event) => props.onFilterTypeChange(event.target.value)}><option value="all">كل التصنيفات</option><option value="retail">تجزئة</option><option value="vip">VIP</option><option value="wholesale">جملة</option></select>
        <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={props.balanceState} onChange={(event) => props.onBalanceStateChange(event.target.value as CustomerBalanceState)}><option value="all">كل الأرصدة</option><option value="debt">مديونية</option><option value="credit">رصيد دائن</option><option value="zero">رصيد صفر</option></select>
        <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={props.activity} onChange={(event) => props.onActivityChange(event.target.value as CustomerActivityState)}><option value="all">كل الحالات</option><option value="active">نشط</option><option value="inactive">موقوف</option></select>
        <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={props.loyaltyState} onChange={(event) => props.onLoyaltyStateChange(event.target.value as CustomerLoyaltyState)}><option value="all">كل الولاء</option><option value="has_points">لديه نقاط</option><option value="no_points">بدون نقاط</option></select>
      </div>
      <TableShell
        headers={['الاسم', 'الكود', 'الرصيد', 'النقاط', 'إجراءات']}
        emptyText={props.isLoading ? 'جارٍ تحميل العملاء...' : 'لا يوجد عملاء'}
        rows={props.customers.map((row) => [
          <button key={`${row.id}-open`} onClick={() => props.onSelectCustomer(row)} className="text-right font-bold text-emerald-300 hover:underline">{row.name}</button>,
          row.code,
          formatMoney(Number(row.balance || 0)),
          row.loyaltyPoints,
          <div key={`${row.id}-actions`} className="flex flex-wrap gap-2">
            <button onClick={() => props.onStartEdit(row)} className="rounded-xl border border-slate-700 px-3 py-1 text-xs">تعديل</button>
            <button onClick={() => props.onToggleActive({ ...row, isActive: row.isActive !== 0 })} className="rounded-xl border border-amber-700 px-3 py-1 text-xs text-amber-200">{row.isActive === 0 ? 'تفعيل' : 'إيقاف'}</button>
          </div>
        ])}
      />
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-sm text-slate-400">
        <div>صفحة {props.page} من {props.totalPages} — إجمالي النتائج {props.totalCustomers}</div>
        <div className="flex items-center gap-2">
          <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm" value={props.pageSize} onChange={(event) => props.onPageSizeChange(Number(event.target.value))}>
            <option value={25}>25</option>
            <option value={50}>50</option>
            <option value={100}>100</option>
          </select>
          <button disabled={props.page <= 1} onClick={props.onPreviousPage} className="rounded-xl border border-slate-700 px-3 py-2 disabled:opacity-40">السابق</button>
          <button disabled={props.page >= props.totalPages} onClick={props.onNextPage} className="rounded-xl border border-slate-700 px-3 py-2 disabled:opacity-40">التالي</button>
        </div>
      </div>
    </div>
  );
}

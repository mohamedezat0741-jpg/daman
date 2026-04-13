import type { ChangeEvent } from 'react';

export type CustomerFormSectionProps = {
  editingCustomerId: string;
  code: string;
  name: string;
  phone: string;
  whatsapp: string;
  openingBalance: string;
  openingPoints: string;
  customerType: string;
  creditLimit: string;
  autoBlockOnLimit: boolean;
  notes: string;
  tagsText: string;
  isSaving: boolean;
  onReset: () => void;
  onSave: () => void;
  setCode: (value: string) => void;
  setName: (value: string) => void;
  setPhone: (value: string) => void;
  setWhatsapp: (value: string) => void;
  setOpeningBalance: (value: string) => void;
  setOpeningPoints: (value: string) => void;
  setCustomerType: (value: string) => void;
  setCreditLimit: (value: string) => void;
  setAutoBlockOnLimit: (value: boolean) => void;
  setNotes: (value: string) => void;
  setTagsText: (value: string) => void;
};

export function CustomerFormSection(props: CustomerFormSectionProps) {
  const handleInput = (setter: (value: string) => void) => (event: ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setter(event.target.value);

  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4">
      <div className="mb-4 flex items-center justify-between">
        <h3 className="text-lg font-bold">{props.editingCustomerId ? 'تعديل عميل' : 'إضافة عميل'}</h3>
        {props.editingCustomerId ? <button onClick={props.onReset} className="rounded-xl border border-slate-700 px-3 py-2 text-sm">إلغاء التعديل</button> : null}
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="كود العميل" value={props.code} onChange={handleInput(props.setCode)} />
        <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="اسم العميل" value={props.name} onChange={handleInput(props.setName)} />
        <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="الهاتف" value={props.phone} onChange={handleInput(props.setPhone)} />
        <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="واتساب" value={props.whatsapp} onChange={handleInput(props.setWhatsapp)} />
        <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={props.customerType} onChange={handleInput(props.setCustomerType)}><option value="retail">تجزئة</option><option value="vip">VIP</option><option value="wholesale">جملة</option></select>
        <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="الحد الائتماني" type="number" step="0.01" value={props.creditLimit} onChange={handleInput(props.setCreditLimit)} />
        <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 md:col-span-2" placeholder="الملاحظات" value={props.notes} onChange={handleInput(props.setNotes)} />
        <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 md:col-span-2" placeholder="الوسوم (مفصولة بفاصلة)" value={props.tagsText} onChange={handleInput(props.setTagsText)} />
        {!props.editingCustomerId ? <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="رصيد افتتاحي" type="number" step="0.01" value={props.openingBalance} onChange={handleInput(props.setOpeningBalance)} /> : null}
        {!props.editingCustomerId ? <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="نقاط افتتاحية" type="number" value={props.openingPoints} onChange={handleInput(props.setOpeningPoints)} /> : null}
        <label className="md:col-span-2 flex items-center gap-2 text-sm text-slate-300"><input type="checkbox" checked={props.autoBlockOnLimit} onChange={(event) => props.setAutoBlockOnLimit(event.target.checked)} /> إيقاف العميل تلقائيًا عند تجاوز الحد الائتماني</label>
      </div>
      <button disabled={props.isSaving} onClick={props.onSave} className="mt-4 rounded-xl bg-emerald-600 px-4 py-2 font-bold text-white disabled:opacity-50">
        {props.editingCustomerId ? 'حفظ التعديل' : 'إنشاء العميل'}
      </button>
    </div>
  );
}

import type { ReactNode } from 'react';
import type { ProductCatalogMutateInput } from '@shared/types/ipc';
import { ProductCompatibilityPanel } from './ProductCompatibilityPanel';

type CategoryOption = { id: string; name: string };

type ProductsEditorSectionProps = {
  mode: 'create' | 'edit';
  form: ProductCatalogMutateInput;
  categories: CategoryOption[];
  busy: boolean;
  onChange: <K extends keyof ProductCatalogMutateInput>(key: K, value: ProductCatalogMutateInput[K]) => void;
  onSave: () => void;
  onCancel: () => void;
};

function textInput(value: unknown) {
  return value == null ? '' : String(value);
}

const inputClass = 'w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2';

// Local presentational helper: a small label above each field. No new files, no behavior.
function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="text-xs text-slate-400">{label}</span>
      {children}
    </label>
  );
}

export function ProductsEditorSection({ mode, form, categories, busy, onChange, onSave, onCancel }: ProductsEditorSectionProps) {
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/60 p-4">
      <div className="my-6 flex max-h-[90vh] w-full max-w-5xl flex-col rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl">
        <div className="flex items-center justify-between gap-3 border-b border-slate-800 p-4">
          <div>
            <h3 className="text-lg font-bold">{mode === 'create' ? 'إضافة منتج جديد' : 'تعديل بيانات المنتج'}</h3>
            <p className="text-sm text-slate-400">{mode === 'create' ? 'أدخل بيانات المنتج الجديد ضمن أقسام واضحة.' : 'حدّث بيانات المنتج ضمن أقسام واضحة.'}</p>
          </div>
          <button className="rounded-xl border border-slate-700 px-4 py-2 text-sm" onClick={onCancel}>إغلاق</button>
        </div>

        <div className="overflow-y-auto p-5">
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            <div className="space-y-3 rounded-2xl border border-slate-800 bg-slate-950 p-4">
              <div className="font-semibold text-slate-200">الهوية الأساسية</div>
              <Field label="SKU"><input className={inputClass} placeholder="SKU" value={textInput(form.sku)} onChange={(e) => onChange('sku', e.target.value)} /></Field>
              <Field label="اسم المنتج"><input className={inputClass} placeholder="اسم المنتج" value={textInput(form.name)} onChange={(e) => onChange('name', e.target.value)} /></Field>
              <Field label="اسم مختصر"><input className={inputClass} placeholder="اسم مختصر" value={textInput(form.shortName)} onChange={(e) => onChange('shortName', e.target.value)} /></Field>
              <Field label="القسم">
                <select className={inputClass} value={textInput(form.categoryId)} onChange={(e) => onChange('categoryId', e.target.value)}>
                  <option value="">اختر القسم</option>
                  {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
                </select>
              </Field>
              <Field label="نوع المنتج">
                <select className={inputClass} value={textInput(form.productType || 'standard')} onChange={(e) => onChange('productType', e.target.value)}>
                  <option value="standard">منتج عادي</option>
                  <option value="perfume">عطر</option>
                  <option value="service">خدمة</option>
                  <option value="accessory">إكسسوار</option>
                </select>
              </Field>
              <Field label="البراند"><input className={inputClass} placeholder="البراند" value={textInput(form.brandName)} onChange={(e) => onChange('brandName', e.target.value)} /></Field>
              <Field label="المورد"><input className={inputClass} placeholder="المورد" value={textInput(form.supplierName)} onChange={(e) => onChange('supplierName', e.target.value)} /></Field>
            </div>

            <div className="space-y-3 rounded-2xl border border-slate-800 bg-slate-950 p-4">
              <div className="font-semibold text-slate-200">التسعير والمخزون</div>
              <Field label="سعر البيع"><input className={inputClass} placeholder="سعر البيع" type="number" value={textInput(form.priceRetail)} onChange={(e) => onChange('priceRetail', Number(e.target.value || 0))} /></Field>
              <Field label="سعر الجملة"><input className={inputClass} placeholder="سعر الجملة" type="number" value={textInput(form.priceWholesale)} onChange={(e) => onChange('priceWholesale', Number(e.target.value || 0))} /></Field>
              <Field label="سعر التكلفة"><input className={inputClass} placeholder="سعر التكلفة" type="number" value={textInput(form.costPrice)} onChange={(e) => onChange('costPrice', Number(e.target.value || 0))} /></Field>
              <Field label="نسبة الضريبة %"><input className={inputClass} placeholder="نسبة الضريبة" type="number" value={textInput(form.taxRate)} onChange={(e) => onChange('taxRate', Number(e.target.value || 0))} /></Field>
              <Field label="الحد الأدنى للمخزون"><input className={inputClass} placeholder="الحد الأدنى للمخزون" type="number" value={textInput(form.minStock)} onChange={(e) => onChange('minStock', Number(e.target.value || 0))} /></Field>
              <Field label="كمية إعادة الطلب"><input className={inputClass} placeholder="كمية إعادة الطلب" type="number" value={textInput(form.reorderQty)} onChange={(e) => onChange('reorderQty', Number(e.target.value || 0))} /></Field>
              {mode === 'create' ? <Field label="الرصيد الافتتاحي"><input className={inputClass} placeholder="الرصيد الافتتاحي" type="number" value={textInput(form.openingQty)} onChange={(e) => onChange('openingQty', Number(e.target.value || 0))} /></Field> : null}
              <Field label="مكان الرف"><input className={inputClass} placeholder="مكان الرف" value={textInput(form.shelfCode)} onChange={(e) => onChange('shelfCode', e.target.value)} /></Field>
            </div>

            <div className="space-y-3 rounded-2xl border border-slate-800 bg-slate-950 p-4">
              <div className="font-semibold text-slate-200">الوحدات والباركود</div>
              <Field label="وحدة البيع"><input className={inputClass} placeholder="وحدة البيع" value={textInput(form.unitName)} onChange={(e) => onChange('unitName', e.target.value)} /></Field>
              <Field label="وحدة الشراء"><input className={inputClass} placeholder="وحدة الشراء" value={textInput(form.purchaseUnitName)} onChange={(e) => onChange('purchaseUnitName', e.target.value)} /></Field>
              <Field label="وحدة الصرف/البيع"><input className={inputClass} placeholder="وحدة الصرف/البيع" value={textInput(form.saleUnitName)} onChange={(e) => onChange('saleUnitName', e.target.value)} /></Field>
              <Field label="الباركود الأساسي"><input className={inputClass} placeholder="الباركود الأساسي" value={textInput(form.barcode)} onChange={(e) => onChange('barcode', e.target.value)} /></Field>
              <Field label="باركود بديل"><input className={inputClass} placeholder="باركود بديل" value={textInput(form.alternateBarcode)} onChange={(e) => onChange('alternateBarcode', e.target.value)} /></Field>
              <Field label="حجم الوحدة"><input className={inputClass} placeholder="حجم الوحدة" type="number" value={textInput(form.unitSizeValue)} onChange={(e) => onChange('unitSizeValue', Number(e.target.value || 0))} /></Field>
              <Field label="الوحدة (ml/g)"><input className={inputClass} placeholder="الوحدة ml/g" value={textInput(form.unitSizeUnit)} onChange={(e) => onChange('unitSizeUnit', e.target.value)} /></Field>
              <Field label="عدد الوحدات بالعبوة"><input className={inputClass} placeholder="عدد الوحدات" type="number" value={textInput(form.packageUnitsCount)} onChange={(e) => onChange('packageUnitsCount', Number(e.target.value || 1))} /></Field>
              <Field label="بلد المنشأ"><input className={inputClass} placeholder="بلد المنشأ" value={textInput(form.originCountry)} onChange={(e) => onChange('originCountry', e.target.value)} /></Field>
            </div>
          </div>

          <div className="mt-4 rounded-2xl border border-slate-800 bg-slate-950 p-4">
            <div className="mb-3 font-semibold text-slate-200">السياسات والملاحظات</div>
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-5">
              <label className="flex items-center gap-2 rounded-xl border border-slate-800 px-3 py-2"><input type="checkbox" checked={Boolean(form.requiresExpiry)} onChange={(e) => onChange('requiresExpiry', e.target.checked)} /> يحتاج صلاحية</label>
              <label className="flex items-center gap-2 rounded-xl border border-slate-800 px-3 py-2"><input type="checkbox" checked={Boolean(form.requiresBatchNo)} onChange={(e) => onChange('requiresBatchNo', e.target.checked)} /> يحتاج باتش</label>
              <label className="flex items-center gap-2 rounded-xl border border-slate-800 px-3 py-2"><input type="checkbox" checked={Boolean(form.allowPriceOverride)} onChange={(e) => onChange('allowPriceOverride', e.target.checked)} /> يسمح بتعديل السعر</label>
              <label className="flex items-center gap-2 rounded-xl border border-slate-800 px-3 py-2"><input type="checkbox" checked={Boolean(form.isFeatured)} onChange={(e) => onChange('isFeatured', e.target.checked)} /> منتج مميز</label>
              <label className="flex items-center gap-2 rounded-xl border border-slate-800 px-3 py-2"><input type="checkbox" checked={form.isActive !== false} onChange={(e) => onChange('isActive', e.target.checked)} /> نشط</label>
            </div>
            <div className="mt-3">
              <Field label="ملاحظات المنتج"><textarea className="min-h-[96px] w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="ملاحظات المنتج" value={textInput(form.notes)} onChange={(e) => onChange('notes', e.target.value)} /></Field>
            </div>
          </div>

          <ProductCompatibilityPanel mode={mode} productId={form.productId} />
        </div>

        <div className="flex justify-end gap-2 border-t border-slate-800 p-4">
          <button className="rounded-xl border border-slate-700 px-4 py-2" onClick={onCancel}>إلغاء</button>
          <button className="rounded-xl bg-emerald-600 px-5 py-2 font-bold text-white disabled:opacity-60" onClick={onSave} disabled={busy}>
            {busy ? 'جارٍ الحفظ...' : mode === 'create' ? 'حفظ المنتج' : 'حفظ التعديلات'}
          </button>
        </div>
      </div>
    </div>
  );
}

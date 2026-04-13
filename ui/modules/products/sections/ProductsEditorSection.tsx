import type { ProductCatalogMutateInput } from '@shared/types/ipc';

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

export function ProductsEditorSection({ mode, form, categories, busy, onChange, onSave, onCancel }: ProductsEditorSectionProps) {
  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
      <div className="mb-4 flex items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-bold">{mode === 'create' ? 'إضافة منتج جديد' : 'تعديل بيانات المنتج'}</h3>
          <p className="text-sm text-slate-400">تمت إعادة هيكلة بيانات المنتج لتشمل الحقول التي يحتاجها النظام فعلاً بدل شاشة ناقصة.</p>
        </div>
        <button className="rounded-xl border border-slate-700 px-4 py-2 text-sm" onClick={onCancel}>إلغاء</button>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-3 rounded-2xl border border-slate-800 bg-slate-950 p-4">
          <div className="font-semibold text-slate-200">الهوية الأساسية</div>
          <input className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="SKU" value={textInput(form.sku)} onChange={(e) => onChange('sku', e.target.value)} />
          <input className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="اسم المنتج" value={textInput(form.name)} onChange={(e) => onChange('name', e.target.value)} />
          <input className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="اسم مختصر" value={textInput(form.shortName)} onChange={(e) => onChange('shortName', e.target.value)} />
          <select className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={textInput(form.categoryId)} onChange={(e) => onChange('categoryId', e.target.value)}>
            <option value="">اختر القسم</option>
            {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
          </select>
          <select className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={textInput(form.productType || 'standard')} onChange={(e) => onChange('productType', e.target.value)}>
            <option value="standard">منتج عادي</option>
            <option value="perfume">عطر</option>
            <option value="service">خدمة</option>
            <option value="accessory">إكسسوار</option>
          </select>
          <input className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="البراند" value={textInput(form.brandName)} onChange={(e) => onChange('brandName', e.target.value)} />
          <input className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="المورد" value={textInput(form.supplierName)} onChange={(e) => onChange('supplierName', e.target.value)} />
        </div>

        <div className="space-y-3 rounded-2xl border border-slate-800 bg-slate-950 p-4">
          <div className="font-semibold text-slate-200">التسعير والمخزون</div>
          <input className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="سعر البيع" type="number" value={textInput(form.priceRetail)} onChange={(e) => onChange('priceRetail', Number(e.target.value || 0))} />
          <input className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="سعر الجملة" type="number" value={textInput(form.priceWholesale)} onChange={(e) => onChange('priceWholesale', Number(e.target.value || 0))} />
          <input className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="سعر التكلفة" type="number" value={textInput(form.costPrice)} onChange={(e) => onChange('costPrice', Number(e.target.value || 0))} />
          <input className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="نسبة الضريبة" type="number" value={textInput(form.taxRate)} onChange={(e) => onChange('taxRate', Number(e.target.value || 0))} />
          <input className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="الحد الأدنى للمخزون" type="number" value={textInput(form.minStock)} onChange={(e) => onChange('minStock', Number(e.target.value || 0))} />
          <input className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="كمية إعادة الطلب" type="number" value={textInput(form.reorderQty)} onChange={(e) => onChange('reorderQty', Number(e.target.value || 0))} />
          {mode === 'create' ? <input className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="الرصيد الافتتاحي" type="number" value={textInput(form.openingQty)} onChange={(e) => onChange('openingQty', Number(e.target.value || 0))} /> : null}
          <input className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="مكان الرف" value={textInput(form.shelfCode)} onChange={(e) => onChange('shelfCode', e.target.value)} />
        </div>

        <div className="space-y-3 rounded-2xl border border-slate-800 bg-slate-950 p-4">
          <div className="font-semibold text-slate-200">الوحدات والباركود</div>
          <input className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="وحدة البيع" value={textInput(form.unitName)} onChange={(e) => onChange('unitName', e.target.value)} />
          <input className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="وحدة الشراء" value={textInput(form.purchaseUnitName)} onChange={(e) => onChange('purchaseUnitName', e.target.value)} />
          <input className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="وحدة الصرف/البيع" value={textInput(form.saleUnitName)} onChange={(e) => onChange('saleUnitName', e.target.value)} />
          <input className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="الباركود الأساسي" value={textInput(form.barcode)} onChange={(e) => onChange('barcode', e.target.value)} />
          <input className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="باركود بديل" value={textInput(form.alternateBarcode)} onChange={(e) => onChange('alternateBarcode', e.target.value)} />
          <div className="grid gap-3 md:grid-cols-3">
            <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="حجم الوحدة" type="number" value={textInput(form.unitSizeValue)} onChange={(e) => onChange('unitSizeValue', Number(e.target.value || 0))} />
            <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="الوحدة ml/g" value={textInput(form.unitSizeUnit)} onChange={(e) => onChange('unitSizeUnit', e.target.value)} />
            <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="عدد الوحدات" type="number" value={textInput(form.packageUnitsCount)} onChange={(e) => onChange('packageUnitsCount', Number(e.target.value || 1))} />
          </div>
          <input className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="بلد المنشأ" value={textInput(form.originCountry)} onChange={(e) => onChange('originCountry', e.target.value)} />
        </div>
      </div>

      <div className="mt-4 rounded-2xl border border-slate-800 bg-slate-950 p-4">
        <div className="mb-3 font-semibold text-slate-200">سياسات المنتج</div>
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-5">
          <label className="flex items-center gap-2 rounded-xl border border-slate-800 px-3 py-2"><input type="checkbox" checked={Boolean(form.requiresExpiry)} onChange={(e) => onChange('requiresExpiry', e.target.checked)} /> يحتاج صلاحية</label>
          <label className="flex items-center gap-2 rounded-xl border border-slate-800 px-3 py-2"><input type="checkbox" checked={Boolean(form.requiresBatchNo)} onChange={(e) => onChange('requiresBatchNo', e.target.checked)} /> يحتاج باتش</label>
          <label className="flex items-center gap-2 rounded-xl border border-slate-800 px-3 py-2"><input type="checkbox" checked={Boolean(form.allowPriceOverride)} onChange={(e) => onChange('allowPriceOverride', e.target.checked)} /> يسمح بتعديل السعر</label>
          <label className="flex items-center gap-2 rounded-xl border border-slate-800 px-3 py-2"><input type="checkbox" checked={Boolean(form.isFeatured)} onChange={(e) => onChange('isFeatured', e.target.checked)} /> منتج مميز</label>
          <label className="flex items-center gap-2 rounded-xl border border-slate-800 px-3 py-2"><input type="checkbox" checked={form.isActive !== false} onChange={(e) => onChange('isActive', e.target.checked)} /> نشط</label>
        </div>
        <textarea className="mt-3 min-h-[96px] w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="ملاحظات المنتج" value={textInput(form.notes)} onChange={(e) => onChange('notes', e.target.value)} />
      </div>

      <div className="mt-4 flex justify-end gap-2">
        <button className="rounded-xl border border-slate-700 px-4 py-2" onClick={onCancel}>إغلاق</button>
        <button className="rounded-xl bg-emerald-600 px-5 py-2 font-bold text-white disabled:opacity-60" onClick={onSave} disabled={busy}>
          {busy ? 'جارٍ الحفظ...' : mode === 'create' ? 'حفظ المنتج' : 'حفظ التعديلات'}
        </button>
      </div>
    </div>
  );
}

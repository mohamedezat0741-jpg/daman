import type { PerfumeBrandRow, PerfumeItemRow, PerfumeSizeRow } from '@shared/types/ipc';
import { AlertPanel, TableShell, formatMoney } from '../../common/ModuleShell';
import { actionButton } from '../shared';

type ListSectionProps = {
  editingBrandId: string;
  brandCode: string;
  setBrandCode: (value: string) => void;
  brandName: string;
  setBrandName: (value: string) => void;
  brandOriginCountry: string;
  setBrandOriginCountry: (value: string) => void;
  brandNotes: string;
  setBrandNotes: (value: string) => void;
  brandIsActive: boolean;
  setBrandIsActive: (value: boolean) => void;
  resetBrandForm: () => void;
  saveBrand: { mutate: () => void };
  brands: PerfumeBrandRow[];
  setEditingBrandId: (value: string) => void;

  editingPerfumeId: string;
  perfumeCode: string;
  setPerfumeCode: (value: string) => void;
  perfumeName: string;
  setPerfumeName: (value: string) => void;
  perfumeBrandId: string;
  setPerfumeBrandId: (value: string) => void;
  perfumeCategory: string;
  setPerfumeCategory: (value: string) => void;
  perfumeFragranceFamily: string;
  setPerfumeFragranceFamily: (value: string) => void;
  perfumeConcentrationType: string;
  setPerfumeConcentrationType: (value: string) => void;
  perfumeGenderTarget: string;
  setPerfumeGenderTarget: (value: string) => void;
  perfumeLaunchYear: string;
  setPerfumeLaunchYear: (value: string) => void;
  perfumeNotes: string;
  setPerfumeNotes: (value: string) => void;
  perfumeIsActive: boolean;
  setPerfumeIsActive: (value: boolean) => void;
  perfumes: PerfumeItemRow[];
  resetPerfumeForm: () => void;
  savePerfume: { mutate: () => void };
  deletePerfume: { mutate: (perfumeId: string) => void };
  togglePerfumeActive: { mutate: (input: { perfumeId: string; isActive: boolean }) => void };

  editingSizeId: string;
  sizePerfumeId: string;
  setSizePerfumeId: (value: string) => void;
  sizeMl: string;
  setSizeMl: (value: string) => void;
  sizePrice: string;
  setSizePrice: (value: string) => void;
  sizeBottleCost: string;
  setSizeBottleCost: (value: string) => void;
  sizeSprayerCost: string;
  setSizeSprayerCost: (value: string) => void;
  sizeCapCost: string;
  setSizeCapCost: (value: string) => void;
  sizeBoxCost: string;
  setSizeBoxCost: (value: string) => void;
  sizeLabelCost: string;
  setSizeLabelCost: (value: string) => void;
  sizeBarcode: string;
  setSizeBarcode: (value: string) => void;
  resetSizeForm: () => void;
  saveSize: { mutate: () => void };
  sizes: PerfumeSizeRow[];
  setEditingPerfumeId: (value: string) => void;
  setEditingSizeId: (value: string) => void;
  deleteSize: { mutate: (sizeId: string) => void };
  canManageCatalog: boolean;
};

export function ListSection(props: ListSectionProps) {
  const {
    editingBrandId,
    brandCode,
    setBrandCode,
    brandName,
    setBrandName,
    brandOriginCountry,
    setBrandOriginCountry,
    brandNotes,
    setBrandNotes,
    brandIsActive,
    setBrandIsActive,
    resetBrandForm,
    saveBrand,
    brands,
    setEditingBrandId,
    editingPerfumeId,
    perfumeCode,
    setPerfumeCode,
    perfumeName,
    setPerfumeName,
    perfumeBrandId,
    setPerfumeBrandId,
    perfumeCategory,
    setPerfumeCategory,
    perfumeFragranceFamily,
    setPerfumeFragranceFamily,
    perfumeConcentrationType,
    setPerfumeConcentrationType,
    perfumeGenderTarget,
    setPerfumeGenderTarget,
    perfumeLaunchYear,
    setPerfumeLaunchYear,
    perfumeNotes,
    setPerfumeNotes,
    perfumeIsActive,
    setPerfumeIsActive,
    perfumes,
    resetPerfumeForm,
    savePerfume,
    deletePerfume,
    togglePerfumeActive,
    editingSizeId,
    sizePerfumeId,
    setSizePerfumeId,
    sizeMl,
    setSizeMl,
    sizePrice,
    setSizePrice,
    sizeBottleCost,
    setSizeBottleCost,
    sizeSprayerCost,
    setSizeSprayerCost,
    sizeCapCost,
    setSizeCapCost,
    sizeBoxCost,
    setSizeBoxCost,
    sizeLabelCost,
    setSizeLabelCost,
    sizeBarcode,
    setSizeBarcode,
    resetSizeForm,
    saveSize,
    sizes,
    setEditingPerfumeId,
    setEditingSizeId,
    deleteSize,
    canManageCatalog
  } = props;

  return (
    <div className="grid gap-5 xl:grid-cols-[1.15fr_1fr]">
      <div className="space-y-4 rounded-2xl border border-slate-800 bg-slate-950 p-4">
        <h3 className="text-lg font-bold">إعادة هيكلة بيانات قسم العطور</h3>
        {!canManageCatalog ? (
          <AlertPanel tone="warning">لديك صلاحية مشاهدة كتالوج العطور فقط. التعديل والإنشاء والأرشفة والحذف مقفلة عليك.</AlertPanel>
        ) : null}

        {canManageCatalog ? (
          <>
            <div className="rounded-xl border border-slate-800 p-3">
              <div className="mb-3 flex items-center justify-between">
                <div className="font-bold">{editingBrandId ? 'تعديل براند' : 'إضافة براند'}</div>
                {editingBrandId ? actionButton('إلغاء', resetBrandForm) : null}
              </div>
              <div className="grid gap-3 md:grid-cols-2">
                <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="كود البراند" value={brandCode} onChange={(e) => setBrandCode(e.target.value)} />
                <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="اسم البراند" value={brandName} onChange={(e) => setBrandName(e.target.value)} />
                <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="بلد المنشأ" value={brandOriginCountry} onChange={(e) => setBrandOriginCountry(e.target.value)} />
                <label className="flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2"><input type="checkbox" checked={brandIsActive} onChange={(e) => setBrandIsActive(e.target.checked)} /> نشط</label>
                <textarea className="min-h-[84px] rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 md:col-span-2" placeholder="ملاحظات البراند" value={brandNotes} onChange={(e) => setBrandNotes(e.target.value)} />
              </div>
              <button className="mt-3 rounded-xl bg-sky-600 px-4 py-2 font-bold text-white" onClick={() => saveBrand.mutate()}>{editingBrandId ? 'حفظ البراند' : 'إضافة البراند'}</button>
            </div>

            <div className="rounded-xl border border-slate-800 p-3">
              <div className="mb-3 flex items-center justify-between">
                <div className="font-bold">{editingPerfumeId ? 'تعديل عطر' : 'إضافة عطر'}</div>
                {editingPerfumeId ? actionButton('إلغاء', resetPerfumeForm) : null}
              </div>
              <div className="grid gap-3 md:grid-cols-2">
                <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="كود العطر" value={perfumeCode} onChange={(e) => setPerfumeCode(e.target.value)} />
                <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="اسم العطر" value={perfumeName} onChange={(e) => setPerfumeName(e.target.value)} />
                <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={perfumeBrandId} onChange={(e) => setPerfumeBrandId(e.target.value)}>
                  <option value="">بدون براند</option>
                  {brands.map((brand) => <option key={brand.id} value={brand.id}>{brand.name}</option>)}
                </select>
                <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="التصنيف التجاري" value={perfumeCategory} onChange={(e) => setPerfumeCategory(e.target.value)} />
                <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="العائلة العطرية" value={perfumeFragranceFamily} onChange={(e) => setPerfumeFragranceFamily(e.target.value)} />
                <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="التركيز EDP/EDT" value={perfumeConcentrationType} onChange={(e) => setPerfumeConcentrationType(e.target.value)} />
                <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="الفئة المستهدفة" value={perfumeGenderTarget} onChange={(e) => setPerfumeGenderTarget(e.target.value)} />
                <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="سنة الإطلاق" value={perfumeLaunchYear} onChange={(e) => setPerfumeLaunchYear(e.target.value)} />
                <label className="flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 md:col-span-2"><input type="checkbox" checked={perfumeIsActive} onChange={(e) => setPerfumeIsActive(e.target.checked)} /> العطر نشط ومتاح للاستخدام</label>
                <textarea className="min-h-[84px] rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 md:col-span-2" placeholder="ملاحظات العطر" value={perfumeNotes} onChange={(e) => setPerfumeNotes(e.target.value)} />
              </div>
              <button className="mt-3 rounded-xl bg-emerald-600 px-4 py-2 font-bold text-white" onClick={() => savePerfume.mutate()}>{editingPerfumeId ? 'حفظ التعديل' : 'إضافة العطر'}</button>
            </div>

            <div className="rounded-xl border border-slate-800 p-3">
              <div className="mb-3 flex items-center justify-between">
                <div className="font-bold">{editingSizeId ? 'تعديل حجم بيع' : 'إضافة حجم بيع مرتبط بالمنتج'}</div>
                {editingSizeId ? actionButton('إلغاء', resetSizeForm) : null}
              </div>
              <div className="grid gap-3 md:grid-cols-2">
                <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 md:col-span-2" value={sizePerfumeId} onChange={(e) => setSizePerfumeId(e.target.value)}>
                  <option value="">اختر العطر للحجم</option>
                  {perfumes.map((perfume) => <option key={perfume.id} value={perfume.id}>{perfume.name}</option>)}
                </select>
                <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="الحجم ml" value={sizeMl} onChange={(e) => setSizeMl(e.target.value)} />
                <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="السعر" value={sizePrice} onChange={(e) => setSizePrice(e.target.value)} />
                <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="تكلفة الزجاجة" value={sizeBottleCost} onChange={(e) => setSizeBottleCost(e.target.value)} />
                <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="تكلفة الرشاش" value={sizeSprayerCost} onChange={(e) => setSizeSprayerCost(e.target.value)} />
                <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="تكلفة الغطاء" value={sizeCapCost} onChange={(e) => setSizeCapCost(e.target.value)} />
                <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="تكلفة العلبة الخارجية" value={sizeBoxCost} onChange={(e) => setSizeBoxCost(e.target.value)} />
                <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="تكلفة الملصق" value={sizeLabelCost} onChange={(e) => setSizeLabelCost(e.target.value)} />
                <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 md:col-span-2" placeholder="الباركود" value={sizeBarcode} onChange={(e) => setSizeBarcode(e.target.value)} />
              </div>
              <button className="mt-3 rounded-xl bg-fuchsia-600 px-4 py-2 font-bold text-white" onClick={() => saveSize.mutate()}>{editingSizeId ? 'حفظ الحجم' : 'إضافة الحجم'}</button>
            </div>
          </>
        ) : null}
      </div>

      <div className="space-y-5">
        <div>
          <h3 className="mb-3 text-lg font-bold">البراندات</h3>
          <TableShell
            headers={['الكود', 'الاسم', 'المنشأ', 'الحالة', 'إجراءات']}
            emptyText="لا توجد براندات"
            rows={brands.map((brand) => [
              brand.code || '—',
              <div key={brand.id} className="space-y-1"><div>{brand.name}</div><div className="text-xs text-slate-500">{brand.notes || '—'}</div></div>,
              brand.originCountry || '—',
              brand.isActive ? 'نشط' : 'غير نشط',
              canManageCatalog ? <div className="flex flex-wrap gap-2" key={`${brand.id}-actions`}>
                {actionButton('تعديل', () => {
                  setEditingBrandId(brand.id);
                  setBrandCode(brand.code || '');
                  setBrandName(brand.name);
                  setBrandOriginCountry(brand.originCountry || '');
                  setBrandNotes(brand.notes || '');
                  setBrandIsActive(brand.isActive !== 0);
                }, 'primary')}
              </div> : 'عرض فقط'
            ])}
          />
        </div>

        <div>
          <h3 className="mb-3 text-lg font-bold">العطور</h3>
          <TableShell
            headers={['الكود', 'العطر', 'التصنيف', 'الهوية العطرية', 'الأحجام', 'إجراءات']}
            emptyText="لا توجد عطور"
            rows={perfumes.map((perfume) => [
              perfume.code || '—',
              <div key={perfume.id} className="space-y-1"><div>{perfume.name}</div><div className="text-xs text-slate-500">{perfume.brandName || 'بدون براند'} / {perfume.genderTarget || '—'}</div></div>,
              perfume.category || '—',
              <div className="space-y-1 text-xs" key={`${perfume.id}-identity`}>
                <div>{perfume.fragranceFamily || '—'}</div>
                <div>{perfume.concentrationType || '—'}</div>
                <div>{perfume.launchYear || '—'}</div>
              </div>,
              sizes.filter((size) => size.perfumeId === perfume.id).map((size) => `${size.sizeMl}ml`).join(' / ') || '—',
              canManageCatalog ? <div className="flex flex-wrap gap-2" key={`${perfume.id}-actions`}>
                {actionButton('تعديل', () => {
                  setEditingPerfumeId(perfume.id);
                  setPerfumeCode(perfume.code || '');
                  setPerfumeName(perfume.name);
                  setPerfumeBrandId(perfume.brandId ?? '');
                  setPerfumeCategory(perfume.category ?? '');
                  setPerfumeFragranceFamily(perfume.fragranceFamily ?? '');
                  setPerfumeConcentrationType(perfume.concentrationType ?? '');
                  setPerfumeGenderTarget(perfume.genderTarget ?? '');
                  setPerfumeLaunchYear(perfume.launchYear ? String(perfume.launchYear) : '');
                  setPerfumeNotes(perfume.notes ?? '');
                  setPerfumeIsActive(perfume.isActive !== 0);
                }, 'primary')}
                {actionButton(perfume.isActive ? 'أرشفة' : 'تفعيل', () => togglePerfumeActive.mutate({ perfumeId: perfume.id, isActive: !Boolean(perfume.isActive) }), 'neutral')}
                {actionButton('حذف', () => deletePerfume.mutate(perfume.id), 'danger')}
              </div> : 'عرض فقط'
            ])}
          />
        </div>

        <div>
          <h3 className="mb-3 text-lg font-bold">أحجام البيع المرتبطة بالمنتجات</h3>
          <TableShell
            headers={['العطر', 'الحجم', 'الباركود', 'السعر', 'تكلفة التغليف', 'تفصيل التكلفة', 'المخزون', 'إجراءات']}
            emptyText="لا توجد أحجام"
            rows={sizes.map((size) => {
              const perfume = perfumes.find((item) => item.id === size.perfumeId);
              return [
                perfume?.name ?? '—',
                `${size.sizeMl}ml`,
                size.barcode,
                formatMoney(Number(size.price ?? 0)),
                formatMoney(Number(size.packagingCostPerUnit ?? ((size.bottleCost ?? 0) + (size.sprayerCost ?? 0) + (size.capCost ?? 0) + (size.boxCost ?? 0) + (size.labelCost ?? 0)))),
                <div key={`${size.id}-packaging`} className="space-y-1 text-xs text-slate-300">
                  <div>زجاجة: {formatMoney(Number(size.bottleCost ?? 0))}</div>
                  <div>رشاش: {formatMoney(Number(size.sprayerCost ?? 0))}</div>
                  <div>غطاء: {formatMoney(Number(size.capCost ?? 0))}</div>
                  <div>علبة: {formatMoney(Number(size.boxCost ?? 0))}</div>
                  <div>ملصق: {formatMoney(Number(size.labelCost ?? 0))}</div>
                </div>,
                Number(size.stock ?? 0),
                canManageCatalog ? <div className="flex flex-wrap gap-2" key={size.id}>
                  {actionButton('تعديل', () => {
                    setEditingSizeId(size.id);
                    setSizePerfumeId(size.perfumeId);
                    setSizeMl(String(size.sizeMl));
                    setSizeBarcode(size.barcode);
                    setSizePrice(String(size.price));
                    setSizeBottleCost(String(size.bottleCost ?? 0));
                    setSizeSprayerCost(String(size.sprayerCost ?? 0));
                    setSizeCapCost(String(size.capCost ?? 0));
                    setSizeBoxCost(String(size.boxCost ?? 0));
                    setSizeLabelCost(String(size.labelCost ?? 0));
                  }, 'primary')}
                  {actionButton('حذف', () => deleteSize.mutate(size.id), 'danger')}
                </div> : 'عرض فقط'
              ];
            })}
          />
        </div>
      </div>
    </div>
  );
}

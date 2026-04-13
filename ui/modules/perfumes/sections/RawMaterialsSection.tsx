import type { PerfumeMaterialType, PerfumeRawMaterialImportAnalysis, PerfumeRawMaterialRow } from '@shared/types/ipc';
import { TableShell, formatMoney } from '../../common/ModuleShell';
import { actionButton } from '../shared';

type RawMaterialsSectionProps = {
  editingRawId: string;
  resetRawForm: () => void;
  rawName: string;
  setRawName: (value: string) => void;
  rawInternalCode: string;
  setRawInternalCode: (value: string) => void;
  rawSupplierName: string;
  setRawSupplierName: (value: string) => void;
  rawOriginCountry: string;
  setRawOriginCountry: (value: string) => void;
  rawBatchNo: string;
  setRawBatchNo: (value: string) => void;
  rawType: PerfumeMaterialType;
  setRawType: (value: PerfumeMaterialType) => void;
  rawCost: string;
  setRawCost: (value: string) => void;
  rawStock: string;
  setRawStock: (value: string) => void;
  rawMinStock: string;
  setRawMinStock: (value: string) => void;
  rawBulkText: string;
  setRawBulkText: (value: string) => void;
  rawBulkDefaultType: PerfumeMaterialType;
  setRawBulkDefaultType: (value: string) => void;
  rawImportAnalysis: PerfumeRawMaterialImportAnalysis | null;
  saveRawMaterial: { mutate: () => void };
  bulkImportRawMaterials: { mutate: () => void };
  analyzeRawMaterialsImport: { mutate: () => void };
  importRawMaterialsFile: { mutate: () => void };
  exportRawMaterialsTemplate: { mutate: () => void };
  materials: PerfumeRawMaterialRow[];
  setEditingRawId: (value: string) => void;
  deleteRawMaterial: { mutate: (materialId: string) => void };
};

export function RawMaterialsSection(props: RawMaterialsSectionProps) {
  const {
    editingRawId,
    resetRawForm,
    rawName,
    setRawName,
    rawInternalCode,
    setRawInternalCode,
    rawSupplierName,
    setRawSupplierName,
    rawOriginCountry,
    setRawOriginCountry,
    rawBatchNo,
    setRawBatchNo,
    rawType,
    setRawType,
    rawCost,
    setRawCost,
    rawStock,
    setRawStock,
    rawMinStock,
    setRawMinStock,
    rawBulkText,
    setRawBulkText,
    rawBulkDefaultType,
    setRawBulkDefaultType,
    rawImportAnalysis,
    saveRawMaterial,
    bulkImportRawMaterials,
    analyzeRawMaterialsImport,
    importRawMaterialsFile,
    exportRawMaterialsTemplate,
    materials,
    setEditingRawId,
    deleteRawMaterial
  } = props;

  return (
    <div className="grid gap-5 xl:grid-cols-[440px_1fr]">
      <div className="space-y-4">
        <div className="space-y-3 rounded-2xl border border-slate-800 bg-slate-950 p-4">
          <div className="flex items-center justify-between">
            <h3 className="text-lg font-bold">Raw Materials</h3>
            {editingRawId ? actionButton('إلغاء', resetRawForm) : null}
          </div>
          <input className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="اسم الخامة" value={rawName} onChange={(e) => setRawName(e.target.value)} />
          <div className="grid gap-3 md:grid-cols-2">
            <input className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="الكود الداخلي" value={rawInternalCode} onChange={(e) => setRawInternalCode(e.target.value)} />
            <input className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="المورد" value={rawSupplierName} onChange={(e) => setRawSupplierName(e.target.value)} />
            <input className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="بلد المنشأ" value={rawOriginCountry} onChange={(e) => setRawOriginCountry(e.target.value)} />
            <input className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="رقم التشغيلة" value={rawBatchNo} onChange={(e) => setRawBatchNo(e.target.value)} />
          </div>
          <select className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={rawType} onChange={(e) => setRawType(e.target.value as PerfumeMaterialType)}>
            <option value="oil">زيوت</option>
            <option value="alcohol">كحول</option>
            <option value="fixative">مثبت</option>
            <option value="other">أخرى</option>
          </select>
          <div className="grid gap-3 md:grid-cols-3">
            <input className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="تكلفة المللي" value={rawCost} onChange={(e) => setRawCost(e.target.value)} />
            <input className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="المخزون ml" value={rawStock} onChange={(e) => setRawStock(e.target.value)} />
            <input className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="الحد الأدنى ml" value={rawMinStock} onChange={(e) => setRawMinStock(e.target.value)} />
          </div>
          <button className="rounded-xl bg-emerald-600 px-4 py-2 font-bold text-white" onClick={() => saveRawMaterial.mutate()}>{editingRawId ? 'حفظ الخامة' : 'إضافة خامة'}</button>
        </div>

        <div className="space-y-3 rounded-2xl border border-slate-800 bg-slate-950 p-4">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-base font-bold">استيراد سريع للخامات</h3>
            <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm" value={rawBulkDefaultType} onChange={(e) => setRawBulkDefaultType(e.target.value as PerfumeMaterialType)}>
              <option value="oil">النوع الافتراضي: زيوت</option>
              <option value="alcohol">النوع الافتراضي: كحول</option>
              <option value="fixative">النوع الافتراضي: مثبت</option>
              <option value="other">النوع الافتراضي: أخرى</option>
            </select>
          </div>
          <p className="text-xs text-slate-400">الصق من Excel مباشرة. الأعمدة بالترتيب: الاسم، النوع، الكود الداخلي، المورد، بلد المنشأ، رقم التشغيلة، تكلفة المللي، المخزون، الحد الأدنى، ملاحظات. يقبل Tab أو فاصلة أو فاصلة منقوطة.</p>
          <textarea
            className="min-h-[180px] w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm"
            placeholder={`زيت ياسمين	oil	OIL-JAS-001	مورّد الزيوت	الهند	B-2401	12	5000	500	دفعة أولى
زيت فانيليا	oil	OIL-VAN-002	مورّد الزيوت	فرنسا	B-2402	15	3000	300	
كحول نقي	alcohol	ALC-001	شركة الكحول	مصر	A-100	1.5	8000	800	`}
            value={rawBulkText}
            onChange={(e) => setRawBulkText(e.target.value)}
          />
          <div className="flex flex-wrap gap-2">
            <button className="rounded-xl bg-sky-600 px-4 py-2 font-bold text-white" onClick={() => bulkImportRawMaterials.mutate()}>استيراد دفعة خامات</button>
            <button className="rounded-xl border border-sky-700 px-4 py-2 font-bold text-sky-200" onClick={() => analyzeRawMaterialsImport.mutate()}>فحص ملف</button>
            <button className="rounded-xl border border-emerald-700 px-4 py-2 font-bold text-emerald-200" onClick={() => importRawMaterialsFile.mutate()}>استيراد من ملف</button>
            <button className="rounded-xl border border-amber-700 px-4 py-2 font-bold text-amber-200" onClick={() => exportRawMaterialsTemplate.mutate()}>قالب جاهز</button>
          </div>
          {rawImportAnalysis ? (
            <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-900/60 p-3 text-sm">
              <div className="flex flex-wrap gap-3 text-slate-300">
                <span>الملفات: {rawImportAnalysis.fileCount}</span>
                <span>إجمالي الصفوف: {rawImportAnalysis.totalRows}</span>
                <span>الجاهز: {rawImportAnalysis.readyRows}</span>
              </div>
              {rawImportAnalysis.errors.length ? <div className="text-xs text-rose-300">{rawImportAnalysis.errors.slice(0, 5).join(' — ')}</div> : null}
              <div className="max-h-56 overflow-auto rounded-xl border border-slate-800">
                <table className="min-w-full text-right text-xs">
                  <thead className="bg-slate-950 text-slate-300"><tr><th className="px-2 py-2">الإجراء</th><th className="px-2 py-2">الملف</th><th className="px-2 py-2">السطر</th><th className="px-2 py-2">الخامة</th><th className="px-2 py-2">الكود</th><th className="px-2 py-2">المورد</th><th className="px-2 py-2">النوع</th><th className="px-2 py-2">التكلفة</th><th className="px-2 py-2">المخزون</th></tr></thead>
                  <tbody>
                    {rawImportAnalysis.rows.map((row) => (
                      <tr key={`${row.sourceFile}-${row.sourceLine}-${row.name}`} className="border-t border-slate-800">
                        <td className="px-2 py-2">{row.matchMode === 'create' ? 'جديد' : row.matchMode === 'update_code' ? 'تحديث بالكود' : 'تحديث بالاسم'}</td>
                        <td className="px-2 py-2">{row.sourceFile}</td>
                        <td className="px-2 py-2">{row.sourceLine}</td>
                        <td className="px-2 py-2">{row.name}</td>
                        <td className="px-2 py-2">{row.internalCode ?? '—'}</td>
                        <td className="px-2 py-2">{row.supplierName ?? '—'}</td>
                        <td className="px-2 py-2">{row.materialType}</td>
                        <td className="px-2 py-2">{formatMoney(Number(row.costPerMl ?? 0))}</td>
                        <td className="px-2 py-2">{row.stockMl} ml</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}
        </div>
      </div>
      <TableShell
        headers={['الخامة', 'الكود', 'المورد', 'بلد المنشأ', 'التشغيلة', 'النوع', 'تكلفة المللي', 'المخزون', 'الحد الأدنى', 'الحالة', 'إجراءات']}
        emptyText="لا توجد خامات"
        rows={materials.map((item) => [
          item.name,
          item.internalCode ?? '—',
          item.supplierName ?? '—',
          item.originCountry ?? '—',
          item.batchNo ?? '—',
          item.materialType,
          formatMoney(Number(item.costPerMl ?? 0)),
          `${item.stockMl} ml`,
          `${item.minStockMl} ml`,
          Number(item.stockMl) <= Number(item.minStockMl) ? 'منخفض' : 'سليم',
          <div className="flex flex-wrap gap-2" key={item.id}>
            {actionButton('تعديل', () => {
              setEditingRawId(item.id);
              setRawName(item.name);
              setRawInternalCode(item.internalCode ?? '');
              setRawSupplierName(item.supplierName ?? '');
              setRawOriginCountry(item.originCountry ?? '');
              setRawBatchNo(item.batchNo ?? '');
              setRawType(item.materialType);
              setRawCost(String(item.costPerMl));
              setRawStock(String(item.stockMl));
              setRawMinStock(String(item.minStockMl));
            }, 'primary')}
            {actionButton('حذف', () => deleteRawMaterial.mutate(item.id), 'danger')}
          </div>
        ])}
      />
    </div>
  );
}

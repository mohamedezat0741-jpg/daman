import type { PerfumeItemRow, PerfumePackagingComponentType, PerfumeRawMaterialRow, PerfumeSizeRow, PerfumeSupplyDocumentLineRow, PerfumeSupplyDocumentRow, PerfumeSupplyLineType, PerfumeMaterialType } from '@shared/types/ipc';
import { TableShell, formatMoney } from '../../common/ModuleShell';
import { actionButton } from '../shared';

type Props = {
  supplySupplierName: string;
  setSupplySupplierName: (value: string) => void;
  supplyPurchaseDate: string;
  setSupplyPurchaseDate: (value: string) => void;
  supplyNotes: string;
  setSupplyNotes: (value: string) => void;
  createSupplyDocument: { mutate: () => void };
  selectedSupplyDocumentId: string;
  setSelectedSupplyDocumentId: (value: string) => void;
  supplyDocuments: PerfumeSupplyDocumentRow[];
  selectedSupplyDocumentLines: PerfumeSupplyDocumentLineRow[];
  supplyLineType: PerfumeSupplyLineType;
  setSupplyLineType: (value: PerfumeSupplyLineType) => void;
  supplyExistingMaterialId: string;
  setSupplyExistingMaterialId: (value: string) => void;
  supplyRawName: string;
  setSupplyRawName: (value: string) => void;
  supplyRawMaterialType: PerfumeMaterialType;
  setSupplyRawMaterialType: (value: PerfumeMaterialType) => void;
  supplyRawInternalCode: string;
  setSupplyRawInternalCode: (value: string) => void;
  supplyRawOriginCountry: string;
  setSupplyRawOriginCountry: (value: string) => void;
  supplyRawBatchNo: string;
  setSupplyRawBatchNo: (value: string) => void;
  supplyRawCostPerMl: string;
  setSupplyRawCostPerMl: (value: string) => void;
  supplyRawQuantityMl: string;
  setSupplyRawQuantityMl: (value: string) => void;
  supplyRawMinStockMl: string;
  setSupplyRawMinStockMl: (value: string) => void;
  supplySizeId: string;
  setSupplySizeId: (value: string) => void;
  supplyComponentType: PerfumePackagingComponentType;
  setSupplyComponentType: (value: PerfumePackagingComponentType) => void;
  supplyPackagingUnitCost: string;
  setSupplyPackagingUnitCost: (value: string) => void;
  supplyPackagingQuantityUnits: string;
  setSupplyPackagingQuantityUnits: (value: string) => void;
  supplyMakeDefault: boolean;
  setSupplyMakeDefault: (value: boolean) => void;
  supplyLineNotes: string;
  setSupplyLineNotes: (value: string) => void;
  resetSupplyLineForm: () => void;
  addSupplyDocumentLine: { mutate: () => void };
  deleteSupplyDocumentLine: { mutate: (lineId: string) => void };
  postSupplyDocument: { mutate: (documentId: string) => void };
  materials: PerfumeRawMaterialRow[];
  sizes: PerfumeSizeRow[];
  perfumes: PerfumeItemRow[];
};

const materialTypeLabel: Record<PerfumeMaterialType, string> = {
  oil: 'زيت',
  alcohol: 'كحول',
  fixative: 'مثبت',
  other: 'أخرى'
};

const componentLabel: Record<PerfumePackagingComponentType, string> = {
  bottle: 'زجاجة',
  sprayer: 'رشاش',
  cap: 'غطاء',
  box: 'علبة',
  label: 'ملصق'
};

export function PurchasesSection(props: Props) {
  const selectedDocument = props.supplyDocuments.find((item) => item.id === props.selectedSupplyDocumentId) ?? null;
  const sizeLabel = (sizeId: string) => {
    const size = props.sizes.find((item) => item.id === sizeId);
    if (!size) return '—';
    const perfume = props.perfumes.find((item) => item.id === size.perfumeId);
    return `${perfume?.name ?? '—'} — ${size.sizeMl}ml`;
  };

  return (
    <div className="grid gap-5 xl:grid-cols-[360px_1fr]">
      <div className="space-y-4">
        <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4 space-y-3">
          <div>
            <h3 className="text-lg font-bold">مستند شراء جديد</h3>
            <p className="text-sm text-slate-400">أنشئ مستند شراء داخلي للخامات أو التغليف ثم أضف البنود واعتمد المستند لترحيل المخزون.</p>
          </div>
          <input className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="اسم المورد" value={props.supplySupplierName} onChange={(e) => props.setSupplySupplierName(e.target.value)} />
          <input type="date" className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={props.supplyPurchaseDate} onChange={(e) => props.setSupplyPurchaseDate(e.target.value)} />
          <textarea className="min-h-[84px] w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="ملاحظات المستند" value={props.supplyNotes} onChange={(e) => props.setSupplyNotes(e.target.value)} />
          <button className="rounded-xl bg-emerald-600 px-4 py-2 font-bold text-white" onClick={() => props.createSupplyDocument.mutate()}>إنشاء مستند شراء</button>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-base font-bold">المستندات</h3>
            {selectedDocument ? <span className={`rounded-full px-3 py-1 text-xs font-bold ${selectedDocument.status === 'draft' ? 'bg-amber-500/20 text-amber-300' : 'bg-emerald-500/20 text-emerald-300'}`}>{selectedDocument.status === 'draft' ? 'مسودة' : 'معتمد'}</span> : null}
          </div>
          <div className="space-y-2 max-h-[320px] overflow-auto">
            {props.supplyDocuments.length ? props.supplyDocuments.map((doc) => (
              <button key={doc.id} className={`w-full rounded-xl border px-3 py-3 text-right ${props.selectedSupplyDocumentId === doc.id ? 'border-emerald-500 bg-emerald-950/30' : 'border-slate-800 bg-slate-900'}`} onClick={() => props.setSelectedSupplyDocumentId(doc.id)}>
                <div className="flex items-center justify-between gap-3">
                  <div className="font-bold">{doc.supplierName || 'بدون مورد'}</div>
                  <div className="text-xs text-slate-400">{doc.purchaseDate || 'بدون تاريخ'}</div>
                </div>
                <div className="mt-1 text-xs text-slate-500">{doc.notes || doc.id}</div>
              </button>
            )) : <div className="text-sm text-slate-500">لا توجد مستندات شراء بعد</div>}
          </div>
          {selectedDocument?.status === 'draft' ? <button className="w-full rounded-xl bg-sky-600 px-4 py-2 font-bold text-white" onClick={() => props.postSupplyDocument.mutate(selectedDocument.id)}>اعتماد المستند وترحيله</button> : null}
        </div>
      </div>

      <div className="space-y-4">
        <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h3 className="text-lg font-bold">بنود المستند</h3>
              <p className="text-sm text-slate-400">أضف خامات أو دفعات تغليف إلى المستند المختار. لا يمكن التعديل بعد الاعتماد.</p>
            </div>
            {props.selectedSupplyDocumentId ? props.resetSupplyLineForm ? actionButton('تفريغ', props.resetSupplyLineForm) : null : null}
          </div>
          {!selectedDocument ? <div className="text-sm text-amber-300">اختر أو أنشئ مستند شراء أولًا.</div> : null}
          <div className="grid gap-3 md:grid-cols-2">
            <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={props.supplyLineType} onChange={(e) => props.setSupplyLineType(e.target.value as PerfumeSupplyLineType)} disabled={!selectedDocument || selectedDocument.status !== 'draft'}>
              <option value="raw_material">بند خامة</option>
              <option value="packaging">بند تغليف</option>
            </select>
            <textarea className="min-h-[42px] rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 md:col-span-2" placeholder="ملاحظات البند" value={props.supplyLineNotes} onChange={(e) => props.setSupplyLineNotes(e.target.value)} disabled={!selectedDocument || selectedDocument.status !== 'draft'} />
          </div>

          {props.supplyLineType === 'raw_material' ? (
            <div className="grid gap-3 md:grid-cols-2">
              <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 md:col-span-2" value={props.supplyExistingMaterialId} onChange={(e) => props.setSupplyExistingMaterialId(e.target.value)} disabled={!selectedDocument || selectedDocument.status !== 'draft'}>
                <option value="">خامة جديدة أو مطابقة تلقائية</option>
                {props.materials.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
              <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 md:col-span-2" placeholder="اسم الخامة" value={props.supplyRawName} onChange={(e) => props.setSupplyRawName(e.target.value)} disabled={!selectedDocument || selectedDocument.status !== 'draft'} />
              <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={props.supplyRawMaterialType} onChange={(e) => props.setSupplyRawMaterialType(e.target.value as PerfumeMaterialType)} disabled={!selectedDocument || selectedDocument.status !== 'draft'}>
                {Object.entries(materialTypeLabel).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
              <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="الكود الداخلي" value={props.supplyRawInternalCode} onChange={(e) => props.setSupplyRawInternalCode(e.target.value)} disabled={!selectedDocument || selectedDocument.status !== 'draft'} />
              <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="بلد المنشأ" value={props.supplyRawOriginCountry} onChange={(e) => props.setSupplyRawOriginCountry(e.target.value)} disabled={!selectedDocument || selectedDocument.status !== 'draft'} />
              <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="رقم التشغيلة" value={props.supplyRawBatchNo} onChange={(e) => props.setSupplyRawBatchNo(e.target.value)} disabled={!selectedDocument || selectedDocument.status !== 'draft'} />
              <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="تكلفة المللي" value={props.supplyRawCostPerMl} onChange={(e) => props.setSupplyRawCostPerMl(e.target.value)} disabled={!selectedDocument || selectedDocument.status !== 'draft'} />
              <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="الكمية ml" value={props.supplyRawQuantityMl} onChange={(e) => props.setSupplyRawQuantityMl(e.target.value)} disabled={!selectedDocument || selectedDocument.status !== 'draft'} />
              <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="الحد الأدنى ml" value={props.supplyRawMinStockMl} onChange={(e) => props.setSupplyRawMinStockMl(e.target.value)} disabled={!selectedDocument || selectedDocument.status !== 'draft'} />
            </div>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 md:col-span-2" value={props.supplySizeId} onChange={(e) => props.setSupplySizeId(e.target.value)} disabled={!selectedDocument || selectedDocument.status !== 'draft'}>
                <option value="">اختر الحجم</option>
                {props.sizes.map((size) => <option key={size.id} value={size.id}>{sizeLabel(size.id)}</option>)}
              </select>
              <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={props.supplyComponentType} onChange={(e) => props.setSupplyComponentType(e.target.value as PerfumePackagingComponentType)} disabled={!selectedDocument || selectedDocument.status !== 'draft'}>
                {Object.entries(componentLabel).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
              <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="رقم التشغيلة" value={props.supplyRawBatchNo} onChange={(e) => props.setSupplyRawBatchNo(e.target.value)} disabled={!selectedDocument || selectedDocument.status !== 'draft'} />
              <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="تكلفة الوحدة" value={props.supplyPackagingUnitCost} onChange={(e) => props.setSupplyPackagingUnitCost(e.target.value)} disabled={!selectedDocument || selectedDocument.status !== 'draft'} />
              <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="الكمية" value={props.supplyPackagingQuantityUnits} onChange={(e) => props.setSupplyPackagingQuantityUnits(e.target.value)} disabled={!selectedDocument || selectedDocument.status !== 'draft'} />
              <label className="flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 md:col-span-2"><input type="checkbox" checked={props.supplyMakeDefault} onChange={(e) => props.setSupplyMakeDefault(e.target.checked)} disabled={!selectedDocument || selectedDocument.status !== 'draft'} /> اجعل هذه الدفعة افتراضية لهذا الحجم</label>
            </div>
          )}

          {selectedDocument?.status === 'draft' ? <button className="rounded-xl bg-amber-600 px-4 py-2 font-bold text-white" onClick={() => props.addSupplyDocumentLine.mutate()}>إضافة بند للمستند</button> : null}
        </div>

        <TableShell
          headers={['النوع', 'التفاصيل', 'التكلفة', 'الكمية', 'إعدادات', 'إجراءات']}
          emptyText="لا توجد بنود في المستند المختار"
          rows={props.selectedSupplyDocumentLines.map((line) => [
            line.lineType === 'raw_material' ? 'خامة' : 'تغليف',
            line.lineType === 'raw_material'
              ? <div key={`${line.id}-raw`} className="space-y-1"><div>{line.rawName || '—'}</div><div className="text-xs text-slate-500">{materialTypeLabel[(line.materialType as PerfumeMaterialType) || 'other']} {line.internalCode ? `— ${line.internalCode}` : ''}{line.batchNo ? ` — ${line.batchNo}` : ''}</div></div>
              : <div key={`${line.id}-pkg`} className="space-y-1"><div>{line.sizeLabel || '—'}</div><div className="text-xs text-slate-500">{line.componentType ? componentLabel[line.componentType] : '—'} {line.batchNo ? `— ${line.batchNo}` : ''}</div></div>,
            line.lineType === 'raw_material' ? formatMoney(Number(line.rawCostPerMl ?? 0)) : formatMoney(Number(line.packagingUnitCost ?? 0)),
            line.lineType === 'raw_material' ? `${Number(line.rawQuantityMl ?? 0)} ml` : `${Number(line.packagingQuantityUnits ?? 0)} وحدة`,
            line.lineType === 'raw_material'
              ? `${line.originCountry || '—'}${line.rawMinStockMl ? ` — حد أدنى ${line.rawMinStockMl}ml` : ''}`
              : (line.makeDefault ? 'دفعة افتراضية' : 'غير افتراضية'),
            selectedDocument?.status === 'draft' ? <div key={`${line.id}-actions`}>{actionButton('حذف', () => props.deleteSupplyDocumentLine.mutate(line.id), 'danger')}</div> : '—'
          ])}
        />
      </div>
    </div>
  );
}

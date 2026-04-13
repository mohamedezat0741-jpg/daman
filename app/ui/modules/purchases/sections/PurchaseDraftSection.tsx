import { TableShell, formatMoney } from '../../common/ModuleShell';
import type { DraftLine, ProductRow, SupplierRow } from '../shared';

type PurchaseDraftSectionProps = {
  editingPurchaseId: string;
  supplierId: string;
  productId: string;
  qty: string;
  cost: string;
  discountTotal: string;
  taxTotal: string;
  cashPaid: string;
  creditPaid: string;
  notes: string;
  lines: DraftLine[];
  products: ProductRow[];
  suppliers: SupplierRow[];
  subtotal: number;
  total: number;
  isSaving: boolean;
  onReset: () => void;
  onAddLine: () => void;
  onRemoveLine: (productId: string) => void;
  onSaveDraft: () => void;
  onPostNow: () => void;
  setSupplierId: (value: string) => void;
  setProductId: (value: string) => void;
  setQty: (value: string) => void;
  setCost: (value: string) => void;
  setDiscountTotal: (value: string) => void;
  setTaxTotal: (value: string) => void;
  setCashPaid: (value: string) => void;
  setCreditPaid: (value: string) => void;
  setNotes: (value: string) => void;
};

export function PurchaseDraftSection(props: PurchaseDraftSectionProps) {
  const {
    editingPurchaseId,
    supplierId,
    productId,
    qty,
    cost,
    discountTotal,
    taxTotal,
    cashPaid,
    creditPaid,
    notes,
    lines,
    products,
    suppliers,
    subtotal,
    total,
    isSaving,
    onReset,
    onAddLine,
    onRemoveLine,
    onSaveDraft,
    onPostNow,
    setSupplierId,
    setProductId,
    setQty,
    setCost,
    setDiscountTotal,
    setTaxTotal,
    setCashPaid,
    setCreditPaid,
    setNotes
  } = props;

  return (
    <div className="mb-5 grid gap-4 xl:grid-cols-[1.2fr_0.8fr]">
      <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-lg font-bold">{editingPurchaseId ? 'تعديل مسودة شراء' : 'فاتورة شراء جديدة'}</h3>
          {editingPurchaseId ? <button onClick={onReset} className="rounded-xl border border-slate-700 px-3 py-2 text-sm">إلغاء التعديل</button> : null}
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
            <option value="">اختر المورد</option>
            {suppliers.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}
          </select>
          <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="ملاحظات" value={notes} onChange={(e) => setNotes(e.target.value)} />
          <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={productId} onChange={(e) => setProductId(e.target.value)}>
            <option value="">اختر الصنف</option>
            {products.map((product) => <option key={product.id} value={product.id}>{product.name} · {product.sku}</option>)}
          </select>
          <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" type="number" min="1" placeholder="الكمية" value={qty} onChange={(e) => setQty(e.target.value)} />
          <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" type="number" min="0" step="0.01" placeholder="تكلفة الوحدة" value={cost} onChange={(e) => setCost(e.target.value)} />
          <button onClick={onAddLine} className="rounded-xl border border-sky-700 bg-sky-950/30 px-4 py-2 font-bold text-sky-200">إضافة سطر</button>
        </div>

        <div className="mt-4 grid gap-3 md:grid-cols-4">
          <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" type="number" min="0" step="0.01" placeholder="خصم" value={discountTotal} onChange={(e) => setDiscountTotal(e.target.value)} />
          <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" type="number" min="0" step="0.01" placeholder="ضريبة" value={taxTotal} onChange={(e) => setTaxTotal(e.target.value)} />
          <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" type="number" min="0" step="0.01" placeholder="مدفوع نقدي" value={cashPaid} onChange={(e) => setCashPaid(e.target.value)} />
          <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" type="number" min="0" step="0.01" placeholder="آجل" value={creditPaid} onChange={(e) => setCreditPaid(e.target.value)} />
        </div>

        <div className="mt-4 text-sm text-slate-300">الإجمالي قبل الخصم: {formatMoney(subtotal)} · الصافي: <span className="font-bold text-emerald-300">{formatMoney(total)}</span></div>
        <div className="mt-4 flex flex-wrap gap-2">
          <button disabled={!supplierId || !lines.length || isSaving} onClick={onSaveDraft} className="rounded-xl border border-slate-700 px-4 py-2 font-bold text-slate-200 disabled:opacity-50">{editingPurchaseId ? 'حفظ المسودة' : 'حفظ مسودة'}</button>
          {!editingPurchaseId ? <button disabled={!supplierId || !lines.length || isSaving} onClick={onPostNow} className="rounded-xl bg-emerald-600 px-4 py-2 font-bold text-white disabled:opacity-50">ترحيل الفاتورة</button> : null}
        </div>
      </div>

      <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4">
        <h3 className="mb-4 text-lg font-bold">سطور الفاتورة</h3>
        <TableShell
          headers={['SKU', 'الصنف', 'الكمية', 'التكلفة', 'الإجمالي', 'حذف']}
          emptyText="لم تتم إضافة أصناف بعد"
          rows={lines.map((line) => [
            line.sku,
            line.name,
            line.qty,
            formatMoney(line.cost),
            formatMoney(line.qty * line.cost),
            <button key={line.productId} onClick={() => onRemoveLine(line.productId)} className="rounded-xl border border-rose-700 px-3 py-1 text-xs text-rose-200">حذف</button>
          ])}
        />
      </div>
    </div>
  );
}

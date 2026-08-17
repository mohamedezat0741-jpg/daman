import { useState } from 'react';
import { Drawer } from './Drawer';
import { useLinkProductToDevice } from '../hooks/useMobileCompatibility';

// Explicit, permission-gated product↔device link. Requires the operator to enter a real DAMAN product id.
export function LinkProductDrawer({
  open,
  onClose,
  catalogRowId,
  deviceModel,
}: {
  open: boolean;
  onClose: () => void;
  catalogRowId: string;
  deviceModel: string;
}) {
  const [productId, setProductId] = useState('');
  const [relation, setRelation] = useState('compatible');
  const [notes, setNotes] = useState('');
  const mutation = useLinkProductToDevice();

  function submit() {
    mutation.mutate(
      { productId: productId.trim(), catalogRowId, deviceModel, relationType: relation, notes },
      { onSuccess: () => { setProductId(''); setNotes(''); } },
    );
  }

  return (
    <Drawer open={open} onClose={onClose} title="ربط منتج داخلي بجهاز">
      <div className="space-y-4">
        <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-sm">
          <div className="text-xs text-slate-400">الجهاز</div>
          <div className="font-medium text-slate-100">{deviceModel || '—'}</div>
        </div>
        <div>
          <label className="mb-1 block text-xs text-slate-400">مُعرّف منتج DAMAN</label>
          <input value={productId} onChange={(e) => setProductId(e.target.value)} dir="ltr" className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100" placeholder="product id" />
        </div>
        <div>
          <label className="mb-1 block text-xs text-slate-400">نوع العلاقة</label>
          <select value={relation} onChange={(e) => setRelation(e.target.value)} className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-sm text-slate-100">
            <option value="compatible">متوافق</option>
            <option value="incompatible">غير متوافق</option>
            <option value="needs_review">يحتاج مراجعة</option>
          </select>
        </div>
        <div>
          <label className="mb-1 block text-xs text-slate-400">ملاحظات</label>
          <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100" />
        </div>
        {mutation.isError ? <div className="rounded-lg border border-rose-700/40 bg-rose-950/20 p-2 text-sm text-rose-100">{(mutation.error as Error).message}</div> : null}
        {mutation.isSuccess ? <div className="rounded-lg border border-emerald-700/40 bg-emerald-950/20 p-2 text-sm text-emerald-100">تم إنشاء الربط.</div> : null}
        <button type="button" onClick={submit} disabled={mutation.isPending || !productId.trim()} className="w-full rounded-xl border border-emerald-700/50 bg-emerald-950/40 px-3 py-2 text-sm font-medium text-emerald-100 disabled:opacity-50">
          {mutation.isPending ? 'جارٍ الربط…' : 'ربط المنتج بالجهاز'}
        </button>
      </div>
    </Drawer>
  );
}

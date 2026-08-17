import { useState } from 'react';
import { Drawer } from './Drawer';
import { useCreateWorkshopVerification, useWorkshopHistory } from '../hooks/useMobileCompatibility';
import { formatDateTime } from '../../common/ModuleShell';
import type { ProductResult } from '../utils/compatibility-ui';

const FIELD_OPTIONS = [
  { v: '', l: '—' },
  { v: 'success', l: 'ناجح' },
  { v: 'partial', l: 'جزئي' },
  { v: 'failed', l: 'فشل' },
  { v: 'na', l: 'لا ينطبق' },
  { v: 'needs_review', l: 'يحتاج مراجعة' },
];
const OVERALL = [
  { v: 'SUCCESS', l: 'ناجح', cls: 'border-emerald-600/60 bg-emerald-950/40 text-emerald-100' },
  { v: 'PARTIAL', l: 'جزئي', cls: 'border-amber-600/60 bg-amber-950/30 text-amber-100' },
  { v: 'FAILED', l: 'فشل', cls: 'border-rose-600/60 bg-rose-950/40 text-rose-100' },
  { v: 'NEEDS_REVIEW', l: 'يحتاج مراجعة', cls: 'border-violet-600/60 bg-violet-950/30 text-violet-100' },
];

export function WorkshopVerificationDrawer({
  open,
  onClose,
  catalogRowId,
  deviceModel,
  product,
}: {
  open: boolean;
  onClose: () => void;
  catalogRowId: string;
  deviceModel: string;
  product: ProductResult | null;
}) {
  const [overall, setOverall] = useState('SUCCESS');
  const [fields, setFields] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState('');
  const [connector, setConnector] = useState('');
  const mutation = useCreateWorkshopVerification();
  const history = useWorkshopHistory(open ? catalogRowId : null, product?.partId ?? undefined);

  function set(k: string, v: string) { setFields((f) => ({ ...f, [k]: v })); }

  function submit() {
    mutation.mutate(
      {
        catalogRowId, deviceModel, partId: product?.partId, productTitle: product?.title,
        installationResult: fields.installation, fitResult: fields.fit, displayTouchResult: fields.display,
        fingerprintResult: fields.fingerprint, frameResult: fields.frame, connectorFlexObservation: connector,
        notes, overallResult: overall,
      },
      { onSuccess: () => { setNotes(''); setConnector(''); setFields({}); } },
    );
  }

  return (
    <Drawer open={open} onClose={onClose} title="مراجعة فنية (فحص الورشة)">
      <div className="space-y-4">
        <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-sm">
          <div className="text-slate-400 text-xs">الجهاز</div>
          <div className="font-medium text-slate-100">{deviceModel || '—'}</div>
          {product ? (<><div className="mt-2 text-slate-400 text-xs">القطعة/المنتج</div><div className="text-slate-200">{product.title}</div></>) : null}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Select label="نتيجة التركيب" value={fields.installation ?? ''} onChange={(v) => set('installation', v)} />
          <Select label="نتيجة المقاس/الشكل" value={fields.fit ?? ''} onChange={(v) => set('fit', v)} />
          <Select label="الشاشة/اللمس" value={fields.display ?? ''} onChange={(v) => set('display', v)} />
          <Select label="البصمة" value={fields.fingerprint ?? ''} onChange={(v) => set('fingerprint', v)} />
          <Select label="الفريم" value={fields.frame ?? ''} onChange={(v) => set('frame', v)} />
        </div>

        <div>
          <label className="mb-1 block text-xs text-slate-400">ملاحظة الموصّل/الفلاتة</label>
          <input value={connector} onChange={(e) => setConnector(e.target.value)} className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100" placeholder="مثال: نفس الموصّل، عدد بنات مختلف…" />
        </div>

        <div>
          <label className="mb-1 block text-xs text-slate-400">ملاحظات</label>
          <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100" />
        </div>

        <div>
          <div className="mb-1 text-xs text-slate-400">النتيجة النهائية</div>
          <div className="flex flex-wrap gap-2">
            {OVERALL.map((o) => (
              <button key={o.v} type="button" onClick={() => setOverall(o.v)}
                className={`rounded-lg border px-3 py-1.5 text-sm ${overall === o.v ? o.cls : 'border-slate-700 bg-slate-950 text-slate-300'}`}>{o.l}</button>
            ))}
          </div>
        </div>

        <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-2 text-[11px] text-slate-500">
          حفظ الفحص لا يغيّر دليل المصدر ولا يعتمد ادعاء المورّد تلقائيًا. الفشل يُنشئ سجل مراجعة. الاعتماد النهائي يتطلب صلاحية.
        </div>

        {mutation.isError ? <div className="rounded-lg border border-rose-700/40 bg-rose-950/20 p-2 text-sm text-rose-100">{(mutation.error as Error).message}</div> : null}
        {mutation.isSuccess ? <div className="rounded-lg border border-emerald-700/40 bg-emerald-950/20 p-2 text-sm text-emerald-100">تم حفظ الفحص{mutation.data?.needsReview ? ' — وأُضيف لسجل المراجعة.' : '.'}</div> : null}

        <button type="button" onClick={submit} disabled={mutation.isPending || !catalogRowId}
          className="w-full rounded-xl border border-emerald-700/50 bg-emerald-950/40 px-3 py-2 text-sm font-medium text-emerald-100 hover:bg-emerald-900/40 disabled:opacity-50">
          {mutation.isPending ? 'جارٍ الحفظ…' : 'حفظ نتيجة الفحص'}
        </button>

        <div className="border-t border-slate-800 pt-3">
          <div className="mb-2 text-sm font-semibold text-slate-200">سجل الفحوصات السابقة</div>
          {(history.data?.rows.length ?? 0) === 0 ? (
            <div className="text-xs text-slate-500">لا يوجد سجل بعد.</div>
          ) : (
            <ul className="space-y-1">
              {history.data!.rows.slice(0, 20).map((r) => (
                <li key={r.id} className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-1.5 text-xs">
                  <span className="text-slate-300">{overallAr(r.overall_result)}{r.needs_review ? ' · مراجعة' : ''}</span>
                  <span className="text-slate-500">{formatDateTime(r.created_at)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Drawer>
  );
}

function Select({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <div>
      <label className="mb-1 block text-xs text-slate-400">{label}</label>
      <select value={value} onChange={(e) => onChange(e.target.value)} className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-sm text-slate-100">
        {FIELD_OPTIONS.map((o) => <option key={o.v} value={o.v}>{o.l}</option>)}
      </select>
    </div>
  );
}

function overallAr(v: string): string {
  return { SUCCESS: 'ناجح', PARTIAL: 'جزئي', FAILED: 'فشل', NEEDS_REVIEW: 'يحتاج مراجعة' }[v] ?? v;
}

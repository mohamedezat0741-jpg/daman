import { useState } from 'react';
import type { RepairTrackingView } from '../../../shared/types/ipc.js';

// Phase 102: internal, read-only repair tracking lookup. Searches by public tracking code and shows a
// SAFE status view only (no customer name/phone, no internal id, no ledger, no status-history notes,
// no cost/margin/profit). No mutation, no print, no QR.

const STATUS_LABELS: Record<string, string> = {
  received: 'تم الاستلام',
  diagnosing: 'تحت الفحص',
  repairing: 'جارٍ الإصلاح',
  ready: 'جاهزة للتسليم',
  delivered: 'تم التسليم',
};

const PAYMENT_LABELS: Record<NonNullable<RepairTrackingView['paymentStatus']>, string> = {
  paid: 'مدفوعة',
  partial: 'مدفوعة جزئيًا',
  unpaid: 'غير مدفوعة',
};

const statusLabel = (s: string): string => STATUS_LABELS[s] ?? s;

export function RepairTrackingPage() {
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searched, setSearched] = useState(false);
  const [result, setResult] = useState<RepairTrackingView | null>(null);

  const onSearch = async () => {
    const trimmed = code.trim();
    if (!trimmed || loading) return;
    setLoading(true);
    setError(null);
    setSearched(false);
    setResult(null);
    try {
      const res = await window.daman.lookupRepairTracking(trimmed);
      if (!res.ok) {
        setError('تعذّر تنفيذ البحث الآن.');
      } else {
        setResult(res.data ?? null);
        setSearched(true);
      }
    } catch {
      setError('تعذّر تنفيذ البحث الآن.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-4 text-slate-100">
      <div>
        <h1 className="text-lg font-black">تتبّع الصيانة</h1>
        <p className="mt-1 text-[12px] text-slate-400">ابحث بكود التتبّع (TRK-...) لعرض حالة أمر الصيانة فقط. لا يتم عرض بيانات العميل أو ملاحظات الفني.</p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <input
          value={code}
          onChange={(event) => setCode(event.target.value)}
          onKeyDown={(event) => { if (event.key === 'Enter') void onSearch(); }}
          placeholder="TRK-XXXXXXXXXX"
          aria-label="كود تتبّع الصيانة"
          className="w-64 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100"
        />
        <button
          type="button"
          onClick={() => void onSearch()}
          disabled={loading || !code.trim()}
          className="rounded-lg border border-cyan-700 px-4 py-2 text-sm text-cyan-100 disabled:opacity-50"
        >
          {loading ? 'جارٍ البحث…' : 'بحث'}
        </button>
      </div>

      {error ? <div className="text-[12px] text-rose-200/90" role="status">{error}</div> : null}
      {searched && !error && !result ? (
        <div className="text-[12px] text-amber-200/90" role="status">لا يوجد أمر صيانة بهذا الكود.</div>
      ) : null}

      {result ? (
        <div className="max-w-md space-y-3">
          <div className="rounded-2xl border border-slate-700 bg-slate-900/60 p-4">
            <div className="grid grid-cols-2 gap-2 text-[13px]">
              <div className="text-slate-400">كود التتبّع</div>
              <div className="font-mono">{result.trackingCode}</div>
              <div className="text-slate-400">رقم الصيانة</div>
              <div>{result.repairNo}</div>
              <div className="text-slate-400">الجهاز</div>
              <div>{result.deviceName}</div>
              <div className="text-slate-400">الحالة</div>
              <div>{statusLabel(result.status)}</div>
              <div className="text-slate-400">تاريخ الاستلام</div>
              <div>{result.createdAt}</div>
              <div className="text-slate-400">آخر تحديث</div>
              <div>{result.updatedAt}</div>
              {result.amountDue != null ? (<>
                <div className="text-slate-400">المتبقّي</div>
                <div>{result.amountDue}</div>
              </>) : null}
              {result.paymentStatus ? (<>
                <div className="text-slate-400">حالة السداد</div>
                <div>{PAYMENT_LABELS[result.paymentStatus]}</div>
              </>) : null}
            </div>
          </div>

          {result.timeline.length > 0 ? (
            <div className="rounded-2xl border border-slate-700 bg-slate-900/60 p-4">
              <div className="mb-2 text-[12px] font-bold text-slate-300">مراحل الحالة</div>
              <ul className="space-y-1 text-[12px]">
                {result.timeline.map((entry, index) => (
                  <li key={`${entry.status}-${index}`} className="flex justify-between gap-3">
                    <span>{statusLabel(entry.status)}</span>
                    <span className="text-slate-400">{entry.at}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

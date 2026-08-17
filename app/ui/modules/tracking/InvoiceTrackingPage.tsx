import { useState } from 'react';
import type { InvoiceTrackingView } from '../../../shared/types/ipc.js';

// Phase 96: internal, read-only invoice tracking lookup. Searches by public tracking code and shows a
// SAFE status view only (no cost/margin/internal id/customer PII/ledger). No mutation, no print, no QR.

const STATUS_LABELS: Record<string, string> = {
  posted: 'مُرحّلة',
  draft: 'مسودة',
  void: 'ملغاة',
  cancelled: 'ملغاة',
};

const PAYMENT_LABELS: Record<InvoiceTrackingView['paymentStatus'], string> = {
  paid: 'مدفوعة',
  partial: 'مدفوعة جزئيًا',
  unpaid: 'غير مدفوعة',
};

export function InvoiceTrackingPage() {
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searched, setSearched] = useState(false);
  const [result, setResult] = useState<InvoiceTrackingView | null>(null);

  const onSearch = async () => {
    const trimmed = code.trim();
    if (!trimmed || loading) return;
    setLoading(true);
    setError(null);
    setSearched(false);
    setResult(null);
    try {
      const res = await window.daman.lookupInvoiceTracking(trimmed);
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
        <h1 className="text-lg font-black">تتبّع الفاتورة</h1>
        <p className="mt-1 text-[12px] text-slate-400">ابحث بكود التتبّع (TRK-...) لعرض حالة الفاتورة فقط. لا يتم عرض التكلفة أو بيانات العميل.</p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <input
          value={code}
          onChange={(event) => setCode(event.target.value)}
          onKeyDown={(event) => { if (event.key === 'Enter') void onSearch(); }}
          placeholder="TRK-XXXXXXXXXX"
          aria-label="كود تتبّع الفاتورة"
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
        <div className="text-[12px] text-amber-200/90" role="status">لا توجد فاتورة بهذا الكود.</div>
      ) : null}

      {result ? (
        <div className="max-w-md rounded-2xl border border-slate-700 bg-slate-900/60 p-4">
          <div className="grid grid-cols-2 gap-2 text-[13px]">
            <div className="text-slate-400">كود التتبّع</div>
            <div className="font-mono">{result.trackingCode}</div>
            <div className="text-slate-400">رقم الفاتورة</div>
            <div>{result.invoiceNo}</div>
            <div className="text-slate-400">الحالة</div>
            <div>{STATUS_LABELS[result.status] ?? result.status}</div>
            <div className="text-slate-400">التاريخ</div>
            <div>{result.createdAt}</div>
            <div className="text-slate-400">عدد الأصناف</div>
            <div>{result.itemCount}</div>
            <div className="text-slate-400">الإجمالي</div>
            <div>{result.total}</div>
            <div className="text-slate-400">حالة السداد</div>
            <div>{PAYMENT_LABELS[result.paymentStatus]}</div>
            <div className="text-slate-400">مرتجع</div>
            <div>{result.returned ? 'نعم' : 'لا'}</div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

import React, { useMemo, useState } from 'react';
import { useMutation } from '@tanstack/react-query';

interface AttendanceTerminalModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function AttendanceTerminalModal({ isOpen, onClose }: AttendanceTerminalModalProps) {
  const [qrInput, setQrInput] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string; code?: string } | null>(null);
  const [lastScan, setLastScan] = useState<{ staffName: string; action: string | null; state: string | null } | null>(null);
  const platform = useMemo(() => window.daman.platform || 'unknown', []);

  const scanMutation = useMutation({
    mutationFn: async (qrToken: string) => {
      const result = await window.daman.scanSalesStaffAttendanceCard({
        qrToken,
        scannerLabel: 'Dashboard Attendance Terminal',
        metadata: {
          appContext: 'dashboard_attendance_terminal',
          userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : '',
          platform
        }
      });
      if (!result.ok) {
        const error = new Error(result.error || 'فشل في قراءة بطاقة الحضور.') as Error & { code?: string };
        error.code = result.code;
        throw error;
      }
      return result.data as any;
    },
    onSuccess: (data) => {
      const action = data?.action === 'IN' ? 'حضور' : data?.action === 'OUT' ? 'انصراف' : null;
      const state = typeof data?.result?.after?.status === 'string' ? data.result.after.status : typeof data?.attendanceState === 'string' ? data.attendanceState : null;
      setFeedback({
        type: 'success',
        message: action ? `تم تسجيل ${action} الموظف بنجاح.` : 'تم تنفيذ حركة الحضور بنجاح.'
      });
      setLastScan({
        staffName: data?.staffName || 'غير معروف',
        action,
        state
      });
      setQrInput('');
    },
    onError: (error: Error & { code?: string }) => {
      setFeedback({
        type: 'error',
        code: error.code,
        message:
          error.code === 'DEVICE_UNTRUSTED'
            ? 'هذا الجهاز غير معتمد. اطلب من المدير اعتماد الجهاز من إدارة الموظفين.'
            : error.code === 'DEVICE_ID_MISSING'
            ? 'تعذر تحديد هوية الجهاز. أعد تشغيل النظام أو تواصل مع المدير.'
            : error.message
      });
      setQrInput('');
    }
  });

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!qrInput.trim()) {
      setFeedback({ type: 'error', message: 'امسح QR هنا أولًا...' });
      return;
    }
    setFeedback(null);
    scanMutation.mutate(qrInput.trim());
  };

  const handleClose = () => {
    setQrInput('');
    setFeedback(null);
    setLastScan(null);
    onClose();
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <div className="w-full max-w-2xl rounded-3xl border border-slate-700 bg-slate-950 p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-2xl font-black text-white">محطة الحضور والانصراف</h2>
            <p className="mt-1 text-sm text-slate-400">امسح QR الموظف لتسجيل الحضور أو الانصراف</p>
          </div>
          <button onClick={handleClose} className="rounded-xl border border-slate-700 px-3 py-2 text-sm text-slate-300 hover:border-slate-500">
            أغلق
          </button>
        </div>

        <div className="mt-5 grid gap-4 lg:grid-cols-2">
          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
            <div className="text-xs font-bold tracking-[0.25em] text-sky-300">DEVICE INFO</div>
            <div className="mt-3 space-y-2 text-sm text-slate-300">
              <div>اسم المحطة: Dashboard Attendance Terminal</div>
              <div>المنصة: {platform}</div>
              <div>الوقت الحالي: {new Date().toLocaleString('ar-EG')}</div>
              <div>الموقع: غير مفعل بعد</div>
              <div className="text-xs text-slate-500">هوية الجهاز تدار محليًا من Electron</div>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
            <div className="text-xs font-bold tracking-[0.25em] text-emerald-300">QR SCAN</div>
            <form onSubmit={handleSubmit} className="mt-3 space-y-3">
              <input
                type="password"
                value={qrInput}
                onChange={(event) => setQrInput(event.target.value)}
                placeholder="امسح QR هنا..."
                className="w-full rounded-2xl border border-slate-700 bg-slate-950 px-4 py-3 text-slate-100 outline-none placeholder:text-slate-500 focus:border-emerald-500"
                disabled={scanMutation.isPending}
              />
              <button
                type="submit"
                disabled={scanMutation.isPending}
                className="w-full rounded-2xl bg-emerald-400 px-4 py-3 font-black text-slate-950 transition hover:bg-emerald-300 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {scanMutation.isPending ? 'جارٍ المسح...' : 'مسح وتسجيل'}
              </button>
            </form>
          </div>
        </div>

        {feedback ? (
          <div
            className={`mt-4 rounded-2xl border p-4 text-sm ${
              feedback.type === 'success'
                ? 'border-emerald-500/30 bg-emerald-950/20 text-emerald-100'
                : feedback.code === 'DEVICE_UNTRUSTED'
                ? 'border-amber-500/30 bg-amber-950/20 text-amber-100'
                : 'border-rose-500/30 bg-rose-950/20 text-rose-100'
            }`}
          >
            {feedback.message}
          </div>
        ) : null}

        <div className="mt-4 rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="text-xs font-bold tracking-[0.25em] text-violet-300">LAST RESULT</div>
          <h3 className="mt-2 text-lg font-black text-white">آخر نتيجة</h3>
          {lastScan ? (
            <div className="mt-3 text-sm leading-7 text-slate-300">
              <div>الموظف: {lastScan.staffName}</div>
              <div>الحركة: {lastScan.action || 'غير معروف'}</div>
              <div>الحالة: {lastScan.state || 'غير معروف'}</div>
            </div>
          ) : (
            <div className="mt-3 text-sm text-slate-500">لم يتم مسح أي QR بعد</div>
          )}
        </div>
      </div>
    </div>
  );
}

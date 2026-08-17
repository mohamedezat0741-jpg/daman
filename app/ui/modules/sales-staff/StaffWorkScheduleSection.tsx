import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { EmployeeWorkSchedule, QueryResult, SalesStaffRow, UpcomingQrDelivery, WorkdayKey } from '@shared/types/ipc';
import { AlertPanel, TableShell, formatDateTime } from '../common/ModuleShell';

const weekdays: Array<{ key: WorkdayKey; label: string }> = [
  { key: 'sat', label: 'السبت' },
  { key: 'sun', label: 'الأحد' },
  { key: 'mon', label: 'الاثنين' },
  { key: 'tue', label: 'الثلاثاء' },
  { key: 'wed', label: 'الأربعاء' },
  { key: 'thu', label: 'الخميس' },
  { key: 'fri', label: 'الجمعة' }
];

function ensureOk<T>(result: QueryResult<T>) {
  if (!result.ok) throw new Error(result.error || 'تعذر تحميل البيانات');
  return result.data as T;
}

export function StaffWorkScheduleSection({
  selectedStaff,
  actorUserId,
  canManage
}: {
  selectedStaff: SalesStaffRow | null;
  actorUserId: string;
  canManage: boolean;
}) {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const [form, setForm] = useState<EmployeeWorkSchedule | null>(null);

  const scheduleQuery = useQuery({
    queryKey: ['employee-work-schedule', selectedStaff?.id],
    enabled: Boolean(selectedStaff?.id),
    queryFn: async () => ensureOk<EmployeeWorkSchedule>(await window.daman.getEmployeeWorkSchedule({ staffId: selectedStaff!.id }))
  });
  const deliveriesQuery = useQuery({
    queryKey: ['employee-schedule-upcoming-deliveries'],
    queryFn: async () => ensureOk<UpcomingQrDelivery[]>(await window.daman.getUpcomingEmployeeQrDeliveries({ limit: 25 })),
    refetchInterval: 10000
  });

  useEffect(() => {
    if (scheduleQuery.data) setForm(scheduleQuery.data);
  }, [scheduleQuery.data]);

  const saveSchedule = useMutation({
    mutationFn: async () => {
      if (!selectedStaff?.id || !form) throw new Error('اختر موظفًا أولًا');
      return ensureOk<EmployeeWorkSchedule>(await window.daman.saveEmployeeWorkSchedule({
        staffId: selectedStaff.id,
        actorUserId,
        workDays: form.workDays,
        shiftStartTime: form.shiftStartTime,
        shiftEndTime: form.shiftEndTime,
        sendQrMinutesBefore: form.sendQrMinutesBefore,
        autoQrEnabled: form.autoQrEnabled,
        whatsappPhone: form.whatsappPhone || null
      }));
    },
    onSuccess: async () => {
      setStatus({ tone: 'success', text: 'تم حفظ مواعيد العمل وإعدادات الإرسال التلقائي.' });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['employee-work-schedule', selectedStaff?.id] }),
        queryClient.invalidateQueries({ queryKey: ['employee-schedule-upcoming-deliveries'] })
      ]);
    },
    onError: (error) => setStatus({ tone: 'error', text: (error as Error).message })
  });

  const toggleDay = (day: WorkdayKey) => {
    setForm((current) => {
      if (!current) return current;
      const next = current.workDays.includes(day)
        ? current.workDays.filter((item) => item !== day)
        : [...current.workDays, day];
      return { ...current, workDays: next };
    });
  };

  return (
    <section className="rounded-[32px] border border-slate-800 bg-slate-950/75 p-5 shadow-2xl shadow-black/20">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-bold tracking-[0.3em] text-emerald-300">WORK SCHEDULE</p>
          <h3 className="mt-2 text-2xl font-black text-white">مواعيد العمل</h3>
          <p className="mt-1 text-sm leading-6 text-slate-400">تحديد أيام العمل ووقت الحضور والانصراف وإرسال QR التلقائي قبل بداية الشيفت عبر WhatsApp Queue.</p>
        </div>
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 px-4 py-3 text-sm text-slate-300">
          {selectedStaff ? `الموظف المحدد: ${selectedStaff.name}` : 'اختر موظفًا من لوحة التشغيل أولًا'}
        </div>
      </div>

      {status ? <div className="mt-4"><AlertPanel tone={status.tone}>{status.text}</AlertPanel></div> : null}

      <div className="mt-5 grid gap-5 xl:grid-cols-[1fr_420px]">
        <div className="rounded-3xl border border-slate-800 bg-slate-950/60 p-5">
          {!selectedStaff || !form ? (
            <div className="rounded-3xl border border-dashed border-slate-700 bg-slate-950/80 p-8 text-center text-sm text-slate-500">
              اختر موظفًا من Live Staff Operations لعرض أو تعديل جدول عمله.
            </div>
          ) : (
            <div className="space-y-4">
              <div className="grid gap-3 md:grid-cols-2">
                <label className="grid gap-2 text-sm text-slate-300">
                  <span>رقم WhatsApp الموظف</span>
                  <input value={form.whatsappPhone || ''} onChange={(event) => setForm({ ...form, whatsappPhone: event.target.value })} className="rounded-2xl border border-slate-700 bg-slate-950 px-4 py-3 text-sm text-slate-100" placeholder="رقم الموظف" />
                </label>
                <label className="flex items-center gap-3 rounded-2xl border border-slate-800 bg-slate-900/70 px-4 py-3 text-sm text-slate-200">
                  <input type="checkbox" checked={form.autoQrEnabled} onChange={(event) => setForm({ ...form, autoQrEnabled: event.target.checked })} />
                  تفعيل الإرسال التلقائي قبل الحضور
                </label>
              </div>

              <div>
                <div className="mb-2 text-sm font-bold text-slate-200">أيام العمل</div>
                <div className="flex flex-wrap gap-2">
                  {weekdays.map((day) => {
                    const active = form.workDays.includes(day.key);
                    return (
                      <button
                        key={day.key}
                        type="button"
                        onClick={() => toggleDay(day.key)}
                        className={`rounded-full px-4 py-2 text-sm font-bold transition ${active ? 'bg-emerald-500 text-slate-950' : 'border border-slate-700 bg-slate-950 text-slate-300'}`}
                      >
                        {day.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid gap-3 md:grid-cols-4">
                <label className="grid gap-2 text-sm text-slate-300">
                  <span>وقت الحضور</span>
                  <input type="time" value={form.shiftStartTime} onChange={(event) => setForm({ ...form, shiftStartTime: event.target.value })} className="rounded-2xl border border-slate-700 bg-slate-950 px-4 py-3 text-sm text-slate-100" />
                </label>
                <label className="grid gap-2 text-sm text-slate-300">
                  <span>وقت الانصراف</span>
                  <input type="time" value={form.shiftEndTime} onChange={(event) => setForm({ ...form, shiftEndTime: event.target.value })} className="rounded-2xl border border-slate-700 bg-slate-950 px-4 py-3 text-sm text-slate-100" />
                </label>
                <label className="grid gap-2 text-sm text-slate-300">
                  <span>إرسال QR قبل الحضور</span>
                  <select value={String(form.sendQrMinutesBefore)} onChange={(event) => setForm({ ...form, sendQrMinutesBefore: Number(event.target.value) })} className="rounded-2xl border border-slate-700 bg-slate-950 px-4 py-3 text-sm text-slate-100">
                    <option value="15">15 دقيقة</option>
                    <option value="30">30 دقيقة</option>
                    <option value="60">60 دقيقة</option>
                    <option value="90">90 دقيقة</option>
                    <option value="120">120 دقيقة</option>
                  </select>
                </label>
                <div className="grid content-end">
                  <button disabled={!canManage || saveSchedule.isPending} onClick={() => saveSchedule.mutate()} className="rounded-2xl bg-emerald-500 px-4 py-3 text-sm font-black text-slate-950 disabled:opacity-50">حفظ الجدول</button>
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="rounded-3xl border border-slate-800 bg-slate-950/60 p-5">
          <h4 className="text-lg font-black text-white">عمليات التسليم القادمة</h4>
          <div className="mt-4 space-y-3">
            {(deliveriesQuery.data ?? []).slice(0, 8).map((delivery) => (
              <div key={delivery.deliveryKey} className="rounded-2xl border border-slate-800 bg-slate-900/70 p-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="font-bold text-white">{delivery.staffName}</div>
                  <div className="text-xs text-slate-500">{delivery.status}</div>
                </div>
                <div className="mt-1 text-sm text-slate-400">{delivery.workDate} | {delivery.shiftStartTime} - {delivery.shiftEndTime}</div>
                <div className="mt-1 text-xs text-slate-500">التسليم: {formatDateTime(delivery.deliveryAt)}</div>
              </div>
            ))}
            {!deliveriesQuery.data?.length ? <div className="rounded-2xl border border-dashed border-slate-700 bg-slate-950/80 p-5 text-center text-sm text-slate-500">لا توجد تسليمات QR مجدولة بعد.</div> : null}
          </div>
        </div>
      </div>

      <div className="mt-5">
        <TableShell
          headers={['الموظف', 'تاريخ العمل', 'الشيفت', 'وقت الإرسال', 'الحالة']}
          emptyText="لا توجد تسليمات مجدولة مسجلة."
          rows={(deliveriesQuery.data ?? []).map((delivery) => [
            delivery.staffName,
            delivery.workDate,
            `${delivery.shiftStartTime} - ${delivery.shiftEndTime}`,
            formatDateTime(delivery.deliveryAt),
            delivery.status
          ])}
        />
      </div>
    </section>
  );
}

import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@ui/auth/AuthContext';
import type {
  QueryResult,
  UpcomingQrDelivery,
  WhatsAppLogRow,
  WhatsAppProcessResult,
  WhatsAppQueueCenterRow,
  WhatsAppQueueOverview,
  WhatsAppStatus,
  WhatsAppTemplateRow
} from '@shared/types/ipc';
import { AlertPanel, ModuleShell, StatGrid, TableShell, formatDateTime } from '../common/ModuleShell';

type TabKey = 'overview' | 'session' | 'queue' | 'templates' | 'manual' | 'logs';
type StatusTone = 'neutral' | 'success' | 'warning' | 'error';

function ensureOk<T>(result: QueryResult<T>) {
  if (!result.ok) throw new Error(result.error || 'تعذر تحميل البيانات');
  return result.data as T;
}

const tabLabels: Array<{ key: TabKey; label: string }> = [
  { key: 'overview', label: 'نظرة عامة' },
  { key: 'session', label: 'الجلسة' },
  { key: 'queue', label: 'الطابور' },
  { key: 'templates', label: 'قوالب الرسائل' },
  { key: 'manual', label: 'إرسال يدوي' },
  { key: 'logs', label: 'السجلات' }
];

const templatePresets = [
  {
    code: 'employee_attendance_qr',
    name: 'كارت حضور الموظف',
    bodyText: 'DAMAN POS\nكارت حضور الموظف\n\nالموظف: {{employeeName}}\nالكود: {{employeeCode}}\nPIN: {{pin}}\n\nاستخدم QR المرفق لتسجيل الحضور والانصراف من محطة الحضور المعتمدة.'
  },
  {
    code: 'employee_attendance_reminder',
    name: 'تذكير الحضور',
    bodyText: 'تذكير بالحضور اليوم. برجاء تجهيز كارت الحضور قبل بداية الشيفت.'
  },
  {
    code: 'employee_late_warning',
    name: 'تنبيه تأخير',
    bodyText: 'تنبيه تأخير: يرجى التواصل مع الإدارة إذا كان هناك عذر قبل بدء الشيفت.'
  },
  {
    code: 'employee_shift_end',
    name: 'تذكير نهاية الشيفت',
    bodyText: 'تذكير بانتهاء الشيفت. يرجى تسجيل الانصراف من محطة الحضور المعتمدة.'
  },
  {
    code: 'invoice_message',
    name: 'رسالة فاتورة',
    bodyText: 'نرسل لك فاتورتك من DAMAN POS. شكرًا لتعاملكم معنا.'
  },
  {
    code: 'maintenance_update',
    name: 'تحديث صيانة',
    bodyText: 'تحديث حالة الصيانة: الجهاز ما زال قيد المتابعة وسيتم التواصل معك فور الانتهاء.'
  },
  {
    code: 'marketing_campaign',
    name: 'حملة تسويقية',
    bodyText: 'عرض جديد من DAMAN POS. يسعدنا خدمتك في أقرب وقت.'
  },
  {
    code: 'custom_message',
    name: 'رسالة مخصصة',
    bodyText: 'اكتب رسالتك المخصصة هنا.'
  }
];

function statusTone(connected: boolean, state: string): StatusTone {
  if (connected) return 'success';
  if (state === 'initializing' || state === 'reconnecting') return 'warning';
  return 'error';
}

function statusLabel(value: string) {
  switch (value) {
    case 'scheduled': return 'مجدولة';
    case 'pending': return 'معلق';
    case 'sending': return 'جارٍ الإرسال';
    case 'retrying': return 'إعادة المحاولة';
    case 'sent': return 'تم الإرسال';
    case 'failed': return 'فشل';
    case 'cancelled': return 'ملغاة';
    case 'queued': return 'في الانتظار';
    default: return value || 'غير معروف';
  }
}

function recipientTypeLabel(value: string) {
  switch (value) {
    case 'employee': return 'موظف';
    case 'customer': return 'عميل';
    case 'supplier': return 'مورد';
    case 'maintenance': return 'صيانة';
    case 'system': return 'نظام';
    case 'marketing': return 'تسويق';
    case 'staff_attendance': return 'حضور الموظفين';
    default: return value || 'غير معروف';
  }
}

function deliveryStatusLabel(value: string) {
  switch (value) {
    case 'scheduled': return 'مجدولة';
    case 'sent': return 'تم الإرسال';
    case 'missed': return 'فائتة';
    default: return value || 'غير معروف';
  }
}

export function WhatsAppCenterPage() {
  const queryClient = useQueryClient();
  const { session } = useAuth();
  const actorUserId = session?.user.id ?? '';
  const [tab, setTab] = useState<TabKey>('overview');
  const [banner, setBanner] = useState<{ tone: StatusTone; text: string } | null>(null);
  const [queueSearch, setQueueSearch] = useState('');
  const [queueStatus, setQueueStatus] = useState('');
  const [queueRecipientType, setQueueRecipientType] = useState('');
  const [queueMessageType, setQueueMessageType] = useState('');
  const [payloadPreview, setPayloadPreview] = useState<WhatsAppQueueCenterRow | null>(null);
  const [templateId, setTemplateId] = useState('');
  const [templateCode, setTemplateCode] = useState('employee_attendance_qr');
  const [templateName, setTemplateName] = useState('كارت حضور الموظف');
  const [templateBody, setTemplateBody] = useState(templatePresets[0].bodyText);
  const [manualRecipientType, setManualRecipientType] = useState('employee');
  const [manualPhone, setManualPhone] = useState('');
  const [manualRecipientName, setManualRecipientName] = useState('');
  const [manualMessageType, setManualMessageType] = useState('free_text');
  const [manualTemplateCode, setManualTemplateCode] = useState('custom_message');
  const [manualMessage, setManualMessage] = useState('');
  const [logSearch, setLogSearch] = useState('');
  const [logStatus, setLogStatus] = useState('');

  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['whatsapp-center-status'] }),
      queryClient.invalidateQueries({ queryKey: ['whatsapp-center-queue-overview'] }),
      queryClient.invalidateQueries({ queryKey: ['whatsapp-center-queue'] }),
      queryClient.invalidateQueries({ queryKey: ['whatsapp-center-logs'] }),
      queryClient.invalidateQueries({ queryKey: ['whatsapp-center-templates'] }),
      queryClient.invalidateQueries({ queryKey: ['employee-schedule-upcoming-deliveries'] })
    ]);
  };

  const statusQuery = useQuery({
    queryKey: ['whatsapp-center-status'],
    queryFn: async () => ensureOk<WhatsAppStatus>(await window.daman.getWhatsAppStatus()),
    refetchInterval: 5000
  });
  const queueOverviewQuery = useQuery({
    queryKey: ['whatsapp-center-queue-overview'],
    queryFn: async () => ensureOk<WhatsAppQueueOverview>(await window.daman.getWhatsAppQueueOverview()),
    refetchInterval: 5000
  });
  const queueQuery = useQuery({
    queryKey: ['whatsapp-center-queue', queueSearch, queueStatus, queueRecipientType, queueMessageType],
    queryFn: async () => ensureOk<WhatsAppQueueCenterRow[]>(await window.daman.listWhatsAppQueue({ limit: 250, search: queueSearch, status: queueStatus, recipientType: queueRecipientType, messageType: queueMessageType })),
    refetchInterval: 5000
  });
  const templatesQuery = useQuery({
    queryKey: ['whatsapp-center-templates'],
    queryFn: async () => ensureOk<WhatsAppTemplateRow[]>(await window.daman.listWhatsAppTemplates())
  });
  const logsQuery = useQuery({
    queryKey: ['whatsapp-center-logs', logSearch, logStatus],
    queryFn: async () => ensureOk<WhatsAppLogRow[]>(await window.daman.listWhatsAppLogs({ limit: 200, search: logSearch, status: logStatus })),
    refetchInterval: 5000
  });
  const deliveriesQuery = useQuery({
    queryKey: ['employee-schedule-upcoming-deliveries'],
    queryFn: async () => ensureOk<UpcomingQrDelivery[]>(await window.daman.getUpcomingEmployeeQrDeliveries({ limit: 50 })),
    refetchInterval: 10000
  });

  const reconnect = useMutation({
    mutationFn: async () => ensureOk(await window.daman.reconnectWhatsApp()),
    onSuccess: async () => {
      setBanner({ tone: 'success', text: 'تم طلب إعادة الاتصال بجلسة واتساب.' });
      await refresh();
    },
    onError: (error) => setBanner({ tone: 'error', text: (error as Error).message })
  });
  const disconnect = useMutation({
    mutationFn: async () => ensureOk(await window.daman.disconnectWhatsApp(actorUserId)),
    onSuccess: async () => {
      setBanner({ tone: 'success', text: 'تم فصل جلسة واتساب.' });
      await refresh();
    },
    onError: (error) => setBanner({ tone: 'error', text: (error as Error).message })
  });
  const processQueue = useMutation({
    mutationFn: async () => ensureOk<WhatsAppProcessResult>(await window.daman.processWhatsAppQueue(25)),
    onSuccess: async (result) => {
      setBanner({ tone: 'success', text: `تمت معالجة ${result.processed} عنصر من الطابور.` });
      await refresh();
    },
    onError: (error) => setBanner({ tone: 'error', text: (error as Error).message })
  });
  const runDueJobs = useMutation({
    mutationFn: async () => ensureOk(await window.daman.runWhatsAppSchedulerDueJobs()),
    onSuccess: async () => {
      setBanner({ tone: 'success', text: 'تم تشغيل فحص الرسائل المجدولة المستحقة.' });
      await refresh();
    },
    onError: (error) => setBanner({ tone: 'error', text: (error as Error).message })
  });
  const cancelQueueItem = useMutation({
    mutationFn: async (queueId: string) => ensureOk(await window.daman.cancelWhatsAppQueueItem({ queueId, actorUserId })),
    onSuccess: async () => {
      setBanner({ tone: 'success', text: 'تم إلغاء عنصر الطابور.' });
      await refresh();
    },
    onError: (error) => setBanner({ tone: 'error', text: (error as Error).message })
  });
  const retryQueueItem = useMutation({
    mutationFn: async (queueId: string) => ensureOk(await window.daman.retryWhatsAppQueueItem({ queueId, actorUserId })),
    onSuccess: async () => {
      setBanner({ tone: 'success', text: 'تمت إعادة العنصر إلى الانتظار.' });
      await refresh();
    },
    onError: (error) => setBanner({ tone: 'error', text: (error as Error).message })
  });
  const sendQueueNow = useMutation({
    mutationFn: async (queueId: string) => ensureOk(await window.daman.sendWhatsAppQueueItemNow({ queueId, actorUserId })),
    onSuccess: async () => {
      setBanner({ tone: 'success', text: 'تم تنفيذ الإرسال الفوري للعنصر.' });
      await refresh();
    },
    onError: (error) => setBanner({ tone: 'error', text: (error as Error).message })
  });
  const saveTemplate = useMutation({
    mutationFn: async () => ensureOk(await window.daman.saveWhatsAppTemplate({ id: templateId || undefined, code: templateCode, name: templateName, bodyText: templateBody, isActive: true, actorUserId })),
    onSuccess: async () => {
      setBanner({ tone: 'success', text: templateId ? 'تم تحديث القالب.' : 'تم حفظ القالب.' });
      setTemplateId('');
      await refresh();
    },
    onError: (error) => setBanner({ tone: 'error', text: (error as Error).message })
  });
  const deleteTemplate = useMutation({
    mutationFn: async (id: string) => ensureOk(await window.daman.deleteWhatsAppTemplate({ templateId: id, actorUserId })),
    onSuccess: async () => {
      setBanner({ tone: 'success', text: 'تم حذف القالب.' });
      await refresh();
    },
    onError: (error) => setBanner({ tone: 'error', text: (error as Error).message })
  });
  const sendManual = useMutation({
    mutationFn: async () => ensureOk(await window.daman.sendWhatsAppManual({
      actorUserId,
      phone: manualPhone,
      recipientName: manualRecipientName || null,
      entityType: manualRecipientType,
      entityId: null,
      messageType: manualMessageType,
      message: manualMessage
    })),
    onSuccess: async () => {
      setBanner({ tone: 'success', text: 'تمت إضافة الرسالة اليدوية إلى الطابور.' });
      setManualPhone('');
      setManualRecipientName('');
      setManualMessage('');
      await refresh();
    },
    onError: (error) => setBanner({ tone: 'error', text: (error as Error).message })
  });

  const status = statusQuery.data;
  const queueOverview = queueOverviewQuery.data;
  const queueRows = queueQuery.data ?? [];
  const templates = templatesQuery.data ?? [];
  const logs = logsQuery.data ?? [];
  const deliveries = deliveriesQuery.data ?? [];

  const healthTone = statusTone(Boolean(status?.connected), status?.state || '');
  const messagesToday = useMemo(() => logs.filter((row) => row.createdAt?.slice(0, 10) === new Date().toISOString().slice(0, 10)).length, [logs]);
  const previewBody = useMemo(() => {
    const template = templates.find((row) => row.code === manualTemplateCode) ?? templatePresets.find((row) => row.code === manualTemplateCode);
    if (!template) return manualMessage;
    return (template.bodyText || '').replace('{{employeeName}}', manualRecipientName || 'اسم المستلم').replace('{{employeeCode}}', 'EMP-001').replace('{{pin}}', '0000');
  }, [templates, manualTemplateCode, manualRecipientName, manualMessage]);

  return (
    <ModuleShell title="WhatsApp Operations Center" subtitle="مركز تشغيل مستقل لواتساب: الجلسة، الطابور العام، قوالب الرسائل، الإرسال اليدوي، والسجل التشغيلي بدون تكديس داخل الإعدادات.">
      {banner ? <div className="mb-4"><AlertPanel tone={banner.tone}>{banner.text}</AlertPanel></div> : null}

      <div className="mb-5 flex flex-wrap gap-2">
        {tabLabels.map((item) => (
          <button
            key={item.key}
            onClick={() => setTab(item.key)}
            className={`rounded-2xl px-4 py-2 text-sm font-bold transition ${tab === item.key ? 'bg-emerald-500 text-slate-950' : 'border border-slate-700 bg-slate-950 text-slate-200 hover:bg-slate-900'}`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === 'overview' ? (
        <div className="space-y-5">
          {statusQuery.isLoading ? <QueryStateNotice tone="loading">جاري تحميل حالة واتساب...</QueryStateNotice> : null}
          {statusQuery.isError ? <QueryStateNotice tone="error">تعذر تحميل حالة واتساب.</QueryStateNotice> : null}
          {queueOverviewQuery.isLoading ? <QueryStateNotice tone="loading">جاري تحميل ملخص الطابور...</QueryStateNotice> : null}
          {queueOverviewQuery.isError ? <QueryStateNotice tone="error">تعذر تحميل ملخص الطابور.</QueryStateNotice> : null}
          <StatGrid items={[
            { label: 'حالة الاتصال', value: status?.connected ? 'متصل' : 'غير متصل' },
            { label: 'عدد الرسائل اليوم', value: messagesToday },
            { label: 'ناجح', value: queueOverview?.sentCount ?? 0 },
            { label: 'فشل', value: queueOverview?.failedCount ?? 0 },
            { label: 'معلق', value: queueOverview?.pendingCount ?? 0 },
            { label: 'قيد المعالجة', value: queueOverview?.processingCount ?? 0 }
          ]} />
          <div className="grid gap-4 xl:grid-cols-[1.1fr_0.9fr]">
            <div className="rounded-3xl border border-slate-800 bg-slate-950/70 p-5">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-xl font-black text-white">نظرة عامة</h3>
                  <p className="mt-1 text-sm text-slate-400">صورة سريعة على صحة الجلسة والطابور العام.</p>
                </div>
                <span className={`rounded-full px-3 py-1 text-xs font-bold ${healthTone === 'success' ? 'bg-emerald-500/15 text-emerald-200' : healthTone === 'warning' ? 'bg-amber-500/15 text-amber-200' : 'bg-rose-500/15 text-rose-200'}`}>
                  {status?.info || 'غير معروف'}
                </span>
              </div>
              <div className="mt-4 grid gap-3 md:grid-cols-2">
                <InfoCard label="آخر QR" value={status?.lastQrAt ? formatDateTime(status.lastQrAt) : 'لا يوجد'} />
                <InfoCard label="اسم الجلسة" value={status?.sessionName || '—'} />
                <InfoCard label="الحساب" value={status?.me || '—'} />
                <InfoCard label="المكتبة" value={status?.dependencyReady ? 'جاهزة' : 'غير مثبتة'} />
              </div>
              {status?.lastError ? <div className="mt-4 rounded-2xl border border-rose-800/70 bg-rose-950/20 p-3 text-sm text-rose-200">{status.lastError}</div> : null}
            </div>
            <div className="rounded-3xl border border-slate-800 bg-slate-950/70 p-5">
              <h3 className="text-xl font-black text-white">عمليات التسليم القادمة</h3>
              <p className="mt-1 text-sm text-slate-400">آخر مواعيد الإرسال المجدول من جداول الموظفين.</p>
              {deliveriesQuery.isLoading ? <div className="mt-3"><QueryStateNotice tone="loading">جاري تحميل عمليات التسليم القادمة...</QueryStateNotice></div> : null}
              {deliveriesQuery.isError ? <div className="mt-3"><QueryStateNotice tone="error">تعذر تحميل عمليات التسليم القادمة.</QueryStateNotice></div> : null}
              <div className="mt-4 space-y-3">
                {deliveries.slice(0, 6).map((delivery) => (
                  <div key={delivery.deliveryKey} className="rounded-2xl border border-slate-800 bg-slate-900/70 p-3">
                    <div className="flex items-center justify-between gap-3">
                      <div className="font-bold text-white">{delivery.staffName}</div>
                      <div className="text-xs text-slate-400">{deliveryStatusLabel(delivery.status)}</div>
                    </div>
                    <div className="mt-1 text-sm text-slate-400">{delivery.workDate} | {delivery.shiftStartTime} - {delivery.shiftEndTime}</div>
                    <div className="mt-1 text-xs text-slate-500">وقت الإرسال: {formatDateTime(delivery.deliveryAt)}</div>
                  </div>
                ))}
                {!deliveries.length ? <div className="rounded-2xl border border-dashed border-slate-700 bg-slate-950/80 p-5 text-center text-sm text-slate-500">لا توجد عمليات تسليم مجدولة بعد.</div> : null}
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {tab === 'session' ? (
        <div className="grid gap-4 xl:grid-cols-[1fr_420px]">
          <div className="rounded-3xl border border-slate-800 bg-slate-950/70 p-5">
            <h3 className="text-xl font-black text-white">حالة الجلسة</h3>
            <p className="mt-1 text-sm text-slate-400">التحكم في جلسة واتساب بدون خلطها مع إدارة القوالب أو السجل.</p>
            <div className="mt-4 grid gap-3 md:grid-cols-2">
              <InfoCard label="الحالة" value={status?.state || '—'} />
              <InfoCard label="آخر اتصال" value={status?.connected ? 'متصل الآن' : 'غير متصل'} />
              <InfoCard label="رقم الجلسة" value={status?.sessionName || '—'} />
              <InfoCard label="حالة العميل" value={status?.info || '—'} />
            </div>
            <div className="mt-5 rounded-2xl border border-amber-700/50 bg-amber-950/20 px-4 py-3 text-sm text-amber-100">تنبيه: أزرار هذه المنطقة تتحكم في جلسة واتساب الحقيقية وقد تشغل معالجة رسائل فعلية. لا تستخدمها أثناء الاختبار إلا إذا كنت متأكدًا.</div>
            <div className="mt-3 flex flex-wrap gap-2">
              <button onClick={() => reconnect.mutate()} className="rounded-2xl bg-sky-600 px-4 py-2 font-bold text-white">إعادة الاتصال</button>
              <button onClick={() => disconnect.mutate()} className="rounded-2xl bg-rose-600 px-4 py-2 font-bold text-white">تسجيل الخروج</button>
              <button onClick={() => processQueue.mutate()} className="rounded-2xl border border-slate-700 px-4 py-2 font-bold text-slate-100">تشغيل المعالجة</button>
              <button onClick={() => runDueJobs.mutate()} className="rounded-2xl border border-emerald-700 bg-emerald-950/30 px-4 py-2 font-bold text-emerald-100">تنفيذ المهام المجدولة</button>
            </div>
            <div className="mt-5 rounded-2xl border border-slate-800 bg-slate-900/60 p-4 text-sm text-slate-300">
              <div>حالة العميل: {status?.info || '—'}</div>
              <div className="mt-1">آخر خطأ: {status?.lastError || 'لا يوجد'}</div>
              <div className="mt-1">تسجيل الدخول عبر QR يظهر في البطاقة الجانبية عندما تكون الجلسة بانتظار التوثيق.</div>
            </div>
          </div>
          <div className="rounded-3xl border border-slate-800 bg-slate-950/70 p-5">
            <h3 className="text-xl font-black text-white">تسجيل الدخول عبر QR</h3>
            <p className="mt-1 text-sm text-slate-400">التوثيق الأولي للجلسة أو إعادة الربط.</p>
            {status?.qrCodeDataUrl ? (
              <img src={status.qrCodeDataUrl} alt="WhatsApp QR Login" className="mt-5 w-full rounded-3xl bg-white p-4" />
            ) : (
              <div className="mt-5 rounded-3xl border border-dashed border-slate-700 bg-slate-900/60 p-10 text-center text-sm text-slate-500">لا يوجد QR حاليًا.</div>
            )}
          </div>
        </div>
      ) : null}

      {tab === 'queue' ? (
        <div className="space-y-4">
          <div className="grid gap-3 md:grid-cols-4">
            <input value={queueSearch} onChange={(event) => setQueueSearch(event.target.value)} placeholder="بحث بالاسم أو الرقم" className="rounded-2xl border border-slate-700 bg-slate-950 px-4 py-3 text-sm text-slate-100" />
            <select value={queueStatus} onChange={(event) => setQueueStatus(event.target.value)} className="rounded-2xl border border-slate-700 bg-slate-950 px-4 py-3 text-sm text-slate-100">
              <option value="">كل الحالات</option>
              <option value="scheduled">مجدولة</option>
              <option value="pending">معلق</option>
              <option value="sending">جارٍ الإرسال</option>
              <option value="retrying">إعادة المحاولة</option>
              <option value="sent">تم الإرسال</option>
              <option value="failed">فشل</option>
              <option value="cancelled">ملغاة</option>
            </select>
            <select value={queueRecipientType} onChange={(event) => setQueueRecipientType(event.target.value)} className="rounded-2xl border border-slate-700 bg-slate-950 px-4 py-3 text-sm text-slate-100">
              <option value="">كل الأنواع</option>
              <option value="employee">موظف</option>
              <option value="customer">عميل</option>
              <option value="supplier">مورد</option>
              <option value="maintenance">صيانة</option>
              <option value="system">نظام</option>
              <option value="marketing">تسويق</option>
              <option value="staff_attendance">حضور الموظفين</option>
            </select>
            <select value={queueMessageType} onChange={(event) => setQueueMessageType(event.target.value)} className="rounded-2xl border border-slate-700 bg-slate-950 px-4 py-3 text-sm text-slate-100">
              <option value="">كل أنواع الرسائل</option>
              <option value="employee_attendance_qr">employee_attendance_qr</option>
              <option value="employee_checkin">employee_checkin</option>
              <option value="employee_checkout">employee_checkout</option>
              <option value="invoice">invoice</option>
              <option value="maintenance_update">maintenance_update</option>
              <option value="marketing">marketing</option>
              <option value="system_alert">system_alert</option>
            </select>
          </div>
          <div className="rounded-2xl border border-amber-700/50 bg-amber-950/20 px-4 py-3 text-sm text-amber-100">تنبيه: تشغيل المعالجة أو الإرسال الآن قد يرسل رسائل واتساب فعلية للعناصر الموجودة في الطابور.</div>
          <div className="flex justify-end">
            <button onClick={() => processQueue.mutate()} className="rounded-2xl bg-emerald-500 px-4 py-3 text-sm font-black text-slate-950">تشغيل المعالجة</button>
          </div>
          {queueQuery.isLoading ? <QueryStateNotice tone="loading">جاري تحميل رسائل الطابور...</QueryStateNotice> : null}
          {queueQuery.isError ? <QueryStateNotice tone="error">تعذر تحميل رسائل الطابور.</QueryStateNotice> : null}
          <TableShell
            headers={['المستلم', 'النوع', 'الحالة', 'المحاولات', 'وقت الجدولة', 'وقت الإرسال', 'الخطأ', 'إجراءات']}
            emptyText="لا توجد رسائل في الطابور."
            rows={queueRows.map((row) => [
              <div key={`${row.id}-recipient`}><div className="font-bold text-white">{row.recipientName || 'غير مسمى'}</div><div className="text-xs text-slate-500">{row.recipientPhone}</div></div>,
              <div key={`${row.id}-type`}><div>{recipientTypeLabel(row.recipientType)}</div><div className="text-xs text-slate-500">{row.messageType}</div><div className="text-[11px] text-slate-600">{row.sourceModule || 'system'}</div></div>,
              <span key={`${row.id}-status`} className={`inline-flex rounded-full px-3 py-1 text-xs font-bold ${row.status === 'sent' ? 'bg-emerald-500/15 text-emerald-200' : row.status === 'failed' ? 'bg-rose-500/15 text-rose-200' : row.status === 'sending' ? 'bg-sky-500/15 text-sky-200' : row.status === 'retrying' ? 'bg-amber-500/15 text-amber-200' : row.status === 'cancelled' ? 'bg-slate-700 text-slate-200' : 'bg-violet-500/15 text-violet-200'}`}>{statusLabel(row.status)}</span>,
              `${row.attemptsCount}/${row.maxAttempts ?? 5}`,
              <div key={`${row.id}-time`}><div>{formatDateTime(row.scheduledAt)}</div><div className="text-xs text-slate-500">{row.nextRetryAt ? `إعادة: ${formatDateTime(row.nextRetryAt)}` : row.lockedAt ? `مقفلة: ${formatDateTime(row.lockedAt)}` : '—'}</div></div>,
              row.sentAt ? formatDateTime(row.sentAt) : '—',
              <div key={`${row.id}-payload`} className="max-w-xs whitespace-pre-wrap text-xs text-slate-300">{row.failedReason || '—'}</div>,
              <div key={`${row.id}-actions`} className="flex flex-wrap gap-2">
                <button onClick={() => sendQueueNow.mutate(row.id)} className="rounded-xl border border-emerald-700 px-3 py-1 text-xs text-emerald-100">إرسال الآن</button>
                <button onClick={() => retryQueueItem.mutate(row.id)} className="rounded-xl border border-sky-700 px-3 py-1 text-xs text-sky-100">إعادة المحاولة</button>
                <button onClick={() => cancelQueueItem.mutate(row.id)} className="rounded-xl border border-rose-700 px-3 py-1 text-xs text-rose-100">إلغاء</button>
                <button onClick={() => setPayloadPreview(row)} className="rounded-xl border border-slate-600 px-3 py-1 text-xs text-slate-100">عرض الحمولة</button>
              </div>
            ])}
          />
          {payloadPreview ? (
            <div className="rounded-3xl border border-slate-800 bg-slate-950/70 p-5">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="text-lg font-black text-white">{payloadPreview.recipientName || payloadPreview.recipientPhone}</div>
                  <div className="text-xs text-slate-500">{payloadPreview.messageType}</div>
                </div>
                <button onClick={() => setPayloadPreview(null)} className="rounded-xl border border-slate-700 px-3 py-1 text-xs text-slate-100">إغلاق</button>
              </div>
              <div className="mt-4 whitespace-pre-wrap rounded-2xl border border-slate-800 bg-slate-900/70 p-4 text-sm text-slate-200">{payloadPreview.payloadText}</div>
              {payloadPreview.mediaPath ? <div className="mt-3 text-xs text-slate-500">الوسائط: {payloadPreview.mediaPath}</div> : null}
            </div>
          ) : null}
        </div>
      ) : null}

      {tab === 'templates' ? (
        <div className="grid gap-4 xl:grid-cols-[1fr_420px]">
          <div className="space-y-3">
            {templatesQuery.isLoading ? <QueryStateNotice tone="loading">جاري تحميل قوالب الرسائل...</QueryStateNotice> : null}
            {templatesQuery.isError ? <QueryStateNotice tone="error">تعذر تحميل قوالب الرسائل.</QueryStateNotice> : null}
            {!templatesQuery.isLoading && !templatesQuery.isError && templates.length === 0 ? <QueryStateNotice tone="info">لا توجد قوالب محفوظة، ويتم عرض القوالب الافتراضية.</QueryStateNotice> : null}
            {(templates.length ? templates : templatePresets).map((row: any) => (
              <div key={row.id ?? row.code} className="rounded-3xl border border-slate-800 bg-slate-950/70 p-5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-lg font-black text-white">{row.name}</h3>
                    <div className="mt-1 text-xs text-slate-500">{row.code}</div>
                  </div>
                  <div className="flex gap-2">
                    <button onClick={() => { setTemplateId(row.id ?? ''); setTemplateCode(row.code); setTemplateName(row.name); setTemplateBody(row.bodyText); }} className="rounded-xl border border-slate-700 px-3 py-1 text-xs text-slate-100">تحرير</button>
                    {row.id ? <button onClick={() => deleteTemplate.mutate(row.id)} className="rounded-xl border border-rose-700 px-3 py-1 text-xs text-rose-100">حذف</button> : null}
                  </div>
                </div>
                <div className="mt-3 whitespace-pre-wrap text-sm text-slate-300">{row.bodyText}</div>
              </div>
            ))}
          </div>
          <div className="rounded-3xl border border-slate-800 bg-slate-950/70 p-5">
            <h3 className="text-xl font-black text-white">قوالب الرسائل</h3>
            <div className="mt-3 rounded-2xl border border-slate-700 bg-slate-900/40 px-4 py-3 text-sm text-slate-300">تعديل القوالب يؤثر على الرسائل القادمة التي تستخدم هذا القالب.</div>
            <div className="mt-4 grid gap-3">
              <input value={templateCode} onChange={(event) => setTemplateCode(event.target.value)} placeholder="الكود" className="rounded-2xl border border-slate-700 bg-slate-950 px-4 py-3 text-sm text-slate-100" />
              <input value={templateName} onChange={(event) => setTemplateName(event.target.value)} placeholder="الاسم" className="rounded-2xl border border-slate-700 bg-slate-950 px-4 py-3 text-sm text-slate-100" />
              <textarea value={templateBody} onChange={(event) => setTemplateBody(event.target.value)} placeholder="محتوى الرسالة" className="min-h-[240px] rounded-2xl border border-slate-700 bg-slate-950 px-4 py-3 text-sm text-slate-100" />
              <button onClick={() => saveTemplate.mutate()} className="rounded-2xl bg-emerald-500 px-4 py-3 text-sm font-black text-slate-950">{templateId ? 'تحديث القالب' : 'حفظ القالب'}</button>
            </div>
          </div>
        </div>
      ) : null}

      {tab === 'manual' ? (
        <div className="grid gap-4 xl:grid-cols-[420px_1fr]">
          <div className="rounded-3xl border border-slate-800 bg-slate-950/70 p-5">
            <h3 className="text-xl font-black text-white">إرسال يدوي</h3>
            <div className="mt-3 rounded-2xl border border-amber-700/50 bg-amber-950/20 px-4 py-3 text-sm text-amber-100">تنبيه: الإرسال اليدوي قد يضيف رسالة فعلية إلى طابور واتساب للرقم المحدد. راجع الرقم ونص الرسالة قبل الضغط على إرسال.</div>
            <div className="mt-4 grid gap-3">
              <select value={manualRecipientType} onChange={(event) => setManualRecipientType(event.target.value)} className="rounded-2xl border border-slate-700 bg-slate-950 px-4 py-3 text-sm text-slate-100">
                <option value="employee">موظف</option>
                <option value="customer">عميل</option>
                <option value="supplier">مورد</option>
                <option value="maintenance">صيانة</option>
                <option value="system">نظام</option>
                <option value="marketing">تسويق</option>
              </select>
              <input value={manualRecipientName} onChange={(event) => setManualRecipientName(event.target.value)} placeholder="اسم المستلم" className="rounded-2xl border border-slate-700 bg-slate-950 px-4 py-3 text-sm text-slate-100" />
              <input value={manualPhone} onChange={(event) => setManualPhone(event.target.value)} placeholder="رقم الهاتف" className="rounded-2xl border border-slate-700 bg-slate-950 px-4 py-3 text-sm text-slate-100" />
              <select value={manualTemplateCode} onChange={(event) => { const next = event.target.value; setManualTemplateCode(next); const selected = templates.find((row) => row.code === next) ?? templatePresets.find((row) => row.code === next); setManualMessage(selected?.bodyText || ''); setManualMessageType(next === 'invoice_message' ? 'invoice' : next === 'maintenance_update' ? 'maintenance_update' : next === 'marketing_campaign' ? 'marketing_campaign' : 'free_text'); }} className="rounded-2xl border border-slate-700 bg-slate-950 px-4 py-3 text-sm text-slate-100">
                {templatePresets.map((row) => <option key={row.code} value={row.code}>{row.name}</option>)}
                {templates.map((row) => <option key={row.id} value={row.code}>{row.name}</option>)}
              </select>
              <textarea value={manualMessage} onChange={(event) => setManualMessage(event.target.value)} placeholder="الرسالة" className="min-h-[180px] rounded-2xl border border-slate-700 bg-slate-950 px-4 py-3 text-sm text-slate-100" />
              <button onClick={() => sendManual.mutate()} className="rounded-2xl bg-emerald-500 px-4 py-3 text-sm font-black text-slate-950">إرسال</button>
            </div>
          </div>
          <div className="rounded-3xl border border-slate-800 bg-slate-950/70 p-5">
            <h3 className="text-xl font-black text-white">معاينة</h3>
            <div className="mt-4 whitespace-pre-wrap rounded-3xl border border-slate-800 bg-slate-900/70 p-5 text-sm leading-7 text-slate-200">
              {manualMessage || previewBody || 'اكتب الرسالة أو اختر قالبًا لمعاينة المحتوى.'}
            </div>
          </div>
        </div>
      ) : null}

      {tab === 'logs' ? (
        <div className="space-y-4">
          <div className="grid gap-3 md:grid-cols-3">
            <input value={logSearch} onChange={(event) => setLogSearch(event.target.value)} placeholder="بحث في السجل" className="rounded-2xl border border-slate-700 bg-slate-950 px-4 py-3 text-sm text-slate-100" />
            <select value={logStatus} onChange={(event) => setLogStatus(event.target.value)} className="rounded-2xl border border-slate-700 bg-slate-950 px-4 py-3 text-sm text-slate-100">
              <option value="">كل الحالات</option>
              <option value="queued">في الانتظار</option>
              <option value="sent">تم الإرسال</option>
              <option value="failed">فشل</option>
            </select>
          </div>
          {logsQuery.isLoading ? <QueryStateNotice tone="loading">جاري تحميل سجلات واتساب...</QueryStateNotice> : null}
          {logsQuery.isError ? <QueryStateNotice tone="error">تعذر تحميل سجلات واتساب.</QueryStateNotice> : null}
          <TableShell
            headers={['الوقت', 'المصدر', 'المستلم', 'الحالة', 'المحاولة', 'المحتوى', 'الخطأ']}
            emptyText="لا توجد سجلات واتساب."
            rows={logs.map((row) => [
              formatDateTime(row.createdAt),
              `${row.sourceModule || row.entityType} / ${row.messageType}`,
              <div key={`${row.id}-recipient`}><div>{row.recipientName || 'غير مسمى'}</div><div className="text-xs text-slate-500">{row.recipientPhone}</div></div>,
              statusLabel(row.status),
              row.attemptNo ?? '—',
              <div key={`${row.id}-body`} className="max-w-md whitespace-pre-wrap text-xs text-slate-300">{row.messageBody}</div>,
              row.errorMessage || (row.sentAt ? `أُرسلت ${formatDateTime(row.sentAt)}` : '—')
            ])}
          />
        </div>
      ) : null}
    </ModuleShell>
  );
}

function QueryStateNotice({ tone, children }: { tone: 'loading' | 'error' | 'info'; children: ReactNode }) {
  const cls = tone === 'error'
    ? 'border-rose-800/70 bg-rose-950/20 text-rose-200'
    : tone === 'loading'
      ? 'border-slate-700 bg-slate-900/60 text-slate-300'
      : 'border-slate-700 bg-slate-900/40 text-slate-300';
  return <div className={`mb-3 rounded-2xl border px-4 py-3 text-sm ${cls}`}>{children}</div>;
}

function InfoCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
      <div className="text-xs text-slate-500">{label}</div>
      <div className="mt-2 text-sm font-bold text-white">{value}</div>
    </div>
  );
}

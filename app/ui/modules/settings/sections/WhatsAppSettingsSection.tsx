import { StatGrid, TableShell } from '../../common/ModuleShell';
import type { WhatsAppLogRow, WhatsAppQueueOverview, WhatsAppStatus, WhatsAppTemplateRow } from '../../../../shared/types/ipc';

type WhatsAppSettingsSectionProps = {
  whatsAppEnabled: boolean;
  setWhatsAppEnabled: (value: boolean) => void;
  whatsAppAutoStart: boolean;
  setWhatsAppAutoStart: (value: boolean) => void;
  whatsAppHeadless: boolean;
  setWhatsAppHeadless: (value: boolean) => void;
  whatsAppSessionName: string;
  setWhatsAppSessionName: (value: string) => void;
  whatsAppBrowserPath: string;
  setWhatsAppBrowserPath: (value: string) => void;
  whatsAppTestPhone: string;
  setWhatsAppTestPhone: (value: string) => void;
  whatsAppTestMessage: string;
  setWhatsAppTestMessage: (value: string) => void;
  whatsAppBusy: boolean;
  whatsAppStatus?: WhatsAppStatus;
  whatsAppTemplates: WhatsAppTemplateRow[];
  whatsAppLogs: WhatsAppLogRow[];
  queueOverview?: WhatsAppQueueOverview;
  logSearch: string;
  setLogSearch: (value: string) => void;
  logStatus: string;
  setLogStatus: (value: string) => void;
  templateId: string;
  setTemplateId: (value: string) => void;
  templateCode: string;
  setTemplateCode: (value: string) => void;
  templateName: string;
  setTemplateName: (value: string) => void;
  templateBody: string;
  setTemplateBody: (value: string) => void;
  saveTemplatePending: boolean;
  onSaveWhatsAppConfig: () => void;
  onReconnect: () => void;
  onDisconnect: () => void;
  onSendTest: () => void;
  onProcessQueue: () => void;
  onSaveTemplate: () => void;
  onDeleteTemplate: (id: string) => void;
  onCancelQueueItem: (id: string) => void;
  onRetryQueueItem: (id: string) => void;
};

function whatsAppQueueStatusLabel(status: string) {
  return {
    pending: 'في الانتظار',
    processing: 'قيد المعالجة',
    sent: 'تم الإرسال',
    failed: 'فشل',
    cancelled: 'ملغاة',
    queued: 'قيد التسجيل'
  }[status] ?? status;
}

export function WhatsAppSettingsSection(props: WhatsAppSettingsSectionProps) {
  return (
    <div className="grid gap-5 xl:grid-cols-[1fr_1fr]">
      <div className="space-y-5">
        <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4">
          <h3 className="mb-4 text-lg font-bold">WhatsApp Center</h3>
          <div className="grid gap-3 md:grid-cols-2">
            <label className="flex items-center gap-2 text-sm text-slate-300"><input type="checkbox" checked={props.whatsAppEnabled} onChange={(e) => props.setWhatsAppEnabled(e.target.checked)} /> تفعيل واتساب</label>
            <label className="flex items-center gap-2 text-sm text-slate-300"><input type="checkbox" checked={props.whatsAppAutoStart} onChange={(e) => props.setWhatsAppAutoStart(e.target.checked)} /> تشغيل تلقائي</label>
            <label className="flex items-center gap-2 text-sm text-slate-300"><input type="checkbox" checked={props.whatsAppHeadless} onChange={(e) => props.setWhatsAppHeadless(e.target.checked)} /> تشغيل بدون نافذة</label>
            <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={props.whatsAppSessionName} onChange={(e) => props.setWhatsAppSessionName(e.target.value)} placeholder="اسم جلسة واتساب" />
            <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 md:col-span-2" value={props.whatsAppBrowserPath} onChange={(e) => props.setWhatsAppBrowserPath(e.target.value)} placeholder="مسار المتصفح (اختياري)" />
            <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={props.whatsAppTestPhone} onChange={(e) => props.setWhatsAppTestPhone(e.target.value)} placeholder="رقم الاختبار" />
            <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={props.whatsAppTestMessage} onChange={(e) => props.setWhatsAppTestMessage(e.target.value)} placeholder="رسالة الاختبار" />
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <button disabled={props.whatsAppBusy} onClick={props.onSaveWhatsAppConfig} className="rounded-xl bg-violet-600 px-4 py-2 font-bold text-white disabled:opacity-50">حفظ الإعدادات</button>
            <button disabled={props.whatsAppBusy} onClick={props.onReconnect} className="rounded-xl bg-sky-700 px-4 py-2 font-bold text-white disabled:opacity-50">إعادة الاتصال</button>
            <button disabled={props.whatsAppBusy} onClick={props.onDisconnect} className="rounded-xl bg-rose-700 px-4 py-2 font-bold text-white disabled:opacity-50">فصل الجلسة</button>
            <button disabled={props.whatsAppBusy || !props.whatsAppStatus?.connected} onClick={props.onSendTest} className="rounded-xl bg-emerald-700 px-4 py-2 font-bold text-white disabled:opacity-50">إرسال تجريبي</button>
            <button disabled={props.whatsAppBusy} onClick={props.onProcessQueue} className="rounded-xl border border-slate-700 px-4 py-2 font-bold">معالجة الطابور</button>
          </div>
          <div className="mt-4 rounded-xl border border-slate-800 bg-slate-900/70 p-3 text-sm text-slate-300">
            <div><span className="text-slate-500">الحالة:</span> {props.whatsAppStatus?.info || '—'}</div>
            <div><span className="text-slate-500">الجلسة:</span> {props.whatsAppStatus?.sessionName || '—'}</div>
            <div><span className="text-slate-500">الحساب:</span> {props.whatsAppStatus?.me || '—'}</div>
            <div><span className="text-slate-500">المكتبة:</span> {props.whatsAppStatus?.dependencyReady ? 'جاهزة' : 'غير مثبتة'}</div>
            {props.whatsAppStatus?.lastError ? <div className="mt-2 text-rose-300">{props.whatsAppStatus.lastError}</div> : null}
          </div>
          <div className="mt-4 rounded-2xl border border-dashed border-slate-700 bg-slate-900/70 p-4">
            <div className="mb-3 text-sm font-bold text-slate-300">QR Login</div>
            {props.whatsAppStatus?.qrCodeDataUrl ? <img src={props.whatsAppStatus.qrCodeDataUrl} alt="WhatsApp QR" className="mx-auto rounded-2xl bg-white p-3" /> : <div className="rounded-xl border border-slate-800 bg-slate-950 p-8 text-center text-sm text-slate-500">لا يوجد QR حاليًا.</div>}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4">
          <h3 className="mb-4 text-lg font-bold">قوالب واتساب</h3>
          <div className="grid gap-3 md:grid-cols-2">
            <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={props.templateCode} onChange={(e) => props.setTemplateCode(e.target.value)} placeholder="الكود" />
            <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={props.templateName} onChange={(e) => props.setTemplateName(e.target.value)} placeholder="اسم القالب" />
            <textarea className="min-h-24 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 md:col-span-2" value={props.templateBody} onChange={(e) => props.setTemplateBody(e.target.value)} placeholder="نص القالب" />
          </div>
          <button disabled={props.saveTemplatePending} onClick={props.onSaveTemplate} className="mt-3 rounded-xl bg-emerald-600 px-4 py-2 font-bold text-white disabled:opacity-50">{props.templateId ? 'تحديث القالب' : 'حفظ القالب'}</button>
          <div className="mt-4">
            <TableShell headers={['الكود', 'الاسم', 'النص', 'إجراءات']} emptyText="لا توجد قوالب" rows={props.whatsAppTemplates.map((row) => [
              row.code,
              row.name,
              <div className="max-w-md whitespace-pre-wrap text-xs">{row.bodyText}</div>,
              <div key={row.id} className="flex flex-wrap gap-2">
                <button onClick={() => { props.setTemplateId(row.id); props.setTemplateCode(row.code); props.setTemplateName(row.name); props.setTemplateBody(row.bodyText); }} className="rounded-xl border border-slate-700 px-3 py-1 text-xs">تعديل</button>
                <button onClick={() => props.onDeleteTemplate(row.id)} className="rounded-xl border border-rose-700 px-3 py-1 text-xs text-rose-200">حذف</button>
              </div>
            ])} />
          </div>
        </div>
      </div>

      <div className="space-y-5">
        <div>
          <h3 className="mb-3 text-lg font-bold">طابور واتساب</h3>
          <StatGrid items={[
            { label: 'في الانتظار', value: props.queueOverview?.pendingCount ?? 0 },
            { label: 'قيد المعالجة', value: props.queueOverview?.processingCount ?? 0 },
            { label: 'تم الإرسال', value: props.queueOverview?.sentCount ?? 0 },
            { label: 'فشل', value: props.queueOverview?.failedCount ?? 0 },
            { label: 'قوالب', value: props.whatsAppTemplates.length }
          ]} />
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4">
          <div className="mb-3 grid gap-3 md:grid-cols-2">
            <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={props.logSearch} onChange={(e) => props.setLogSearch(e.target.value)} placeholder="ابحث في السجل" />
            <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={props.logStatus} onChange={(e) => props.setLogStatus(e.target.value)}>
              <option value="">كل الحالات</option>
              <option value="queued">قيد التسجيل</option>
              <option value="sent">تم الإرسال</option>
              <option value="failed">فشل</option>
              <option value="cancelled">ملغاة</option>
            </select>
          </div>
          <TableShell
            headers={['الوقت', 'المستلم', 'الحالة', 'المحاولات', 'آخر ملاحظة']}
            emptyText="لا توجد عناصر في طابور واتساب"
            rows={(props.queueOverview?.pending ?? []).map((row) => [
              new Date(row.queuedAt).toLocaleString('ar-EG'),
              <div><div>{row.recipientName || 'غير مسمى'}</div><div className="text-xs text-slate-500">{row.recipientPhone}</div></div>,
              whatsAppQueueStatusLabel(row.status),
              row.attemptsCount ?? 0,
              <div className="space-y-2"><div>{row.lastError || (row.processedAt ? `آخر معالجة: ${new Date(row.processedAt).toLocaleString('ar-EG')}` : '-')}</div><div className="flex flex-wrap gap-2">{['pending', 'processing'].includes(row.status) ? <button onClick={() => props.onCancelQueueItem(row.id)} className="rounded-lg border border-rose-700 px-2 py-1 text-xs text-rose-200">إلغاء</button> : null}{['failed', 'cancelled'].includes(row.status) ? <button onClick={() => props.onRetryQueueItem(row.id)} className="rounded-lg border border-emerald-700 px-2 py-1 text-xs text-emerald-200">إعادة للمحاولة</button> : null}</div></div>
            ])}
          />
          <div className="my-4 border-t border-slate-800" />
          <TableShell
            headers={['الوقت', 'النوع', 'المستلم', 'الحالة', 'المحتوى', 'الخطأ']}
            emptyText="لا توجد رسائل واتساب مسجلة"
            rows={props.whatsAppLogs.map((row) => [
              new Date(row.createdAt).toLocaleString('ar-EG'),
              `${row.entityType} / ${row.messageType}`,
              <div><div>{row.recipientName || 'غير مسمى'}</div><div className="text-xs text-slate-500">{row.recipientPhone}</div></div>,
              whatsAppQueueStatusLabel(row.status),
              <div className="max-w-md whitespace-pre-wrap text-xs text-slate-300">{row.messageBody}</div>,
              row.errorMessage || (row.sentAt ? `أُرسلت ${new Date(row.sentAt).toLocaleString('ar-EG')}` : '-')
            ])}
          />
        </div>
      </div>
    </div>
  );
}

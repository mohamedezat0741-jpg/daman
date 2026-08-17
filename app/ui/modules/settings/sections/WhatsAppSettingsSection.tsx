import type { WhatsAppQueueOverview, WhatsAppStatus } from '../../../../shared/types/ipc';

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
  whatsAppTemplates?: unknown[];
  whatsAppLogs?: unknown[];
  queueOverview?: WhatsAppQueueOverview;
  logSearch?: string;
  setLogSearch?: (value: string) => void;
  logStatus?: string;
  setLogStatus?: (value: string) => void;
  templateId?: string;
  setTemplateId?: (value: string) => void;
  templateCode?: string;
  setTemplateCode?: (value: string) => void;
  templateName?: string;
  setTemplateName?: (value: string) => void;
  templateBody?: string;
  setTemplateBody?: (value: string) => void;
  saveTemplatePending?: boolean;
  onSaveWhatsAppConfig: () => void;
  onReconnect: () => void;
  onDisconnect: () => void;
  onSendTest: () => void;
  onProcessQueue?: () => void;
  onSaveTemplate?: () => void;
  onDeleteTemplate?: (id: string) => void;
  onCancelQueueItem?: (id: string) => void;
  onRetryQueueItem?: (id: string) => void;
  onOpenCenter?: () => void;
};

export function WhatsAppSettingsSection(props: WhatsAppSettingsSectionProps) {
  const openCenter = props.onOpenCenter ?? (() => {
    window.location.hash = '#/whatsapp-center';
  });
  return (
    <div className="grid gap-5 xl:grid-cols-[1.1fr_0.9fr]">
      <div className="rounded-3xl border border-slate-800 bg-slate-950 p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h3 className="text-xl font-black text-white">إعدادات واتساب</h3>
            <p className="mt-1 text-sm leading-6 text-slate-400">تبقى هنا إعدادات الاتصال الأساسية فقط. التشغيل اليومي الكامل انتقل إلى WhatsApp Operations Center.</p>
          </div>
          <button onClick={openCenter} className="rounded-2xl bg-emerald-500 px-4 py-3 text-sm font-black text-slate-950">
            افتح WhatsApp Center
          </button>
        </div>

        <div className="mt-5 grid gap-3 md:grid-cols-2">
          <label className="flex items-center gap-2 text-sm text-slate-300"><input type="checkbox" checked={props.whatsAppEnabled} onChange={(e) => props.setWhatsAppEnabled(e.target.checked)} /> تفعيل واتساب</label>
          <label className="flex items-center gap-2 text-sm text-slate-300"><input type="checkbox" checked={props.whatsAppAutoStart} onChange={(e) => props.setWhatsAppAutoStart(e.target.checked)} /> تشغيل تلقائي</label>
          <label className="flex items-center gap-2 text-sm text-slate-300"><input type="checkbox" checked={props.whatsAppHeadless} onChange={(e) => props.setWhatsAppHeadless(e.target.checked)} /> تشغيل بدون نافذة</label>
          <input className="rounded-2xl border border-slate-700 bg-slate-900 px-4 py-3 text-sm text-slate-100" value={props.whatsAppSessionName} onChange={(e) => props.setWhatsAppSessionName(e.target.value)} placeholder="اسم الجلسة" />
          <input className="rounded-2xl border border-slate-700 bg-slate-900 px-4 py-3 text-sm text-slate-100 md:col-span-2" value={props.whatsAppBrowserPath} onChange={(e) => props.setWhatsAppBrowserPath(e.target.value)} placeholder="مسار المتصفح (اختياري)" />
          <input className="rounded-2xl border border-slate-700 bg-slate-900 px-4 py-3 text-sm text-slate-100" value={props.whatsAppTestPhone} onChange={(e) => props.setWhatsAppTestPhone(e.target.value)} placeholder="رقم الاختبار" />
          <input className="rounded-2xl border border-slate-700 bg-slate-900 px-4 py-3 text-sm text-slate-100" value={props.whatsAppTestMessage} onChange={(e) => props.setWhatsAppTestMessage(e.target.value)} placeholder="رسالة الاختبار" />
        </div>

        <div className="mt-5 flex flex-wrap gap-2">
          <button disabled={props.whatsAppBusy} onClick={props.onSaveWhatsAppConfig} className="rounded-2xl bg-violet-600 px-4 py-2 font-bold text-white disabled:opacity-50">حفظ الإعدادات</button>
          <button disabled={props.whatsAppBusy} onClick={props.onReconnect} className="rounded-2xl bg-sky-700 px-4 py-2 font-bold text-white disabled:opacity-50">إعادة الاتصال</button>
          <button disabled={props.whatsAppBusy} onClick={props.onDisconnect} className="rounded-2xl bg-rose-700 px-4 py-2 font-bold text-white disabled:opacity-50">فصل الجلسة</button>
          <button disabled={props.whatsAppBusy || !props.whatsAppStatus?.connected} onClick={props.onSendTest} className="rounded-2xl border border-slate-700 px-4 py-2 font-bold text-slate-100 disabled:opacity-50">إرسال تجريبي</button>
        </div>
      </div>

      <div className="rounded-3xl border border-slate-800 bg-slate-950 p-5">
        <h3 className="text-xl font-black text-white">ملخص سريع</h3>
        <div className="mt-4 space-y-3 text-sm text-slate-300">
          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4"><span className="text-slate-500">الحالة:</span> {props.whatsAppStatus?.info || '—'}</div>
          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4"><span className="text-slate-500">اسم الجلسة:</span> {props.whatsAppStatus?.sessionName || '—'}</div>
          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4"><span className="text-slate-500">المعلق:</span> {props.queueOverview?.pendingCount ?? 0}</div>
          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4"><span className="text-slate-500">الناجح:</span> {props.queueOverview?.sentCount ?? 0}</div>
          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4"><span className="text-slate-500">الفاشل:</span> {props.queueOverview?.failedCount ?? 0}</div>
        </div>
      </div>
    </div>
  );
}

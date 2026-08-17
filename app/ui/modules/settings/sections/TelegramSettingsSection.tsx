import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertPanel } from '../../common/ModuleShell';
import type { QueryResult, TelegramAuthorizationDebug, TelegramBotInfo, TelegramConfigSetting, TelegramRuntimeStatus } from '../../../shared/types/ipc';

type StatusTone = 'success' | 'warning' | 'error' | 'neutral';

function ensureOk<T>(result: QueryResult<T>) {
  if (!result.ok) throw new Error(result.error || 'حدث خطأ غير متوقع');
  return result.data as T;
}

function normalizeCsvList(value: string) {
  return value
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

function formatCsvList(values?: string[] | null) {
  return Array.isArray(values) ? values.filter(Boolean).join(', ') : '';
}

export function TelegramSettingsSection() {
  const queryClient = useQueryClient();
  const [telegramEnabled, setTelegramEnabled] = useState(true);
  const [telegramBotToken, setTelegramBotToken] = useState('');
  const [showBotToken, setShowBotToken] = useState(false);
  const [ownerChatIds, setOwnerChatIds] = useState('');
  const [adminChatIds, setAdminChatIds] = useState('');
  const [inventoryChatIds, setInventoryChatIds] = useState('');
  const [marketingChatIds, setMarketingChatIds] = useState('');
  const [alertSeverity, setAlertSeverity] = useState('medium');
  const [pollingIntervalSeconds, setPollingIntervalSeconds] = useState('60');
  const [statusMessage, setStatusMessage] = useState<{ tone: StatusTone; text: string } | null>(null);
  const [botInfo, setBotInfo] = useState<TelegramBotInfo | null>(null);

  const configQuery = useQuery<{ key: string; value: TelegramConfigSetting; updatedAt: string } | null>({
    queryKey: ['telegram-config'],
    queryFn: async () => ensureOk(await window.daman.telegramGetConfig()),
    staleTime: 10000
  });

  const runtimeStatusQuery = useQuery<TelegramRuntimeStatus>({
    queryKey: ['telegram-status'],
    queryFn: async () => ensureOk(await window.daman.telegramGetStatus()),
    refetchInterval: 10000
  });

  const commandStatusQuery = useQuery<TelegramRuntimeStatus>({
    queryKey: ['telegram-command-status'],
    queryFn: async () => ensureOk(await window.daman.telegramGetCommandStatus()),
    refetchInterval: 10000
  });

  const authorizedChatsQuery = useQuery<{ chatId: string; role: string; createdAt: string }[]>({
    queryKey: ['telegram-authorized-chats'],
    queryFn: async () => ensureOk(await window.daman.telegramListAuthorizedChats()),
    staleTime: 10000
  });

  const authorizationDebugQuery = useQuery<TelegramAuthorizationDebug | null>({
    queryKey: ['telegram-authorization-debug'],
    queryFn: async () => ensureOk(await window.daman.telegramGetAuthorizationDebug()),
    staleTime: 10000
  });

  useEffect(() => {
    const config = configQuery.data?.value;
    if (!config) return;
    setTelegramEnabled(Boolean(config.enabled));
    setTelegramBotToken(config.botToken ?? '');
    setOwnerChatIds(formatCsvList(config.ownerChatIds));
    setAdminChatIds(formatCsvList(config.adminChatIds));
    setInventoryChatIds(formatCsvList(config.inventoryChatIds));
    setMarketingChatIds(formatCsvList(config.marketingChatIds));
    setAlertSeverity(config.alertSeverity ?? 'medium');
    setPollingIntervalSeconds(String(config.pollingIntervalSeconds ?? 60));
  }, [configQuery.data]);

  const saveConfig = useMutation({
    mutationFn: async () => ensureOk(await window.daman.telegramUpdateConfig({
      enabled: telegramEnabled,
      botToken: telegramBotToken,
      ownerChatIds: normalizeCsvList(ownerChatIds),
      adminChatIds: normalizeCsvList(adminChatIds),
      inventoryChatIds: normalizeCsvList(inventoryChatIds),
      marketingChatIds: normalizeCsvList(marketingChatIds),
      alertSeverity: alertSeverity as any,
      pollingIntervalSeconds: Number(pollingIntervalSeconds || 60)
    })),
    onSuccess: async () => {
      setStatusMessage({ tone: 'success', text: 'تم حفظ إعدادات Telegram بنجاح' });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['telegram-config'] }),
        queryClient.invalidateQueries({ queryKey: ['telegram-status'] }),
        queryClient.invalidateQueries({ queryKey: ['telegram-command-status'] }),
        queryClient.invalidateQueries({ queryKey: ['telegram-authorized-chats'] })
      ]);
    },
    onError: (error) => setStatusMessage({ tone: 'error', text: (error as Error).message })
  });

  const testConnection = useMutation({
    mutationFn: async () => ensureOk(await window.daman.telegramTestConnection({ botToken: telegramBotToken })),
    onSuccess: (result) => {
      if (result.ok) {
        setStatusMessage({ tone: 'success', text: 'تم التحقق من اتصال Telegram بنجاح' });
        setBotInfo(result.botInfo ?? null);
      } else {
        setStatusMessage({ tone: 'error', text: result.error ?? 'فشل التحقق من الاتصال' });
      }
    },
    onError: (error) => setStatusMessage({ tone: 'error', text: (error as Error).message })
  });

  const fetchBotInfo = useMutation({
    mutationFn: async () => ensureOk(await window.daman.telegramGetBotInfo({ botToken: telegramBotToken })),
    onSuccess: (info) => {
      setStatusMessage({ tone: 'success', text: 'تم استرجاع معلومات البوت بنجاح' });
      setBotInfo(info);
    },
    onError: (error) => setStatusMessage({ tone: 'error', text: (error as Error).message })
  });

  const botTokenPlaceholder = configQuery.data?.value?.botToken ? '************' : '';

  return (
    <div className="grid gap-5 xl:grid-cols-[1.1fr_0.9fr]">
      <div className="rounded-3xl border border-slate-800 bg-slate-950 p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h3 className="text-xl font-black text-white">إعدادات Telegram</h3>
            <p className="mt-1 text-sm leading-6 text-slate-400">أدخل رمز البوت وحسابات الدردشة، ثم احفظ بالفحص الآمن باستخدام getMe.</p>
          </div>
        </div>

        {statusMessage ? (
          <div className="mt-5"><AlertPanel tone={statusMessage.tone}>{statusMessage.text}</AlertPanel></div>
        ) : null}

        <div className="mt-5 grid gap-3">
          <label className="flex items-center gap-2 text-sm text-slate-300">
            <input type="checkbox" checked={telegramEnabled} onChange={(e) => setTelegramEnabled(e.target.checked)} />
            تفعيل Telegram
          </label>

          <div className="grid gap-2 md:grid-cols-[1fr_120px]">
            <input
              className="rounded-2xl border border-slate-700 bg-slate-900 px-4 py-3 text-sm text-slate-100"
              type={showBotToken ? 'text' : 'password'}
              value={telegramBotToken}
              placeholder={botTokenPlaceholder || 'رمز بوت Telegram'}
              onChange={(e) => setTelegramBotToken(e.target.value)}
            />
            <button type="button" onClick={() => setShowBotToken(!showBotToken)} className="rounded-2xl border border-slate-700 bg-slate-900 px-4 py-3 text-sm font-semibold text-slate-100">
              {showBotToken ? 'إخفاء' : 'عرض'}
            </button>
          </div>

          <input
            className="rounded-2xl border border-slate-700 bg-slate-900 px-4 py-3 text-sm text-slate-100"
            value={ownerChatIds}
            onChange={(e) => setOwnerChatIds(e.target.value)}
            placeholder="Owner chat IDs (comma separated)"
          />
          <input
            className="rounded-2xl border border-slate-700 bg-slate-900 px-4 py-3 text-sm text-slate-100"
            value={adminChatIds}
            onChange={(e) => setAdminChatIds(e.target.value)}
            placeholder="Admin chat IDs (comma separated)"
          />
          <input
            className="rounded-2xl border border-slate-700 bg-slate-900 px-4 py-3 text-sm text-slate-100"
            value={inventoryChatIds}
            onChange={(e) => setInventoryChatIds(e.target.value)}
            placeholder="Inventory chat IDs (comma separated)"
          />
          <input
            className="rounded-2xl border border-slate-700 bg-slate-900 px-4 py-3 text-sm text-slate-100"
            value={marketingChatIds}
            onChange={(e) => setMarketingChatIds(e.target.value)}
            placeholder="Marketing chat IDs (comma separated)"
          />

          <div className="grid gap-3 md:grid-cols-2">
            <label className="rounded-2xl border border-slate-700 bg-slate-900 px-4 py-3 text-sm text-slate-100">
              <span className="block text-slate-400">أولوية التنبيه</span>
              <select className="mt-2 w-full bg-transparent text-slate-100" value={alertSeverity} onChange={(e) => setAlertSeverity(e.target.value)}>
                <option value="low">منخفض</option>
                <option value="medium">متوسط</option>
                <option value="high">عالي</option>
              </select>
            </label>
            <label className="rounded-2xl border border-slate-700 bg-slate-900 px-4 py-3 text-sm text-slate-100">
              <span className="block text-slate-400">فترة الاستطلاع (ثانية)</span>
              <input className="mt-2 w-full bg-transparent text-slate-100 outline-none" type="number" min="5" value={pollingIntervalSeconds} onChange={(e) => setPollingIntervalSeconds(e.target.value)} />
            </label>
          </div>
        </div>

        <div className="mt-5 flex flex-wrap gap-2">
          <button onClick={() => saveConfig.mutate()} disabled={saveConfig.isPending} className="rounded-2xl bg-emerald-600 px-4 py-3 text-sm font-bold text-slate-950 disabled:opacity-50">
            حفظ الإعدادات
          </button>
          <button onClick={() => testConnection.mutate()} disabled={testConnection.isPending} className="rounded-2xl bg-sky-700 px-4 py-3 text-sm font-bold text-white disabled:opacity-50">
            اختبار الاتصال
          </button>
          <button onClick={() => fetchBotInfo.mutate()} disabled={fetchBotInfo.isPending} className="rounded-2xl border border-slate-700 px-4 py-3 text-sm font-bold text-slate-100 disabled:opacity-50">
            استعلام معلومات البوت
          </button>
          <button onClick={() => Promise.all([queryClient.invalidateQueries({ queryKey: ['telegram-status'] }), queryClient.invalidateQueries({ queryKey: ['telegram-command-status'] }), queryClient.invalidateQueries({ queryKey: ['telegram-authorized-chats'] }), queryClient.invalidateQueries({ queryKey: ['telegram-authorization-debug'] })])} className="rounded-2xl border border-slate-700 px-4 py-3 text-sm font-bold text-slate-100">
            تحديث الحالة
          </button>
        </div>

        {botInfo ? (
          <div className="mt-5 rounded-2xl border border-slate-700 bg-slate-900 p-4 text-sm text-slate-100">
            <div className="text-sm text-slate-400">معلومات بوت Telegram</div>
            <div className="mt-3 grid gap-2">
              <div><strong>معرف:</strong> {botInfo.id}</div>
              <div><strong>الاسم:</strong> {botInfo.first_name}</div>
              <div><strong>اسم المستخدم:</strong> {botInfo.username ?? '—'}</div>
              <div><strong>بوت:</strong> {botInfo.is_bot ? 'نعم' : 'لا'}</div>
            </div>
          </div>
        ) : null}
      </div>

      <div className="rounded-3xl border border-slate-800 bg-slate-950 p-5">
        <h3 className="text-xl font-black text-white">ملخص حالة Telegram</h3>
        <div className="mt-4 space-y-3 text-sm text-slate-300">
          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4"><span className="text-slate-500">مفعل:</span> {runtimeStatusQuery.data?.enabled ? 'نعم' : 'لا'}</div>
          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4"><span className="text-slate-500">الحالة العامة:</span> {runtimeStatusQuery.data?.status ?? '—'}</div>
          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4"><span className="text-slate-500">آخر استطلاع:</span> {runtimeStatusQuery.data?.lastPollAt ?? '—'}</div>
          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4"><span className="text-slate-500">حالة التجميع:</span> {commandStatusQuery.data?.status ?? '—'}</div>
          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4"><span className="text-slate-500">عدد الدردشات المصرح بها:</span> {authorizedChatsQuery.data?.length ?? 0}</div>
          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4"><span className="text-slate-500">آخر أمر:</span> {commandStatusQuery.data?.lastCommand ?? '—'}</div>
          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4"><span className="text-slate-500">آخر وقت أمر:</span> {commandStatusQuery.data?.lastCommandAt ?? '—'}</div>
          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4"><span className="text-slate-500">أخفق الأوامر:</span> {commandStatusQuery.data?.failedCommandCount ?? 0}</div>
          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4"><span className="text-slate-500">محدود بالمعدل:</span> {commandStatusQuery.data?.rateLimitedCommandCount ?? 0}</div>
          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4"><span className="text-slate-500">تمت المعالجة:</span> {runtimeStatusQuery.data?.processedCount ?? 0}</div>
          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4"><span className="text-slate-500">أُرسلت الرسائل:</span> {runtimeStatusQuery.data?.sentCount ?? 0}</div>
          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4"><span className="text-slate-500">فشلت الرسائل:</span> {runtimeStatusQuery.data?.failedCount ?? 0}</div>
        </div>
      </div>

      <div className="rounded-3xl border border-slate-800 bg-slate-950 p-5">
        <h3 className="text-xl font-black text-white">تشخيص الدردشات المصرح بها</h3>
        <div className="mt-4 space-y-3 text-sm text-slate-300">
          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4"><span className="text-slate-500">آخر معرف دردشة مكتشف:</span> {authorizationDebugQuery.data?.chatId ?? '—'}</div>
          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4"><span className="text-slate-500">معرف محادثة مُهيأ:</span> {authorizationDebugQuery.data?.normalizedChatId ?? '—'}</div>
          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4"><span className="text-slate-500">مصرح:</span> {authorizationDebugQuery.data?.authorized ? 'نعم' : 'لا'}</div>
          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4"><span className="text-slate-500">الدور المتطابق:</span> {authorizationDebugQuery.data?.matchedRole ?? '—'}</div>
          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4"><span className="text-slate-500">سبب القرار:</span> {authorizationDebugQuery.data?.reason ?? '—'}</div>
          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4"><span className="text-slate-500">معرفات المالك المهيأة:</span> {authorizationDebugQuery.data?.configuredOwnerIds.join(', ') || '—'}</div>
          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4"><span className="text-slate-500">معرفات المشرف المهيأة:</span> {authorizationDebugQuery.data?.configuredAdminIds.join(', ') || '—'}</div>
          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4"><span className="text-slate-500">معرفات المخزون المهيأة:</span> {authorizationDebugQuery.data?.configuredInventoryIds.join(', ') || '—'}</div>
          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4"><span className="text-slate-500">معرفات التسويق المهيأة:</span> {authorizationDebugQuery.data?.configuredMarketingIds.join(', ') || '—'}</div>
        </div>
      </div>
    </div>
  );
}

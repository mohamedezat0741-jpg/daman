export type TelegramRole = 'owner' | 'admin' | 'finance' | 'inventory' | 'marketing' | 'viewer';

export type TelegramStatusTone = 'healthy' | 'degraded' | 'critical' | 'unknown';

export const telegramMainMenuKeyboard = {
  keyboard: [
    ['🏠 الحالة', '🩺 صحة النظام'],
    ['📦 المخزون', '📣 التسويق'],
    ['💬 واتساب', '🧩 التوافق'],
    ['💾 النسخ الاحتياطي', '✅ الموافقات'],
    ['📊 ملخص اليوم', '❓ المساعدة']
  ],
  resize_keyboard: true
};

export const telegramStatusInlineKeyboard = {
  inline_keyboard: [
    [
      { text: '🔄 تحديث', callback_data: 'refresh:status' },
      { text: '🩺 الصحة', callback_data: 'open:health' },
      { text: '✅ الموافقات', callback_data: 'open:approvals' }
    ]
  ]
};

export const telegramHealthInlineKeyboard = {
  inline_keyboard: [
    [
      { text: '🔄 تحديث', callback_data: 'refresh:health' },
      { text: '💾 النسخ', callback_data: 'open:backup' },
      { text: '🧩 التوافق', callback_data: 'open:compatibility' }
    ]
  ]
};

export const telegramSafeNavigationCallbacks = new Set([
  'refresh:status',
  'refresh:health',
  'open:approvals',
  'open:backup',
  'open:whatsapp',
  'open:compatibility'
]);

export const telegramMenuButtonCommands: Record<string, string> = {
  '🏠 الحالة': '/status',
  '🩺 صحة النظام': '/health',
  '📦 المخزون': '/inventory',
  '📣 التسويق': '/marketing',
  '💬 واتساب': '/whatsapp',
  '🧩 التوافق': '/compatibility',
  '💾 النسخ الاحتياطي': '/backup',
  '✅ الموافقات': '/approvals',
  '📊 ملخص اليوم': '/today',
  '❓ المساعدة': '/help'
};

export const telegramCallbackCommands: Record<string, string> = {
  'refresh:status': '/status',
  'refresh:health': '/health',
  'open:approvals': '/approvals',
  'open:backup': '/backup',
  'open:whatsapp': '/whatsapp',
  'open:compatibility': '/compatibility'
};

export function formatTelegramDate(value?: string | null) {
  if (!value) return 'غير متوفر';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value).slice(0, 16);
  const pad = (input: number) => String(input).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function statusTone(status?: string | null): TelegramStatusTone {
  const normalized = String(status ?? '').toLowerCase();
  if (normalized === 'healthy' || normalized === 'ok' || normalized === 'connected' || normalized === 'verified') return 'healthy';
  if (normalized === 'critical' || normalized === 'failed' || normalized === 'error') return 'critical';
  if (normalized === 'degraded' || normalized === 'warning' || normalized === 'warn' || normalized === 'qr_required') return 'degraded';
  return 'unknown';
}

export function statusLabel(status?: string | null) {
  const tone = statusTone(status);
  if (tone === 'healthy') return '🟢 مستقر';
  if (tone === 'degraded') return '🟡 يحتاج متابعة';
  if (tone === 'critical') return '🔴 حرج';
  return '⚪ غير متوفر';
}

export function severityLabel(severity?: string | null) {
  const normalized = String(severity ?? '').toLowerCase();
  if (normalized === 'critical') return 'حرج';
  if (normalized === 'warning' || normalized === 'warn') return 'تحذير';
  if (normalized === 'failed' || normalized === 'error') return 'فشل';
  if (normalized === 'blocked') return 'محظور';
  if (normalized === 'low') return 'منخفض';
  return 'معلومة';
}

export function summarizeRuntimeEvent(eventType: string, payload: Record<string, unknown> = {}) {
  const explicit = String(payload.summary ?? payload.message ?? '').trim();
  if (explicit) return explicit.slice(0, 180);
  if (eventType.includes('rule_cycle_prevented')) return 'تم منع علاقة توافق قد تسبب دورة في الرسم البياني.';
  if (eventType.includes('rule_duplicate_prevented')) return 'تم منع علاقة توافق مكررة.';
  if (eventType.includes('rule_conflict_prevented')) return 'تم منع علاقة توافق متعارضة.';
  if (eventType.includes('rule_blocked_sale')) return 'تم منع بيع بسبب توافق خطير.';
  if (eventType.includes('graph_health_warning')) return 'تم تسجيل تحذير في صحة رسم التوافق.';
  if (eventType.includes('whatsapp.failed')) return 'فشلت عملية مرتبطة بواتساب.';
  if (eventType.includes('campaign.failed')) return 'فشلت عملية تسويقية.';
  if (eventType.includes('low_stock_detected')) return 'تم رصد انخفاض في المخزون.';
  if (eventType.includes('command_failed')) return 'تعذر تنفيذ أمر Telegram وتم تسجيله للمراجعة.';
  return 'حدث تشغيلي مهم يحتاج مراجعة.';
}

export const TelegramArabicCopy = {
  systemTitle: 'نظام DAMAN POS',
  statusHealthy: '🟢 مستقر',
  statusDegraded: '🟡 يحتاج متابعة',
  statusCritical: '🔴 حرج',
  unauthorizedMessage: 'غير مصرح لهذا الحساب باستخدام نظام DAMAN.',
  rateLimitedMessage: 'تم إيقاف الطلب مؤقتًا بسبب كثرة الأوامر. حاول بعد دقيقة.',
  commandNotFound: 'الأمر غير معروف. استخدم /help لعرض الأوامر المتاحة.',
  forbiddenMessage: 'ليس لديك صلاحية لاستخدام هذا الأمر.',
  safeErrorMessage: 'تعذر تنفيذ الطلب. تم تسجيل الخطأ للمراجعة.',
  callbackUnavailable: 'هذا الإجراء غير متاح.',
  noActionsTaken: 'لم يتم تنفيذ أي إجراء.',
  restoreNotice: 'لا يمكن تنفيذ الاسترجاع من Telegram مباشرة. يجب إنشاء طلب موافقة من النظام.',
  helpByRole(role: TelegramRole, commands: string[]) {
    const title = role === 'owner' ? 'مالك النظام' : role === 'admin' ? 'مدير' : role === 'finance' ? 'المالية' : role === 'inventory' ? 'المخزون' : role === 'marketing' ? 'التسويق' : 'مشاهد';
    return [
      `❓ المساعدة - ${title}`,
      '',
      'الأوامر المتاحة لك:',
      ...commands.map((command) => `- ${command}`),
      '',
      'كل الأوامر هنا للقراءة فقط. لا توجد موافقة أو حذف أو استرجاع مباشر من Telegram.'
    ].join('\n');
  },
  approvalSummary: '✅ ملخص الموافقات',
  backupSummary: '💾 النسخ الاحتياطي',
  whatsappSummary: '💬 حالة واتساب',
  compatibilitySummary: '🧩 نظام التوافق',
  inventorySummary: '📦 المخزون',
  financeSummary: '💰 المالية',
  dailyDigest: '📊 ملخص اليوم',
  criticalAlert: '🚨 تنبيه DAMAN'
};

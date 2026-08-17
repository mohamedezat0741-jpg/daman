import {
  formatTelegramDate,
  severityLabel,
  statusLabel,
  summarizeRuntimeEvent,
  TelegramArabicCopy,
  telegramHealthInlineKeyboard,
  telegramMainMenuKeyboard,
  telegramStatusInlineKeyboard,
  type TelegramRole
} from './telegram-arabic-copy.js';

function valueOrUnavailable(value: unknown) {
  if (value === null || value === undefined || value === '') return 'غير متوفر';
  return String(value);
}

function numberValue(value: unknown) {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function money(value: unknown) {
  const parsed = numberValue(value);
  return parsed.toLocaleString('ar-EG', { maximumFractionDigits: 2 });
}

function healthIssueSummary(issue: { code?: string; message?: string }) {
  const code = String(issue.code ?? '').toLowerCase();
  if (code === 'telegram_degraded') return 'إعدادات Telegram غير مكتملة.';
  if (code === 'telegram_delivery_failures') return 'توجد محاولات إرسال Telegram فاشلة حديثًا.';
  if (code === 'backup_missing') return 'لا توجد نسخة احتياطية مسجلة بعد.';
  if (code === 'maintenance_mode_active') return 'وضع الصيانة مفعّل حاليًا.';
  if (code === 'duplicate_edge') return 'تم رصد علاقة توافق مكررة.';
  if (code === 'graph_cycle' || code === 'cycle_detected') return 'تم رصد دورة في رسم التوافق.';
  if (code === 'stale_edge') return 'توجد علاقات توافق قديمة تحتاج مراجعة.';
  if (code === 'low_confidence_approved') return 'توجد علاقة توافق معتمدة بثقة منخفضة.';
  return 'ملاحظة تشغيلية تحتاج مراجعة.';
}

export class TelegramMessageBuilder {
  static mainMenuReplyMarkup() {
    return telegramMainMenuKeyboard;
  }

  static statusInlineMarkup() {
    return telegramStatusInlineKeyboard;
  }

  static healthInlineMarkup() {
    return telegramHealthInlineKeyboard;
  }

  static formatMainMenu() {
    return [
      '🏠 مركز تحكم DAMAN',
      '',
      'اختر من القائمة أو أرسل الأمر مباشرة.',
      'كل العمليات من Telegram للقراءة فقط.'
    ].join('\n');
  }

  static formatHelp(role: TelegramRole, commands: string[]) {
    return TelegramArabicCopy.helpByRole(role, commands);
  }

  static formatUnauthorizedMessage() {
    return TelegramArabicCopy.unauthorizedMessage;
  }

  static formatForbiddenMessage() {
    return TelegramArabicCopy.forbiddenMessage;
  }

  static formatRateLimitedMessage() {
    return TelegramArabicCopy.rateLimitedMessage;
  }

  static formatCommandNotFound() {
    return TelegramArabicCopy.commandNotFound;
  }

  static formatSafeError() {
    return TelegramArabicCopy.safeErrorMessage;
  }

  static formatStatusDashboard(summary: {
    status: string;
    criticalCount: number;
    warningCount: number;
    whatsappStatus: string;
    inventoryWarnings: number;
    compatibilityStatus: string;
    latestBackupStatus: string | null;
    pendingApprovals: number;
    updatedAt: string;
  }) {
    return [
      '🏠 حالة DAMAN POS',
      '',
      `الحالة العامة: ${statusLabel(summary.status)}`,
      `الصحة: ${valueOrUnavailable(summary.status)}`,
      `الأحداث الحرجة: ${summary.criticalCount}`,
      `التحذيرات: ${summary.warningCount}`,
      '',
      `💬 واتساب: ${summary.whatsappStatus}`,
      `📦 المخزون: ${summary.inventoryWarnings} تنبيهات`,
      `🧩 التوافق: ${valueOrUnavailable(summary.compatibilityStatus)}`,
      `💾 آخر نسخة احتياطية: ${valueOrUnavailable(summary.latestBackupStatus)}`,
      `✅ موافقات معلقة: ${summary.pendingApprovals}`,
      '',
      'آخر تحديث:',
      formatTelegramDate(summary.updatedAt)
    ].join('\n');
  }

  static formatHealthDetails(summary: {
    status: string;
    database: string;
    runtimeEvents: string;
    backup: string;
    telegram: string;
    whatsapp: string;
    compatibility: string;
    location: string;
    issues: Array<{ code?: string; message?: string }>;
  }) {
    const lines = [
      '🩺 صحة النظام',
      '',
      `الحالة: ${statusLabel(summary.status)} / ${valueOrUnavailable(summary.status)}`,
      '',
      `Database: ${summary.database}`,
      `Runtime Events: ${summary.runtimeEvents}`,
      `Backup: ${summary.backup}`,
      `Telegram: ${summary.telegram}`,
      `WhatsApp: ${summary.whatsapp}`,
      `Compatibility Graph: ${summary.compatibility}`,
      `Location Runtime: ${summary.location}`
    ];

    if (summary.issues.length) {
      lines.push('', 'آخر الملاحظات:');
      for (const issue of summary.issues.slice(0, 3)) {
        lines.push(`- ${healthIssueSummary(issue)}`);
      }
    }

    return lines.join('\n');
  }

  static formatRuntimeEvents(events: Array<{ eventType: string; sourceModule?: string | null; severity: string; createdAt: string; payload?: Record<string, unknown> }>) {
    if (!events.length) return 'لا توجد أحداث تشغيلية مهمة حديثة.';
    return events.map((event) => [
      '⚠️ حدث تشغيلي',
      `النوع: ${event.eventType}`,
      `المصدر: ${valueOrUnavailable(event.sourceModule)}`,
      `الشدة: ${severityLabel(event.severity)}`,
      `الوقت: ${formatTelegramDate(event.createdAt)}`,
      `الملخص: ${summarizeRuntimeEvent(event.eventType, event.payload ?? {})}`
    ].join('\n')).join('\n\n');
  }

  static formatBackupStatus(summary: {
    latestBackupStatus: string | null;
    latestBackupAt: string | null;
    latestBackupSizeBytes?: number | null;
    totalBackups: number;
    lastRestoreStatus: string | null;
    lastRestoreAt: string | null;
  }) {
    const size = summary.latestBackupSizeBytes ? `${Math.round(summary.latestBackupSizeBytes / 1024 / 1024)} MB` : 'غير متوفر';
    return [
      TelegramArabicCopy.backupSummary,
      '',
      `آخر نسخة: ${valueOrUnavailable(summary.latestBackupStatus)}`,
      `الوقت: ${formatTelegramDate(summary.latestBackupAt)}`,
      `الحجم: ${size}`,
      `عدد النسخ: ${summary.totalBackups}`,
      `آخر استرجاع: ${valueOrUnavailable(summary.lastRestoreStatus)} ${summary.lastRestoreAt ? `- ${formatTelegramDate(summary.lastRestoreAt)}` : ''}`.trim(),
      '',
      `تنبيه: ${TelegramArabicCopy.restoreNotice}`
    ].join('\n');
  }

  static formatApprovalSummary(summary: {
    pendingCount: number;
    approvedCount: number;
    rejectedCount: number;
    expiredCount: number;
    executableCount: number;
    failedExecutionCount: number;
    pendingRequests: Array<{ id: string; requestType: string; entityType: string; entityId: string; requestedBy: string; createdAt: string }>;
  }) {
    const lines = [
      TelegramArabicCopy.approvalSummary,
      '',
      `معلقة: ${summary.pendingCount}`,
      `مقبولة: ${summary.approvedCount}`,
      `مرفوضة: ${summary.rejectedCount}`,
      `منتهية: ${summary.expiredCount}`,
      `جاهزة للتنفيذ الآمن: ${summary.executableCount}`,
      `فشل تنفيذ سابق: ${summary.failedExecutionCount}`
    ];

    if (summary.pendingRequests.length) {
      lines.push('', 'آخر الطلبات:');
      for (const request of summary.pendingRequests.slice(0, 5)) {
        lines.push(`- ${request.id.slice(0, 8)} | ${request.requestType} | ${request.entityType} | ${formatTelegramDate(request.createdAt)}`);
      }
    } else {
      lines.push('', 'لا توجد موافقات معلقة.');
    }

    return lines.join('\n');
  }

  static formatWhatsAppStatus(status: {
    state: string;
    connected: boolean;
    enabled: boolean;
    lastError?: string | null;
    queue: Record<string, number>;
  }) {
    const state = !status.enabled ? 'Disabled' : status.connected ? 'Connected' : status.state;
    return [
      TelegramArabicCopy.whatsappSummary,
      '',
      `الحالة: ${valueOrUnavailable(state)}`,
      'الطابور:',
      `- Pending: ${status.queue.pending ?? 0}`,
      `- Sending: ${status.queue.sending ?? 0}`,
      `- Retrying: ${status.queue.retrying ?? 0}`,
      `- Failed: ${status.queue.failed ?? 0}`,
      `- Sent: ${status.queue.sent ?? 0}`,
      '',
      `آخر خطأ إن وجد: ${valueOrUnavailable(status.lastError ?? 'لا يوجد')}`,
      '',
      'لا يتم تنفيذ reconnect من Telegram.'
    ].join('\n');
  }

  static formatCompatibilityStatus(summary: {
    graphStatus: string;
    edgeCount: number;
    nodeCount: number;
    conflictCount: number;
    preventedToday: { duplicate: number; cycle: number; conflict: number };
    latestPreventedEvent: string | null;
  }) {
    return [
      TelegramArabicCopy.compatibilitySummary,
      '',
      `Graph: ${valueOrUnavailable(summary.graphStatus)}`,
      `Edges: ${summary.edgeCount}`,
      `Nodes: ${summary.nodeCount}`,
      `Conflicts: ${summary.conflictCount}`,
      'Prevented Today:',
      `- duplicate: ${summary.preventedToday.duplicate}`,
      `- cycle: ${summary.preventedToday.cycle}`,
      `- conflict: ${summary.preventedToday.conflict}`,
      '',
      `آخر منع: ${valueOrUnavailable(summary.latestPreventedEvent)}`
    ].join('\n');
  }

  static formatInventoryStatus(summary: {
    lowStockCount: number;
    negativeInventoryCount: number;
    productsWithoutLocation: number;
    latestMovement: string | null;
  }) {
    return [
      TelegramArabicCopy.inventorySummary,
      '',
      `تنبيهات انخفاض المخزون: ${summary.lowStockCount}`,
      `مخزون سلبي: ${summary.negativeInventoryCount}`,
      `منتجات بدون موقع: ${summary.productsWithoutLocation}`,
      `آخر حركة موقع: ${valueOrUnavailable(summary.latestMovement)}`,
      '',
      'لا يمكن تنفيذ تحويل أو تسوية مخزون من Telegram.'
    ].join('\n');
  }

  static formatMarketingStatus(summary: {
    activeCampaigns: number;
    queuedMessages: number;
    failedMessages: number;
    activeCoupons: number;
    usedCouponsToday: number;
  }) {
    return [
      '📣 التسويق',
      '',
      `الحملات النشطة: ${summary.activeCampaigns}`,
      `رسائل في الطابور: ${summary.queuedMessages}`,
      `رسائل فاشلة: ${summary.failedMessages}`,
      `كوبونات نشطة: ${summary.activeCoupons}`,
      `كوبونات مستخدمة اليوم: ${summary.usedCouponsToday}`,
      '',
      'لا يمكن إنشاء حملة من Telegram.'
    ].join('\n');
  }

  static formatFinanceStatus(summary: {
    salesToday: number;
    revenueToday: number;
    cashboxStatus: string;
    pendingReconciliation: number | null;
  }) {
    return [
      TelegramArabicCopy.financeSummary,
      '',
      `مبيعات اليوم: ${summary.salesToday}`,
      `إيراد اليوم: ${money(summary.revenueToday)}`,
      `حالة الصندوق: ${valueOrUnavailable(summary.cashboxStatus)}`,
      `تسويات معلقة: ${summary.pendingReconciliation === null ? 'غير متوفر حاليًا' : summary.pendingReconciliation}`
    ].join('\n');
  }

  static formatStaffStatus(summary: {
    activeSessions: number | null;
    attendanceWarnings: number | null;
    openShifts: number | null;
    pendingPayrollAlerts: number | null;
  }) {
    if (summary.activeSessions === null && summary.openShifts === null) {
      return 'قسم الموظفين غير متاح حاليًا عبر Telegram.';
    }
    return [
      '👥 الموظفون',
      '',
      `جلسات نشطة: ${summary.activeSessions ?? 'غير متوفر حاليًا'}`,
      `تحذيرات حضور: ${summary.attendanceWarnings ?? 'غير متوفر حاليًا'}`,
      `شيفتات مفتوحة: ${summary.openShifts ?? 'غير متوفر حاليًا'}`,
      `تنبيهات رواتب معلقة: ${summary.pendingPayrollAlerts ?? 'غير متوفر حاليًا'}`
    ].join('\n');
  }

  static formatTodayDigest(summary: {
    salesCount: number;
    revenue: number;
    topProduct: string | null;
    inventoryAlerts: number;
    failedWhatsApp: number;
    pendingApprovals: number;
    latestBackupStatus: string | null;
  }) {
    return [
      TelegramArabicCopy.dailyDigest,
      '',
      `المبيعات: ${summary.salesCount}`,
      `الإيراد: ${money(summary.revenue)}`,
      `أكثر منتج مبيعًا: ${valueOrUnavailable(summary.topProduct)}`,
      `تنبيهات المخزون: ${summary.inventoryAlerts}`,
      `رسائل واتساب الفاشلة: ${summary.failedWhatsApp}`,
      `موافقات معلقة: ${summary.pendingApprovals}`,
      `آخر نسخة احتياطية: ${valueOrUnavailable(summary.latestBackupStatus)}`
    ].join('\n');
  }

  static formatVersion(summary: {
    appVersion: string;
    latestMigration: string | null;
    databasePath: string;
    buildMode: string;
  }) {
    return [
      'ℹ️ إصدار النظام',
      '',
      `الإصدار: ${summary.appVersion}`,
      `آخر Migration: ${valueOrUnavailable(summary.latestMigration)}`,
      `قاعدة البيانات: ${summary.databasePath}`,
      `وضع التشغيل: ${summary.buildMode}`
    ].join('\n');
  }

  static formatCriticalAlert(event: { eventType: string; severity: string; sourceModule?: string | null; createdAt: string; payload?: Record<string, unknown> }) {
    return [
      TelegramArabicCopy.criticalAlert,
      `النوع: ${event.eventType}`,
      `الشدة: ${valueOrUnavailable(event.severity)}`,
      `المصدر: ${valueOrUnavailable(event.sourceModule)}`,
      `الوقت: ${formatTelegramDate(event.createdAt)}`,
      '',
      'الملخص:',
      summarizeRuntimeEvent(event.eventType, event.payload ?? {}),
      '',
      TelegramArabicCopy.noActionsTaken
    ].join('\n');
  }
}

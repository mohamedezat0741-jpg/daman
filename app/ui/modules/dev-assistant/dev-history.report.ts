// Presentation-only text helpers for the Development Assistant Result History.
// Pure string formatting for copy-to-clipboard (single item + full session report).
// No IO, no IPC, no persistence — operates only on in-memory session history items.
import type { DevHistoryItem, DevHistoryKind, DevHistoryStatus } from './dev-history.types';
import type { DevToolRisk } from './dev-tools.catalog';

export const HISTORY_STATUS_LABEL: Record<DevHistoryStatus, string> = {
  pass: 'ناجح',
  fail: 'فشل',
  warning: 'تحذير',
  info: 'معلومة'
};

export const HISTORY_KIND_LABEL: Record<DevHistoryKind, string> = {
  build_check: 'فحص بناء',
  git_status: 'حالة Git',
  run_task: 'مهمة المساعد',
  root_detect: 'اكتشاف الجذر',
  discover_files: 'اكتشاف ملفات',
  pick_files: 'اختيار ملفات',
  tool_availability: 'توفر الأدوات',
  save_config: 'حفظ الإعدادات'
};

export const HISTORY_RISK_LABEL: Record<DevToolRisk, string> = {
  'read-only': 'قراءة فقط',
  'safe-write': 'كتابة آمنة',
  destructive: 'تدميري',
  network: 'شبكة'
};

function formatTimestamp(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('ar-EG');
}

export function formatHistoryItemReport(item: DevHistoryItem): string {
  const lines = [
    `=== ${item.label} ===`,
    `الحالة: ${HISTORY_STATUS_LABEL[item.status]}`,
    `النوع: ${HISTORY_KIND_LABEL[item.kind]}`,
    `الوقت: ${formatTimestamp(item.timestamp)}`,
    `الخطورة: ${HISTORY_RISK_LABEL[item.riskLevel]}`,
    `يتطلب موافقة: ${item.approvalRequired ? 'نعم' : 'لا'}`,
    `غيّر ملفات: ${item.filesChanged ? 'نعم' : 'لا'}`
  ];
  if (item.command) lines.push(`الأمر: ${item.command}`);
  lines.push(`الملخص: ${item.summary}`);
  if (item.nextAction) lines.push(`الإجراء المقترح: ${item.nextAction}`);
  if (item.output) lines.push('', 'المخرجات:', item.output);
  return lines.join('\n');
}

export function formatSessionReport(items: DevHistoryItem[]): string {
  const header = [
    'تقرير جلسة مساعد التطوير',
    `عدد العمليات: ${items.length}`,
    'هذا التقرير خاص بالجلسة الحالية فقط ولا يُحفظ.',
    '======================================'
  ].join('\n');
  if (!items.length) return `${header}\nلا توجد عمليات في هذه الجلسة.`;
  return `${header}\n\n${items.map(formatHistoryItemReport).join('\n\n')}`;
}

// Operator-friendly decision summary for one run: what happened, status, risk,
// whether files changed (always false today), and the recommended next action.
export function formatDecisionSummary(item: DevHistoryItem): string {
  const lines = [
    `القرار: ${item.label}`,
    `ما الذي حدث: ${item.summary}`,
    `الحالة: ${HISTORY_STATUS_LABEL[item.status]}`,
    `الخطورة: ${HISTORY_RISK_LABEL[item.riskLevel]}`,
    `غيّر ملفات: ${item.filesChanged ? 'نعم' : 'لا'}`,
    `يتطلب موافقة: ${item.approvalRequired ? 'نعم' : 'لا'}`,
    `الإجراء المقترح: ${item.nextAction || 'لا يلزم إجراء إضافي.'}`
  ];
  if (item.kind === 'run_task') lines.push('ملاحظة: نتيجة اقتراح/تدقيق فقط — لم تُكتب أي ملفات.');
  return lines.join('\n');
}

// Session-level handoff summary: aggregate counts + a one-line decision per run.
export function formatHandoffSummary(items: DevHistoryItem[]): string {
  const pass = items.filter((item) => item.status === 'pass').length;
  const fail = items.filter((item) => item.status === 'fail').length;
  const warning = items.filter((item) => item.status === 'warning').length;
  const header = [
    'ملخص تسليم جلسة مساعد التطوير',
    `الإجمالي: ${items.length} | ناجحة: ${pass} | فاشلة: ${fail} | تحذيرات: ${warning}`,
    'كل النتائج للقراءة/الاقتراح فقط — لم تُكتب أي ملفات ولم تُنفّذ أوامر تلقائية.',
    '======================================'
  ].join('\n');
  if (!items.length) return `${header}\nلا توجد عمليات في هذه الجلسة.`;
  const lines = items.map(
    (item) => `- [${HISTORY_STATUS_LABEL[item.status]}] ${item.label}: ${item.summary}${item.nextAction ? ` (التالي: ${item.nextAction})` : ''}`
  );
  return `${header}\n${lines.join('\n')}`;
}

// Clipboard-only copy helper (no file write). Safe no-op when clipboard is unavailable.
export function copyToClipboard(text: string): Promise<void> {
  if (typeof navigator !== 'undefined' && navigator.clipboard) {
    return navigator.clipboard.writeText(text).catch(() => undefined);
  }
  return Promise.resolve();
}

// Context for workspace-level reports, assembled from already-available session data.
export interface WorkspaceReportContext {
  projectName?: string;
  rootPath?: string;
  rootValid?: boolean;
  gitSummary?: string;
  node?: string;
  npm?: string;
  git?: string;
  openaiConfigured?: boolean;
  scriptsCount?: number;
  selectedCount: number;
  history: DevHistoryItem[];
}

// Copyable snapshot of the workspace for handoff. HEAD is intentionally marked unavailable —
// the UI never reads the commit hash; the operator checks git in the terminal.
export function formatWorkspaceReport(ctx: WorkspaceReportContext): string {
  const pass = ctx.history.filter((item) => item.status === 'pass').length;
  const fail = ctx.history.filter((item) => item.status === 'fail').length;
  const warning = ctx.history.filter((item) => item.status === 'warning').length;
  const lastBuild = ctx.history.find((item) => item.kind === 'build_check');
  const lastGit = ctx.history.find((item) => item.kind === 'git_status');
  return [
    'تقرير مساحة عمل مساعد التطوير (هذه الجلسة فقط)',
    '======================================',
    `المشروع: ${ctx.projectName || 'غير متاح'}`,
    `جذر المشروع: ${ctx.rootPath || 'غير متاح'} (صالح: ${ctx.rootValid ? 'نعم' : 'لا'})`,
    'HEAD: غير متاح من بيانات الواجهة (افحص git في الطرفية)',
    `حالة Git: ${ctx.gitSummary || 'لم تُفحص في هذه الجلسة'}`,
    `البيئة: node=${ctx.node || '؟'} | npm=${ctx.npm || '؟'} | git=${ctx.git || '؟'}`,
    `OpenAI: ${ctx.openaiConfigured ? 'مُعدّ' : 'غير مُعدّ'}`,
    `عدد أوامر package.json: ${typeof ctx.scriptsCount === 'number' ? ctx.scriptsCount : 'غير متاح'}`,
    `ملفات السياق المختارة: ${ctx.selectedCount}`,
    `سجل العمليات: إجمالي ${ctx.history.length} (ناجحة ${pass} / فاشلة ${fail} / تحذيرات ${warning})`,
    `آخر فحص بناء: ${lastBuild ? `${lastBuild.label} → ${HISTORY_STATUS_LABEL[lastBuild.status]}` : 'لا يوجد'}`,
    `آخر فحص Git: ${lastGit ? HISTORY_STATUS_LABEL[lastGit.status] : 'لا يوجد'}`,
    'قيود الأمان: قراءة/اقتراح فقط — لا كتابة ملفات، لا أوامر تلقائية، لا ترحيلات/قاعدة بيانات، لا commit/tag من الواجهة.'
  ].join('\n');
}

// Issue report from a single (usually failed) history item, for handoff/debugging.
export function formatIssueReport(item: DevHistoryItem): string {
  const lines = [
    'تقرير مشكلة من مساعد التطوير',
    '======================================',
    `العنصر: ${item.label}`,
    `الحالة: ${HISTORY_STATUS_LABEL[item.status]}`,
    `النوع: ${HISTORY_KIND_LABEL[item.kind]}`
  ];
  if (item.command) lines.push(`الأمر: ${item.command}`);
  lines.push(`الملخص: ${item.summary}`);
  if (item.nextAction) lines.push(`الإجراء المقترح: ${item.nextAction}`);
  if (item.output) lines.push('', 'المخرجات:', item.output);
  lines.push('', 'ملاحظة: تشخيص للقراءة فقط — لم تُطبَّق أي تغييرات.');
  return lines.join('\n');
}

// A ready-to-paste prompt summarizing the current session for handoff to Claude.
export function formatNextClaudePrompt(ctx: WorkspaceReportContext): string {
  const failed = ctx.history.filter((item) => item.status === 'fail').slice(0, 5).map((item) => `- ${item.label}: ${item.summary}`);
  return [
    'اقرأ CLAUDE.md أولًا.',
    'السياق: أعمل داخل وحدة مساعد التطوير (Dev Assistant) فقط.',
    `حالة Git: ${ctx.gitSummary || 'غير متاح'}`,
    `جذر المشروع صالح: ${ctx.rootValid ? 'نعم' : 'لا'}`,
    `ملفات السياق المختارة: ${ctx.selectedCount}`,
    'آخر الإخفاقات:',
    ...(failed.length ? failed : ['- لا يوجد']),
    '',
    'المطلوب: <اكتب طلبك هنا>',
    '',
    'القيود: للقراءة/الاقتراح فقط، لا كتابة ملفات، لا أوامر تلقائية، لا تغييرات في financial/POS/migrations، لا commit/tag من داخل التطبيق.'
  ].join('\n');
}

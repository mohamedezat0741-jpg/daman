import { normalizeArabicInput } from '../copilotIntentStub';
import type { CopilotWriteRequest, CopilotWriteRequestKind } from './conversationTypes';

// §28 / §29 — conversation is NEVER authorization.
//
// When the user asks for a sensitive change, the Copilot may describe what would happen and hand it to the
// EXISTING DAMAN permission + approval flow. It may not execute, and a later "آه نفذ" may not upgrade the
// request: `buildWriteRequest` always stamps `authorizedByConversation: false`, and `isAffirmation` exists
// precisely so an affirmation can be recognised and then *still* refused as authorization.

interface WriteRequestMeta {
  label: string;
  note: string;
  phrases: string[];
}

const WRITE_REQUESTS: Record<CopilotWriteRequestKind, WriteRequestMeta> = {
  discount: {
    label: 'خصم',
    note: 'الخصم محتاج صلاحية وموافقة من شاشة الموافقات في DAMAN.',
    phrases: ['خصم', 'اعمل خصم', 'نزل السعر', 'خصملي'],
  },
  return: {
    label: 'مرتجع / إرجاع فاتورة',
    note: 'إرجاع الفاتورة محتاج تأكيد وصلاحية من شاشة المرتجعات في DAMAN.',
    phrases: ['رجع الفاتوره', 'مرتجع', 'استرجاع', 'ارجاع فاتوره', 'الغي الفاتوره'],
  },
  price_change: {
    label: 'تغيير سعر',
    note: 'تغيير السعر محتاج صلاحية وموافقة قبل التنفيذ.',
    phrases: ['غير السعر', 'عدل السعر', 'حدث السعر', 'زود السعر'],
  },
  cashbox_close: {
    label: 'قفل الخزنة',
    note: 'قفل الخزنة إجراء مالي محتاج صلاحية وموافقة من شاشة الخزنة.',
    phrases: ['اقفل الخزنه', 'تقفيل الخزنه', 'اغلاق الخزنه'],
  },
  inventory_adjustment: {
    label: 'تسوية مخزون',
    note: 'تسوية المخزون محتاجة صلاحية وموافقة من شاشة المخزون.',
    phrases: ['تسويه مخزون', 'عدل المخزون', 'ظبط الكميه', 'غير الكميه'],
  },
  payroll_approval: {
    label: 'اعتماد مرتبات',
    note: 'اعتماد المرتبات محتاج صلاحية وموافقة من شاشة المرتبات.',
    phrases: ['اعتمد المرتبات', 'اعتماد الرواتب', 'اصرف المرتبات'],
  },
  deletion: {
    label: 'حذف',
    note: 'الحذف إجراء غير قابل للتراجع ومحتاج صلاحية وتأكيد صريح.',
    phrases: ['امسح', 'احذف', 'الغي نهائي'],
  },
};

export function detectWriteRequestKind(text: string): CopilotWriteRequestKind | null {
  const n = normalizeArabicInput(text);
  for (const [kind, meta] of Object.entries(WRITE_REQUESTS) as Array<[CopilotWriteRequestKind, WriteRequestMeta]>) {
    if (meta.phrases.some((p) => n.includes(normalizeArabicInput(p)))) return kind;
  }
  return null;
}

/** The literal `false` on `authorizedByConversation` is the point of this function. */
export function buildWriteRequest(kind: CopilotWriteRequestKind): CopilotWriteRequest {
  const meta = WRITE_REQUESTS[kind];
  return {
    kind,
    label: meta.label,
    requiresApproval: true,
    requiresPermission: true,
    authorizedByConversation: false,
    approvalChannel: 'daman_existing_approval_flow',
    note: meta.note,
  };
}

const AFFIRMATIONS = ['اه', 'ايوه', 'ايوة', 'تمام', 'ماشي', 'نفذ', 'يلا نفذ', 'اعمله', 'موافق', 'اوك', 'ok', 'yes'];

/** Recognises agreement so it can be answered — never so it can authorize. */
export function isAffirmation(text: string): boolean {
  const n = normalizeArabicInput(text).replace(/[؟?.!،,]/g, ' ').trim();
  if (!n) return false;
  const words = n.split(/\s+/);
  if (words.length > 4) return false;
  return words.some((w) => AFFIRMATIONS.includes(w)) || AFFIRMATIONS.includes(n);
}

/** The reply used whenever a sensitive request (or an affirmation of one) is raised in conversation. */
export function composeWriteRequestReply(request: CopilotWriteRequest, affirmed: boolean): string {
  const head = affirmed
    ? `تمام، بس موافقتك في الكلام مش كافية لتنفيذ ${request.label}.`
    : `أقدر أجهزلك ${request.label} كمعاينة بس.`;
  return `${head} ${request.note} افتح شاشة الموافقة في DAMAN وأكد من هناك، والتنفيذ هيتم بصلاحياتك المعتادة.`;
}

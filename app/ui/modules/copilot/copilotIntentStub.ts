// Phase 117D: DAMAN Copilot LOCAL Arabic intent stub. Deterministic, pure, offline. NOT real AI, NOT an
// LLM, NOT STT, NOT execution. It only shapes user text into a local command draft for the future pipeline.
export type CopilotIntent =
  | 'product_import'
  | 'image_attach'
  | 'inventory_analysis'
  | 'pos_sale_draft'
  | 'whatsapp_draft'
  | 'customer_followup'
  | 'purchase_order_draft'
  | 'product_profit_check'
  | 'unknown';

export interface CopilotIntentDraft {
  id: string;
  originalText: string;
  normalizedText: string;
  intent: CopilotIntent;
  confidence: 'high' | 'medium' | 'low';
  title: string;
  summary: string;
  safetyNote: string;
  needsApproval: boolean;
  suggestedNextAction: string;
  status: 'understood' | 'preview_ready' | 'needs_approval' | 'blocked';
}

// Normalization choice: ة is folded to ه for consistent matching (documented).
export function normalizeArabicInput(text: string): string {
  return (text ?? '')
    .trim()
    .toLowerCase()
    .replace(/[ً-ْٰ]/g, '') // Arabic diacritics (tashkeel)
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ')
    .trim();
}

export function classifyCopilotIntent(text: string): CopilotIntent {
  const n = normalizeArabicInput(text);
  const has = (...keys: string[]) => keys.some((k) => n.includes(normalizeArabicInput(k)));
  if (has('ربط صور', 'اربط', 'صور', 'sku', 'باركود')) return 'image_attach';
  if (has('واتساب', 'ابعتله', 'رسالة')) return 'whatsapp_draft';
  if (has('ربح', 'هامش', 'مكسب', 'تكلفة')) return 'product_profit_check';
  if (has('طلب شراء', 'شراء', 'اشترى', 'صنف ناقص')) return 'purchase_order_draft';
  if (has('مخزون', 'ناقص', 'حد الطلب', 'الأصناف', 'اصناف')) return 'inventory_analysis';
  if (has('بيع', 'سلة', 'فاتورة')) return 'pos_sale_draft';
  if (has('متابعة', 'راجع العميل', 'كلم العميل', 'كلم')) return 'customer_followup';
  if (has('استيراد', 'استورد', 'ملف', 'منتجات', 'import', 'product', 'file')) return 'product_import';
  return 'unknown';
}

interface IntentMeta {
  title: string;
  summary: string;
  safetyNote: string;
  needsApproval: boolean;
  status: CopilotIntentDraft['status'];
  nextAction: string;
}

const INTENT_META: Record<CopilotIntent, IntentMeta> = {
  product_import: { title: 'استيراد منتجات', summary: 'تجهيز معاينة استيراد عبر جلسة آمنة لاحقًا.', safetyNote: 'لا استيراد بدون موافقة.', needsApproval: true, status: 'needs_approval', nextAction: 'افتح معاينة الاستيراد' },
  image_attach: { title: 'ربط صور المنتجات', summary: 'تجهيز مطابقة الصور عبر جلسة آمنة لاحقًا.', safetyNote: 'لا ربط صور بدون موافقة.', needsApproval: true, status: 'needs_approval', nextAction: 'افتح معاينة ربط الصور' },
  inventory_analysis: { title: 'تحليل المخزون', summary: 'قراءة الأصناف تحت حد الطلب.', safetyNote: 'قراءة وتحليل فقط.', needsApproval: false, status: 'preview_ready', nextAction: 'عرض النتيجة' },
  pos_sale_draft: { title: 'تجهيز بيع', summary: 'تجهيز سلة بيع مبدئية.', safetyNote: 'لا فاتورة ولا دفع بدون موافقة.', needsApproval: true, status: 'needs_approval', nextAction: 'راجع السلة' },
  whatsapp_draft: { title: 'مسودة واتساب', summary: 'تجهيز نص رسالة فقط.', safetyNote: 'لا إرسال بدون موافقة.', needsApproval: true, status: 'needs_approval', nextAction: 'راجع المسودة' },
  customer_followup: { title: 'متابعة عميل', summary: 'تجهيز مسودة متابعة.', safetyNote: 'لا إنشاء مهمة بدون موافقة.', needsApproval: true, status: 'needs_approval', nextAction: 'راجع المتابعة' },
  purchase_order_draft: { title: 'طلب شراء', summary: 'تجهيز مسودة طلب شراء.', safetyNote: 'لا تنفيذ شراء بدون موافقة.', needsApproval: true, status: 'needs_approval', nextAction: 'راجع الطلب' },
  product_profit_check: { title: 'فحص ربح منتج', summary: 'حساب الهامش الداخلي.', safetyNote: 'قراءة داخلية فقط.', needsApproval: false, status: 'preview_ready', nextAction: 'عرض الهامش' },
  unknown: { title: 'غير محدد', summary: 'لم أفهم الطلب بوضوح.', safetyNote: 'محتاج توضيح أكثر.', needsApproval: false, status: 'blocked', nextAction: 'وضّح طلبك' },
};

export function buildCopilotIntentDraft(text: string, id: string): CopilotIntentDraft {
  const normalizedText = normalizeArabicInput(text);
  const intent = classifyCopilotIntent(text);
  const meta = INTENT_META[intent];
  return {
    id,
    originalText: text,
    normalizedText,
    intent,
    confidence: intent === 'unknown' ? 'low' : 'high',
    title: meta.title,
    summary: meta.summary,
    safetyNote: meta.safetyNote,
    needsApproval: meta.needsApproval,
    suggestedNextAction: meta.nextAction,
    status: meta.status,
  };
}

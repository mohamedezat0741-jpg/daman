import { normalizeArabicInput } from '../copilotIntentStub';
import type { CopilotConversationModule, CopilotEntityKind } from './conversationTypes';

// The catalogue of things this conversation can ASK DAMAN for. It is deliberately explicit: a metric that
// is not listed here produces no fact request at all (the Copilot says it can't answer) rather than a
// vague provider answer. `sensitive` drives §8 clarification and §28 approval behaviour.

export interface CopilotMetricDescriptor {
  metric: string;
  module: CopilotConversationModule;
  /** §8 — identity for these is never guessed */
  sensitive: boolean;
  needsEntity: boolean;
  entityKind?: CopilotEntityKind;
  needsRange: boolean;
  /** the fact key the DAMAN read must produce for this metric */
  primaryFactKey: string;
  /** Egyptian wording templates: {value} {range} {entity} */
  quick: string;
  detailed: string;
  suggestions: string[];
  phrases: string[];
}

export const COPILOT_METRICS: CopilotMetricDescriptor[] = [
  {
    metric: 'sales_total',
    module: 'sales',
    sensitive: false,
    needsEntity: false,
    needsRange: true,
    primaryFactKey: 'sales.total',
    quick: 'مبيعات {range} {value}.',
    detailed: 'مبيعات {range} وصلت {value}.',
    suggestions: ['قارن بأمس', 'مين أعلى موظف؟', 'المنتجات منخفضة المخزون'],
    phrases: ['مبيعات', 'بعنا', 'المبيعات كام', 'حجم البيع'],
  },
  {
    metric: 'invoice_count',
    module: 'sales',
    sensitive: false,
    needsEntity: false,
    needsRange: true,
    primaryFactKey: 'sales.invoice_count',
    quick: 'عدد الفواتير {range} {value} فاتورة.',
    detailed: 'اتعمل {value} فاتورة {range}.',
    suggestions: ['مبيعات النهارده كام؟', 'قارن بأمس'],
    phrases: ['عدد الفواتير', 'كام فاتوره', 'الفواتير كام'],
  },
  {
    metric: 'top_employee',
    module: 'employees',
    sensitive: false,
    needsEntity: false,
    needsRange: true,
    primaryFactKey: 'employees.top',
    quick: 'أعلى موظف {range} {value}.',
    detailed: 'أعلى موظف من حيث الأداء {range} هو {value}.',
    suggestions: ['مين الأقل؟', 'قارن بأمس'],
    phrases: ['اعلي موظف', 'افضل موظف', 'مين اعلي موظف', 'اداء الموظفين', 'احسن موظف'],
  },
  {
    metric: 'low_stock',
    module: 'inventory',
    sensitive: false,
    needsEntity: false,
    needsRange: false,
    primaryFactKey: 'inventory.low_stock_count',
    quick: 'عندك {value} صنف تحت حد الطلب.',
    detailed: 'فيه {value} صنف وصل أو نزل تحت حد الطلب ومحتاج مراجعة.',
    suggestions: ['أقل صنف في المخزون', 'مبيعات النهارده كام؟'],
    phrases: ['المخزون', 'ناقص', 'حد الطلب', 'الاصناف الناقصه', 'منخفض المخزون'],
  },
  {
    metric: 'stock_qty',
    module: 'inventory',
    sensitive: false,
    needsEntity: true,
    entityKind: 'product',
    needsRange: false,
    primaryFactKey: 'inventory.stock_qty',
    quick: 'فاضل من {entity} {value}.',
    detailed: 'المتاح حاليًا من {entity} هو {value}.',
    suggestions: ['في بديل أرخص؟', 'الأصناف تحت حد الطلب'],
    phrases: ['فاضل منه كام', 'فاضل كام', 'الكميه المتاحه', 'متبقي'],
  },
  {
    metric: 'customer_balance',
    module: 'customers',
    sensitive: true,
    needsEntity: true,
    entityKind: 'customer',
    needsRange: false,
    primaryFactKey: 'customers.balance',
    quick: '{entity} عليه {value}.',
    detailed: 'رصيد {entity} المستحق حاليًا {value}.',
    suggestions: ['آخر فاتورة؟', 'امسح سياق العميل'],
    phrases: ['عليه كام', 'عليها كام', 'رصيد العميل', 'مديونيه', 'حسابه كام'],
  },
  {
    metric: 'customer_last_invoice',
    module: 'customers',
    sensitive: true,
    needsEntity: true,
    entityKind: 'customer',
    needsRange: false,
    primaryFactKey: 'customers.last_invoice',
    quick: 'آخر فاتورة لـ{entity} {value}.',
    detailed: 'آخر فاتورة مسجلة لـ{entity} هي {value}.',
    suggestions: ['عليه كام؟'],
    phrases: ['اخر فاتوره', 'اخر فاتورة', 'اخر عمليه'],
  },
  {
    metric: 'late_repairs',
    module: 'repairs',
    sensitive: false,
    needsEntity: false,
    needsRange: false,
    primaryFactKey: 'repairs.late_count',
    quick: 'عندك {value} صيانة متأخرة.',
    detailed: 'فيه {value} تذكرة صيانة متأخرة عن الموعد المتوقع.',
    suggestions: ['أقدم واحد فيهم؟', 'خلينا في المبيعات'],
    phrases: ['متاخر', 'المتاخر', 'ايه اللي متاخر', 'متأخره'],
  },
  {
    metric: 'oldest_repair',
    module: 'repairs',
    sensitive: false,
    needsEntity: false,
    needsRange: false,
    primaryFactKey: 'repairs.oldest',
    quick: 'أقدم صيانة {value}.',
    detailed: 'أقدم تذكرة صيانة مفتوحة هي {value}.',
    suggestions: ['إيه اللي متأخر؟'],
    phrases: ['اقدم واحد', 'اقدم', 'اقدم تذكره'],
  },
  {
    metric: 'repair_status',
    module: 'repairs',
    sensitive: false,
    needsEntity: true,
    entityKind: 'repair',
    needsRange: false,
    primaryFactKey: 'repairs.status',
    quick: '{entity} {value}.',
    detailed: 'حالة {entity} حاليًا: {value}.',
    suggestions: ['إيه اللي متأخر؟'],
    phrases: ['خلص ولا لسه', 'الحاله ايه', 'خلصت ولا', 'وصلت لفين'],
  },
  {
    metric: 'cashbox_balance',
    module: 'finance',
    sensitive: true,
    needsEntity: false,
    needsRange: false,
    primaryFactKey: 'finance.cashbox_balance',
    quick: 'رصيد الخزنة {value}.',
    detailed: 'الرصيد الحالي للخزنة {value}.',
    suggestions: ['مبيعات النهارده كام؟'],
    phrases: ['الخزنه', 'رصيد الخزنه', 'الكاش عندي', 'كام في الخزنه'],
  },
  {
    metric: 'supplier_balance',
    module: 'suppliers',
    sensitive: true,
    needsEntity: true,
    entityKind: 'supplier',
    needsRange: false,
    primaryFactKey: 'suppliers.balance',
    quick: 'المستحق لـ{entity} {value}.',
    detailed: 'رصيد المورد {entity} المستحق حاليًا {value}.',
    suggestions: ['الأصناف تحت حد الطلب'],
    phrases: ['رصيد المورد', 'المستحق للمورد', 'حساب المورد'],
  },
  {
    metric: 'cheaper_alternative',
    module: 'products',
    sensitive: false,
    needsEntity: true,
    entityKind: 'product',
    needsRange: false,
    primaryFactKey: 'products.cheaper_alternative',
    quick: 'البديل الأرخص لـ{entity} {value}.',
    detailed: 'أقرب بديل أرخص لـ{entity} هو {value}.',
    suggestions: ['فاضل منه كام؟'],
    phrases: ['بديل ارخص', 'في بديل', 'بديل تاني'],
  },
  {
    metric: 'compatibility_check',
    module: 'compatibility',
    sensitive: false,
    needsEntity: true,
    entityKind: 'device',
    needsRange: false,
    primaryFactKey: 'compatibility.result',
    quick: '{entity}: {value}.',
    detailed: 'نتيجة التوافق مع {entity}: {value}.',
    suggestions: ['فاضل منه كام؟'],
    phrases: ['ينفع علي', 'يتوافق مع', 'يركب علي', 'متوافق'],
  },
];

const BY_METRIC = new Map(COPILOT_METRICS.map((m) => [m.metric, m]));

export function getMetric(metric: string): CopilotMetricDescriptor | null {
  return BY_METRIC.get(metric) ?? null;
}

/**
 * Picks the metric a message is asking for. `moduleHint` (active conversation topic or current screen)
 * breaks ties so "إيه اللي متأخر؟" means repairs while the repair topic is active.
 */
export function detectMetric(text: string, moduleHint: CopilotConversationModule): CopilotMetricDescriptor | null {
  const n = normalizeArabicInput(text);
  const matches = COPILOT_METRICS.filter((m) => m.phrases.some((p) => n.includes(normalizeArabicInput(p))));
  if (matches.length === 0) return null;
  if (matches.length === 1) return matches[0];
  return matches.find((m) => m.module === moduleHint) ?? matches[0];
}

/** The metric a bare time follow-up ("وأمس؟") should inherit — the previous one, when it is range-based. */
export function isRangeMetric(metric: string): boolean {
  return getMetric(metric)?.needsRange === true;
}

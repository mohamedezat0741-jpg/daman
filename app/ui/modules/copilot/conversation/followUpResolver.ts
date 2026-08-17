import { normalizeArabicInput } from '../copilotIntentStub';
import { matchTimeExpression, resolveTimeExpression } from './timeExpressions';
import { detectContextClear, detectReference, type CopilotDetectedReference } from './referenceResolver';
import type { CopilotConversationModule, CopilotDateRange, CopilotResponseMode } from './conversationTypes';

// §5 / §9 / §15 / §16 / §17 — deterministic classification of what the user's turn MEANS conversationally.
// This runs with no provider at all, which is what keeps §23 (local conversational fallback) true: "وأمس؟",
// "قارنهم", "كمل", "اختصر", "خلينا في الصيانة" all work with the LLM switched off.

const has = (n: string, ...phrases: string[]): boolean =>
  phrases.some((p) => n.includes(normalizeArabicInput(p)));

/** Egyptian connective particles that carry no question content ("و أمس؟", "طب امبارح؟"). */
const CONNECTIVES = new Set(['و', 'طب', 'طيب', 'ب', 'بقي', 'كمان', 'برضه', 'ولا', 'امال']);

/** §9 — explicit topic vocabulary. Only these switch the active module; nothing is inferred loosely. */
const MODULE_KEYWORDS: Array<{ module: CopilotConversationModule; phrases: string[] }> = [
  { module: 'repairs', phrases: ['الصيانه', 'التصليح', 'الاعطال', 'الورشه'] },
  { module: 'inventory', phrases: ['المخزون', 'الاصناف', 'حد الطلب', 'الرصيد المخزني'] },
  { module: 'sales', phrases: ['المبيعات', 'البيع', 'مبيعات'] },
  { module: 'customers', phrases: ['العملاء', 'العميل', 'الزباين'] },
  { module: 'employees', phrases: ['الموظفين', 'الموظف', 'الفريق'] },
  { module: 'suppliers', phrases: ['الموردين', 'المورد'] },
  { module: 'finance', phrases: ['الخزنه', 'الكاش', 'الحسابات', 'المصروفات'] },
  { module: 'products', phrases: ['المنتجات', 'المنتج', 'الصنف'] },
  { module: 'compatibility', phrases: ['التوافق', 'يتوافق', 'ينفع علي'] },
  { module: 'pos', phrases: ['نقطه البيع', 'الكاشير', 'السله'] },
];

export function detectModule(text: string): CopilotConversationModule | null {
  const n = normalizeArabicInput(text);
  for (const entry of MODULE_KEYWORDS) {
    if (has(n, ...entry.phrases)) return entry.module;
  }
  return null;
}

/** Explicit switch markers — "سيب X، خلينا في Y" / "لا، قصدي Y" / "نرجع لـ Y" / "ارجع لـ Y". */
const SWITCH_MARKERS = ['سيب', 'خلينا في', 'خلينا مع', 'قصدي', 'لا قصدي', 'نرجع ل', 'ارجع ل', 'رجعني ل', 'عايز اتكلم في', 'نتكلم في'];

export function detectTopicSwitch(text: string): CopilotConversationModule | null {
  const n = normalizeArabicInput(text);
  if (!has(n, ...SWITCH_MARKERS)) return null;
  // Prefer the module named AFTER the switch marker, so "سيب المبيعات، خلينا في الصيانة" lands on repairs.
  const markerIndexes = SWITCH_MARKERS.map((m) => n.lastIndexOf(normalizeArabicInput(m))).filter((i) => i >= 0);
  const cut = markerIndexes.length > 0 ? Math.max(...markerIndexes) : 0;
  const tail = n.slice(cut);
  return detectModule(tail) ?? detectModule(n);
}

/** §15 / §17 — response-mode modifiers. They reshape the LAST answer; they are not new data questions. */
export function detectResponseModeChange(text: string): CopilotResponseMode | null {
  const n = normalizeArabicInput(text);
  if (has(n, 'اختصر', 'باختصار', 'قولها ببساطه', 'بسطها', 'مختصر', 'كلمتين')) return 'QUICK';
  if (has(n, 'وضح اكتر', 'وضحلي', 'فصلي', 'بالتفصيل', 'اشرحلي', 'تفاصيل اكتر')) return 'DETAILED';
  if (has(n, 'اقراها', 'بصوت', 'قولهالي', 'كلمني')) return 'VOICE_FRIENDLY';
  return null;
}

/** §18 — comparison requests. `explicitTarget` is set when the user named the other operand. */
export function detectComparison(text: string, today: string): { requested: boolean; explicitTarget: CopilotDateRange | null } {
  const n = normalizeArabicInput(text);
  const requested = has(n, 'قارنهم', 'قارن', 'مقارنه', 'مين احسن', 'مين الاحسن', 'ايهما افضل', 'الفرق بينهم');
  if (!requested) return { requested: false, explicitTarget: null };
  return { requested: true, explicitTarget: resolveTimeExpression(text, today) };
}

export function detectContinue(text: string): boolean {
  const n = normalizeArabicInput(text).trim();
  return has(n, 'كمل', 'كملي', 'وبعدين', 'استمر', 'كمل الكلام');
}

export function detectRanking(text: string): 'top' | 'bottom' | null {
  const n = normalizeArabicInput(text);
  if (has(n, 'مين الاعلي', 'الاعلي', 'اعلي', 'الاكتر', 'اكبر واحد')) return 'top';
  if (has(n, 'مين الاقل', 'الاقل', 'اقل', 'اصغر واحد')) return 'bottom';
  return null;
}

export function detectCauseQuestion(text: string): boolean {
  const n = normalizeArabicInput(text);
  return has(n, 'ليه', 'وايه السبب', 'السبب', 'مين السبب', 'ليه كده');
}

export type CopilotConversationAct =
  | { kind: 'clarification_answer'; text: string }
  | { kind: 'context_clear'; target: 'entity' | 'period' | 'module' | 'all' }
  | { kind: 'new_conversation' }
  | { kind: 'topic_switch'; module: CopilotConversationModule }
  | { kind: 'mode_change'; mode: CopilotResponseMode }
  | { kind: 'continue' }
  | { kind: 'comparison'; explicitTarget: CopilotDateRange | null }
  | { kind: 'time_shift'; range: CopilotDateRange }
  | { kind: 'reference'; reference: CopilotDetectedReference }
  | { kind: 'request' };

export interface ClassifyActInput {
  text: string;
  today: string;
  hasPendingClarification: boolean;
}

/**
 * Deterministic act classification. Order matters and is intentional:
 * a pending clarification wins over everything (§7), then explicit control acts, then follow-up shapes,
 * and only then is the turn treated as a fresh request.
 */
export function classifyConversationAct(input: ClassifyActInput): CopilotConversationAct {
  const { text, today } = input;
  const n = normalizeArabicInput(text);

  if (input.hasPendingClarification) return { kind: 'clarification_answer', text };
  if (has(n, 'محادثه جديده', 'ابدا من جديد', 'شات جديد')) return { kind: 'new_conversation' };

  const clearTarget = detectContextClear(text);
  if (clearTarget) return { kind: 'context_clear', target: clearTarget };

  const mode = detectResponseModeChange(text);
  if (mode) return { kind: 'mode_change', mode };

  if (detectContinue(text)) return { kind: 'continue' };

  const comparison = detectComparison(text, today);
  if (comparison.requested) return { kind: 'comparison', explicitTarget: comparison.explicitTarget };

  const switched = detectTopicSwitch(text);
  if (switched) return { kind: 'topic_switch', module: switched };

  // "وأمس؟" / "طب الشهر اللي فات؟" — a bare time phrase inherits the previous question's metric (§5).
  // "Bare" = once the time phrase and the connective particles are removed, nothing substantive is left.
  const timeMatch = matchTimeExpression(text, today);
  if (timeMatch && !detectModule(text)) {
    const residue = n.replace(timeMatch.matched, ' ').replace(/[؟?.،,]/g, ' ');
    const substantive = residue.split(/\s+/).filter((w) => w && !CONNECTIVES.has(w));
    if (substantive.length === 0) return { kind: 'time_shift', range: timeMatch.range };
  }

  const reference = detectReference(text);
  if (reference && reference.kind === 'entity') return { kind: 'reference', reference };

  return { kind: 'request' };
}

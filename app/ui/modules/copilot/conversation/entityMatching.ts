import { normalizeArabicInput } from '../copilotIntentStub';
import type { CopilotEntityKind, CopilotEntityRef } from './conversationTypes';

// Explicit-entity detection for §11 step 1 ("explicit entity in the current user message").
//
// Detection is candidate-driven on purpose: an entity is "explicit" only when a name DAMAN actually has
// appears in the message. The Copilot never parses a name out of thin air and then pretends to know it —
// if two candidates match, that is an ambiguity to ask about (§7), not a tie to break silently.

const STOPWORDS = new Set([
  'هات', 'اعرض', 'افتح', 'وريني', 'جيب', 'ادخل', 'كام', 'ايه', 'مين', 'عليه', 'عليها', 'عندي',
  'العميل', 'العميله', 'الموظف', 'المنتج', 'الصنف', 'المورد', 'الفاتوره', 'الجهاز', 'رصيد',
  'مبيعات', 'المبيعات', 'النهارده', 'امبارح', 'الشهر', 'الاسبوع', 'اخر', 'من', 'في', 'على', 'الي',
]);

const LOOKUP_VERBS = ['هات', 'اعرض', 'افتح', 'وريني', 'جيب', 'ادخل علي'];

/** True when the message reads like "bring me / show me <someone>" rather than a metric question. */
export function isEntityLookup(text: string): boolean {
  const n = normalizeArabicInput(text);
  return LOOKUP_VERBS.some((v) => n.includes(normalizeArabicInput(v)));
}

function meaningfulTokens(text: string): string[] {
  return normalizeArabicInput(text)
    .replace(/[؟?.!،,]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w));
}

/**
 * Candidates whose label (whole or any name part) is named in the message. Returning MORE than one is a
 * meaningful result: it is exactly the §7 ambiguity case.
 */
export function findExplicitEntities(text: string, candidates: CopilotEntityRef[]): CopilotEntityRef[] {
  const tokens = meaningfulTokens(text);
  if (tokens.length === 0) return [];
  return candidates.filter((candidate) => {
    const label = normalizeArabicInput(candidate.label);
    if (!label) return false;
    if (tokens.includes(label)) return true;
    return label.split(/\s+/).some((part) => part.length >= 3 && tokens.includes(part));
  });
}

/** The name the user typed, used to phrase the clarification question and to rank candidates. */
export function extractEntityQuery(text: string): string {
  return meaningfulTokens(text).join(' ');
}

export const ENTITY_KIND_SEARCH_ORDER: CopilotEntityKind[] = ['customer', 'employee', 'product', 'supplier', 'repair', 'invoice', 'device'];

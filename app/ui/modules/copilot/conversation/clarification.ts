import { normalizeArabicInput } from '../copilotIntentStub';
import {
  COPILOT_ENTITY_LABEL,
  type CopilotEntityKind,
  type CopilotEntityRef,
  type CopilotFactRequest,
  type CopilotPendingClarification,
} from './conversationTypes';

// §7 / §8 — ask instead of guessing.
//
// The rule is deliberately asymmetric: a NON-sensitive lookup may proceed on a single confident candidate,
// but a sensitive one (balance, invoice, refund, payroll, cashbox, stock adjustment, supplier balance)
// never resolves an unclear identity — DAMAN asks, and the original request is resumed only after the user
// names the entity.

const MAX_OPTIONS = 4;

export type CopilotEntitySelection =
  | { status: 'resolved'; entity: CopilotEntityRef }
  | { status: 'ambiguous'; options: CopilotEntityRef[] }
  | { status: 'not_found' };

/** Ranks candidates against a typed name. Exact normalized equality beats a prefix, which beats a substring. */
export function matchEntityCandidates(candidates: CopilotEntityRef[], query: string): CopilotEntityRef[] {
  const q = normalizeArabicInput(query);
  if (!q) return [];
  const exact: CopilotEntityRef[] = [];
  const prefix: CopilotEntityRef[] = [];
  const partial: CopilotEntityRef[] = [];
  for (const candidate of candidates) {
    const label = normalizeArabicInput(candidate.label);
    if (label === q) exact.push(candidate);
    else if (label.startsWith(q) || q.startsWith(label)) prefix.push(candidate);
    else if (label.includes(q) || q.includes(label)) partial.push(candidate);
  }
  if (exact.length > 0) return exact;
  if (prefix.length > 0) return prefix;
  return partial;
}

/**
 * Selects an entity from candidates. `sensitive` tightens the rule: with more than one match we always ask,
 * and with a single *partial* match on a sensitive target we still ask rather than assume.
 */
export function selectEntity(
  candidates: CopilotEntityRef[],
  query: string,
  sensitive: boolean,
): CopilotEntitySelection {
  const matches = matchEntityCandidates(candidates, query);
  if (matches.length === 0) return { status: 'not_found' };
  if (matches.length === 1) {
    if (!sensitive) return { status: 'resolved', entity: matches[0] };
    const exact = normalizeArabicInput(matches[0].label) === normalizeArabicInput(query);
    return exact ? { status: 'resolved', entity: matches[0] } : { status: 'ambiguous', options: matches };
  }
  return { status: 'ambiguous', options: matches.slice(0, MAX_OPTIONS) };
}

/** Natural Egyptian disambiguation question — no lists of IDs, no robotic phrasing. */
export function composeClarificationQuestion(entityKind: CopilotEntityKind, options: CopilotEntityRef[]): string {
  const label = COPILOT_ENTITY_LABEL[entityKind];
  const names = options.slice(0, MAX_OPTIONS).map((o) => o.label);
  if (names.length === 0) return `مش لاقي ${label} بالاسم ده. ممكن توضحلي أكتر؟`;
  if (names.length === 1) return `تقصد ${names[0]}؟`;
  const head = names.slice(0, -1).join('، ');
  return `عندي أكتر من ${label} بالاسم ده. تقصد ${head} ولا ${names[names.length - 1]}؟`;
}

export interface BuildClarificationInput {
  id: string;
  entityKind: CopilotEntityKind;
  sensitive: boolean;
  options: CopilotEntityRef[];
  resumeFactRequest: CopilotFactRequest | null;
  resumeUserText: string;
}

export function buildClarification(input: BuildClarificationInput): CopilotPendingClarification {
  return {
    id: input.id,
    question: composeClarificationQuestion(input.entityKind, input.options),
    entityKind: input.entityKind,
    sensitive: input.sensitive,
    options: input.options.slice(0, MAX_OPTIONS),
    resumeFactRequest: input.resumeFactRequest,
    resumeUserText: input.resumeUserText,
  };
}

export type CopilotClarificationOutcome =
  | { status: 'resolved'; entity: CopilotEntityRef; resumeFactRequest: CopilotFactRequest | null; resumeUserText: string }
  | { status: 'still_ambiguous'; pending: CopilotPendingClarification }
  | { status: 'abandoned' };

const ABANDON_PHRASES = ['سيب ده', 'مش مهم', 'الغي', 'بلاش', 'خلاص', 'سيبك'];

/**
 * Consumes the user's answer to a pending clarification. On success the ORIGINAL request is resumed with
 * the now-known entity (§7). An unmatched answer keeps the clarification pending instead of guessing.
 */
export function resolveClarificationAnswer(
  pending: CopilotPendingClarification,
  answerText: string,
): CopilotClarificationOutcome {
  const normalized = normalizeArabicInput(answerText);
  if (ABANDON_PHRASES.some((p) => normalized.includes(normalizeArabicInput(p)))) return { status: 'abandoned' };

  const selection = selectEntity(pending.options, answerText, pending.sensitive);
  if (selection.status === 'resolved') {
    return {
      status: 'resolved',
      entity: selection.entity,
      resumeFactRequest: pending.resumeFactRequest ? { ...pending.resumeFactRequest, entity: selection.entity } : null,
      resumeUserText: pending.resumeUserText,
    };
  }
  if (selection.status === 'ambiguous') {
    return {
      status: 'still_ambiguous',
      pending: { ...pending, options: selection.options, question: composeClarificationQuestion(pending.entityKind, selection.options) },
    };
  }
  return {
    status: 'still_ambiguous',
    pending: { ...pending, question: `مش لاقي ${COPILOT_ENTITY_LABEL[pending.entityKind]} بالاسم ده. ${composeClarificationQuestion(pending.entityKind, pending.options)}` },
  };
}

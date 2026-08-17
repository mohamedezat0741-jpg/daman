import { findFact, sourceLabel } from './businessFacts';
import { getMetric } from './metricCatalog';
import { COPILOT_CONVERSATION_LIMITS } from './conversationTypes';
import type {
  CopilotBusinessFact,
  CopilotConversationModule,
  CopilotDateRange,
  CopilotEntityRef,
  CopilotResponseMode,
} from './conversationTypes';

// §13 / §14 / §15 — natural professional Egyptian Arabic composed FROM verified facts.
//
// This composer is the deterministic source of every answer. When a provider is available its output is
// only ever a *rewording* of what this file already produced, and it is discarded if it drifts (§20).

export interface ComposedAnswer {
  text: string;
  sourceLabel: string;
  sourceModule: CopilotConversationModule;
  suggestions: string[];
  usedFacts: CopilotBusinessFact[];
}

/** "لحد دلوقتي" only makes sense for a period that is still running. */
function progressPhrase(range: CopilotDateRange | null | undefined): string {
  if (!range) return '';
  return ['today', 'this_week', 'this_month'].includes(range.key) ? ' لحد دلوقتي' : '';
}

function fill(template: string, values: { value: string; range: string; entity: string }): string {
  return template
    .replace(/\{value\}/g, values.value)
    .replace(/\{range\}/g, values.range)
    .replace(/\{entity\}/g, values.entity)
    .replace(/\s+/g, ' ')
    .trim();
}

/** VOICE_FRIENDLY: short sentences and separator-free numbers so a TTS engine reads them cleanly (§15). */
function toVoiceFriendly(text: string): string {
  const cleaned = text.replace(/(\d),(?=\d)/g, '$1');
  const sentences = cleaned.split(/(?<=[.؟!])\s+/).filter(Boolean);
  return sentences.slice(0, 2).join(' ');
}

export interface ComposeAnswerInput {
  metric: string;
  facts: CopilotBusinessFact[];
  mode: CopilotResponseMode;
  range?: CopilotDateRange | null;
  compareRange?: CopilotDateRange | null;
  entity?: CopilotEntityRef | null;
}

/** The answer used when DAMAN produced no verified value. It never guesses and never invents a number. */
export function composeNoDataAnswer(module: CopilotConversationModule, reason: 'empty' | 'error' | 'unsupported'): ComposedAnswer {
  const text =
    reason === 'error'
      ? 'مش قادر أقرا البيانات دلوقتي. جرّب تاني، وأنا مش هأديك رقم من عندي.'
      : reason === 'unsupported'
        ? 'الطلب ده لسه مش مربوط ببيانات DAMAN عندي. قولي الرقم اللي محتاجه بالظبط وأنا أوجهك للشاشة الصح.'
        : 'مفيش بيانات مسجلة للطلب ده في DAMAN، فمش هأقولك رقم من غير مصدر.';
  return { text, sourceLabel: sourceLabel(module), sourceModule: module, suggestions: [], usedFacts: [] };
}

/**
 * Composes the answer for a metric from its verified facts.
 * Every number in the output comes from `facts` — there is no arithmetic and no default value here.
 */
export function composeAnswer(input: ComposeAnswerInput): ComposedAnswer {
  const descriptor = getMetric(input.metric);
  if (!descriptor) return composeNoDataAnswer('unknown', 'unsupported');

  const primary = findFact(input.facts, descriptor.primaryFactKey);
  if (!primary) return composeNoDataAnswer(descriptor.module, 'empty');

  const usedFacts: CopilotBusinessFact[] = [primary];
  const rangeLabel = input.range ? `${input.range.label}${progressPhrase(input.range)}` : '';
  const entityLabel = input.entity?.label ?? '';
  const template = input.mode === 'DETAILED' ? descriptor.detailed : descriptor.quick;
  let text = fill(template, { value: primary.displayValue, range: rangeLabel, entity: entityLabel });

  // §18 — comparison sentence, built only from a verified previous value + a verified delta.
  const previous = findFact(input.facts, `${descriptor.primaryFactKey}.previous`);
  const delta = findFact(input.facts, `${descriptor.primaryFactKey}.delta`);
  if (previous && input.compareRange) {
    usedFacts.push(previous);
    text += ` ${input.compareRange.label} كانت ${previous.displayValue}.`;
    if (delta && typeof delta.rawValue === 'number') {
      usedFacts.push(delta);
      if (delta.rawValue > 0) text += ` يعني أعلى بحوالي ${delta.displayValue}.`;
      else if (delta.rawValue < 0) text += ` يعني أقل بحوالي ${delta.displayValue}.`;
      else text += ' يعني نفس المستوى تقريبًا.';
    }
  }

  // DETAILED may add any remaining verified facts as supporting context — still no invented values.
  if (input.mode === 'DETAILED') {
    const extras = input.facts.filter((f) => !usedFacts.some((u) => u.key === f.key)).slice(0, 2);
    for (const extra of extras) {
      usedFacts.push(extra);
      text += ` ${extra.displayValue}.`;
    }
  }

  const suggestions = descriptor.suggestions.slice(0, COPILOT_CONVERSATION_LIMITS.maxSuggestions);
  return {
    text: input.mode === 'VOICE_FRIENDLY' ? toVoiceFriendly(text) : text,
    sourceLabel: sourceLabel(descriptor.module),
    sourceModule: descriptor.module,
    suggestions,
    usedFacts,
  };
}

/**
 * §17 — "اختصر" / "وضح أكتر" reshape the LAST answer. When the same facts are still in hand the answer is
 * recomposed locally; no business read is repeated.
 */
export function recomposeInMode(previous: ComposeAnswerInput, mode: CopilotResponseMode): ComposedAnswer {
  return composeAnswer({ ...previous, mode });
}

/** §16 — "كمل" with nothing meaningful to continue must ask, not invent a new topic. */
export function composeNothingToContinue(): string {
  return 'أكمل في إيه بالظبط؟ قولي الموضوع وأنا أكمل من عنده.';
}

export function composeTopicSwitchAck(module: CopilotConversationModule, label: string): string {
  return module === 'unknown' ? 'تمام، قولي نتكلم في إيه.' : `تمام، خلينا في ${label}. تحب تعرف إيه؟`;
}

export function composeContextCleared(what: string): string {
  return `تمام، مسحت ${what} من السياق. الأسئلة الجاية مش هتترجع له.`;
}

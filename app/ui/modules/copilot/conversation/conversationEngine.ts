import { buildClarification, resolveClarificationAnswer, selectEntity } from './clarification';
import { classifyConversationAct } from './followUpResolver';
import { detectReference, resolveEntityReference } from './referenceResolver';
import { buildDateRange, previousComparableRange, resolveTimeExpression } from './timeExpressions';
import { detectMetric, getMetric, isRangeMetric, type CopilotMetricDescriptor } from './metricCatalog';
import { ENTITY_KIND_SEARCH_ORDER, findExplicitEntities, isEntityLookup, extractEntityQuery } from './entityMatching';
import { buildWriteRequest, composeWriteRequestReply, detectWriteRequestKind, isAffirmation } from './sensitiveActions';
import {
  composeAnswer,
  composeContextCleared,
  composeNothingToContinue,
  composeTopicSwitchAck,
  type ComposeAnswerInput,
  type ComposedAnswer,
} from './responseComposer';
import {
  COPILOT_ENTITY_LABEL,
  COPILOT_MODULE_LABEL,
  appendMessage,
  rememberReference,
  resetConversationState,
  type CopilotBusinessFact,
  type CopilotConversationInputMode,
  type CopilotConversationMessage,
  type CopilotConversationModule,
  type CopilotConversationState,
  type CopilotEntityKind,
  type CopilotEntityRef,
  type CopilotFactRequest,
  type CopilotScreenContext,
} from './conversationTypes';

// The Natural Conversation engine — deterministic, pure, and provider-free.
//
// A turn runs in two phases so an LLM can never sit between the user and DAMAN's numbers:
//   1. planTurn()  — pure: understand the turn, resolve context, and either answer locally or emit a
//                    CopilotFactRequest describing exactly which DAMAN read is needed.
//   2. applyFacts() — pure: compose the Egyptian-Arabic answer from the facts DAMAN returned.
// A provider (if any) only rewords the phase-2 output afterwards, behind the sanitizer (§20/§22).

export type CopilotEntityCandidatePool = Partial<Record<CopilotEntityKind, CopilotEntityRef[]>>;

export interface PlanTurnInput {
  state: CopilotConversationState;
  text: string;
  inputMode: CopilotConversationInputMode;
  screen: CopilotScreenContext | null;
  /** YYYY-MM-DD — supplied by the host so time resolution stays deterministic and testable */
  today: string;
  now: string;
  turnId: string;
  candidates?: CopilotEntityCandidatePool;
}

export type CopilotTurnOutcome =
  /** DAMAN must be read before an answer exists */
  | { kind: 'needs_facts'; factRequest: CopilotFactRequest; compose: Omit<ComposeAnswerInput, 'facts'> }
  /** answered from facts already in session memory — no new business read (§17) */
  | { kind: 'local_answer'; answer: ComposedAnswer }
  /** a conversational reply: acknowledgement, clarification question, or a gated write request */
  | { kind: 'reply'; text: string; clarification: boolean; writeRequested: boolean; suggestions: string[] };

export interface CopilotTurnPlan {
  state: CopilotConversationState;
  act: string;
  outcome: CopilotTurnOutcome;
}

function userMessage(input: PlanTurnInput): CopilotConversationMessage {
  return {
    id: `u-${input.turnId}`,
    role: 'user',
    text: input.text.trim(),
    createdAt: input.now,
    inputMode: input.inputMode,
  };
}

const reply = (
  state: CopilotConversationState,
  act: string,
  text: string,
  opts?: { clarification?: boolean; writeRequested?: boolean; suggestions?: string[] },
): CopilotTurnPlan => ({
  state,
  act,
  outcome: {
    kind: 'reply',
    text,
    clarification: opts?.clarification ?? false,
    writeRequested: opts?.writeRequested ?? false,
    suggestions: opts?.suggestions ?? [],
  },
});

/** §11 — the resolved module hint: the explicit conversation topic first, then the current screen. */
function moduleHint(state: CopilotConversationState, screen: CopilotScreenContext | null): CopilotConversationModule {
  if (state.activeModule !== 'unknown') return state.activeModule;
  return screen?.module ?? 'unknown';
}

function candidatesFor(pool: CopilotEntityCandidatePool | undefined, kind: CopilotEntityKind): CopilotEntityRef[] {
  return pool?.[kind] ?? [];
}

function composeFor(
  descriptor: CopilotMetricDescriptor,
  state: CopilotConversationState,
  request: CopilotFactRequest,
): Omit<ComposeAnswerInput, 'facts'> {
  return {
    metric: descriptor.metric,
    mode: state.responseMode,
    range: request.range ?? null,
    compareRange: request.compareRange ?? null,
    entity: request.entity ?? null,
  };
}

function needsFacts(
  state: CopilotConversationState,
  act: string,
  descriptor: CopilotMetricDescriptor,
  request: CopilotFactRequest,
): CopilotTurnPlan {
  // Remember the period we were on before this one, so a bare "قارنهم" can pair the two discussed periods.
  const rangeChanged = Boolean(request.range && state.activeDateRange && request.range.key !== state.activeDateRange.key);
  const next: CopilotConversationState = {
    ...state,
    activeModule: descriptor.module,
    activeDateRange: request.range ?? state.activeDateRange,
    previousDateRange: rangeChanged ? state.activeDateRange : state.previousDateRange,
    activeEntity: request.entity ?? state.activeEntity,
    comparisonTarget: request.compareRange ?? null,
    lastIntent: descriptor.metric,
    lastResolvedIntent: request,
    pendingClarification: null,
  };
  return { state: next, act, outcome: { kind: 'needs_facts', factRequest: request, compose: composeFor(descriptor, next, request) } };
}

/**
 * Resolves the entity for a metric that needs one, following the §11 priority order and refusing to guess
 * a sensitive identity. Returns either the entity, or an ambiguity that must become a clarification turn.
 */
function resolveMetricEntity(
  descriptor: CopilotMetricDescriptor,
  input: PlanTurnInput,
  state: CopilotConversationState,
):
  | { status: 'resolved'; entity: CopilotEntityRef }
  | { status: 'ambiguous'; options: CopilotEntityRef[] }
  | { status: 'missing' } {
  const kind = descriptor.entityKind ?? 'product';
  const pool = candidatesFor(input.candidates, kind);

  // 1 — explicit entity named in this message
  const explicit = findExplicitEntities(input.text, pool);
  if (explicit.length === 1) return { status: 'resolved', entity: explicit[0] };
  if (explicit.length > 1) {
    const ranked = selectEntity(explicit, extractEntityQuery(input.text), descriptor.sensitive);
    if (ranked.status === 'resolved') return { status: 'resolved', entity: ranked.entity };
    if (ranked.status === 'ambiguous') return { status: 'ambiguous', options: ranked.options };
    return { status: 'ambiguous', options: explicit };
  }

  // 3 — explicit conversation entity, 4 — current screen selection, 5 — recent reference
  if (state.activeEntity && state.activeEntity.kind === kind) return { status: 'resolved', entity: state.activeEntity };
  if (input.screen?.entity && input.screen.entity.kind === kind) return { status: 'resolved', entity: input.screen.entity };
  const recent = state.recentReferences.find((r) => r.kind === kind);
  if (recent) return { status: 'resolved', entity: recent };

  // 6 — ask
  return { status: 'missing' };
}

function askForEntity(
  state: CopilotConversationState,
  act: string,
  descriptor: CopilotMetricDescriptor,
  input: PlanTurnInput,
  options: CopilotEntityRef[],
  request: CopilotFactRequest,
): CopilotTurnPlan {
  const kind = descriptor.entityKind ?? 'product';
  const clarification = buildClarification({
    id: `clar-${input.turnId}`,
    entityKind: kind,
    sensitive: descriptor.sensitive,
    options,
    resumeFactRequest: request,
    resumeUserText: input.text,
  });
  const next: CopilotConversationState = { ...state, activeModule: descriptor.module, pendingClarification: clarification };
  return reply(next, act, clarification.question, { clarification: true });
}

/** Builds the fact request for a freshly detected metric, or the clarification/ack that must precede it. */
function planMetricRequest(
  descriptor: CopilotMetricDescriptor,
  input: PlanTurnInput,
  state: CopilotConversationState,
  act: string,
): CopilotTurnPlan {
  const explicitRange = resolveTimeExpression(input.text, input.today);
  const range = descriptor.needsRange
    ? explicitRange ?? state.activeDateRange ?? buildDateRange('today', input.today)
    : null;

  let entity: CopilotEntityRef | null = null;
  if (descriptor.needsEntity) {
    const resolution = resolveMetricEntity(descriptor, input, state);
    if (resolution.status === 'ambiguous') {
      return askForEntity(state, act, descriptor, input, resolution.options, {
        module: descriptor.module,
        metric: descriptor.metric,
        range,
        entity: null,
      });
    }
    if (resolution.status === 'missing') {
      return askForEntity(state, act, descriptor, input, candidatesFor(input.candidates, descriptor.entityKind ?? 'product').slice(0, 4), {
        module: descriptor.module,
        metric: descriptor.metric,
        range,
        entity: null,
      });
    }
    entity = resolution.entity;
  }

  const request: CopilotFactRequest = { module: descriptor.module, metric: descriptor.metric, range, entity, compareRange: null };
  const withEntity = entity ? rememberReference(state, entity) : state;
  return needsFacts(withEntity, act, descriptor, request);
}

/**
 * Phase 1 — pure understanding of one user turn. It NEVER reads DAMAN and NEVER calls a provider.
 */
export function planTurn(input: PlanTurnInput): CopilotTurnPlan {
  const text = input.text.trim();
  if (!text) return reply(input.state, 'empty', 'اكتب أو قول سؤالك وأنا معاك.');

  const withUser = appendMessage({ ...input.state, turn: input.state.turn + 1 }, userMessage(input));
  const act = classifyConversationAct({
    text,
    today: input.today,
    hasPendingClarification: Boolean(input.state.pendingClarification),
  });

  // §28/§29 — a sensitive change (or agreement to one) OUTRANKS every ordinary reading of the turn, so
  // "رجع الفاتورة دي" is a gated write request rather than an entity reference. Clarification answers,
  // starting a new conversation and explicit context clearing are handled first because they are the
  // user's own control acts over the conversation, not requests against DAMAN.
  const controlAct = act.kind === 'clarification_answer' || act.kind === 'new_conversation' || act.kind === 'context_clear';
  if (!controlAct) {
    const writeKind = detectWriteRequestKind(text);
    if (writeKind) {
      const request = buildWriteRequest(writeKind);
      return reply({ ...withUser, pendingWriteRequest: request }, `write_request:${writeKind}`, composeWriteRequestReply(request, false), {
        writeRequested: true,
      });
    }
    if (withUser.pendingWriteRequest && isAffirmation(text)) {
      return reply(withUser, `write_request_affirmed:${withUser.pendingWriteRequest.kind}`, composeWriteRequestReply(withUser.pendingWriteRequest, true), {
        writeRequested: true,
      });
    }
  }

  switch (act.kind) {
    case 'clarification_answer': {
      const pending = withUser.pendingClarification;
      if (!pending) return reply(withUser, 'clarification_answer', 'تمام، كمل معايا.');
      const outcome = resolveClarificationAnswer(pending, text);
      if (outcome.status === 'abandoned') {
        return reply({ ...withUser, pendingClarification: null }, 'clarification_abandoned', 'تمام، سيبنا الموضوع ده. تحب نتكلم في إيه؟');
      }
      if (outcome.status === 'still_ambiguous') {
        return reply({ ...withUser, pendingClarification: outcome.pending }, 'clarification_repeat', outcome.pending.question, { clarification: true });
      }
      const resolved = rememberReference(
        { ...withUser, pendingClarification: null, activeEntity: outcome.entity },
        outcome.entity,
      );
      const resume = outcome.resumeFactRequest;
      const descriptor = resume ? getMetric(resume.metric) : null;
      if (!resume || !descriptor) {
        return reply(resolved, 'clarification_resolved', `تمام، خدت ${outcome.entity.label}. تحب تعرف عنه إيه؟`);
      }
      return needsFacts(resolved, 'clarification_resolved', descriptor, { ...resume, entity: outcome.entity });
    }

    case 'new_conversation': {
      const fresh = resetConversationState(withUser, `${withUser.sessionId}-${input.turnId}`);
      return reply(fresh, 'new_conversation', 'تمام، بدأنا محادثة جديدة. اسألني اللي انت عايزه.');
    }

    case 'context_clear': {
      if (act.target === 'all') {
        const cleared = {
          ...withUser,
          activeEntity: null,
          activeDateRange: null,
          previousDateRange: null,
          comparisonTarget: null,
          activeModule: 'unknown' as CopilotConversationModule,
          recentReferences: [],
          lastResolvedIntent: null,
          lastReadResult: null,
          pendingClarification: null,
        };
        return reply(cleared, 'context_clear', composeContextCleared('السياق كله'));
      }
      if (act.target === 'period') {
        return reply({ ...withUser, activeDateRange: null, previousDateRange: null, comparisonTarget: null }, 'context_clear', composeContextCleared('الفترة'));
      }
      if (act.target === 'module') {
        return reply({ ...withUser, activeModule: 'unknown', lastResolvedIntent: null, lastReadResult: null }, 'context_clear', composeContextCleared('القسم'));
      }
      const kind = withUser.activeEntity?.kind ?? null;
      const cleared = {
        ...withUser,
        activeEntity: null,
        recentReferences: kind ? withUser.recentReferences.filter((r) => r.kind !== kind) : withUser.recentReferences,
      };
      return reply(cleared, 'context_clear', composeContextCleared(kind ? COPILOT_ENTITY_LABEL[kind] : 'العنصر المحدد'));
    }

    case 'mode_change': {
      const next = { ...withUser, responseMode: act.mode };
      if (next.lastResolvedIntent && next.lastReadResult) {
        const descriptor = getMetric(next.lastResolvedIntent.metric);
        if (descriptor) {
          const answer = composeAnswer({
            metric: descriptor.metric,
            facts: next.lastReadResult,
            mode: act.mode,
            range: next.lastResolvedIntent.range ?? null,
            compareRange: next.lastResolvedIntent.compareRange ?? null,
            entity: next.lastResolvedIntent.entity ?? null,
          });
          return { state: next, act: 'mode_change', outcome: { kind: 'local_answer', answer } };
        }
      }
      const label = act.mode === 'QUICK' ? 'مختصرة' : act.mode === 'DETAILED' ? 'مفصّلة' : 'مناسبة للقراءة الصوتية';
      return reply(next, 'mode_change', `تمام، هخلي الردود ${label}. اسألني وأنا أرد بالشكل ده.`);
    }

    case 'continue': {
      // §16 — "كمل" continues the CURRENT topic from the facts already in hand; it is not a new prompt.
      if (withUser.lastResolvedIntent && withUser.lastReadResult) {
        const descriptor = getMetric(withUser.lastResolvedIntent.metric);
        if (descriptor) {
          const answer = composeAnswer({
            metric: descriptor.metric,
            facts: withUser.lastReadResult,
            mode: 'DETAILED',
            range: withUser.lastResolvedIntent.range ?? null,
            compareRange: withUser.lastResolvedIntent.compareRange ?? null,
            entity: withUser.lastResolvedIntent.entity ?? null,
          });
          return { state: { ...withUser, responseMode: 'DETAILED' }, act: 'continue', outcome: { kind: 'local_answer', answer } };
        }
      }
      return reply(withUser, 'continue', composeNothingToContinue());
    }

    case 'comparison': {
      const last = withUser.lastResolvedIntent;
      const descriptor = last ? getMetric(last.metric) : null;
      if (!last || !descriptor || !isRangeMetric(last.metric)) {
        return reply(withUser, 'comparison', 'أقارن إيه بإيه بالظبط؟ قولي الرقم والفترة وأنا أقارنهم.');
      }
      const current = last.range ?? withUser.activeDateRange;
      if (!current) return reply(withUser, 'comparison', 'أقارن أي فترة بالظبط؟');

      // "قارنهم" = compare the two periods we actually discussed. With an explicit operand the user wins;
      // otherwise pair the current period with the previous one, most recent first ("النهارده مقابل امبارح"),
      // and only fall back to the calendar-previous period when there is nothing to pair with.
      if (act.explicitTarget) {
        return needsFacts(withUser, 'comparison', descriptor, { ...last, range: current, compareRange: act.explicitTarget });
      }
      const discussed = withUser.previousDateRange;
      if (discussed && discussed.key !== current.key) {
        const [base, target] = discussed.from > current.from ? [discussed, current] : [current, discussed];
        return needsFacts(withUser, 'comparison', descriptor, { ...last, range: base, compareRange: target });
      }
      const target = withUser.comparisonTarget ?? previousComparableRange(current, input.today);
      if (!target) return reply(withUser, 'comparison', 'أقارن بأي فترة؟ قولي الفترة التانية.');
      return needsFacts(withUser, 'comparison', descriptor, { ...last, range: current, compareRange: target });
    }

    case 'topic_switch': {
      const changed = act.module !== withUser.activeModule;
      const switched: CopilotConversationState = changed
        ? {
            ...withUser,
            activeModule: act.module,
            comparisonTarget: null,
            lastResolvedIntent: null,
            lastReadResult: null,
            lastIntent: null,
            activeEntity: null,
          }
        : { ...withUser, activeModule: act.module };

      // "نرجع للعميل اللي فات" is a switch AND a reference — honour both.
      const reference = detectReference(text);
      if (reference && reference.kind === 'entity') {
        const resolution = resolveEntityReference(reference, withUser, input.screen);
        if (resolution.status === 'resolved') {
          const restored = rememberReference({ ...switched, activeEntity: resolution.entity }, resolution.entity);
          return reply(restored, 'topic_switch', `تمام، رجعنا لـ${resolution.entity.label}. تحب تعرف عنه إيه؟`);
        }
      }
      // A switch may also carry the new question ("خلينا في الصيانة، إيه اللي متأخر؟").
      const metric = detectMetric(text, act.module);
      if (metric && metric.module === act.module) return planMetricRequest(metric, input, switched, 'topic_switch');
      return reply(switched, 'topic_switch', composeTopicSwitchAck(act.module, COPILOT_MODULE_LABEL[act.module]));
    }

    case 'time_shift': {
      const last = withUser.lastResolvedIntent;
      const descriptor = last ? getMetric(last.metric) : null;
      if (!last || !descriptor || !isRangeMetric(last.metric)) {
        return reply({ ...withUser, activeDateRange: act.range }, 'time_shift', `خدت ${act.range.label}. تحب تعرف إيه عن الفترة دي؟`);
      }
      return needsFacts(withUser, 'time_shift', descriptor, { ...last, range: act.range, compareRange: null });
    }

    case 'reference': {
      const resolution = resolveEntityReference(act.reference, withUser, input.screen);
      if (resolution.status === 'unresolved') {
        const kind = act.reference.kind === 'entity' ? act.reference.entityKind : null;
        const fallbackKind: CopilotEntityKind = kind ?? 'customer';
        const clarification = buildClarification({
          id: `clar-${input.turnId}`,
          entityKind: fallbackKind,
          sensitive: true,
          options: candidatesFor(input.candidates, fallbackKind).slice(0, 4),
          resumeFactRequest: null,
          resumeUserText: text,
        });
        return reply({ ...withUser, pendingClarification: clarification }, 'reference_unresolved', clarification.question, { clarification: true });
      }
      const resolved = rememberReference({ ...withUser, activeEntity: resolution.entity }, resolution.entity);
      const metric = detectMetric(text, moduleHint(resolved, input.screen));
      if (metric) return planMetricRequest(metric, input, resolved, 'reference');
      return reply(resolved, 'reference', `تمام، خدت ${resolution.entity.label}. تحب تعرف عنه إيه؟`);
    }

    default:
      break;
  }

  // ---- fresh request ----

  const hint = moduleHint(withUser, input.screen);
  const metric = detectMetric(text, hint);
  if (metric) return planMetricRequest(metric, input, withUser, 'request');

  // "هات أحمد" — an entity lookup with no metric yet. Ambiguity here is asked about, never guessed (§7).
  if (isEntityLookup(text)) {
    for (const kind of ENTITY_KIND_SEARCH_ORDER) {
      const pool = candidatesFor(input.candidates, kind);
      if (pool.length === 0) continue;
      const matches = findExplicitEntities(text, pool);
      if (matches.length === 0) continue;
      if (matches.length === 1) {
        const picked = rememberReference({ ...withUser, activeEntity: matches[0] }, matches[0]);
        return reply(picked, 'entity_lookup', `تمام، خدت ${matches[0].label}. تحب تعرف عنه إيه؟`);
      }
      const clarification = buildClarification({
        id: `clar-${input.turnId}`,
        entityKind: kind,
        sensitive: true,
        options: matches,
        resumeFactRequest: null,
        resumeUserText: text,
      });
      return reply({ ...withUser, pendingClarification: clarification }, 'entity_lookup_ambiguous', clarification.question, { clarification: true });
    }
    return reply(withUser, 'entity_lookup_not_found', 'مش لاقي حد بالاسم ده. اكتبلي الاسم كامل أو جزء منه.');
  }

  return reply(
    withUser,
    'unsupported',
    'مش متأكد قصدك إيه بالظبط. تقدر تسألني عن المبيعات، المخزون، العملاء، الصيانة أو الخزنة.',
  );
}

export interface ApplyFactsInput {
  state: CopilotConversationState;
  compose: Omit<ComposeAnswerInput, 'facts'>;
  facts: CopilotBusinessFact[];
}

/**
 * Phase 2 — pure composition from the facts DAMAN returned. The facts are also stored in session memory so
 * "اختصر" / "وضح أكتر" / "كمل" can reshape the SAME verified values without a second read (§17).
 */
export function applyFacts(input: ApplyFactsInput): { state: CopilotConversationState; answer: ComposedAnswer } {
  const answer = composeAnswer({ ...input.compose, facts: input.facts });
  const state: CopilotConversationState = { ...input.state, lastReadResult: input.facts };
  return { state, answer };
}

/** Appends the assistant's turn to bounded session memory. */
export function commitAssistantMessage(
  state: CopilotConversationState,
  message: CopilotConversationMessage,
): CopilotConversationState {
  return appendMessage(state, message);
}

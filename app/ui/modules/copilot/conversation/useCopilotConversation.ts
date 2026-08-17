import { useCallback, useMemo, useRef, useState } from 'react';
import { sanitizeProviderText } from './businessFacts';
import { applyFacts, commitAssistantMessage, planTurn, type CopilotEntityCandidatePool } from './conversationEngine';
import { buildProviderRequest, naturalizeAnswer, type CopilotConversationProviderPort } from './conversationProvider';
import { CopilotConversationAuditTrail, type CopilotConversationAuditRecord } from './conversationAudit';
import { composeNoDataAnswer } from './responseComposer';
import { EMPTY_FACT_SOURCE, type CopilotFactSourcePort } from './damanFactSource';
import {
  COPILOT_MODULE_LABEL,
  createConversationState,
  resetConversationState,
  type CopilotConversationInputMode,
  type CopilotConversationMessage,
  type CopilotConversationState,
  type CopilotEntityKind,
  type CopilotResponseMode,
  type CopilotScreenContext,
} from './conversationTypes';

// The React binding for the Natural Conversation engine.
//
// It owns exactly three things the pure engine cannot: the async DAMAN read, the optional provider call
// (streaming + cancellation), and the audit trail. Everything else is delegated, so typed text and a voice
// final transcript go through one identical path (§42) — `submit(text, 'text' | 'voice')`.

const CANDIDATE_KINDS: CopilotEntityKind[] = ['customer', 'product', 'repair'];
const MAX_CANDIDATES_PER_KIND = 400;

/** Acts that mean "I could not resolve an entity" — the trigger to lazily load candidates and re-plan. */
const NEEDS_CANDIDATES_ACTS = new Set([
  'entity_lookup_not_found',
  'entity_lookup_ambiguous',
  'reference_unresolved',
]);

export interface UseCopilotConversationOptions {
  screen?: CopilotScreenContext | null;
  factSource?: CopilotFactSourcePort;
  provider?: CopilotConversationProviderPort | null;
  auditSink?: (record: CopilotConversationAuditRecord) => void;
  userId?: string | null;
  /** injectable clock so the hook stays deterministic under test */
  nowIso?: () => string;
  sessionId?: string;
}

export interface CopilotConversationChip {
  id: string;
  label: string;
  kind: 'module' | 'entity' | 'period';
}

export function useCopilotConversation(options: UseCopilotConversationOptions = {}) {
  const factSource = options.factSource ?? EMPTY_FACT_SOURCE;
  const provider = options.provider ?? null;
  const nowIso = options.nowIso ?? (() => new Date().toISOString());

  const [state, setState] = useState<CopilotConversationState>(() => createConversationState(options.sessionId ?? 'copilot-conversation'));
  const [streamingText, setStreamingText] = useState('');
  const [busy, setBusy] = useState(false);

  const turnRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const candidatesRef = useRef<CopilotEntityCandidatePool | null>(null);
  const auditRef = useRef(new CopilotConversationAuditTrail(options.auditSink));
  // Mirrors `state` so a turn always plans from the latest committed state, even when two submits land
  // back-to-back (the earlier one is aborted, but its user message must not be lost).
  const stateRef = useRef(state);

  const commitState = useCallback((next: CopilotConversationState) => {
    stateRef.current = next;
    setState(next);
  }, []);

  const cancelActive = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setStreamingText('');
    setBusy(false);
  }, []);

  const loadCandidates = useCallback(async (): Promise<CopilotEntityCandidatePool> => {
    if (candidatesRef.current) return candidatesRef.current;
    const pool: CopilotEntityCandidatePool = {};
    for (const kind of CANDIDATE_KINDS) {
      try {
        pool[kind] = (await factSource.loadCandidates(kind)).slice(0, MAX_CANDIDATES_PER_KIND);
      } catch {
        pool[kind] = [];
      }
    }
    candidatesRef.current = pool;
    return pool;
  }, [factSource]);

  const submit = useCallback(
    async (rawText: string, inputMode: CopilotConversationInputMode = 'text'): Promise<void> => {
      const text = rawText.trim();
      if (!text) return;

      // §25 — a new user request always wins; the previous generation is cancelled and its result dropped.
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      const token = ++turnRef.current;
      const isStale = () => token !== turnRef.current;

      setStreamingText('');
      setBusy(true);

      const now = nowIso();
      const today = now.slice(0, 10);
      const baseState = stateRef.current;

      let plan = planTurn({
        state: baseState,
        text,
        inputMode,
        screen: options.screen ?? null,
        today,
        now,
        turnId: String(token),
        candidates: candidatesRef.current ?? undefined,
      });

      // Lazily load entity candidates only when a turn actually needs identity resolution, then re-plan
      // from the ORIGINAL state so the outcome is exactly what a warm cache would have produced.
      const clarificationWithoutOptions =
        plan.outcome.kind === 'reply' && plan.outcome.clarification && (plan.state.pendingClarification?.options.length ?? 0) === 0;
      if (!candidatesRef.current && (NEEDS_CANDIDATES_ACTS.has(plan.act) || clarificationWithoutOptions)) {
        const pool = await loadCandidates();
        if (isStale()) return;
        plan = planTurn({
          state: baseState,
          text,
          inputMode,
          screen: options.screen ?? null,
          today,
          now,
          turnId: String(token),
          candidates: pool,
        });
      }

      const auditBase = {
        sessionId: plan.state.sessionId,
        userId: options.userId ?? null,
        timestamp: now,
        turn: plan.state.turn,
        inputMode,
        resolvedIntent: plan.act,
        module: plan.state.activeModule,
        entityKind: plan.state.activeEntity?.kind ?? null,
        entityId: plan.state.activeEntity?.id ?? null,
        dateRangeKey: plan.state.activeDateRange?.key ?? null,
        responseMode: plan.state.responseMode,
      };

      // ---- conversational reply (ack / clarification / gated write request) ----
      if (plan.outcome.kind === 'reply') {
        const outcome = plan.outcome;
        const message: CopilotConversationMessage = {
          id: `a-${token}`,
          role: 'assistant',
          text: outcome.text,
          createdAt: now,
          inputMode,
          mode: plan.state.responseMode,
          suggestions: outcome.suggestions,
          clarification: outcome.clarification,
          writeRequest: outcome.writeRequested ? plan.state.pendingWriteRequest : null,
          providerId: null,
          providerFallback: false,
        };
        auditRef.current.record({
          ...auditBase,
          clarificationRequested: outcome.clarification,
          clarificationResolved: plan.act === 'clarification_resolved',
          accessType: outcome.writeRequested ? 'write_request' : 'conversational',
          approvalRequired: outcome.writeRequested,
          providerUsed: null,
          providerFallback: false,
          providerFallbackReason: null,
          factCount: 0,
        });
        if (isStale()) return;
        commitState(commitAssistantMessage(plan.state, message));
        setBusy(false);
        return;
      }

      // ---- answered from facts already in memory (§17) ----
      if (plan.outcome.kind === 'local_answer') {
        const answer = plan.outcome.answer;
        const message: CopilotConversationMessage = {
          id: `a-${token}`,
          role: 'assistant',
          text: answer.text,
          createdAt: now,
          inputMode,
          mode: plan.state.responseMode,
          facts: answer.usedFacts,
          sourceModule: answer.sourceModule,
          sourceLabel: answer.sourceLabel,
          suggestions: answer.suggestions,
          providerId: null,
          providerFallback: false,
        };
        auditRef.current.record({
          ...auditBase,
          clarificationRequested: false,
          clarificationResolved: false,
          accessType: 'read_only',
          approvalRequired: false,
          providerUsed: null,
          providerFallback: false,
          providerFallbackReason: null,
          factCount: answer.usedFacts.length,
        });
        if (isStale()) return;
        commitState(commitAssistantMessage(plan.state, message));
        setBusy(false);
        return;
      }

      // ---- a DAMAN read is required ----
      const { factRequest, compose } = plan.outcome;
      let fetched: Awaited<ReturnType<CopilotFactSourcePort['fetchFacts']>>;
      try {
        fetched = await factSource.fetchFacts(factRequest, now);
      } catch {
        fetched = { status: 'error' };
      }
      if (isStale()) return;

      const applied =
        fetched.status === 'ready'
          ? applyFacts({ state: plan.state, compose, facts: fetched.facts })
          : {
              state: { ...plan.state, lastReadResult: null },
              answer: composeNoDataAnswer(factRequest.module, fetched.status),
            };

      const facts = fetched.status === 'ready' ? fetched.facts : [];

      // §22/§24 — the provider only rewords the verified answer, progressively when it can stream.
      const request = buildProviderRequest({
        state: applied.state,
        deterministicAnswer: applied.answer.text,
        facts,
        mode: applied.state.responseMode,
        signal: controller.signal,
      });

      let streamPoisoned = false;
      let accumulated = '';
      const naturalized = await naturalizeAnswer({
        provider,
        request,
        facts,
        userText: text,
        ranges: [factRequest.range, factRequest.compareRange],
        onChunk: (chunk) => {
          if (isStale() || streamPoisoned) return;
          accumulated += chunk;
          // Sanitize the accumulation on every chunk so an invented number is never rendered, not even
          // for a frame. On the first violation the stream is frozen and the safe answer is shown.
          const check = sanitizeProviderText(accumulated, { facts, userText: text, ranges: [factRequest.range, factRequest.compareRange] });
          if (check.ok) setStreamingText(check.text);
          else {
            streamPoisoned = true;
            setStreamingText(applied.answer.text);
          }
        },
      });
      if (isStale()) return;

      const message: CopilotConversationMessage = {
        id: `a-${token}`,
        role: 'assistant',
        text: naturalized.text,
        createdAt: now,
        inputMode,
        mode: applied.state.responseMode,
        facts: applied.answer.usedFacts,
        sourceModule: applied.answer.sourceModule,
        sourceLabel: applied.answer.sourceLabel,
        suggestions: applied.answer.suggestions,
        providerId: naturalized.providerId,
        providerFallback: naturalized.fallback,
      };
      auditRef.current.record({
        ...auditBase,
        module: factRequest.module,
        entityKind: factRequest.entity?.kind ?? null,
        entityId: factRequest.entity?.id ?? null,
        dateRangeKey: factRequest.range?.key ?? null,
        clarificationRequested: false,
        clarificationResolved: plan.act === 'clarification_resolved',
        accessType: 'read_only',
        approvalRequired: false,
        providerUsed: naturalized.providerId,
        providerFallback: naturalized.fallback,
        providerFallbackReason: naturalized.fallbackReason,
        factCount: applied.answer.usedFacts.length,
      });

      setStreamingText('');
      commitState(commitAssistantMessage(applied.state, message));
      setBusy(false);
      abortRef.current = null;
    },
    [commitState, factSource, loadCandidates, nowIso, options.screen, options.userId, provider],
  );

  /** §31 — clears conversational memory only. No DAMAN business data is touched. */
  const newConversation = useCallback(() => {
    turnRef.current += 1;
    cancelActive();
    commitState(resetConversationState(stateRef.current, `${stateRef.current.sessionId}-new`));
  }, [cancelActive, commitState]);

  /** §12/§32 — removing a chip removes that context from subsequent resolution. */
  const removeChip = useCallback((kind: CopilotConversationChip['kind']) => {
    const prev = stateRef.current;
    if (kind === 'entity') commitState({ ...prev, activeEntity: null });
    else if (kind === 'period') commitState({ ...prev, activeDateRange: null, previousDateRange: null, comparisonTarget: null });
    else commitState({ ...prev, activeModule: 'unknown', lastResolvedIntent: null, lastReadResult: null, lastIntent: null });
  }, [commitState]);

  const setResponseMode = useCallback((mode: CopilotResponseMode) => {
    commitState({ ...stateRef.current, responseMode: mode });
  }, [commitState]);

  const chips = useMemo<CopilotConversationChip[]>(() => {
    const list: CopilotConversationChip[] = [];
    if (state.activeModule !== 'unknown') list.push({ id: 'module', kind: 'module', label: `القسم: ${COPILOT_MODULE_LABEL[state.activeModule]}` });
    if (state.activeEntity) list.push({ id: 'entity', kind: 'entity', label: `${state.activeEntity.kind === 'customer' ? 'العميل' : state.activeEntity.kind === 'product' ? 'المنتج' : 'العنصر'}: ${state.activeEntity.label}` });
    if (state.activeDateRange) list.push({ id: 'period', kind: 'period', label: `الفترة: ${state.activeDateRange.label}` });
    return list;
  }, [state.activeModule, state.activeEntity, state.activeDateRange]);

  return {
    state,
    messages: state.messages,
    chips,
    busy,
    streamingText,
    pendingClarification: state.pendingClarification,
    responseMode: state.responseMode,
    submit,
    stop: cancelActive,
    newConversation,
    removeChip,
    setResponseMode,
    auditRecords: () => auditRef.current.list(),
  };
}

// DAMAN Copilot — Natural Conversation. Public entry for the multi-turn conversational layer.
//
// One conversational brain: typed text and the voice runtime's FINAL transcript both enter through
// `useCopilotConversation().submit(text, inputMode)` (§42). Business truth stays in DAMAN reads (§20) and
// sensitive writes stay behind the existing permission + approval flow (§28).

export {
  COPILOT_CONVERSATION_LIMITS,
  COPILOT_ENTITY_LABEL,
  COPILOT_MODULE_LABEL,
  COPILOT_SENSITIVE_METRICS,
  appendMessage,
  createConversationState,
  isSensitiveMetric,
  rememberReference,
  resetConversationState,
  type CopilotBusinessFact,
  type CopilotConversationInputMode,
  type CopilotConversationMessage,
  type CopilotConversationModule,
  type CopilotConversationState,
  type CopilotDateRange,
  type CopilotEntityKind,
  type CopilotEntityRef,
  type CopilotFactRequest,
  type CopilotPendingClarification,
  type CopilotResponseMode,
  type CopilotScreenContext,
  type CopilotWriteRequest,
  type CopilotWriteRequestKind,
} from './conversationTypes';

export {
  COPILOT_SUPPORTED_TIME_KEYS,
  buildDateRange,
  matchTimeExpression,
  previousComparableRange,
  resolveTimeExpression,
} from './timeExpressions';

export {
  detectContextClear,
  detectReference,
  resolveEntityReference,
  type CopilotDetectedReference,
  type CopilotReferenceResolution,
} from './referenceResolver';

export {
  classifyConversationAct,
  detectCauseQuestion,
  detectComparison,
  detectContinue,
  detectModule,
  detectRanking,
  detectResponseModeChange,
  detectTopicSwitch,
  type CopilotConversationAct,
} from './followUpResolver';

export {
  COPILOT_METRICS,
  detectMetric,
  getMetric,
  isRangeMetric,
  type CopilotMetricDescriptor,
} from './metricCatalog';

export {
  buildClarification,
  composeClarificationQuestion,
  matchEntityCandidates,
  resolveClarificationAnswer,
  selectEntity,
  type CopilotClarificationOutcome,
  type CopilotEntitySelection,
} from './clarification';

export {
  ENTITY_KIND_SEARCH_ORDER,
  extractEntityQuery,
  findExplicitEntities,
  isEntityLookup,
} from './entityMatching';

export {
  buildWriteRequest,
  composeWriteRequestReply,
  detectWriteRequestKind,
  isAffirmation,
} from './sensitiveActions';

export {
  buildDeltaFact,
  buildFact,
  extractNumericTokens,
  findFact,
  formatAmount,
  formatCount,
  formatPercent,
  groupDigits,
  sanitizeProviderText,
  sourceLabel,
  toLatinDigits,
  type SanitizeResult,
} from './businessFacts';

export {
  composeAnswer,
  composeContextCleared,
  composeNoDataAnswer,
  composeNothingToContinue,
  composeTopicSwitchAck,
  recomposeInMode,
  type ComposeAnswerInput,
  type ComposedAnswer,
} from './responseComposer';

export {
  COPILOT_CONVERSATION_SYSTEM_PROMPT,
  NULL_CONVERSATION_PROVIDER,
  buildProviderRequest,
  naturalizeAnswer,
  type CopilotConversationProviderPort,
  type CopilotProviderRequest,
  type CopilotProviderResult,
  type NaturalizeOutcome,
} from './conversationProvider';

export {
  CopilotConversationAuditTrail,
  buildConversationAuditRecord,
  type CopilotConversationAuditRecord,
} from './conversationAudit';

export {
  applyFacts,
  commitAssistantMessage,
  planTurn,
  type CopilotEntityCandidatePool,
  type CopilotTurnOutcome,
  type CopilotTurnPlan,
  type PlanTurnInput,
} from './conversationEngine';

export {
  COPILOT_UNSUPPORTED_METRICS,
  EMPTY_FACT_SOURCE,
  createDamanFactSource,
  type CopilotFactFetchResult,
  type CopilotFactSourcePort,
} from './damanFactSource';

export { useCopilotConversation, type CopilotConversationChip, type UseCopilotConversationOptions } from './useCopilotConversation';
export { CopilotConversationPanel, type CopilotConversationController } from './CopilotConversationPanel';
export { toConversationScreenContext } from './screenContext';

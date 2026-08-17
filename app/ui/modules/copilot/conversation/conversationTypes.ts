// DAMAN Copilot — Natural Conversation boundary (types + bounds + ports).
//
// This layer turns the Copilot into a multi-turn assistant WITHOUT becoming a second Copilot brain: it
// reuses the existing intent stub, the existing read-only data contracts, the existing screen context and
// the existing approval/permission surface. Its job is memory + resolution + wording — never truth and
// never authorization.
//
// Two hard invariants encoded here:
//  1. Business values only ever travel inside CopilotBusinessFact (produced by DAMAN read paths). The
//     wording layer may reorganize facts; it may never manufacture one.
//  2. A conversational reply is NOT authorization. CopilotWriteRequest pins `authorizedByConversation` to
//     the literal `false` at the type level, so no code path can widen it.

export type CopilotConversationModule =
  | 'sales'
  | 'inventory'
  | 'products'
  | 'customers'
  | 'repairs'
  | 'suppliers'
  | 'finance'
  | 'employees'
  | 'compatibility'
  | 'pos'
  | 'unknown';

export type CopilotResponseMode = 'QUICK' | 'DETAILED' | 'VOICE_FRIENDLY';
export type CopilotConversationInputMode = 'text' | 'voice';

/** An explicit, already-resolved date range. Business reads NEVER receive a free-form time phrase. */
export interface CopilotDateRange {
  key: string;
  label: string;
  /** inclusive YYYY-MM-DD */
  from: string;
  /** inclusive YYYY-MM-DD */
  to: string;
}

export type CopilotEntityKind =
  | 'customer'
  | 'product'
  | 'employee'
  | 'repair'
  | 'invoice'
  | 'supplier'
  | 'device';

export interface CopilotEntityRef {
  kind: CopilotEntityKind;
  id: string;
  label: string;
}

/**
 * §21 business fact envelope. Every number the user sees must come from one of these. `rawValue` is what
 * DAMAN returned; `displayValue` is the formatted string; `sourceModule`/`sourceEntityId`/`queriedAt`
 * make the answer traceable back to a DAMAN read.
 */
export interface CopilotBusinessFact {
  key: string;
  rawValue: number | string | null;
  displayValue: string;
  sourceModule: CopilotConversationModule;
  sourceEntityId?: string | null;
  queriedAt: string;
}

/** What the conversation asks DAMAN for. The host fulfils it through the EXISTING read-only data paths. */
export interface CopilotFactRequest {
  module: CopilotConversationModule;
  metric: string;
  range?: CopilotDateRange | null;
  compareRange?: CopilotDateRange | null;
  entity?: CopilotEntityRef | null;
}

/** §8 — identity for these metrics is never guessed; ambiguity forces a clarification turn. */
export const COPILOT_SENSITIVE_METRICS: readonly string[] = [
  'customer_balance',
  'supplier_balance',
  'invoice',
  'refund',
  'payroll',
  'cashbox',
  'stock_adjustment',
  'employee_financial',
];

export function isSensitiveMetric(metric: string): boolean {
  return COPILOT_SENSITIVE_METRICS.includes(metric);
}

export interface CopilotPendingClarification {
  id: string;
  question: string;
  entityKind: CopilotEntityKind;
  sensitive: boolean;
  options: CopilotEntityRef[];
  /** the request to resume once the user disambiguates */
  resumeFactRequest: CopilotFactRequest | null;
  resumeUserText: string;
}

export type CopilotWriteRequestKind =
  | 'discount'
  | 'return'
  | 'price_change'
  | 'cashbox_close'
  | 'inventory_adjustment'
  | 'payroll_approval'
  | 'deletion';

/**
 * §28/§29 — a sensitive request detected in conversation. It is a REQUEST, never an execution and never a
 * grant: `authorizedByConversation` is the literal `false`, so "آه نفذ" cannot widen it anywhere.
 */
export interface CopilotWriteRequest {
  kind: CopilotWriteRequestKind;
  label: string;
  requiresApproval: true;
  requiresPermission: true;
  authorizedByConversation: false;
  approvalChannel: 'daman_existing_approval_flow';
  note: string;
}

export interface CopilotConversationMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  createdAt: string;
  inputMode: CopilotConversationInputMode;
  mode?: CopilotResponseMode;
  facts?: CopilotBusinessFact[];
  sourceModule?: CopilotConversationModule;
  sourceLabel?: string;
  suggestions?: string[];
  clarification?: boolean;
  writeRequest?: CopilotWriteRequest | null;
  providerId?: string | null;
  providerFallback?: boolean;
}

/** §2 — compact, bounded session state. No raw DB rows, no hidden reasoning, no unlimited history. */
export interface CopilotConversationState {
  sessionId: string;
  messages: CopilotConversationMessage[];
  activeModule: CopilotConversationModule;
  activeEntity: CopilotEntityRef | null;
  activeDateRange: CopilotDateRange | null;
  /**
   * The period discussed BEFORE the current one. It is what makes a bare "قارنهم" mean "compare the two
   * periods we just talked about" (§5: النهارده → وأمس؟ → قارنهم) rather than an invented pairing.
   */
  previousDateRange: CopilotDateRange | null;
  comparisonTarget: CopilotDateRange | null;
  lastIntent: string | null;
  lastResolvedIntent: CopilotFactRequest | null;
  lastReadResult: CopilotBusinessFact[] | null;
  pendingClarification: CopilotPendingClarification | null;
  /**
   * §29 — a sensitive request the user raised in conversation. It is remembered ONLY so a later "آه" is
   * understood as referring to it; it still carries `authorizedByConversation: false` and still has to go
   * through the existing DAMAN permission + approval UI.
   */
  pendingWriteRequest: CopilotWriteRequest | null;
  responseMode: CopilotResponseMode;
  recentReferences: CopilotEntityRef[];
  turn: number;
}

/** §10 — the DAMAN screen the user is looking at, mapped onto conversation vocabulary. */
export interface CopilotScreenContext {
  module: CopilotConversationModule;
  pageLabel: string;
  entity: CopilotEntityRef | null;
}

// §4 / §41 — strict bounds. These are the ONLY memory limits; nothing here grows without a ceiling.
export const COPILOT_CONVERSATION_LIMITS = {
  /** total user+assistant messages retained in session memory */
  maxMessages: 24,
  /** turns handed to a provider (the rest is represented by the compact structured state) */
  maxProviderTurns: 6,
  /** entities remembered for reference resolution */
  maxRecentReferences: 6,
  /** facts attached to a single answer */
  maxFactsPerTurn: 12,
  /** characters of any single retained message */
  maxMessageChars: 1200,
  /** follow-up suggestions offered after an answer (§26) */
  maxSuggestions: 3,
} as const;

export function createConversationState(sessionId: string): CopilotConversationState {
  return {
    sessionId,
    messages: [],
    activeModule: 'unknown',
    activeEntity: null,
    activeDateRange: null,
    previousDateRange: null,
    comparisonTarget: null,
    lastIntent: null,
    lastResolvedIntent: null,
    lastReadResult: null,
    pendingClarification: null,
    pendingWriteRequest: null,
    responseMode: 'QUICK',
    recentReferences: [],
    turn: 0,
  };
}

/** §31 — a brand-new conversation. Business data is untouched; only conversational memory is dropped. */
export function resetConversationState(state: CopilotConversationState, sessionId: string): CopilotConversationState {
  return { ...createConversationState(sessionId), responseMode: state.responseMode };
}

export function appendMessage(
  state: CopilotConversationState,
  message: CopilotConversationMessage,
): CopilotConversationState {
  const capped: CopilotConversationMessage = {
    ...message,
    text: message.text.slice(0, COPILOT_CONVERSATION_LIMITS.maxMessageChars),
    facts: message.facts ? message.facts.slice(0, COPILOT_CONVERSATION_LIMITS.maxFactsPerTurn) : undefined,
  };
  const messages = [...state.messages, capped].slice(-COPILOT_CONVERSATION_LIMITS.maxMessages);
  return { ...state, messages };
}

export function rememberReference(
  state: CopilotConversationState,
  entity: CopilotEntityRef,
): CopilotConversationState {
  const without = state.recentReferences.filter((r) => !(r.kind === entity.kind && r.id === entity.id));
  const recentReferences = [entity, ...without].slice(0, COPILOT_CONVERSATION_LIMITS.maxRecentReferences);
  return { ...state, recentReferences };
}

export const COPILOT_MODULE_LABEL: Record<CopilotConversationModule, string> = {
  sales: 'المبيعات',
  inventory: 'المخزون',
  products: 'المنتجات',
  customers: 'العملاء',
  repairs: 'الصيانة',
  suppliers: 'الموردين',
  finance: 'الخزنة والحسابات',
  employees: 'الموظفين',
  compatibility: 'التوافق',
  pos: 'نقطة البيع',
  unknown: 'غير محدد',
};

export const COPILOT_ENTITY_LABEL: Record<CopilotEntityKind, string> = {
  customer: 'العميل',
  product: 'المنتج',
  employee: 'الموظف',
  repair: 'الصيانة',
  invoice: 'الفاتورة',
  supplier: 'المورد',
  device: 'الجهاز',
};

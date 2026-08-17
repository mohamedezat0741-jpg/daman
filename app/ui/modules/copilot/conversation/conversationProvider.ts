import { sanitizeProviderText } from './businessFacts';
import { COPILOT_CONVERSATION_LIMITS, COPILOT_MODULE_LABEL } from './conversationTypes';
import type {
  CopilotBusinessFact,
  CopilotConversationState,
  CopilotDateRange,
  CopilotResponseMode,
} from './conversationTypes';

// §22 / §24 / §40 — provider abstraction.
//
// Natural Conversation is NOT wired to any specific engine. A provider is an optional *wording* service
// behind a port: it receives the verified facts and the deterministic answer and may only reword them.
// Availability, streaming, cancellation and failure are all first-class, and every failure mode lands on
// the same place — the deterministic answer that was already composed locally.

export interface CopilotProviderTurn {
  role: 'user' | 'assistant';
  text: string;
}

export interface CopilotProviderRequest {
  /** FIXED, code-owned. Never assembled from user text. */
  systemPrompt: string;
  turns: CopilotProviderTurn[];
  /** compact structured state — never raw database rows */
  structuredContext: Record<string, string>;
  facts: CopilotBusinessFact[];
  /** the locally composed answer the provider is asked to reword */
  deterministicAnswer: string;
  mode: CopilotResponseMode;
  signal?: AbortSignal | null;
}

export type CopilotProviderResult =
  | { ok: true; text: string }
  | { ok: false; errorCode: 'unavailable' | 'timeout' | 'aborted' | 'malformed' | 'error' };

export interface CopilotConversationProviderPort {
  id: string;
  isAvailable(): boolean;
  supportsStreaming(): boolean;
  generate(request: CopilotProviderRequest): Promise<CopilotProviderResult>;
  /** Optional. When present and supportsStreaming() is true, chunks are rendered progressively (§24). */
  generateStream?(request: CopilotProviderRequest, onChunk: (chunk: string) => void): Promise<CopilotProviderResult>;
}

/** §20 — the contract the provider is held to. It is also enforced afterwards by the sanitizer. */
export const COPILOT_CONVERSATION_SYSTEM_PROMPT = [
  'أنت مساعد داخل نظام DAMAN POS. مهمتك إعادة صياغة إجابة جاهزة بلهجة مصرية مهنية وواضحة.',
  'ممنوع تمامًا اختراع أو تعديل أي رقم أو اسم أو حالة. استخدم فقط القيم الموجودة في الحقائق المرفقة.',
  'لو ناقصك معلومة، اطلب توضيح بدل ما تخمن.',
  'لا تشرح طريقة تفكيرك ولا تكتب خطوات داخلية. اكتب الرد النهائي فقط.',
].join(' ');

/** Bounded payload assembly (§4): recent turns + compact state + facts. No DB dumps, no unlimited history. */
export function buildProviderRequest(input: {
  state: CopilotConversationState;
  deterministicAnswer: string;
  facts: CopilotBusinessFact[];
  mode: CopilotResponseMode;
  signal?: AbortSignal | null;
}): CopilotProviderRequest {
  const turns: CopilotProviderTurn[] = input.state.messages
    .slice(-COPILOT_CONVERSATION_LIMITS.maxProviderTurns)
    .map((m) => ({ role: m.role, text: m.text.slice(0, 300) }));

  const structuredContext: Record<string, string> = {
    module: COPILOT_MODULE_LABEL[input.state.activeModule],
    responseMode: input.mode,
  };
  if (input.state.activeEntity) structuredContext.entity = input.state.activeEntity.label;
  if (input.state.activeDateRange) structuredContext.period = input.state.activeDateRange.label;
  if (input.state.comparisonTarget) structuredContext.comparison = input.state.comparisonTarget.label;

  return {
    systemPrompt: COPILOT_CONVERSATION_SYSTEM_PROMPT,
    turns,
    structuredContext,
    facts: input.facts.slice(0, COPILOT_CONVERSATION_LIMITS.maxFactsPerTurn),
    deterministicAnswer: input.deterministicAnswer,
    mode: input.mode,
    signal: input.signal ?? null,
  };
}

export interface NaturalizeInput {
  provider: CopilotConversationProviderPort | null;
  request: CopilotProviderRequest;
  facts: CopilotBusinessFact[];
  userText: string;
  ranges?: Array<CopilotDateRange | null | undefined>;
  onChunk?: (chunk: string) => void;
}

export interface NaturalizeOutcome {
  text: string;
  providerId: string | null;
  /** true when the deterministic answer was used because the provider was absent, failed, or drifted */
  fallback: boolean;
  fallbackReason: string | null;
}

/**
 * Rewords the deterministic answer through a provider when one is usable, and falls back to the exact
 * deterministic text otherwise. Every one of: no provider, unavailable, timeout, abort, malformed output,
 * empty output, or an invented number (§39) resolves to the same safe fallback.
 */
export async function naturalizeAnswer(input: NaturalizeInput): Promise<NaturalizeOutcome> {
  const deterministic = input.request.deterministicAnswer;
  const provider = input.provider;
  if (!provider) return { text: deterministic, providerId: null, fallback: true, fallbackReason: 'no_provider' };

  let available = false;
  try {
    available = provider.isAvailable();
  } catch {
    available = false;
  }
  if (!available) return { text: deterministic, providerId: provider.id, fallback: true, fallbackReason: 'unavailable' };

  let result: CopilotProviderResult;
  try {
    const streaming = provider.supportsStreaming() && typeof provider.generateStream === 'function' && Boolean(input.onChunk);
    result = streaming
      ? await (provider.generateStream as NonNullable<CopilotConversationProviderPort['generateStream']>)(input.request, input.onChunk ?? (() => {}))
      : await provider.generate(input.request);
  } catch {
    return { text: deterministic, providerId: provider.id, fallback: true, fallbackReason: 'error' };
  }

  if (!result || typeof result !== 'object' || !('ok' in result)) {
    return { text: deterministic, providerId: provider.id, fallback: true, fallbackReason: 'malformed' };
  }
  if (!result.ok) {
    return { text: deterministic, providerId: provider.id, fallback: true, fallbackReason: result.errorCode };
  }
  if (typeof result.text !== 'string') {
    return { text: deterministic, providerId: provider.id, fallback: true, fallbackReason: 'malformed' };
  }

  const sanitized = sanitizeProviderText(result.text, {
    facts: input.facts,
    userText: input.userText,
    ranges: input.ranges,
  });
  if (!sanitized.ok) {
    return { text: deterministic, providerId: provider.id, fallback: true, fallbackReason: sanitized.reason };
  }
  return { text: sanitized.text, providerId: provider.id, fallback: false, fallbackReason: null };
}

/** The explicit "no LLM configured" provider — the local deterministic path stays fully functional (§23). */
export const NULL_CONVERSATION_PROVIDER: CopilotConversationProviderPort = {
  id: 'none',
  isAvailable: () => false,
  supportsStreaming: () => false,
  generate: async () => ({ ok: false, errorCode: 'unavailable' }),
};

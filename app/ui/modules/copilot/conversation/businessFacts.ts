import type { CopilotBusinessFact, CopilotConversationModule, CopilotDateRange } from './conversationTypes';
import { COPILOT_MODULE_LABEL } from './conversationTypes';

// §13 / §20 / §21 — the boundary between DAMAN truth and AI language.
//
// Business values enter conversation ONLY as CopilotBusinessFact produced by a DAMAN read. The wording
// layer (deterministic composer or LLM provider) may rephrase, order and explain them — and this module
// enforces that it cannot do anything else: `sanitizeProviderText` rejects any provider sentence that
// contains a number which is not traceable to a supplied fact (or to the user's own words).

const ARABIC_INDIC = '٠١٢٣٤٥٦٧٨٩';

/** Arabic-Indic → Latin digits, so number checking is representation-independent. */
export function toLatinDigits(text: string): string {
  return String(text ?? '').replace(/[٠-٩]/g, (d) => String(ARABIC_INDIC.indexOf(d)));
}

/** 18542 → "18,542". Manual grouping (no locale dependency) keeps output identical everywhere. */
export function groupDigits(value: number): string {
  const negative = value < 0;
  const fixed = Math.round(Math.abs(value) * 100) / 100;
  const [intPart, decPart] = String(fixed).split('.');
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const body = decPart ? `${grouped}.${decPart}` : grouped;
  return negative ? `-${body}` : body;
}

export function formatAmount(value: number): string {
  return `${groupDigits(value)} جنيه`;
}

export function formatCount(value: number): string {
  return groupDigits(value);
}

export function formatPercent(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return `${groupDigits(rounded)}%`;
}

export interface BuildFactInput {
  key: string;
  rawValue: number | string | null;
  displayValue: string;
  sourceModule: CopilotConversationModule;
  sourceEntityId?: string | null;
  queriedAt: string;
}

export function buildFact(input: BuildFactInput): CopilotBusinessFact {
  return {
    key: input.key,
    rawValue: input.rawValue,
    displayValue: input.displayValue,
    sourceModule: input.sourceModule,
    sourceEntityId: input.sourceEntityId ?? null,
    queriedAt: input.queriedAt,
  };
}

export function findFact(facts: CopilotBusinessFact[], key: string): CopilotBusinessFact | null {
  return facts.find((f) => f.key === key) ?? null;
}

/** §27 — lightweight, user-safe source label. Never SQL, never a raw payload. */
export function sourceLabel(module: CopilotConversationModule): string {
  return `المصدر: ${COPILOT_MODULE_LABEL[module]}`;
}

/**
 * §18 — a comparison delta is itself a business fact, computed here from two verified facts so the wording
 * layer never has to do arithmetic. Returns null when either operand is missing or the base is zero.
 *
 * `rawValue` keeps the SIGN (direction of the change) while `displayValue` is the absolute magnitude, so a
 * sentence can read "أعلى … بحوالي 12%" / "أقل … بحوالي 12%" without the composer doing any maths.
 */
export function buildDeltaFact(
  current: CopilotBusinessFact,
  previous: CopilotBusinessFact,
  key: string,
  queriedAt: string,
): CopilotBusinessFact | null {
  const a = typeof current.rawValue === 'number' ? current.rawValue : null;
  const b = typeof previous.rawValue === 'number' ? previous.rawValue : null;
  if (a === null || b === null || b === 0) return null;
  const pct = ((a - b) / Math.abs(b)) * 100;
  return buildFact({
    key,
    rawValue: Math.round(pct * 10) / 10,
    displayValue: formatPercent(Math.abs(pct)),
    sourceModule: current.sourceModule,
    queriedAt,
  });
}

/** Canonical numeric form: "18,542" and "١٨٥٤٢" and "18542.00" all collapse to "18542". */
function canonicalNumber(token: string): string {
  const latin = toLatinDigits(token).replace(/[,٬،\s]/g, '');
  if (!/^\d+(\.\d+)?$/.test(latin)) return '';
  const num = Number(latin);
  if (!Number.isFinite(num)) return '';
  return String(Math.round(num * 100) / 100);
}

/** Every numeric token in a piece of text, canonicalized. */
export function extractNumericTokens(text: string): string[] {
  const latin = toLatinDigits(text);
  const matches = latin.match(/\d[\d,٬،.]*/g) ?? [];
  return matches
    .map((m) => canonicalNumber(m.replace(/\.$/, '')))
    .filter((m) => m !== '');
}

export interface SanitizeInput {
  facts: CopilotBusinessFact[];
  /** the user's own message — quoting a number the user typed is legitimate */
  userText?: string;
  /** resolved date ranges whose digits (years, day counts) may legitimately appear */
  ranges?: Array<CopilotDateRange | null | undefined>;
  maxChars?: number;
}

export type SanitizeResult =
  | { ok: true; text: string }
  | { ok: false; reason: 'empty' | 'invented_number'; offending?: string };

const MAX_PROVIDER_CHARS = 900;

/** Numbers that carry no business meaning and appear naturally in Arabic prose. */
const NEUTRAL_NUMBERS = new Set(['0', '1', '2', '3']);

/**
 * §20 / §39 — the no-hallucination gate. A provider sentence is accepted only when every number it
 * contains is traceable. Anything else is REJECTED (the caller then uses the deterministic composition),
 * so an invented total can never reach the user or become authoritative.
 */
export function sanitizeProviderText(rawText: string, input: SanitizeInput): SanitizeResult {
  const stripped = String(rawText ?? '')
    .replace(/<think>[\s\S]*?<\/think>/gi, ' ') // never surface reasoning (§ hard boundary)
    .replace(/<[^>]*>/g, ' ')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!stripped) return { ok: false, reason: 'empty' };

  const allowed = new Set<string>(NEUTRAL_NUMBERS);
  for (const fact of input.facts) {
    if (typeof fact.rawValue === 'number') {
      const canonical = canonicalNumber(String(fact.rawValue));
      if (canonical) allowed.add(canonical);
    }
    for (const token of extractNumericTokens(String(fact.rawValue ?? ''))) allowed.add(token);
    for (const token of extractNumericTokens(fact.displayValue)) allowed.add(token);
  }
  for (const token of extractNumericTokens(input.userText ?? '')) allowed.add(token);
  for (const range of input.ranges ?? []) {
    if (!range) continue;
    for (const token of extractNumericTokens(`${range.from} ${range.to} ${range.label}`)) allowed.add(token);
  }

  for (const token of extractNumericTokens(stripped)) {
    if (!allowed.has(token)) return { ok: false, reason: 'invented_number', offending: token };
  }

  const max = input.maxChars ?? MAX_PROVIDER_CHARS;
  return { ok: true, text: stripped.length > max ? `${stripped.slice(0, max).trim()}…` : stripped };
}

import { normalizeArabicInput } from '../copilotIntentStub';
import type {
  CopilotConversationState,
  CopilotEntityKind,
  CopilotEntityRef,
  CopilotScreenContext,
} from './conversationTypes';

// §6 / §11 — Arabic reference ("ده / عليه / اللي فات / نفس المنتج") resolution against STRUCTURED context.
// A reference is resolved only from entities DAMAN already gave us — the language layer never gets to
// decide which customer "ده" means. When nothing resolves confidently the caller must ask (§7).

const ARABIC_WORD = '[\\u0621-\\u064A0-9]';

/** token match with Arabic-aware boundaries, so "ده" does not match inside an unrelated word */
function hasToken(normalized: string, token: string): boolean {
  const t = normalizeArabicInput(token).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (!t) return false;
  return new RegExp(`(^|(?!${ARABIC_WORD}).)${t}((?!${ARABIC_WORD})|$)`).test(normalized);
}

export type CopilotReferenceScope = 'current' | 'previous';

export type CopilotDetectedReference =
  | { kind: 'entity'; entityKind: CopilotEntityKind | null; scope: CopilotReferenceScope; phrase: string }
  | { kind: 'period'; scope: 'same' | 'previous'; phrase: string };

/** Explicit "<entity> ده / اللي فات" forms — these pin the entity KIND, which makes resolution safer. */
const ENTITY_PHRASES: Array<{ entityKind: CopilotEntityKind; scope: CopilotReferenceScope; phrases: string[] }> = [
  { entityKind: 'customer', scope: 'previous', phrases: ['العميل اللي فات', 'العميل السابق', 'نرجع للعميل اللي فات', 'العميله اللي فاتت'] },
  { entityKind: 'customer', scope: 'current', phrases: ['العميل ده', 'العميل دا', 'نفس العميل', 'العميله دي'] },
  { entityKind: 'employee', scope: 'previous', phrases: ['الموظف اللي فات', 'الموظف السابق'] },
  { entityKind: 'employee', scope: 'current', phrases: ['الموظف ده', 'نفس الموظف'] },
  { entityKind: 'product', scope: 'previous', phrases: ['المنتج اللي فات', 'الصنف اللي فات'] },
  { entityKind: 'product', scope: 'current', phrases: ['نفس المنتج', 'المنتج ده', 'الصنف ده', 'نفس الصنف'] },
  { entityKind: 'invoice', scope: 'previous', phrases: ['الفاتوره اللي فاتت', 'الفاتورة السابقة'] },
  { entityKind: 'invoice', scope: 'current', phrases: ['الفاتوره دي', 'نفس الفاتوره', 'الفاتوره دى'] },
  { entityKind: 'repair', scope: 'current', phrases: ['الصيانه دي', 'التذكره دي', 'الجهاز ده'] },
  { entityKind: 'supplier', scope: 'current', phrases: ['المورد ده', 'نفس المورد'] },
];

/** Bare pronouns — kind unknown, resolved by priority order (§11). */
const BARE_PRONOUNS = ['ده', 'دي', 'دى', 'دول', 'عليه', 'عليها', 'عليهم', 'منه', 'منها', 'منهم', 'اللي قولتلك عليه', 'اللي قولتلك عليها', 'اللي قولت عليه'];

const PERIOD_SAME = ['نفس الفتره', 'نفس المده'];
const PERIOD_PREVIOUS = ['الفتره اللي فاتت', 'الفتره السابقه', 'الفتره اللي قبلها'];

/** Detects a reference in free text. Returns null when the user named things explicitly. */
export function detectReference(text: string): CopilotDetectedReference | null {
  const n = normalizeArabicInput(text);

  for (const phrase of PERIOD_PREVIOUS) {
    if (n.includes(normalizeArabicInput(phrase))) return { kind: 'period', scope: 'previous', phrase };
  }
  for (const phrase of PERIOD_SAME) {
    if (n.includes(normalizeArabicInput(phrase))) return { kind: 'period', scope: 'same', phrase };
  }
  for (const group of ENTITY_PHRASES) {
    for (const phrase of group.phrases) {
      if (n.includes(normalizeArabicInput(phrase))) {
        return { kind: 'entity', entityKind: group.entityKind, scope: group.scope, phrase };
      }
    }
  }
  for (const phrase of BARE_PRONOUNS) {
    if (hasToken(n, phrase)) return { kind: 'entity', entityKind: null, scope: 'current', phrase };
  }
  return null;
}

export type CopilotReferenceResolution =
  | { status: 'resolved'; entity: CopilotEntityRef; source: 'conversation' | 'screen' | 'recent' }
  | { status: 'unresolved'; entityKind: CopilotEntityKind | null };

/**
 * §11 context priority for an entity reference:
 *   explicit conversation entity → current screen selection → recent conversation reference → unresolved.
 * A weak match is never silently chosen; "unresolved" is a real outcome that forces a clarification turn.
 */
export function resolveEntityReference(
  reference: CopilotDetectedReference,
  state: CopilotConversationState,
  screen: CopilotScreenContext | null,
): CopilotReferenceResolution {
  if (reference.kind !== 'entity') return { status: 'unresolved', entityKind: null };
  const wanted = reference.entityKind;
  const matches = (entity: CopilotEntityRef | null): entity is CopilotEntityRef =>
    Boolean(entity) && (!wanted || (entity as CopilotEntityRef).kind === wanted);

  if (reference.scope === 'previous') {
    // "اللي فات" = the entity BEFORE the active one, taken from remembered references only.
    const pool = state.recentReferences.filter((r) => !wanted || r.kind === wanted);
    const active = state.activeEntity;
    const previous = pool.find((r) => !active || !(r.kind === active.kind && r.id === active.id));
    if (previous) return { status: 'resolved', entity: previous, source: 'recent' };
    return { status: 'unresolved', entityKind: wanted };
  }

  if (matches(state.activeEntity)) return { status: 'resolved', entity: state.activeEntity, source: 'conversation' };
  if (screen && matches(screen.entity)) return { status: 'resolved', entity: screen.entity as CopilotEntityRef, source: 'screen' };
  const recent = state.recentReferences.find((r) => !wanted || r.kind === wanted);
  if (recent) return { status: 'resolved', entity: recent, source: 'recent' };
  return { status: 'unresolved', entityKind: wanted };
}

/** §32 — explicit context removal by voice/text ("امسح سياق العميل"). */
export type CopilotContextClearTarget = 'entity' | 'period' | 'module' | 'all';

export function detectContextClear(text: string): CopilotContextClearTarget | null {
  const n = normalizeArabicInput(text);
  const asks = ['امسح', 'الغي', 'شيل', 'انسي'].some((verb) => n.includes(normalizeArabicInput(verb)));
  if (!asks) return null;
  // The clear verbs are also destructive-action verbs, so a context word is REQUIRED. Without one,
  // "امسح المنتج ده" stays a sensitive deletion request (§28) instead of silently becoming a UI reset.
  const CONTEXT_WORDS = ['سياق', 'الكلام', 'الفتره', 'التاريخ', 'القسم', 'الموضوع'];
  if (!CONTEXT_WORDS.some((w) => n.includes(normalizeArabicInput(w)))) return null;
  if (['العميل', 'العميله', 'المنتج', 'الصنف', 'العنصر', 'الموظف', 'المورد'].some((w) => n.includes(normalizeArabicInput(w)))) return 'entity';
  if (['الفتره', 'التاريخ'].some((w) => n.includes(normalizeArabicInput(w)))) return 'period';
  if (['القسم', 'الموضوع'].some((w) => n.includes(normalizeArabicInput(w)))) return 'module';
  return 'all';
}

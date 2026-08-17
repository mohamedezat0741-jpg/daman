import type { CopilotContextValue, CopilotEntityType } from '../useCopilotContext';
import type { CopilotConversationModule, CopilotEntityKind, CopilotScreenContext } from './conversationTypes';

// §10 — reuse the EXISTING read-only page context instead of inventing a second one.
//
// This is a pure adapter over CopilotContextProvider's value. It only tells the conversation WHERE the
// user is; it grants nothing. A screen-derived entity still goes through the same permission-guarded reads
// as any other, so screen context can assist resolution but never bypasses a permission (§10).

const MODULE_MAP: Record<string, CopilotConversationModule> = {
  pos: 'pos',
  products: 'products',
  inventory: 'inventory',
  customers: 'customers',
  repairs: 'repairs',
  reports: 'sales',
  followup: 'customers',
  whatsapp: 'unknown',
  assistant: 'unknown',
  unknown: 'unknown',
};

const ENTITY_MAP: Partial<Record<CopilotEntityType, CopilotEntityKind>> = {
  product: 'product',
  customer: 'customer',
  repair: 'repair',
  invoice: 'invoice',
};

export function toConversationScreenContext(context: CopilotContextValue): CopilotScreenContext {
  const module = MODULE_MAP[context.currentModule] ?? 'unknown';
  const kind = context.entityType ? ENTITY_MAP[context.entityType] : undefined;
  const entity =
    kind && context.selectedEntityId
      ? { kind, id: context.selectedEntityId, label: `${context.pageLabel} ${context.selectedEntityId}`.trim() }
      : null;
  return { module, pageLabel: context.pageLabel, entity };
}

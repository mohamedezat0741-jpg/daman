import { createContext, useContext } from 'react';

// Phase 115C: DAMAN Copilot read-only context. UI-only — describes the current page so the assistant can
// reason about WHERE the user is. It never reads stores/services/DB and never permits any mutation.
export type CopilotEntityType = 'product' | 'customer' | 'sale' | 'repair' | 'invoice' | 'followup' | 'unknown';

export interface CopilotContextValue {
  currentRoute: string;
  currentModule: string;
  pageLabel: string;
  entityType?: CopilotEntityType;
  selectedEntityId?: string | null;
  hints: string[];
  isReadOnly: true;
}

export const COPILOT_DEFAULT_CONTEXT: CopilotContextValue = {
  currentRoute: '',
  currentModule: 'unknown',
  pageLabel: 'غير محدد',
  entityType: 'unknown',
  selectedEntityId: null,
  hints: [],
  isReadOnly: true,
};

export const CopilotContext = createContext<CopilotContextValue | null>(null);

export function useCopilotContext(): CopilotContextValue {
  return useContext(CopilotContext) ?? COPILOT_DEFAULT_CONTEXT;
}

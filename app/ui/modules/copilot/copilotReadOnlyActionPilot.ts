import type { CopilotIntent, CopilotIntentDraft } from './copilotIntentStub';

// Phase 117N: DAMAN Copilot read-only action pilot — LOCAL, preview-only. It consumes an existing
// intentDraft (it does NOT classify — no second classifier) and produces a read-only preview for the two
// supported read-only intents. Everything else is blocked. No mutation, no backend, no execution.
export type CopilotReadOnlyActionStatus = 'preview_available' | 'preview_shown' | 'blocked';

export interface CopilotReadOnlyResultPreview {
  metricLabel: string;
  value: string;
  note: string;
  confidence: 'low' | 'medium' | 'high';
}

export interface CopilotReadOnlyActionPilot {
  id: string;
  sourceIntent: CopilotIntent;
  supported: boolean;
  status: CopilotReadOnlyActionStatus;
  title: string;
  summary: string;
  safetyNote: string;
  resultPreview?: CopilotReadOnlyResultPreview;
}

// The ONLY read-only intents enabled in this pilot phase.
export const COPILOT_READONLY_SUPPORTED_INTENTS: CopilotIntent[] = ['inventory_analysis', 'product_profit_check'];

// Phase 132: read-only customer intelligence is a SEPARATE, self-contained read-only capability (backed by
// the wired customers:list read bridge). It is NOT part of the supported-intents pilot gate above (which
// stays locked to the two product/inventory intents); it is offered as a read-only analysis entry on
// customer-related previews. Command label only — no execution, no WhatsApp, no follow-up creation.
export const COPILOT_CUSTOMER_INTELLIGENCE_INTENT = 'customer_intelligence' as const;
export const COPILOT_CUSTOMER_INTELLIGENCE_COMMAND_LABEL = 'تحليل عميل';

// Intents that are explicitly blocked from any action in this phase (need a separate execution phase).
export const COPILOT_READONLY_BLOCKED_INTENTS: CopilotIntent[] = [
  'product_import',
  'image_attach',
  'pos_sale_draft',
  'whatsapp_draft',
  'customer_followup',
  'purchase_order_draft',
  'unknown',
];

export function isCopilotReadOnlyIntentSupported(intent: CopilotIntent): boolean {
  return COPILOT_READONLY_SUPPORTED_INTENTS.includes(intent);
}

const READONLY_META: Record<string, { title: string; result: CopilotReadOnlyResultPreview }> = {
  inventory_analysis: {
    title: 'تحليل المخزون',
    result: { metricLabel: 'أصناف تحتاج مراجعة', value: 'معاينة محلية', note: 'لا يوجد تعديل على البيانات', confidence: 'medium' },
  },
  product_profit_check: {
    title: 'فحص ربح المنتج',
    result: { metricLabel: 'الهامش يحتاج مراجعة', value: 'معاينة محلية', note: 'لا يوجد تعديل على البيانات', confidence: 'medium' },
  },
};

// Builds a read-only action pilot from an EXISTING intent draft. Supported intents get a local preview;
// everything else is blocked. No classification happens here.
export function buildCopilotReadOnlyActionPilot(intentDraft: CopilotIntentDraft, id: string): CopilotReadOnlyActionPilot {
  const sourceIntent = intentDraft.intent;
  if (isCopilotReadOnlyIntentSupported(sourceIntent)) {
    const meta = READONLY_META[sourceIntent];
    return {
      id,
      sourceIntent,
      supported: true,
      status: 'preview_available',
      title: meta.title,
      summary: 'معاينة قراءة فقط',
      safetyNote: 'لا يوجد تعديل على البيانات',
      resultPreview: meta.result,
    };
  }
  return {
    id,
    sourceIntent,
    supported: false,
    status: 'blocked',
    title: intentDraft.title,
    summary: 'هذا الأمر يحتاج مرحلة تنفيذ منفصلة',
    safetyNote: 'لا يوجد تنفيذ في هذه المرحلة',
  };
}

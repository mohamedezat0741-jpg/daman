// Phase 115B/115C: DAMAN Copilot floating shell — public entry. UI-only.
export { CopilotFloatingButton } from './CopilotFloatingButton';
export { CopilotContextProvider } from './CopilotContextProvider';
export { useCopilotContext, type CopilotContextValue, type CopilotEntityType } from './useCopilotContext';
export { CopilotChat } from './CopilotChat';
export { CopilotPromptLibrary } from './CopilotPromptLibrary';
export { CopilotImportPreview } from './CopilotImportPreview';
export { useCopilotImportPreview } from './useCopilotImportPreview';
export { CopilotImportDraftSummary } from './CopilotImportDraftSummary';
export { CopilotImportRowsPreview } from './CopilotImportRowsPreview';
export { CopilotImportIssuesPanel } from './CopilotImportIssuesPanel';
export { CopilotImageMappingPreview } from './CopilotImageMappingPreview';
export { CopilotImageMappingTable } from './CopilotImageMappingTable';
export { CopilotImageMappingSummary } from './CopilotImageMappingSummary';
export { CopilotImportExecutionPanel } from './CopilotImportExecutionPanel';
export { CopilotImageAttachPanel } from './CopilotImageAttachPanel';
export { CopilotImageAttachMappingTable } from './CopilotImageAttachMappingTable';
export { CopilotImageAttachSummary } from './CopilotImageAttachSummary';
export { useCopilotImageAttachSession } from './useCopilotImageAttachSession';
export { CopilotExperienceShell } from './CopilotExperienceShell';
export { CopilotVoiceOrb } from './CopilotVoiceOrb';
export { CopilotInputDock } from './CopilotInputDock';
export { CopilotSafetyBar } from './CopilotSafetyBar';
export { CopilotModeChips } from './CopilotModeChips';
export { CopilotCapabilityHints } from './CopilotCapabilityHints';
export { CopilotSmartWorkspacePlaceholder } from './CopilotSmartWorkspacePlaceholder';
export { CopilotCommandTimeline } from './CopilotCommandTimeline';
export { CopilotCommandCard } from './CopilotCommandCard';
export { CopilotCommandStatusBadge } from './CopilotCommandStatusBadge';
export { CopilotWorkspaceFrame } from './CopilotWorkspaceFrame';
export { CopilotApprovalPreviewCard } from './CopilotApprovalPreviewCard';
export { CopilotResultCard } from './CopilotResultCard';
export { CopilotEmptyCommandState } from './CopilotEmptyCommandState';
export { CopilotIntentPreviewCard } from './CopilotIntentPreviewCard';
export { normalizeArabicInput, classifyCopilotIntent, buildCopilotIntentDraft, type CopilotIntent, type CopilotIntentDraft } from './copilotIntentStub';
export { CopilotVoicePanel } from './CopilotVoicePanel';
export { CopilotVoiceStateIndicator } from './CopilotVoiceStateIndicator';
export { CopilotTranscriptPreview } from './CopilotTranscriptPreview';
export { CopilotPushToTalkStub } from './CopilotPushToTalkStub';
export { CopilotVoicePermissionCard } from './CopilotVoicePermissionCard';
export { CopilotPushToTalkSkeleton } from './CopilotPushToTalkSkeleton';
export { useCopilotVoicePermission, type CopilotVoicePermissionState } from './useCopilotVoicePermission';
export { CopilotTranscriptInjectionPanel } from './CopilotTranscriptInjectionPanel';
export { useCopilotTranscriptInjection, type CopilotTranscriptStatus } from './useCopilotTranscriptInjection';
export * from './voice';
export * from './conversation';
export { CopilotTtsControl } from './CopilotTtsControl';
export { CopilotVoiceCommandReviewCard } from './CopilotVoiceCommandReviewCard';
export { CopilotReadOnlyActionPreviewCard } from './CopilotReadOnlyActionPreviewCard';
export { CopilotReadOnlyActionResultCard } from './CopilotReadOnlyActionResultCard';
export {
  type CopilotReadOnlyActionPilot,
  type CopilotReadOnlyActionStatus,
  type CopilotReadOnlyResultPreview,
  buildCopilotReadOnlyActionPilot,
  isCopilotReadOnlyIntentSupported,
  COPILOT_READONLY_SUPPORTED_INTENTS,
  COPILOT_READONLY_BLOCKED_INTENTS,
} from './copilotReadOnlyActionPilot';

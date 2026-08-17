import { buildCopilotIntentDraft, type CopilotIntentDraft } from '../copilotIntentStub';

// Phase 117M: DAMAN Copilot voice-command draft — a LOCAL, draft-only pipeline that turns a transcript-like
// string into an intent draft via the SINGLE deterministic classifier (buildCopilotIntentDraft). No STT,
// no audio, no execution. The intent classification logic is NOT duplicated here.
export type CopilotVoiceCommandSource = 'local_transcript' | 'future_stt';

export type CopilotVoiceCommandStatus = 'transcript_ready' | 'reviewed' | 'intent_draft_ready' | 'blocked';

export interface CopilotVoiceCommandDraft {
  id: string;
  source: CopilotVoiceCommandSource;
  transcript: string;
  reviewed: boolean;
  intentDraft: CopilotIntentDraft;
  status: CopilotVoiceCommandStatus;
  safetyNote: string;
  createdAtLabel: string;
}

// Builds a reviewed voice-command draft. The transcript is classified through the existing intent stub
// (single source of truth); unknown/blocked intents propagate to a blocked command status.
export function buildCopilotVoiceCommandDraft(
  transcript: string,
  id: string,
  source: CopilotVoiceCommandSource = 'local_transcript',
): CopilotVoiceCommandDraft {
  const intentDraft = buildCopilotIntentDraft(transcript, `${id}-intent`);
  const status: CopilotVoiceCommandStatus = intentDraft.status === 'blocked' ? 'blocked' : 'intent_draft_ready';
  return {
    id,
    source,
    transcript,
    reviewed: true,
    intentDraft,
    status,
    safetyNote: 'مسودة فقط · لا يوجد تنفيذ في هذه المرحلة',
    createdAtLabel: 'مصدر الأمر: نص صوتي محلي',
  };
}

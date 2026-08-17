import { useState } from 'react';
import { buildCopilotVoiceCommandDraft, type CopilotVoiceCommandDraft } from './copilotVoiceCommandDraft';

// Phase 117M: DAMAN Copilot voice-command review hook — LOCAL state only. A transcript first lands in a
// review step (transcript_ready), and ONLY on explicit confirm is it classified (via the single intent
// stub) and forwarded to the same intent-draft pipeline as typed input. No STT, no audio, no execution.
export function useCopilotVoiceCommandDraft(onIntentDraft?: (transcript: string) => void) {
  const [pendingTranscript, setPendingTranscript] = useState('');
  const [commandDraft, setCommandDraft] = useState<CopilotVoiceCommandDraft | null>(null);
  const [seq, setSeq] = useState(0);

  // Step 1: a transcript arrives for review only — NOT yet an intent draft.
  const reviewTranscript = (transcript: string) => {
    setPendingTranscript(transcript);
    setCommandDraft(null);
  };

  // Step 2: explicit local confirm — classify via the single intent stub and feed the shared pipeline.
  const confirmToIntentDraft = () => {
    const transcript = pendingTranscript.trim();
    if (!transcript) return;
    const draft = buildCopilotVoiceCommandDraft(transcript, `voice-${seq}`);
    setCommandDraft(draft);
    setSeq((n) => n + 1);
    if (onIntentDraft) onIntentDraft(transcript);
    setPendingTranscript('');
  };

  const clearVoiceCommand = () => {
    setPendingTranscript('');
    setCommandDraft(null);
  };

  const hasPending = pendingTranscript.trim().length > 0;
  return { pendingTranscript, commandDraft, hasPending, reviewTranscript, confirmToIntentDraft, clearVoiceCommand };
}

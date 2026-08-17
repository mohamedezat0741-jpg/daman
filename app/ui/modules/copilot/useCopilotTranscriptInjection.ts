import { useState } from 'react';

// Phase 117H: DAMAN Copilot LOCAL transcript injection — typed "fake transcript" testing for the future
// voice pipeline. NO microphone, NO audio, NO STT. Submitting forwards the text to the same intent-draft
// pipeline used by typed input. Local state only.
export type CopilotTranscriptStatus = 'empty' | 'editing' | 'ready' | 'submitted' | 'cleared';

const STATUS_LABEL: Record<CopilotTranscriptStatus, string> = {
  empty: 'فارغ',
  editing: 'تحرير',
  ready: 'جاهز',
  submitted: 'تم الإرسال',
  cleared: 'تم المسح',
};

export function useCopilotTranscriptInjection(onSubmit?: (text: string) => void) {
  const [transcriptDraft, setTranscriptDraft] = useState('');
  const [transcriptStatus, setTranscriptStatus] = useState<CopilotTranscriptStatus>('empty');

  const setText = (text: string) => {
    setTranscriptDraft(text);
    setTranscriptStatus(text.trim().length > 0 ? 'ready' : 'empty');
  };

  const submit = () => {
    const text = transcriptDraft.trim();
    if (!text) return;
    if (onSubmit) onSubmit(text);
    setTranscriptStatus('submitted');
    setTranscriptDraft('');
  };

  const clear = () => {
    setTranscriptDraft('');
    setTranscriptStatus('cleared');
  };

  const statusLabel = STATUS_LABEL[transcriptStatus] ?? 'فارغ';
  const canSubmit = transcriptDraft.trim().length > 0;

  return { transcriptDraft, transcriptStatus, statusLabel, canSubmit, setText, submit, clear };
}

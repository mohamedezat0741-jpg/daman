import { useState } from 'react';
import type { ProductImageAttachMapping } from '@shared/types/ipc';

// Phase 116C: DAMAN Copilot image-attach hook. PREVIEW uses analyzeProductImageAttachSessionFromDialog
// (server caches the picked images under a session id); EXECUTION uses executeProductImageAttachSession
// (session id + approved mapping ids only — no new picker, no paths, no addProductMedia from the UI).
// Local state only; never touches file paths.
type CopilotImageAttachStatus = 'idle' | 'analyzing' | 'ready' | 'blocked' | 'attaching' | 'success' | 'error' | 'canceled';

interface CopilotImageAttachSummary {
  attached?: number;
  skipped?: number;
  blocked?: number;
  errors?: number;
}

interface CopilotImageAttachState {
  status: CopilotImageAttachStatus;
  imageAttachSessionId: string | null;
  expiresAt: string | null;
  mappings: ProductImageAttachMapping[];
  error: string | null;
  result: CopilotImageAttachSummary | null;
}

const INITIAL: CopilotImageAttachState = {
  status: 'idle',
  imageAttachSessionId: null,
  expiresAt: null,
  mappings: [],
  error: null,
  result: null,
};

export function useCopilotImageAttachSession() {
  const [state, setState] = useState<CopilotImageAttachState>(INITIAL);

  const runImagePreview = async () => {
    setState({ ...INITIAL, status: 'analyzing' });
    try {
      const result = await window.daman.analyzeProductImageAttachSessionFromDialog();
      if (!result || result.ok !== true) {
        const msg = result && result.ok === false ? result.error : null;
        setState({ ...INITIAL, status: 'error', error: msg ?? 'analyze_failed' });
        return;
      }
      const data = result.data;
      if (!data || 'canceled' in data) {
        setState({ ...INITIAL, status: 'canceled' });
        return;
      }
      const anyMatched = data.mappings.some((m) => m.status === 'matched');
      setState({ ...INITIAL, status: anyMatched ? 'ready' : 'blocked', imageAttachSessionId: data.imageAttachSessionId, expiresAt: data.expiresAt, mappings: data.mappings });
    } catch {
      setState({ ...INITIAL, status: 'error', error: 'analyze_failed' });
    }
  };

  const executeImageAttach = async (approvedMappingIds: string[]) => {
    const sessionId = state.imageAttachSessionId;
    if (!sessionId) {
      setState((prev) => ({ ...prev, status: 'blocked', error: 'no_session' }));
      return;
    }
    if (!Array.isArray(approvedMappingIds) || approvedMappingIds.length === 0) {
      setState((prev) => ({ ...prev, status: 'blocked', error: 'no_approved_mappings' }));
      return;
    }
    if (state.status === 'attaching' || state.status === 'success') return;
    setState((prev) => ({ ...prev, status: 'attaching', error: null }));
    try {
      const result = await window.daman.executeProductImageAttachSession(sessionId, approvedMappingIds);
      if (!result || result.ok !== true) {
        const msg = result && result.ok === false ? result.error : null;
        setState((prev) => ({ ...prev, status: 'error', error: msg ?? 'attach_failed' }));
        return;
      }
      const data = result.data;
      if (data && 'reason' in data) {
        setState((prev) => ({ ...prev, status: 'blocked', error: data.reason }));
        return;
      }
      const summary: CopilotImageAttachSummary | null = data
        ? { attached: data.attached, skipped: Array.isArray(data.skipped) ? data.skipped.length : 0, blocked: data.blocked, errors: Array.isArray(data.errors) ? data.errors.length : 0 }
        : null;
      setState((prev) => ({ ...prev, status: 'success', result: summary, imageAttachSessionId: null }));
    } catch {
      setState((prev) => ({ ...prev, status: 'error', error: 'attach_failed' }));
    }
  };

  const reset = () => setState(INITIAL);

  return {
    status: state.status,
    imageAttachSessionId: state.imageAttachSessionId,
    expiresAt: state.expiresAt,
    mappings: state.mappings,
    error: state.error,
    result: state.result,
    runImagePreview,
    executeImageAttach,
    reset,
  };
}

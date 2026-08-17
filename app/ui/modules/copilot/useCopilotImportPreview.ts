import { useState } from 'react';
import type { ProductImportAnalysis } from '@shared/types/ipc';

// Phase 115F/115G/115I-2: DAMAN Copilot product-import hook. PREVIEW uses the read-only SESSION analyze
// bridge (analyzeProductsImportSessionFromDialog) which caches the picked files server-side under an
// importSessionId. EXECUTION calls ONLY importProductsFromSession(importSessionId) — the same reviewed
// files, no new picker. It NEVER calls importProductsFromDialog / importProductsFromFiles / addProductMedia
// / createProduct / updateProduct, and never writes the DB. Local state only.
type CopilotImportStatus = 'idle' | 'analyzing' | 'ready' | 'blocked' | 'error' | 'canceled';
type CopilotExecutionStatus = 'idle' | 'blocked' | 'importing' | 'success' | 'error' | 'canceled';

interface CopilotImportExecutionResult {
  rows?: number;
  created?: number;
  updated?: number;
  inventoryAdjusted?: number;
}

interface CopilotImportState {
  status: CopilotImportStatus;
  analysis: ProductImportAnalysis | null;
  importSessionId: string | null;
  expiresAt: string | null;
  error: string | null;
  executionStatus: CopilotExecutionStatus;
  executionResult: CopilotImportExecutionResult | null;
  executionError: string | null;
}

const INITIAL: CopilotImportState = {
  status: 'idle',
  analysis: null,
  importSessionId: null,
  expiresAt: null,
  error: null,
  executionStatus: 'idle',
  executionResult: null,
  executionError: null,
};

export function useCopilotImportPreview() {
  const [state, setState] = useState<CopilotImportState>(INITIAL);

  const runPreview = async () => {
    setState({ ...INITIAL, status: 'analyzing' });
    try {
      const result = await window.daman.analyzeProductsImportSessionFromDialog();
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
      setState({
        ...INITIAL,
        status: data.analysis.readyToImport ? 'ready' : 'blocked',
        analysis: data.analysis,
        importSessionId: data.importSessionId,
        expiresAt: data.expiresAt,
      });
    } catch {
      setState({ ...INITIAL, status: 'error', error: 'analyze_failed' });
    }
  };

  const executeImport = async () => {
    const sessionId = state.importSessionId;
    if (!sessionId) {
      setState((prev) => ({ ...prev, executionStatus: 'blocked', executionError: 'no_session' }));
      return;
    }
    if (!state.analysis || state.analysis.readyToImport !== true) {
      setState((prev) => ({ ...prev, executionStatus: 'blocked', executionError: 'not_ready_to_import' }));
      return;
    }
    if (state.executionStatus === 'importing' || state.executionStatus === 'success') return;
    setState((prev) => ({ ...prev, executionStatus: 'importing', executionError: null }));
    try {
      const result = await window.daman.importProductsFromSession(sessionId);
      if (!result || result.ok !== true) {
        const msg = result && result.ok === false ? result.error : null;
        setState((prev) => ({ ...prev, executionStatus: 'error', executionError: msg ?? 'import_failed' }));
        return;
      }
      const data = result.data;
      if (data && 'blocked' in data) {
        setState((prev) => ({ ...prev, executionStatus: 'blocked', executionError: data.reason }));
        return;
      }
      if (data && 'canceled' in data) {
        setState((prev) => ({ ...prev, executionStatus: 'canceled' }));
        return;
      }
      const summary: CopilotImportExecutionResult = data
        ? { rows: data.rows, created: data.created, updated: data.updated, inventoryAdjusted: data.inventoryAdjusted }
        : {};
      setState((prev) => ({ ...prev, executionStatus: 'success', executionResult: summary, importSessionId: null }));
    } catch {
      setState((prev) => ({ ...prev, executionStatus: 'error', executionError: 'import_failed' }));
    }
  };

  const reset = () => setState(INITIAL);

  const rowCount = state.analysis ? state.analysis.totals.rowsDetected : 0;
  const validRows = state.analysis ? state.analysis.totals.validRows : 0;
  const issueCount = state.analysis ? state.analysis.totals.issuesCount : 0;
  const isPreviewOnly = true;
  const hasImportSession = Boolean(state.importSessionId);
  const canRequestExecution = Boolean(state.importSessionId) && state.analysis?.readyToImport === true;
  const executionAvailable = canRequestExecution;
  const canRequestApproval = false;

  return {
    status: state.status,
    analysis: state.analysis,
    importSessionId: state.importSessionId,
    expiresAt: state.expiresAt,
    error: state.error,
    executionStatus: state.executionStatus,
    executionResult: state.executionResult,
    executionError: state.executionError,
    rowCount,
    validRows,
    issueCount,
    isPreviewOnly,
    hasImportSession,
    canRequestExecution,
    executionAvailable,
    canRequestApproval,
    runPreview,
    executeImport,
    reset,
  };
}

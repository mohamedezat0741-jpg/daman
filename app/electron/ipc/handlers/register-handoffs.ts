import { ipcMain } from '../../electron-shim.js';
import { IpcRegisterContext } from '../context.js';
import { IpcBoundaryHelpers } from '../shared.js';
import type { ManualExecutionHandoffFilters, ManualExecutionHandoffStatus } from '../../../server/services/assistant/manual-execution-handoff.service.js';

const HANDOFF_STATUSES = new Set<ManualExecutionHandoffStatus>([
  'prepared',
  'opened',
  'completed_manually',
  'cancelled',
  'expired'
]);

function normalizeStatus(value: unknown): ManualExecutionHandoffStatus | null {
  if (!value) return null;
  const status = String(value);
  return HANDOFF_STATUSES.has(status as ManualExecutionHandoffStatus)
    ? status as ManualExecutionHandoffStatus
    : null;
}

function normalizeFilters(input: unknown): ManualExecutionHandoffFilters {
  const source = input && typeof input === 'object' ? input as Record<string, unknown> : {};
  return {
    status: normalizeStatus(source.status),
    targetModule: source.targetModule ? String(source.targetModule) : null,
    mappingId: source.mappingId ? String(source.mappingId) : null,
    draftId: source.draftId ? String(source.draftId) : null,
    approvalRequestId: source.approvalRequestId ? String(source.approvalRequestId) : null,
    limit: Number(source.limit ?? 50),
    offset: Number(source.offset ?? 0)
  };
}

function requireId(input: unknown, key = 'id') {
  const source = input && typeof input === 'object' ? input as Record<string, unknown> : {};
  const id = String(source[key] ?? '').trim();
  if (!id) throw new Error(`${key} is required`);
  return id;
}

export function registerHandoffHandlers(context: IpcRegisterContext, helpers: IpcBoundaryHelpers) {
  const { withPermission } = helpers;
  const service = context.manualExecutionHandoffService;

  ipcMain.handle('handoff.list', withPermission('handoffs.view', (_session, input = {}) => {
    return service.listHandoffs(normalizeFilters(input));
  }));

  ipcMain.handle('handoff.get', withPermission('handoffs.view', (_session, input = {}) => {
    const id = requireId(input);
    const details = service.getHandoffDetails(id);
    if (!details) throw new Error(`Manual handoff not found: ${id}`);
    return details;
  }));

  ipcMain.handle('handoff.open', withPermission('handoffs.manage', (_session, input = {}) => {
    return service.markOpened(requireId(input));
  }));

  ipcMain.handle('handoff.completeManually', withPermission('handoffs.manage', (_session, input = {}) => {
    return service.markCompletedManually(requireId(input));
  }));

  ipcMain.handle('handoff.cancel', withPermission('handoffs.manage', (_session, input = {}) => {
    return service.cancelHandoff(requireId(input));
  }));
}

import { ipcMain } from '../../electron-shim.js';
import { IpcRegisterContext } from '../context.js';
import { IpcBoundaryHelpers } from '../shared.js';
import type { AssistantChannel } from '../../../server/services/assistant/assistant-intent-registry.js';
import type { AuthSession } from '../../../server/services/auth.service.js';
import { createLocalSttEngine } from '../../../server/services/assistant/local-stt-engine.js';

const ASSISTANT_IPC_PERMISSIONS = ['dev_assistant.manage', 'settings.manage'];
const ASSISTANT_COMMAND_CENTER_IPC_PERMISSIONS = [
  'assistant_command_center.view',
  'assistant_command_center.manage',
  ...ASSISTANT_IPC_PERMISSIONS
];

// Phase 34: microphone permission boundary foundation.
// Short-lived "armed" flag only. This does NOT open the microphone, record audio,
// expose getUserMedia, or stream voice. main.ts reads isAssistantMicArmed() as one
// extra condition (alongside route + focus + audio-only) before allowing a future mic request.
const MIC_PERMISSION_ARM_TTL_MS = 15000;
let micPermissionArmedUntil = 0;

export function isAssistantMicArmed(): boolean {
  return Date.now() < micPermissionArmedUntil;
}

export function disarmAssistantMic(): void {
  micPermissionArmedUntil = 0;
}

function getAssistantMicPermissionState() {
  const armed = isAssistantMicArmed();
  return { armed, expiresAt: armed ? micPermissionArmedUntil : 0 };
}

const STT_ALLOWED_MIME_TYPES = new Set([
  'audio/webm',
  'audio/webm;codecs=opus',
  'audio/ogg',
  'audio/wav',
  'audio/mp4',
]);

const STT_MAX_DURATION_MS = 60000;
const STT_MAX_SIZE_BYTES = 8000000;

function sttStubResult(errorCode: string, errorMessage: string) {
  return { ok: false as const, errorCode, errorMessage };
}

async function transcribeLocalAudioStub(input: unknown) {
  const req = (input ?? {}) as Record<string, unknown>;

  if (req.source !== 'assistant_voice_buffer') {
    return sttStubResult('STT_PERMISSION_DENIED', 'Invalid STT source.');
  }

  const mimeType = String(req.mimeType ?? '');
  if (!STT_ALLOWED_MIME_TYPES.has(mimeType)) {
    return sttStubResult('STT_UNSUPPORTED_MIME', 'Unsupported audio MIME type.');
  }

  const durationMs = Number(req.durationMs);
  if (!Number.isFinite(durationMs) || durationMs <= 0) {
    return sttStubResult('STT_EMPTY_AUDIO', 'Empty audio.');
  }

  if (durationMs > STT_MAX_DURATION_MS) {
    return sttStubResult('STT_AUDIO_TOO_LONG', 'Audio duration exceeds the local STT limit.');
  }

  const sizeBytes = Number(req.sizeBytes);
  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) {
    return sttStubResult('STT_EMPTY_AUDIO', 'Empty audio.');
  }

  if (sizeBytes > STT_MAX_SIZE_BYTES) {
    return sttStubResult('STT_AUDIO_TOO_LARGE', 'Audio size exceeds the local STT limit.');
  }

  if (!String(req.requestId ?? '').trim() || !String(req.createdAt ?? '').trim()) {
    return sttStubResult('STT_PERMISSION_DENIED', 'Invalid STT metadata.');
  }

  if (req.audioBytes === undefined || req.audioBytes === null) {
    return sttStubResult('STT_EMPTY_AUDIO', 'Empty audio.');
  }

  // Phase 74: shape-valid request — delegate the TERMINAL engine decision to the local STT adapter.
  // The adapter is disabled by default (DEFAULT_STT_RUNTIME_CONFIG.enabled === false) and gated by
  // RUNTIME_TRANSPORT_READY === false, so this resolves to STT_ENGINE_MISSING and reaches NO runtime,
  // execFile, or temp file. Granular shape validation above stays in this stub.
  return createLocalSttEngine().transcribe({
    audioBytes: req.audioBytes as ArrayBuffer | Uint8Array,
    mimeType,
    durationMs,
    sizeBytes,
    source: 'assistant_voice_buffer',
    requestId: String(req.requestId ?? ''),
    createdAt: String(req.createdAt ?? ''),
  });
}
function normalizeChannel(value: unknown): AssistantChannel {
  const channel = String(value || 'in_app');
  if (channel === 'developer') return 'developer';
  if (channel === 'telegram') return 'telegram';
  if (channel === 'voice') return 'voice';
  return 'in_app';
}

function assertIpcRole(session: AuthSession, allowedRoles: string[]) {
  const roles = (session.user.roleIds ?? []).flatMap((roleId) => {
    const role = String(roleId || '').trim();
    const normalized = role.replace(/^role-/, '');
    return [role, normalized];
  });

  const allowed = roles.some((role) => allowedRoles.includes(role));
  if (!allowed) {
    throw new Error('ليس لديك الصلاحية المطلوبة لتنفيذ هذا الإجراء');
  }
}

export function registerAssistantHandlers(context: IpcRegisterContext, helpers: IpcBoundaryHelpers) {
  const { assistantRouterService } = context;
  const { withAnyPermission, withSessionBoundary } = helpers;

  ipcMain.handle('assistant.armMicPermission', withSessionBoundary((session) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    micPermissionArmedUntil = Date.now() + MIC_PERMISSION_ARM_TTL_MS;
    return getAssistantMicPermissionState();
  }));

  ipcMain.handle('assistant.disarmMicPermission', withSessionBoundary((session) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    disarmAssistantMic();
    return getAssistantMicPermissionState();
  }));

  ipcMain.handle('assistant.getMicPermissionState', withSessionBoundary((session) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    return getAssistantMicPermissionState();
  }));
  ipcMain.handle(
    'assistant.transcribeLocalAudio',
    withSessionBoundary((session, input = {}) => {
      assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
      return transcribeLocalAudioStub(input);
    })
  );

  ipcMain.handle('assistant.ask', withAnyPermission(ASSISTANT_IPC_PERMISSIONS, (session, input = {}) => {
    const text = String((input as any)?.text ?? '').trim();
    return assistantRouterService.processRequest({
      channel: normalizeChannel((input as any)?.channel),
      userId: session.user.id,
      chatId: (input as any)?.chatId,
      text,
      context: (input as any)?.context && typeof (input as any).context === 'object' ? (input as any).context : undefined
    });
  }));

  ipcMain.handle('assistant.getSession', withAnyPermission(ASSISTANT_IPC_PERMISSIONS, (session, input = {}) => {
    return assistantRouterService.getSession({
      sessionId: (input as any)?.sessionId,
      channel: normalizeChannel((input as any)?.channel),
      userId: (input as any)?.userId ?? session.user.id,
      chatId: (input as any)?.chatId
    });
  }));

  ipcMain.handle('assistant.getAuditLog', withAnyPermission(ASSISTANT_IPC_PERMISSIONS, (_session, input = {}) => {
    return assistantRouterService.getAuditLog({
      limit: Number((input as any)?.limit ?? 50),
      sessionId: (input as any)?.sessionId ?? null
    });
  }));

  ipcMain.handle('assistant.listDrafts', withAnyPermission(ASSISTANT_IPC_PERMISSIONS, (_session, input = {}) => {
    const filters = input as { sessionId?: string | null; channel?: string | null; status?: string | null; limit?: number; offset?: number };
    return (context as any).assistantDraftService.listDrafts({
      sessionId: filters.sessionId ?? null,
      channel: filters.channel ?? null,
      status: filters.status ?? null,
      limit: Number(filters.limit ?? 20),
      offset: Number(filters.offset ?? 0)
    });
  }));

  ipcMain.handle('assistant.getDraft', withAnyPermission(ASSISTANT_IPC_PERMISSIONS, (_session, input = {}) => {
    const { id } = input as { id?: string };
    if (!id) throw new Error('id is required');
    return (context as any).assistantDraftService.getDraft(String(id));
  }));

  ipcMain.handle('assistant.getDraftDetails', withAnyPermission(ASSISTANT_IPC_PERMISSIONS, (session, input = {}) => {
    const { id } = input as { id?: string };
    if (!id) throw new Error('id is required');
    return (context as any).assistantDraftService.getDraftDetails(String(id), session.user.id);
  }));

  ipcMain.handle('assistant.cancelDraft', withAnyPermission(ASSISTANT_IPC_PERMISSIONS, (session, input = {}) => {
    const { id } = input as { id?: string };
    if (!id) throw new Error('id is required');
    return (context as any).assistantDraftService.cancelDraft(String(id), session.user.id);
  }));

  ipcMain.handle('assistant.requestDraftApproval', withAnyPermission(ASSISTANT_IPC_PERMISSIONS, (session, input = {}) => {
    const { draftId } = input as { draftId?: string };
    if (!draftId) throw new Error('draftId is required');
    return (context as any).assistantDraftService.createApprovalRequestFromDraft(String(draftId), session.user.id);
  }));

  ipcMain.handle('assistant.expireOldDrafts', withAnyPermission(ASSISTANT_IPC_PERMISSIONS, () => {
    return (context as any).assistantDraftService.expireOldDrafts();
  }));

  ipcMain.handle('assistant.approveLastDraft', withAnyPermission(ASSISTANT_IPC_PERMISSIONS, (session, input = {}) => {
    const { chatId, sessionId } = input as { chatId?: string; sessionId?: string };
    if (chatId) {
      return (context as any).assistantDraftService.approveLastDraftForChat(String(chatId), session.user.id);
    }
    if (sessionId) {
      const drafts = (context as any).assistantDraftService.listDrafts({ sessionId: String(sessionId), status: 'draft', limit: 5, offset: 0 });
      const draft = drafts.find((item: any) => item.approvalRequired);
      if (!draft) throw new Error('No approvable draft found for session');
      return {
        draft,
        approvalRequest: (context as any).assistantDraftService.createApprovalRequestFromDraft(String(draft.id), session.user.id)
      };
    }
    throw new Error('chatId or sessionId is required');
  }));

  ipcMain.handle('assistant.listPlans', withAnyPermission(ASSISTANT_IPC_PERMISSIONS, (_session, input = {}) => {
    const filters = input as { sessionId?: string | null; chatId?: string | null; channel?: AssistantChannel | null; status?: string | null; limit?: number; offset?: number };
    return (context as any).assistantPlanningService.listPlans({
      sessionId: filters.sessionId ?? null,
      chatId: filters.chatId ?? null,
      channel: filters.channel ? normalizeChannel(filters.channel) : null,
      status: filters.status ?? null,
      limit: Number(filters.limit ?? 20),
      offset: Number(filters.offset ?? 0)
    });
  }));

  ipcMain.handle('assistant.getPlan', withAnyPermission(ASSISTANT_IPC_PERMISSIONS, (_session, input = {}) => {
    const { id } = input as { id?: string };
    if (!id) throw new Error('id is required');
    return (context as any).assistantPlanningService.getPlan(String(id));
  }));

  ipcMain.handle('assistant.createPlan', withAnyPermission(ASSISTANT_IPC_PERMISSIONS, (session, input = {}) => {
    const data = input as { planType?: string; text?: string; channel?: AssistantChannel; chatId?: string | number | null; context?: Record<string, unknown> };
    if (!data.planType) throw new Error('planType is required');
    if (!String(data.text ?? '').trim()) throw new Error('text is required');
    return (context as any).assistantPlanningService.createPlan({
      planType: String(data.planType),
      text: String(data.text),
      channel: normalizeChannel(data.channel),
      chatId: data.chatId ?? null,
      userId: session.user.id,
      context: data.context && typeof data.context === 'object' ? data.context : undefined
    });
  }));

  ipcMain.handle('assistant.planToDraft', withAnyPermission(ASSISTANT_IPC_PERMISSIONS, (session, input = {}) => {
    const { planId } = input as { planId?: string };
    if (!planId) throw new Error('planId is required');
    return (context as any).assistantPlanningService.planToDraft(String(planId), session.user.id);
  }));

  // Assistant Command Center handlers
  ipcMain.handle('assistantCommandCenter.logOpened', withAnyPermission(ASSISTANT_COMMAND_CENTER_IPC_PERMISSIONS, (session) => {
    const role = session.user.roleIds?.[0] ?? 'unknown';
    (context as any).assistantCommandCenterService.logCommandCenterOpened(session.user.id, role);
    return true;
  }));

  ipcMain.handle('assistantCommandCenter.getSummary', withAnyPermission(ASSISTANT_COMMAND_CENTER_IPC_PERMISSIONS, () => {
    return (context as any).assistantCommandCenterService.getSummary();
  }));

  ipcMain.handle('assistantCommandCenter.getTimeline', withAnyPermission(ASSISTANT_COMMAND_CENTER_IPC_PERMISSIONS, (_session, input = {}) => {
    const filters = input as { limit?: number; filter?: 'plans' | 'drafts' | 'approvals' | 'mappings' | 'handoffs' };
    return (context as any).assistantCommandCenterService.getTimeline(
      Number(filters.limit ?? 100),
      filters.filter
    );
  }));

  ipcMain.handle('assistantCommandCenter.getRiskSummary', withAnyPermission(ASSISTANT_COMMAND_CENTER_IPC_PERMISSIONS, () => {
    return (context as any).assistantCommandCenterService.getRiskSummary();
  }));

  ipcMain.handle('assistantCommandCenter.getActivityFeed', withAnyPermission(ASSISTANT_COMMAND_CENTER_IPC_PERMISSIONS, (_session, input = {}) => {
    const filters = input as { limit?: number };
    return (context as any).assistantCommandCenterService.getActivityFeed(Number(filters.limit ?? 50));
  }));

  ipcMain.handle('assistantCommandCenter.getTelegramActivity', withAnyPermission(ASSISTANT_COMMAND_CENTER_IPC_PERMISSIONS, () => {
    return (context as any).assistantCommandCenterService.getTelegramActivity();
  }));

  ipcMain.handle('assistantCommandCenter.getDeveloperActivity', withAnyPermission(ASSISTANT_COMMAND_CENTER_IPC_PERMISSIONS, () => {
    return (context as any).assistantCommandCenterService.getDeveloperActivity();
  }));

  ipcMain.handle('businessForecast.rebuild', withAnyPermission(ASSISTANT_IPC_PERMISSIONS, () => {
    try {
      const data = (context as any).businessForecastService.rebuildAllForecasts();
      return { ok: true, data };
    } catch (error) {
      console.error('Error rebuilding business forecasts:', error);
      return { ok: false, error: String(error) };
    }
  }));

  ipcMain.handle('businessForecast.getSummary', withAnyPermission(ASSISTANT_COMMAND_CENTER_IPC_PERMISSIONS, () => {
    return (context as any).businessForecastService.getForecastSummary();
  }));

  ipcMain.handle('businessForecast.listStockout', withAnyPermission(ASSISTANT_IPC_PERMISSIONS, (_session, input = {}) => {
    try {
      const data = (context as any).businessForecastService.listStockoutForecasts(input as any);
      return { ok: true, data };
    } catch (error) {
      console.error('Error listing stockout forecasts:', error);
      return { ok: false, error: String(error) };
    }
  }));

  ipcMain.handle('businessForecast.listDeadStock', withAnyPermission(ASSISTANT_IPC_PERMISSIONS, (_session, input = {}) => {
    try {
      const data = (context as any).businessForecastService.listDeadStockForecasts(input as any);
      return { ok: true, data };
    } catch (error) {
      console.error('Error listing dead stock forecasts:', error);
      return { ok: false, error: String(error) };
    }
  }));

  ipcMain.handle('businessForecast.listCustomerChurn', withAnyPermission(ASSISTANT_IPC_PERMISSIONS, (_session, input = {}) => {
    try {
      const data = (context as any).businessForecastService.listCustomerChurnForecasts(input as any);
      return { ok: true, data };
    } catch (error) {
      console.error('Error listing customer churn forecasts:', error);
      return { ok: false, error: String(error) };
    }
  }));

  ipcMain.handle('businessForecast.listSuppliers', withAnyPermission(ASSISTANT_IPC_PERMISSIONS, (_session, input = {}) => {
    try {
      const data = (context as any).businessForecastService.listSupplierForecasts(input as any);
      return { ok: true, data };
    } catch (error) {
      console.error('Error listing supplier forecasts:', error);
      return { ok: false, error: String(error) };
    }
  }));

  ipcMain.handle('businessForecast.listStaff', withAnyPermission(ASSISTANT_IPC_PERMISSIONS, (_session, input = {}) => {
    try {
      const data = (context as any).businessForecastService.listStaffForecasts(input as any);
      return { ok: true, data };
    } catch (error) {
      console.error('Error listing staff forecasts:', error);
      return { ok: false, error: String(error) };
    }
  }));

  ipcMain.handle('businessRecommendation.rebuild', withSessionBoundary((session) => {
    assertIpcRole(session, ['owner', 'admin']);
    return (context as any).businessRecommendationService.rebuildAllRecommendations();
  }));

  ipcMain.handle('businessRecommendation.getSummary', withSessionBoundary((session) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    return (context as any).businessRecommendationService.getRecommendationSummary();
  }));

  ipcMain.handle('businessRecommendation.list', withSessionBoundary((session, input = {}) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    return (context as any).businessRecommendationService.listRecommendations(input as any);
  }));

  ipcMain.handle('businessRecommendation.listCritical', withSessionBoundary((session, input = {}) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    return (context as any).businessRecommendationService.listCriticalRecommendations(input as any);
  }));

  ipcMain.handle('businessRecommendation.listRestock', withSessionBoundary((session, input = {}) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    return (context as any).businessRecommendationService.listRestockRecommendations(input as any);
  }));

  ipcMain.handle('businessRecommendation.listCustomers', withSessionBoundary((session, input = {}) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    return (context as any).businessRecommendationService.listCustomerRecommendations(input as any);
  }));

  ipcMain.handle('businessRecommendation.listSuppliers', withSessionBoundary((session, input = {}) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    return (context as any).businessRecommendationService.listSupplierRecommendations(input as any);
  }));

  ipcMain.handle('businessRecommendation.dismiss', withSessionBoundary((session, input = {}) => {
    assertIpcRole(session, ['owner', 'admin']);
    const id = String((input as any)?.id ?? '').trim();
    if (!id) throw new Error('id is required');
    return (context as any).businessRecommendationService.dismissRecommendation(id);
  }));

  ipcMain.handle('businessRecommendation.convertToPlan', withSessionBoundary((session, input = {}) => {
    assertIpcRole(session, ['owner', 'admin']);
    const id = String((input as any)?.id ?? '').trim();
    if (!id) throw new Error('id is required');
    return (context as any).businessRecommendationService.convertRecommendationToAssistantPlan(id);
  }));

  ipcMain.handle('businessAnomaly.rebuild', withSessionBoundary((session) => {
    assertIpcRole(session, ['owner', 'admin']);
    return (context as any).businessAnomalyService.rebuildAllAnomalies();
  }));

  ipcMain.handle('businessAnomaly.getSummary', withSessionBoundary((session) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    return (context as any).businessAnomalyService.getAnomalySummary();
  }));

  ipcMain.handle('businessAnomaly.list', withSessionBoundary((session, input = {}) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    return (context as any).businessAnomalyService.listAnomalies(input as any);
  }));

  ipcMain.handle('businessAnomaly.listCritical', withSessionBoundary((session, input = {}) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    return (context as any).businessAnomalyService.listCriticalAnomalies(input as any);
  }));

  ipcMain.handle('businessAnomaly.listInventory', withSessionBoundary((session, input = {}) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    return (context as any).businessAnomalyService.listInventoryAnomalies(input as any);
  }));

  ipcMain.handle('businessAnomaly.listSales', withSessionBoundary((session, input = {}) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    return (context as any).businessAnomalyService.listSalesAnomalies(input as any);
  }));

  ipcMain.handle('businessAnomaly.listCustomers', withSessionBoundary((session, input = {}) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    return (context as any).businessAnomalyService.listCustomerAnomalies(input as any);
  }));

  ipcMain.handle('businessAnomaly.listSuppliers', withSessionBoundary((session, input = {}) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    return (context as any).businessAnomalyService.listSupplierAnomalies(input as any);
  }));

  ipcMain.handle('businessAnomaly.listStaff', withSessionBoundary((session, input = {}) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    return (context as any).businessAnomalyService.listStaffAnomalies(input as any);
  }));

  ipcMain.handle('businessAnomaly.acknowledge', withSessionBoundary((session, input = {}) => {
    assertIpcRole(session, ['owner', 'admin']);
    const id = String((input as any)?.id ?? '').trim();
    if (!id) throw new Error('id is required');
    return (context as any).businessAnomalyService.acknowledgeAnomaly(id);
  }));

  ipcMain.handle('businessAnomaly.dismiss', withSessionBoundary((session, input = {}) => {
    assertIpcRole(session, ['owner', 'admin']);
    const id = String((input as any)?.id ?? '').trim();
    if (!id) throw new Error('id is required');
    return (context as any).businessAnomalyService.dismissAnomaly(id);
  }));

  ipcMain.handle('businessAnomaly.convertToRecommendation', withSessionBoundary((session, input = {}) => {
    assertIpcRole(session, ['owner', 'admin']);
    const id = String((input as any)?.id ?? '').trim();
    if (!id) throw new Error('id is required');
    return (context as any).businessAnomalyService.convertAnomalyToRecommendation(id);
  }));

  ipcMain.handle('companyBrain.rebuild', withSessionBoundary((session) => {
    assertIpcRole(session, ['owner', 'admin']);
    return (context as any).companyBrainService.rebuildCompanyBrain();
  }));

  ipcMain.handle('companyBrain.getLatest', withSessionBoundary((session) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    return (context as any).companyBrainService.getLatestBrainSnapshot();
  }));

  ipcMain.handle('companyBrain.getHealth', withSessionBoundary((session) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    return (context as any).companyBrainService.getCompanyHealth();
  }));

  ipcMain.handle('companyBrain.getRisks', withSessionBoundary((session) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    return (context as any).companyBrainService.getTopRisks();
  }));

  ipcMain.handle('companyBrain.getOpportunities', withSessionBoundary((session) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    return (context as any).companyBrainService.getTopOpportunities();
  }));

  ipcMain.handle('companyBrain.getExecutiveSummary', withSessionBoundary((session) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    return (context as any).companyBrainService.getExecutiveSummary();
  }));

  ipcMain.handle('companyBrain.getPriorityActions', withSessionBoundary((session) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    return (context as any).companyBrainService.getPriorityActions();
  }));

  ipcMain.handle('companyBrain.getDepartmentScores', withSessionBoundary((session) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    return (context as any).companyBrainService.getDepartmentScores();
  }));

  ipcMain.handle('businessAlert.rebuild', withSessionBoundary((session) => {
    assertIpcRole(session, ['owner', 'admin']);
    return (context as any).businessAlertingService.rebuildAlerts();
  }));

  ipcMain.handle('businessAlert.getSummary', withSessionBoundary((session) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    return (context as any).businessAlertingService.getAlertSummary();
  }));

  ipcMain.handle('businessAlert.list', withSessionBoundary((session, input = {}) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    return (context as any).businessAlertingService.listAlerts(input as any);
  }));

  ipcMain.handle('businessAlert.listCritical', withSessionBoundary((session, input = {}) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    return (context as any).businessAlertingService.listCriticalAlerts(input as any);
  }));

  ipcMain.handle('businessAlert.acknowledge', withSessionBoundary((session, input = {}) => {
    assertIpcRole(session, ['owner', 'admin']);
    const id = String((input as any)?.id ?? '').trim();
    if (!id) throw new Error('id is required');
    return (context as any).businessAlertingService.acknowledgeAlert(id);
  }));

  ipcMain.handle('businessAlert.dismiss', withSessionBoundary((session, input = {}) => {
    assertIpcRole(session, ['owner', 'admin']);
    const id = String((input as any)?.id ?? '').trim();
    if (!id) throw new Error('id is required');
    return (context as any).businessAlertingService.dismissAlert(id);
  }));

  ipcMain.handle('businessAlert.resolve', withSessionBoundary((session, input = {}) => {
    assertIpcRole(session, ['owner', 'admin']);
    const id = String((input as any)?.id ?? '').trim();
    if (!id) throw new Error('id is required');
    return (context as any).businessAlertingService.resolveAlert(id);
  }));

  ipcMain.handle('alertPriority.rebuild', withSessionBoundary((session) => {
    assertIpcRole(session, ['owner', 'admin']);
    return (context as any).businessAlertPrioritizationService.rebuildAlertPriorities();
  }));

  ipcMain.handle('alertPriority.getSummary', withSessionBoundary((session) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    return (context as any).businessAlertPrioritizationService.getPrioritySummary();
  }));

  ipcMain.handle('alertPriority.listGroups', withSessionBoundary((session, input = {}) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    return (context as any).businessAlertPrioritizationService.listAlertGroups(input as any);
  }));

  ipcMain.handle('alertPriority.listTopGroups', withSessionBoundary((session, input = {}) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    const limit = Number((input as any)?.limit ?? 5);
    return (context as any).businessAlertPrioritizationService.listTopAlertGroups(limit);
  }));

  ipcMain.handle('alertPriority.listNoise', withSessionBoundary((session, input = {}) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    return (context as any).businessAlertPrioritizationService.listHiddenNoiseAlerts(input as any);
  }));

  ipcMain.handle('alertPriority.acknowledgeGroup', withSessionBoundary((session, input = {}) => {
    assertIpcRole(session, ['owner', 'admin']);
    const id = String((input as any)?.id ?? '').trim();
    if (!id) throw new Error('id is required');
    return (context as any).businessAlertPrioritizationService.acknowledgeGroup(id);
  }));

  ipcMain.handle('alertPriority.dismissGroup', withSessionBoundary((session, input = {}) => {
    assertIpcRole(session, ['owner', 'admin']);
    const id = String((input as any)?.id ?? '').trim();
    if (!id) throw new Error('id is required');
    return (context as any).businessAlertPrioritizationService.dismissGroup(id);
  }));

  ipcMain.handle('alertPriority.resolveGroup', withSessionBoundary((session, input = {}) => {
    assertIpcRole(session, ['owner', 'admin']);
    const id = String((input as any)?.id ?? '').trim();
    if (!id) throw new Error('id is required');
    return (context as any).businessAlertPrioritizationService.resolveGroup(id);
  }));

  ipcMain.handle('businessRootCause.rebuild', withSessionBoundary((session) => {
    assertIpcRole(session, ['owner', 'admin']);
    return (context as any).businessRootCauseService.rebuildRootCauses();
  }));

  ipcMain.handle('businessRootCause.getSummary', withSessionBoundary((session) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    return (context as any).businessRootCauseService.getRootCauseSummary();
  }));

  ipcMain.handle('businessRootCause.list', withSessionBoundary((session, input = {}) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    return (context as any).businessRootCauseService.listRootCauses(input as any);
  }));

  ipcMain.handle('businessRootCause.listInventory', withSessionBoundary((session) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    return (context as any).businessRootCauseService.listInventoryCauses();
  }));

  ipcMain.handle('businessRootCause.listSales', withSessionBoundary((session) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    return (context as any).businessRootCauseService.listSalesCauses();
  }));

  ipcMain.handle('businessRootCause.listSuppliers', withSessionBoundary((session) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    return (context as any).businessRootCauseService.listSupplierCauses();
  }));

  ipcMain.handle('businessRootCause.listCustomers', withSessionBoundary((session) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    return (context as any).businessRootCauseService.listCustomerCauses();
  }));

  ipcMain.handle('businessRootCause.listStaff', withSessionBoundary((session) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    return (context as any).businessRootCauseService.listStaffCauses();
  }));

  ipcMain.handle('businessRootCause.listCompany', withSessionBoundary((session) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    return (context as any).businessRootCauseService.listCompanyCauses();
  }));

  ipcMain.handle('businessRootCause.acknowledge', withSessionBoundary((session, input = {}) => {
    assertIpcRole(session, ['owner', 'admin']);
    const id = String((input as any)?.id ?? '').trim();
    if (!id) throw new Error('id is required');
    return (context as any).businessRootCauseService.acknowledgeRootCause(id);
  }));

  ipcMain.handle('businessRootCause.dismiss', withSessionBoundary((session, input = {}) => {
    assertIpcRole(session, ['owner', 'admin']);
    const id = String((input as any)?.id ?? '').trim();
    if (!id) throw new Error('id is required');
    return (context as any).businessRootCauseService.dismissRootCause(id);
  }));

  ipcMain.handle('businessDecision.rebuild', withSessionBoundary((session) => {
    assertIpcRole(session, ['owner', 'admin']);
    return (context as any).businessDecisionService.rebuildStrategicDecisions();
  }));

  ipcMain.handle('businessDecision.getSummary', withSessionBoundary((session) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    return (context as any).businessDecisionService.getDecisionSummary();
  }));

  ipcMain.handle('businessDecision.list', withSessionBoundary((session, input = {}) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    return (context as any).businessDecisionService.listDecisions(input as any);
  }));

  ipcMain.handle('businessDecision.get', withSessionBoundary((session, input = {}) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    const id = String((input as any)?.id ?? '').trim();
    if (!id) throw new Error('id is required');
    return (context as any).businessDecisionService.getDecision(id);
  }));

  ipcMain.handle('businessDecision.listTop', withSessionBoundary((session, input = {}) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    const limit = Number((input as any)?.limit ?? 5);
    return (context as any).businessDecisionService.listTopDecisions(limit);
  }));

  ipcMain.handle('businessDecision.convertToPlan', withSessionBoundary((session, input = {}) => {
    assertIpcRole(session, ['owner', 'admin']);
    const id = String((input as any)?.id ?? '').trim();
    if (!id) throw new Error('id is required');
    return (context as any).businessDecisionService.convertDecisionToAssistantPlan(id);
  }));

  ipcMain.handle('businessDecision.dismiss', withSessionBoundary((session, input = {}) => {
    assertIpcRole(session, ['owner', 'admin']);
    const id = String((input as any)?.id ?? '').trim();
    if (!id) throw new Error('id is required');
    return (context as any).businessDecisionService.dismissDecision(id);
  }));

  ipcMain.handle('businessDecision.review', withSessionBoundary((session, input = {}) => {
    assertIpcRole(session, ['owner', 'admin']);
    const id = String((input as any)?.id ?? '').trim();
    if (!id) throw new Error('id is required');
    return (context as any).businessDecisionService.markReviewed(id);
  }));

  ipcMain.handle('businessGraph.rebuild', withSessionBoundary((session) => {
    assertIpcRole(session, ['owner', 'admin']);
    return (context as any).businessKnowledgeGraphService.rebuildKnowledgeGraph();
  }));

  ipcMain.handle('businessGraph.getSummary', withSessionBoundary((session) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    return (context as any).businessKnowledgeGraphService.getGraphSummary();
  }));

  ipcMain.handle('businessKnowledgeGraph.getSummary', withAnyPermission(ASSISTANT_COMMAND_CENTER_IPC_PERMISSIONS, () => {
    return (context as any).businessKnowledgeGraphService.getGraphSummary();
  }));

  ipcMain.handle('businessGraph.getEntity', withSessionBoundary((session, input = {}) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    const entityType = String((input as any)?.entityType ?? '').trim();
    const entityId = String((input as any)?.entityId ?? '').trim();
    if (!entityType || !entityId) throw new Error('entityType and entityId are required');
    return (context as any).businessKnowledgeGraphService.getEntity(entityType, entityId);
  }));

  ipcMain.handle('businessGraph.getRelationships', withSessionBoundary((session, input = {}) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    const entityType = String((input as any)?.entityType ?? '').trim();
    const entityId = String((input as any)?.entityId ?? '').trim();
    if (!entityType || !entityId) throw new Error('entityType and entityId are required');
    return (context as any).businessKnowledgeGraphService.getEntityRelationships(entityType, entityId);
  }));

  ipcMain.handle('businessGraph.getDecisionGraph', withSessionBoundary((session, input = {}) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    const id = String((input as any)?.id ?? '').trim();
    if (!id) throw new Error('id is required');
    return (context as any).businessKnowledgeGraphService.getDecisionGraph(id);
  }));

  ipcMain.handle('businessGraph.getProductGraph', withSessionBoundary((session, input = {}) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    const id = String((input as any)?.id ?? '').trim();
    if (!id) throw new Error('id is required');
    return (context as any).businessKnowledgeGraphService.getProductGraph(id);
  }));

  ipcMain.handle('businessGraph.getSupplierGraph', withSessionBoundary((session, input = {}) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    const id = String((input as any)?.id ?? '').trim();
    if (!id) throw new Error('id is required');
    return (context as any).businessKnowledgeGraphService.getSupplierGraph(id);
  }));

  ipcMain.handle('businessGraph.getRootCauseGraph', withSessionBoundary((session, input = {}) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    const id = String((input as any)?.id ?? '').trim();
    if (!id) throw new Error('id is required');
    return (context as any).businessKnowledgeGraphService.getRootCauseGraph(id);
  }));

  ipcMain.handle('businessGraph.getTopRiskChains', withSessionBoundary((session, input = {}) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    const limit = Number((input as any)?.limit ?? 5);
    return (context as any).businessKnowledgeGraphService.getTopRiskChains(limit);
  }));

  ipcMain.handle('businessGraph.getTopDecisionChains', withSessionBoundary((session, input = {}) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    const limit = Number((input as any)?.limit ?? 5);
    return (context as any).businessKnowledgeGraphService.getTopDecisionChains(limit);
  }));

  ipcMain.handle('executiveCopilot.rebuildBrief', withSessionBoundary((session) => {
    assertIpcRole(session, ['owner', 'admin']);
    return (context as any).executiveCopilotService.rebuildExecutiveBrief();
  }));

  ipcMain.handle('executiveCopilot.getSummary', withSessionBoundary((session) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    return (context as any).executiveCopilotService.getExecutiveSummary();
  }));

  ipcMain.handle('executiveCopilot.getNextAction', withSessionBoundary((session) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    return (context as any).executiveCopilotService.getNextBestAction();
  }));

  ipcMain.handle('executiveCopilot.getDailyBrief', withSessionBoundary((session) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    return (context as any).executiveCopilotService.getDailyBrief();
  }));

  ipcMain.handle('executiveCopilot.explainDecision', withSessionBoundary((session, input = {}) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    const id = String((input as any)?.id ?? '').trim();
    if (!id) throw new Error('id is required');
    return (context as any).executiveCopilotService.explainDecision(id);
  }));

  ipcMain.handle('executiveCopilot.answerQuestion', withSessionBoundary((session, input = {}) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    const text = String((input as any)?.text ?? '').trim();
    if (!text) throw new Error('text is required');
    return (context as any).executiveCopilotService.answerExecutiveQuestion(text);
  }));

  ipcMain.handle('executiveCopilot.getStatus', withSessionBoundary((session) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    return (context as any).executiveCopilotService.getCopilotStatus();
  }));

  ipcMain.handle('executiveFinal.rebuild', withSessionBoundary((session) => {
    assertIpcRole(session, ['owner', 'admin']);
    return context.executiveCopilotFinalService.rebuildExecutiveCopilot();
  }));

  ipcMain.handle('executiveFinal.getDashboard', withSessionBoundary((session) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    return context.executiveCopilotFinalService.getExecutiveDashboard();
  }));

  ipcMain.handle('executiveFinal.getDailyBrief', withSessionBoundary((session) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    return context.executiveCopilotFinalService.getDailyBrief();
  }));

  ipcMain.handle('executiveFinal.getNextAction', withSessionBoundary((session) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    return context.executiveCopilotFinalService.getNextBestAction();
  }));

  ipcMain.handle('executiveFinal.answerQuestion', withSessionBoundary((session, input = {}) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    const text = String((input as any)?.text ?? '').trim();
    if (!text) throw new Error('text is required');
    return context.executiveCopilotFinalService.answerExecutiveQuestion(text);
  }));

  ipcMain.handle('ai.getStatus', withSessionBoundary((session) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    return context.ollamaGatewayService.getAiStatus();
  }));

  ipcMain.handle('ai.checkHealth', withSessionBoundary((session) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    return context.ollamaGatewayService.checkHealth();
  }));

  ipcMain.handle('ai.generateExecutiveNarrative', withSessionBoundary((session, input = {}) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    const text = String((input as any)?.text ?? (input as any)?.prompt ?? '').trim();
    if (!text) throw new Error('text is required');
    return context.ollamaGatewayService.generateExecutiveNarrative({
      prompt: text,
      userId: session.user.id,
      role: session.user.roleIds?.[0] ?? 'unknown',
      context: { source: 'ipc' }
    });
  }));

  ipcMain.handle('ai.generateMarketingDraft', withSessionBoundary((session, input = {}) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    const text = String((input as any)?.text ?? (input as any)?.prompt ?? '').trim();
    if (!text) throw new Error('text is required');
    return context.ollamaGatewayService.generateMarketingDraft({
      prompt: text,
      userId: session.user.id,
      role: session.user.roleIds?.[0] ?? 'unknown',
      context: { source: 'ipc' }
    });
  }));

  ipcMain.handle('ai.generateDeveloperDraft', withSessionBoundary((session, input = {}) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    const text = String((input as any)?.text ?? (input as any)?.prompt ?? '').trim();
    if (!text) throw new Error('text is required');
    return context.ollamaGatewayService.generateDeveloperDraft({
      prompt: text,
      userId: session.user.id,
      role: session.user.roleIds?.[0] ?? 'unknown',
      context: { source: 'ipc' }
    });
  }));

  ipcMain.handle('ai.generateAssistantDraft', withSessionBoundary((session, input = {}) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    const text = String((input as any)?.text ?? (input as any)?.prompt ?? '').trim();
    if (!text) throw new Error('text is required');
    return context.ollamaGatewayService.generateAssistantDraft({
      prompt: text,
      userId: session.user.id,
      role: session.user.roleIds?.[0] ?? 'unknown',
      context: { source: 'ipc' }
    });
  }));

  ipcMain.handle('workforceIntelligence.rebuild', withSessionBoundary((session) => {
    assertIpcRole(session, ['owner', 'admin']);
    return (context as any).workforceIntelligenceService.rebuildWorkforceIntelligence();
  }));

  ipcMain.handle('workforceIntelligence.getSummary', withSessionBoundary((session) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    return (context as any).workforceIntelligenceService.getWorkforceSummary();
  }));

  ipcMain.handle('workforceIntelligence.listEmployees', withSessionBoundary((session, input = {}) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    return (context as any).workforceIntelligenceService.listEmployeeMemory(input as any);
  }));

  ipcMain.handle('workforceIntelligence.listTopPerformers', withSessionBoundary((session, input = {}) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    const limit = Number((input as any)?.limit ?? 5);
    return (context as any).workforceIntelligenceService.listTopPerformers(limit);
  }));

  ipcMain.handle('workforceIntelligence.listLowPerformers', withSessionBoundary((session, input = {}) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    const limit = Number((input as any)?.limit ?? 5);
    return (context as any).workforceIntelligenceService.listLowPerformers(limit);
  }));

  ipcMain.handle('workforceIntelligence.listAlerts', withSessionBoundary((session, input = {}) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    return (context as any).workforceIntelligenceService.listWorkforceAlerts(input as any);
  }));

  ipcMain.handle('workforceIntelligence.listRecommendations', withSessionBoundary((session, input = {}) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    return (context as any).workforceIntelligenceService.listRecommendations(input as any);
  }));

  ipcMain.handle('workforceIntelligence.listDecisions', withSessionBoundary((session, input = {}) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    return (context as any).workforceIntelligenceService.listWorkforceDecisions(input as any);
  }));

  ipcMain.handle('workforceIntelligence.convertDecisionToPlan', withSessionBoundary((session, input = {}) => {
    assertIpcRole(session, ['owner', 'admin']);
    const id = String((input as any)?.id ?? '').trim();
    if (!id) throw new Error('id is required');
    return (context as any).workforceIntelligenceService.convertDecisionToAssistantPlan(id);
  }));

  ipcMain.handle('workforceIntelligence.acknowledgeAlert', withSessionBoundary((session, input = {}) => {
    assertIpcRole(session, ['owner', 'admin']);
    const id = String((input as any)?.id ?? '').trim();
    if (!id) throw new Error('id is required');
    return (context as any).workforceIntelligenceService.acknowledgeAlert(id);
  }));

  ipcMain.handle('workforceIntelligence.dismissRecommendation', withSessionBoundary((session, input = {}) => {
    assertIpcRole(session, ['owner', 'admin']);
    const id = String((input as any)?.id ?? '').trim();
    if (!id) throw new Error('id is required');
    return (context as any).workforceIntelligenceService.dismissRecommendation(id);
  }));

  ipcMain.handle('customerIntelligence.rebuild', withSessionBoundary((session) => {
    assertIpcRole(session, ['owner', 'admin']);
    return (context as any).customerIntelligenceService.rebuildCustomerIntelligence();
  }));

  ipcMain.handle('customerIntelligence.getSummary', withSessionBoundary((session) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    return (context as any).customerIntelligenceService.getCustomerSummary();
  }));

  ipcMain.handle('customerIntelligence.listTopCustomers', withSessionBoundary((session, input = {}) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    const limit = Number((input as any)?.limit ?? 5);
    return (context as any).customerIntelligenceService.listTopCustomers(limit);
  }));

  ipcMain.handle('customerIntelligence.listVipCustomers', withSessionBoundary((session, input = {}) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    const limit = Number((input as any)?.limit ?? 5);
    return (context as any).customerIntelligenceService.listVipCustomers(limit);
  }));

  ipcMain.handle('customerIntelligence.listChurnRisks', withSessionBoundary((session, input = {}) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    const limit = Number((input as any)?.limit ?? 10);
    return (context as any).customerIntelligenceService.listChurnRisks(limit);
  }));

  ipcMain.handle('customerIntelligence.listRecommendations', withSessionBoundary((session, input = {}) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    return (context as any).customerIntelligenceService.listCustomerRecommendations(input as any);
  }));

  ipcMain.handle('customerIntelligence.listAlerts', withSessionBoundary((session, input = {}) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    return (context as any).customerIntelligenceService.listCustomerAlerts(input as any);
  }));

  ipcMain.handle('customerIntelligence.listDecisions', withSessionBoundary((session, input = {}) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'viewer']);
    return (context as any).customerIntelligenceService.listCustomerDecisions(input as any);
  }));

  ipcMain.handle('customerIntelligence.convertDecisionToPlan', withSessionBoundary((session, input = {}) => {
    assertIpcRole(session, ['owner', 'admin']);
    const id = String((input as any)?.id ?? '').trim();
    if (!id) throw new Error('id is required');
    return (context as any).customerIntelligenceService.convertDecisionToAssistantPlan(id);
  }));

  ipcMain.handle('marketingIntelligence.rebuild', withSessionBoundary((session) => {
    assertIpcRole(session, ['owner', 'admin', 'marketing']);
    return (context as any).marketingIntelligenceService.rebuildMarketingIntelligence();
  }));

  ipcMain.handle('marketingIntelligence.getSummary', withSessionBoundary((session) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'marketing']);
    return (context as any).marketingIntelligenceService.getMarketingSummary();
  }));

  ipcMain.handle('marketingIntelligence.listAudiences', withSessionBoundary((session, input = {}) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'marketing']);
    return (context as any).marketingIntelligenceService.listAudienceSegments(input as any);
  }));

  ipcMain.handle('marketingIntelligence.listOpportunities', withSessionBoundary((session, input = {}) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'marketing']);
    return (context as any).marketingIntelligenceService.listMarketingOpportunities(input as any);
  }));

  ipcMain.handle('marketingIntelligence.listRecommendations', withSessionBoundary((session, input = {}) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'marketing']);
    return (context as any).marketingIntelligenceService.listMarketingRecommendations(input as any);
  }));

  ipcMain.handle('marketingIntelligence.listAlerts', withSessionBoundary((session, input = {}) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'marketing']);
    return (context as any).marketingIntelligenceService.listMarketingAlerts(input as any);
  }));

  ipcMain.handle('marketingIntelligence.listDecisions', withSessionBoundary((session, input = {}) => {
    assertIpcRole(session, ['owner', 'admin', 'manager', 'marketing']);
    return (context as any).marketingIntelligenceService.listMarketingDecisions(input as any);
  }));

  ipcMain.handle('marketingIntelligence.convertOpportunityToPlan', withSessionBoundary((session, input = {}) => {
    assertIpcRole(session, ['owner', 'admin', 'marketing']);
    const id = String((input as any)?.id ?? '').trim();
    if (!id) throw new Error('id is required');
    return (context as any).marketingIntelligenceService.convertOpportunityToAssistantPlan(id);
  }));

  ipcMain.handle('marketingIntelligence.convertDecisionToPlan', withSessionBoundary((session, input = {}) => {
    assertIpcRole(session, ['owner', 'admin', 'marketing']);
    const id = String((input as any)?.id ?? '').trim();
    if (!id) throw new Error('id is required');
    return (context as any).marketingIntelligenceService.convertDecisionToAssistantPlan(id);
  }));

  ipcMain.handle('marketingIntelligence.acknowledgeAlert', withSessionBoundary((session, input = {}) => {
    assertIpcRole(session, ['owner', 'admin', 'marketing']);
    const id = String((input as any)?.id ?? '').trim();
    if (!id) throw new Error('id is required');
    return (context as any).marketingIntelligenceService.acknowledgeAlert(id);
  }));

  ipcMain.handle('marketingIntelligence.dismissRecommendation', withSessionBoundary((session, input = {}) => {
    assertIpcRole(session, ['owner', 'admin', 'marketing']);
    const id = String((input as any)?.id ?? '').trim();
    if (!id) throw new Error('id is required');
    return (context as any).marketingIntelligenceService.dismissRecommendation(id);
  }));
}



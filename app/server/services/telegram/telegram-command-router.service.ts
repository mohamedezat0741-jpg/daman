import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { db, getDatabasePath } from '../../db/database.js';
import { AuditService } from '../audit.service.js';
import { RuntimeEventService } from '../runtime/runtime-event.service.js';
import { RuntimeHealthService } from '../runtime/runtime-health.service.js';
import { TelegramDeliveryService } from './telegram-delivery.service.js';
import { TelegramSecurityService } from './telegram-security.service.js';
import { TelegramMessageBuilder } from './telegram-message-builder.js';
import { BackupService } from '../backup/backup.service.js';
import { WhatsAppService } from '../whatsapp.service.js';
import { CompatibilityService } from '../compatibility.service.js';
import { ApprovalActionService } from '../approval-action.service.js';
import { ApprovalService } from '../approval.service.js';
import { BusinessForecastService } from '../business-intelligence/business-forecast.service.js';
import { BusinessRecommendationService, type BusinessRecommendationRecord } from '../business-intelligence/business-recommendation.service.js';
import { BusinessAnomalyService, type BusinessAnomalyRecord } from '../business-intelligence/business-anomaly.service.js';
import { CompanyBrainService, type CompanyBrainOpportunity, type CompanyBrainPriority } from '../business-intelligence/company-brain.service.js';
import { BusinessAlertingService, type BusinessAlertRecord } from '../business-intelligence/business-alerting.service.js';
import { BusinessAlertPrioritizationService, type BusinessAlertGroupRecord, type HiddenNoiseAlertRecord } from '../business-intelligence/business-alert-prioritization.service.js';
import { BusinessRootCauseService, type BusinessRootCauseRecord } from '../business-intelligence/business-root-cause.service.js';
import { BusinessDecisionService, type BusinessDecisionDetails } from '../business-intelligence/business-decision.service.js';
import { BusinessKnowledgeGraphService, type BusinessGraphChain, type BusinessGraphSubgraph } from '../business-intelligence/business-knowledge-graph.service.js';
import { ExecutiveCopilotService, type ExecutiveCopilotNextAction, type ExecutiveCopilotStatus } from '../business-intelligence/executive-copilot.service.js';
import { ExecutiveCopilotFinalService } from '../business-intelligence/executive-copilot-final.service.js';
import { WorkforceIntelligenceService, type WorkforceAlertRecord, type WorkforceDecisionRecord, type WorkforceRecommendationRecord } from '../workforce/workforce-intelligence.service.js';
import { CustomerIntelligenceService, type CustomerDecisionRecord, type CustomerRecommendationRecord } from '../customer/customer-intelligence.service.js';
import { MarketingIntelligenceService, type MarketingAlertRecord, type MarketingDecisionRecord, type MarketingOpportunityRecord, type MarketingRecommendationRecord } from '../marketing/marketing-intelligence.service.js';
import { OllamaGatewayService } from '../ai/ollama-gateway.service.js';
import { AssistantApprovalMappingService } from '../assistant/assistant-approval-mapping.service.js';
import { AssistantDraftService } from '../assistant/assistant-draft.service.js';
import { ManualExecutionHandoffService, type ManualExecutionHandoffRecord } from '../assistant/manual-execution-handoff.service.js';
import { AssistantPlanningService, type AssistantPlanRecord } from '../assistant/assistant-planning.service.js';
import { AssistantRouterService } from '../assistant/assistant-router.service.js';
import {
  TelegramArabicCopy,
  telegramCallbackCommands,
  telegramMenuButtonCommands,
  telegramSafeNavigationCallbacks,
  type TelegramRole
} from './telegram-arabic-copy.js';

const DEFAULT_POLL_INTERVAL_MS = 5000;
const SUPPORTED_COMMANDS = [
  '/start',
  '/menu',
  '/help',
  '/status',
  '/health',
  '/events',
  '/backup',
  '/backups',
  '/whatsapp',
  '/compatibility',
  '/inventory',
  '/marketing',
  '/finance',
  '/staff',
  '/workforce',
  '/top_staff',
  '/low_staff',
  '/staff_alerts',
  '/staff_decisions',
  '/staff_risks',
  '/plan_staff_decision',
  '/customers',
  '/top_customers',
  '/vip_customers',
  '/churn_customers',
  '/customer_decisions',
  '/plan_customer_decision',
  '/marketing_intel',
  '/audiences',
  '/marketing_opportunities',
  '/marketing_recommendations',
  '/marketing_alerts',
  '/marketing_decisions',
  '/plan_marketing_opportunity',
  '/plan_marketing_decision',
  '/approvals',
  '/ask',
  '/memory',
  '/products_memory',
  '/deadstock',
  '/stockrisk',
  '/dormant_customers',
  '/forecast',
  '/stockout_forecast',
  '/deadstock_forecast',
  '/customer_churn',
  '/supplier_forecast',
  '/recommendations',
  '/restock_recommendations',
  '/deadstock_recommendations',
  '/customer_recommendations',
  '/supplier_recommendations',
  '/staff_recommendations',
  '/plan_recommendation',
  '/anomalies',
  '/inventory_anomalies',
  '/sales_anomalies',
  '/customer_anomalies',
  '/supplier_anomalies',
  '/staff_anomalies',
  '/recommend_anomaly',
  '/brain',
  '/risks',
  '/opportunities',
  '/priorities',
  '/executive_summary',
  '/executive',
  '/next_action',
  '/daily_brief',
  '/top_risks',
  '/top_opportunities',
  '/ai_status',
  '/ai_summary',
  '/ai_marketing_copy',
  '/ai_codex_prompt',
  '/copilot_status',
  '/explain_decision',
  '/alerts',
  '/critical_alerts',
  '/inventory_alerts',
  '/top_alerts',
  '/alert_groups',
  '/noise_alerts',
  '/ack_alert_group',
  '/dismiss_alert_group',
  '/root_causes',
  '/inventory_causes',
  '/supplier_causes',
  '/company_causes',
  '/decisions',
  '/top_decisions',
  '/inventory_decisions',
  '/supplier_decisions',
  '/decision',
  '/plan_decision',
  '/graph_summary',
  '/decision_graph',
  '/product_graph',
  '/supplier_graph',
  '/root_cause_graph',
  '/risk_chains',
  '/decision_chains',
  '/ack_alert',
  '/dismiss_alert',
  '/drafts',
  '/draft',
  '/plans',
  '/plan',
  '/plan_to_draft',
  '/approve_draft',
  '/approve_last_draft',
  '/cancel_draft',
  '/approval_map',
  '/mappings',
  '/export_mapping',
  '/handoffs',
  '/handoff',
  '/prepare_handoff',
  '/open_handoff',
  '/today',
  '/version',
  '/whoami'
];

type CommandLogStatus = 'handled' | 'unauthorized' | 'forbidden' | 'rate_limited' | 'failed';
type CommandResult = { text: string; replyMarkup?: Record<string, unknown> | null };

type AuthorizationDebug = {
  chatId: string;
  normalizedChatId: string;
  username: string | null;
  firstName: string | null;
  matchedRole: TelegramRole | null;
  authorized: boolean;
  reason: string;
  timestamp: string;
  configuredOwnerIds: string[];
  configuredAdminIds: string[];
  configuredInventoryIds: string[];
  configuredMarketingIds: string[];
  explicitAuthorized: boolean;
  explicitRole: TelegramRole | null;
  explicitEnabled: boolean;
};

function todayPrefix() {
  return new Date().toISOString().slice(0, 10);
}

function cleanText(value: unknown) {
  return String(value ?? '').trim();
}

function formatTelegramNumber(value: unknown) {
  const numeric = Number(value ?? 0);
  if (!Number.isFinite(numeric)) return '0';
  return new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 }).format(numeric);
}

function formatTelegramPercent(value: unknown) {
  const numeric = Number(value ?? 0);
  if (!Number.isFinite(numeric)) return '0%';
  return `${formatTelegramNumber(numeric * 100)}%`;
}

function formatTelegramDate(value: unknown) {
  if (!value) return 'غير متاح';
  const date = new Date(String(value));
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString('ar-EG');
}

function sanitizeError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return message
    .replace(/https:\/\/api\.telegram\.org\/bot[^/\s]+/g, 'https://api.telegram.org/bot***')
    .replace(/(?:[A-Za-z0-9_-]{4,}:)?[A-Za-z0-9_-]{24,}/g, '***')
    .slice(0, 300);
}

export class TelegramCommandRouterService {
  private running = false;
  private intervalHandle: NodeJS.Timeout | null = null;
  private lastPollAt: string | null = null;
  private lastError: string | null = null;
  private status: 'disabled' | 'idle' | 'polling' | 'error' | 'degraded' = 'idle';
  private pollIntervalMs = DEFAULT_POLL_INTERVAL_MS;
  private lastAuthorizationDebug: AuthorizationDebug | null = null;

  constructor(
    private readonly deliveryService: TelegramDeliveryService,
    private readonly securityService: TelegramSecurityService,
    private readonly healthService: RuntimeHealthService,
    private readonly backupService: BackupService,
    private readonly whatsAppService: WhatsAppService,
    private readonly compatibilityService: CompatibilityService,
    private readonly approvalService: ApprovalService,
    private readonly approvalActionService: ApprovalActionService,
    private readonly approvalMappingService: AssistantApprovalMappingService,
    private readonly manualExecutionHandoffService: ManualExecutionHandoffService,
    private readonly runtimeEventService: RuntimeEventService,
    private readonly auditService: AuditService,
    private readonly assistantRouterService: AssistantRouterService,
    private readonly assistantDraftService: AssistantDraftService,
    private readonly assistantPlanningService: AssistantPlanningService,
    private readonly businessForecastService: BusinessForecastService,
    private readonly businessRecommendationService: BusinessRecommendationService,
    private readonly businessAnomalyService: BusinessAnomalyService,
    private readonly companyBrainService: CompanyBrainService,
    private readonly businessAlertingService: BusinessAlertingService,
    private readonly businessAlertPrioritizationService: BusinessAlertPrioritizationService,
    private readonly businessRootCauseService: BusinessRootCauseService,
    private readonly businessDecisionService: BusinessDecisionService,
    private readonly businessKnowledgeGraphService: BusinessKnowledgeGraphService,
    private readonly executiveCopilotService: ExecutiveCopilotService,
    private readonly executiveCopilotFinalService: ExecutiveCopilotFinalService,
    private readonly ollamaGatewayService: OllamaGatewayService,
    private readonly workforceIntelligenceService: WorkforceIntelligenceService,
    private readonly customerIntelligenceService: CustomerIntelligenceService,
    private readonly marketingIntelligenceService: MarketingIntelligenceService
  ) {}

  startCommandPolling() {
    if (this.running) return;
    const settings = this.readSettings();
    if (!settings || !settings.enabled) {
      this.running = false;
      this.status = 'disabled';
      return;
    }
    if (!settings.botToken) {
      this.running = false;
      this.status = 'degraded';
      return;
    }
    this.running = true;
    this.clearIntervalIfExists();
    this.intervalHandle = setInterval(() => void this.tick().catch(() => {}), this.pollIntervalMs);
    this.status = 'polling';
    void this.tick().catch(() => {});
  }

  stopCommandPolling() {
    this.running = false;
    this.clearIntervalIfExists();
    this.status = 'idle';
  }

  getCommandPollingStatus() {
    return {
      running: this.running,
      status: this.status,
      lastPollAt: this.lastPollAt,
      lastError: this.lastError,
      offset: this.getOffset()
    };
  }

  private clearIntervalIfExists() {
    if (this.intervalHandle) {
      clearInterval(this.intervalHandle);
      this.intervalHandle = null;
    }
  }

  private readSettings() {
    const row = db.prepare(`SELECT value_json as valueJson FROM app_settings WHERE key = 'telegram.config' LIMIT 1`).get() as { valueJson?: string } | undefined;
    if (!row || !row.valueJson) return null;
    try {
      return JSON.parse(row.valueJson);
    } catch {
      return null;
    }
  }

  private getOffset() {
    const row = db.prepare(`SELECT value_json as valueJson FROM telegram_runtime_state WHERE key = ? LIMIT 1`).get('telegram.command_polling.offset') as { valueJson?: string } | undefined;
    if (!row?.valueJson) return 0;
    try {
      const parsed = JSON.parse(row.valueJson) as { offset?: number };
      return Number(parsed?.offset ?? 0);
    } catch {
      return 0;
    }
  }

  private setOffset(offset: number) {
    const value = JSON.stringify({ offset, updatedAt: new Date().toISOString() });
    db.prepare(`
      INSERT INTO telegram_runtime_state (key, value_json)
      VALUES (?, ?)
      ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json
    `).run('telegram.command_polling.offset', value);
  }

  private async fetchUpdates(botToken: string, offset: number) {
    const fetcher: typeof fetch | undefined = (globalThis as any).fetch;
    if (!fetcher) throw new Error('Telegram fetch is unavailable');
    const url = `https://api.telegram.org/bot${botToken}/getUpdates`;
    const body = { offset, timeout: 0, allowed_updates: ['message', 'callback_query'] };
    const res = await fetcher(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const data = await res.json();
    if (!data || data.ok !== true || !Array.isArray(data.result)) {
      throw new Error('Telegram getUpdates failed');
    }
    return data.result as any[];
  }

  private async tick() {
    try {
      this.lastPollAt = new Date().toISOString();
      const settings = this.readSettings();
      if (!settings || !settings.enabled || !settings.botToken) {
        this.status = settings?.enabled ? 'degraded' : 'disabled';
        return;
      }
      const offset = this.getOffset();
      const updates = await this.fetchUpdates(String(settings.botToken), offset);
      for (const update of updates) {
        await this.handleUpdate(update).catch((error) => {
          this.lastError = sanitizeError(error);
        });
        if (update.update_id !== undefined && update.update_id !== null) {
          this.setOffset(Number(update.update_id) + 1);
        }
      }
      this.status = 'polling';
    } catch (error) {
      this.lastError = sanitizeError(error);
      this.status = 'error';
    }
  }

  async handleUpdate(update: any) {
    if (update?.callback_query) return this.handleCallbackQuery(update.callback_query);
    const message = update?.message || update?.channel_post || null;
    if (!message || !message.chat || !message.text) return null;
    const chatId = String(message.chat.id);
    const rawText = String(message.text || '').trim();
    const command = this.normalizeCommand(rawText);
    const args = rawText.split(/\s+/).slice(1);
    const result = await this.processCommand({
      chatId,
      command,
      args,
      rawInput: rawText,
      replyToMessageId: message.message_id,
      senderUsername: String(message.from?.username ?? ''),
      senderFirstName: String(message.from?.first_name ?? ''),
      senderLastName: String(message.from?.last_name ?? '')
    });
    return result;
  }

  private async handleCallbackQuery(callbackQuery: any) {
    const chatId = String(callbackQuery?.message?.chat?.id ?? callbackQuery?.from?.id ?? '');
    const data = cleanText(callbackQuery?.data);
    const callbackId = cleanText(callbackQuery?.id);
    const settings = this.readSettings();
    const botToken = String(settings?.botToken ?? '');

    if (!telegramSafeNavigationCallbacks.has(data)) {
      await this.deliveryService.answerCallbackQuery(botToken, callbackId, TelegramArabicCopy.callbackUnavailable);
      return { status: 'handled' as const, responseText: TelegramArabicCopy.callbackUnavailable, command: data };
    }

    await this.deliveryService.answerCallbackQuery(botToken, callbackId, 'تم فتح القسم.');
    const command = telegramCallbackCommands[data] ?? '/status';
    return this.processCommand({
      chatId,
      command,
      args: [],
      rawInput: data,
      isCallback: true
    });
  }

  private normalizeCommand(text: string) {
    const mapped = telegramMenuButtonCommands[text];
    if (mapped) return mapped;
    const first = cleanText(text).split(/\s+/)[0].toLowerCase();
    return first.replace(/@[a-z0-9_]+$/i, '');
  }

  private buildAuthorizationDebug(chatId: string, username?: string, firstName?: string, lastName?: string): AuthorizationDebug {
    const normalizedChatId = String(chatId ?? '').trim();
    const explicitChat = this.securityService.getAuthorizedChat(normalizedChatId);
    const explicitAuthorized = Boolean(explicitChat && explicitChat.enabled);
    const matchedRole = explicitChat ? explicitChat.role : this.securityService.getChatRole(normalizedChatId);
    const reason = explicitAuthorized
      ? `explicit authorized chat (${matchedRole})`
      : matchedRole
        ? `configured via telegram.config.${matchedRole}ChatIds`
        : 'chat id not matched in explicit authorized_chats table or telegram.config role arrays';

    const config = this.readSettings();
    return {
      chatId: String(chatId ?? ''),
      normalizedChatId,
      username: username ? String(username) : null,
      firstName: firstName ? String(firstName) : null,
      matchedRole,
      authorized: Boolean(explicitAuthorized || matchedRole),
      reason,
      timestamp: new Date().toISOString(),
      configuredOwnerIds: Array.isArray(config?.ownerChatIds) ? config.ownerChatIds.map((id: any) => String(id)) : [],
      configuredAdminIds: Array.isArray(config?.adminChatIds) ? config.adminChatIds.map((id: any) => String(id)) : [],
      configuredInventoryIds: Array.isArray(config?.inventoryChatIds) ? config.inventoryChatIds.map((id: any) => String(id)) : [],
      configuredMarketingIds: Array.isArray(config?.marketingChatIds) ? config.marketingChatIds.map((id: any) => String(id)) : [],
      explicitAuthorized,
      explicitRole: explicitChat ? explicitChat.role : null,
      explicitEnabled: Boolean(explicitChat?.enabled)
    };
  }

  private buildWhoAmIDebugMessage(debug: AuthorizationDebug): string {
    return [
      '🧾 WHOAMI DEBUG',
      `chat_id: ${debug.chatId}`,
      `normalized_chat_id: ${debug.normalizedChatId}`,
      `username: ${debug.username ?? '—'}`,
      `first_name: ${debug.firstName ?? '—'}`,
      `matched_role: ${debug.matchedRole ?? 'none'}`,
      `authorized: ${debug.authorized ? 'yes' : 'no'}`,
      `reason: ${debug.reason}`,
      `explicit_authorized: ${debug.explicitAuthorized ? 'yes' : 'no'}`,
      `configured_owner_ids: ${debug.configuredOwnerIds.join(', ') || '—'}`,
      `configured_admin_ids: ${debug.configuredAdminIds.join(', ') || '—'}`,
      `configured_inventory_ids: ${debug.configuredInventoryIds.join(', ') || '—'}`,
      `configured_marketing_ids: ${debug.configuredMarketingIds.join(', ') || '—'}`
    ].join('\n');
  }

  getLastAuthorizationDebug() {
    return this.lastAuthorizationDebug;
  }

  private async processCommand(input: {
    chatId: string;
    command: string;
    args: string[];
    rawInput: string;
    replyToMessageId?: number;
    isCallback?: boolean;
    senderUsername?: string;
    senderFirstName?: string;
    senderLastName?: string;
  }) {
    const authorizationDebug = this.buildAuthorizationDebug(input.chatId, input.senderUsername, input.senderFirstName, input.senderLastName);
    this.lastAuthorizationDebug = authorizationDebug;

    const logEntry = {
      id: crypto.randomUUID(),
      chatId: input.chatId,
      command: input.command || input.rawInput,
      argsJson: JSON.stringify(input.args),
      status: 'handled' as CommandLogStatus,
      responseSummary: null as string | null,
      errorMessage: null as string | null,
      createdAt: new Date().toISOString()
    };

    let result: CommandResult = { text: '' };
    const settings = this.readSettings();
    const botToken = String(settings?.botToken ?? '');
    const role = this.securityService.getChatRole(input.chatId) ?? 'viewer';

    if (!authorizationDebug.authorized) {
      logEntry.status = 'unauthorized';
      result = { text: `${TelegramMessageBuilder.formatUnauthorizedMessage()}

${this.buildWhoAmIDebugMessage(authorizationDebug)}` };
    } else {
      const rate = this.securityService.rateLimitChat(input.chatId);
      if (!rate.allowed) {
        logEntry.status = 'rate_limited';
        result = { text: TelegramMessageBuilder.formatRateLimitedMessage() };
      } else if (!SUPPORTED_COMMANDS.includes(input.command)) {
        logEntry.status = 'handled';
        result = { text: TelegramMessageBuilder.formatCommandNotFound(), replyMarkup: TelegramMessageBuilder.mainMenuReplyMarkup() };
      } else if (!this.securityService.canRunCommand(input.chatId, input.command)) {
        logEntry.status = 'forbidden';
        result = { text: TelegramMessageBuilder.formatForbiddenMessage() };
      } else {
        try {
          result = await this.executeCommand(input.command, input.args, input.chatId, role);
          logEntry.status = 'handled';
        } catch (error) {
          logEntry.status = 'failed';
          logEntry.errorMessage = sanitizeError(error);
          result = { text: TelegramMessageBuilder.formatSafeError() };
        }
      }
    }

    logEntry.responseSummary = result.text.slice(0, 512);
    this.logCommand(logEntry);
    this.emitCommandEvent(logEntry);
    await this.sendReply(botToken, input.chatId, result.text, input.replyToMessageId, result.replyMarkup);
    return { status: logEntry.status, responseText: result.text, command: input.command, replyMarkup: result.replyMarkup ?? null };
  }

  private async executeCommand(command: string, _args: string[], chatId: string, role: TelegramRole): Promise<CommandResult> {
    switch (command) {
      case '/start':
      case '/menu':
        return { text: TelegramMessageBuilder.formatMainMenu(), replyMarkup: TelegramMessageBuilder.mainMenuReplyMarkup() };
      case '/help':
        return { text: TelegramMessageBuilder.formatHelp(role, this.securityService.getAllowedCommandsForRole(role)), replyMarkup: TelegramMessageBuilder.mainMenuReplyMarkup() };
      case '/status':
        return { text: await this.buildStatusDashboard(), replyMarkup: TelegramMessageBuilder.statusInlineMarkup() };
      case '/health':
        return { text: await this.buildHealthDetails(), replyMarkup: TelegramMessageBuilder.healthInlineMarkup() };
      case '/events':
        return { text: TelegramMessageBuilder.formatRuntimeEvents(this.getImportantEvents()) };
      case '/backup':
      case '/backups':
        return { text: TelegramMessageBuilder.formatBackupStatus(this.getBackupSummary()) };
      case '/whatsapp':
        return { text: TelegramMessageBuilder.formatWhatsAppStatus(await this.getWhatsAppSummary()) };
      case '/compatibility':
        return { text: TelegramMessageBuilder.formatCompatibilityStatus(this.getCompatibilitySummary()) };
      case '/inventory':
        return { text: TelegramMessageBuilder.formatInventoryStatus(this.getInventorySummary()) };
      case '/marketing':
        return { text: TelegramMessageBuilder.formatMarketingStatus(this.getMarketingSummary()) };
      case '/finance':
        return { text: TelegramMessageBuilder.formatFinanceStatus(this.getFinanceSummary()) };
      case '/staff':
        return { text: TelegramMessageBuilder.formatStaffStatus(this.getStaffSummary()) };
      case '/workforce':
        return { text: this.formatWorkforceSummary() };
      case '/top_staff':
        return { text: this.formatWorkforceEmployees('أفضل الموظفين', this.workforceIntelligenceService.listTopPerformers(5), 'لا يتم صرف مكافآت تلقائيًا.') };
      case '/low_staff':
        return { text: this.formatWorkforceEmployees('أضعف مؤشرات أداء', this.workforceIntelligenceService.listLowPerformers(5), 'لا يتم إصدار خصومات أو إنذارات تلقائيًا.') };
      case '/staff_alerts':
        return { text: this.formatWorkforceAlerts('تنبيهات الموظفين', this.workforceIntelligenceService.listWorkforceAlerts({ status: 'active', limit: 10 }), 'لا يتم تنفيذ أي إجراء إداري تلقائيًا.') };
      case '/staff_decisions':
        return { text: this.formatWorkforceDecisions('قرارات الموظفين', this.workforceIntelligenceService.listWorkforceDecisions({ status: 'recommended', limit: 10 }), 'لا يتم تنفيذ القرار تلقائيًا.') };
      case '/staff_risks':
        return { text: this.formatWorkforceRisks() };
      case '/plan_staff_decision':
        return this.executePlanStaffDecisionCommand(_args, role);
      case '/customers':
        return { text: this.formatCustomerSummary() };
      case '/top_customers':
        return { text: this.formatCustomerRows('أهم العملاء', this.customerIntelligenceService.listTopCustomers(5), 'لا يتم إنشاء مبيعات أو تعديل أرصدة.') };
      case '/vip_customers':
        return { text: this.formatCustomerRows('عملاء VIP', this.customerIntelligenceService.listVipCustomers(5), 'لا يتم إنشاء عروض أو حملات تلقائيًا.') };
      case '/churn_customers':
        return { text: this.formatCustomerChurnRisks() };
      case '/customer_decisions':
        return { text: this.formatCustomerDecisions('قرارات العملاء', this.customerIntelligenceService.listCustomerDecisions({ status: 'recommended', limit: 10 }), 'لا يتم تنفيذ القرار تلقائيًا.') };
      case '/plan_customer_decision':
        return this.executePlanCustomerDecisionCommand(_args, role);
      case '/marketing_intel':
        return { text: this.formatMarketingIntelligenceSummary() };
      case '/audiences':
        return { text: this.formatMarketingAudiences() };
      case '/marketing_opportunities':
        return { text: this.formatMarketingOpportunities('Marketing Opportunities', this.marketingIntelligenceService.listMarketingOpportunities({ status: 'active', limit: 10 }), 'لا يتم إنشاء حملة أو كوبون أو إرسال WhatsApp.') };
      case '/marketing_recommendations':
        return { text: this.formatMarketingRecommendations('Marketing Recommendations', this.marketingIntelligenceService.listMarketingRecommendations({ status: 'active', limit: 10 }), 'لا يتم إنشاء أو إرسال أي حملة تلقائيًا.') };
      case '/marketing_alerts':
        return { text: this.formatMarketingAlerts('Marketing Alerts', this.marketingIntelligenceService.listMarketingAlerts({ status: 'active', limit: 10 }), 'التنبيهات قراءة فقط ولا تنفذ حملات.') };
      case '/marketing_decisions':
        return { text: this.formatMarketingDecisions('Marketing Decisions', this.marketingIntelligenceService.listMarketingDecisions({ status: 'recommended', limit: 10 }), 'لا يتم تنفيذ القرار تلقائيًا.') };
      case '/plan_marketing_opportunity':
        return this.executePlanMarketingOpportunityCommand(_args, role);
      case '/plan_marketing_decision':
        return this.executePlanMarketingDecisionCommand(_args, role);
      case '/approvals':
        return { text: TelegramMessageBuilder.formatApprovalSummary(this.getApprovalSummary()) };
      case '/drafts':
        return this.executeDraftsCommand(chatId, _args, role);
      case '/draft':
        return this.executeDraftDetailsCommand(_args, chatId, role);
      case '/plans':
        return this.executePlansCommand(chatId, _args, role);
      case '/plan':
        return this.executePlanDetailsCommand(_args, chatId, role);
      case '/plan_to_draft':
        return this.executePlanToDraftCommand(_args, chatId, role);
      case '/approve_draft':
        return this.executeApproveDraftCommand(_args, chatId);
      case '/approve_last_draft':
        return this.executeApproveLastDraftCommand(chatId);
      case '/cancel_draft':
        return this.executeCancelDraftCommand(_args, chatId, role);
      case '/approval_map':
        return this.executeApprovalMapCommand(_args, chatId, role);
      case '/mappings':
        return this.executeMappingsCommand(chatId, role);
      case '/export_mapping':
        return this.executeExportMappingCommand(_args, chatId, role);
      case '/handoffs':
        return this.executeHandoffsCommand(role);
      case '/handoff':
        return this.executeHandoffDetailsCommand(_args, role);
      case '/prepare_handoff':
        return this.executePrepareHandoffCommand(_args, role);
      case '/open_handoff':
        return this.executeOpenHandoffCommand(_args, role);
      case '/ask':
        return this.executeAskCommand(_args, chatId, role);
      case '/memory':
        return this.executeBusinessMemoryCommand(chatId, role, 'اعرض ذاكرة الأعمال');
      case '/products_memory':
        return this.executeBusinessMemoryCommand(chatId, role, 'اعرض ذاكرة المنتجات');
      case '/deadstock':
        return this.executeBusinessMemoryCommand(chatId, role, 'المخزون الراكد');
      case '/stockrisk':
        return this.executeBusinessMemoryCommand(chatId, role, 'خطر المخزون');
      case '/dormant_customers':
        return this.executeBusinessMemoryCommand(chatId, role, 'العملاء الخاملين');
      case '/forecast':
        return { text: this.formatForecastSummary() };
      case '/stockout_forecast':
        return { text: this.formatStockoutForecast() };
      case '/deadstock_forecast':
        return { text: this.formatDeadStockForecast() };
      case '/customer_churn':
        return { text: this.formatCustomerChurnForecast() };
      case '/supplier_forecast':
        return { text: this.formatSupplierForecast() };
      case '/recommendations':
        return { text: this.formatRecommendationSummary() };
      case '/restock_recommendations':
        return { text: this.formatRecommendationList('توصيات إعادة الطلب', this.businessRecommendationService.listRestockRecommendations({ limit: 10 }), 'لا يتم إنشاء طلب شراء أو تعديل مخزون.') };
      case '/deadstock_recommendations':
        return { text: this.formatRecommendationList('توصيات المخزون الراكد', this.businessRecommendationService.listDeadStockRecommendations({ limit: 10 }), 'لا يتم إنشاء حملة أو خصم أو تعديل سعر.') };
      case '/customer_recommendations':
        return { text: this.formatCustomerRecommendations('توصيات العملاء', this.customerIntelligenceService.listCustomerRecommendations({ status: 'active', limit: 10 }), 'لا يتم إنشاء حملة ولا إرسال WhatsApp ولا تعديل رصيد.') };
      case '/supplier_recommendations':
        return { text: this.formatRecommendationList('توصيات الموردين', this.businessRecommendationService.listSupplierRecommendations({ limit: 10 }), 'لا يتم إنشاء طلب شراء.') };
      case '/staff_recommendations':
        return { text: this.formatWorkforceRecommendations('توصيات الموظفين', this.workforceIntelligenceService.listRecommendations({ status: 'active', limit: 10 }), 'لا يتم صرف مكافآت أو خصومات أو عمولات تلقائيًا.') };
      case '/plan_recommendation':
        return this.executePlanRecommendationCommand(_args, role);
      case '/anomalies':
        return { text: this.formatAnomalySummary() };
      case '/inventory_anomalies':
        return { text: this.formatAnomalyList('حالات المخزون غير الطبيعية', this.businessAnomalyService.listInventoryAnomalies({ limit: 10 }), 'لا يتم إنشاء طلب شراء أو تعديل مخزون.') };
      case '/sales_anomalies':
        return { text: this.formatAnomalyList('حالات المبيعات غير الطبيعية', this.businessAnomalyService.listSalesAnomalies({ limit: 10 }), 'لا يتم إنشاء حملة أو تعديل سعر أو مخزون.') };
      case '/customer_anomalies':
        return { text: this.formatAnomalyList('حالات العملاء الخطرة', this.businessAnomalyService.listCustomerAnomalies({ limit: 10 }), 'لا يتم إنشاء حملة ولا إرسال WhatsApp.') };
      case '/supplier_anomalies':
        return { text: this.formatAnomalyList('حالات الموردين الخطرة', this.businessAnomalyService.listSupplierAnomalies({ limit: 10 }), 'لا يتم إنشاء طلب شراء.') };
      case '/staff_anomalies':
        return { text: this.formatAnomalyList('حالات أداء الموظفين غير الطبيعية', this.businessAnomalyService.listStaffAnomalies({ limit: 10 }), 'لا يتم تعديل أهداف أو عمولات.') };
      case '/recommend_anomaly':
        return this.executeRecommendAnomalyCommand(_args, role);
      case '/brain':
        return { text: this.formatCompanyBrain() };
      case '/risks':
        return { text: this.formatCompanyRisks() };
      case '/opportunities':
        return { text: this.formatCompanyOpportunities() };
      case '/priorities':
        return { text: this.formatCompanyPriorities() };
      case '/executive_summary':
        return { text: this.companyBrainService.getExecutiveSummary().text };
      case '/executive':
        return { text: this.executiveCopilotFinalService.answerExecutiveQuestion('اعطني ملخص تنفيذي') };
      case '/next_action':
        return { text: this.executiveCopilotFinalService.answerExecutiveQuestion('ماذا أفعل الآن') };
      case '/daily_brief':
        return { text: this.executiveCopilotFinalService.getDailyBrief().text };
      case '/top_risks':
        return { text: this.executiveCopilotFinalService.answerExecutiveQuestion('ما أهم 3 مخاطر') };
      case '/top_opportunities':
        return { text: this.executiveCopilotFinalService.answerExecutiveQuestion('ما أهم 3 فرص') };
      case '/ai_status': {
        const status = await this.ollamaGatewayService.checkHealth();
        return {
          text: [
            'Local AI / Ollama',
            `Enabled: ${status.enabled ? 'yes' : 'no'}`,
            `Status: ${status.status}`,
            `Model: ${status.model}`,
            `Latency: ${status.latencyMs ?? 'n/a'} ms`,
            `Requests today: ${formatTelegramNumber(status.requestsToday)}`,
            `Failures today: ${formatTelegramNumber(status.failuresToday)}`,
            `Last checked: ${formatTelegramDate(status.lastCheckedAt)}`,
            'Read-only text drafts only. No business action is executed.'
          ].join('\n')
        };
      }
      case '/ai_summary': {
        const prompt = cleanText(_args.join(' ')) || 'اكتب تقرير إداري مختصر';
        const result = await this.ollamaGatewayService.generateExecutiveNarrative({ prompt, role, context: { source: 'telegram' } });
        return { text: `${result.responseText}\n\nصياغة فقط: لم يتم تنفيذ أي إجراء أعمال.` };
      }
      case '/ai_marketing_copy': {
        const prompt = cleanText(_args.join(' ')) || 'حسّن رسالة حملة كنص فقط';
        const result = await this.ollamaGatewayService.generateMarketingDraft({ prompt, role, context: { source: 'telegram' } });
        return { text: `${result.responseText}\n\nصياغة فقط: لم يتم إنشاء حملة أو إرسال WhatsApp.` };
      }
      case '/ai_codex_prompt': {
        const prompt = cleanText(_args.join(' ')) || 'جهز prompt ل Codex كنص فقط';
        const result = await this.ollamaGatewayService.generateDeveloperDraft({ prompt, role, context: { source: 'telegram' } });
        return { text: `${result.responseText}\n\nصياغة فقط: لم يتم تعديل ملفات أو تشغيل أوامر.` };
      }
      case '/copilot_status':
        return { text: this.formatCopilotStatus(this.executiveCopilotService.getCopilotStatus()) };
      case '/explain_decision':
        return this.executeExplainDecisionCommand(_args);
      case '/alerts':
        return { text: this.formatAlertSummary() };
      case '/critical_alerts':
        return { text: this.formatAlertList('التنبيهات الحرجة', this.businessAlertingService.listCriticalAlerts({ limit: 10 }), 'لا يتم تنفيذ أي إجراء تجاري.') };
      case '/inventory_alerts':
        return { text: this.formatAlertList('تنبيهات المخزون', this.businessAlertingService.listAlerts({ status: 'active', module: 'inventory', limit: 10 }), 'لا يتم إنشاء طلب شراء أو تعديل مخزون.') };
      case '/top_alerts':
        return { text: this.formatAlertGroupSummary() };
      case '/alert_groups':
        return { text: this.formatAlertGroupList('Prioritized Alerts', this.businessAlertPrioritizationService.listTopAlertGroups(10), 'No business action is executed.') };
      case '/noise_alerts':
        return { text: this.formatNoiseAlertList(this.businessAlertPrioritizationService.listHiddenNoiseAlerts({ limit: 10 })) };
      case '/ack_alert_group':
        return this.executeAckAlertGroupCommand(_args, role);
      case '/dismiss_alert_group':
        return this.executeDismissAlertGroupCommand(_args, role);
      case '/root_causes':
        return { text: this.formatRootCauseSummary() };
      case '/inventory_causes':
        return { text: this.formatRootCauseList('Inventory Root Causes', this.businessRootCauseService.listInventoryCauses(), 'No purchase or stock action is executed.') };
      case '/supplier_causes':
        return { text: this.formatRootCauseList('Supplier Root Causes', this.businessRootCauseService.listSupplierCauses(), 'No purchase action is executed.') };
      case '/company_causes':
        return { text: this.formatRootCauseList('Company Root Causes', this.businessRootCauseService.listCompanyCauses(), 'No business action is executed.') };
      case '/decisions':
        return { text: this.formatDecisionSummary() };
      case '/top_decisions':
        return { text: this.formatDecisionList('Top Strategic Decisions', this.businessDecisionService.listTopDecisions(10), 'No business action is executed.') };
      case '/inventory_decisions':
        return { text: this.formatDecisionList('Inventory Decisions', this.businessDecisionService.listInventoryDecisions(), 'No purchase or stock action is executed.') };
      case '/supplier_decisions':
        return { text: this.formatDecisionList('Supplier Decisions', this.businessDecisionService.listSupplierDecisions(), 'No purchase action is executed.') };
      case '/decision':
        return this.executeDecisionDetailsCommand(_args);
      case '/plan_decision':
        return this.executePlanDecisionCommand(_args, role);
      case '/graph_summary':
        return { text: this.formatGraphSummary() };
      case '/risk_chains':
        return { text: this.formatGraphChainList('Knowledge Graph Risk Chains', this.businessKnowledgeGraphService.getTopRiskChains(5)) };
      case '/decision_chains':
        return { text: this.formatGraphChainList('Knowledge Graph Decision Chains', this.businessKnowledgeGraphService.getTopDecisionChains(5)) };
      case '/decision_graph':
        return this.executeGraphDetailsCommand(_args, 'decision');
      case '/product_graph':
        return this.executeGraphDetailsCommand(_args, 'product');
      case '/supplier_graph':
        return this.executeGraphDetailsCommand(_args, 'supplier');
      case '/root_cause_graph':
        return this.executeGraphDetailsCommand(_args, 'root_cause');
      case '/ack_alert':
        return this.executeAckAlertCommand(_args, role);
      case '/dismiss_alert':
        return this.executeDismissAlertCommand(_args, role);
      case '/today':
        return { text: TelegramMessageBuilder.formatTodayDigest(this.getTodayDigest()) };
      case '/version':
        return { text: TelegramMessageBuilder.formatVersion(this.getVersionSummary()) };
      case '/whoami':
        return { text: this.lastAuthorizationDebug ? this.buildWhoAmIDebugMessage(this.lastAuthorizationDebug) : 'لا توجد معلومات تشخيصية متاحة.' };
      default:
        return { text: TelegramMessageBuilder.formatCommandNotFound(), replyMarkup: TelegramMessageBuilder.mainMenuReplyMarkup() };
    }
  }

  private async executeAskCommand(args: string[], chatId: string, role: TelegramRole): Promise<CommandResult> {
    const question = args.join(' ').trim();
    if (!question) {
      return { text: 'اكتب سؤالك بعد الأمر /ask. مثال: /ask اعرض صحة النظام' };
    }

    const response = await this.assistantRouterService.processRequest({
      channel: 'telegram',
      chatId,
      text: question,
      context: {
        telegramRole: role,
        command: '/ask'
      }
    });

    return { text: response.responseText };
  }

  private async executeBusinessMemoryCommand(chatId: string, role: TelegramRole, question: string): Promise<CommandResult> {
    const response = await this.assistantRouterService.processRequest({
      channel: 'telegram',
      chatId,
      text: question,
      context: {
        telegramRole: role,
        command: 'business_memory'
      }
    });

    return { text: response.responseText };
  }

  private formatExecutiveNextAction(action: ExecutiveCopilotNextAction) {
    return [
      'Executive Copilot - Next Best Action',
      '',
      action.actionTitle,
      '',
      `Reason: ${action.reason}`,
      `Risk: ${action.risk}`,
      `Confidence: ${formatTelegramNumber(action.confidence)}%`,
      `Decision: ${action.sourceDecisionId ? action.sourceDecisionId.slice(0, 8) : '-'}`,
      `Root cause: ${action.sourceRootCauseId ? action.sourceRootCauseId.slice(0, 8) : '-'}`,
      `Alert group: ${action.sourceAlertGroupId ? action.sourceAlertGroupId.slice(0, 8) : '-'}`,
      '',
      `Allowed next step: ${action.allowedNextStep}`,
      action.safetyNote
    ].join('\n');
  }

  private formatExecutiveDailyBrief() {
    const brief = this.executiveCopilotService.getDailyBrief();
    return [
      'Executive Copilot - Daily Brief',
      '',
      `Company score: ${formatTelegramNumber(brief.overallHealthScore)}/100`,
      `Status: ${brief.companyStatus}`,
      `Confidence: ${formatTelegramNumber(brief.confidenceScore)}%`,
      '',
      brief.summary || 'البيانات غير كافية.',
      '',
      'Attention:',
      ...(brief.attentionItems.length ? brief.attentionItems.slice(0, 5).map((item, index) => `${index + 1}. ${item}`) : ['البيانات غير كافية.']),
      '',
      `Next: ${brief.nextBestAction.actionTitle}`,
      '',
      brief.safetyNote
    ].join('\n');
  }

  private formatCopilotStatus(status: ExecutiveCopilotStatus) {
    return [
      'Executive Copilot Status',
      '',
      `Data: ${status.dataStatus}`,
      `Latest brief: ${status.latestBriefAt ?? '-'}`,
      `Briefs: ${formatTelegramNumber(status.briefsCount)}`,
      `Snapshots: ${formatTelegramNumber(status.snapshotsCount)}`,
      `Events: ${formatTelegramNumber(status.eventsCount)}`,
      `Company Brain: ${status.hasCompanyBrain ? 'yes' : 'no'}`,
      `Decisions: ${status.hasDecisions ? 'yes' : 'no'}`,
      `Knowledge Graph: ${status.hasKnowledgeGraph ? 'yes' : 'no'}`,
      '',
      'Read only: no business action is executed.'
    ].join('\n');
  }

  private executeExplainDecisionCommand(args: string[]): CommandResult {
    const decisionId = String(args[0] ?? '').trim();
    if (!decisionId) return { text: 'Use: /explain_decision <id>' };
    try {
      return { text: this.executiveCopilotService.explainDecision(decisionId).text };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message.includes('ambiguous')) return { text: 'Decision id is ambiguous. Use the full id.' };
      return { text: 'Decision not found.' };
    }
  }

  private formatCompanyBrain() {
    const health = this.companyBrainService.getCompanyHealth();
    return [
      'ملخص Company Brain',
      '',
      `الحالة العامة: ${health.statusLabel}`,
      `المؤشر العام: ${formatTelegramNumber(health.overallScore)}/100`,
      `المخزون: ${formatTelegramNumber(health.departmentScores.inventory)}/100`,
      `المبيعات: ${formatTelegramNumber(health.departmentScores.sales)}/100`,
      `العملاء: ${formatTelegramNumber(health.departmentScores.customer)}/100`,
      `الموردون: ${formatTelegramNumber(health.departmentScores.supplier)}/100`,
      `الفريق: ${formatTelegramNumber(health.departmentScores.staff)}/100`,
      `مخاطر التشغيل: ${formatTelegramNumber(health.operationsRiskScore)}/100`,
      `مشاكل حرجة: ${formatTelegramNumber(health.criticalIssuesCount)}`,
      `مشاكل عالية: ${formatTelegramNumber(health.highIssuesCount)}`,
      `توصيات نشطة: ${formatTelegramNumber(health.recommendationsCount)}`,
      `Anomalies نشطة: ${formatTelegramNumber(health.anomalyCount)}`,
      '',
      'قراءة تنفيذية فقط: لا يتم تنفيذ أي إجراء تجاري.'
    ].join('\n');
  }

  private formatCompanyRisks() {
    const risks = this.companyBrainService.getTopRisks();
    return this.formatCompanyBrainPriorityList('أهم المخاطر', risks, 'لا يتم إنشاء طلب شراء أو حملة أو تعديل بيانات.');
  }

  private formatCompanyOpportunities() {
    const opportunities = this.companyBrainService.getTopOpportunities();
    if (!opportunities.length) return 'لا توجد فرص تنفيذية بارزة حالياً.';
    return [
      'أهم الفرص',
      '',
      ...opportunities.map((item) => `${item.rank}. ${this.formatCompanyOpportunityRow(item)}`),
      '',
      'قراءة فقط: لا يتم إنشاء حملات أو طلبات شراء أو أي تنفيذ.'
    ].join('\n');
  }

  private formatCompanyPriorities() {
    const priorities = this.companyBrainService.getPriorityActions();
    return this.formatCompanyBrainPriorityList('الأولويات المقترحة', priorities, 'هذه أولويات مراجعة فقط ولا تنفذ أي إجراء.');
  }

  private formatCompanyBrainPriorityList(title: string, rows: CompanyBrainPriority[], safetyLine: string) {
    if (!rows.length) return `${title}: لا توجد عناصر نشطة حالياً.`;
    return [
      title,
      '',
      ...rows.map((row) => `${row.rank}. ${this.formatCompanyPriorityRow(row)}`),
      '',
      `قراءة فقط: ${safetyLine}`
    ].join('\n');
  }

  private formatCompanyPriorityRow(row: CompanyBrainPriority) {
    const source = row.sourceId ? ` | ${row.sourceType} ${row.sourceId.slice(0, 8)}` : '';
    return `${row.title.slice(0, 70)} | ${row.module} | ${row.severity}${source}`;
  }

  private formatCompanyOpportunityRow(row: CompanyBrainOpportunity) {
    const source = row.sourceId ? ` | ${row.sourceType} ${row.sourceId.slice(0, 8)}` : '';
    return `${row.title.slice(0, 70)} | ${row.module} | ${row.priority}${source}`;
  }

  private formatAlertSummary() {
    const summary = this.businessAlertingService.getAlertSummary();
    const lines = summary.topAlerts.map((row, index) => `${index + 1}. ${this.formatAlertRow(row)}`);
    return [
      'ملخص التنبيهات',
      '',
      `النشطة: ${formatTelegramNumber(summary.activeCount)}`,
      `حرجة: ${formatTelegramNumber(summary.criticalCount)}`,
      `عالية: ${formatTelegramNumber(summary.highCount)}`,
      `متوسطة: ${formatTelegramNumber(summary.mediumCount)}`,
      `منخفضة: ${formatTelegramNumber(summary.lowCount)}`,
      `تنبيهات المخزون: ${formatTelegramNumber(summary.inventoryCount)}`,
      `آخر تنبيه: ${formatTelegramDate(summary.latestAlertAt)}`,
      '',
      'أهم التنبيهات:',
      ...(lines.length ? lines : ['لا توجد تنبيهات نشطة حالياً.']),
      '',
      'قراءة فقط: لا يتم تنفيذ أي Business Action.'
    ].join('\n');
  }

  private formatAlertList(title: string, rows: BusinessAlertRecord[], safetyLine: string) {
    if (!rows.length) return `${title}: لا توجد تنبيهات نشطة حالياً.`;
    return [
      title,
      '',
      ...rows.map((row, index) => `${index + 1}. ${this.formatAlertRow(row)}`),
      '',
      `قراءة فقط: ${safetyLine}`
    ].join('\n');
  }

  private formatAlertRow(row: BusinessAlertRecord) {
    const entity = row.entityId ? ` | ${row.entityType ?? 'entity'} ${String(row.entityId).slice(0, 8)}` : '';
    return `${row.id.slice(0, 8)} | ${row.alertType} | ${row.severity}${entity} | ${row.title.slice(0, 60)} | ${row.status}`;
  }

  private formatAlertGroupSummary() {
    const summary = this.businessAlertPrioritizationService.getPrioritySummary();
    const lines = summary.topGroups.map((row, index) => `${index + 1}. ${this.formatAlertGroupRow(row)}`);
    return [
      'Prioritized Alerts',
      '',
      `Active alerts: ${formatTelegramNumber(summary.totalActiveAlerts)}`,
      `Active groups: ${formatTelegramNumber(summary.activeGroupsCount)}`,
      `Grouped alerts: ${formatTelegramNumber(summary.groupedAlertsCount)}`,
      `Hidden noise: ${formatTelegramNumber(summary.hiddenNoiseCount)}`,
      `Critical groups: ${formatTelegramNumber(summary.criticalGroupsCount)}`,
      `High groups: ${formatTelegramNumber(summary.highGroupsCount)}`,
      '',
      'Top groups:',
      ...(lines.length ? lines : ['No active alert groups.']),
      '',
      'Read only: no business action is executed.'
    ].join('\n');
  }

  private formatAlertGroupList(title: string, rows: BusinessAlertGroupRecord[], safetyLine: string) {
    if (!rows.length) return `${title}: no active alert groups.`;
    return [
      title,
      '',
      ...rows.map((row, index) => `${index + 1}. ${this.formatAlertGroupRow(row)}`),
      '',
      `Read only: ${safetyLine}`
    ].join('\n');
  }

  private formatNoiseAlertList(rows: HiddenNoiseAlertRecord[]) {
    if (!rows.length) return 'Noise alerts: no hidden noise alerts.';
    return [
      'Noise alerts hidden behind groups',
      '',
      ...rows.map((row, index) => `${index + 1}. ${row.id.slice(0, 8)} | ${row.groupKey} | ${row.severity} | ${row.title.slice(0, 60)}`),
      '',
      'Read only: original alerts were not changed.'
    ].join('\n');
  }

  private formatAlertGroupRow(row: BusinessAlertGroupRecord) {
    return `${row.id.slice(0, 8)} | ${row.groupKey} | ${row.severity} | score ${formatTelegramNumber(row.priorityScore)} | alerts ${formatTelegramNumber(row.alertCount)} | ${row.status} | ${row.title.slice(0, 60)}`;
  }

  private formatRootCauseSummary() {
    const summary = this.businessRootCauseService.getRootCauseSummary();
    const lines = summary.topRootCauses.map((row, index) => `${index + 1}. ${this.formatRootCauseRow(row)}`);
    return [
      'Root Cause Analysis',
      '',
      `Active causes: ${formatTelegramNumber(summary.activeCount)}`,
      `Critical: ${formatTelegramNumber(summary.criticalCount)}`,
      `High: ${formatTelegramNumber(summary.highCount)}`,
      `Inventory: ${formatTelegramNumber(summary.inventoryCount)}`,
      `Company: ${formatTelegramNumber(summary.companyCount)}`,
      `Supplier: ${formatTelegramNumber(summary.supplierCount)}`,
      '',
      'Top causes:',
      ...(lines.length ? lines : ['No active root causes with enough evidence.']),
      '',
      'Read only: no business action is executed.'
    ].join('\n');
  }

  private formatRootCauseList(title: string, rows: BusinessRootCauseRecord[], safetyLine: string) {
    if (!rows.length) return `${title}: no active root causes with enough evidence.`;
    return [
      title,
      '',
      ...rows.slice(0, 10).map((row, index) => `${index + 1}. ${this.formatRootCauseRow(row)}\n   Cause: ${row.primaryCause}`),
      '',
      `Read only: ${safetyLine}`
    ].join('\n');
  }

  private formatRootCauseRow(row: BusinessRootCauseRecord) {
    return `${row.id.slice(0, 8)} | ${row.rootCauseType} | ${row.module} | ${row.severity} | confidence ${formatTelegramNumber(row.confidenceScore)}% | ${row.title.slice(0, 60)}`;
  }

  private formatDecisionSummary() {
    const summary = this.businessDecisionService.getDecisionSummary();
    const lines = summary.topDecisions.map((row, index) => `${index + 1}. ${this.formatDecisionRow(row)}`);
    return [
      'Strategic Decisions',
      '',
      `Recommended: ${formatTelegramNumber(summary.recommendedCount)}`,
      `Inventory: ${formatTelegramNumber(summary.inventoryCount)}`,
      `Supplier: ${formatTelegramNumber(summary.supplierCount)}`,
      `Company: ${formatTelegramNumber(summary.companyCount)}`,
      '',
      'Top decisions:',
      ...(lines.length ? lines : ['No strategic decisions with enough evidence.']),
      '',
      'Read only: no business action is executed.'
    ].join('\n');
  }

  private formatDecisionList(title: string, rows: BusinessDecisionDetails[], safetyLine: string) {
    if (!rows.length) return `${title}: no strategic decisions with enough evidence.`;
    return [
      title,
      '',
      ...rows.slice(0, 10).map((row, index) => `${index + 1}. ${this.formatDecisionRow(row)}`),
      '',
      `Read only: ${safetyLine}`
    ].join('\n');
  }

  private formatDecisionDetails(row: BusinessDecisionDetails) {
    return [
      `Decision ${row.id.slice(0, 8)}`,
      `${row.decisionType} | ${row.module} | ${row.status}`,
      row.title,
      '',
      row.problemSummary,
      '',
      `Impact: ${formatTelegramNumber(row.impactScore)} | Risk: ${formatTelegramNumber(row.riskScore)} | Confidence: ${formatTelegramNumber(row.confidenceScore)}%`,
      '',
      'Options:',
      ...row.options.map((option, index) => `${index + 1}. ${option.optionName}${option.recommended ? ' (recommended)' : ''} | impact ${formatTelegramNumber(option.impactScore)} | risk ${formatTelegramNumber(option.riskScore)}\n   ${option.summary}`),
      '',
      'No business action is executed.'
    ].join('\n');
  }

  private formatDecisionRow(row: BusinessDecisionDetails) {
    const option = row.options.find((item) => item.id === row.recommendedOptionId || item.recommended) ?? row.options[0] ?? null;
    return `${row.id.slice(0, 8)} | ${row.decisionType} | ${row.module} | impact ${formatTelegramNumber(row.impactScore)} | risk ${formatTelegramNumber(row.riskScore)} | confidence ${formatTelegramNumber(row.confidenceScore)}% | ${row.title.slice(0, 60)}${option ? ` | option ${option.optionName}` : ''}`;
  }

  private executeDecisionDetailsCommand(args: string[]): CommandResult {
    const decisionId = String(args[0] ?? '').trim();
    if (!decisionId) return { text: 'Use: /decision <id>' };
    try {
      const decision = this.businessDecisionService.getDecision(decisionId);
      if (!decision) return { text: 'Decision not found.' };
      return { text: this.formatDecisionDetails(decision) };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message.includes('ambiguous')) return { text: 'Decision id is ambiguous. Use the full id.' };
      return { text: 'Decision not found.' };
    }
  }

  private executePlanDecisionCommand(args: string[], role: TelegramRole): CommandResult {
    if (!this.isPrivilegedTelegramRole(role)) {
      return { text: TelegramMessageBuilder.formatForbiddenMessage() };
    }
    const decisionId = String(args[0] ?? '').trim();
    if (!decisionId) return { text: 'Use: /plan_decision <id>' };
    try {
      const result = this.businessDecisionService.convertDecisionToAssistantPlan(decisionId);
      return {
        text: [
          'Decision converted to assistant plan only.',
          `decision: ${result.decision.id.slice(0, 8)}`,
          `plan: ${result.plan.id.slice(0, 8)}`,
          '',
          'No draft, approval request, or business execution was created.'
        ].join('\n')
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message.includes('ambiguous')) return { text: 'Decision id is ambiguous. Use the full id.' };
      return { text: 'Decision not found.' };
    }
  }

  private formatWorkforceSummary() {
    const summary = this.workforceIntelligenceService.getWorkforceSummary();
    return [
      'Workforce Intelligence',
      '',
      `Employees: ${formatTelegramNumber(summary.employeeCount)}`,
      `Top performer: ${summary.topPerformer ? this.formatWorkforceEmployee(summary.topPerformer) : '-'}`,
      `Low performer: ${summary.lowPerformer ? this.formatWorkforceEmployee(summary.lowPerformer) : '-'}`,
      `Attendance risks: ${formatTelegramNumber(summary.attendanceRiskCount)}`,
      `Payroll risks: ${formatTelegramNumber(summary.payrollRiskCount)}`,
      `Active alerts: ${formatTelegramNumber(summary.activeAlertsCount)}`,
      `Active recommendations: ${formatTelegramNumber(summary.activeRecommendationsCount)}`,
      `Recommended decisions: ${formatTelegramNumber(summary.recommendedDecisionsCount)}`,
      '',
      summary.safetyNote
    ].join('\n');
  }

  private formatWorkforceEmployees(title: string, rows: ReturnType<WorkforceIntelligenceService['listTopPerformers']>, safetyLine: string) {
    if (!rows.length) return `${title}: لا توجد بيانات موظفين كافية حاليًا.`;
    return [
      title,
      '',
      ...rows.map((row, index) => `${index + 1}. ${this.formatWorkforceEmployee(row)}`),
      '',
      `قراءة فقط: ${safetyLine}`
    ].join('\n');
  }

  private formatWorkforceEmployee(row: ReturnType<WorkforceIntelligenceService['listTopPerformers']>[number]) {
    return `${row.employeeName} | أداء ${formatTelegramNumber(row.performanceScore)} | حضور ${formatTelegramNumber(row.attendanceScore)} | ثقة ${formatTelegramNumber(row.trustScore)} | خطر ${formatTelegramNumber(row.riskScore)}`;
  }

  private formatWorkforceRecommendations(title: string, rows: WorkforceRecommendationRecord[], safetyLine: string) {
    if (!rows.length) return `${title}: لا توجد توصيات نشطة حاليًا.`;
    return [
      title,
      '',
      ...rows.map((row, index) => `${index + 1}. ${row.id.slice(0, 8)} | ${row.recommendationType} | ${row.priority} | ${row.title} | تأثير ${formatTelegramNumber(row.impactScore)} | استعجال ${formatTelegramNumber(row.urgencyScore)}`),
      '',
      `قراءة فقط: ${safetyLine}`
    ].join('\n');
  }

  private formatWorkforceAlerts(title: string, rows: WorkforceAlertRecord[], safetyLine: string) {
    if (!rows.length) return `${title}: لا توجد تنبيهات نشطة حاليًا.`;
    return [
      title,
      '',
      ...rows.map((row, index) => `${index + 1}. ${row.id.slice(0, 8)} | ${row.alertType} | ${row.severity} | ${row.title} | ${row.status}`),
      '',
      `قراءة فقط: ${safetyLine}`
    ].join('\n');
  }

  private formatWorkforceDecisions(title: string, rows: WorkforceDecisionRecord[], safetyLine: string) {
    if (!rows.length) return `${title}: لا توجد قرارات مقترحة حاليًا.`;
    return [
      title,
      '',
      ...rows.map((row, index) => `${index + 1}. ${row.id.slice(0, 8)} | ${row.decisionType} | تأثير ${formatTelegramNumber(row.impactScore)} | خطر ${formatTelegramNumber(row.riskScore)} | ${row.title}`),
      '',
      `قراءة فقط: ${safetyLine}`
    ].join('\n');
  }

  private formatWorkforceRisks() {
    const attendance = this.workforceIntelligenceService.listAttendanceRisks(5);
    const payroll = this.workforceIntelligenceService.listPayrollRisks(5);
    return [
      'Workforce Risks',
      '',
      'Attendance:',
      ...(attendance.length ? attendance.map((row, index) => `${index + 1}. ${row.employeeName} | absence ${row.absenceRisk} | performance ${row.performanceDropRisk} | confidence ${formatTelegramNumber(row.forecastConfidence)}%`) : ['لا توجد مخاطر حضور واضحة.']),
      '',
      'Payroll:',
      ...(payroll.length ? payroll.map((row, index) => `${index + 1}. ${row.employeeName} | payroll ${row.payrollRisk} | confidence ${formatTelegramNumber(row.forecastConfidence)}%`) : ['لا توجد مخاطر رواتب واضحة.']),
      '',
      'قراءة فقط: لا يتم صرف رواتب أو خصومات أو مكافآت تلقائيًا.'
    ].join('\n');
  }

  private executePlanStaffDecisionCommand(args: string[], role: TelegramRole): CommandResult {
    if (!this.isPrivilegedTelegramRole(role)) {
      return { text: TelegramMessageBuilder.formatForbiddenMessage() };
    }
    const decisionId = String(args[0] ?? '').trim();
    if (!decisionId) return { text: 'استخدم: /plan_staff_decision <id>' };
    try {
      const result = this.workforceIntelligenceService.convertDecisionToAssistantPlan(decisionId);
      return {
        text: [
          'تم تحويل قرار الموظف إلى خطة آمنة فقط.',
          `decision: ${result.decision.id.slice(0, 8)}`,
          `plan: ${result.plan.id.slice(0, 8)}`,
          '',
          'لم يتم إنشاء مسودة أو موافقة أو راتب أو حركة مالية.'
        ].join('\n')
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message.includes('ambiguous')) return { text: 'المعرف غير كافٍ، استخدم المعرف الكامل.' };
      return { text: 'لم أجد قرار موظف بهذا المعرف.' };
    }
  }

  private formatCustomerSummary() {
    const summary = this.customerIntelligenceService.getCustomerSummary();
    return [
      'Customer Intelligence',
      '',
      `Customers: ${formatTelegramNumber(summary.customerCount)}`,
      `Top customer: ${summary.topCustomer ? this.formatCustomerRow(summary.topCustomer) : '-'}`,
      `VIP customers: ${formatTelegramNumber(summary.vipCustomersCount)}`,
      `Churn risks: ${formatTelegramNumber(summary.churnRiskCount)}`,
      `Reactivation candidates: ${formatTelegramNumber(summary.reactivationCandidateCount)}`,
      `Active alerts: ${formatTelegramNumber(summary.activeAlertsCount)}`,
      `Active recommendations: ${formatTelegramNumber(summary.activeRecommendationsCount)}`,
      `Recommended decisions: ${formatTelegramNumber(summary.recommendedDecisionsCount)}`,
      '',
      summary.safetyNote
    ].join('\n');
  }

  private formatCustomerRows(title: string, rows: ReturnType<CustomerIntelligenceService['listTopCustomers']>, safetyLine: string) {
    if (!rows.length) return `${title}: لا توجد بيانات عملاء كافية حاليًا.`;
    return [
      title,
      '',
      ...rows.map((row, index) => `${index + 1}. ${this.formatCustomerRow(row)}`),
      '',
      `قراءة فقط: ${safetyLine}`
    ].join('\n');
  }

  private formatCustomerRow(row: ReturnType<CustomerIntelligenceService['listTopCustomers']>[number]) {
    return `${row.customerName} | مبيعات ${formatTelegramNumber(row.totalSales)} | فواتير ${formatTelegramNumber(row.invoicesCount)} | VIP ${formatTelegramNumber(row.vipScore)} | توقف ${formatTelegramNumber(row.churnScore)}`;
  }

  private formatCustomerChurnRisks() {
    const rows = this.customerIntelligenceService.listChurnRisks(10);
    if (!rows.length) return 'لا توجد مخاطر توقف عملاء واضحة حاليًا.';
    const memory = new Map(this.customerIntelligenceService.listCustomerMemory({ limit: 1000 }).map((row) => [row.customerId, row]));
    return [
      'العملاء المعرضون للتوقف',
      '',
      ...rows.map((row, index) => {
        const customer = memory.get(row.customerId);
        return `${index + 1}. ${customer?.customerName ?? row.customerId} | churn ${formatTelegramPercent(row.churnProbability)} | reactivation ${formatTelegramPercent(row.reactivationProbability)} | confidence ${formatTelegramNumber(row.forecastConfidence)}%`;
      }),
      '',
      'قراءة فقط: لا يتم إرسال WhatsApp أو إنشاء Campaign.'
    ].join('\n');
  }

  private formatCustomerRecommendations(title: string, rows: CustomerRecommendationRecord[], safetyLine: string) {
    if (!rows.length) return `${title}: لا توجد توصيات نشطة حاليًا.`;
    return [
      title,
      '',
      ...rows.map((row, index) => `${index + 1}. ${row.id.slice(0, 8)} | ${row.recommendationType} | ${row.priority} | ${row.title} | impact ${formatTelegramNumber(row.impactScore)} | urgency ${formatTelegramNumber(row.urgencyScore)}`),
      '',
      `قراءة فقط: ${safetyLine}`
    ].join('\n');
  }

  private formatCustomerDecisions(title: string, rows: CustomerDecisionRecord[], safetyLine: string) {
    if (!rows.length) return `${title}: لا توجد قرارات مقترحة حاليًا.`;
    return [
      title,
      '',
      ...rows.map((row, index) => `${index + 1}. ${row.id.slice(0, 8)} | ${row.decisionType} | impact ${formatTelegramNumber(row.impactScore)} | risk ${formatTelegramNumber(row.riskScore)} | ${row.title}`),
      '',
      `قراءة فقط: ${safetyLine}`
    ].join('\n');
  }

  private executePlanCustomerDecisionCommand(args: string[], role: TelegramRole): CommandResult {
    if (!this.isPrivilegedTelegramRole(role)) {
      return { text: TelegramMessageBuilder.formatForbiddenMessage() };
    }
    const decisionId = String(args[0] ?? '').trim();
    if (!decisionId) return { text: 'استخدم: /plan_customer_decision <id>' };
    try {
      const result = this.customerIntelligenceService.convertDecisionToAssistantPlan(decisionId);
      return {
        text: [
          'تم تحويل قرار العميل إلى خطة آمنة فقط.',
          `decision: ${result.decision.id.slice(0, 8)}`,
          `plan: ${result.plan.id.slice(0, 8)}`,
          '',
          'لم يتم إنشاء مسودة أو موافقة أو WhatsApp أو Campaign أو Sale.'
        ].join('\n')
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message.includes('ambiguous')) return { text: 'المعرف غير كافٍ، استخدم المعرف الكامل.' };
      return { text: 'لم أجد قرار عميل بهذا المعرف.' };
    }
  }

  private formatMarketingIntelligenceSummary() {
    const summary = this.marketingIntelligenceService.getMarketingSummary();
    return [
      'Marketing Intelligence',
      '',
      `Audience segments: ${formatTelegramNumber(summary.audienceCount)} / ${formatTelegramNumber(summary.audienceSegmentsCount)}`,
      `Best audience: ${summary.bestAudience ? this.formatMarketingAudienceRow(summary.bestAudience) : '-'}`,
      `Dormant segment: ${summary.dormantSegment ? this.formatMarketingAudienceRow(summary.dormantSegment) : '-'}`,
      `VIP segment: ${summary.vipSegment ? this.formatMarketingAudienceRow(summary.vipSegment) : '-'}`,
      `Opportunities: ${formatTelegramNumber(summary.opportunitiesCount)}`,
      `Recommendations: ${formatTelegramNumber(summary.recommendationsCount)}`,
      `Alerts: ${formatTelegramNumber(summary.alertsCount)}`,
      `Decisions: ${formatTelegramNumber(summary.decisionsCount)}`,
      `Data quality: ${formatTelegramNumber(summary.dataQualitySummary.data_quality_score)} | confidence ${formatTelegramNumber(summary.dataQualitySummary.average_confidence)} | customers ${formatTelegramNumber(summary.dataQualitySummary.customer_count)}`,
      summary.dataQualityWarning ? `Warning: ${summary.dataQualityWarning}` : '',
      '',
      summary.safetyNote
    ].filter(Boolean).join('\n');
  }

  private formatMarketingAudiences() {
    const rows = this.marketingIntelligenceService.listAudienceSegments({ limit: 20 });
    if (!rows.length) return 'Marketing audiences: لا توجد شرائح جمهور بعد.';
    return [
      'Marketing Audiences',
      '',
      ...rows.map((row, index) => `${index + 1}. ${this.formatMarketingAudienceRow(row)}`),
      '',
      'قراءة فقط: لا يتم تعديل العملاء أو إنشاء حملات.'
    ].join('\n');
  }

  private formatMarketingAudienceRow(row: ReturnType<MarketingIntelligenceService['listAudienceSegments']>[number]) {
    return `${row.segmentKey} | ${row.segmentName} | customers ${formatTelegramNumber(row.customerCount)} | value ${formatTelegramNumber(row.estimatedValue)} | confidence ${formatTelegramNumber(row.confidenceScore)} | quality ${formatTelegramNumber(row.dataQualityScore)}`;
  }

  private formatMarketingOpportunities(title: string, rows: MarketingOpportunityRecord[], safetyLine: string) {
    if (!rows.length) return `${title}: لا توجد فرص نشطة حاليًا.`;
    return [
      title,
      '',
      ...rows.map((row, index) => `${index + 1}. ${row.id.slice(0, 8)} | ${row.opportunityType} | ${row.priority} | ${row.title} | reach ${formatTelegramNumber(row.estimatedReach)} | value ${formatTelegramNumber(row.estimatedValue)} | confidence ${formatTelegramNumber(row.confidenceScore)}`),
      '',
      `قراءة فقط: ${safetyLine}`
    ].join('\n');
  }

  private formatMarketingRecommendations(title: string, rows: MarketingRecommendationRecord[], safetyLine: string) {
    if (!rows.length) return `${title}: لا توجد توصيات نشطة حاليًا.`;
    return [
      title,
      '',
      ...rows.map((row, index) => `${index + 1}. ${row.id.slice(0, 8)} | ${row.recommendationType} | ${row.priority} | ${row.title} | impact ${formatTelegramNumber(row.impactScore)} | urgency ${formatTelegramNumber(row.urgencyScore)} | confidence ${formatTelegramNumber(row.confidenceScore)}`),
      '',
      `قراءة فقط: ${safetyLine}`
    ].join('\n');
  }

  private formatMarketingAlerts(title: string, rows: MarketingAlertRecord[], safetyLine: string) {
    if (!rows.length) return `${title}: لا توجد تنبيهات نشطة حاليًا.`;
    return [
      title,
      '',
      ...rows.map((row, index) => `${index + 1}. ${row.id.slice(0, 8)} | ${row.alertType} | ${row.severity} | ${row.title} | ${row.status}`),
      '',
      `قراءة فقط: ${safetyLine}`
    ].join('\n');
  }

  private formatMarketingDecisions(title: string, rows: MarketingDecisionRecord[], safetyLine: string) {
    if (!rows.length) return `${title}: لا توجد قرارات مقترحة حاليًا.`;
    return [
      title,
      '',
      ...rows.map((row, index) => `${index + 1}. ${row.id.slice(0, 8)} | ${row.decisionType} | impact ${formatTelegramNumber(row.impactScore)} | risk ${formatTelegramNumber(row.riskScore)} | confidence ${formatTelegramNumber(row.confidenceScore)} | ${row.title}`),
      '',
      `قراءة فقط: ${safetyLine}`
    ].join('\n');
  }

  private executePlanMarketingOpportunityCommand(args: string[], role: TelegramRole): CommandResult {
    if (!this.isMarketingPlanRole(role)) {
      return { text: TelegramMessageBuilder.formatForbiddenMessage() };
    }
    const opportunityId = String(args[0] ?? '').trim();
    if (!opportunityId) return { text: 'استخدم: /plan_marketing_opportunity <id>' };
    try {
      const result = this.marketingIntelligenceService.convertOpportunityToAssistantPlan(opportunityId);
      return {
        text: [
          'تم تحويل فرصة التسويق إلى assistant_plan فقط.',
          `opportunity: ${result.opportunity.id.slice(0, 8)}`,
          `plan: ${result.plan.id.slice(0, 8)}`,
          '',
          'لم يتم إنشاء draft أو approval أو campaign أو coupon أو WhatsApp queue.'
        ].join('\n')
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message.includes('ambiguous')) return { text: 'المعرف غير كافٍ، استخدم المعرف الكامل.' };
      return { text: 'لم أجد فرصة تسويق بهذا المعرف.' };
    }
  }

  private executePlanMarketingDecisionCommand(args: string[], role: TelegramRole): CommandResult {
    if (!this.isMarketingPlanRole(role)) {
      return { text: TelegramMessageBuilder.formatForbiddenMessage() };
    }
    const decisionId = String(args[0] ?? '').trim();
    if (!decisionId) return { text: 'استخدم: /plan_marketing_decision <id>' };
    try {
      const result = this.marketingIntelligenceService.convertDecisionToAssistantPlan(decisionId);
      return {
        text: [
          'تم تحويل قرار التسويق إلى assistant_plan فقط.',
          `decision: ${result.decision.id.slice(0, 8)}`,
          `plan: ${result.plan.id.slice(0, 8)}`,
          '',
          'لم يتم إنشاء draft أو approval أو campaign أو coupon أو WhatsApp queue.'
        ].join('\n')
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message.includes('ambiguous')) return { text: 'المعرف غير كافٍ، استخدم المعرف الكامل.' };
      return { text: 'لم أجد قرار تسويق بهذا المعرف.' };
    }
  }

  private formatGraphSummary() {
    const summary = this.businessKnowledgeGraphService.getGraphSummary();
    return [
      'Business Knowledge Graph',
      '',
      `Entities: ${formatTelegramNumber(summary.entitiesCount)}`,
      `Relationships: ${formatTelegramNumber(summary.relationshipsCount)}`,
      `Connected entities: ${formatTelegramNumber(summary.graphHealth.connectedEntities)}`,
      `Isolated entities: ${formatTelegramNumber(summary.graphHealth.isolatedEntities)}`,
      `Avg links/entity: ${formatTelegramNumber(summary.graphHealth.averageRelationshipsPerEntity)}`,
      '',
      'Top connected:',
      ...(summary.topConnectedEntities.length
        ? summary.topConnectedEntities.slice(0, 5).map((row, index) => `${index + 1}. ${this.formatGraphEntityRow(row)} | links ${formatTelegramNumber(row.connectionCount)}`)
        : ['No graph entities available.']),
      '',
      'Read only: no business action is executed.'
    ].join('\n');
  }

  private formatGraphChainList(title: string, rows: BusinessGraphChain[]) {
    if (!rows.length) return `${title}: no connected chains available.`;
    return [
      title,
      '',
      ...rows.slice(0, 5).map((row, index) => `${index + 1}. ${this.formatGraphChainRow(row)}`),
      '',
      'Read only: no purchase, campaign, WhatsApp, stock, or price action is executed.'
    ].join('\n');
  }

  private formatGraphChainRow(row: BusinessGraphChain) {
    const path = row.entities.slice(0, 8).map((entity) => `${entity.entityType}:${entity.entityId.slice(0, 8)}`).join(' -> ');
    return `score ${formatTelegramNumber(row.score)} | ${row.summary}\n   ${path}`;
  }

  private formatGraphEntityRow(row: { entityType: string; entityId: string; title: string; module: string; riskLevel?: string | null; score?: number | null }) {
    return `${row.entityType}:${row.entityId.slice(0, 8)} | ${row.module} | ${row.riskLevel ?? 'none'} | ${row.title.slice(0, 70)}`;
  }

  private formatGraphSubgraph(title: string, graph: BusinessGraphSubgraph) {
    if (!graph.center) return `${title}: not found.`;
    const relationships = graph.relationships.slice(0, 10);
    const entities = graph.entities.filter((entity) => entity.id !== graph.center?.id).slice(0, 8);
    return [
      title,
      '',
      this.formatGraphEntityRow(graph.center),
      graph.center.summary.slice(0, 220),
      '',
      'Relationships:',
      ...(relationships.length
        ? relationships.map((row, index) => `${index + 1}. ${row.source?.entityType}:${row.source?.entityId.slice(0, 8)} ${row.relationshipType} ${row.target?.entityType}:${row.target?.entityId.slice(0, 8)} | strength ${formatTelegramNumber(row.strengthScore)}`)
        : ['No direct relationships.']),
      '',
      'Linked entities:',
      ...(entities.length ? entities.map((row, index) => `${index + 1}. ${this.formatGraphEntityRow(row)}`) : ['No linked entities.']),
      '',
      'Read only: no business action is executed.'
    ].join('\n');
  }

  private executeGraphDetailsCommand(args: string[], entityType: 'decision' | 'product' | 'supplier' | 'root_cause'): CommandResult {
    const id = String(args[0] ?? '').trim();
    if (!id) return { text: `Use: /${entityType}_graph <id>` };
    try {
      const graph =
        entityType === 'decision'
          ? this.businessKnowledgeGraphService.getDecisionGraph(id)
          : entityType === 'product'
            ? this.businessKnowledgeGraphService.getProductGraph(id)
            : entityType === 'supplier'
              ? this.businessKnowledgeGraphService.getSupplierGraph(id)
              : this.businessKnowledgeGraphService.getRootCauseGraph(id);
      return { text: this.formatGraphSubgraph(`${entityType} graph`, graph) };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message.includes('ambiguous')) return { text: 'Graph id is ambiguous. Use the full id.' };
      return { text: 'Graph entity not found.' };
    }
  }

  private executeAckAlertGroupCommand(args: string[], role: TelegramRole): CommandResult {
    if (!this.isPrivilegedTelegramRole(role)) {
      return { text: TelegramMessageBuilder.formatForbiddenMessage() };
    }
    const groupId = String(args[0] ?? '').trim();
    if (!groupId) return { text: 'Use: /ack_alert_group <groupId>' };
    try {
      const group = this.businessAlertPrioritizationService.acknowledgeGroup(groupId);
      return {
        text: [
          'Alert group acknowledged only.',
          this.formatAlertGroupRow(group),
          '',
          'Original alerts were not changed. No business action was executed.'
        ].join('\n')
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message.includes('ambiguous')) return { text: 'Group id is ambiguous. Use the full id.' };
      return { text: 'Alert group not found.' };
    }
  }

  private executeDismissAlertGroupCommand(args: string[], role: TelegramRole): CommandResult {
    if (!this.isPrivilegedTelegramRole(role)) {
      return { text: TelegramMessageBuilder.formatForbiddenMessage() };
    }
    const groupId = String(args[0] ?? '').trim();
    if (!groupId) return { text: 'Use: /dismiss_alert_group <groupId>' };
    try {
      const group = this.businessAlertPrioritizationService.dismissGroup(groupId);
      return {
        text: [
          'Alert group dismissed only.',
          this.formatAlertGroupRow(group),
          '',
          'Original alerts were not changed. No business action was executed.'
        ].join('\n')
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message.includes('ambiguous')) return { text: 'Group id is ambiguous. Use the full id.' };
      return { text: 'Alert group not found.' };
    }
  }

  private executeAckAlertCommand(args: string[], role: TelegramRole): CommandResult {
    if (!this.isPrivilegedTelegramRole(role)) {
      return { text: TelegramMessageBuilder.formatForbiddenMessage() };
    }
    const alertId = String(args[0] ?? '').trim();
    if (!alertId) return { text: 'استخدم: /ack_alert <alertId>' };
    try {
      const alert = this.businessAlertingService.acknowledgeAlert(alertId);
      return {
        text: [
          'تم الاعتراف بالتنبيه فقط.',
          this.formatAlertRow(alert),
          '',
          'لم يتم تنفيذ أي إجراء تجاري.'
        ].join('\n')
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message.includes('ambiguous')) return { text: 'المعرف غير كافٍ، استخدم المعرف الكامل.' };
      return { text: 'لم أجد تنبيه بهذا المعرف.' };
    }
  }

  private executeDismissAlertCommand(args: string[], role: TelegramRole): CommandResult {
    if (!this.isPrivilegedTelegramRole(role)) {
      return { text: TelegramMessageBuilder.formatForbiddenMessage() };
    }
    const alertId = String(args[0] ?? '').trim();
    if (!alertId) return { text: 'استخدم: /dismiss_alert <alertId>' };
    try {
      const alert = this.businessAlertingService.dismissAlert(alertId);
      return {
        text: [
          'تم تجاهل التنبيه فقط.',
          this.formatAlertRow(alert),
          '',
          'لم يتم تنفيذ أي إجراء تجاري.'
        ].join('\n')
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message.includes('ambiguous')) return { text: 'المعرف غير كافٍ، استخدم المعرف الكامل.' };
      return { text: 'لم أجد تنبيه بهذا المعرف.' };
    }
  }

  private formatForecastSummary() {
    const summary = this.businessForecastService.getForecastSummary();
    return [
      'ملخص التوقعات',
      '',
      `منتجات متوقع نفادها: ${formatTelegramNumber(summary.stockoutLikelyCount)}`,
      `منتجات معرضة للركود: ${formatTelegramNumber(summary.deadStockHighCount)}`,
      `عملاء معرضون للتوقف: ${formatTelegramNumber(summary.customerChurnHighCount)}`,
      `موردون مناسبون للشراء القادم: ${formatTelegramNumber(summary.supplierRecommendedCount)}`,
      `مخاطر أداء الموظفين: ${formatTelegramNumber(summary.staffRiskCount)}`,
      `آخر تحديث: ${formatTelegramDate(summary.updatedAt)}`,
      '',
      'قراءة فقط: لم يتم تنفيذ أي إجراء.'
    ].join('\n');
  }

  private formatStockoutForecast() {
    const rows = this.businessForecastService.listStockoutForecasts({ limit: 10 });
    if (!rows.length) return 'لا توجد توقعات نفاد مخزون متاحة حاليًا.';
    return [
      'المنتجات المتوقع نفادها:',
      ...rows.map((row) => {
        const days = row.daysToStockout === null ? 'غير متاح' : formatTelegramNumber(row.daysToStockout);
        return `• ${(row.productName ?? row.productId).slice(0, 50)} | مخزون ${formatTelegramNumber(row.stockQty)} | أيام ${days} | احتمال ${formatTelegramPercent(row.stockoutProbability)}`;
      }),
      '',
      'لا يوجد طلب شراء أو تعديل مخزون.'
    ].join('\n');
  }

  private formatDeadStockForecast() {
    const rows = this.businessForecastService.listDeadStockForecasts({ limit: 10 });
    if (!rows.length) return 'لا توجد توقعات ركود متاحة حاليًا.';
    return [
      'المنتجات المتوقع ركودها:',
      ...rows.map((row) => `• ${(row.productName ?? row.productId).slice(0, 50)} | احتمال ${formatTelegramPercent(row.deadStockProbability)} | متوسط يومي ${formatTelegramNumber(row.avgDailyQty30d)}`),
      '',
      'لا يتم إنشاء حملة أو خصم أو تعديل سعر.'
    ].join('\n');
  }

  private formatCustomerChurnForecast() {
    const rows = this.businessForecastService.listCustomerChurnForecasts({ limit: 10 });
    if (!rows.length) return 'لا توجد توقعات توقف عملاء متاحة حاليًا.';
    return [
      `العملاء المعرضون للتوقف (${rows.length}):`,
      ...rows.map((row) => `• ${(row.customerName ?? row.customerId).slice(0, 50)} | ${row.segment ?? 'غير متاح'} | مخاطر ${formatTelegramPercent(row.churnRisk)} | صحة ${formatTelegramNumber(row.customerHealthScore)}`),
      '',
      'لا يتم إنشاء حملة ولا إرسال WhatsApp.'
    ].join('\n');
  }

  private formatSupplierForecast() {
    const rows = this.businessForecastService.listSupplierForecasts({ limit: 10 });
    if (!rows.length) return 'لا توجد توقعات موردين متاحة حاليًا.';
    return [
      'تقييم الموردين:',
      ...rows.map((row) => `• ${(row.supplierName ?? row.supplierId).slice(0, 50)} | مخاطر ${row.riskLevel ?? 'غير متاح'} | توصية ${formatTelegramPercent(row.purchaseRecommendationScore)} | اعتماد ${formatTelegramPercent(row.dependencyScore)}`),
      '',
      'لا يتم إنشاء طلب شراء.'
    ].join('\n');
  }

  private formatRecommendationSummary() {
    const summary = this.businessRecommendationService.getRecommendationSummary();
    const lines = summary.topRecommendations.map((row, index) => `${index + 1}. ${this.formatRecommendationRow(row)}`);
    return [
      'ملخص التوصيات العملية',
      '',
      `التوصيات النشطة: ${formatTelegramNumber(summary.activeCount)}`,
      `حرجة: ${formatTelegramNumber(summary.criticalCount)}`,
      `تأثير مرتفع: ${formatTelegramNumber(summary.highImpactCount)}`,
      `استعجال مرتفع: ${formatTelegramNumber(summary.highUrgencyCount)}`,
      `قيمة تقديرية: ${formatTelegramNumber(summary.estimatedValueTotal)} جنيه`,
      '',
      'أهم التوصيات:',
      ...(lines.length ? lines : ['لا توجد توصيات نشطة حاليًا.']),
      '',
      'قراءة فقط: لا يتم تنفيذ أي Business Action.'
    ].join('\n');
  }

  private formatRecommendationList(title: string, rows: BusinessRecommendationRecord[], safetyLine: string) {
    if (!rows.length) return `${title}: لا توجد توصيات نشطة حاليًا.`;
    return [
      title,
      '',
      ...rows.map((row, index) => `${index + 1}. ${this.formatRecommendationRow(row)}`),
      '',
      `قراءة فقط: ${safetyLine}`
    ].join('\n');
  }

  private formatRecommendationRow(row: BusinessRecommendationRecord) {
    return `${row.id.slice(0, 8)} | ${row.recommendationType} | ${row.priority} | ${row.title.slice(0, 60)} | استعجال ${formatTelegramNumber(row.urgencyScore)} | ثقة ${formatTelegramNumber(row.confidenceScore)}%`;
  }

  private executePlanRecommendationCommand(args: string[], role: TelegramRole): CommandResult {
    if (!this.isPrivilegedTelegramRole(role)) {
      return { text: TelegramMessageBuilder.formatForbiddenMessage() };
    }
    const recommendationId = String(args[0] ?? '').trim();
    if (!recommendationId) {
      return { text: 'استخدم: /plan_recommendation <recommendationId>' };
    }
    try {
      const result = this.businessRecommendationService.convertRecommendationToAssistantPlan(recommendationId);
      return {
        text: [
          'تم تحويل التوصية إلى خطة آمنة فقط.',
          `recommendation: ${result.recommendation.id.slice(0, 8)}`,
          `plan: ${result.plan.id.slice(0, 8)}`,
          `planType: ${result.plan.planType}`,
          '',
          'لم يتم إنشاء مسودة أو طلب موافقة أو تنفيذ أي إجراء.'
        ].join('\n')
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message.includes('ambiguous')) return { text: 'المعرف غير كافٍ، استخدم المعرف الكامل.' };
      return { text: 'لم أجد توصية بهذا المعرف.' };
    }
  }

  private formatAnomalySummary() {
    const summary = this.businessAnomalyService.getAnomalySummary();
    const lines = summary.topAnomalies.map((row, index) => `${index + 1}. ${this.formatAnomalyRow(row)}`);
    return [
      'ملخص الحالات غير الطبيعية',
      '',
      `النشطة: ${formatTelegramNumber(summary.activeCount)}`,
      `حرجة: ${formatTelegramNumber(summary.criticalCount)}`,
      `عالية: ${formatTelegramNumber(summary.highCount)}`,
      `جديدة: ${formatTelegramNumber(summary.newCount)}`,
      `آخر رصد: ${formatTelegramDate(summary.latestDetectedAt)}`,
      '',
      'أهم الحالات:',
      ...(lines.length ? lines : ['لا توجد حالات غير طبيعية نشطة حالياً.']),
      '',
      'قراءة فقط: لا يتم تنفيذ أي Business Action.'
    ].join('\n');
  }

  private formatAnomalyList(title: string, rows: BusinessAnomalyRecord[], safetyLine: string) {
    if (!rows.length) return `${title}: لا توجد حالات نشطة حالياً.`;
    return [
      title,
      '',
      ...rows.map((row, index) => `${index + 1}. ${this.formatAnomalyRow(row)}`),
      '',
      `قراءة فقط: ${safetyLine}`
    ].join('\n');
  }

  private formatAnomalyRow(row: BusinessAnomalyRecord) {
    const entity = row.entityId ? ` | ${row.entityType ?? 'entity'} ${String(row.entityId).slice(0, 8)}` : '';
    return `${row.id.slice(0, 8)} | ${row.anomalyType} | ${row.severity}${entity} | ${row.title.slice(0, 60)} | ثقة ${formatTelegramNumber(row.confidenceScore)}%`;
  }

  private executeRecommendAnomalyCommand(args: string[], role: TelegramRole): CommandResult {
    if (!this.isPrivilegedTelegramRole(role)) {
      return { text: TelegramMessageBuilder.formatForbiddenMessage() };
    }
    const anomalyId = String(args[0] ?? '').trim();
    if (!anomalyId) {
      return { text: 'استخدم: /recommend_anomaly <anomalyId>' };
    }
    try {
      const result = this.businessAnomalyService.convertAnomalyToRecommendation(anomalyId);
      return {
        text: [
          'تم تحويل المشكلة إلى توصية آمنة فقط.',
          `anomaly: ${result.anomaly.id.slice(0, 8)}`,
          `recommendation: ${result.recommendationId.slice(0, 8)}`,
          '',
          'لم يتم إنشاء خطة أو مسودة أو طلب موافقة أو تنفيذ أي إجراء.'
        ].join('\n')
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message.includes('ambiguous')) return { text: 'المعرف غير كافٍ، استخدم المعرف الكامل.' };
      return { text: 'لم أجد مشكلة بهذا المعرف.' };
    }
  }

  private isPrivilegedTelegramRole(role: TelegramRole) {
    return role === 'owner' || role === 'admin';
  }

  private isMarketingPlanRole(role: TelegramRole) {
    return role === 'owner' || role === 'admin' || role === 'marketing';
  }

  private async executeDraftsCommand(chatId: string, args: string[], role: TelegramRole): Promise<CommandResult> {
    if (!this.tableExists('assistant_drafts')) {
      return { text: 'هذه الميزة غير متاحة حاليا. لم يتم تهيئة جدول المسودات.' };
    }

    const statusFilter = args.length > 0 ? args[0] : null;
    const validStatuses = ['draft', 'approval_requested', 'approved', 'rejected', 'cancelled', 'expired'];
    const status = statusFilter && validStatuses.includes(statusFilter) ? statusFilter : null;

    try {
      const rows = this.isPrivilegedTelegramRole(role)
        ? this.assistantDraftService.listDrafts({ status: status as any, limit: 5, offset: 0 })
        : status
          ? this.assistantDraftService.getDraftsByChat(chatId, 5, status as any)
          : this.assistantDraftService.getDraftsByChat(chatId, 5);

      if (!rows.length) {
        const statusText = status ? ` بحالة ${status}` : '';
        return { text: `لا توجد مسودات${statusText}. استخدم /ask لطلب إنشاء مسودة.` };
      }

      const statusHeader = status ? ` (${status})` : '';
      const lines = rows.map((row) => {
        const id = row.id.slice(0, 8);
        return `• ${id} | ${row.draftType} | ${row.status} | ${row.summary.slice(0, 60)}`;
      });

      return {
        text: [`آخر ${rows.length} مسودة${statusHeader}:`, ...lines].join('\n')
      };
    } catch (error) {
      return { text: `خطأ: ${sanitizeError(error)}` };
    }
  }

  private async executePlansCommand(chatId: string, _args: string[], role: TelegramRole): Promise<CommandResult> {
    if (!this.tableExists('assistant_plans')) {
      return { text: 'ميزة الخطط غير متاحة حاليًا. لم يتم تهيئة جدول الخطط.' };
    }

    try {
      const plans = this.isPrivilegedTelegramRole(role)
        ? this.assistantPlanningService.listPlans({ limit: 5, offset: 0 })
        : this.assistantPlanningService.listPlans({ chatId, channel: 'telegram', limit: 5, offset: 0 });
      if (!plans.length) {
        return { text: 'لا توجد خطط تشغيلية حديثة. استخدم /ask لطلب خطة آمنة.' };
      }

      const lines = plans.map((plan) => {
        const draft = plan.linkedDraftId ? ` | draft ${plan.linkedDraftId.slice(0, 8)}` : '';
        return `• ${plan.id.slice(0, 8)} | ${plan.planType} | ${plan.status}${draft} | ${plan.summary.slice(0, 70)}`;
      });
      return { text: ['آخر 5 خطط تشغيلية:', ...lines].join('\n') };
    } catch (error) {
      return { text: `خطأ: ${sanitizeError(error)}` };
    }
  }

  private async executePlanDetailsCommand(args: string[], chatId: string, role: TelegramRole): Promise<CommandResult> {
    const planId = args.join(' ').trim();
    if (!planId) {
      return { text: 'استخدم /plan <planId> لعرض تفاصيل الخطة.' };
    }
    if (!this.tableExists('assistant_plans')) {
      return { text: 'ميزة الخطط غير متاحة حاليًا.' };
    }

    try {
      const plan = this.assistantPlanningService.findPlanByIdPrefix(planId);
      if (!plan) return { text: 'لم أجد خطة بهذا المعرف.' };
      if (!this.isPrivilegedTelegramRole(role) && plan.chatId !== chatId) {
        return { text: 'لم أجد خطة بهذا المعرف.' };
      }
      this.assistantPlanningService.recordPlanViewed(plan.id);
      return { text: this.formatPlanDetails(plan) };
    } catch (error) {
      if (String(error).includes('ambiguous')) {
        return { text: 'المعرف غير كافٍ، استخدم المعرف الكامل.' };
      }
      return { text: `خطأ: ${sanitizeError(error)}` };
    }
  }

  private async executePlanToDraftCommand(args: string[], chatId: string, role: TelegramRole): Promise<CommandResult> {
    const planId = args.join(' ').trim();
    if (!planId) {
      return { text: 'استخدم /plan_to_draft <planId> لإنشاء مسودة من خطة.' };
    }
    if (!this.tableExists('assistant_plans')) {
      return { text: 'ميزة الخطط غير متاحة حاليًا.' };
    }

    try {
      const plan = this.assistantPlanningService.findPlanByIdPrefix(planId);
      if (!plan) return { text: 'لم أجد خطة بهذا المعرف.' };
      if (!this.isPrivilegedTelegramRole(role) && plan.chatId !== chatId) {
        return { text: 'لم أجد خطة بهذا المعرف.' };
      }
      const result = this.assistantPlanningService.planToDraft(plan.id, null);
      const verb = result.created ? 'تم إنشاء مسودة آمنة من الخطة.' : 'هذه الخطة لديها مسودة بالفعل.';
      return {
        text: [
          verb,
          `الخطة: ${result.plan.id.slice(0, 8)}`,
          `المسودة: ${result.draft.id.slice(0, 8)}`,
          `الحالة: ${result.draft.status}`,
          '',
          'الأمر التالي:',
          `/approve_draft ${result.draft.id.slice(0, 8)}`
        ].join('\n')
      };
    } catch (error) {
      if (String(error).includes('ambiguous')) {
        return { text: 'المعرف غير كافٍ، استخدم المعرف الكامل.' };
      }
      return { text: `خطأ: ${sanitizeError(error)}` };
    }
  }

  private formatPlanDetails(plan: AssistantPlanRecord) {
    const confidence = Math.round(plan.confidence * 100);
    const findings = plan.findings.slice(0, 5).map((item, index) => `${index + 1}. ${item}`);
    const recommendations = plan.recommendations.slice(0, 5).map((item, index) => `${index + 1}. ${item}`);
    const nextStep = plan.linkedDraftId ? `/approve_draft ${plan.linkedDraftId.slice(0, 8)}` : `/plan_to_draft ${plan.id.slice(0, 8)}`;
    return [
      '📋 خطة تشغيلية',
      '',
      `المعرف: ${plan.id.slice(0, 8)}`,
      `النوع: ${plan.planType}`,
      `الحالة: ${plan.status}`,
      `المخاطر: ${plan.riskLevel}`,
      `الثقة: ${confidence}%`,
      '',
      'الملخص:',
      plan.summary,
      '',
      'النتائج:',
      ...(findings.length ? findings : ['1. لا توجد نتائج مسجلة.']),
      '',
      'التوصيات:',
      ...(recommendations.length ? recommendations : ['1. المراجعة اليدوية مطلوبة.']),
      '',
      plan.linkedDraftId ? `تم إنشاء مسودة: ${plan.linkedDraftId.slice(0, 8)}` : 'لم يتم إنشاء مسودة بعد.',
      '',
      'الأمر التالي:',
      nextStep
    ].join('\n');
  }

  private async executeApproveDraftCommand(args: string[], chatId: string): Promise<CommandResult> {
    const draftId = args.join(' ').trim();
    if (!draftId) {
      return { text: 'استخدم /approve_draft <draftId> لطلب الموافقة على مسودة.' };
    }

    if (!this.tableExists('assistant_drafts')) {
      return { text: 'هذه الميزة غير متاحة حاليا. لم يتم تهيئة جدول المسودات.' };
    }

    const draft = this.assistantDraftService.findDraftByIdPrefix(draftId);
    if (!draft) {
      return { text: 'لم أجد مسودة بهذا المعرف. تأكد من استخدام المعرف الصحيح.' };
    }

    if (draft.status !== 'draft') {
      return { text: 'يمكن طلب الموافقة فقط على المسودات في حالة draft.' };
    }

    try {
      const approvalRequest = this.assistantDraftService.createApprovalRequestFromDraft(draft.id, null);
      if (!approvalRequest) {
        return { text: 'تعذر إرسال طلب الموافقة. حاول مرة أخرى.' };
      }
      return { text: 'تم إنشاء طلب الموافقة للمسودة. لن يتم تنفيذ أي إجراء قبل الاعتماد.' };
    } catch (error) {
      return { text: `خطأ: ${sanitizeError(error)}` };
    }
  }

  private async executeDraftDetailsCommand(args: string[], chatId: string, role: TelegramRole): Promise<CommandResult> {
    const draftId = args.join(' ').trim();
    if (!draftId) {
      return { text: 'استخدم /draft <draftId> لعرض تفاصيل المسودة.' };
    }

    if (!this.tableExists('assistant_drafts')) {
      return { text: 'هذه الميزة غير متاحة حاليا.' };
    }

    try {
      const draft = this.assistantDraftService.findDraftByIdPrefix(draftId);
      if (!draft) {
        return { text: 'لم أجد مسودة بهذا المعرف.' };
      }

      if (!this.isPrivilegedTelegramRole(role) && draft.chatId !== chatId) {
        return { text: 'Ù„Ù… Ø£Ø¬Ø¯ Ù…Ø³ÙˆØ¯Ø© Ø¨Ù‡Ø°Ø§ Ø§Ù„Ù…Ø¹Ø±Ù.' };
      }
      this.assistantDraftService.recordDraftViewed(draft.id, null);

      const shortId = draft.id.slice(0, 8);
      const createdDate = new Date(draft.createdAt).toLocaleDateString('ar-EG');
      const nextAction =
        draft.status === 'draft'
          ? 'استخدم /approve_draft لطلب الموافقة'
          : draft.status === 'approval_requested'
            ? 'في انتظار قرار الموافقة'
            : draft.status === 'approved'
              ? 'تم الموافقة'
              : 'تم الرفض';

      const details = [
        `🔖 *المعرف:* \`${shortId}\``,
        `📋 *النوع:* ${draft.draftType}`,
        `📊 *الحالة:* ${draft.status}`,
        `📝 *الملخص:* ${draft.summary.slice(0, 100)}`,
        `📅 *التاريخ:* ${createdDate}`,
        `✅ *يحتاج موافقة:* ${draft.approvalRequired ? 'نعم' : 'لا'}`,
        `📨 *تم طلب موافقة:* ${draft.approvalRequestId ? 'نعم' : 'لا'}`,
        `➡️ *الخطوة التالية:* ${nextAction}`
      ];

      if (draft.payload && Object.keys(draft.payload).length > 0) {
        const preferredPayloadKeys = ['generatedPrompt', 'targetSegment', 'basis', 'fromLocation', 'productScope', 'topic', 'safetyNotes', 'originalText'];
        const safePayload = Object.entries(draft.payload)
          .filter(([k]) => !['forbiddenActions'].includes(k))
          .sort(([left], [right]) => {
            const leftIndex = preferredPayloadKeys.includes(left) ? preferredPayloadKeys.indexOf(left) : preferredPayloadKeys.length;
            const rightIndex = preferredPayloadKeys.includes(right) ? preferredPayloadKeys.indexOf(right) : preferredPayloadKeys.length;
            return leftIndex - rightIndex;
          })
          .slice(0, 3)
          .map(([k, v]) => `  • ${k}: ${String(v).slice(0, 50)}`)
          .join('\n');
        if (safePayload) {
          details.push(`\n📦 *البيانات:*\n${safePayload}`);
        }
      }

      return { text: details.join('\n') };
    } catch (error) {
      if (String(error).includes('ambiguous')) {
        return { text: 'المعرف غير كافٍ، استخدم المعرف الكامل.' };
      }
      return { text: `خطأ: ${sanitizeError(error)}` };
    }
  }

  private async executeApproveLastDraftCommand(chatId: string): Promise<CommandResult> {
    if (!this.tableExists('assistant_drafts')) {
      return { text: 'هذه الميزة غير متاحة حاليا.' };
    }

    try {
      const lastDraft = this.assistantDraftService.getLastApprovableDraftForChat(chatId);
      if (!lastDraft) {
        return { text: 'لا توجد مسودات قابلة للموافقة في هذه الحالة.' };
      }

      if (!lastDraft.approvalRequired) {
        return { text: 'آخر مسودة لا تتطلب موافقة.' };
      }

      const approvalRequest = this.assistantDraftService.createApprovalRequestFromDraft(lastDraft.id, null);
      if (!approvalRequest) {
        return { text: 'تعذر إرسال طلب الموافقة. حاول مرة أخرى.' };
      }

      return { text: `تم إنشاء طلب الموافقة للمسودة الأخيرة (${lastDraft.id.slice(0, 8)})` };
    } catch (error) {
      return { text: `خطأ: ${sanitizeError(error)}` };
    }
  }

  private async executeCancelDraftCommand(args: string[], chatId: string, role: TelegramRole): Promise<CommandResult> {
    const draftId = args.join(' ').trim();
    if (!draftId) {
      return { text: 'استخدم /cancel_draft <draftId> لإلغاء مسودة.' };
    }

    if (!this.tableExists('assistant_drafts')) {
      return { text: 'هذه الميزة غير متاحة حاليا.' };
    }

    try {
      const draft = this.assistantDraftService.findDraftByIdPrefix(draftId);
      if (!draft) {
        return { text: 'لم أجد مسودة بهذا المعرف.' };
      }

      if (!this.isPrivilegedTelegramRole(role) && draft.chatId !== chatId) {
        return { text: 'Ù„ÙŠØ³ Ù„Ø¯ÙŠÙƒ ØµÙ„Ø§Ø­ÙŠØ© Ù„Ø¥Ù„ØºØ§Ø¡ Ù‡Ø°Ù‡ Ø§Ù„Ù…Ø³ÙˆØ¯Ø©.' };
      }

      if (draft.status !== 'draft' && draft.status !== 'approval_requested') {
        return { text: `لا يمكن إلغاء مسودة في حالة ${draft.status}` };
      }

      const cancelled = this.assistantDraftService.cancelDraft(draft.id, null);
      if (!cancelled) {
        return { text: 'تعذر إلغاء المسودة.' };
      }

      return { text: `تم إلغاء المسودة (${draft.id.slice(0, 8)})` };
    } catch (error) {
      if (String(error).includes('ambiguous')) {
        return { text: 'المعرف غير كافٍ، استخدم المعرف الكامل.' };
      }
      return { text: `خطأ: ${sanitizeError(error)}` };
    }
  }

  private async executeApprovalMapCommand(args: string[], chatId: string, role: TelegramRole): Promise<CommandResult> {
    const approvalId = args.join(' ').trim();
    if (!approvalId) return { text: 'استخدم /approval_map <approvalId> لعرض التعيين.' };
    try {
      const mapping = this.approvalMappingService.getMappingByApprovalRequest(approvalId);
      if (!mapping) return { text: 'لا يوجد تعيين مرتبط بهذا الطلب أو لم يتم توليد تعيين بعد.' };
      const lines = [
        `معرف التعيين: ${mapping.id.slice(0,8)}`,
        `نوع الإجراء: ${mapping.actionType ?? 'N/A'}`,
        `وضع التنفيذ: ${mapping.executionMode ?? 'N/A'}`,
        `الحالة: ${mapping.status}`,
        `السبب: ${mapping.reason ?? '-'}`
      ];
      return { text: lines.join('\n') };
    } catch (error) {
      return { text: `خطأ: ${sanitizeError(error)}` };
    }
  }

  private async executeMappingsCommand(chatId: string, role: TelegramRole): Promise<CommandResult> {
    try {
      if (!this.isPrivilegedTelegramRole(role)) {
        return { text: 'غير مصرح. هذه الوظيفة للمشرفين فقط.' };
      }
      const rows = this.approvalMappingService.listMappings(5);
      if (!rows.length) return { text: 'لا توجد تعيينات حتى الآن.' };
      const lines = rows.map((r) => `• ${r.id.slice(0,8)} | ${r.draftType ?? 'unknown'} | ${r.executionMode ?? 'N/A'} | ${r.status}`);
      return { text: ['آخر 5 تعيينات:', ...lines].join('\n') };
    } catch (error) {
      return { text: `خطأ: ${sanitizeError(error)}` };
    }
  }

  private async executeExportMappingCommand(args: string[], chatId: string, role: TelegramRole): Promise<CommandResult> {
    const mappingId = args.join(' ').trim();
    if (!mappingId) return { text: 'استخدم /export_mapping <mappingId> لتصدير النتيجة للملفات القابلة للتصدير.' };
    if (!this.isPrivilegedTelegramRole(role)) return { text: 'غير مصرح. المطلوب owner أو admin.' };
    try {
      const mapping = this.approvalMappingService.getMapping(mappingId);
      if (!mapping) return { text: 'لم أجد تعيينًا بهذا المعرف.' };
      if (String(mapping.executionMode) !== 'read_only_export') return { text: 'هذا التعيين ليس من نوع read_only_export.' };
      const exported = this.approvalMappingService.exportReadOnlyResult(mappingId);
      return { text: `تم تصدير المحتوى:\n${exported}` };
    } catch (error) {
      return { text: `خطأ: ${sanitizeError(error)}` };
    }
  }

  private async executeHandoffsCommand(role: TelegramRole): Promise<CommandResult> {
    if (!this.isPrivilegedTelegramRole(role)) {
      return { text: 'غير مصرح. هذه الوظيفة للمدير أو المالك فقط.' };
    }
    if (!this.tableExists('manual_execution_handoffs')) {
      return { text: 'ميزة التسليم اليدوي غير متاحة حاليا. لم يتم تطبيق migration بعد.' };
    }

    try {
      const handoffs = this.manualExecutionHandoffService.listHandoffs({ limit: 5, offset: 0 });
      if (!handoffs.length) return { text: 'لا توجد handoffs حتى الآن.' };
      const lines = handoffs.map((handoff) => {
        return `• ${handoff.id.slice(0, 8)} | ${handoff.handoffType} | ${handoff.status} | ${handoff.targetModule} | ${handoff.summary.slice(0, 60)}`;
      });
      return { text: ['آخر 5 handoffs للتنفيذ اليدوي:', ...lines].join('\n') };
    } catch (error) {
      return { text: `خطأ: ${sanitizeError(error)}` };
    }
  }

  private async executeHandoffDetailsCommand(args: string[], role: TelegramRole): Promise<CommandResult> {
    const handoffId = args.join(' ').trim();
    if (!handoffId) return { text: 'استخدم /handoff <id> لعرض تفاصيل التسليم اليدوي.' };
    if (!this.isPrivilegedTelegramRole(role)) {
      return { text: 'غير مصرح. هذه الوظيفة للمدير أو المالك فقط.' };
    }
    if (!this.tableExists('manual_execution_handoffs')) {
      return { text: 'ميزة التسليم اليدوي غير متاحة حاليا.' };
    }

    try {
      const handoff = this.manualExecutionHandoffService.findHandoffByIdPrefix(handoffId);
      if (!handoff) return { text: 'لم أجد handoff بهذا المعرف.' };
      return { text: this.formatHandoffDetails(handoff) };
    } catch (error) {
      if (String(error).includes('ambiguous')) {
        return { text: 'المعرف غير كاف، استخدم المعرف الكامل.' };
      }
      return { text: `خطأ: ${sanitizeError(error)}` };
    }
  }

  private async executePrepareHandoffCommand(args: string[], role: TelegramRole): Promise<CommandResult> {
    const mappingInput = args.join(' ').trim();
    if (!mappingInput) return { text: 'استخدم /prepare_handoff <mappingId> لتجهيز handoff يدوي من mapping.' };
    if (!this.isPrivilegedTelegramRole(role)) {
      return { text: 'غير مصرح. هذه الوظيفة للمدير أو المالك فقط.' };
    }
    if (!this.tableExists('manual_execution_handoffs')) {
      return { text: 'ميزة التسليم اليدوي غير متاحة حاليا.' };
    }

    try {
      const mappingId = this.resolveMappingIdPrefix(mappingInput);
      if (!mappingId) return { text: 'لم أجد mapping بهذا المعرف.' };
      const mapping = this.approvalMappingService.getMapping(mappingId);
      if (!mapping) return { text: 'لم أجد mapping بهذا المعرف.' };
      if (mapping.executionMode !== 'manual_required') {
        return { text: 'هذا mapping لا يحتاج handoff يدوي.' };
      }
      const handoff = this.manualExecutionHandoffService.createHandoffFromMapping(mapping.id);
      return {
        text: [
          'تم تجهيز handoff آمن للتنفيذ اليدوي.',
          `handoff: ${handoff.id.slice(0, 8)}`,
          `mapping: ${handoff.mappingId.slice(0, 8)}`,
          `النوع: ${handoff.handoffType}`,
          `الحالة: ${handoff.status}`,
          '',
          'لا يتم تنفيذ أي إجراء تلقائيا.',
          `الأمر التالي: /handoff ${handoff.id.slice(0, 8)}`
        ].join('\n')
      };
    } catch (error) {
      if (String(error).includes('ambiguous')) {
        return { text: 'المعرف غير كاف، استخدم المعرف الكامل.' };
      }
      return { text: `خطأ: ${sanitizeError(error)}` };
    }
  }

  private async executeOpenHandoffCommand(args: string[], role: TelegramRole): Promise<CommandResult> {
    const handoffInput = args.join(' ').trim();
    if (!handoffInput) return { text: 'استخدم /open_handoff <id> لفتح handoff يدوي.' };
    if (!this.isPrivilegedTelegramRole(role)) {
      return { text: 'غير مصرح. هذه الوظيفة للمدير أو المالك فقط.' };
    }
    if (!this.tableExists('manual_execution_handoffs')) {
      return { text: 'ميزة التسليم اليدوي غير متاحة حاليا.' };
    }

    try {
      const handoff = this.manualExecutionHandoffService.findHandoffByIdPrefix(handoffInput);
      if (!handoff) return { text: 'لم أجد handoff بهذا المعرف.' };
      const opened = this.manualExecutionHandoffService.markOpened(handoff.id);
      return {
        text: [
          'تم فتح handoff للتنفيذ اليدوي داخل النظام.',
          `handoff: ${opened.id.slice(0, 8)}`,
          `الحالة: ${opened.status}`,
          '',
          'لم يتم تنفيذ أي إجراء تلقائيا.'
        ].join('\n')
      };
    } catch (error) {
      if (String(error).includes('ambiguous')) {
        return { text: 'المعرف غير كاف، استخدم المعرف الكامل.' };
      }
      return { text: `خطأ: ${sanitizeError(error)}` };
    }
  }

  private formatHandoffDetails(handoff: ManualExecutionHandoffRecord) {
    const createdDate = new Date(handoff.createdAt).toLocaleDateString('ar-EG');
    const payloadLines = this.safePayloadPreview(handoff.payload, 5);
    const nextStep = handoff.status === 'prepared'
      ? `/open_handoff ${handoff.id.slice(0, 8)}`
      : handoff.status === 'opened'
        ? 'راجع الشاشة المناسبة ونفذ يدويا من داخل النظام عند الحاجة.'
        : 'لا توجد خطوة تلقائية.';
    return [
      'تسليم تنفيذ يدوي',
      '',
      `المعرف: ${handoff.id.slice(0, 8)}`,
      `mapping: ${handoff.mappingId.slice(0, 8)}`,
      `approval: ${handoff.approvalRequestId.slice(0, 8)}`,
      `draft: ${handoff.draftId ? handoff.draftId.slice(0, 8) : '-'}`,
      `plan: ${handoff.planId ? handoff.planId.slice(0, 8) : '-'}`,
      `النوع: ${handoff.handoffType}`,
      `القسم: ${handoff.targetModule}`,
      `الحالة: ${handoff.status}`,
      `تاريخ الإنشاء: ${createdDate}`,
      '',
      'الملخص:',
      handoff.summary,
      '',
      'payload مختصر وآمن:',
      ...(payloadLines.length ? payloadLines : ['- لا توجد بيانات إضافية.']),
      '',
      'الخطوة التالية:',
      nextStep,
      '',
      'لا يتم تنفيذ أي إجراء تلقائيا من هذا الأمر.'
    ].join('\n');
  }

  private safePayloadPreview(payload: Record<string, unknown>, limit: number) {
    const keys = ['mode', 'noBusinessExecution', 'mapping', 'draft', 'plan', 'approvalPayload'];
    return keys
      .filter((key) => Object.prototype.hasOwnProperty.call(payload, key))
      .slice(0, limit)
      .map((key) => `- ${key}: ${JSON.stringify(payload[key]).slice(0, 140)}`);
  }

  private resolveMappingIdPrefix(prefix: string): string | null {
    const cleaned = String(prefix || '').trim();
    if (!cleaned) return null;
    const rows = db.prepare(`
      SELECT id
      FROM approval_execution_mappings
      WHERE id LIKE ?
      LIMIT 2
    `).all(`${cleaned}%`) as Array<{ id: string }>;
    if (rows.length === 0) return null;
    if (rows.length > 1) throw new Error('Mapping ID prefix is ambiguous');
    return String(rows[0].id);
  }

  private tableExists(tableName: string) {
    try {
      const row = db.prepare(`SELECT name FROM sqlite_master WHERE type IN ('table','view') AND name = ? LIMIT 1`).get(tableName) as { name?: string } | undefined;
      return Boolean(row?.name);
    } catch {
      return false;
    }
  }

  private scalar(sql: string, fallback = 0, ...params: unknown[]) {
    try {
      const row = db.prepare(sql).get(...(params as any[])) as { value?: unknown } | undefined;
      const value = Number(row?.value ?? fallback);
      return Number.isFinite(value) ? value : fallback;
    } catch {
      return fallback;
    }
  }

  private row<T extends Record<string, unknown>>(sql: string, ...params: unknown[]): T | null {
    try {
      return (db.prepare(sql).get(...(params as any[])) as T | undefined) ?? null;
    } catch {
      return null;
    }
  }

  private rows<T extends Record<string, unknown>>(sql: string, ...params: unknown[]): T[] {
    try {
      return db.prepare(sql).all(...(params as any[])) as T[];
    } catch {
      return [];
    }
  }

  private async buildStatusDashboard() {
    const health = this.healthService.getRuntimeHealthSummary();
    const whatsapp = await this.getWhatsAppSummary();
    const inventory = this.getInventorySummary();
    const compatibility = this.getCompatibilitySummary();
    const backup = this.getBackupSummary();
    const approval = this.getApprovalSummary();
    return TelegramMessageBuilder.formatStatusDashboard({
      status: health.status,
      criticalCount: Number(health.criticalCount ?? 0),
      warningCount: Number(health.warningCount ?? 0),
      whatsappStatus: whatsapp.connected ? 'Connected' : (whatsapp.state || 'يحتاج QR'),
      inventoryWarnings: inventory.lowStockCount + inventory.negativeInventoryCount + inventory.productsWithoutLocation,
      compatibilityStatus: compatibility.graphStatus,
      latestBackupStatus: backup.latestBackupStatus,
      pendingApprovals: approval.pendingCount,
      updatedAt: health.lastCheckedAt
    });
  }

  private async buildHealthDetails() {
    const health = this.healthService.getRuntimeHealthSummary();
    const whatsapp = await this.getWhatsAppSummary();
    const backup = this.getBackupSummary();
    const telegram = health.telegram ?? {};
    const issues = [...(health.critical ?? []), ...(health.warnings ?? [])].slice(0, 3);
    return TelegramMessageBuilder.formatHealthDetails({
      status: health.status,
      database: this.tableExists('products') ? 'OK' : 'Critical',
      runtimeEvents: this.tableExists('runtime_events') ? 'OK' : 'Critical',
      backup: backup.latestBackupStatus ? 'OK' : 'Degraded',
      telegram: telegram.enabled === false ? 'Disabled' : (telegram.observerStatus ?? 'OK'),
      whatsapp: whatsapp.connected ? 'OK' : `Degraded - ${whatsapp.state || 'يحتاج QR'}`,
      compatibility: this.getCompatibilitySummary().graphStatus === 'Healthy' ? 'OK' : 'Degraded',
      location: this.tableExists('product_locations') ? 'OK' : 'Degraded',
      issues
    });
  }

  private getImportantEvents() {
    return this.rows<any>(`
      SELECT event_type as eventType, source_module as sourceModule, severity, payload_json as payloadJson, created_at as createdAt
      FROM runtime_events
      WHERE severity IN ('critical', 'warning', 'failed', 'blocked')
         OR event_type LIKE '%failed%'
         OR event_type LIKE '%blocked%'
         OR event_type LIKE '%prevented%'
      ORDER BY created_at DESC
      LIMIT 5
    `).map((item) => ({
      eventType: String(item.eventType),
      sourceModule: item.sourceModule === null ? null : String(item.sourceModule ?? ''),
      severity: String(item.severity ?? 'info'),
      createdAt: String(item.createdAt ?? ''),
      payload: this.parsePayload(item.payloadJson)
    }));
  }

  private getBackupSummary() {
    const latest = this.row<any>(`
      SELECT status, created_at as createdAt, verified_at as verifiedAt, db_size_bytes as sizeBytes
      FROM backup_records
      ORDER BY created_at DESC
      LIMIT 1
    `);
    const restore = this.row<any>(`
      SELECT status, completed_at as completedAt
      FROM restore_records
      ORDER BY started_at DESC
      LIMIT 1
    `);
    return {
      latestBackupStatus: latest?.status ? String(latest.status) : null,
      latestBackupAt: latest?.createdAt ? String(latest.createdAt) : null,
      latestBackupSizeBytes: latest?.sizeBytes === undefined ? null : Number(latest.sizeBytes),
      totalBackups: this.scalar('SELECT COUNT(1) as value FROM backup_records'),
      lastRestoreStatus: restore?.status ? String(restore.status) : null,
      lastRestoreAt: restore?.completedAt ? String(restore.completedAt) : null
    };
  }

  private async getWhatsAppSummary() {
    let status: any = {};
    try {
      status = await this.whatsAppService.getStatus();
    } catch {
      status = {};
    }
    const queueRows = this.rows<{ status: string; value: number }>('SELECT status, COUNT(1) as value FROM whatsapp_queue GROUP BY status');
    const queue: Record<string, number> = { pending: 0, sending: 0, retrying: 0, failed: 0, sent: 0 };
    for (const row of queueRows) {
      const key = String(row.status ?? '').toLowerCase();
      if (key === 'scheduled' || key === 'pending') queue.pending += Number(row.value ?? 0);
      else if (key === 'sending' || key === 'locked') queue.sending += Number(row.value ?? 0);
      else if (key === 'retrying') queue.retrying += Number(row.value ?? 0);
      else if (key === 'failed') queue.failed += Number(row.value ?? 0);
      else if (key === 'sent') queue.sent += Number(row.value ?? 0);
    }
    return {
      state: String(status.state ?? status.status ?? (status.qrCodeDataUrl ? 'QR Required' : 'QR Required')),
      connected: Boolean(status.connected ?? false),
      enabled: Boolean(status.enabled ?? false),
      lastError: status.lastError ?? status.failedReason ?? null,
      queue
    };
  }

  private getCompatibilitySummary() {
    const graphIssues = this.healthService.runCompatibilityGraphHealthChecks().issues;
    const today = todayPrefix();
    const latestPrevented = this.row<any>(`
      SELECT event_type as eventType
      FROM runtime_events
      WHERE event_type LIKE 'compatibility.rule_%_prevented'
      ORDER BY created_at DESC
      LIMIT 1
    `);
    return {
      graphStatus: graphIssues.length ? 'Degraded' : 'Healthy',
      edgeCount: this.scalar("SELECT COUNT(1) as value FROM product_graph_edges WHERE status = 'active'"),
      nodeCount: this.scalar('SELECT COUNT(1) as value FROM products'),
      conflictCount: this.scalar("SELECT COUNT(1) as value FROM compatibility_conflicts WHERE approval_state IN ('open','pending_approval','suppressed')"),
      preventedToday: {
        duplicate: this.scalar("SELECT COUNT(1) as value FROM runtime_events WHERE event_type = 'compatibility.rule_duplicate_prevented' AND substr(created_at,1,10) = ?", 0, today),
        cycle: this.scalar("SELECT COUNT(1) as value FROM runtime_events WHERE event_type = 'compatibility.rule_cycle_prevented' AND substr(created_at,1,10) = ?", 0, today),
        conflict: this.scalar("SELECT COUNT(1) as value FROM runtime_events WHERE event_type = 'compatibility.rule_conflict_prevented' AND substr(created_at,1,10) = ?", 0, today)
      },
      latestPreventedEvent: latestPrevented?.eventType ? String(latestPrevented.eventType) : null
    };
  }

  private getInventorySummary() {
    const latest = this.row<any>(`
      SELECT movement_type as movementType, created_at as createdAt
      FROM inventory_location_movements
      ORDER BY created_at DESC
      LIMIT 1
    `);
    return {
      lowStockCount: this.scalar(`
        SELECT COUNT(1) as value
        FROM products p
        LEFT JOIN (
          SELECT product_id, SUM(qty_on_hand) as qty
          FROM inventory_balances
          GROUP BY product_id
        ) b ON b.product_id = p.id
        WHERE COALESCE(b.qty, 0) <= COALESCE(p.min_stock, 0)
      `),
      negativeInventoryCount: this.scalar('SELECT COUNT(1) as value FROM inventory_balances WHERE qty_on_hand < 0') + this.scalar('SELECT COUNT(1) as value FROM product_locations WHERE quantity < 0'),
      productsWithoutLocation: this.scalar(`
        SELECT COUNT(1) as value
        FROM products p
        WHERE NOT EXISTS (SELECT 1 FROM product_locations pl WHERE pl.product_id = p.id)
      `),
      latestMovement: latest?.movementType ? `${latest.movementType} - ${latest.createdAt ?? ''}` : null
    };
  }

  private getMarketingSummary() {
    const today = todayPrefix();
    return {
      activeCampaigns: this.scalar("SELECT COUNT(1) as value FROM marketing_campaigns WHERE status IN ('active','running','scheduled')"),
      queuedMessages: this.scalar("SELECT COUNT(1) as value FROM whatsapp_queue WHERE source_module = 'marketing' AND status IN ('pending','scheduled','retrying')"),
      failedMessages: this.scalar("SELECT COUNT(1) as value FROM whatsapp_queue WHERE source_module = 'marketing' AND status = 'failed'"),
      activeCoupons: this.scalar("SELECT COUNT(1) as value FROM marketing_coupons WHERE status = 'active'"),
      usedCouponsToday: this.scalar("SELECT COUNT(1) as value FROM marketing_coupons WHERE status = 'used' AND substr(COALESCE(used_at,''),1,10) = ?", 0, today)
    };
  }

  private getFinanceSummary() {
    const today = todayPrefix();
    return {
      salesToday: this.scalar("SELECT COUNT(1) as value FROM sales WHERE status = 'posted' AND substr(created_at,1,10) = ?", 0, today),
      revenueToday: this.scalar("SELECT COALESCE(SUM(total),0) as value FROM sales WHERE status = 'posted' AND substr(created_at,1,10) = ?", 0, today),
      cashboxStatus: `${this.scalar("SELECT COUNT(1) as value FROM cashboxes WHERE is_active = 1")} active`,
      pendingReconciliation: this.tableExists('reconciliation_sessions')
        ? this.scalar("SELECT COUNT(1) as value FROM reconciliation_sessions WHERE status IN ('pending','open')")
        : null
    };
  }

  private getStaffSummary() {
    return {
      activeSessions: this.tableExists('staff_attendance_sessions') ? this.scalar('SELECT COUNT(1) as value FROM staff_attendance_sessions WHERE checked_out_at IS NULL') : null,
      attendanceWarnings: this.tableExists('attendance_fraud_flags') ? this.scalar("SELECT COUNT(1) as value FROM attendance_fraud_flags WHERE status IN ('open','pending','review')") : null,
      openShifts: this.tableExists('drawer_sessions') ? this.scalar("SELECT COUNT(1) as value FROM drawer_sessions WHERE status = 'open'") : null,
      pendingPayrollAlerts: this.tableExists('staff_payroll_runs') ? this.scalar("SELECT COUNT(1) as value FROM staff_payroll_runs WHERE status IN ('draft','pending','review') OR payment_status = 'unpaid'") : null
    };
  }

  private getApprovalSummary() {
    const pendingRequests = this.approvalService.listPending(5, 0);
    return {
      pendingCount: this.approvalService.getPendingCount(),
      approvedCount: this.scalar("SELECT COUNT(1) as value FROM approval_requests WHERE status = 'approved'"),
      rejectedCount: this.scalar("SELECT COUNT(1) as value FROM approval_requests WHERE status = 'rejected'"),
      expiredCount: this.scalar("SELECT COUNT(1) as value FROM approval_requests WHERE status = 'expired'"),
      executableCount: this.approvalActionService.getExecutableApprovalCount(),
      failedExecutionCount: this.approvalActionService.getFailedExecutionCount(),
      pendingRequests
    };
  }

  private getTodayDigest() {
    const today = todayPrefix();
    const top = this.row<any>(`
      SELECT si.name_snapshot as name, SUM(si.qty) as qty
      FROM sale_items si
      JOIN sales s ON s.id = si.sale_id
      WHERE s.status = 'posted' AND substr(s.created_at,1,10) = ?
      GROUP BY si.product_id, si.name_snapshot
      ORDER BY qty DESC
      LIMIT 1
    `, today);
    return {
      salesCount: this.scalar("SELECT COUNT(1) as value FROM sales WHERE status = 'posted' AND substr(created_at,1,10) = ?", 0, today),
      revenue: this.scalar("SELECT COALESCE(SUM(total),0) as value FROM sales WHERE status = 'posted' AND substr(created_at,1,10) = ?", 0, today),
      topProduct: top?.name ? String(top.name) : null,
      inventoryAlerts: this.getInventorySummary().lowStockCount,
      failedWhatsApp: this.scalar("SELECT COUNT(1) as value FROM whatsapp_queue WHERE status = 'failed' AND substr(queued_at,1,10) = ?", 0, today),
      pendingApprovals: this.approvalService.getPendingCount(),
      latestBackupStatus: this.getBackupSummary().latestBackupStatus
    };
  }

  private getVersionSummary() {
    let appVersion = '0.0.0';
    try {
      const packagePath = path.resolve(process.cwd(), 'package.json');
      const parsed = JSON.parse(fs.readFileSync(packagePath, 'utf8'));
      appVersion = String(parsed.version ?? appVersion);
    } catch {
      appVersion = 'غير متوفر';
    }
    const latestMigration = this.row<any>('SELECT file_name as fileName FROM _migrations ORDER BY applied_at DESC LIMIT 1');
    const dbPath = getDatabasePath();
    const shortDbPath = `.../${path.basename(path.dirname(dbPath))}/${path.basename(dbPath)}`;
    return {
      appVersion,
      latestMigration: latestMigration?.fileName ? String(latestMigration.fileName) : null,
      databasePath: shortDbPath,
      buildMode: process.env.NODE_ENV === 'production' ? 'packaged' : 'local'
    };
  }

  private parsePayload(value: unknown): Record<string, unknown> {
    if (!value) return {};
    try {
      const parsed = JSON.parse(String(value));
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }

  private logCommand(entry: {
    id: string;
    chatId: string;
    command: string;
    argsJson: string;
    status: CommandLogStatus;
    responseSummary: string | null;
    errorMessage: string | null;
    createdAt: string;
  }) {
    db.prepare(`
      INSERT INTO telegram_command_log
        (id, chat_id, command, args_json, status, response_summary, error_message, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(entry.id, entry.chatId, entry.command, entry.argsJson, entry.status, entry.responseSummary, entry.errorMessage, entry.createdAt);
  }

  private emitCommandEvent(entry: { id: string; chatId: string; command: string; status: CommandLogStatus; errorMessage: string | null }) {
    if (entry.status === 'failed') {
      this.runtimeEventService.emitEvent({
        type: 'telegram.command_failed',
        payload: { chatId: entry.chatId, command: entry.command },
        actorUserId: 'system',
        sourceModule: 'telegram',
        aggregateType: 'telegram_command',
        aggregateId: entry.id,
        severity: 'warning'
      });
    }
    this.auditService.record({
      actorUserId: 'system',
      actionType: `telegram.command.${entry.status}`,
      moduleKey: 'telegram',
      entityType: 'telegram_command',
      entityId: entry.id,
      metadata: { command: entry.command, status: entry.status },
      createdAt: new Date().toISOString()
    });
  }

  private async sendReply(botToken: string, chatId: string, text: string, _replyToMessageId?: number, replyMarkup?: Record<string, unknown> | null) {
    if (!botToken) return;
    try {
      await this.deliveryService.sendMessage(botToken, chatId, text, null, { isTest: false, replyMarkup });
    } catch {
      // Keep polling isolated from delivery errors.
    }
  }
}

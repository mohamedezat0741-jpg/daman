import crypto from 'node:crypto';
import { db } from '../../db/database.js';
import type { TelegramRole } from './telegram-arabic-copy.js';

export interface AuthorizedChatRecord {
  id: string;
  chatId: string;
  displayName: string | null;
  role: TelegramRole;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

const READ_ONLY_COMMANDS = [
  '/start',
  '/menu',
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
  '/staff_recommendations',
  '/staff_decisions',
  '/staff_risks',
  '/customers',
  '/top_customers',
  '/vip_customers',
  '/churn_customers',
  '/customer_decisions',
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
  '/anomalies',
  '/inventory_anomalies',
  '/sales_anomalies',
  '/customer_anomalies',
  '/supplier_anomalies',
  '/staff_anomalies',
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
  '/root_causes',
  '/inventory_causes',
  '/supplier_causes',
  '/company_causes',
  '/decisions',
  '/top_decisions',
  '/inventory_decisions',
  '/supplier_decisions',
  '/decision',
  '/graph_summary',
  '/decision_graph',
  '/product_graph',
  '/supplier_graph',
  '/root_cause_graph',
  '/risk_chains',
  '/decision_chains',
  '/drafts',
  '/draft',
  '/plans',
  '/plan',
  '/cancel_draft',
  '/today',
  '/version',
  '/help'
];

const MARKETING_INTELLIGENCE_READ_COMMANDS = [
  '/marketing_intel',
  '/audiences',
  '/marketing_opportunities',
  '/marketing_recommendations',
  '/marketing_alerts',
  '/marketing_decisions'
];

const MARKETING_INTELLIGENCE_PLAN_COMMANDS = [
  '/plan_marketing_opportunity',
  '/plan_marketing_decision'
];

const ADMIN_COMMANDS = [
  ...READ_ONLY_COMMANDS,
  ...MARKETING_INTELLIGENCE_READ_COMMANDS,
  '/approve_draft',
  '/approve_last_draft',
  '/plan_to_draft',
  '/export_mapping',
  '/plan_recommendation',
  '/recommend_anomaly',
  '/plan_decision',
  '/plan_staff_decision',
  '/plan_customer_decision',
  ...MARKETING_INTELLIGENCE_PLAN_COMMANDS,
  '/ack_alert',
  '/dismiss_alert',
  '/ack_alert_group',
  '/dismiss_alert_group',
  '/handoffs',
  '/handoff',
  '/prepare_handoff',
  '/open_handoff'
];

const ROLE_COMMANDS: Record<TelegramRole, string[]> = {
  owner: ADMIN_COMMANDS,
  admin: ADMIN_COMMANDS,
  finance: [...READ_ONLY_COMMANDS, '/finance'],
  inventory: [...READ_ONLY_COMMANDS, '/inventory', '/compatibility'],
  marketing: [...READ_ONLY_COMMANDS, '/marketing', '/whatsapp', ...MARKETING_INTELLIGENCE_READ_COMMANDS, ...MARKETING_INTELLIGENCE_PLAN_COMMANDS],
  viewer: READ_ONLY_COMMANDS
};

export class TelegramSecurityService {
  private readonly rateLimitWindowMs = 60000;
  private readonly maxCommandsPerWindow = 10;
  private readonly rateMap = new Map<string, number[]>();

  private pruneTimestamps(chatId: string) {
    const now = Date.now();
    const windowStart = now - this.rateLimitWindowMs;
    const timestamps = this.rateMap.get(chatId) ?? [];
    const pruned = timestamps.filter((t) => t > windowStart);
    this.rateMap.set(chatId, pruned);
    return pruned;
  }

  private normalizeCommand(command: string) {
    return String(command || '').trim().split(/\s+/)[0].toLowerCase();
  }

  private normalizeChatId(chatId: unknown) {
    return String(chatId ?? '').trim();
  }

  private getTelegramConfig() {
    const row = db.prepare(`SELECT value_json as valueJson FROM app_settings WHERE key = 'telegram.config' LIMIT 1`).get() as { valueJson?: string } | undefined;
    if (!row?.valueJson) return null;
    try {
      return JSON.parse(row.valueJson);
    } catch {
      return null;
    }
  }

  private getConfiguredChatRole(chatId: string): TelegramRole | null {
    const config = this.getTelegramConfig();
    if (!config) return null;

    const normalizedChatId = this.normalizeChatId(chatId);
    const roles: Array<[TelegramRole, unknown]> = [
      ['owner', config.ownerChatIds],
      ['admin', config.adminChatIds],
      ['inventory', config.inventoryChatIds],
      ['marketing', config.marketingChatIds]
    ];

    for (const [role, list] of roles) {
      if (!Array.isArray(list)) continue;
      for (const candidate of list) {
        if (this.normalizeChatId(candidate) === normalizedChatId) return role;
      }
    }

    return null;
  }

  private getConfiguredAuthorizedChats() {
    const config = this.getTelegramConfig();
    if (!config) return [];

    const entries = new Map<string, TelegramRole>();
    const addChatIds = (role: TelegramRole, ids: unknown) => {
      if (!Array.isArray(ids)) return;
      for (const id of ids) {
        const chatId = this.normalizeChatId(id);
        if (!chatId) continue;
        if (!entries.has(chatId)) entries.set(chatId, role);
      }
    };

    addChatIds('owner', config.ownerChatIds);
    addChatIds('admin', config.adminChatIds);
    addChatIds('inventory', config.inventoryChatIds);
    addChatIds('marketing', config.marketingChatIds);

    return Array.from(entries.entries()).map(([chatId, role]) => ({ chatId, role }));
  }

  private getConfiguredAuthorizedChat(chatId: string): AuthorizedChatRecord | null {
    const role = this.getConfiguredChatRole(chatId);
    if (!role) return null;
    return {
      id: `config-${chatId}-${role}`,
      chatId: String(chatId),
      displayName: null,
      role,
      enabled: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
  }

  isAuthorizedChat(chatId: string) {
    return !!this.getAuthorizedChat(chatId);
  }

  getChatRole(chatId: string): TelegramRole | null {
    const chat = this.getAuthorizedChat(chatId);
    return chat ? chat.role : null;
  }

  getAuthorizedChat(chatId: string): AuthorizedChatRecord | null {
    const normalizedChatId = this.normalizeChatId(chatId);
    if (!normalizedChatId) return null;

    const row = db.prepare(`
      SELECT id, chat_id as chatId, display_name as displayName, role, enabled,
             created_at as createdAt, updated_at as updatedAt
      FROM telegram_authorized_chats
      WHERE chat_id = ?
      LIMIT 1
    `).get(normalizedChatId);
    if (row) {
      return {
        id: String(row.id),
        chatId: String(row.chatId),
        displayName: row.displayName === null ? null : String(row.displayName),
        role: String(row.role) as TelegramRole,
        enabled: Boolean(row.enabled),
        createdAt: String(row.createdAt),
        updatedAt: String(row.updatedAt)
      };
    }

    return this.getConfiguredAuthorizedChat(normalizedChatId);
  }

  canRunCommand(chatId: string, command: string) {
    const normalized = this.normalizeCommand(command);
    const chat = this.getAuthorizedChat(chatId);
    if (!chat || !chat.enabled) return false;
    const allowed = ROLE_COMMANDS[chat.role] ?? ROLE_COMMANDS.viewer;
    return allowed.includes(normalized);
  }

  getAllowedCommandsForRole(role: TelegramRole) {
    return [...(ROLE_COMMANDS[role] ?? ROLE_COMMANDS.viewer)];
  }

  getAllReadOnlyCommands() {
    return [...READ_ONLY_COMMANDS];
  }

  rateLimitChat(chatId: string) {
    if (!chatId) return { allowed: false, remainingSeconds: 0 };
    const timestamps = this.pruneTimestamps(chatId);
    if (timestamps.length >= this.maxCommandsPerWindow) {
      const oldest = timestamps[0];
      const remaining = Math.ceil((this.rateLimitWindowMs - (Date.now() - oldest)) / 1000);
      return { allowed: false, remainingSeconds: Math.max(1, remaining) };
    }
    timestamps.push(Date.now());
    this.rateMap.set(chatId, timestamps);
    return { allowed: true, remainingSeconds: 0 };
  }

  listAuthorizedChats() {
    const rows = db.prepare(`
      SELECT id, chat_id as chatId, display_name as displayName, role, enabled,
             created_at as createdAt, updated_at as updatedAt
      FROM telegram_authorized_chats
      ORDER BY created_at DESC
    `).all() as Array<Record<string, unknown>>;

    const explicitChats = rows.map((row) => ({
      id: String(row.id),
      chatId: String(row.chatId),
      displayName: row.displayName === null ? null : String(row.displayName),
      role: String(row.role) as TelegramRole,
      enabled: Boolean(row.enabled),
      createdAt: String(row.createdAt),
      updatedAt: String(row.updatedAt)
    }));

    const configuredChats = this.getConfiguredAuthorizedChats().map((entry) => ({
      id: `config-${entry.role}-${entry.chatId}`,
      chatId: entry.chatId,
      displayName: null,
      role: entry.role,
      enabled: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    }));

    const explicitChatIds = new Set(explicitChats.map((chat) => chat.chatId));
    const merged = [...explicitChats];
    for (const chat of configuredChats) {
      if (!explicitChatIds.has(chat.chatId)) merged.push(chat);
    }

    return merged;
  }

  upsertAuthorizedChat(input: {
    id?: string;
    chatId: string;
    displayName?: string | null;
    role?: TelegramRole;
    enabled?: boolean;
  }) {
    const chatId = String(input.chatId || '').trim();
    if (!chatId) throw new Error('chatId is required');
    const role = (input.role || 'viewer') as TelegramRole;
    const id = input.id ? String(input.id) : crypto.randomUUID();
    const now = new Date().toISOString();

    const existing = db.prepare(`SELECT id FROM telegram_authorized_chats WHERE chat_id = ? LIMIT 1`).get(chatId) as { id?: string } | undefined;
    if (existing?.id) {
      db.prepare(`
        UPDATE telegram_authorized_chats
        SET display_name = ?, role = ?, enabled = ?, updated_at = ?
        WHERE id = ?
      `).run(input.displayName ?? null, role, input.enabled ? 1 : 0, now, existing.id);
      return this.getAuthorizedChat(chatId);
    }

    db.prepare(`
      INSERT INTO telegram_authorized_chats (id, chat_id, display_name, role, enabled, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(id, chatId, input.displayName ?? null, role, input.enabled ? 1 : 0, now, now);

    return this.getAuthorizedChat(chatId);
  }
}

import { db } from '../../db/database.js';
import { TelegramDeliveryService, maskTelegramToken } from './telegram-delivery.service.js';
import { TelegramMessageBuilder } from './telegram-message-builder.js';

const ALLOWED_EVENT_TYPES = [
  'system.health_critical',
  'compatibility.rule_blocked_sale',
  'compatibility.graph_health_warning',
  'compatibility.rule_cycle_prevented',
  'compatibility.rule_duplicate_prevented',
  'whatsapp.failed',
  'campaign.failed',
  'inventory.low_stock_detected'
];

export class TelegramObserverService {
  private running = false;
  private intervalHandle: NodeJS.Timeout | null = null;
  private delivery: TelegramDeliveryService;
  private lastPollAt: string | null = null;
  private lastError: string | null = null;
  private processedCount = 0;
  private skippedCount = 0;
  private sentCount = 0;
  private failedCount = 0;
  private pollIntervalMs = 5000;

  constructor() {
    this.delivery = new TelegramDeliveryService();
  }

  start() {
    if (this.running) return;
    // only start if enabled in config
    const settings = this.readSettings();
    if (!settings || !settings.enabled) {
      this.running = false;
      return;
    }
    this.running = true;
    this.clearIntervalIfExists();
    this.intervalHandle = setInterval(() => void this.tick().catch(() => {}), this.pollIntervalMs);
  }

  stop() {
    this.running = false;
    this.clearIntervalIfExists();
  }

  restart() {
    this.stop();
    this.start();
  }

  private clearIntervalIfExists() {
    if (this.intervalHandle) {
      clearInterval(this.intervalHandle);
      this.intervalHandle = null;
    }
  }

  getStatus() {
    const settingsRow = db.prepare(`SELECT value_json as valueJson FROM app_settings WHERE key = 'telegram.config' LIMIT 1`).get() as { valueJson?: string } | undefined;
    let settings: any = null;
    if (settingsRow && settingsRow.valueJson) {
      try { settings = JSON.parse(settingsRow.valueJson); } catch { settings = null; }
    }
    const enabled = Boolean(settings && settings.enabled);
    const botTokenMasked = settings ? maskTelegramToken(settings.botToken) : null;
    const chatIds = settings ? (Array.isArray(settings.chatIds) ? settings.chatIds : (settings.chatId ? [settings.chatId] : [])) : [];

    let status: 'disabled' | 'idle' | 'polling' | 'degraded' | 'error' = 'idle';
    if (!enabled) status = 'disabled';
    else if (this.lastError && this.failedCount > 5) status = 'error';
    else if (enabled && (!settings || !settings.botToken || !chatIds.length)) status = 'degraded';
    else if (this.running) status = 'polling';

    return {
      enabled,
      running: this.running,
      lastPollAt: this.lastPollAt,
      lastError: this.lastError ? String(this.lastError).slice(0, 500) : null,
      processedCount: this.processedCount,
      skippedCount: this.skippedCount,
      sentCount: this.sentCount,
      failedCount: this.failedCount,
      status,
      botTokenMasked
    } as const;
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

  private buildMessage(evt: any) {
    return TelegramMessageBuilder.formatCriticalAlert({
      eventType: String(evt?.event_type || 'event'),
      severity: String(evt?.severity || 'critical'),
      sourceModule: evt?.source_module ? String(evt.source_module) : null,
      createdAt: String(evt?.created_at || evt?.timestamp || ''),
      payload: evt?.payload ?? {}
    });
    const title = evt?.event_type || 'event';
    const time = evt?.created_at || evt?.timestamp || '';
    const payload = evt?.payload ?? {};
    const details = payload?.message ?? (payload?.details ? JSON.stringify(payload.details) : JSON.stringify(payload));
    return `${title} • ${time}\n${details}`;
  }

  async tick() {
    try {
      this.lastPollAt = new Date().toISOString();
      const settings = this.readSettings();
      if (!settings || !settings.enabled) return;
      const botToken = String(settings.botToken || '').trim();
      const chatIds = Array.isArray(settings.chatIds) ? settings.chatIds : (settings.chatId ? [settings.chatId] : []);
      // only allow whitelisted event types
      const configured = Array.isArray(settings.allowedEventTypes) ? settings.allowedEventTypes : [];
      const allowed = configured.length ? configured.filter((t: string) => ALLOWED_EVENT_TYPES.includes(t)) : ['compatibility.graph_health_warning'];
      if (!botToken || !chatIds.length) {
        // degraded - missing config
        return;
      }

      if (!allowed.length) return;

      // fetch recent events of allowed types
      const q = `SELECT id, event_type, source_module, severity, created_at, payload_json as payloadJson FROM runtime_events WHERE event_type IN (${allowed.map(() => '?').join(',')}) ORDER BY created_at DESC LIMIT 50`;
      const rows = db.prepare(q).all(...allowed) as any[];
      for (const row of rows) {
        this.processedCount += 1;
        let evt: any = { id: row.id, event_type: row.event_type, source_module: row.source_module, severity: row.severity, created_at: row.created_at };
        try { evt.payload = row.payloadJson ? JSON.parse(row.payloadJson) : {}; } catch { evt.payload = {}; }
        const text = this.buildMessage(evt);
        for (const chatId of chatIds) {
          try {
            const result = await this.delivery.sendMessage(botToken, String(chatId), text, evt.id);
            if (result && result.status === 'sent') this.sentCount += 1;
            else if (result && result.status === 'skipped') this.skippedCount += 1;
            else if (result && result.status === 'failed') this.failedCount += 1;
          } catch (err) {
            this.failedCount += 1;
            this.lastError = err instanceof Error ? err.message : String(err);
            // persist lightweight warning for observability
            try {
              db.prepare(`INSERT INTO runtime_events (id, event_type, created_at, payload_json) VALUES (?, ?, datetime('now'), ?)`).run(`telegram.observer.error.${Date.now()}`, 'system.warning', JSON.stringify({ message: this.lastError, originalEventId: evt.id }));
            } catch {}
          }
        }
      }
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : String(err);
    }
  }
}

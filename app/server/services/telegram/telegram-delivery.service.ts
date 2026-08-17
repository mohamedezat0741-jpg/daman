import { db } from '../../db/database.js';
// use global fetch when available
const globalFetch: typeof fetch = (globalThis as any).fetch;
function makeId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
}

export function maskTelegramToken(token?: string | null) {
  if (!token) return null;
  const parts = String(token).split(':');
  if (parts.length < 2) return `${String(token).slice(0, 4)}***`;
  const [id, rest] = parts;
  const head = id.slice(0, 6);
  const tail = rest.slice(-3);
  return `${head}:${'***'}${tail}`;
}

export class TelegramDeliveryService {
  private sentTimestamps: number[] = [];
  // simple rate limiter: default max 10 messages per minute
  private maxPerMinute = 10;

  constructor() {}

  private pruneTimestamps() {
    const now = Date.now();
    this.sentTimestamps = this.sentTimestamps.filter((t) => now - t <= 60000);
  }

  private isRateLimited() {
    this.pruneTimestamps();
    return this.sentTimestamps.length >= this.maxPerMinute;
  }

  async sendMessage(
    botToken: string,
    chatId: string,
    text: string,
    runtimeEventId: string | null = null,
    opts: { isTest?: boolean; replyMarkup?: Record<string, unknown> | null } = {}
  ) {
    if (!botToken) throw new Error('Telegram bot token is not configured');
    if (!chatId) throw new Error('Telegram chat id is not provided');

    // If runtimeEventId provided, try to insert a pending delivery record to prevent duplicates
    const id = makeId();
    if (runtimeEventId) {
      try {
        const res = db.prepare(`INSERT INTO telegram_delivery_log (id, runtime_event_id, chat_id, status, response_json, created_at) VALUES (?, ?, ?, 'pending', ?, datetime('now'))`).run(id, runtimeEventId, String(chatId), JSON.stringify({ note: 'pending' }));
        if (!res || (res as any).changes === 0) {
          // duplicate entry exists
          // record a skipped attempt for visibility
          try {
            const skippedId = makeId();
            db.prepare(`INSERT OR IGNORE INTO telegram_delivery_log (id, runtime_event_id, chat_id, status, response_json, created_at) VALUES (?, ?, ?, 'skipped', ?, datetime('now'))`).run(skippedId, runtimeEventId, String(chatId), JSON.stringify({ reason: 'duplicate' }));
          } catch {}
          return { status: 'skipped', reason: 'duplicate' };
        }
      } catch (err) {
        // if unique constraint violated, treat as skipped duplicate
        const msg = err instanceof Error ? err.message : String(err);
        try {
          const skippedId = makeId();
          db.prepare(`INSERT OR IGNORE INTO telegram_delivery_log (id, runtime_event_id, chat_id, status, response_json, created_at) VALUES (?, ?, ?, 'skipped', ?, datetime('now'))`).run(skippedId, runtimeEventId, String(chatId), JSON.stringify({ reason: 'duplicate', error: msg }));
        } catch {}
        return { status: 'skipped', reason: 'duplicate' };
      }
    }

    // Rate limit check
    if (this.isRateLimited() && !opts.isTest) {
      // Log as skipped due to rate limit
      if (runtimeEventId) {
        try {
          db.prepare(`UPDATE telegram_delivery_log SET status = 'skipped', response_json = ? WHERE id = ?`).run(JSON.stringify({ reason: 'rate_limited' }), id);
        } catch {}
      }
      return { status: 'skipped', reason: 'rate_limited' };
    }

    // perform HTTP request
    const url = `https://api.telegram.org/bot${botToken}/sendMessage`;
    const body: Record<string, unknown> = { chat_id: chatId, text, disable_web_page_preview: true };
    if (opts.replyMarkup) body.reply_markup = opts.replyMarkup;
    let responseText = '';
    let status = 'sent';
    try {
      const f = globalFetch ?? (globalThis as any).fetch;
      if (!f) throw new Error('fetch is not available in this environment');
      const res = await f(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      responseText = typeof res.text === 'function' ? await res.text() : String(res);
      if (!res.ok) status = 'failed';
    } catch (err) {
      status = 'failed';
      responseText = err instanceof Error ? err.message : String(err);
    }

    // update log entry if we created one
    try {
      if (runtimeEventId) {
        db.prepare(`UPDATE telegram_delivery_log SET status = ?, response_json = ? WHERE id = ?`).run(status, responseText, id);
      } else if (opts.isTest) {
        // optionally record test send
        const testId = makeId();
        db.prepare(`INSERT INTO telegram_delivery_log (id, runtime_event_id, chat_id, status, response_json, created_at) VALUES (?, NULL, ?, ?, ?, datetime('now'))`).run(testId, String(chatId), status, responseText);
      }
    } catch {
      // ignore logging failures
    }

    // record timestamp
    this.sentTimestamps.push(Date.now());
    return { status, response: responseText };
  }

  async getBotInfo(botToken: string) {
    if (!botToken) throw new Error('Telegram bot token is not configured');
    const f = globalFetch ?? (globalThis as any).fetch;
    if (!f) throw new Error('fetch is not available in this environment');

    const url = `https://api.telegram.org/bot${botToken}/getMe`;
    const res = await f(url, { method: 'GET' });
    const text = typeof res.text === 'function' ? await res.text() : String(res);
    if (!res.ok) {
      throw new Error(`Telegram getMe failed: ${text}`);
    }

    let payload: any;
    try {
      payload = JSON.parse(text);
    } catch {
      throw new Error('Invalid response from Telegram getMe');
    }

    if (!payload || payload.ok !== true || !payload.result) {
      throw new Error(payload?.description || 'Telegram getMe failed');
    }

    return payload.result;
  }

  async answerCallbackQuery(botToken: string, callbackQueryId: string, text: string) {
    if (!botToken || !callbackQueryId) return { status: 'skipped', reason: 'missing_config' };
    const f = globalFetch ?? (globalThis as any).fetch;
    if (!f) return { status: 'failed', reason: 'fetch_unavailable' };
    const url = `https://api.telegram.org/bot${botToken}/answerCallbackQuery`;
    try {
      const res = await f(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ callback_query_id: callbackQueryId, text, show_alert: false })
      });
      return { status: res.ok ? 'sent' : 'failed' };
    } catch {
      return { status: 'failed' };
    }
  }
}

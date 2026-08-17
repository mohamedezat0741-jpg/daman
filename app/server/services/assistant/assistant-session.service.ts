import crypto from 'node:crypto';
import { db } from '../../db/database.js';
import type { AssistantChannel } from './assistant-intent-registry.js';

export interface AssistantSession {
  id: string;
  channel: AssistantChannel;
  userId?: string | null;
  chatId?: string | null;
  currentContext?: Record<string, unknown> | null;
  lastIntent?: string | null;
  createdAt: string;
  updatedAt: string;
}

function safeJsonParse(value?: string | null): Record<string, unknown> | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

function mapSession(row: Record<string, unknown>): AssistantSession {
  return {
    id: String(row.id),
    channel: String(row.channel) as AssistantChannel,
    userId: row.userId === null || row.userId === undefined ? null : String(row.userId),
    chatId: row.chatId === null || row.chatId === undefined ? null : String(row.chatId),
    currentContext: safeJsonParse(row.contextJson as string | null),
    lastIntent: row.lastIntent === null || row.lastIntent === undefined ? null : String(row.lastIntent),
    createdAt: String(row.createdAt),
    updatedAt: String(row.updatedAt)
  };
}

export class AssistantSessionService {
  createSession(
    channel: AssistantChannel,
    userId?: string | null,
    chatId?: string | number | null,
    context?: Record<string, unknown> | null
  ): AssistantSession {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const normalizedChatId = chatId === undefined || chatId === null ? null : String(chatId);
    const normalizedUserId = userId ? String(userId) : null;
    const contextJson = context ? JSON.stringify(context) : null;

    db.prepare(`
      INSERT INTO assistant_sessions (
        id, channel, user_id, chat_id, current_context_json, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(id, channel, normalizedUserId, normalizedChatId, contextJson, now, now);

    return {
      id,
      channel,
      userId: normalizedUserId,
      chatId: normalizedChatId,
      currentContext: context ?? null,
      lastIntent: null,
      createdAt: now,
      updatedAt: now
    };
  }

  getOrCreateSession(
    channel: AssistantChannel,
    userId?: string | null,
    chatId?: string | number | null,
    context?: Record<string, unknown> | null
  ): AssistantSession {
    const existing = this.findLatestSession({ channel, userId, chatId });
    if (existing) return existing;
    return this.createSession(channel, userId, chatId, context);
  }

  findLatestSession(input: {
    channel?: AssistantChannel;
    userId?: string | null;
    chatId?: string | number | null;
  }): AssistantSession | null {
    const clauses: string[] = [];
    const params: Array<string | number | null> = [];

    if (input.channel) {
      clauses.push('channel = ?');
      params.push(input.channel);
    }

    if (input.chatId !== undefined && input.chatId !== null && String(input.chatId).trim()) {
      clauses.push('chat_id = ?');
      params.push(String(input.chatId));
    } else if (input.userId) {
      clauses.push('user_id = ?');
      params.push(String(input.userId));
    } else if (!input.channel) {
      return null;
    }

    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const row = db.prepare(`
      SELECT id, channel, user_id as userId, chat_id as chatId, current_context_json as contextJson,
             last_intent as lastIntent, created_at as createdAt, updated_at as updatedAt
      FROM assistant_sessions
      ${where}
      ORDER BY updated_at DESC
      LIMIT 1
    `).get(...params) as Record<string, unknown> | undefined;

    return row ? mapSession(row) : null;
  }

  updateSession(sessionId: string, updates: { context?: Record<string, unknown> | null; lastIntent?: string | null }): void {
    const now = new Date().toISOString();
    const hasContext = Object.prototype.hasOwnProperty.call(updates, 'context');
    const contextJson = hasContext && updates.context ? JSON.stringify(updates.context) : null;

    db.prepare(`
      UPDATE assistant_sessions
      SET current_context_json = CASE WHEN ? = 1 THEN ? ELSE current_context_json END,
          last_intent = COALESCE(?, last_intent),
          updated_at = ?
      WHERE id = ?
    `).run(hasContext ? 1 : 0, contextJson, updates.lastIntent ?? null, now, sessionId);
  }

  getSession(sessionId: string): AssistantSession | null {
    const row = db.prepare(`
      SELECT id, channel, user_id as userId, chat_id as chatId, current_context_json as contextJson,
             last_intent as lastIntent, created_at as createdAt, updated_at as updatedAt
      FROM assistant_sessions
      WHERE id = ?
      LIMIT 1
    `).get(sessionId) as Record<string, unknown> | undefined;

    return row ? mapSession(row) : null;
  }
}

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { db, getDataDir, withTransaction } from '../db/database.js';
import { hashPassword, isPasswordHash, verifyPassword } from './password.service.js';
import { PermissionService } from './permission.service.js';

export type SessionUser = {
  id: string;
  username: string;
  fullName: string;
  isActive: boolean;
  roleIds: string[];
  permissionCodes: string[];
};

export type AuthSession = {
  token: string;
  createdAt: string;
  lastUsedAt: string;
  user: SessionUser;
};

function getSessionFilePath() {
  return path.join(getDataDir(), 'auth-session.json');
}

function safeReadSession(): AuthSession | null {
  try {
    const filePath = getSessionFilePath();
    if (!fs.existsSync(filePath)) return null;
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as AuthSession | null;
    if (!parsed?.user?.id) return null;
    return parsed;
  } catch {
    return null;
  }
}

function safeWriteSession(session: AuthSession | null) {
  const filePath = getSessionFilePath();
  if (!session) {
    try { fs.rmSync(filePath, { force: true }); } catch {}
    return;
  }
  fs.writeFileSync(filePath, JSON.stringify(session, null, 2), 'utf8');
}

export class AuthService {
  private readonly permissionService = new PermissionService();

  private buildUserById(userId: string): SessionUser | null {
    const user = db.prepare(`SELECT id, username, full_name as fullName, is_active as isActive FROM users WHERE id = ?`).get(userId) as any;
    if (!user || !user.isActive) return null;
    const roleIds = db.prepare(`SELECT role_id as roleId FROM user_roles WHERE user_id = ? ORDER BY role_id ASC`).all(userId) as Array<{ roleId: string }>;
    return {
      id: user.id,
      username: user.username,
      fullName: user.fullName,
      isActive: Boolean(user.isActive),
      roleIds: roleIds.map((row) => row.roleId),
      permissionCodes: this.permissionService.listUserPermissionCodes(user.id)
    };
  }

  private buildUserByCredentials(username: string, password: string): SessionUser | null {
    const user = db.prepare(`
      SELECT id, username, full_name as fullName, is_active as isActive, password_hash as passwordHash
      FROM users
      WHERE lower(username) = lower(?)
      LIMIT 1
    `).get(username.trim()) as any;
    if (!user || !user.isActive) return null;
    if (!verifyPassword(password, user.passwordHash)) return null;

    if (typeof user.passwordHash === 'string' && !isPasswordHash(user.passwordHash)) {
      withTransaction(() => {
        db.prepare(`UPDATE users SET password_hash = ? WHERE id = ?`).run(hashPassword(password), user.id);
      });
    }

    return this.buildUserById(user.id);
  }

  getCurrentSession() {
    const session = safeReadSession();
    if (!session) return null;
    const freshUser = this.buildUserById(session.user.id);
    if (!freshUser) {
      safeWriteSession(null);
      return null;
    }
    const nextSession: AuthSession = {
      ...session,
      lastUsedAt: new Date().toISOString(),
      user: freshUser
    };
    safeWriteSession(nextSession);
    return nextSession;
  }

  login(input: unknown) {
    const payload = (input ?? {}) as Record<string, unknown>;
    const username = typeof payload.username === 'string' ? payload.username.trim() : '';
    const password = typeof payload.password === 'string' ? payload.password : '';
    if (!username || !password) throw new Error('اسم الدخول وكلمة المرور مطلوبان');
    const user = this.buildUserByCredentials(username, password);
    if (!user) throw new Error('بيانات الدخول غير صحيحة أو المستخدم غير نشط');
    const session: AuthSession = {
      token: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
      lastUsedAt: new Date().toISOString(),
      user
    };
    safeWriteSession(session);
    return session;
  }

  requireSession() {
    const session = this.getCurrentSession();
    if (!session) throw new Error('يجب تسجيل الدخول أولًا');
    return session;
  }

  logout() {
    safeWriteSession(null);
    return { loggedOut: true };
  }
}

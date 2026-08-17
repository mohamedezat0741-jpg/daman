import crypto from 'node:crypto';
import { db, withTransaction } from '../db/database.js';
import { PermissionService } from './permission.service.js';
import { hashPassword } from './password.service.js';
import { ROLE_TEMPLATES } from '../../shared/auth/role-templates.js';
import { AuditService } from './audit.service.js';

function nowIso() {
  return new Date().toISOString();
}

function requireText(value: unknown, label: string) {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!text) throw new Error(`${label} مطلوب`);
  return text;
}

function normalizeIds(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const ids = input.map((item) => (typeof item === 'string' ? item.trim() : '')).filter(Boolean);
  return Array.from(new Set(ids));
}

export class AdminService {
  constructor(
    private readonly permissionService = new PermissionService(),
    private readonly auditService = new AuditService(),
  ) {}

  private requireAdmin(actorUserId: unknown) {
    const userId = requireText(actorUserId, 'معرّف المستخدم');
    this.permissionService.ensure(userId, 'admin', 'manage', 'هذه العملية للإدارة فقط');
    return userId;
  }

  private recordAudit(input: {
    actorUserId: string;
    actionType: string;
    entityType: string;
    entityId: string;
    before?: unknown;
    after?: unknown;
    metadata?: Record<string, unknown>;
  }) {
    this.auditService.record({
      actorUserId: input.actorUserId,
      actionType: input.actionType,
      moduleKey: 'admin',
      entityType: input.entityType,
      entityId: input.entityId,
      before: input.before,
      after: input.after,
      metadata: input.metadata,
      createdAt: nowIso(),
    });
  }

  private getUserSnapshot(userId: string) {
    return this.permissionService.getUserSummary(userId);
  }

  private getRoleSnapshot(roleId: string) {
    return this.permissionService.getRoleSummary(roleId);
  }

  private assertNotLastActiveAdmin(userId: string, nextRoleIds?: string[], nextActive?: boolean) {
    const before = this.getUserSnapshot(userId);
    if (!before?.isAdminUser || !before.isActive) return;
    const adminRoleIds = new Set(this.permissionService.listRoleIdsByCodes(['admin']));
    const willRemainAdmin = Array.isArray(nextRoleIds)
      ? nextRoleIds.some((roleId) => adminRoleIds.has(roleId))
      : before.roleCodes.includes('admin');
    const willRemainActive = typeof nextActive === 'boolean' ? nextActive : before.isActive;
    if (willRemainAdmin && willRemainActive) return;
    if (this.permissionService.countActiveUsersByRoleCode('admin') <= 1) {
      throw new Error('لا يمكن تعطيل أو سحب آخر مدير نظام نشط');
    }
  }

  createUser(input: unknown) {
    const payload = (input ?? {}) as Record<string, unknown>;
    const actorUserId = this.requireAdmin(payload.actorUserId);
    const username = requireText(payload.username, 'اسم الدخول').toLowerCase();
    const fullName = requireText(payload.fullName, 'الاسم');
    const password = requireText(payload.password, 'كلمة المرور');
    const roleIds = normalizeIds(payload.roleIds);
    if (!roleIds.length) throw new Error('اختر دورًا واحدًا على الأقل');
    const id = crypto.randomUUID();
    withTransaction(() => {
      db.prepare(`INSERT INTO users (id, username, full_name, password_hash, is_active, created_at) VALUES (?, ?, ?, ?, 1, ?)`).run(id, username, fullName, hashPassword(password), nowIso());
      for (const roleId of roleIds) db.prepare(`INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)`).run(id, roleId);
    });
    const after = this.getUserSnapshot(id);
    this.recordAudit({
      actorUserId,
      actionType: 'admin.user.created',
      entityType: 'user',
      entityId: id,
      after,
      metadata: { username, roleIds },
    });
    return { id, username, fullName };
  }

  updateUser(input: unknown) {
    const payload = (input ?? {}) as Record<string, unknown>;
    const actorUserId = this.requireAdmin(payload.actorUserId);
    const userId = requireText(payload.userId, 'المستخدم');
    const before = this.getUserSnapshot(userId);
    if (!before) throw new Error('المستخدم غير موجود');
    const fullName = requireText(payload.fullName, 'الاسم');
    const username = requireText(payload.username, 'اسم الدخول').toLowerCase();
    db.prepare(`UPDATE users SET username = ?, full_name = ? WHERE id = ?`).run(username, fullName, userId);
    const after = this.getUserSnapshot(userId);
    this.recordAudit({
      actorUserId,
      actionType: 'admin.user.updated',
      entityType: 'user',
      entityId: userId,
      before,
      after,
    });
    return { userId, username, fullName };
  }

  setUserActive(input: unknown) {
    const payload = (input ?? {}) as Record<string, unknown>;
    const actorUserId = this.requireAdmin(payload.actorUserId);
    const userId = requireText(payload.userId, 'المستخدم');
    const before = this.getUserSnapshot(userId);
    if (!before) throw new Error('المستخدم غير موجود');
    const isActive = payload.isActive ? 1 : 0;
    this.assertNotLastActiveAdmin(userId, undefined, Boolean(isActive));
    db.prepare(`UPDATE users SET is_active = ? WHERE id = ?`).run(isActive, userId);
    const after = this.getUserSnapshot(userId);
    this.recordAudit({
      actorUserId,
      actionType: 'admin.user.activation_changed',
      entityType: 'user',
      entityId: userId,
      before,
      after,
      metadata: { isActive: Boolean(isActive) },
    });
    return { userId, isActive };
  }

  setUserPassword(input: unknown) {
    const payload = (input ?? {}) as Record<string, unknown>;
    const actorUserId = this.requireAdmin(payload.actorUserId);
    const userId = requireText(payload.userId, 'المستخدم');
    const before = this.getUserSnapshot(userId);
    if (!before) throw new Error('المستخدم غير موجود');
    const password = requireText(payload.password, 'كلمة المرور');
    db.prepare(`UPDATE users SET password_hash = ? WHERE id = ?`).run(hashPassword(password), userId);
    this.recordAudit({
      actorUserId,
      actionType: 'admin.user.password_changed',
      entityType: 'user',
      entityId: userId,
      before: { id: before.id, username: before.username },
      after: { id: before.id, username: before.username, passwordChanged: true },
    });
    return { userId };
  }

  setUserRoles(input: unknown) {
    const payload = (input ?? {}) as Record<string, unknown>;
    const actorUserId = this.requireAdmin(payload.actorUserId);
    const userId = requireText(payload.userId, 'المستخدم');
    const roleIds = normalizeIds(payload.roleIds);
    if (!roleIds.length) throw new Error('اختر دورًا واحدًا على الأقل');
    const before = this.getUserSnapshot(userId);
    if (!before) throw new Error('المستخدم غير موجود');
    this.assertNotLastActiveAdmin(userId, roleIds);
    withTransaction(() => {
      db.prepare(`DELETE FROM user_roles WHERE user_id = ?`).run(userId);
      for (const roleId of roleIds) db.prepare(`INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)`).run(userId, roleId);
    });
    const after = this.getUserSnapshot(userId);
    this.recordAudit({
      actorUserId,
      actionType: 'admin.user.roles_updated',
      entityType: 'user',
      entityId: userId,
      before,
      after,
      metadata: { roleIds },
    });
    return { userId, roleIds };
  }

  getPermissionMatrix() {
    return this.permissionService.getPermissionMatrix();
  }

  getRoleTemplates() {
    return ROLE_TEMPLATES.map((item) => ({
      code: item.code,
      labelAr: item.labelAr,
      descriptionAr: item.descriptionAr,
      permissionCount: item.permissionCodes.length,
      permissionCodes: item.permissionCodes,
    }));
  }

  applyRoleTemplate(input: unknown) {
    const payload = (input ?? {}) as Record<string, unknown>;
    const roleId = requireText(payload.roleId, 'الدور');
    const templateCode = requireText(payload.templateCode, 'قالب الدور');
    const actorUserId = this.requireAdmin(payload.actorUserId);
    const template = ROLE_TEMPLATES.find((item) => item.code === templateCode);
    if (!template) throw new Error('قالب الدور غير موجود');
    const before = this.getRoleSnapshot(roleId);
    if (!before) throw new Error('الدور غير موجود');
    const permissionIds = template.permissionCodes
      .map((code) => this.permissionService.getPermissionMatrix().permissions.find((permission) => permission.code === code)?.id)
      .filter(Boolean) as string[];
    const result = this.permissionService.updateRolePermissions({ roleId, permissionIds });
    const after = this.getRoleSnapshot(roleId);
    this.recordAudit({
      actorUserId,
      actionType: 'admin.role.template_applied',
      entityType: 'role',
      entityId: roleId,
      before,
      after,
      metadata: { templateCode, permissionCount: permissionIds.length },
    });
    return { roleId, templateCode, permissionIds, permissionCount: permissionIds.length, effectivePermissionCodes: result.effectivePermissionCodes };
  }

  copyRolePermissions(input: unknown) {
    const payload = (input ?? {}) as Record<string, unknown>;
    const sourceRoleId = requireText(payload.sourceRoleId, 'الدور المصدر');
    const targetRoleId = requireText(payload.targetRoleId, 'الدور الهدف');
    const actorUserId = this.requireAdmin(payload.actorUserId);
    if (sourceRoleId === targetRoleId) throw new Error('لا يمكن النسخ من نفس الدور');
    const sourceRole = this.getRoleSnapshot(sourceRoleId);
    const before = this.getRoleSnapshot(targetRoleId);
    if (!sourceRole || !before) throw new Error('الدور غير موجود');
    const permissionIds = (db.prepare(`SELECT permission_id as permissionId FROM role_permissions WHERE role_id = ? ORDER BY permission_id ASC`).all(sourceRoleId) as Array<{ permissionId: string }>).map((row) => row.permissionId);
    const result = this.permissionService.updateRolePermissions({ roleId: targetRoleId, permissionIds });
    const after = this.getRoleSnapshot(targetRoleId);
    this.recordAudit({
      actorUserId,
      actionType: 'admin.role.permissions_copied',
      entityType: 'role',
      entityId: targetRoleId,
      before,
      after,
      metadata: { sourceRoleId, sourceRoleCode: sourceRole.code, copiedPermissionsCount: permissionIds.length },
    });
    return { sourceRoleId, targetRoleId, permissionIds, permissionCount: permissionIds.length, effectivePermissionCodes: result.effectivePermissionCodes };
  }

  setRolePermissions(input: unknown) {
    const payload = (input ?? {}) as Record<string, unknown>;
    const actorUserId = this.requireAdmin(payload.actorUserId);
    const roleId = requireText(payload.roleId, 'الدور');
    const permissionIds = normalizeIds(payload.permissionIds);
    const before = this.getRoleSnapshot(roleId);
    if (!before) throw new Error('الدور غير موجود');
    const result = this.permissionService.updateRolePermissions({ roleId, permissionIds });
    const after = this.getRoleSnapshot(roleId);
    this.recordAudit({
      actorUserId,
      actionType: 'admin.role.permissions_updated',
      entityType: 'role',
      entityId: roleId,
      before,
      after,
      metadata: { permissionIds },
    });
    return result;
  }
}

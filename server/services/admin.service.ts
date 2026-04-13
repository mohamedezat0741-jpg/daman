import crypto from 'node:crypto';
import { db, withTransaction } from '../db/database.js';
import { PermissionService } from './permission.service.js';
import { hashPassword } from './password.service.js';
import { ROLE_TEMPLATES } from '../../shared/constants/role-templates.js';

function nowIso() {
  return new Date().toISOString();
}

function requireText(value: unknown, label: string) {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!text) throw new Error(`${label} مطلوب`);
  return text;
}

function normalizeRoleIds(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const ids = input.map((item) => (typeof item === 'string' ? item.trim() : '')).filter(Boolean);
  return Array.from(new Set(ids));
}

export class AdminService {
  constructor(private readonly permissionService = new PermissionService()) {}

  createUser(input: unknown) {
    const payload = (input ?? {}) as Record<string, unknown>;
    const username = requireText(payload.username, 'اسم الدخول').toLowerCase();
    const fullName = requireText(payload.fullName, 'الاسم');
    const password = requireText(payload.password, 'كلمة المرور');
    const roleIds = normalizeRoleIds(payload.roleIds);
    if (!roleIds.length) throw new Error('اختر دورًا واحدًا على الأقل');
    const id = crypto.randomUUID();
    withTransaction(() => {
      db.prepare(`INSERT INTO users (id, username, full_name, password_hash, is_active, created_at) VALUES (?, ?, ?, ?, 1, ?)`)
        .run(id, username, fullName, hashPassword(password), nowIso());
      for (const roleId of roleIds) {
        db.prepare(`INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)`)
          .run(id, roleId);
      }
    });
    return { id, username, fullName };
  }

  updateUser(input: unknown) {
    const payload = (input ?? {}) as Record<string, unknown>;
    const userId = requireText(payload.userId, 'المستخدم');
    const fullName = requireText(payload.fullName, 'الاسم');
    const username = requireText(payload.username, 'اسم الدخول').toLowerCase();
    db.prepare(`UPDATE users SET username = ?, full_name = ? WHERE id = ?`).run(username, fullName, userId);
    return { userId, username, fullName };
  }

  setUserActive(input: unknown) {
    const payload = (input ?? {}) as Record<string, unknown>;
    const userId = requireText(payload.userId, 'المستخدم');
    const isActive = payload.isActive ? 1 : 0;
    db.prepare(`UPDATE users SET is_active = ? WHERE id = ?`).run(isActive, userId);
    return { userId, isActive };
  }

  setUserPassword(input: unknown) {
    const payload = (input ?? {}) as Record<string, unknown>;
    const userId = requireText(payload.userId, 'المستخدم');
    const password = requireText(payload.password, 'كلمة المرور');
    db.prepare(`UPDATE users SET password_hash = ? WHERE id = ?`).run(hashPassword(password), userId);
    return { userId };
  }

  setUserRoles(input: unknown) {
    const payload = (input ?? {}) as Record<string, unknown>;
    const userId = requireText(payload.userId, 'المستخدم');
    const roleIds = normalizeRoleIds(payload.roleIds);
    if (!roleIds.length) throw new Error('اختر دورًا واحدًا على الأقل');
    withTransaction(() => {
      db.prepare(`DELETE FROM user_roles WHERE user_id = ?`).run(userId);
      for (const roleId of roleIds) {
        db.prepare(`INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)`).run(userId, roleId);
      }
    });
    return { userId, roleIds };
  }

  getPermissionMatrix() {
    return this.permissionService.getRolePermissions();
  }


  private logRoleAudit(input: { actorUserId: string; actionType: string; roleId: string; metadata: Record<string, unknown> }) {
    db.prepare(`
      INSERT INTO audit_logs (
        id, actor_user_id, action_type, module_key, entity_type, entity_id,
        before_json, after_json, metadata_json, correlation_id, created_at
      ) VALUES (?, ?, ?, 'Admin', 'role', ?, NULL, NULL, ?, NULL, ?)
    `).run(
      crypto.randomUUID(),
      input.actorUserId,
      input.actionType,
      input.roleId,
      JSON.stringify(input.metadata ?? {}),
      nowIso(),
    );
  }

  getRoleTemplates() {
    return ROLE_TEMPLATES.map((item) => ({
      code: item.code,
      labelAr: item.labelAr,
      descriptionAr: item.descriptionAr,
      permissionCount: item.permissions.length,
    }));
  }

  applyRoleTemplate(input: unknown) {
    const payload = (input ?? {}) as Record<string, unknown>;
    const roleId = requireText(payload.roleId, 'الدور');
    const templateCode = requireText(payload.templateCode, 'قالب الدور');
    const actorUserId = requireText(payload.actorUserId, 'معرّف المستخدم');
    const template = ROLE_TEMPLATES.find((item) => item.code === templateCode);
    if (!template) throw new Error('قالب الدور غير موجود');
    const role = db.prepare(`SELECT id, code, name_ar as nameAr FROM roles WHERE id = ?`).get(roleId) as { id: string; code: string; nameAr: string } | undefined;
    if (!role) throw new Error('الدور غير موجود');

    const allPermissions = db.prepare(`SELECT id, module_key as moduleKey, action_key as actionKey, code FROM permissions`).all() as Array<{ id: string; moduleKey: string; actionKey: string; code: string }>;
    const permissionIds = Array.from(new Set(template.permissions.flatMap((wanted) => allPermissions
      .filter((permission) => (wanted.moduleKey === '*' || permission.moduleKey === wanted.moduleKey) && (wanted.actionKey === '*' || permission.actionKey === wanted.actionKey))
      .map((permission) => permission.id))));

    this.permissionService.updateRolePermissions({ roleId, permissionIds });
    this.logRoleAudit({ actorUserId, actionType: 'admin.apply_role_template', roleId, metadata: { templateCode, permissionCount: permissionIds.length } });
    return { roleId, templateCode, permissionIds, permissionCount: permissionIds.length };
  }

  copyRolePermissions(input: unknown) {
    const payload = (input ?? {}) as Record<string, unknown>;
    const sourceRoleId = requireText(payload.sourceRoleId, 'الدور المصدر');
    const targetRoleId = requireText(payload.targetRoleId, 'الدور الهدف');
    const actorUserId = requireText(payload.actorUserId, 'معرّف المستخدم');
    if (sourceRoleId === targetRoleId) throw new Error('لا يمكن النسخ من نفس الدور');
    const sourceRole = db.prepare(`SELECT id FROM roles WHERE id = ?`).get(sourceRoleId) as { id: string } | undefined;
    const targetRole = db.prepare(`SELECT id FROM roles WHERE id = ?`).get(targetRoleId) as { id: string } | undefined;
    if (!sourceRole || !targetRole) throw new Error('الدور غير موجود');
    const permissionIds = (db.prepare(`SELECT permission_id as permissionId FROM role_permissions WHERE role_id = ? ORDER BY permission_id ASC`).all(sourceRoleId) as Array<{ permissionId: string }>).map((row) => row.permissionId);
    this.permissionService.updateRolePermissions({ roleId: targetRoleId, permissionIds });
    this.logRoleAudit({ actorUserId, actionType: 'admin.copy_role_permissions', roleId: targetRoleId, metadata: { sourceRoleId, copiedPermissionsCount: permissionIds.length } });
    return { sourceRoleId, targetRoleId, permissionIds, permissionCount: permissionIds.length };
  }

  setRolePermissions(input: unknown) {
    const payload = (input ?? {}) as Record<string, unknown>;
    const roleId = requireText(payload.roleId, 'الدور');
    const permissionIds = normalizeRoleIds(payload.permissionIds);
    return this.permissionService.updateRolePermissions({ roleId, permissionIds });
  }

}

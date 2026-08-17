import { db, withTransaction } from '../db/database.js';
import { PERMISSION_REGISTRY } from '../../shared/auth/permission-registry.js';
import { ROLE_TEMPLATES, SYSTEM_ROLE_CODES, SYSTEM_ROLE_TEMPLATE_BY_CODE, type SystemRoleCode } from '../../shared/auth/role-templates.js';
import { assertValidPermissionCode, canPerformAction, expandPermissionCodes, normalizePermissionCode, toPermissionCode } from '../../shared/auth/permission-engine.js';

type RoleRecord = { id: string; code: string; nameAr: string };

const REGISTRY_BY_CODE = new Map(PERMISSION_REGISTRY.map((item) => [item.code, item]));
const REGISTRY_BY_ID = new Map(PERMISSION_REGISTRY.map((item) => [item.id, item]));
const SYSTEM_ROLE_SET = new Set<string>(SYSTEM_ROLE_CODES);
const VIEW_CODE_BY_MODULE = new Map<string, string>();

for (const permission of PERMISSION_REGISTRY) {
  if (permission.actionKey === 'view') VIEW_CODE_BY_MODULE.set(permission.moduleKey, permission.code);
}

const SYSTEM_ROLE_DEFINITIONS = [
  { id: 'role-admin', code: 'admin', nameAr: 'مدير النظام', templateCode: 'template-admin' },
  { id: 'role-cashier', code: 'cashier', nameAr: 'كاشير', templateCode: 'template-cashier' },
  { id: 'role-inventory', code: 'inventory', nameAr: 'مسؤول مخزون', templateCode: 'template-inventory' },
  { id: 'role-finance', code: 'finance', nameAr: 'مسؤول مالي', templateCode: 'template-finance' },
] as const;

function inferSeedRolePermissionCodes(roleCode: string) {
  if (!SYSTEM_ROLE_SET.has(roleCode)) return [];
  const templateCode = SYSTEM_ROLE_TEMPLATE_BY_CODE[roleCode as SystemRoleCode];
  const template = ROLE_TEMPLATES.find((item) => item.code === templateCode);
  return template?.permissionCodes ?? [];
}

function uniqueSorted(values: Iterable<string>) {
  return Array.from(new Set(Array.from(values).filter(Boolean))).sort((a, b) => a.localeCompare(b));
}

export class PermissionService {
  private static hydrated = false;

  private ensureBaselinePermissions() {
    if (PermissionService.hydrated) return;
    withTransaction(() => {
      const insertStmt = db.prepare(`INSERT OR IGNORE INTO permissions (id, module_key, action_key, code) VALUES (?, ?, ?, ?)`);
      const updateStmt = db.prepare(`UPDATE permissions SET module_key = ?, action_key = ?, code = ? WHERE id = ? AND (module_key <> ? OR action_key <> ? OR code <> ?)`);
      for (const permission of PERMISSION_REGISTRY) {
        insertStmt.run(permission.id, permission.moduleKey, permission.actionKey, permission.code);
        updateStmt.run(permission.moduleKey, permission.actionKey, permission.code, permission.id, permission.moduleKey, permission.actionKey, permission.code);
      }

      const insertRole = db.prepare(`INSERT OR IGNORE INTO roles (id, code, name_ar, created_at) VALUES (?, ?, ?, ?)`);
      const updateRole = db.prepare(`UPDATE roles SET name_ar = ? WHERE id = ? AND name_ar <> ?`);
      const now = new Date().toISOString();
      for (const role of SYSTEM_ROLE_DEFINITIONS) {
        insertRole.run(role.id, role.code, role.nameAr, now);
        updateRole.run(role.nameAr, role.id, role.nameAr);
      }

      const roleRows = db.prepare(`SELECT id, code FROM roles`).all() as Array<{ id: string; code: string }>;
      const grant = db.prepare(`INSERT OR IGNORE INTO role_permissions (role_id, permission_id) VALUES (?, ?)`);
      for (const role of roleRows) {
        const defaults = inferSeedRolePermissionCodes(role.code);
        for (const code of defaults) {
          const permission = REGISTRY_BY_CODE.get(code);
          if (permission) grant.run(role.id, permission.id);
        }
      }
    });
    PermissionService.hydrated = true;
  }

  private listRolePermissionCodes(roleId: string) {
    const codes = (db.prepare(`
      SELECT DISTINCT p.code as code
      FROM role_permissions rp
      JOIN permissions p ON p.id = rp.permission_id
      WHERE rp.role_id = ?
      ORDER BY p.code ASC
    `).all(roleId) as Array<{ code: string }>).map((row) => normalizePermissionCode(row.code));
    return uniqueSorted(codes);
  }

  private listRolePermissionIdsByCodes(codes: Iterable<string>) {
    const normalized = uniqueSorted(Array.from(codes, (item) => normalizePermissionCode(item)));
    if (!normalized.length) return [] as string[];
    const result: string[] = [];
    for (const code of normalized) {
      const registryItem = REGISTRY_BY_CODE.get(code);
      if (registryItem) result.push(registryItem.id);
    }
    return uniqueSorted(result);
  }

  private validatePermissionDependencies(directCodes: string[]) {
    const expandedCodes = expandPermissionCodes(directCodes);
    for (const code of directCodes) {
      const permission = REGISTRY_BY_CODE.get(code);
      if (!permission) continue;
      if (permission.actionKey === 'view') continue;
      const viewCode = VIEW_CODE_BY_MODULE.get(permission.moduleKey);
      if (!viewCode) continue;
      if (expandedCodes.has(viewCode)) continue;
      throw new Error(`لا يمكن منح ${code} بدون ${viewCode}`);
    }
  }

  getRolePermissions() {
    return this.getPermissionMatrix();
  }

  getPermissionMatrix() {
    this.ensureBaselinePermissions();
    const roles = db.prepare(`SELECT id, code, name_ar as nameAr FROM roles ORDER BY code ASC`).all() as Array<{ id: string; code: string; nameAr: string }>;
    const permissions = PERMISSION_REGISTRY
      .map((item) => ({
        id: item.id,
        moduleKey: item.moduleKey,
        actionKey: item.actionKey,
        code: item.code,
        labelAr: item.labelAr,
        descriptionAr: item.descriptionAr ?? `صلاحية ${item.labelAr}`,
        category: item.category,
        risk: item.risk,
      }))
      .sort((a, b) => a.moduleKey.localeCompare(b.moduleKey) || a.actionKey.localeCompare(b.actionKey));
    const rolePermissions = roles.flatMap((role) => this.listRolePermissionIdsByCodes(this.listRolePermissionCodes(role.id)).map((permissionId) => ({ roleId: role.id, permissionId })));
    const effectiveByRole = roles.map((role) => {
      const directCodes = this.listRolePermissionCodes(role.id);
      const effectiveCodes = uniqueSorted(expandPermissionCodes(directCodes));
      return {
        roleId: role.id,
        roleCode: role.code,
        directPermissionCodes: directCodes,
        effectivePermissionCodes: effectiveCodes,
      };
    });
    return { roles, permissions, rolePermissions, effectiveByRole };
  }

  getRoleById(roleId: string) {
    this.ensureBaselinePermissions();
    if (!roleId?.trim()) return null;
    const row = db.prepare(`SELECT id, code, name_ar as nameAr FROM roles WHERE id = ?`).get(roleId) as RoleRecord | undefined;
    return row ?? null;
  }

  isSystemRole(roleCode: string) {
    return SYSTEM_ROLE_SET.has(String(roleCode ?? '').trim());
  }

  getRoleSummary(roleId: string) {
    this.ensureBaselinePermissions();
    const role = this.getRoleById(roleId);
    if (!role) return null;
    const directPermissionCodes = this.listRolePermissionCodes(role.id);
    const effectivePermissionCodes = uniqueSorted(expandPermissionCodes(directPermissionCodes));
    return {
      ...role,
      isSystemRole: this.isSystemRole(role.code),
      directPermissionCodes,
      effectivePermissionCodes,
    };
  }

  getUserRoleCodes(userId: string) {
    this.ensureBaselinePermissions();
    if (!userId?.trim()) return [] as string[];
    const rows = db.prepare(`
      SELECT DISTINCT r.code as code
      FROM user_roles ur
      JOIN roles r ON r.id = ur.role_id
      WHERE ur.user_id = ?
      ORDER BY r.code ASC
    `).all(userId) as Array<{ code: string }>;
    return uniqueSorted(rows.map((row) => String(row.code || '').trim()));
  }

  userHasRoleCode(userId: string, roleCode: string) {
    return this.getUserRoleCodes(userId).includes(String(roleCode ?? '').trim());
  }

  countActiveUsersByRoleCode(roleCode: string) {
    this.ensureBaselinePermissions();
    const row = db.prepare(`
      SELECT COUNT(DISTINCT u.id) as count
      FROM users u
      JOIN user_roles ur ON ur.user_id = u.id
      JOIN roles r ON r.id = ur.role_id
      WHERE u.is_active = 1 AND r.code = ?
    `).get(String(roleCode ?? '').trim()) as { count: number } | undefined;
    return Number(row?.count ?? 0);
  }

  listRoleIdsByCodes(roleCodes: Iterable<string>) {
    this.ensureBaselinePermissions();
    const normalized = uniqueSorted(roleCodes);
    if (!normalized.length) return [] as string[];
    const lookup = db.prepare(`SELECT id FROM roles WHERE code = ? LIMIT 1`);
    const roleIds: string[] = [];
    for (const code of normalized) {
      const row = lookup.get(code) as { id: string } | undefined;
      if (row?.id) roleIds.push(row.id);
    }
    return uniqueSorted(roleIds);
  }

  listUserPermissionCodes(userId: string) {
    this.ensureBaselinePermissions();
    if (!userId?.trim()) return [];
    const rawCodes = (db.prepare(`
      SELECT DISTINCT p.code as code
      FROM user_roles ur
      JOIN role_permissions rp ON rp.role_id = ur.role_id
      JOIN permissions p ON p.id = rp.permission_id
      WHERE ur.user_id = ?
      ORDER BY p.code ASC
    `).all(userId) as Array<{ code: string }>).map((row) => row.code);
    const normalized = rawCodes.map((code) => normalizePermissionCode(code)).filter(Boolean);
    return uniqueSorted(expandPermissionCodes(normalized));
  }

  getUserSummary(userId: string) {
    this.ensureBaselinePermissions();
    if (!userId?.trim()) return null;
    const user = db.prepare(`
      SELECT id, username, full_name as fullName, is_active as isActive
      FROM users
      WHERE id = ?
      LIMIT 1
    `).get(userId) as { id: string; username: string; fullName: string; isActive: number } | undefined;
    if (!user) return null;
    const roleCodes = this.getUserRoleCodes(userId);
    const effectivePermissionCodes = this.listUserPermissionCodes(userId);
    return {
      ...user,
      isActive: Boolean(user.isActive),
      roleCodes,
      effectivePermissionCodes,
      isAdminUser: roleCodes.includes('admin') || effectivePermissionCodes.includes('admin.manage'),
    };
  }

  updateRolePermissions(input: { roleId: string; permissionIds: string[] }) {
    this.ensureBaselinePermissions();
    if (!input.roleId?.trim()) throw new Error('الدور مطلوب');
    const role = this.getRoleById(input.roleId);
    if (!role) throw new Error('الدور غير موجود');
    const normalizedPermissionIds = uniqueSorted((input.permissionIds ?? []).map((item) => String(item || '').trim()));
    for (const id of normalizedPermissionIds) {
      assertValidPermissionCode(id);
      if (!REGISTRY_BY_ID.has(id)) throw new Error(`صلاحية غير معروفة: ${id}`);
    }
    const directCodes = uniqueSorted(normalizedPermissionIds.map((id) => REGISTRY_BY_ID.get(id)?.code ?? ''));
    if (this.isSystemRole(role.code) && !directCodes.length) {
      throw new Error('لا يمكن تفريغ صلاحيات دور نظامي بالكامل');
    }
    if (role.code === 'admin' && !expandPermissionCodes(directCodes).has('admin.manage')) {
      throw new Error('لا يمكن إزالة admin.manage من دور مدير النظام');
    }
    this.validatePermissionDependencies(directCodes);
    withTransaction(() => {
      db.prepare(`DELETE FROM role_permissions WHERE role_id = ?`).run(input.roleId);
      const insert = db.prepare(`INSERT INTO role_permissions (role_id, permission_id) VALUES (?, ?)`);
      for (const permissionId of normalizedPermissionIds) insert.run(input.roleId, permissionId);
    });
    const effectivePermissionCodes = uniqueSorted(expandPermissionCodes(directCodes));
    return { roleId: input.roleId, permissionIds: normalizedPermissionIds, effectivePermissionCodes };
  }

  userHasPermission(userId: string, moduleKey: string, actionKey: string) {
    this.ensureBaselinePermissions();
    if (!userId?.trim()) return false;
    const directCodes = this.listUserPermissionCodes(userId);
    return canPerformAction(directCodes, moduleKey, actionKey);
  }

  ensure(userId: string, moduleKey: string, actionKey: string, label?: string) {
    this.ensureBaselinePermissions();
    if (!this.userHasPermission(userId, moduleKey, actionKey)) {
      throw new Error(label ?? `ليس لديك صلاحية ${toPermissionCode(moduleKey, actionKey)}`);
    }
    return true;
  }
}

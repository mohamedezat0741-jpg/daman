import { DatabaseSync } from 'node:sqlite';
import { bootstrapIsolatedEnv, initCore, assert } from './_helpers.js';
import { PermissionService } from '../../app/server/services/permission.service.js';
import { AdminService } from '../../app/server/services/admin.service.js';

function expectThrow(fn: () => unknown, includes: string) {
  try {
    fn();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error ?? '');
    if (!message.includes(includes)) {
      throw new Error(`Expected error to include "${includes}" but got "${message}"`);
    }
    return;
  }
  throw new Error(`Expected function to throw: ${includes}`);
}

function getRoleId(db: DatabaseSync, code: string) {
  const row = db.prepare('SELECT id FROM roles WHERE code = ? LIMIT 1').get(code) as { id: string } | undefined;
  if (!row?.id) throw new Error(`Role not found: ${code}`);
  return row.id;
}

function getPermissionId(db: DatabaseSync, code: string) {
  const row = db.prepare('SELECT id FROM permissions WHERE code = ? LIMIT 1').get(code) as { id: string } | undefined;
  if (!row?.id) throw new Error(`Permission not found: ${code}`);
  return row.id;
}

function countAdminAuditRows(db: DatabaseSync) {
  const row = db.prepare("SELECT COUNT(*) as count FROM audit_logs WHERE module_key = 'admin'").get() as { count: number } | undefined;
  return Number(row?.count ?? 0);
}

async function main() {
  bootstrapIsolatedEnv('daman-phase29-auth-hardening');
  await initCore();

  const dbPath = process.env.DAMAN_DB_PATH!;
  const db = new DatabaseSync(dbPath);
  const permissionService = new PermissionService();
  const adminService = new AdminService();
  const actorUserId = 'user-admin';

  const matrix = permissionService.getPermissionMatrix();
  const roleCodes = matrix.roles.map((role) => role.code).sort((a, b) => a.localeCompare(b));
  for (const code of ['admin', 'cashier', 'inventory', 'finance']) {
    assert(roleCodes.includes(code), `system role must exist: ${code}`);
  }

  const inventoryRoleId = getRoleId(db, 'inventory');
  const adminRoleId = getRoleId(db, 'admin');
  const cashierRoleId = getRoleId(db, 'cashier');
  const stockCountPostId = getPermissionId(db, 'stock_count.post');
  const adminManageId = getPermissionId(db, 'admin.manage');

  expectThrow(
    () => permissionService.updateRolePermissions({ roleId: inventoryRoleId, permissionIds: [stockCountPostId] }),
    'stock_count.view'
  );

  expectThrow(
    () => permissionService.updateRolePermissions({ roleId: adminRoleId, permissionIds: [] }),
    'لا يمكن تفريغ صلاحيات دور نظامي بالكامل'
  );

  expectThrow(
    () => permissionService.updateRolePermissions({ roleId: adminRoleId, permissionIds: [stockCountPostId] }),
    'لا يمكن إزالة admin.manage'
  );

  expectThrow(
    () => adminService.setUserActive({ actorUserId, userId: 'user-admin', isActive: false }),
    'آخر مدير نظام نشط'
  );

  expectThrow(
    () => adminService.setUserRoles({ actorUserId, userId: 'user-admin', roleIds: [cashierRoleId] }),
    'آخر مدير نظام نشط'
  );

  const beforeAuditCount = countAdminAuditRows(db);
  const created = adminService.createUser({
    actorUserId,
    username: 'auth-check-user',
    fullName: 'Auth Check User',
    password: '123456',
    roleIds: [cashierRoleId],
  });
  const afterCreateAuditCount = countAdminAuditRows(db);
  assert(afterCreateAuditCount === beforeAuditCount + 1, 'creating user must write one admin audit row');

  adminService.setUserPassword({ actorUserId, userId: created.id, password: '654321' });
  adminService.setUserRoles({ actorUserId, userId: created.id, roleIds: [cashierRoleId, inventoryRoleId] });
  const finalAuditCount = countAdminAuditRows(db);
  assert(finalAuditCount === beforeAuditCount + 3, 'password + roles updates must write admin audit rows');

  const createdUser = permissionService.getUserSummary(created.id);
  assert(Boolean(createdUser), 'created user summary must exist');
  assert(createdUser?.roleCodes.includes('cashier'), 'created user must keep cashier role');
  assert(createdUser?.roleCodes.includes('inventory'), 'created user must receive inventory role');

  const adminRoleSummary = permissionService.getRoleSummary(adminRoleId);
  assert(adminRoleSummary?.effectivePermissionCodes.includes('admin.manage'), 'admin role must keep admin.manage');
  assert(permissionService.userHasPermission('user-admin', 'admin', 'manage'), 'seed admin user must keep admin.manage');
  assert(!permissionService.userHasPermission('user-cashier', 'admin', 'manage'), 'cashier must not gain admin.manage');
  assert(permissionService.userHasPermission('user-cashier', 'printing', 'execute'), 'cashier should keep printing.execute');

  console.log('✅ authorization hardening verification passed', {
    roles: roleCodes,
    beforeAuditCount,
    finalAuditCount,
    createdUserId: created.id,
    checkedPermissionIds: { stockCountPostId, adminManageId },
  });
}

main();

import { DatabaseSync } from 'node:sqlite';
import { bootstrapIsolatedEnv, initCore } from './_helpers.js';
import { canAccessModule, hasPermission, type SessionUserLike } from '../../app/shared/auth/permission-helpers.js';
import { ROLE_TEMPLATES } from '../../app/shared/constants/role-templates.js';
import { PermissionService } from '../../app/server/services/permission.service.js';

function assert(condition: unknown, message: string): void {
  if (!condition) throw new Error(message);
}

type RoleExpectation = {
  roleCode: string;
  visibleModules: string[];
  hiddenModules: string[];
  allowedActions: Array<{ moduleKey: string; actionKey: string }>;
  blockedActions: Array<{ moduleKey: string; actionKey: string }>;
};

const ROLE_EXPECTATIONS: RoleExpectation[] = [
  {
    roleCode: 'admin',
    visibleModules: ['dashboard', 'pos', 'products', 'customers', 'suppliers', 'purchases', 'stock_count', 'cashbox', 'wallet_transfers', 'service_machines', 'repairs', 'perfumes', 'expenses', 'admin', 'settings'],
    hiddenModules: [],
    allowedActions: [
      { moduleKey: 'admin', actionKey: 'manage' },
      { moduleKey: 'settings', actionKey: 'manage' },
      { moduleKey: 'pos', actionKey: 'create_sale' },
      { moduleKey: 'expenses', actionKey: 'create' },
    ],
    blockedActions: [],
  },
  {
    roleCode: 'cashier',
    visibleModules: ['dashboard', 'pos', 'returns', 'repairs', 'cashbox', 'wallet_transfers', 'expenses', 'service_machines'],
    hiddenModules: ['admin', 'settings', 'products', 'perfumes', 'suppliers', 'purchases'],
    allowedActions: [
      { moduleKey: 'pos', actionKey: 'create_sale' },
      { moduleKey: 'repairs', actionKey: 'collect_payment' },
      { moduleKey: 'wallet_transfers', actionKey: 'create' },
    ],
    blockedActions: [
      { moduleKey: 'admin', actionKey: 'manage' },
      { moduleKey: 'settings', actionKey: 'manage' },
      { moduleKey: 'service_machines', actionKey: 'settle' },
    ],
  },
  {
    roleCode: 'inventory',
    visibleModules: ['dashboard', 'products', 'categories', 'suppliers', 'purchases', 'inventory', 'stock_count', 'barcode'],
    hiddenModules: ['admin', 'settings', 'wallet_transfers', 'service_machines'],
    allowedActions: [
      { moduleKey: 'products', actionKey: 'edit' },
      { moduleKey: 'purchases', actionKey: 'post' },
      { moduleKey: 'stock_count', actionKey: 'post' },
    ],
    blockedActions: [
      { moduleKey: 'admin', actionKey: 'manage' },
      { moduleKey: 'financial_control', actionKey: 'adjust' },
    ],
  },
  {
    roleCode: 'finance',
    visibleModules: ['dashboard', 'customers', 'cashbox', 'expenses', 'wallet_transfers', 'service_machines', 'financial_control', 'reports', 'audit'],
    hiddenModules: ['admin', 'settings', 'products', 'stock_count'],
    allowedActions: [
      { moduleKey: 'cashbox', actionKey: 'close_session' },
      { moduleKey: 'wallet_transfers', actionKey: 'reverse' },
      { moduleKey: 'financial_control', actionKey: 'adjust' },
    ],
    blockedActions: [
      { moduleKey: 'admin', actionKey: 'manage' },
      { moduleKey: 'products', actionKey: 'edit' },
    ],
  },
];

function loadUserLikeForRole(db: DatabaseSync, roleCode: string): SessionUserLike {
  const role = db.prepare('SELECT id, code FROM roles WHERE code = ? LIMIT 1').get(roleCode) as { id: string; code: string } | undefined;
  if (!role) throw new Error(`الدور غير موجود: ${roleCode}`);
  const permissionCodes = (db.prepare(`
    SELECT DISTINCT p.code as code
    FROM role_permissions rp
    JOIN permissions p ON p.id = rp.permission_id
    WHERE rp.role_id = ?
    ORDER BY p.code ASC
  `).all(role.id) as Array<{ code: string }>).map((row) => String(row.code));
  return { id: `verify-${role.code}`, roleIds: [role.id], permissionCodes };
}

function verifyRole(user: SessionUserLike, expectation: RoleExpectation): void {
  for (const moduleKey of expectation.visibleModules) {
    assert(canAccessModule(user, moduleKey), `الدور ${expectation.roleCode} يجب أن يرى ${moduleKey}`);
  }
  for (const moduleKey of expectation.hiddenModules) {
    assert(!canAccessModule(user, moduleKey), `الدور ${expectation.roleCode} يجب ألا يرى ${moduleKey}`);
  }
  for (const action of expectation.allowedActions) {
    assert(hasPermission(user, action.moduleKey, action.actionKey), `الدور ${expectation.roleCode} يجب أن يملك ${action.moduleKey}.${action.actionKey}`);
  }
  for (const action of expectation.blockedActions) {
    assert(!hasPermission(user, action.moduleKey, action.actionKey), `الدور ${expectation.roleCode} يجب ألا يملك ${action.moduleKey}.${action.actionKey}`);
  }
}

function verifyTemplates(db: DatabaseSync) {
  const permissionRows = db.prepare('SELECT module_key as moduleKey, action_key as actionKey FROM permissions').all() as Array<{ moduleKey: string; actionKey: string }>;
  for (const template of ROLE_TEMPLATES) {
    if (template.permissions.some((item) => item.moduleKey === '*' || item.actionKey === '*')) continue;
    for (const wanted of template.permissions) {
      const found = permissionRows.some((row) => row.moduleKey === wanted.moduleKey && row.actionKey === wanted.actionKey);
      assert(found, `القالب ${template.code} يشير إلى صلاحية غير موجودة: ${wanted.moduleKey}.${wanted.actionKey}`);
    }
  }
}

async function main() {
  bootstrapIsolatedEnv('daman-phase29-role-verification');
  await initCore();
  const dbPath = process.env.DAMAN_DB_PATH!;
  const db = new DatabaseSync(dbPath);
  new PermissionService().getRolePermissions();
  verifyTemplates(db);
  for (const expectation of ROLE_EXPECTATIONS) {
    const user = loadUserLikeForRole(db, expectation.roleCode);
    verifyRole(user, expectation);
    console.log(`✅ ${expectation.roleCode}`);
  }
  console.log('✅ role verification passed');
}

main();

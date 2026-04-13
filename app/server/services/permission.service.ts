import { db, withTransaction } from '../db/database.js';

type PermissionSeed = {
  id: string;
  moduleKey: string;
  actionKey: string;
  code: string;
  cashierDefault?: boolean;
};

const REQUIRED_PERMISSIONS: PermissionSeed[] = [
  { id: 'perm-pos-sale', moduleKey: 'POS', actionKey: 'create_sale', code: 'POS.CREATE_SALE', cashierDefault: true },
  { id: 'perm-ret-return', moduleKey: 'Returns', actionKey: 'create_return', code: 'RETURNS.CREATE', cashierDefault: true },
  { id: 'perm-prod-view', moduleKey: 'Products', actionKey: 'view', code: 'PRODUCTS.VIEW' },
  { id: 'perm-prod-create', moduleKey: 'Products', actionKey: 'create', code: 'PRODUCTS.CREATE' },
  { id: 'perm-prod-edit', moduleKey: 'Products', actionKey: 'edit', code: 'PRODUCTS.EDIT' },
  { id: 'perm-perfumes-view', moduleKey: 'Perfumes', actionKey: 'view', code: 'PERFUMES.VIEW' },
  { id: 'perm-perfumes-manage-catalog', moduleKey: 'Perfumes', actionKey: 'manage_catalog', code: 'PERFUMES.MANAGE_CATALOG' },
  { id: 'perm-perfumes-manage-formula', moduleKey: 'Perfumes', actionKey: 'manage_formula', code: 'PERFUMES.MANAGE_FORMULA' },
  { id: 'perm-perfumes-manage-raw-materials', moduleKey: 'Perfumes', actionKey: 'manage_raw_materials', code: 'PERFUMES.MANAGE_RAW_MATERIALS' },
  { id: 'perm-perfumes-manage-packaging', moduleKey: 'Perfumes', actionKey: 'manage_packaging', code: 'PERFUMES.MANAGE_PACKAGING' },
  { id: 'perm-perfumes-manage-purchases', moduleKey: 'Perfumes', actionKey: 'manage_purchases', code: 'PERFUMES.MANAGE_PURCHASES' },
  { id: 'perm-perfumes-manage-production', moduleKey: 'Perfumes', actionKey: 'manage_production', code: 'PERFUMES.MANAGE_PRODUCTION' },
  { id: 'perm-perfumes-reconcile-production', moduleKey: 'Perfumes', actionKey: 'reconcile_production', code: 'PERFUMES.RECONCILE_PRODUCTION' },
  { id: 'perm-perfumes-print-labels', moduleKey: 'Perfumes', actionKey: 'print_labels', code: 'PERFUMES.PRINT_LABELS' },
  { id: 'perm-perfumes-view-reports', moduleKey: 'Perfumes', actionKey: 'view_reports', code: 'PERFUMES.VIEW_REPORTS' },
  { id: 'perm-perfumes-export-reports', moduleKey: 'Perfumes', actionKey: 'export_reports', code: 'PERFUMES.EXPORT_REPORTS' },
  { id: 'perm-perfumes-manage-recommendations', moduleKey: 'Perfumes', actionKey: 'manage_recommendations', code: 'PERFUMES.MANAGE_RECOMMENDATIONS' },
  { id: 'perm-perfumes-create', moduleKey: 'Perfumes', actionKey: 'create', code: 'PERFUMES.CREATE' },
  { id: 'perm-perfumes-edit', moduleKey: 'Perfumes', actionKey: 'edit', code: 'PERFUMES.EDIT' },
  { id: 'perm-expenses-view', moduleKey: 'Expenses', actionKey: 'view', code: 'EXPENSES.VIEW', cashierDefault: true },
  { id: 'perm-expenses-create', moduleKey: 'Expenses', actionKey: 'create', code: 'EXPENSES.CREATE', cashierDefault: true },
  { id: 'perm-expenses-create-category', moduleKey: 'Expenses', actionKey: 'create_category', code: 'EXPENSES.CREATE_CATEGORY' },
  { id: 'perm-dashboard-view', moduleKey: 'Dashboard', actionKey: 'view', code: 'DASHBOARD.VIEW', cashierDefault: true },
  { id: 'perm-admin', moduleKey: 'Admin', actionKey: 'manage', code: 'ADMIN.MANAGE' },
  { id: 'perm-settings', moduleKey: 'Settings', actionKey: 'manage', code: 'SETTINGS.MANAGE' },
  { id: 'perm-cashbox-reconcile', moduleKey: 'Cashbox', actionKey: 'reconcile', code: 'CASHBOX.RECONCILE', cashierDefault: true },
  { id: 'perm-cashbox-close-session', moduleKey: 'Cashbox', actionKey: 'close_session', code: 'CASHBOX.CLOSE_SESSION', cashierDefault: true },
  { id: 'perm-fin-control-manage', moduleKey: 'Financial Control', actionKey: 'manage', code: 'FINANCIAL_CONTROL.MANAGE' },
  { id: 'perm-fin-control-adjust', moduleKey: 'Financial Control', actionKey: 'adjust', code: 'FINANCIAL_CONTROL.ADJUST' },
  { id: 'perm-repairs-create', moduleKey: 'Repairs', actionKey: 'create', code: 'REPAIRS.CREATE', cashierDefault: true },
  { id: 'perm-repairs-edit-status', moduleKey: 'Repairs', actionKey: 'edit_status', code: 'REPAIRS.EDIT_STATUS', cashierDefault: true },
  { id: 'perm-repairs-collect-payment', moduleKey: 'Repairs', actionKey: 'collect_payment', code: 'REPAIRS.COLLECT_PAYMENT', cashierDefault: true },
  { id: 'perm-wallet-transfers-view', moduleKey: 'Wallet Transfers', actionKey: 'view', code: 'WALLET_TRANSFERS.VIEW', cashierDefault: true },
  { id: 'perm-wallet-transfers-create', moduleKey: 'Wallet Transfers', actionKey: 'create', code: 'WALLET_TRANSFERS.CREATE', cashierDefault: true },
  { id: 'perm-wallet-transfers-reverse', moduleKey: 'Wallet Transfers', actionKey: 'reverse', code: 'WALLET_TRANSFERS.REVERSE' },
  { id: 'perm-wallet-transfers-unlock-wallet', moduleKey: 'Wallet Transfers', actionKey: 'unlock_wallet', code: 'WALLET_TRANSFERS.UNLOCK_WALLET' },
  { id: 'perm-wallet-transfers-export', moduleKey: 'Wallet Transfers', actionKey: 'export', code: 'WALLET_TRANSFERS.EXPORT' },
  { id: 'perm-wallet-transfers-edit', moduleKey: 'Wallet Transfers', actionKey: 'edit', code: 'WALLET_TRANSFERS.EDIT' },
  { id: 'perm-wallet-transfers-archive', moduleKey: 'Wallet Transfers', actionKey: 'archive', code: 'WALLET_TRANSFERS.ARCHIVE' },
  { id: 'perm-wallet-transfers-delete', moduleKey: 'Wallet Transfers', actionKey: 'delete', code: 'WALLET_TRANSFERS.DELETE' },
  { id: 'perm-service-machines-view', moduleKey: 'Service Machines', actionKey: 'view', code: 'SERVICE_MACHINES.VIEW', cashierDefault: true },
  { id: 'perm-service-machines-create', moduleKey: 'Service Machines', actionKey: 'create', code: 'SERVICE_MACHINES.CREATE' },
  { id: 'perm-service-machines-recharge', moduleKey: 'Service Machines', actionKey: 'recharge', code: 'SERVICE_MACHINES.RECHARGE' },
  { id: 'perm-service-machines-sell', moduleKey: 'Service Machines', actionKey: 'sell', code: 'SERVICE_MACHINES.SELL', cashierDefault: true },
  { id: 'perm-service-machines-settle', moduleKey: 'Service Machines', actionKey: 'settle', code: 'SERVICE_MACHINES.SETTLE' },
  { id: 'perm-service-machines-reverse', moduleKey: 'Service Machines', actionKey: 'reverse', code: 'SERVICE_MACHINES.REVERSE' },
  { id: 'perm-service-machines-export', moduleKey: 'Service Machines', actionKey: 'export', code: 'SERVICE_MACHINES.EXPORT' },
  { id: 'perm-service-machines-edit', moduleKey: 'Service Machines', actionKey: 'edit', code: 'SERVICE_MACHINES.EDIT' },
  { id: 'perm-service-machines-archive', moduleKey: 'Service Machines', actionKey: 'archive', code: 'SERVICE_MACHINES.ARCHIVE' },
  { id: 'perm-service-machines-delete', moduleKey: 'Service Machines', actionKey: 'delete', code: 'SERVICE_MACHINES.DELETE' }
];

export class PermissionService {
  private static hydrated = false;

  private ensureBaselinePermissions() {
    if (PermissionService.hydrated) return;
    withTransaction(() => {
      for (const permission of REQUIRED_PERMISSIONS) {
        db.prepare(`INSERT OR IGNORE INTO permissions (id, module_key, action_key, code) VALUES (?, ?, ?, ?)`)
          .run(permission.id, permission.moduleKey, permission.actionKey, permission.code);
      }

      const adminRole = db.prepare(`SELECT id FROM roles WHERE code = 'admin' LIMIT 1`).get() as { id: string } | undefined;
      if (adminRole?.id) {
        const grant = db.prepare(`INSERT OR IGNORE INTO role_permissions (role_id, permission_id) VALUES (?, ?)`);
        for (const permission of REQUIRED_PERMISSIONS) grant.run(adminRole.id, permission.id);
      }

      const cashierRole = db.prepare(`SELECT id FROM roles WHERE code = 'cashier' LIMIT 1`).get() as { id: string } | undefined;
      if (cashierRole?.id) {
        const grant = db.prepare(`INSERT OR IGNORE INTO role_permissions (role_id, permission_id) VALUES (?, ?)`);
        for (const permission of REQUIRED_PERMISSIONS.filter((item) => item.cashierDefault)) {
          grant.run(cashierRole.id, permission.id);
        }
      }
    });
    PermissionService.hydrated = true;
  }
  getRolePermissions() {
    this.ensureBaselinePermissions();
    const permissions = db.prepare(`
      SELECT p.id, p.module_key as moduleKey, p.action_key as actionKey, p.code,
             COALESCE(MAX(CASE WHEN rp.role_id = 'role-admin' THEN 1 ELSE 0 END), 0) as admin,
             COALESCE(MAX(CASE WHEN rp.role_id = 'role-cashier' THEN 1 ELSE 0 END), 0) as cashier
      FROM permissions p
      LEFT JOIN role_permissions rp ON rp.permission_id = p.id
      GROUP BY p.id, p.module_key, p.action_key, p.code
      ORDER BY p.module_key ASC, p.action_key ASC
    `).all() as Array<{id:string;moduleKey:string;actionKey:string;code:string;admin:number;cashier:number}>;
    const roles = db.prepare(`SELECT id, code, name_ar as nameAr FROM roles ORDER BY code ASC`).all() as Array<{id:string;code:string;nameAr:string}>;
    return { roles, permissions };
  }

  updateRolePermissions(input: { roleId: string; permissionIds: string[] }) {
    this.ensureBaselinePermissions();
    if (!input.roleId?.trim()) throw new Error('الدور مطلوب');
    const permissionIds = Array.from(new Set((input.permissionIds ?? []).filter(Boolean)));
    const role = db.prepare(`SELECT id FROM roles WHERE id = ?`).get(input.roleId) as { id: string } | undefined;
    if (!role) throw new Error('الدور غير موجود');
    const validIds = new Set((db.prepare(`SELECT id FROM permissions`).all() as Array<{id:string}>).map((item) => item.id));
    for (const id of permissionIds) {
      if (!validIds.has(id)) throw new Error(`صلاحية غير معروفة: ${id}`);
    }
    withTransaction(() => {
      db.prepare(`DELETE FROM role_permissions WHERE role_id = ?`).run(input.roleId);
      const insert = db.prepare(`INSERT INTO role_permissions (role_id, permission_id) VALUES (?, ?)`);
      for (const permissionId of permissionIds) insert.run(input.roleId, permissionId);
    });
    return { roleId: input.roleId, permissionIds };
  }

  userHasPermission(userId: string, moduleKey: string, actionKey: string) {
    this.ensureBaselinePermissions();
    if (!userId?.trim()) return false;
    const row = db.prepare(`
      SELECT COUNT(*) as count
      FROM user_roles ur
      JOIN role_permissions rp ON rp.role_id = ur.role_id
      JOIN permissions p ON p.id = rp.permission_id
      WHERE ur.user_id = ?
        AND (
          (p.module_key = ? AND p.action_key = ?)
          OR (p.module_key = ? AND p.action_key = 'manage')
          OR p.code = 'ADMIN.MANAGE'
        )
    `).get(userId, moduleKey, actionKey, moduleKey) as { count: number };
    return Number(row?.count ?? 0) > 0;
  }

  ensure(userId: string, moduleKey: string, actionKey: string, label?: string) {
    this.ensureBaselinePermissions();
    if (!this.userHasPermission(userId, moduleKey, actionKey)) {
      throw new Error(label ?? `ليس لديك صلاحية ${moduleKey}.${actionKey}`);
    }
    return true;
  }

  listUserPermissionCodes(userId: string) {
    this.ensureBaselinePermissions();
    if (!userId?.trim()) return [];
    return (db.prepare(`
      SELECT DISTINCT p.code as code
      FROM user_roles ur
      JOIN role_permissions rp ON rp.role_id = ur.role_id
      JOIN permissions p ON p.id = rp.permission_id
      WHERE ur.user_id = ?
      ORDER BY p.code ASC
    `).all(userId) as Array<{ code: string }>).map((row) => String(row.code));
  }
}

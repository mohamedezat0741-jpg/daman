import type { RoleTemplate } from './permission-types.js';

function toPermissions(permissionCodes: string[]) {
  return permissionCodes.map((code) => {
    const [moduleKey = '', actionKey = 'view'] = code.split('.');
    return { moduleKey, actionKey };
  });
}

function makeTemplate(input: Omit<RoleTemplate, 'permissions'>): RoleTemplate {
  return { ...input, permissions: toPermissions(input.permissionCodes) };
}

export const ROLE_TEMPLATES: RoleTemplate[] = [
  makeTemplate({
    code: 'template-admin',
    labelAr: 'مدير النظام',
    descriptionAr: 'وصول كامل إلى جميع الصلاحيات المتاحة في النظام.',
    permissionCodes: ['admin.manage'],
  }),
  makeTemplate({
    code: 'template-cashier',
    labelAr: 'كاشير',
    descriptionAr: 'تشغيل يومي للبيع والمرتجعات والخزنة والصيانة بدون إدارة النظام أو العمليات المالية الحرجة.',
    permissionCodes: [
      'dashboard.view', 'pos.view', 'pos.create_sale', 'returns.view', 'returns.create_return',
      'customers.view', 'customers.create', 'customers.edit', 'customers.add_payment', 'customers.adjust_loyalty', 'cashbox.view', 'cashbox.operate', 'cashbox.transfer', 'cashbox.reconcile', 'cashbox.close_session', 'sales_staff.view', 'sales_staff.shift_control',
      'expenses.view', 'expenses.create', 'repairs.view', 'repairs.create', 'repairs.edit_status', 'repairs.collect_payment',
      'wallet_transfers.view', 'wallet_transfers.create', 'service_machines.view', 'service_machines.sell',
      'followup.view',
      'printing.execute'
    ],
  }),
  makeTemplate({
    code: 'template-inventory',
    labelAr: 'مسؤول مخزون',
    descriptionAr: 'المنتجات والموردون والمشتريات والجرد دون الإدارة الكاملة أو التحكم المالي.',
    permissionCodes: [
      'dashboard.view', 'products.view', 'products.create', 'products.edit', 'barcode.view', 'barcode.manage',
      'categories.view', 'categories.create', 'suppliers.view', 'suppliers.create', 'suppliers.edit',
      'purchases.view', 'purchases.create', 'purchases.edit', 'purchases.delete', 'purchases.post',
      'inventory.view', 'stock_count.view', 'stock_count.create', 'stock_count.edit', 'stock_count.approve', 'stock_count.post', 'stock_count.export', 'stock_count.import',
      'printing.execute'
    ],
  }),
  makeTemplate({
    code: 'template-finance',
    labelAr: 'مسؤول مالي',
    descriptionAr: 'الخزنة والمصروفات والمحافظ وماكينات الخدمات والتقارير المالية دون إدارة النظام.',
    permissionCodes: [
      'dashboard.view', 'customers.view', 'cashbox.view', 'cashbox.operate', 'cashbox.transfer', 'cashbox.reconcile', 'cashbox.close_session', 'cashbox.manage',
      'expenses.view', 'expenses.create', 'expenses.create_category',
      'wallet_transfers.view', 'wallet_transfers.create', 'wallet_transfers.reverse', 'wallet_transfers.unlock_wallet', 'wallet_transfers.export',
      'service_machines.view', 'service_machines.sell', 'service_machines.settle', 'service_machines.export',
      'financial_control.manage', 'financial_control.adjust', 'staff_payroll.view', 'staff_payroll.manage', 'staff_payroll.approve', 'staff_payroll.pay', 'staff_payroll.export', 'staff_payroll.correct', 'workforce_intelligence.view', 'workforce_intelligence.act', 'workforce_intelligence.override', 'sales_staff.view', 'reports.view', 'reports.export', 'feasibility.view', 'audit.view', 'fraud_risk.view', 'fraud_risk.resolve',
      'printing.execute'
    ],
  }),
];

export const SYSTEM_ROLE_CODES = ['admin', 'cashier', 'inventory', 'finance'] as const;
export type SystemRoleCode = (typeof SYSTEM_ROLE_CODES)[number];

export const SYSTEM_ROLE_TEMPLATE_BY_CODE: Record<SystemRoleCode, string> = {
  admin: 'template-admin',
  cashier: 'template-cashier',
  inventory: 'template-inventory',
  finance: 'template-finance',
};

export type RoleTemplatePermission = {
  moduleKey: string;
  actionKey: string;
};

export type RoleTemplate = {
  code: string;
  labelAr: string;
  descriptionAr: string;
  permissions: RoleTemplatePermission[];
};

export const ROLE_TEMPLATES: RoleTemplate[] = [
  {
    code: 'template-admin',
    labelAr: 'مدير النظام',
    descriptionAr: 'وصول كامل إلى جميع الصلاحيات المتاحة في النظام.',
    permissions: [{ moduleKey: '*', actionKey: '*' }],
  },
  {
    code: 'template-cashier',
    labelAr: 'كاشير',
    descriptionAr: 'نقطة البيع والعمليات اليومية الأساسية دون الإدارة أو الإعدادات.',
    permissions: [
      { moduleKey: 'Dashboard', actionKey: 'view' },
      { moduleKey: 'POS', actionKey: 'create_sale' },
      { moduleKey: 'Returns', actionKey: 'create_return' },
      { moduleKey: 'Products', actionKey: 'view' },
      { moduleKey: 'Cashbox', actionKey: 'reconcile' },
      { moduleKey: 'Cashbox', actionKey: 'close_session' },
      { moduleKey: 'Repairs', actionKey: 'create' },
      { moduleKey: 'Repairs', actionKey: 'edit_status' },
      { moduleKey: 'Repairs', actionKey: 'collect_payment' },
    ],
  },
  {
    code: 'template-inventory',
    labelAr: 'مسؤول مخزون',
    descriptionAr: 'المنتجات والمشتريات والجرد والموردين دون الوصول المالي والإداري.',
    permissions: [
      { moduleKey: 'Dashboard', actionKey: 'view' },
      { moduleKey: 'Products', actionKey: 'view' },
      { moduleKey: 'Products', actionKey: 'create' },
      { moduleKey: 'Products', actionKey: 'edit' },
    ],
  },
  {
    code: 'template-finance',
    labelAr: 'مسؤول مالي',
    descriptionAr: 'الخزنة والمحافظ والتقارير المالية والتحكم المالي دون الإدارة الكاملة.',
    permissions: [
      { moduleKey: 'Dashboard', actionKey: 'view' },
      { moduleKey: 'Cashbox', actionKey: 'reconcile' },
      { moduleKey: 'Cashbox', actionKey: 'close_session' },
      { moduleKey: 'Expenses', actionKey: 'view' },
      { moduleKey: 'Expenses', actionKey: 'create' },
      { moduleKey: 'Expenses', actionKey: 'create_category' },
      { moduleKey: 'Wallet Transfers', actionKey: 'view' },
      { moduleKey: 'Wallet Transfers', actionKey: 'create' },
      { moduleKey: 'Wallet Transfers', actionKey: 'reverse' },
      { moduleKey: 'Wallet Transfers', actionKey: 'unlock_wallet' },
      { moduleKey: 'Wallet Transfers', actionKey: 'export' },
      { moduleKey: 'Service Machines', actionKey: 'view' },
      { moduleKey: 'Service Machines', actionKey: 'settle' },
      { moduleKey: 'Service Machines', actionKey: 'export' },
      { moduleKey: 'Financial Control', actionKey: 'manage' },
      { moduleKey: 'Financial Control', actionKey: 'adjust' },
    ],
  },
];

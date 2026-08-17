export const AUDIT_MODULE_KEY_MAP: Record<string, string> = {
  Dashboard: 'dashboard',
  POS: 'pos',
  Products: 'products',
  Categories: 'categories',
  Customers: 'customers',
  Suppliers: 'suppliers',
  Purchases: 'purchases',
  Inventory: 'inventory',
  'Stock Count': 'stock_count',
  Expenses: 'expenses',
  Cashbox: 'cashbox',
  'Financial Control': 'financial_control',
  Repairs: 'repairs',
  Reports: 'reports',
  Settings: 'settings',
  Admin: 'admin',
  Marketing: 'marketing',
  Perfumes: 'perfumes',
  'Wallet Transfers': 'wallet_transfers',
  'Service Machines': 'service_machines',
  'Sales Staff': 'sales_staff',
  'Developer Assistant': 'dev_assistant',
  AuditWatch: 'audit',
  Audit: 'audit',
  WhatsApp: 'whatsapp',
  Printing: 'printing',
  Barcode: 'barcode',
  'Barcode Center': 'barcode',
  Terminals: 'terminals',
};

export const AUDIT_ACTION_TYPE_MAP: Record<string, string> = {
  'admin.create_user': 'admin.user.created',
  'admin.update_user': 'admin.user.updated',
  'admin.set_user_active': 'admin.user.activation_changed',
  'admin.set_user_password': 'admin.user.password_changed',
  'admin.set_user_roles': 'admin.user.roles_updated',
  'admin.apply_role_template': 'admin.role.template_applied',
  'admin.copy_role_permissions': 'admin.role.permissions_copied',
  'admin.set_role_permissions': 'admin.role.permissions_updated',
};

function normalizeToken(raw: string) {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

export function normalizeAuditModuleKey(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return 'system';
  return AUDIT_MODULE_KEY_MAP[trimmed] ?? normalizeToken(trimmed);
}

export function normalizeAuditActionType(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return 'system.unknown';
  return AUDIT_ACTION_TYPE_MAP[trimmed]
    ?? trimmed.toLowerCase().replace(/[^a-z0-9.]+/g, '_').replace(/_+/g, '_').replace(/^_+|_+$/g, '');
}

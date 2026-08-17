import { getPermissionDefinition } from '../auth/permission-engine.js';

export const AUDIT_MODULE_LABELS: Record<string, string> = {
  dashboard: 'لوحة المعلومات',
  pos: 'نقطة البيع',
  returns: 'سجل المرتجعات',
  products: 'المنتجات',
  categories: 'الأقسام',
  customers: 'العملاء',
  suppliers: 'الموردون',
  purchases: 'المشتريات',
  inventory: 'المخزون',
  stock_count: 'الجرد',
  expenses: 'المصروفات',
  cashbox: 'الخزنة',
  financial_control: 'التحكم المالي',
  repairs: 'الصيانة',
  wallet_transfers: 'المحافظ الإلكترونية',
  service_machines: 'ماكينات الخدمات',
  reports: 'التقارير',
  audit: 'سجل المراجعة',
  settings: 'الإعدادات',
  admin: 'الإدارة',
  marketing: 'التسويق',
  perfumes: 'العطور',
  dev_assistant: 'مساعد التطوير',
  sales_staff: 'فريق المبيعات',
  whatsapp: 'واتساب',
  barcode: 'الباركود',
  printing: 'الطباعة',
  terminals: 'الأجهزة',
  system: 'النظام',
};

export const AUDIT_ACTION_LABELS: Record<string, string> = {
  'admin.user.created': 'إنشاء مستخدم',
  'admin.user.updated': 'تعديل مستخدم',
  'admin.user.activation_changed': 'تغيير حالة المستخدم',
  'admin.user.password_changed': 'تغيير كلمة المرور',
  'admin.user.roles_updated': 'تحديث أدوار المستخدم',
  'admin.role.template_applied': 'تطبيق قالب دور',
  'admin.role.permissions_copied': 'نسخ صلاحيات دور',
  'admin.role.permissions_updated': 'تحديث صلاحيات دور',
};

export const AUDIT_FIELD_LABELS: Record<string, string> = {
  roleCode: 'كود الدور',
  roleName: 'اسم الدور',
  userId: 'معرف المستخدم',
  username: 'اسم المستخدم',
  displayName: 'الاسم الظاهر',
  isActive: 'الحالة',
  permissionKeys: 'الصلاحيات',
  directPermissionCodes: 'الصلاحيات المباشرة',
  effectivePermissionCodes: 'الصلاحيات الفعلية',
  moduleKey: 'الموديول',
  actionType: 'الإجراء',
};

export function humanizeAuditModuleKey(moduleKey: string) {
  return AUDIT_MODULE_LABELS[moduleKey] ?? moduleKey;
}

export function humanizeAuditActionType(actionType: string) {
  return AUDIT_ACTION_LABELS[actionType] ?? actionType;
}

export function humanizeAuditFieldKey(key: string) {
  return AUDIT_FIELD_LABELS[key] ?? key;
}

export function describeAuditPermission(code: string) {
  const def = getPermissionDefinition(code);
  return def ? `${def.labelAr} (${def.code})` : code;
}


export function humanizeAuditPath(path: string) {
  if (!path) return path;
  const parts = path.split('.').filter(Boolean);
  if (!parts.length) return path;
  return parts.map((part) => humanizeAuditFieldKey(part)).join(' ← ');
}

export function formatAuditValue(value: unknown): string {
  if (value == null || value === '') return '—';
  if (Array.isArray(value)) return value.length ? value.map((item) => String(item)).join('، ') : '[]';
  if (typeof value === 'object') {
    try {
      return JSON.stringify(value, null, 2);
    } catch {
      return String(value);
    }
  }
  return String(value);
}

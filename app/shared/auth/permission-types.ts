export type PermissionRisk = 'low' | 'medium' | 'high' | 'critical';

export type PermissionCategory =
  | 'navigation'
  | 'master_data'
  | 'transaction'
  | 'financial'
  | 'inventory'
  | 'reporting'
  | 'administration';

export type PermissionDefinition = {
  id: string;
  moduleKey: string;
  actionKey: string;
  code: string;
  labelAr: string;
  descriptionAr?: string;
  category: PermissionCategory;
  risk: PermissionRisk;
  hiddenFromBasicUi?: boolean;
  impliedBy?: string[];
};

export type RoleTemplatePermission = {
  moduleKey: string;
  actionKey: string;
};

export type RoleTemplate = {
  code: string;
  labelAr: string;
  descriptionAr: string;
  permissionCodes: string[];
  permissions: RoleTemplatePermission[];
};

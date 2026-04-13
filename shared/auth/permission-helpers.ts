export type SessionUserLike = {
  id?: string;
  roleIds?: string[];
  permissionCodes?: string[];
};

function normalizeCodePart(value: string | undefined | null): string {
  return String(value ?? '')
    .trim()
    .replace(/\s+/g, '_')
    .replace(/[^A-Za-z0-9_]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toUpperCase();
}

function isAdmin(user: SessionUserLike | null | undefined): boolean {
  const roles = user?.roleIds ?? [];
  const codes = user?.permissionCodes ?? [];
  return roles.includes('role-admin') || codes.includes('ADMIN.MANAGE');
}

export function hasPermission(user: SessionUserLike | null | undefined, moduleKey: string, actionKey = 'view'): boolean {
  if (!user?.id) return false;
  if (isAdmin(user)) return true;
  const modulePart = normalizeCodePart(moduleKey);
  const actionPart = normalizeCodePart(actionKey || 'view');
  const codes = user.permissionCodes ?? [];
  return codes.includes(`${modulePart}.${actionPart}`) || codes.includes(`${modulePart}.MANAGE`);
}

export function canAccessModule(user: SessionUserLike | null | undefined, moduleKey: string): boolean {
  if (!user?.id) return false;
  if (isAdmin(user)) return true;
  const modulePart = normalizeCodePart(moduleKey);
  return (user.permissionCodes ?? []).some((code) => String(code).startsWith(`${modulePart}.`));
}

export function filterVisibleModules(user: SessionUserLike | null | undefined, modules: string[]): string[] {
  return modules.filter((moduleKey) => canAccessModule(user, moduleKey));
}

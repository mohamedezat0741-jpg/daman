import { canAccessModule as engineCanAccessModule, canPerformAction, expandPermissionCodes } from './permission-engine.js';

export type SessionUserLike = {
  id?: string;
  roleIds?: string[];
  permissionCodes?: string[];
};

function getEffectiveCodes(user: SessionUserLike | null | undefined) {
  return expandPermissionCodes(user?.permissionCodes ?? []);
}

export function hasPermission(user: SessionUserLike | null | undefined, moduleKey: string, actionKey = 'view'): boolean {
  if (!user?.id) return false;
  return canPerformAction(getEffectiveCodes(user), moduleKey, actionKey);
}

export function canAccessModule(user: SessionUserLike | null | undefined, moduleKey: string): boolean {
  if (!user?.id) return false;
  return engineCanAccessModule(getEffectiveCodes(user), moduleKey);
}

export function filterVisibleModules(user: SessionUserLike | null | undefined, modules: string[]): string[] {
  return modules.filter((moduleKey) => canAccessModule(user, moduleKey));
}

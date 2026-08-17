import type { AuthSession } from '../services/auth.service.js';
import { expandPermissionCodes } from '../../shared/auth/permission-engine.js';

export type AuthorizationContext = {
  userId: string;
  roleIds: string[];
  directPermissionCodes: string[];
  effectivePermissionCodes: string[];
};

export function buildAuthorizationContext(session: AuthSession): AuthorizationContext {
  const directPermissionCodes = Array.from(new Set(session.user.permissionCodes ?? []));
  const effectivePermissionCodes = Array.from(expandPermissionCodes(directPermissionCodes)).sort((a, b) => a.localeCompare(b));
  return {
    userId: session.user.id,
    roleIds: session.user.roleIds ?? [],
    directPermissionCodes,
    effectivePermissionCodes,
  };
}

import type { AuthorizationContext } from './authorization-context.js';
import { canAccessModule, canPerformAction } from '../../shared/auth/permission-engine.js';

export class AuthorizationService {
  hasPermission(ctx: AuthorizationContext, moduleKey: string, actionKey = 'view') {
    return canPerformAction(ctx.effectivePermissionCodes, moduleKey, actionKey);
  }

  assertPermission(ctx: AuthorizationContext, moduleKey: string, actionKey = 'view', message?: string) {
    if (!this.hasPermission(ctx, moduleKey, actionKey)) {
      throw new Error(message ?? `ليس لديك صلاحية ${moduleKey}.${actionKey}`);
    }
  }

  canAccessModule(ctx: AuthorizationContext, moduleKey: string) {
    return canAccessModule(ctx.effectivePermissionCodes, moduleKey);
  }
}

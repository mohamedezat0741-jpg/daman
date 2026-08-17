import { db } from '../db/database.js';

const SYSTEM_FALLBACK_USER_ID = 'user-admin';

function doesUserExist(userId: string) {
  const normalized = String(userId ?? '').trim();
  if (!normalized) return false;
  const row = db.prepare(`SELECT id FROM users WHERE id = ? LIMIT 1`).get(normalized) as { id: string } | undefined;
  return Boolean(row?.id);
}

export function isSystemActor(actorUserId: string) {
  const normalized = String(actorUserId ?? '').trim();
  return normalized === 'system' || normalized.startsWith('system-');
}

export function resolveRuntimeActorUserId(actorUserId: string, options?: { allowSystemFallback?: boolean }) {
  const resolution = resolveRuntimeActor(actorUserId, options);
  if (!resolution.ok) throw new Error(resolution.reason);
  return resolution.userId;
}

export function describeRuntimeActorResolution(actorUserId: string) {
  const resolution = resolveRuntimeActor(actorUserId, { allowSystemFallback: true });
  if (!resolution.actorUserId) return 'missing';
  if (resolution.ok && resolution.actorUserId === resolution.userId) return resolution.userId;
  if (resolution.ok && resolution.userId) return `${resolution.actorUserId} -> ${resolution.userId}`;
  return `${resolution.actorUserId} -> unresolved`;
}

export function resolveRuntimeActor(actorUserId: string, options?: { allowSystemFallback?: boolean }) {
  const normalized = String(actorUserId ?? '').trim();
  if (!normalized) {
    return {
      ok: false as const,
      actorUserId: normalized,
      userId: null,
      reason: 'Runtime actor user id is required'
    };
  }
  if (doesUserExist(normalized)) {
    return {
      ok: true as const,
      actorUserId: normalized,
      userId: normalized,
      reason: null
    };
  }
  if (options?.allowSystemFallback && isSystemActor(normalized) && doesUserExist(SYSTEM_FALLBACK_USER_ID)) {
    return {
      ok: true as const,
      actorUserId: normalized,
      userId: SYSTEM_FALLBACK_USER_ID,
      reason: null
    };
  }
  return {
    ok: false as const,
    actorUserId: normalized,
    userId: null,
    reason: `Runtime actor user "${normalized}" does not exist`
  };
}

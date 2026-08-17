import { PERMISSION_REGISTRY } from './permission-registry.js';

const registryByCode = new Map(PERMISSION_REGISTRY.map((item) => [item.code, item]));
const registryCodes = new Set(registryByCode.keys());
const canonicalPermissionPattern = /^[a-z0-9_]+\.[a-z0-9_]+$/;

function normalizeKey(value: string | undefined | null) {
  return String(value ?? '').trim().toLowerCase().replace(/\s+/g, '_').replace(/[^a-z0-9_]/g, '_').replace(/_+/g, '_').replace(/^_+|_+$/g, '');
}

export function normalizeModuleKey(value: string | undefined | null) {
  return normalizeKey(value);
}

export function toPermissionCode(moduleKey: string, actionKey = 'view') {
  return `${normalizeModuleKey(moduleKey)}.${normalizeKey(actionKey || 'view')}`;
}

export function normalizePermissionCode(input: string | undefined | null) {
  const raw = String(input ?? '').trim();
  if (!raw) return '';
  if (raw.includes(' ')) return '';
  const normalized = raw.toLowerCase();
  if (!canonicalPermissionPattern.test(normalized)) return '';
  return normalized;
}

export function isValidPermissionCode(input: string | undefined | null) {
  const normalized = normalizePermissionCode(input);
  return Boolean(normalized && registryByCode.has(normalized));
}

export function assertValidPermissionCode(input: string | undefined | null) {
  const normalized = normalizePermissionCode(input);
  if (!normalized) throw new Error(`Legacy or invalid permission key rejected: ${String(input ?? '')}`);
  if (!registryByCode.has(normalized)) throw new Error(`Unknown permission key rejected: ${normalized}`);
  return normalized;
}

export function getPermissionDefinition(input: string | undefined | null) {
  const normalized = normalizePermissionCode(input);
  return normalized ? registryByCode.get(normalized) ?? null : null;
}

export function expandPermissionCodes(input: Iterable<string>) {
  const granted = new Set<string>();
  for (const value of input) {
    const normalized = normalizePermissionCode(value);
    if (normalized && registryByCode.has(normalized)) granted.add(normalized);
  }

  let changed = true;
  while (changed) {
    changed = false;

    if (granted.has('admin.manage')) {
      for (const code of registryCodes) {
        if (!granted.has(code)) {
          granted.add(code);
          changed = true;
        }
      }
    }

    for (const manageCode of Array.from(granted).filter((code) => code.endsWith('.manage'))) {
      const [moduleKey] = manageCode.split('.');
      for (const code of registryCodes) {
        if (code.startsWith(`${moduleKey}.`) && !granted.has(code)) {
          granted.add(code);
          changed = true;
        }
      }
    }

    for (const permission of PERMISSION_REGISTRY) {
      if (granted.has(permission.code)) continue;
      const impliedBy = permission.impliedBy ?? [];
      if (impliedBy.some((parent) => granted.has(parent))) {
        granted.add(permission.code);
        changed = true;
      }
    }
  }

  return granted;
}

export function canPerformAction(granted: Iterable<string>, moduleKey: string, actionKey = 'view') {
  return expandPermissionCodes(granted).has(toPermissionCode(moduleKey, actionKey));
}

export function canAccessModule(granted: Iterable<string>, moduleKey: string) {
  const normalizedModuleKey = normalizeModuleKey(moduleKey);
  const expanded = expandPermissionCodes(granted);
  if (expanded.has('admin.manage')) return true;
  if (expanded.has(`${normalizedModuleKey}.view`) || expanded.has(`${normalizedModuleKey}.manage`)) return true;
  for (const code of expanded) {
    if (code.startsWith(`${normalizedModuleKey}.`)) return true;
  }
  return false;
}

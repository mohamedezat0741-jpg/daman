import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PERMISSION_REGISTRY } from '../shared/auth/permission-registry.js';
import { normalizeAuditActionType, normalizeAuditModuleKey } from '../shared/audit/audit-normalization.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '..');
const candidatePaths = [
  process.env.DAMAN_DB_PATH?.trim() ? path.resolve(process.env.DAMAN_DB_PATH) : '',
  path.join(projectRoot, 'data', 'daman-pos.db'),
  path.join(projectRoot, 'app.db'),
].filter(Boolean);
const dbPath = candidatePaths.find((candidate) => fs.existsSync(candidate));

if (!dbPath) {
  console.error(`Database not found. Checked: ${candidatePaths.join(', ')}`);
  process.exit(1);
}

const db = new DatabaseSync(dbPath);
db.exec('PRAGMA foreign_keys = OFF;');

type PermissionRegistryItem = (typeof PERMISSION_REGISTRY)[number];

const registryByLegacyId = new Map<string, PermissionRegistryItem>(PERMISSION_REGISTRY.flatMap((item: PermissionRegistryItem) => {
  const legacyId = `perm-${item.code.replace(/\./g, '-')}`;
  return [[legacyId, item], [item.id, item]] as const;
}));
const registryByCode = new Map<string, PermissionRegistryItem>(PERMISSION_REGISTRY.map((item: PermissionRegistryItem) => [item.code, item] as const));

function normalizeLegacyCode(raw: unknown) {
  const value = String(raw ?? '').trim();
  if (!value) return '';
  if (value.startsWith('perm-')) {
    const candidate = value.slice(5).replace(/-/g, '.');
    return registryByCode.has(candidate) ? candidate : '';
  }
  const lower = value.toLowerCase();
  return registryByCode.has(lower) ? lower : '';
}

function remapPermissionArray(input: unknown) {
  if (!Array.isArray(input)) return input;
  return [...new Set(input.map((item) => normalizeLegacyCode(item) || String(item)).filter(Boolean))];
}

function normalizeJsonPayload(raw: unknown) {
  if (!raw) return raw;
  try {
    const parsed = JSON.parse(String(raw));
    let changed = false;
    const visit = (value: unknown): unknown => {
      if (Array.isArray(value)) {
        const next = (remapPermissionArray(value) as unknown[]).map(visit);
        changed = changed || JSON.stringify(next) !== JSON.stringify(value);
        return next;
      }
      if (!value || typeof value !== 'object') return value;
      const out: Record<string, unknown> = {};
      for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
        if (key === 'permissionIds' || key === 'directPermissionCodes' || key === 'effectivePermissionCodes') {
          out[key] = remapPermissionArray(child);
          changed = true;
        } else if (key === 'moduleKey') {
          out[key] = normalizeAuditModuleKey(String(child ?? ""));
          changed = changed || out[key] !== child;
        } else if (key === 'actionType') {
          out[key] = normalizeAuditActionType(String(child ?? ""));
          changed = changed || out[key] !== child;
        } else {
          out[key] = visit(child);
        }
      }
      return out;
    };
    const normalized = visit(parsed);
    return changed ? JSON.stringify(normalized) : raw;
  } catch {
    return raw;
  }
}

const rows = db.prepare('SELECT id, code, module_key as moduleKey, action_key as actionKey FROM permissions ORDER BY code ASC').all() as Array<{ id: string; code: string; moduleKey: string; actionKey: string }>;
const updatePermission = db.prepare('UPDATE permissions SET id = ?, code = ?, module_key = ?, action_key = ? WHERE id = ?');
const updateRolePermissions = db.prepare('UPDATE OR REPLACE role_permissions SET permission_id = ? WHERE permission_id = ?');
const auditRows = db.prepare('SELECT id, action_type as actionType, module_key as moduleKey, metadata_json as metadataJson, before_json as beforeJson, after_json as afterJson FROM audit_logs').all() as Array<{ id: string; actionType: string; moduleKey: string; metadataJson: string | null; beforeJson: string | null; afterJson: string | null }>;
const updateAudit = db.prepare('UPDATE audit_logs SET action_type = ?, module_key = ?, metadata_json = ?, before_json = ?, after_json = ? WHERE id = ?');

let permissionChanges = 0;
for (const row of rows) {
  const mapped: PermissionRegistryItem | undefined = registryByLegacyId.get(row.id) ?? registryByCode.get(normalizeLegacyCode(row.code));
  if (!mapped) continue;
  if (row.id === mapped.id && row.code === mapped.code && row.moduleKey === mapped.moduleKey && row.actionKey === mapped.actionKey) continue;
  updateRolePermissions.run(mapped.id, row.id);
  updatePermission.run(mapped.id, mapped.code, mapped.moduleKey, mapped.actionKey, row.id);
  permissionChanges += 1;
}

let auditChanges = 0;
for (const row of auditRows) {
  const nextActionType = normalizeAuditActionType(row.actionType);
  const nextModuleKey = normalizeAuditModuleKey(row.moduleKey);
  const nextMeta = normalizeJsonPayload(row.metadataJson);
  const nextBefore = normalizeJsonPayload(row.beforeJson);
  const nextAfter = normalizeJsonPayload(row.afterJson);
  if (nextActionType === row.actionType && nextModuleKey === row.moduleKey && nextMeta === row.metadataJson && nextBefore === row.beforeJson && nextAfter === row.afterJson) continue;
  updateAudit.run(nextActionType as string, nextModuleKey as string, nextMeta as any, nextBefore as any, nextAfter as any, row.id as string);
  auditChanges += 1;
}

db.exec('PRAGMA foreign_keys = ON;');
db.close();
console.log(JSON.stringify({ ok: true, dbPath, permissionChanges, auditChanges }, null, 2));

import { db } from '../../app/server/db/database.js';
import { PERMISSION_REGISTRY } from '../../app/shared/auth/permission-registry.js';

const registryCodes = new Set(PERMISSION_REGISTRY.map((item) => item.code));
const tableExists = db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'permissions'`).get() as { name?: string } | undefined;
if (!tableExists?.name) {
  console.log(JSON.stringify({ ok: true, skipped: true, reason: 'permissions table does not exist in this schema' }, null, 2));
  process.exit(0);
}
const permissionRows = db.prepare(`SELECT id, code FROM permissions ORDER BY code ASC`).all() as Array<{ id: string; code: string }>;
const invalidRows = permissionRows.filter((row) => row.id !== row.code || !registryCodes.has(row.code) || row.code.startsWith('perm-') || row.code.includes(' '));
const auditRows = db.prepare(`SELECT id, action_type as actionType, module_key as moduleKey, metadata_json as metadataJson, before_json as beforeJson, after_json as afterJson FROM audit_logs`).all() as Array<{ id: string; actionType: string; moduleKey: string; metadataJson: string | null; beforeJson: string | null; afterJson: string | null }>;
const legacyTokens: Array<{ auditId: string; field: string; sample: string }> = [];
const invalidAuditRows = auditRows.filter((row) => row.moduleKey.includes(' ') || /^[A-Z]/.test(row.moduleKey) || row.actionType.includes(' ') || /^[A-Z]/.test(row.actionType) || row.actionType.includes('admin.set_'));
for (const row of auditRows) {
  for (const [field, raw] of [['metadataJson', row.metadataJson], ['beforeJson', row.beforeJson], ['afterJson', row.afterJson]] as const) {
    const text = String(raw ?? '');
    const match = text.match(/perm-[a-z0-9_-]+/i);
    if (match) legacyTokens.push({ auditId: row.id, field, sample: match[0] });
  }
}
const result = {
  ok: invalidRows.length === 0 && legacyTokens.length === 0 && invalidAuditRows.length === 0,
  invalidPermissionRows: invalidRows.slice(0, 25),
  invalidAuditRows: invalidAuditRows.slice(0, 25),
  legacyAuditTokens: legacyTokens.slice(0, 25),
  checkedPermissions: permissionRows.length,
  checkedAuditRows: auditRows.length,
};
console.log(JSON.stringify(result, null, 2));
if (!result.ok) process.exit(1);

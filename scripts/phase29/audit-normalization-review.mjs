import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

function read(rel) {
  // Resolve legacy bare paths (shared/, server/, ui/, electron/) to their app/-prefixed location.
  const candidates = rel.startsWith('app/') ? [rel] : [rel, `app/${rel}`];
  for (const c of candidates) {
    const full = resolve(process.cwd(), c);
    if (existsSync(full)) return readFileSync(full, 'utf8');
  }
  return readFileSync(resolve(process.cwd(), rel), 'utf8');
}
function assert(condition, message) {
  if (!condition) throw new Error(message);
}
function assertIncludes(content, needle, message) {
  assert(content.includes(needle), message);
}
function assertNotIncludes(content, needle, message) {
  assert(!content.includes(needle), message);
}

const sharedNormalization = read('shared/audit/audit-normalization.ts');
assertIncludes(sharedNormalization, 'AUDIT_MODULE_KEY_MAP', 'shared audit normalization must define module key map');
assertIncludes(sharedNormalization, 'AUDIT_ACTION_TYPE_MAP', 'shared audit normalization must define action type map');

for (const file of [
  'server/services/audit.service.ts',
  'app/server/services/audit.service.ts',
  'scripts/migrate-permissions.ts',
]) {
  const content = read(file);
  assertIncludes(content, 'normalizeAuditModuleKey', `${file} must use shared normalizeAuditModuleKey`);
  assertIncludes(content, 'normalizeAuditActionType', `${file} must use shared normalizeAuditActionType`);
  assertNotIncludes(content, 'MODULE_KEY_MAP', `${file} must not define local MODULE_KEY_MAP`);
  assertNotIncludes(content, 'ACTION_TYPE_MAP', `${file} must not define local ACTION_TYPE_MAP`);
}

for (const file of [
  'ui/modules/audit/AuditPage.tsx',
  'app/ui/modules/audit/AuditPage.tsx',
]) {
  const content = read(file);
  assertIncludes(content, "@shared/audit/audit-presentation", `${file} must use shared audit presentation helpers`);
  assertIncludes(content, 'humanizeAuditModuleKey', `${file} must use shared humanizeAuditModuleKey`);
  assertIncludes(content, 'humanizeAuditActionType', `${file} must use shared humanizeAuditActionType`);
  assertNotIncludes(content, 'function humanizeModuleKey', `${file} must not define local humanizeModuleKey`);
  assertNotIncludes(content, 'function humanizeActionType', `${file} must not define local humanizeActionType`);
}

console.log(JSON.stringify({ ok: true, checks: 3, name: 'audit-normalization-review' }, null, 2));

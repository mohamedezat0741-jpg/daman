import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { bootstrapIsolatedEnv, initCore, assert } from './_helpers.js';
import { expandPermissionCodes, normalizePermissionCode } from '../../app/shared/auth/permission-engine.js';
import { PermissionService } from '../../app/server/services/permission.service.js';

type Scenario = {
  roleCode: 'admin' | 'cashier' | 'inventory' | 'finance';
  channel: string;
  allowed: boolean;
};

function listTsFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .filter((name) => name.endsWith('.ts'))
    .map((name) => path.join(dir, name))
    .sort((a, b) => a.localeCompare(b));
}

function extractChannelPermissions(files: string[]) {
  const map = new Map<string, string>();
  const pattern = /ipcMain\.handle\(\s*'([^']+)'\s*,\s*withPermission\(\s*'([^']+)'/g;
  for (const file of files) {
    const content = fs.readFileSync(file, 'utf8');
    for (const match of content.matchAll(pattern)) {
      const channel = String(match[1] ?? '').trim();
      const permissionCode = normalizePermissionCode(String(match[2] ?? ''));
      if (!channel || !permissionCode) continue;
      const existing = map.get(channel);
      if (existing && existing !== permissionCode) {
        throw new Error(`Conflicting permission mapping for ${channel}: ${existing} vs ${permissionCode}`);
      }
      map.set(channel, permissionCode);
    }
  }
  return map;
}

function getRolePermissionCodes(db: DatabaseSync, roleCode: string) {
  const role = db.prepare('SELECT id FROM roles WHERE code = ? LIMIT 1').get(roleCode) as { id: string } | undefined;
  if (!role?.id) throw new Error(`Role not found: ${roleCode}`);
  const rows = db.prepare(`
    SELECT DISTINCT p.code as code
    FROM role_permissions rp
    JOIN permissions p ON p.id = rp.permission_id
    WHERE rp.role_id = ?
    ORDER BY p.code ASC
  `).all(role.id) as Array<{ code: string }>;
  return Array.from(expandPermissionCodes(rows.map((row) => String(row.code)))).sort((a, b) => a.localeCompare(b));
}

function runScenario(rolePermissionCodes: string[], channelPermissions: Map<string, string>, scenario: Scenario) {
  const requiredPermission = channelPermissions.get(scenario.channel);
  assert(requiredPermission, `Channel must be registered with permission guard: ${scenario.channel}`);
  const actual = rolePermissionCodes.includes(requiredPermission);
  if (actual !== scenario.allowed) {
    throw new Error(
      `${scenario.roleCode} ${scenario.allowed ? 'should' : 'should not'} access ${scenario.channel} (requires ${requiredPermission})`
    );
  }
  return { requiredPermission, actual };
}

const scenarios: Scenario[] = [
  { roleCode: 'admin', channel: 'admin:set-role-permissions', allowed: true },
  { roleCode: 'admin', channel: 'wallet-transfers:reverse', allowed: true },
  { roleCode: 'admin', channel: 'stock-count:post', allowed: true },
  { roleCode: 'admin', channel: 'whatsapp:send-message', allowed: true },

  { roleCode: 'cashier', channel: 'sales:create', allowed: true },
  { roleCode: 'cashier', channel: 'drawer:close', allowed: true },
  { roleCode: 'cashier', channel: 'barcode:config-save', allowed: false },
  { roleCode: 'cashier', channel: 'wallet-transfers:reverse', allowed: false },
  { roleCode: 'cashier', channel: 'stock-count:post', allowed: false },
  { roleCode: 'cashier', channel: 'admin:set-role-permissions', allowed: false },

  { roleCode: 'inventory', channel: 'products:update', allowed: true },
  { roleCode: 'inventory', channel: 'purchases:post', allowed: true },
  { roleCode: 'inventory', channel: 'stock-count:post', allowed: true },
  { roleCode: 'inventory', channel: 'wallet-transfers:create-operation', allowed: false },
  { roleCode: 'inventory', channel: 'whatsapp:send-message', allowed: false },
  { roleCode: 'inventory', channel: 'admin:set-role-permissions', allowed: false },

  { roleCode: 'finance', channel: 'wallet-transfers:create-operation', allowed: true },
  { roleCode: 'finance', channel: 'wallet-transfers:reverse', allowed: true },
  { roleCode: 'finance', channel: 'cashbox:transfer-to-main', allowed: true },
  { roleCode: 'finance', channel: 'stock-count:post', allowed: false },
  { roleCode: 'finance', channel: 'products:create', allowed: false },
  { roleCode: 'finance', channel: 'admin:set-role-permissions', allowed: false },
];

async function main() {
  bootstrapIsolatedEnv('daman-phase29-auth-matrix');
  await initCore();

  const rootHandlerFiles = listTsFiles(path.resolve('app/electron/ipc/handlers'));
  const appHandlerFiles = listTsFiles(path.resolve('app/electron/ipc/handlers'));
  const rootMap = extractChannelPermissions(rootHandlerFiles);
  const appMap = extractChannelPermissions(appHandlerFiles);

  assert(rootMap.size > 0, 'root IPC permission map must not be empty');
  assert(appMap.size > 0, 'app IPC permission map must not be empty');

  for (const [channel, permissionCode] of rootMap.entries()) {
    const appPermissionCode = appMap.get(channel);
    assert(appPermissionCode === permissionCode, `IPC permission mismatch for ${channel}: root=${permissionCode} app=${String(appPermissionCode)}`);
  }

  const permissionService = new PermissionService();
  permissionService.getPermissionMatrix();
  const db = new DatabaseSync(process.env.DAMAN_DB_PATH!);
  const roleCodes = ['admin', 'cashier', 'inventory', 'finance'] as const;
  const rolePermissions = Object.fromEntries(roleCodes.map((roleCode) => [roleCode, getRolePermissionCodes(db, roleCode)])) as Record<(typeof roleCodes)[number], string[]>;

  const results = scenarios.map((scenario) => ({
    ...scenario,
    ...runScenario(rolePermissions[scenario.roleCode], rootMap, scenario),
  }));

  console.log('✅ authorization matrix verification passed', {
    checkedScenarioCount: results.length,
    guardedChannelCount: rootMap.size,
    roles: roleCodes,
    samples: results.slice(0, 6),
  });
}

main();

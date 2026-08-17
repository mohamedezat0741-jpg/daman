import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Phase 107 guard: Follow-up IPC + Center UI (manual only). Source-content checks: 4 gated handlers,
// 4 preload methods, exactly two permissions, a safe UI with no financial/WhatsApp/assistant/lifecycle
// controls, and no followup:suggest. No DB / no app run.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) {
    if (existsSync(resolve(dir, 'package.json'))) return dir;
    dir = dirname(dir);
  }
  throw new Error('repo root (package.json) not found from followup ui/ipc guard');
}
const ROOT = repoRoot();
const read = (p: string): string => readFileSync(resolve(ROOT, p), 'utf8');
function stripTsComments(s: string): string {
  const noBlock = s.replace(/\/\*[\s\S]*?\*\//g, ' ');
  return noBlock.split('\n').map((l) => { const i = l.indexOf('//'); return i >= 0 ? l.slice(0, i) : l; }).join('\n');
}
const ipc = read('app/shared/types/ipc.ts');
const preload = read('app/electron/preload.cts');
const handler = read('app/electron/ipc/handlers/register-operations.ts');
const perms = read('app/shared/auth/permission-registry.ts');
const router = read('app/ui/app/router.tsx');
const page = stripTsComments(read('app/ui/modules/followup/FollowupCenterPage.tsx'));

test('ipc.ts declares the 4 followup bridge methods + types', () => {
  assert.match(ipc, /listFollowupTasks:\s*\(filters\?: ListFollowupTasksFilters\)\s*=>\s*Promise<QueryResult<FollowupTaskRow\[\]>>/);
  assert.match(ipc, /getFollowupTask:\s*\(id: string\)\s*=>\s*Promise<QueryResult<FollowupTaskRow \| null>>/);
  assert.match(ipc, /createFollowupTask:\s*\(input: CreateFollowupTaskInput\)\s*=>\s*Promise<QueryResult<FollowupTaskRow>>/);
  assert.match(ipc, /transitionFollowupTask:\s*\(input: \{ id: string; status: string \}\)\s*=>\s*Promise<QueryResult<FollowupTaskRow>>/);
  assert.match(ipc, /interface FollowupTaskRow/);
  assert.match(ipc, /interface CreateFollowupTaskInput/);
  assert.match(ipc, /interface ListFollowupTasksFilters/);
});

test('preload exposes the manual followup methods (no whatsapp/assistant; suggest is read-only)', () => {
  const methods: Array<[string, string]> = [
    ['listFollowupTasks', 'followup:list'], ['getFollowupTask', 'followup:get'],
    ['createFollowupTask', 'followup:create'], ['transitionFollowupTask', 'followup:transition'],
  ];
  for (const [m, ch] of methods) {
    assert.match(preload, new RegExp(`${m}:[^\\n]*ipcRenderer\\.invoke\\('${ch}'`));
  }
  assert.doesNotMatch(preload, /accept-all|acceptAll/i);
});

test('handlers are permission-gated and call followupTaskService only', () => {
  const idx = handler.indexOf("ipcMain.handle('followup:list'");
  assert.notEqual(idx, -1, 'followup:list handler must exist');
  const block = handler.slice(idx, idx + 1400);
  assert.match(block, /'followup:list', withPermission\('followup\.view'/);
  assert.match(block, /'followup:get', withPermission\('followup\.view'/);
  assert.match(block, /'followup:create', withPermission\('followup\.manage'/);
  assert.match(block, /'followup:transition', withPermission\('followup\.manage'/);
  assert.match(block, /followupTaskService\.(listTasks|getTask|createTask|transitionTask)/);
  assert.doesNotMatch(block, /queueMessage|sendMessage|assistantDraft|approvalService/i);
});

test('permission registry has EXACTLY followup.view (low) and followup.manage (medium)', () => {
  const codes = (perms.match(/code: 'followup\.[a-z]+'/g) || []).sort();
  assert.deepEqual(codes, ["code: 'followup.manage'", "code: 'followup.view'"]);
  assert.match(perms, /code: 'followup\.view'[\s\S]*?risk: 'low'/);
  assert.match(perms, /code: 'followup\.manage'[\s\S]*?risk: 'medium'/);
});

test('router mounts /followup-center under moduleKey="followup"', () => {
  assert.match(router, /path="\/followup-center"[\s\S]*?moduleKey="followup"/);
});

test('UI page has filters + manual create/status actions and NO financial/WhatsApp/lifecycle controls', () => {
  assert.match(page, /window\.daman\.listFollowupTasks\(/);
  assert.match(page, /window\.daman\.createFollowupTask\(/);
  assert.match(page, /window\.daman\.transitionFollowupTask\(/);
  for (const bad of ['queueMessage', 'sendMessage', 'sendMessageWithAttachment', 'addPayment', 'cashbox', 'ledger', 'balance', 'changeRepairStatus', 'repairs:create', 'adjustLoyalty', 'cost', 'margin', 'profit', 'assistant']) {
    assert.equal(page.toLowerCase().includes(bad.toLowerCase()), false, `UI must not include ${bad}`);
  }
});

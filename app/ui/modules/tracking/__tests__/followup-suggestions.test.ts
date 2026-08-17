import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Phase 108B guard: read-only follow-up suggestions. The suggest path is strictly read-only (no
// persist/mutation), materialization is an explicit per-item user click reusing createFollowupTask,
// and the DTO carries no financial fields. No DB / no app run.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) {
    if (existsSync(resolve(dir, 'package.json'))) return dir;
    dir = dirname(dir);
  }
  throw new Error('repo root (package.json) not found from followup-suggestions guard');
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
const service = stripTsComments(read('app/server/services/followup-task.service.ts'));
const page = stripTsComments(read('app/ui/modules/followup/FollowupCenterPage.tsx'));

test('ipc.ts declares FollowupSuggestion + suggestFollowups bridge (no financial fields)', () => {
  assert.match(ipc, /suggestFollowups:\s*\(options\?: SuggestFollowupsOptions\)\s*=>\s*Promise<QueryResult<FollowupSuggestion\[\]>>/);
  const start = ipc.indexOf('interface FollowupSuggestion');
  assert.notEqual(start, -1);
  const block = ipc.slice(start, ipc.indexOf('}', start) + 1).toLowerCase();
  for (const f of ['suggestionid', 'tasktype', 'targettype', 'targetid', 'title', 'reason', 'alreadyexists']) {
    assert.ok(block.includes(f), `DTO must have ${f}`);
  }
  for (const bad of ['total', 'amount', 'paid', 'cost', 'margin', 'profit', 'ledger', 'balance']) {
    assert.equal(block.includes(bad), false, `DTO must not expose ${bad}`);
  }
});

test('preload exposes suggestFollowups only (no accept-all / whatsapp)', () => {
  assert.match(preload, /suggestFollowups:[^\n]*ipcRenderer\.invoke\('followup:suggest'/);
  assert.doesNotMatch(preload, /accept-all|acceptAll/i);
});

test('followup:suggest handler is followup.view gated and read-only (no create/transition)', () => {
  const idx = handler.indexOf("ipcMain.handle('followup:suggest'");
  assert.notEqual(idx, -1, 'followup:suggest handler must exist');
  const block = handler.slice(idx, idx + 400);
  assert.match(block, /withPermission\('followup\.view'/);
  assert.match(block, /followupTaskService\.suggestFollowups\(/);
  assert.doesNotMatch(block, /createTask|transitionTask|createFollowupTask|queueMessage|sendMessage|assistant|approval/i);
});

test('suggestFollowups service method is strictly read-only', () => {
  const start = service.indexOf('suggestFollowups(options');
  assert.notEqual(start, -1, 'suggestFollowups method must exist');
  const block = service.slice(start);
  assert.doesNotMatch(block, /INSERT INTO|UPDATE\s+\w+\s+SET|DELETE FROM/i, 'suggest path must not mutate');
  assert.doesNotMatch(block, /this\.createTask|this\.transitionTask|this\.completeTask/, 'suggest must not create/transition');
  assert.doesNotMatch(block, /queueMessage|sendMessage|assistantDraft|approvalService/i, 'no WhatsApp/assistant/approval');
  assert.match(block, /FROM followup_tasks[\s\S]*?status IN \('open','in_progress'\)/, 'read-only dedup SELECT against followup_tasks');
});

test('UI has a suggestions section with explicit per-item create and NO bulk/auto create', () => {
  assert.match(page, /window\.daman\.suggestFollowups\(/);
  assert.match(page, /createFromSuggestion/);
  assert.match(page, /window\.daman\.createFollowupTask\(/);
  assert.doesNotMatch(page, /acceptAll|createAll|\bbulk\b/i, 'no bulk accept');
  assert.doesNotMatch(page, /\.map\([^)]*window\.daman\.createFollowupTask|forEach\([^)]*createFollowupTask/i, 'no auto-create loop');
  assert.doesNotMatch(page, /queueMessage|sendMessage|sendMessageWithAttachment|processQueue|sendQueueItemNow|assistant/i);
});

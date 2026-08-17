import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Phase 109B guard: assistant follow-up draft integration is draft-only + approval/manual-handoff. The
// assistant can ONLY propose a draft; no task is created until a human approves and manually confirms.
// Source-content checks only.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) {
    if (existsSync(resolve(dir, 'package.json'))) return dir;
    dir = dirname(dir);
  }
  throw new Error('repo root (package.json) not found from followup-assistant-draft guard');
}
const ROOT = repoRoot();
const read = (p: string): string => readFileSync(resolve(ROOT, p), 'utf8');
function stripTsComments(s: string): string {
  const noBlock = s.replace(/\/\*[\s\S]*?\*\//g, ' ');
  return noBlock.split('\n').map((l) => { const i = l.indexOf('//'); return i >= 0 ? l.slice(0, i) : l; }).join('\n');
}
const draftSvc = read('app/server/services/assistant/assistant-draft.service.ts');
const draftCode = stripTsComments(draftSvc);
const intent = read('app/server/services/assistant/assistant-intent-registry.ts');
const mapping = read('app/server/services/assistant/assistant-approval-mapping.service.ts');
const handoff = read('app/server/services/assistant/manual-execution-handoff.service.ts');

test('followup.task_draft is an allowed draft type with a 24h TTL', () => {
  const setStart = draftSvc.indexOf('ALLOWED_DRAFT_TYPES');
  const setBlock = draftSvc.slice(setStart, draftSvc.indexOf(']', setStart));
  assert.match(setBlock, /'followup\.task_draft'/);
  assert.match(draftSvc, /'followup\.task_draft':\s*24 \* 60 \* 60 \* 1000/);
});

test('enrichPayload sanitizes the followup draft, validates enums, and adds the safety note', () => {
  const start = draftCode.indexOf("case 'followup.task_draft'");
  assert.notEqual(start, -1, 'enrich case must exist');
  const block = draftCode.slice(start, draftCode.indexOf('default:', start));
  assert.match(block, /No follow-up task is created until approved and manually confirmed/);
  assert.match(block, /suggestedByAssistant: true/);
  assert.match(block, /TASK_TYPES|TARGET_TYPES|PRIORITIES/, 'enum sets used for validation');
  assert.match(block, /pick\(enriched\['taskType'\]/, 'taskType is enum-picked');
  // sanitized output carries none of the full forbidden field/token list (comment-stripped block)
  for (const bad of ['autoExecute', 'createNow', 'sendNow', 'bypassApproval', 'whatsapp', 'payment', 'cashbox', 'ledger', 'balance', 'inventory', 'repairStatus', 'saleStatus', 'command', 'shell', 'script', 'sql', 'filePath', 'queueMessage', 'sendMessage', 'exec(']) {
    assert.equal(block.toLowerCase().includes(bad.toLowerCase()), false, `enrich case must not include forbidden field/token: ${bad}`);
  }
});

test('planning intent create_followup_task_draft is LEVEL_2_DRAFT + requiresApproval (draft only)', () => {
  const start = intent.indexOf("'create_followup_task_draft'");
  assert.notEqual(start, -1, 'intent must be registered');
  const block = intent.slice(start, start + 500);
  assert.match(block, /'followup'/, 'module = followup');
  assert.match(block, /'followup\.task_draft'/, 'draftType = followup.task_draft');
  // the planningIntent factory yields LEVEL_2_DRAFT + requiresApproval + a no-op (non-executable) handler
  assert.match(intent, /riskLevel: 'LEVEL_2_DRAFT'/);
  assert.match(intent, /requiresApproval: true/);
  assert.match(intent, /handlerName: 'handleNoOp'/);
});

test('approval mapping: followup.task_draft -> manual_required / followup.task.prepare', () => {
  const start = mapping.indexOf("'followup.task_draft'");
  assert.notEqual(start, -1);
  const block = mapping.slice(start, start + 220);
  assert.match(block, /actionType: 'followup\.task\.prepare'/);
  assert.match(block, /executionMode: 'manual_required'/);
});

test('manual handoff rule: followup.task.prepare -> targetModule followup (prepare only)', () => {
  const start = handoff.indexOf("'followup.task.prepare'");
  assert.notEqual(start, -1);
  const block = handoff.slice(start, start + 200);
  assert.match(block, /handoffType: 'followup_task_review'/);
  assert.match(block, /targetModule: 'followup'/);
});

test('NO task materialization anywhere in the assistant path (no createTask / followup:create / WhatsApp)', () => {
  for (const [name, src] of [['draft', draftSvc], ['intent', intent], ['mapping', mapping], ['handoff', handoff]] as const) {
    assert.doesNotMatch(src, /followupTaskService|\.createTask\(|followup:create/i, `${name} must not create a follow-up task`);
    assert.doesNotMatch(src, /queueMessage|processQueue|sendQueueItemNow|sendMessage|sendMessageWithAttachment/i, `${name} must not call WhatsApp send/queue`);
  }
});

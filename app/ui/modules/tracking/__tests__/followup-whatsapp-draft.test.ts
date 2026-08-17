import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Phase 110B guard: prepare WhatsApp draft is TEXT-ONLY. The service is read-only, never calls the
// WhatsApp queue/send, and the UI has no send/queue button. Source-content checks only.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) {
    if (existsSync(resolve(dir, 'package.json'))) return dir;
    dir = dirname(dir);
  }
  throw new Error('repo root (package.json) not found from followup-whatsapp-draft guard');
}
const ROOT = repoRoot();
const read = (p: string): string => readFileSync(resolve(ROOT, p), 'utf8');
function stripTsComments(s: string): string {
  const noBlock = s.replace(/\/\*[\s\S]*?\*\//g, ' ');
  return noBlock.split('\n').map((l) => { const i = l.indexOf('//'); return i >= 0 ? l.slice(0, i) : l; }).join('\n');
}
const SEND_QUEUE = /queueMessage|processQueue|sendQueueItemNow|sendMessage|sendMessageWithAttachment/i;
const ipc = read('app/shared/types/ipc.ts');
const preload = read('app/electron/preload.cts');
const handler = read('app/electron/ipc/handlers/register-operations.ts');
const service = stripTsComments(read('app/server/services/followup-task.service.ts'));
const page = stripTsComments(read('app/ui/modules/followup/FollowupCenterPage.tsx'));

test('ipc.ts declares FollowupWhatsappDraft + the typed bridge method (no financial fields)', () => {
  assert.match(ipc, /prepareFollowupWhatsappDraft:\s*\(taskId: string\)\s*=>\s*Promise<QueryResult<FollowupWhatsappDraft>>/);
  const start = ipc.indexOf('interface FollowupWhatsappDraft');
  assert.notEqual(start, -1);
  const block = ipc.slice(start, ipc.indexOf('}', start) + 1);
  for (const f of ['taskId', 'targetPhone', 'message', 'requiresManualSend', 'safetyNote']) {
    assert.match(block, new RegExp(f), `DTO must have ${f}`);
  }
  assert.match(block, /requiresManualSend: true/);
  for (const bad of ['cost', 'margin', 'profit', 'ledger', 'balance']) {
    assert.equal(block.toLowerCase().includes(bad), false, `DTO must not expose ${bad}`);
  }
});

test('preload exposes prepareFollowupWhatsappDraft (read-only draft; no send/queue invoke)', () => {
  assert.match(preload, /prepareFollowupWhatsappDraft:[^\n]*ipcRenderer\.invoke\('followup:prepare-whatsapp-draft', taskId\)/);
});

test('followup:prepare-whatsapp-draft handler is followup.manage gated, calls prepareWhatsappDraft only', () => {
  const idx = handler.indexOf("ipcMain.handle('followup:prepare-whatsapp-draft'");
  assert.notEqual(idx, -1, 'handler must exist');
  const block = handler.slice(idx, idx + 400);
  assert.match(block, /withPermission\('followup\.manage'/);
  assert.match(block, /followupTaskService\.prepareWhatsappDraft\(/);
  assert.doesNotMatch(block, SEND_QUEUE, 'handler must not send/queue');
  assert.doesNotMatch(block, /whatsAppService|whatsapp:queue|whatsapp:send/i);
});

test('prepareWhatsappDraft service method is strictly read-only (no mutation / no whatsapp service)', () => {
  const start = service.indexOf('prepareWhatsappDraft(taskId');
  assert.notEqual(start, -1, 'service method must exist');
  const block = service.slice(start);
  assert.doesNotMatch(block, /INSERT INTO|UPDATE\s+\w+\s+SET|DELETE FROM/i, 'no mutation');
  assert.doesNotMatch(block, SEND_QUEUE, 'no whatsapp send/queue');
  assert.doesNotMatch(block, /whatsAppService|whatsapp\.service|whatsapp_queue/i, 'no whatsapp service/queue');
  assert.match(block, /requiresManualSend: true/);
  assert.match(block, /safetyNote:/);
});

test('UI has the prepare-draft button + review panel and NO send/queue controls', () => {
  assert.match(page, /window\.daman\.prepareFollowupWhatsappDraft\(/);
  assert.match(page, /تحضير رسالة واتساب/, 'prepare button label');
  assert.match(page, /مراجعة فقط/, 'review-only panel');
  assert.doesNotMatch(page, SEND_QUEUE, 'UI must not call whatsapp send/queue');
  assert.doesNotMatch(page, /whatsapp:queue|whatsapp:send|whatsapp:scheduler/i);
});

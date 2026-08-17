import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Phase 114E guard: the draft/approval/WhatsApp awareness cards are UI-only and static. They explain the
// assistant's limits — no execution, no backend/IPC/preload, no new window.daman, no send/queue/create.
// Source-content checks only.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) {
    if (existsSync(resolve(dir, 'package.json'))) return dir;
    dir = dirname(dir);
  }
  throw new Error('repo root (package.json) not found from assistant-awareness-cards guard');
}
const ROOT = repoRoot();
const read = (p: string): string => readFileSync(resolve(ROOT, p), 'utf8');
const BASE = 'app/ui/modules/assistant-command-center';
const cards = read(`${BASE}/components/AssistantAwarenessCards.tsx`);
const panel = read(`${BASE}/components/IntelligentAssistantPanel.tsx`);
function stripTsComments(s: string): string {
  const noBlock = s.replace(/\/\*[\s\S]*?\*\//g, ' ');
  return noBlock.split('\n').map((l) => { const i = l.indexOf('//'); return i >= 0 ? l.slice(0, i) : l; }).join('\n');
}
const cardsCode = stripTsComments(cards);

test('awareness title + all 7 card titles + safety note exist', () => {
  assert.ok(cards.includes('ما الذي يستطيع المساعد فعله؟'), 'awareness title missing');
  for (const t of ['Analysis only', 'Drafts only', 'Approval required', 'Manual handoff', 'WhatsApp draft only', 'Follow-up safe', 'Financial safe']) {
    assert.ok(cards.includes(t), `awareness card title missing: ${t}`);
  }
  assert.ok(cards.includes('المساعد لا يرسل ولا ينشئ ولا يعدل أي بيانات تشغيلية بدون مراجعة بشرية'), 'safety note missing');
});

test('key safety texts present: whatsapp draft-only, no auto-send, no auto-create, no financial mutation', () => {
  assert.ok(cards.includes('رسائل واتساب تُحضّر كنص فقط، بدون إرسال أو Queue'), 'whatsapp draft-only / no-send text missing');
  assert.ok(cards.includes('بدون إرسال'), 'no auto-send text missing');
  assert.ok(cards.includes('لا تنشئ مهام تلقائيًا'), 'no auto-create text missing');
  assert.ok(cards.includes('لا يغير المدفوعات أو الصندوق أو أرصدة العملاء أو المخزون'), 'no financial mutation text missing');
});

test('awareness cards are wired into the panel', () => {
  assert.match(panel, /<AssistantAwarenessCards \/>/);
  assert.match(panel, /from '\.\/AssistantAwarenessCards'/);
});

test('no backend / electron / shared coupling, no window.daman, no persistence', () => {
  assert.doesNotMatch(cardsCode, /from '[^']*app\/server|from '[^']*app\/electron/);
  assert.doesNotMatch(cardsCode, /window\.daman|ipcRenderer/, 'awareness cards must not call any bridge');
  assert.doesNotMatch(cardsCode, /localStorage|indexedDB|sessionStorage/i);
});

test('no execution / send / queue / create channels (as calls)', () => {
  assert.doesNotMatch(cardsCode, /createFollowupTask|prepareFollowupWhatsappDraft|followup:create/i);
  assert.doesNotMatch(cardsCode, /queueMessage|processQueue|sendQueueItemNow|sendMessage|sendMessageWithAttachment/i);
  assert.doesNotMatch(cardsCode, /whatsapp:(queue|send|scheduler)|whatsapp:scheduler-run-due/i);
  assert.doesNotMatch(cardsCode, /INSERT INTO|UPDATE\s+\w+\s+SET|DELETE FROM|adjustLoyalty|addCustomerPayment|cashboxService|createSale\(/i);
});

test('no audio / STT capture APIs in the awareness cards', () => {
  for (const api of ['SpeechRecognition', 'webkitSpeechRecognition', 'URL.createObjectURL', 'FormData', 'XMLHttpRequest', 'new Audio(', '.play(', '.download']) {
    assert.equal(cardsCode.includes(api), false, `forbidden audio/STT API present: ${api}`);
  }
});

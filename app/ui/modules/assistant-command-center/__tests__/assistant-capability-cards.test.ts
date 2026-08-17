import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Phase 114D guard: the professional capability cards are a UI-only prompt library. Each card ONLY fills
// the composer (onPick) — no execution, no backend/IPC/preload, no new window.daman, no send/queue/create.
// Source-content checks only.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) {
    if (existsSync(resolve(dir, 'package.json'))) return dir;
    dir = dirname(dir);
  }
  throw new Error('repo root (package.json) not found from assistant-capability-cards guard');
}
const ROOT = repoRoot();
const read = (p: string): string => readFileSync(resolve(ROOT, p), 'utf8');
const BASE = 'app/ui/modules/assistant-command-center';
const cards = read(`${BASE}/components/AssistantCapabilityCards.tsx`);
const panel = read(`${BASE}/components/IntelligentAssistantPanel.tsx`);
function stripTsComments(s: string): string {
  const noBlock = s.replace(/\/\*[\s\S]*?\*\//g, ' ');
  return noBlock.split('\n').map((l) => { const i = l.indexOf('//'); return i >= 0 ? l.slice(0, i) : l; }).join('\n');
}
const cardsCode = stripTsComments(cards);

test('all 7 capability card titles exist', () => {
  for (const title of ['Sales Insight', 'Inventory Risk', 'Customer Follow-up', 'Repair Follow-up', 'Invoice Tracking Help', 'Daily Brief', 'Risk Review']) {
    assert.ok(cards.includes(title), `capability title missing: ${title}`);
  }
});

test('section title, subtitle, prompt-only badge, and safety note exist', () => {
  assert.ok(cards.includes('قدرات المساعد'), 'section title missing');
  assert.ok(cards.includes('اختصارات آمنة للتحليل والاقتراح فقط'), 'subtitle missing');
  assert.ok(cards.includes('Prompt فقط'), 'prompt-only badge missing');
  assert.ok(cards.includes('هذه البطاقات تملأ نص السؤال فقط ولا تنفذ أي عملية'), 'safety note missing');
});

test('cards are prompt-only: they call onPick and nothing executable', () => {
  assert.match(cards, /onPick\(/, 'cards must invoke the onPick callback');
  // the panel wires onPick to fill the composer only (setAssistantInput)
  assert.match(panel, /<AssistantCapabilityCards onPick=\{\(prompt\) => \{ setAssistantInput\(prompt\); setCopied\(false\); \}\} \/>/);
});

test('no backend / electron / shared coupling, no window.daman, no persistence', () => {
  assert.doesNotMatch(cardsCode, /from '[^']*app\/server|from '[^']*app\/electron/);
  assert.doesNotMatch(cardsCode, /window\.daman|ipcRenderer/, 'cards must not call any bridge');
  assert.doesNotMatch(cardsCode, /localStorage|indexedDB|sessionStorage/i);
});

test('no execution / send / queue / create channels', () => {
  assert.doesNotMatch(cardsCode, /createFollowupTask|prepareFollowupWhatsappDraft|followup:create/i);
  assert.doesNotMatch(cardsCode, /queueMessage|processQueue|sendQueueItemNow|sendMessage|sendMessageWithAttachment/i);
  assert.doesNotMatch(cardsCode, /whatsapp:(queue|send|scheduler)|whatsapp:scheduler-run-due/i);
  assert.doesNotMatch(cardsCode, /INSERT INTO|UPDATE\s+\w+\s+SET|DELETE FROM|adjustLoyalty|addCustomerPayment|cashboxService|createSale\(/i);
});

test('no audio / STT capture APIs in the cards', () => {
  for (const api of ['SpeechRecognition', 'webkitSpeechRecognition', 'URL.createObjectURL', 'FormData', 'XMLHttpRequest', 'new Audio(', '.play(', '.download']) {
    assert.equal(cardsCode.includes(api), false, `forbidden audio/STT API present: ${api}`);
  }
});

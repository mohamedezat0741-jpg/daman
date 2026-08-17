import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Phase 114C guard: the IntelligentAssistantPanel chat experience is UI-only. It gains the chat-first
// framing (header + safety pills + composer labels) WITHOUT any backend/IPC/preload change, without new
// audio/STT APIs, and while preserving the disabled-voice contract. Source-content checks only.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) {
    if (existsSync(resolve(dir, 'package.json'))) return dir;
    dir = dirname(dir);
  }
  throw new Error('repo root (package.json) not found from assistant-chat-experience guard');
}
const ROOT = repoRoot();
const panel = readFileSync(resolve(ROOT, 'app/ui/modules/assistant-command-center/components/IntelligentAssistantPanel.tsx'), 'utf8');
function stripTsComments(s: string): string {
  const noBlock = s.replace(/\/\*[\s\S]*?\*\//g, ' ');
  return noBlock.split('\n').map((l) => { const i = l.indexOf('//'); return i >= 0 ? l.slice(0, i) : l; }).join('\n');
}
// Forbidden-token checks run on CODE (comments legitimately say "no sendMessage", "no playback", etc.).
const code = stripTsComments(panel);

test('IntelligentAssistantPanel still exists and exports normally', () => {
  assert.match(panel, /export function IntelligentAssistantPanel\(/);
});

test('chat-first UI strings are present (title, subtitle, safety pills, composer, voice)', () => {
  for (const s of ['المساعد الذكي', 'محادثة آمنة', 'Read-only', 'Draft-only', 'No auto-send', 'Safe mode', 'إرسال للمراجعة', 'مسح المحادثة', 'الإدخال الصوتي']) {
    assert.ok(panel.includes(s), `required UI text missing: ${s}`);
  }
});

test('no backend / electron / shared coupling added', () => {
  assert.doesNotMatch(code, /from '[^']*app\/server|from '[^']*app\/electron/, 'no backend import');
  assert.doesNotMatch(code, /localStorage|indexedDB|sessionStorage/i, 'no client persistence');
});

test('no send / queue / followup-create / whatsapp execution channels', () => {
  assert.doesNotMatch(code, /queueMessage|processQueue|sendQueueItemNow|sendMessage|sendMessageWithAttachment/i);
  assert.doesNotMatch(code, /whatsapp:(queue|send|scheduler)|whatsapp:scheduler-run-due/i);
  assert.doesNotMatch(code, /followup:create/i);
});

test('no financial / inventory mutation calls (intent labels are not mutations)', () => {
  assert.doesNotMatch(code, /INSERT INTO|UPDATE\s+\w+\s+SET|DELETE FROM|adjustLoyalty|addCustomerPayment|cashboxService|createSale\(/i);
});

test('no new audio / STT capture APIs introduced', () => {
  for (const api of ['SpeechRecognition', 'webkitSpeechRecognition', 'URL.createObjectURL', 'FormData', 'XMLHttpRequest', 'new Audio(', '.play(', '.download']) {
    assert.equal(code.includes(api), false, `forbidden audio/STT API present: ${api}`);
  }
});

test('disabled-voice STT contract preserved (the stt-runtime-readiness invariants)', () => {
  const start = panel.indexOf('const transcribeRecordingManually');
  assert.notEqual(start, -1, 'transcribeRecordingManually must remain');
  const fn = panel.slice(start, panel.indexOf('\n  const ', start + 10));
  assert.match(fn, /window\.daman\.transcribeLocalAudio\(/);
  assert.match(fn, /new Blob\(audioChunksRef\.current/);
  assert.match(fn, /new Uint8Array\(arrayBuffer\)/);
  assert.match(fn, /8000000/);
  assert.match(fn, /data\.errorCode/);
  // disabled-result + voice safety text remain in the panel
  assert.match(panel, /STT_ENGINE_MISSING/);
  assert.match(panel, /الإدخال الصوتي/);
});

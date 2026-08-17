import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Phase 114B guard: Assistant Command Center shell/layout rebuild is UI-only. The chat is primary, the
// analytical sections are docked, the safety rail is visible, and NO backend/IPC/preload/STT coupling is
// added. Source-content checks only.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) {
    if (existsSync(resolve(dir, 'package.json'))) return dir;
    dir = dirname(dir);
  }
  throw new Error('repo root (package.json) not found from assistant-ui-shell guard');
}
const ROOT = repoRoot();
const read = (p: string): string => readFileSync(resolve(ROOT, p), 'utf8');
const BASE = 'app/ui/modules/assistant-command-center';
const page = read(`${BASE}/AssistantCommandCenterPage.tsx`);
const shell = read(`${BASE}/components/AssistantWorkspaceShell.tsx`);
const dock = read(`${BASE}/components/InsightsDock.tsx`);
const rail = read(`${BASE}/components/AssistantSafetyRail.tsx`);
const DANGEROUS = /window\.daman|ipcRenderer|queueMessage|processQueue|sendQueueItemNow|sendMessage|sendMessageWithAttachment|followup:create|whatsapp:(queue|send|scheduler)/i;

test('page is chat-first: panel wrapped in the workspace shell, sections inside the Insights Dock', () => {
  assert.match(page, /<AssistantWorkspaceShell aiStatus=\{aiStatus\}>/);
  assert.match(page, /<IntelligentAssistantPanel aiStatus=\{aiStatus\} \/>/);
  assert.match(page, /<InsightsDock>/);
  assert.match(page, /<\/InsightsDock>/);
  assert.match(page, /from '\.\/components\/AssistantWorkspaceShell'/);
  assert.match(page, /from '\.\/components\/InsightsDock'/);
});

test('all analytical CollapsibleSections are retained (not reduced)', () => {
  const n = (page.match(/<CollapsibleSection /g) || []).length;
  assert.ok(n >= 18, `expected >= 18 CollapsibleSection usages, got ${n}`);
});

test('Insights Dock title + explanatory note present', () => {
  assert.match(dock, /Insights Dock|لوحة الرؤى/);
  assert.match(dock, /الأقسام التحليلية متاحة عند الحاجة ولا تؤثر على المحادثة/);
});

test('Safety rail shows read-only / draft-only / no-send / no-financial / approval', () => {
  assert.match(rail, /Read-only mode/i);
  assert.match(rail, /Draft-only mode/i);
  assert.match(rail, /No auto-send/i);
  assert.match(rail, /No financial mutation/i);
  assert.match(rail, /Approval required/i);
});

test('voice safety reminder present; no STT/audio APIs added in the new UI', () => {
  assert.match(shell, /الإدخال الصوتي — تجريبي/);
  for (const src of [shell, dock, rail]) {
    assert.doesNotMatch(src, /SpeechRecognition|webkitSpeechRecognition|getUserMedia|MediaRecorder|FormData|transcribe/i);
  }
});

test('new UI components have no backend coupling / no dangerous calls / no financial strings', () => {
  for (const src of [shell, dock, rail]) {
    assert.doesNotMatch(src, /app\/server|app\/electron|from '@?ui\/.*service/i, 'no backend import');
    assert.doesNotMatch(src, DANGEROUS, 'no IPC/WhatsApp/followup-create calls');
    assert.doesNotMatch(src, /INSERT INTO|UPDATE\s+\w+\s+SET|DELETE FROM|adjustLoyalty|addCustomerPayment|createTask\(|cashboxService|ledgerService/i, 'no financial/mutation calls (card titles like "Inventory Risk" are labels, not mutations)');
  }
  // the page must not introduce any of the dangerous mutation/send channels either
  assert.doesNotMatch(page, /followup:create|queueMessage|processQueue|sendQueueItemNow|sendMessageWithAttachment|whatsapp:(queue|send|scheduler)/i);
});

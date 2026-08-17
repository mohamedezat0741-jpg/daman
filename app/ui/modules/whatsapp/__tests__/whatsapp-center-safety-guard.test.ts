import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Phase 141B guard: WhatsApp Center + startup safety. NON-EXECUTING, source-text only. It imports NO runtime
// service (importing would risk side effects). It proves: (A) the startup manager can skip the WhatsApp
// Scheduler/Worker + Telegram background services behind DAMAN_SKIP_OPTIONAL_STARTUP and wraps every
// background start in try/catch as a recoverable 'background' service (not a critical startup blocker);
// (B) runtime-actor.service resolves a non-existent system-* actor to the user-admin fallback and returns a
// clean ok:false instead of throwing (the previously-known FK/actor crash risk); (C) WhatsApp Center never
// auto-sends/queues on mount — every execution bridge call lives inside a useMutation (click-gated), not a
// useEffect/useQuery; (D) the WhatsApp queue-process and scheduler-run-due IPC handlers are permission-gated.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) {
    if (existsSync(resolve(dir, 'package.json'))) return dir;
    dir = dirname(dir);
  }
  throw new Error('repo root (package.json) not found from whatsapp-center-safety-guard');
}
const ROOT = repoRoot();
const read = (p: string): string => readFileSync(resolve(ROOT, p), 'utf8');
function stripTsComments(s: string): string {
  const noBlock = s.replace(/\/\*[\s\S]*?\*\//g, ' ');
  return noBlock.split('\n').map((l) => { const i = l.indexOf('//'); return i >= 0 ? l.slice(0, i) : l; }).join('\n');
}

const STARTUP = 'app/electron/startup-manager.ts';
const ACTOR = 'app/server/services/runtime-actor.service.ts';
const WA_PAGE = 'app/ui/modules/whatsapp/WhatsAppCenterPage.tsx';
const WA_HANDLER = 'app/electron/ipc/handlers/register-admin-whatsapp.ts';

const startup = read(STARTUP);
const actor = read(ACTOR);
const waPageRaw = read(WA_PAGE);
const waPage = stripTsComments(waPageRaw);
const waHandler = read(WA_HANDLER);

// Execution bridge calls that must NEVER be auto-fired on mount — only inside a useMutation (click-gated).
const ACTION_BRIDGES = [
  'processWhatsAppQueue',
  'runWhatsAppSchedulerDueJobs',
  'queueWhatsAppMessage',
  'sendSalesStaffAttendanceCardWhatsApp',
  'sendSalesStaffAttendanceStatementWhatsApp',
  'resendSalesStaffAttendanceCardWhatsApp',
  'resendSalesStaffAttendanceStatementWhatsApp',
];

// ---- A. Startup skip-flag safety ----------------------------------------------------------------------

test('A1. startup manager reads DAMAN_SKIP_OPTIONAL_STARTUP', () => {
  assert.ok(startup.includes('DAMAN_SKIP_OPTIONAL_STARTUP'), 'skip flag env var missing');
  assert.match(startup, /skipOptional\s*=\s*process\.env\.DAMAN_SKIP_OPTIONAL_STARTUP\s*===\s*'1'/, 'skip flag condition missing');
});

test('A2. skip path covers WhatsApp Scheduler/Worker + Telegram background services', () => {
  for (const s of ['WhatsApp Scheduler', 'WhatsApp Worker', 'Telegram Observer', 'Telegram Commands']) {
    assert.ok(startup.includes(s), `startup manager missing service label: ${s}`);
    assert.ok(startup.includes('skipped by environment'), 'skip path must mark services skipped by environment');
  }
});

test('A3. background starts are wrapped in try/catch and classified recoverable/background (not critical)', () => {
  assert.ok(startup.includes('serviceRegistry.whatsAppSchedulerService.start()'), 'scheduler start missing');
  assert.ok(startup.includes('serviceRegistry.whatsAppWorkerService.start()'), 'worker start missing');
  assert.ok(startup.includes("criticality: 'background'"), 'background criticality missing');
  assert.ok(startup.includes('recoverable: true'), 'recoverable flag missing');
  // The scheduler start must sit inside a try block (isolated so a failure cannot crash startup).
  const idx = startup.indexOf('serviceRegistry.whatsAppSchedulerService.start()');
  const before = startup.slice(Math.max(0, idx - 200), idx);
  assert.ok(/try\s*\{/.test(before), 'scheduler start not wrapped in try');
  // WhatsApp Scheduler must NOT be classified as a critical startup blocker.
  assert.doesNotMatch(startup, /WhatsApp Scheduler[\s\S]{0,80}criticality:\s*'critical'/, 'WhatsApp Scheduler must not be critical');
});

// ---- B. Runtime actor fallback safety -----------------------------------------------------------------

test('B1. runtime-actor service exposes resolver + user-admin system fallback', () => {
  assert.ok(actor.includes('resolveRuntimeActor'), 'resolveRuntimeActor missing');
  assert.ok(actor.includes('SYSTEM_FALLBACK_USER_ID'), 'SYSTEM_FALLBACK_USER_ID missing');
  assert.ok(actor.includes("'user-admin'"), 'user-admin fallback missing');
  assert.ok(actor.includes('isSystemActor') || actor.includes("startsWith('system-')"), 'system actor handling missing');
});

test('B2. unresolved system actor returns a clean ok:false (does not throw an unhandled error)', () => {
  assert.ok(actor.includes('ok: false'), 'clean ok:false failure path missing');
  assert.ok(actor.includes('reason'), 'failure reason missing');
  // The resolver `resolveRuntimeActor(actorUserId, options)` must not throw — it returns a result object with
  // ok:false for an unresolved actor. (The separate `resolveRuntimeActorUserId` convenience wrapper may throw
  // by design where a hard actor is required; that is not the runtime scheduler path.) Match the resolver
  // signature precisely so the `...UserId` wrapper is not picked up.
  const match = actor.match(/export function resolveRuntimeActor\(/);
  assert.ok(match && match.index !== undefined, 'resolveRuntimeActor resolver not found');
  const body = actor.slice(match!.index!);
  assert.doesNotMatch(body, /throw\s+new\s+Error/, 'resolveRuntimeActor must not throw for unresolved actor');
});

// ---- C. WhatsApp Center mount safety ------------------------------------------------------------------

test('C1. WhatsApp Center loads read queries (read-only on mount)', () => {
  for (const q of ['getWhatsAppStatus', 'listWhatsAppTemplates', 'listWhatsAppLogs', 'listWhatsAppQueue']) {
    assert.ok(waPage.includes(q), `expected read query missing: ${q}`);
  }
  assert.ok(waPage.includes('useQuery'), 'read queries must use useQuery');
});

test('C2. every execution bridge call is inside a useMutation (click-gated), never on a bare/mount line', () => {
  for (const bridge of ACTION_BRIDGES) {
    const needle = `window.daman.${bridge}`;
    let from = 0;
    while (true) {
      const idx = waPage.indexOf(needle, from);
      if (idx < 0) break;
      const lineStart = waPage.lastIndexOf('\n', idx) + 1;
      const lineEnd = waPage.indexOf('\n', idx);
      const line = waPage.slice(lineStart, lineEnd < 0 ? undefined : lineEnd);
      assert.ok(line.includes('mutationFn'), `execution bridge ${bridge} must be inside a useMutation mutationFn, found: ${line.trim()}`);
      from = idx + needle.length;
    }
  }
});

test('C3. no useEffect block auto-fires any execution bridge', () => {
  let from = 0;
  while (true) {
    const idx = waPage.indexOf('useEffect(', from);
    if (idx < 0) break;
    const block = waPage.slice(idx, idx + 600);
    for (const bridge of ACTION_BRIDGES) {
      assert.ok(!block.includes(bridge), `useEffect must not reference execution bridge: ${bridge}`);
    }
    from = idx + 'useEffect('.length;
  }
});

// ---- D. Permission / execution surface awareness -------------------------------------------------------

test('D1. WhatsApp queue-process and scheduler-run-due IPC handlers are permission-gated (whatsapp.manage)', () => {
  assert.match(waHandler, /'whatsapp:queue-process'\s*,\s*withPermission\('whatsapp\.manage'/, 'queue-process not permission-gated');
  assert.match(waHandler, /'whatsapp:scheduler-run-due'\s*,\s*withPermission\('whatsapp\.manage'/, 'scheduler-run-due not permission-gated');
  assert.match(waHandler, /'whatsapp:queue'\s*,\s*withPermission\('whatsapp\.manage'/, 'queue not permission-gated');
});

test('D2. no network/LLM/audio in the WhatsApp Center page', () => {
  assert.doesNotMatch(waPage, /\bfetch\s*\(|axios|openai|anthropic|gemini|ollama/i, 'no network/LLM in WA page');
  for (const api of ['getUserMedia', 'SpeechRecognition', 'MediaRecorder', 'AudioContext', 'speechSynthesis.speak', 'new Audio(']) {
    assert.ok(!waPage.includes(api), `forbidden audio/STT API in WA page: ${api}`);
  }
});

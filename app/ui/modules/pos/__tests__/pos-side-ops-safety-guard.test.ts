import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Phase 156 guard: POS side-operations safety (wallet / service-machine / card-terminal ops that live beside the
// core sale/return path). NON-EXECUTING, source-text only. It imports NO runtime service. It locks:
//  (A) No side-op auto-executes on mount — the Execution Channels sheet fires ops only through a click-gated
//      submit (onExecute inside handleSubmit; submit button disabled while submitting); its useEffect blocks only
//      read/reset state. PosPage never calls a side-op from a useEffect.
//  (B) The POS side-op UI service performs no direct SQL and no network/AI/audio — it only calls window.daman
//      bridges.
//  (C) Every side-op IPC channel (wallet-transfers:* mutations, service-machines:* mutations) is permission-gated.
//  (D) Side-op business mutation is owned by services (walletTransferService / serviceMachineService); the IPC
//      handler file runs no inline business SQL.
//  (E) The POS side-op UI path carries no queue/scheduler/startup trigger.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) {
    if (existsSync(resolve(dir, 'package.json'))) return dir;
    dir = dirname(dir);
  }
  throw new Error('repo root (package.json) not found from pos-side-ops-safety-guard');
}
const ROOT = repoRoot();
const read = (p: string): string => readFileSync(resolve(ROOT, p), 'utf8');
const exists = (p: string): boolean => existsSync(resolve(ROOT, p));
function stripTsComments(s: string): string {
  const noBlock = s.replace(/\/\*[\s\S]*?\*\//g, ' ');
  return noBlock.split('\n').map((l) => { const i = l.indexOf('//'); return i >= 0 ? l.slice(0, i) : l; }).join('\n');
}
function everyIndexOf(hay: string, needle: string): number[] {
  const out: number[] = [];
  let from = 0;
  while (true) { const i = hay.indexOf(needle, from); if (i < 0) break; out.push(i); from = i + needle.length; }
  return out;
}
function extractBraceBlock(src: string, fromIdx: number): string {
  const open = src.indexOf('{', fromIdx);
  if (open < 0) return '';
  let depth = 0;
  for (let i = open; i < src.length; i += 1) {
    const ch = src[i];
    if (ch === '{') depth += 1;
    else if (ch === '}') { depth -= 1; if (depth === 0) return src.slice(open, i + 1); }
  }
  return src.slice(open);
}

const OPS_SVC = 'app/ui/modules/pos/services/pos-operations.service.ts';
const SHEET = 'app/ui/modules/pos/execution/ExecutionChannelsSheet.tsx';
const POS_PAGE = 'app/ui/modules/pos/PosPage.tsx';
const CATALOG_HANDLER = 'app/electron/ipc/handlers/register-catalog.ts';

// Side-op execution symbols that must never appear inside a mount/useEffect window.
const SIDE_OP_EXEC = ['executeWalletPOSOperation', 'executeMachinePOSOperation', 'onExecute('];

// ---- A. Mount safety + click-gating -------------------------------------------------------------------

test('A0. POS side-op files exist', () => {
  for (const f of [OPS_SVC, SHEET, POS_PAGE, CATALOG_HANDLER]) assert.ok(exists(f), `missing: ${f}`);
});

test('A1. the Execution Channels sheet never fires a side-op from a useEffect', () => {
  const sheet = stripTsComments(read(SHEET));
  for (const idx of everyIndexOf(sheet, 'useEffect(')) {
    const block = extractBraceBlock(sheet, idx);
    for (const s of SIDE_OP_EXEC) {
      assert.ok(!block.includes(s), `sheet useEffect must not fire a side-op: ${s}`);
    }
  }
  // The execute path exists only inside the click handler.
  assert.ok(sheet.includes('function handleSubmit') && sheet.includes('onExecute('), 'sheet must execute via a click handler (handleSubmit -> onExecute)');
});

test('A2. the sheet submit button is disabled while a side-op is submitting', () => {
  assert.match(read(SHEET), /disabled=\{[^}]*submitting[^}]*\}[\s\S]{0,240}onClick=\{handleSubmit\}/, 'sheet submit must be pending-gated and click-bound');
});

test('A3. PosPage never invokes a side-op from a useEffect', () => {
  const page = stripTsComments(read(POS_PAGE));
  for (const idx of everyIndexOf(page, 'useEffect(')) {
    const block = extractBraceBlock(page, idx);
    assert.ok(!block.includes('executeWalletPOSOperation') && !block.includes('executeMachinePOSOperation'), 'PosPage useEffect must not invoke a side-op');
  }
});

// ---- B. UI side-op service is bridge-only -------------------------------------------------------------

test('B1. the POS side-op UI service has no direct SQL and no network/AI/audio', () => {
  const svc = stripTsComments(read(OPS_SVC));
  for (const sql of ['INSERT INTO', 'UPDATE ', 'DELETE FROM', 'db.prepare', 'db.run']) {
    assert.ok(!svc.includes(sql), `POS side-op UI service must not contain direct SQL: ${sql}`);
  }
  assert.doesNotMatch(svc, /\bfetch\s*\(|\baxios\b|openai|anthropic|gemini|ollama/i, 'no network/LLM in POS side-op service');
  for (const api of ['getUserMedia', 'SpeechRecognition', 'MediaRecorder', 'AudioContext', 'speechSynthesis.speak', 'new Audio(']) {
    assert.ok(!svc.includes(api), `forbidden audio/STT API in POS side-op service: ${api}`);
  }
  assert.ok(svc.includes('window') && svc.includes('daman'), 'POS side-op service must operate via window.daman bridges');
});

// ---- C. Side-op IPC channels are permission-gated ----------------------------------------------------

test('C1. wallet + service-machine side-op mutation channels are permission-gated', () => {
  const h = read(CATALOG_HANDLER);
  const gated: Array<[string, string]> = [
    ['wallet-transfers:create-operation', 'wallet_transfers\\.create'],
    ['wallet-transfers:reverse', 'wallet_transfers\\.reverse'],
    ['service-machines:recharge', 'service_machines\\.recharge'],
    ['service-machines:sell', 'service_machines\\.sell'],
    ['service-machines:sell-pos-payment', 'service_machines\\.sell'],
    ['service-machines:settle-agent', 'service_machines\\.settle'],
    ['service-machines:reverse', 'service_machines\\.reverse'],
  ];
  for (const [channel, perm] of gated) {
    const re = new RegExp(`'${channel}'\\s*,\\s*withPermission\\('${perm}'`);
    assert.match(h, re, `${channel} not gated by ${perm}`);
  }
});

// ---- D. Mutation owned by services, not inline handler SQL --------------------------------------------

test('D1. side-op channels delegate to services with no inline business SQL in the handler file', () => {
  const h = read(CATALOG_HANDLER);
  assert.ok(!h.includes('db.prepare') && !h.includes('db.run'), 'catalog handler must not run inline SQL');
  assert.match(h, /'wallet-transfers:create-operation'[\s\S]{0,200}walletTransferService\.createOperation\(/, 'wallet op must delegate to walletTransferService');
  assert.match(h, /'service-machines:sell'[\s\S]{0,200}serviceMachineService\.sellService\(/, 'machine sell must delegate to serviceMachineService');
});

// ---- E. No queue/scheduler/startup trigger in the UI side-op path -------------------------------------

test('E1. the POS side-op UI service carries no queue/scheduler/startup trigger', () => {
  const svc = read(OPS_SVC);
  for (const bad of ['setInterval(', 'setTimeout(', 'processQueue', 'runDueJobs', 'startScheduler']) {
    assert.ok(!svc.includes(bad), `POS side-op UI service must not carry a scheduler/queue trigger: ${bad}`);
  }
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Phase 143 guard: Workforce (sales-staff + attendance + payroll + schedule + scheduler) execution-surface
// safety. NON-EXECUTING, source-text only. It imports NO runtime service (importing would risk side effects).
// It proves, purely by inspecting source as text:
//  (A) No Workforce UI file auto-fires a bridge on mount — useEffect blocks touch no window.daman bridge and no
//      execution string; effects only sync local state / render a QR image.
//  (B) Every Workforce execution bridge is click-gated — enclosed by a useMutation mutationFn, never a mount path.
//  (C) The Workforce execution IPC handlers are permission-gated (staff CRUD -> sales_staff.manage; shift/
//      attendance -> sales_staff.shift_control; payroll -> staff_payroll.manage/approve/pay; workforce
//      intelligence -> workforce_intelligence.act; schedule/auto-QR -> sales_staff.manage; scheduler run-due ->
//      whatsapp.manage).
//  (D) The payroll cashbox mutation (cashbox transaction insert) is reachable ONLY through the staff_payroll.pay
//      pay handler + markPayrollRunPaid (approved-run gated), and never from any UI/mount path.
//  (E) The WhatsApp scheduler loops on an interval, queues only (whatsapp_queue) with dedupe/idempotency and a
//      re-entrancy guard, resolves a runtime actor safely, does NO direct external send, and is skippable via
//      DAMAN_SKIP_OPTIONAL_STARTUP in the startup manager.
//  (F) Statement-WhatsApp wiring (Phase 145 cleanup): the dead sendSalesStaffAttendanceStatementWhatsApp bridge
//      was removed — it had no backend service method, no registered IPC handler, and no UI caller. The guard now
//      asserts the bridge is fully gone (contract, preload, handler, UI, mount) while the card bridge stays wired.
//  (G) No Workforce UI file carries direct network / AI / audio surface.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) {
    if (existsSync(resolve(dir, 'package.json'))) return dir;
    dir = dirname(dir);
  }
  throw new Error('repo root (package.json) not found from workforce-execution-safety-guard');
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
  while (true) {
    const i = hay.indexOf(needle, from);
    if (i < 0) break;
    out.push(i);
    from = i + needle.length;
  }
  return out;
}
function nearestEnclosingHook(src: string, idx: number): 'mutationFn' | 'queryFn' | 'useEffect' | 'none' {
  const m = src.lastIndexOf('mutationFn', idx);
  const q = src.lastIndexOf('queryFn', idx);
  const e = src.lastIndexOf('useEffect(', idx);
  const best = Math.max(m, q, e);
  if (best < 0) return 'none';
  if (best === m) return 'mutationFn';
  if (best === q) return 'queryFn';
  return 'useEffect';
}
// Return the balanced `{ ... }` block that begins at the first '{' at/after fromIdx (the callback body of a
// useEffect). Precisely bounds the effect so an adjacent sibling hook is never swept into the window.
function extractBraceBlock(src: string, fromIdx: number): string {
  const open = src.indexOf('{', fromIdx);
  if (open < 0) return '';
  let depth = 0;
  for (let i = open; i < src.length; i += 1) {
    const ch = src[i];
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return src.slice(open, i + 1);
    }
  }
  return src.slice(open);
}
// Slice a method body from its signature to the next top-level (2-space indent) member declaration.
function methodSlice(src: string, startIdx: number): string {
  const rest = src.slice(startIdx);
  const next = rest.slice(1).search(/\n {2}(private |public |protected |async )/);
  return next < 0 ? rest : rest.slice(0, next + 1);
}

// UI files (the real AttendanceTerminalModal lives under components/, not modules/attendance-terminal/).
const UI_FILES = [
  'app/ui/modules/sales-staff/SalesStaffPage.tsx',
  'app/ui/modules/sales-staff/StaffIntelligencePanel.tsx',
  'app/ui/modules/sales-staff/StaffWorkScheduleSection.tsx',
  'app/ui/modules/attendance-terminal/AttendanceTerminalPage.tsx',
  'app/ui/components/AttendanceTerminalModal.tsx',
];
const SALES_PAGE = 'app/ui/modules/sales-staff/SalesStaffPage.tsx';
const SCHEDULE_SECTION = 'app/ui/modules/sales-staff/StaffWorkScheduleSection.tsx';
const STAFF_SVC = 'app/server/services/staff.service.ts';
const WA_SCHED_SVC = 'app/server/services/whatsapp-scheduler.service.ts';
const WORKFORCE_SVC = 'app/server/services/workforce/workforce-intelligence.service.ts';
const OPS_HANDLER = 'app/electron/ipc/handlers/register-operations.ts';
const WA_HANDLER = 'app/electron/ipc/handlers/register-admin-whatsapp.ts';
const STARTUP = 'app/electron/startup-manager.ts';
const IPC = 'app/shared/types/ipc.ts';
const PRELOAD = 'app/electron/preload.cts';

// Execution strings that must never appear inside a mount/useEffect window (abstract + real bridge names).
const MOUNT_FORBIDDEN = [
  'createSalesStaff', 'updateSalesStaff', 'deleteSalesStaff', 'deleteStaff',
  'createSalesStaffPayrollRun', 'approveSalesStaffPayrollRun', 'approvePayrollRun',
  'markPayrollRunPaid', 'payPayrollRun', 'createStaffPayment',
  'checkInSalesStaff', 'checkOutSalesStaff', 'checkIn', 'checkOut',
  'scanSalesStaffAttendanceCard', 'scanAttendance',
  'issueAttendanceQrCard', 'printAttendanceQrCard', 'issueAttendance', 'printAttendance',
  'queueAttendanceQrWhatsApp', 'sendSalesStaffAttendanceCardWhatsApp',
  'sendSalesStaffAttendanceStatementWhatsApp', 'resendSalesStaff',
  'saveEmployeeWorkSchedule', 'saveEmployeeSchedule', 'toggleAutoQr',
  'generateSalesStaffIntelligence', 'resolveSalesStaffIntelligence',
  'generateWorkforceIntelligence', 'resolveWorkforceIntelligenceAction',
];

// Real execution bridges (by window.daman.<name> prefix) that must each sit inside a useMutation mutationFn.
const CLICK_GATED_BRIDGES = [
  'window.daman.createSalesStaff',
  'window.daman.updateSalesStaff',
  'window.daman.createSalesStaffPayrollRun',
  'window.daman.checkInSalesStaff',
  'window.daman.checkOutSalesStaff',
  'window.daman.sendSalesStaffAttendanceCardWhatsApp',
  'window.daman.scanSalesStaffAttendanceCard',
  'window.daman.generateSalesStaffIntelligenceActions',
  'window.daman.resolveSalesStaffIntelligenceAction',
];

// ---- A. UI mount safety -------------------------------------------------------------------------------

test('A0. Workforce UI files exist', () => {
  for (const f of UI_FILES) assert.ok(exists(f), `expected workforce UI file missing: ${f}`);
});

test('A1. no useEffect block references a window.daman bridge or an execution string', () => {
  for (const f of UI_FILES) {
    const src = stripTsComments(read(f));
    for (const idx of everyIndexOf(src, 'useEffect(')) {
      const block = extractBraceBlock(src, idx);
      assert.ok(!block.includes('window.daman.'), `useEffect in ${f} must not call any window.daman bridge`);
      for (const s of MOUNT_FORBIDDEN) {
        assert.ok(!block.includes(s), `useEffect in ${f} must not reference execution string: ${s}`);
      }
    }
  }
});

// ---- B. Click-gating ----------------------------------------------------------------------------------

test('B1. every workforce execution bridge is enclosed by a useMutation mutationFn', () => {
  const page = stripTsComments(read(SALES_PAGE));
  for (const needle of CLICK_GATED_BRIDGES) {
    const hits = everyIndexOf(page, needle);
    assert.ok(hits.length > 0, `expected execution bridge not found in SalesStaffPage: ${needle}`);
    for (const idx of hits) {
      assert.equal(nearestEnclosingHook(page, idx), 'mutationFn', `${needle} must be inside a useMutation mutationFn`);
    }
  }
});

test('B2. schedule save (saveEmployeeWorkSchedule) is enclosed by a useMutation mutationFn', () => {
  const sec = stripTsComments(read(SCHEDULE_SECTION));
  const hits = everyIndexOf(sec, 'window.daman.saveEmployeeWorkSchedule');
  assert.ok(hits.length > 0, 'saveEmployeeWorkSchedule not found in StaffWorkScheduleSection');
  for (const idx of hits) {
    assert.equal(nearestEnclosingHook(sec, idx), 'mutationFn', 'saveEmployeeWorkSchedule must be click-gated');
  }
});

// ---- C. Permission gating of the Workforce execution surface -----------------------------------------

test('C1. staff CRUD handlers are gated by sales_staff.manage', () => {
  const ops = read(OPS_HANDLER);
  assert.match(ops, /'sales-staff:create'\s*,\s*withPermission\('sales_staff\.manage'/, 'sales-staff:create not sales_staff.manage-gated');
  assert.match(ops, /'sales-staff:update'\s*,\s*withPermission\('sales_staff\.manage'/, 'sales-staff:update not sales_staff.manage-gated');
});

test('C2. attendance / shift-control handlers are gated by sales_staff.shift_control', () => {
  const ops = read(OPS_HANDLER);
  for (const channel of [
    'sales-staff:check-in',
    'sales-staff:check-out',
    'sales-staff:attendance-action',
    'sales-staff:attendance-card-scan',
    'sales-staff:attendance-card-whatsapp',
  ]) {
    const re = new RegExp(`'${channel}'\\s*,\\s*withPermission\\('sales_staff\\.shift_control'`);
    assert.match(ops, re, `${channel} not sales_staff.shift_control-gated`);
  }
});

test('C3. payroll create/approve/pay handlers are gated by the matching payroll permission', () => {
  const ops = read(OPS_HANDLER);
  assert.match(ops, /'sales-staff:create-payroll-run'\s*,\s*withPermission\('staff_payroll\.manage'/, 'create-payroll-run not staff_payroll.manage-gated');
  assert.match(ops, /'sales-staff:approve-payroll-run'\s*,\s*withPermission\('staff_payroll\.approve'/, 'approve-payroll-run not staff_payroll.approve-gated');
  assert.match(ops, /'sales-staff:pay-payroll-run'\s*,\s*withPermission\('staff_payroll\.pay'/, 'pay-payroll-run not staff_payroll.pay-gated');
});

test('C4. workforce intelligence generate/resolve handlers are gated by workforce_intelligence.act', () => {
  const ops = read(OPS_HANDLER);
  assert.match(ops, /'sales-staff:intelligence-generate-actions'\s*,\s*withPermission\('workforce_intelligence\.act'/, 'generate-actions not workforce_intelligence.act-gated');
  assert.match(ops, /'sales-staff:intelligence-resolve-action'\s*,\s*withPermission\('workforce_intelligence\.act'/, 'resolve-action not workforce_intelligence.act-gated');
});

test('C5. schedule save / auto-QR toggle are gated by sales_staff.manage; scheduler run-due by whatsapp.manage', () => {
  const ops = read(OPS_HANDLER);
  assert.match(ops, /'employee-schedule:save'\s*,\s*withPermission\('sales_staff\.manage'/, 'employee-schedule:save not sales_staff.manage-gated');
  assert.match(ops, /'employee-schedule:toggle-auto-qr'\s*,\s*withPermission\('sales_staff\.manage'/, 'toggle-auto-qr not sales_staff.manage-gated');
  const wa = read(WA_HANDLER);
  assert.match(wa, /'whatsapp:scheduler-run-due'\s*,\s*withPermission\('whatsapp\.manage'/, 'scheduler-run-due not whatsapp.manage-gated');
});

// ---- D. Payroll cashbox path -------------------------------------------------------------------------

test('D1. cashbox transaction insert is confined to the payroll pay path (markPayrollRunPaid), approved-run gated', () => {
  const ops = read(OPS_HANDLER);
  // The only handler wiring markPayrollRunPaid must be the staff_payroll.pay-gated pay-payroll-run channel.
  assert.match(ops, /'sales-staff:pay-payroll-run'\s*,\s*withPermission\('staff_payroll\.pay'.*markPayrollRunPaid/, 'pay path must invoke markPayrollRunPaid behind staff_payroll.pay');
  assert.equal(everyIndexOf(ops, 'markPayrollRunPaid').length, 1, 'markPayrollRunPaid must be wired from exactly one (pay) handler');

  const svc = read(STAFF_SVC);
  const start = svc.indexOf('markPayrollRunPaid(');
  assert.ok(start >= 0, 'markPayrollRunPaid not found in staff.service');
  const body = svc.slice(start, start + 3500);
  assert.ok(body.includes("run.status !== 'approved'"), 'payroll pay must require an approved run');
  assert.ok(body.includes('cashboxRepo.addTransaction'), 'payroll pay must insert cashbox transaction via cashboxRepo.addTransaction');
  assert.ok(body.includes("refType: 'staff_payroll_run'"), 'cashbox transaction must carry refType staff_payroll_run');
});

test('D2. the cashbox transaction insert exists only server-side, never in any Workforce UI file', () => {
  for (const f of UI_FILES) {
    assert.ok(!read(f).includes('cashboxRepo.addTransaction'), `UI file must not perform cashbox insert: ${f}`);
    assert.ok(!read(f).includes('markPayrollRunPaid('), `UI must not call the payroll pay method directly: ${f}`);
  }
});

// ---- E. Scheduler safety -----------------------------------------------------------------------------

test('E1. whatsapp scheduler loops on an interval with a re-entrancy guard', () => {
  const s = read(WA_SCHED_SVC);
  assert.ok(s.includes('setInterval('), 'scheduler must use an interval loop');
  assert.ok(s.includes('this.running'), 'scheduler must guard concurrent runs (re-entrancy)');
  assert.ok(s.includes('runDueJobs'), 'scheduler must expose runDueJobs');
});

test('E2. scheduler queues only, with dedupe/idempotency and safe runtime-actor resolution', () => {
  const s = read(WA_SCHED_SVC);
  assert.ok(s.includes('queueScheduledAttendanceQrWhatsApp'), 'scheduler must enqueue via queueScheduledAttendanceQrWhatsApp');
  assert.ok(s.includes('buildDeliveryKey') && s.includes('deduped'), 'scheduler must dedupe by delivery key');
  assert.ok(s.includes('describeRuntimeActorResolution'), 'scheduler must use runtime-actor.service for actor-safe handling');
  assert.ok(s.includes("'system-whatsapp-scheduler'"), 'scheduler must run under the system-whatsapp-scheduler actor');
  // The queue insert path (staff.service) is dedupe-guarded against the live whatsapp_queue.
  const staff = read(STAFF_SVC);
  const q = staff.indexOf('async queueScheduledAttendanceQrWhatsApp(');
  assert.ok(q >= 0, 'queueScheduledAttendanceQrWhatsApp not found in staff.service');
  const body = methodSlice(staff, q);
  assert.ok(body.includes('dedupe_key') && body.includes('whatsapp_queue'), 'scheduled QR must enqueue into whatsapp_queue with a dedupe key');
});

test('E3. scheduler performs no direct external WhatsApp/Telegram send and no network/LLM call', () => {
  const s = read(WA_SCHED_SVC);
  for (const forbidden of ['sendWhatsApp', 'whatsapp.send', 'telegram.send', 'bot.sendMessage', 'directSend']) {
    assert.ok(!s.includes(forbidden), `scheduler must not direct-send: ${forbidden}`);
  }
  assert.doesNotMatch(s, /\bfetch\s*\(|\baxios\b|OpenAI|Anthropic|\bGemini\b/i, 'scheduler must not call network/LLM');
});

test('E4. scheduler is skippable via DAMAN_SKIP_OPTIONAL_STARTUP in the startup manager', () => {
  const st = read(STARTUP);
  assert.ok(st.includes('DAMAN_SKIP_OPTIONAL_STARTUP'), 'startup manager missing skip flag');
  assert.ok(st.includes('WhatsApp Scheduler'), 'startup manager missing WhatsApp Scheduler entry');
  assert.ok(st.includes('skipped by environment'), 'WhatsApp Scheduler must be skippable by environment');
});

// ---- F. Statement WhatsApp wiring resolution (Phase 145 dead-bridge cleanup) --------------------------

test('F1. the dead statement-WhatsApp bridge is fully removed from contract + preload', () => {
  assert.ok(!read(IPC).includes('sendSalesStaffAttendanceStatementWhatsApp'), 'statement bridge must be removed from ipc.ts');
  assert.ok(!read(PRELOAD).includes('sendSalesStaffAttendanceStatementWhatsApp'), 'statement bridge must be removed from preload');
});

test('F2. no dangling statement-WhatsApp channel/handler and no UI caller remains', () => {
  const channel = 'sales-staff:attendance-send-statement-whatsapp';
  assert.ok(!read(PRELOAD).includes(channel), 'statement channel must be removed from preload');
  assert.ok(!read(OPS_HANDLER).includes(channel), 'no statement handler must be registered in register-operations');
  assert.ok(!read(WA_HANDLER).includes(channel), 'no statement handler must be registered in register-admin-whatsapp');
  for (const f of UI_FILES) {
    assert.ok(!read(f).includes('sendSalesStaffAttendanceStatementWhatsApp'), `no UI caller of the removed statement bridge: ${f}`);
  }
});

test('F3. the card-WhatsApp bridge stays wired, permission-gated, and click-gated (unchanged)', () => {
  // Regression fence: the cleanup must not disturb the live, wired card bridge.
  assert.ok(read(IPC).includes('sendSalesStaffAttendanceCardWhatsApp'), 'card bridge must remain declared in ipc.ts');
  assert.ok(read(PRELOAD).includes('sendSalesStaffAttendanceCardWhatsApp'), 'card bridge must remain in preload');
  assert.match(
    read(OPS_HANDLER),
    /'sales-staff:attendance-card-whatsapp'\s*,\s*withPermission\('sales_staff\.shift_control'/,
    'card-whatsapp handler must stay permission-gated (sales_staff.shift_control)'
  );
  const page = stripTsComments(read(SALES_PAGE));
  const idx = page.indexOf('window.daman.sendSalesStaffAttendanceCardWhatsApp');
  assert.ok(idx >= 0, 'card bridge must still be consumed by SalesStaffPage');
  assert.equal(nearestEnclosingHook(page, idx), 'mutationFn', 'card bridge must remain click-gated (useMutation)');
});

// ---- G. No direct network / AI / audio in Workforce UI ------------------------------------------------

test('G1. no Workforce UI file carries direct network / AI surface', () => {
  for (const f of UI_FILES) {
    const src = stripTsComments(read(f));
    assert.doesNotMatch(src, /\bfetch\s*\(|\baxios\b|openai|anthropic|gemini|ollama/i, `no network/LLM allowed in ${f}`);
  }
});

test('G2. no Workforce UI file carries audio / STT surface', () => {
  for (const f of UI_FILES) {
    const src = read(f);
    for (const api of ['getUserMedia', 'SpeechRecognition', 'MediaRecorder', 'AudioContext', 'speechSynthesis.speak', 'new Audio(']) {
      assert.ok(!src.includes(api), `forbidden audio/STT API in ${f}: ${api}`);
    }
  }
});

// ---- workforce-intelligence.service presence (informational) -----------------------------------------

test('H1. workforce-intelligence service is present (real path under services/workforce/)', () => {
  assert.ok(exists(WORKFORCE_SVC), `workforce-intelligence.service not found at ${WORKFORCE_SVC}`);
});

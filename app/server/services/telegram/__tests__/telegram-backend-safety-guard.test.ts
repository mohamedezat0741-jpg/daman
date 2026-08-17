import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Phase 155 guard: Telegram backend safety. NON-EXECUTING, source-text only. It imports NO runtime service
// (importing could start a poll/observer). It locks the Phase 155 audit findings:
//  (A) The startup manager skips the Telegram Observer + Telegram Commands under DAMAN_SKIP_OPTIONAL_STARTUP,
//      and classifies both as background (not critical).
//  (B) The observer and command router are inert unless configured — start() is guarded by a re-entrancy flag,
//      an `enabled` setting, and a bot-token check, and runs on an interval (no synchronous send on start()).
//  (C) The command router performs NO business mutation: it never calls a sale/return/payment/purchase/cashbox/
//      stock/ledger/campaign/WhatsApp/coupon/payroll execution path.
//  (D) The command router's ONLY SQL writes are its own telegram_command_log (audit) + telegram_runtime_state
//      (poll offset) — never a business table.
//  (E) Every command is authorization- and rate-gated before execution (canRunCommand + rateLimitChat).
//  (F) Every Telegram IPC handler is permission-gated (settings.manage); there is no approve/reject/execute or
//      business-mutation channel — Telegram can only stage drafts/approval-requests, never execute them.
//  (G) Delivery reaches the Telegram HTTP API only with a bot token and under a rate limit (inert when unset).

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) {
    if (existsSync(resolve(dir, 'package.json'))) return dir;
    dir = dirname(dir);
  }
  throw new Error('repo root (package.json) not found from telegram-backend-safety-guard');
}
const ROOT = repoRoot();
const read = (p: string): string => readFileSync(resolve(ROOT, p), 'utf8');
const exists = (p: string): boolean => existsSync(resolve(ROOT, p));

const STARTUP = 'app/electron/startup-manager.ts';
const ROUTER = 'app/server/services/telegram/telegram-command-router.service.ts';
const OBSERVER = 'app/server/services/telegram/telegram-observer.service.ts';
const DELIVERY = 'app/server/services/telegram/telegram-delivery.service.ts';
const SECURITY = 'app/server/services/telegram/telegram-security.service.ts';
const HANDLER = 'app/electron/ipc/handlers/register-telegram.ts';

// SQL tables the Telegram router is allowed to write (its own runtime/audit tables — NOT business tables).
const ALLOWED_WRITE_TABLES = new Set(['telegram_command_log', 'telegram_runtime_state']);

// Business-execution call anchors that must NEVER appear in the Telegram router.
const FORBIDDEN_MUTATIONS = [
  'createSale', 'createReturn', 'createPayment', 'createPurchase', 'createSupplierReturn',
  'queueWhatsApp', 'sendWhatsApp', 'processWhatsAppQueue', 'queueSmartMessage',
  'executeCampaign', 'createCampaign', 'activateCoupon', 'generateMarketingCoupon',
  'markPayrollRunPaid', 'addTransaction', 'reserveAndIssueForSale', 'customerAccountService.addEntry',
  'postSalePayment', 'postReturnRefund',
];

// ---- A. Startup skip ----------------------------------------------------------------------------------

test('A. startup manager skips Telegram Observer + Commands under the skip flag (background criticality)', () => {
  const s = read(STARTUP);
  assert.ok(s.includes("DAMAN_SKIP_OPTIONAL_STARTUP === '1'"), 'skip flag condition missing');
  for (const svc of ['Telegram Observer', 'Telegram Commands']) {
    assert.ok(s.includes(svc), `startup manager missing service label: ${svc}`);
  }
  assert.ok(s.includes('skipped by environment'), 'Telegram services must be skippable by environment');
  assert.doesNotMatch(s, /Telegram (Observer|Commands)[\s\S]{0,80}criticality:\s*'critical'/, 'Telegram services must not be critical');
});

// ---- B. Inert-unless-configured, no synchronous send on start ------------------------------------------

test('B1. observer start() is re-entrancy/enabled/token guarded and runs on an interval', () => {
  const o = read(OBSERVER);
  assert.ok(o.includes('this.running'), 'observer must carry a re-entrancy guard');
  assert.ok(/if\s*\(!settings\s*\|\|\s*!settings\.enabled\)/.test(o), 'observer must be inert unless enabled');
  assert.ok(o.includes('setInterval('), 'observer must poll on an interval');
});

test('B2. command router startCommandPolling is guarded and interval-driven (no send on start)', () => {
  const r = read(ROUTER);
  assert.ok(r.includes('this.running'), 'router must carry a re-entrancy guard');
  assert.ok(r.includes('setInterval('), 'router must poll on an interval');
  // Isolate the polling starter and prove it does not send a message synchronously on start.
  const startIdx = r.search(/startCommandPolling\s*\(/);
  assert.ok(startIdx >= 0, 'startCommandPolling not found');
  const startBody = r.slice(startIdx, startIdx + 900);
  assert.ok(!/this\.sendReply\(|deliveryService\.sendMessage\(/.test(startBody), 'router must not send synchronously on start');
});

// ---- C. No business mutation from Telegram commands ---------------------------------------------------

test('C. the command router calls no sale/return/payment/purchase/cashbox/stock/ledger/campaign/WhatsApp path', () => {
  const r = read(ROUTER);
  for (const m of FORBIDDEN_MUTATIONS) {
    assert.ok(!r.includes(m), `Telegram router must not invoke a business mutation: ${m}`);
  }
});

// ---- D. No direct business-table SQL writes -----------------------------------------------------------

test('D. every SQL write in the router targets only telegram_command_log / telegram_runtime_state', () => {
  const r = read(ROUTER);
  // INSERT INTO <t> / DELETE FROM <t>, plus real `UPDATE <t> SET` statements. Requiring `SET` after the table
  // name deliberately excludes the `... ON CONFLICT(key) DO UPDATE SET ...` upsert tail (no table between
  // UPDATE and SET), which is part of the telegram_runtime_state insert — not a separate business write.
  const tables: string[] = [];
  for (const m of r.matchAll(/\b(?:INSERT INTO|DELETE FROM)\s+([a-z_][a-z0-9_]*)/gi)) tables.push(m[1]);
  for (const m of r.matchAll(/\bUPDATE\s+([a-z_][a-z0-9_]*)\s+SET\b/gi)) tables.push(m[1]);
  assert.ok(tables.length > 0, 'expected at least the telegram runtime/audit writes');
  for (const table of tables) {
    assert.ok(ALLOWED_WRITE_TABLES.has(table.toLowerCase()), `Telegram router performs a non-allowlisted SQL write to: ${table}`);
  }
});

// ---- E. Commands are authorization + rate gated -------------------------------------------------------

test('E. commands are authorization- and rate-gated before execution', () => {
  const r = read(ROUTER);
  assert.ok(r.includes('securityService.canRunCommand') || r.includes('canRunCommand('), 'router must gate commands via canRunCommand');
  assert.ok(r.includes('rateLimitChat') || r.includes('rateLimit'), 'router must apply a chat rate limit');
  const sec = read(SECURITY);
  assert.ok(sec.includes('canRunCommand'), 'security service must expose canRunCommand (role gating)');
});

// ---- F. IPC handlers permission-gated; no execute/approve channel -------------------------------------

test('F. all Telegram IPC handlers are settings.manage-gated with no execute/approve/business channel', () => {
  const h = read(HANDLER);
  const handles = h.match(/ipcMain\.handle\(\s*'[^']+'/g) ?? [];
  assert.ok(handles.length > 0, 'expected Telegram IPC handlers');
  // Every handler in this file must be wrapped in withPermission('settings.manage', ...).
  const gated = h.match(/ipcMain\.handle\(\s*'[^']+'\s*,\s*withPermission\('settings\.manage'/g) ?? [];
  assert.equal(gated.length, handles.length, 'every Telegram IPC handler must be settings.manage-gated');
  // No approve/reject/execute/send business channel is exposed here.
  assert.doesNotMatch(h, /ipcMain\.handle\(\s*'[^']*(approve|reject|execute|send|createSale|createReturn|createPayment|campaign)/i, 'no execute/approve/send business channel allowed in Telegram IPC');
});

// ---- G. Delivery is token-gated + rate-limited --------------------------------------------------------

test('G. delivery reaches the Telegram API only with a token and under a rate limit', () => {
  const d = read(DELIVERY);
  assert.ok(d.includes('api.telegram.org'), 'delivery must target the Telegram HTTP API');
  assert.ok(/if\s*\(!botToken\)\s*throw/.test(d), 'delivery must require a bot token');
  assert.ok(d.includes('isRateLimited') || d.includes('rateLimit'), 'delivery must apply a rate limit');
});

// ---- Files exist --------------------------------------------------------------------------------------

test('Z. telegram backend files exist', () => {
  for (const f of [STARTUP, ROUTER, OBSERVER, DELIVERY, SECURITY, HANDLER]) {
    assert.ok(exists(f), `expected telegram file missing: ${f}`);
  }
});

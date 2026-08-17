import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Phase 149 guard: POS execution-surface safety. NON-EXECUTING, source-text only. It imports NO runtime service
// (importing would risk a sale/checkout/return/payment/cashbox/stock/ledger side effect). It locks the Phase 148
// findings as regression fences:
//  (A) The POS UI never auto-fires a sale/return/payment/stock/ledger mutation on mount — createSale/createReturn
//      live inside a useMutation mutationFn (click/keyboard gated) and the checkout submit is disabled while a
//      sale is pending; no network/AI/audio surface.
//  (B) sales:create is permission-gated at BOTH the IPC handler (pos.create_sale) and inside the service.
//  (C) createSale runs entirely inside one withTransaction: insert sale/items/payments, stock issue, financial
//      posting, credit-ledger entry, coupon mark-used, and a sale.created audit record.
//  (D) Sale idempotency is enforced end-to-end: CreateSaleInput.idempotencyKey, a service replay short-circuit
//      BEFORE the insert, the DB unique index (migration 054), and a UI payload/intent that emits a real key.
//  (E) Cashbox writes come only from the financial-posting service (credit skips cashbox); the POS UI never
//      touches the cashbox repo.
//  (F) Stock decrement is service-layer (reserveAndIssueForSale) with an oversell guard; the POS UI never mutates
//      stock directly.
//  (G) Customer balance + ledger are written together in the account service; the POS UI never mutates them.
//  (H) Returns are atomic (withTransaction + over-return guard + refund + audit) AND now idempotent
//      (RETURNS_IDEMPOTENCY_FIXED, Phase 150): required key rejected-if-missing, replay short-circuit before
//      mutation, DB unique index (migration 120), and a UI-emitted stable key — mirroring the sale pattern.
//  (I) No POS UI / IPC-handler direct-SQL business mutation; no app-startup/scheduler/queue logic in the path.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) {
    if (existsSync(resolve(dir, 'package.json'))) return dir;
    dir = dirname(dir);
  }
  throw new Error('repo root (package.json) not found from pos-execution-safety-guard');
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
// Balanced `{ ... }` block starting at the first '{' at/after fromIdx (a useEffect callback body). Precisely
// bounds the effect so an adjacent sibling hook is never swept into the window.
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

const POS_PAGE = 'app/ui/modules/pos/PosPage.tsx';
const CHECKOUT_WS = 'app/ui/modules/pos/components/checkout/PosCheckoutWorkspace.tsx';
const PAYMENT_PANEL = 'app/ui/modules/pos/components/payment/PaymentPanel.tsx';
const RETURNS_WS = 'app/ui/modules/pos/components/returns/PosReturnsWorkspace.tsx';
const SALE_PAYLOAD = 'app/ui/modules/pos/execution/sale-payload.ts';
const CHECKOUT_INTENT = 'app/ui/modules/pos/execution/checkout-intent.ts';
const SALES_SVC = 'app/server/services/sales.service.ts';
const RETURNS_SVC = 'app/server/services/returns.service.ts';
const FIN_POST_SVC = 'app/server/services/financial-posting.service.ts';
const INVENTORY_SVC = 'app/server/services/inventory.service.ts';
const CUSTOMER_ACCT_SVC = 'app/server/services/customer-account.service.ts';
const OPS_HANDLER = 'app/electron/ipc/handlers/register-operations.ts';
const DOMAIN = 'app/shared/types/domain.ts';
const MIGRATION_054 = 'app/server/db/migrations/054_sales_idempotency_transaction_safety.sql';
const MIGRATION_120 = 'app/server/db/migrations/120_returns_idempotency_transaction_safety.sql';

const POS_UI_FILES = [POS_PAGE, CHECKOUT_WS, PAYMENT_PANEL, RETURNS_WS, SALE_PAYLOAD, CHECKOUT_INTENT];

// Execution bridges/methods that must never be reachable from a mount/useEffect window. Precise forms are used
// (e.g. `window.daman.createSale`, not bare `checkout`) so tokens like `checkoutLifecycleRef` are not false hits.
const MOUNT_FORBIDDEN = [
  'window.daman.createSale',
  'window.daman.createReturn',
  'window.daman.createPayment',
  'createCashboxEntry',
  'reserveAndIssueForSale',
  'markCouponUsed',
  'processRefund',
];

// ---- A. Sale / checkout UI safety ---------------------------------------------------------------------

test('A0. POS execution files exist', () => {
  for (const f of [POS_PAGE, CHECKOUT_WS, RETURNS_WS, SALE_PAYLOAD, CHECKOUT_INTENT, SALES_SVC, RETURNS_SVC]) {
    assert.ok(exists(f), `expected POS file missing: ${f}`);
  }
});

test('A1. createSale / createReturn are click-gated inside a useMutation mutationFn', () => {
  const page = stripTsComments(read(POS_PAGE));
  for (const idx of everyIndexOf(page, 'window.daman.createSale')) {
    assert.equal(nearestEnclosingHook(page, idx), 'mutationFn', 'createSale must be inside a useMutation mutationFn');
  }
  assert.ok(everyIndexOf(page, 'window.daman.createSale').length > 0, 'createSale bridge expected in PosPage');
  const ret = stripTsComments(read(RETURNS_WS));
  for (const idx of everyIndexOf(ret, 'window.daman.createReturn')) {
    assert.equal(nearestEnclosingHook(ret, idx), 'mutationFn', 'createReturn must be inside a useMutation mutationFn');
  }
});

test('A2. no useEffect block auto-fires a sale/return/payment/stock/ledger mutation', () => {
  for (const f of POS_UI_FILES) {
    const src = stripTsComments(read(f));
    for (const idx of everyIndexOf(src, 'useEffect(')) {
      const block = extractBraceBlock(src, idx);
      for (const s of MOUNT_FORBIDDEN) {
        assert.ok(!block.includes(s), `useEffect in ${f} must not fire execution: ${s}`);
      }
    }
  }
});

test('A3. checkout submit is click-gated with a disabled/pending guard', () => {
  const page = stripTsComments(read(POS_PAGE));
  assert.ok(page.includes('submitSale={() => mutation.mutate()}'), 'checkout submit must trigger the sale mutation on click');
  assert.ok(page.includes('mutationPending={mutation.isPending}'), 'PosPage must pass the pending state to the checkout workspace');
  const ws = read(CHECKOUT_WS);
  assert.match(ws, /disabled=\{[^}]*mutationPending[^}]*\}/, 'checkout submit button must be disabled while the sale is pending');
});

test('A4. POS execution UI carries no direct network / AI / audio surface', () => {
  for (const f of POS_UI_FILES) {
    const src = stripTsComments(read(f));
    assert.doesNotMatch(src, /\bfetch\s*\(|\baxios\b|openai|anthropic|gemini|ollama/i, `no network/LLM in ${f}`);
    for (const api of ['getUserMedia', 'SpeechRecognition', 'MediaRecorder', 'AudioContext', 'speechSynthesis.speak', 'new Audio(']) {
      assert.ok(!src.includes(api), `forbidden audio/STT API in ${f}: ${api}`);
    }
  }
});

// ---- B. Sale permission gate --------------------------------------------------------------------------

test('B1. sales:create is permission-gated at the IPC handler AND inside the service', () => {
  assert.match(read(OPS_HANDLER), /'sales:create'\s*,\s*withPermission\('pos\.create_sale'/, 'sales:create not pos.create_sale-gated');
  assert.match(read(SALES_SVC), /permissionService\.ensure\(\s*input\.userId,\s*'pos',\s*'create_sale'/, 'createSale must re-check pos.create_sale in the service');
});

// ---- C. Sale transaction boundary ---------------------------------------------------------------------

test('C1. createSale runs inside one withTransaction and performs the full posting chain', () => {
  const svc = read(SALES_SVC);
  assert.ok(svc.includes('return withTransaction(() => {'), 'createSale must wrap its body in withTransaction');
  for (const anchor of [
    'this.salesRepo.insertSale(',
    'this.salesRepo.insertItems(',
    'this.salesRepo.insertPayments(',
    'this.inventoryService.reserveAndIssueForSale(',
    'this.financialPostingService.postSalePayment(',
    'this.customerAccountService.addEntry(',
    'this.marketingCouponService.markCouponUsed(',
  ]) {
    assert.ok(svc.includes(anchor), `createSale posting chain missing: ${anchor}`);
  }
  assert.match(svc, /actionType:\s*'sale\.created'/, 'createSale must write a sale.created audit record');
});

// ---- D. Sale idempotency ------------------------------------------------------------------------------

test('D1. sale idempotency is enforced across contract, service, DB, and UI', () => {
  assert.match(read(DOMAIN), /interface CreateSaleInput[\s\S]*idempotencyKey\?:\s*string/, 'CreateSaleInput must declare idempotencyKey');
  const svc = read(SALES_SVC);
  const wtx = svc.indexOf('return withTransaction(() => {');
  const check = svc.indexOf('findByIdempotencyKey');
  const insert = svc.indexOf('this.salesRepo.insertSale(');
  assert.ok(check > wtx && check < insert, 'the idempotency replay short-circuit must run after tx open and BEFORE insertSale');
  assert.ok(svc.includes('مفتاح أمان البيع مفقود') || /if\s*\(!idempotencyKey\)/.test(svc), 'createSale must reject a missing idempotency key');
  const mig = read(MIGRATION_054);
  assert.ok(mig.includes('idempotency_key') && /UNIQUE INDEX/i.test(mig), 'migration 054 must add sales.idempotency_key + unique index');
  assert.ok(read(SALE_PAYLOAD).includes('idempotencyKey'), 'sale-payload builder must emit idempotencyKey');
  assert.ok(read(CHECKOUT_INTENT).includes('idempotencyKey'), 'checkout-intent must generate a real idempotencyKey (not Date.now display ref)');
});

// ---- E. Payment / cashbox safety ----------------------------------------------------------------------

test('E1. cashbox writes come only from the financial-posting service; credit skips cashbox', () => {
  const fin = read(FIN_POST_SVC);
  assert.ok(fin.includes('postSalePayment('), 'financial-posting must expose postSalePayment');
  assert.ok(fin.includes('this.cashboxRepo.addTransaction('), 'sale posting must route through cashboxRepo.addTransaction');
  assert.match(fin, /if\s*\(input\.method === 'credit'\)\s*return/, 'credit method must skip the cashbox write');
  for (const f of POS_UI_FILES) {
    assert.ok(!read(f).includes('cashboxRepo.addTransaction'), `POS UI must not touch the cashbox repo: ${f}`);
  }
});

// ---- F. Stock safety ----------------------------------------------------------------------------------

test('F1. stock decrement is service-layer with an oversell guard; POS UI never mutates stock', () => {
  const inv = read(INVENTORY_SVC);
  assert.ok(inv.includes('reserveAndIssueForSale('), 'inventory service must expose reserveAndIssueForSale');
  assert.ok(inv.includes('shouldAllowNegativeStock') && inv.includes('ensureAvailable'), 'inventory issue must carry an oversell guard');
  assert.ok(inv.includes('moveOut('), 'inventory issue must decrement via moveOut');
  for (const f of POS_UI_FILES) {
    const src = read(f);
    assert.ok(!src.includes('reserveAndIssueForSale') && !src.includes('.moveOut('), `POS UI must not mutate stock directly: ${f}`);
  }
});

// ---- G. Customer ledger safety ------------------------------------------------------------------------

test('G1. customer balance + ledger are written together in the account service; POS UI never mutates them', () => {
  const acct = read(CUSTOMER_ACCT_SVC);
  assert.ok(acct.includes('UPDATE customers SET balance'), 'account service must update customer balance');
  assert.ok(acct.includes('customer_ledgers'), 'account service must insert a customer_ledgers row alongside the balance update');
  assert.match(read(SALES_SVC), /this\.customerAccountService\.addEntry\(/, 'credit sale path must call the account service');
  for (const f of POS_UI_FILES) {
    const src = read(f);
    assert.ok(!src.includes('UPDATE customers SET balance') && !src.includes('customer_ledgers'), `POS UI must not mutate customer balance/ledger: ${f}`);
  }
});

// ---- H. Return/refund KNOWN RISK guard ----------------------------------------------------------------

test('H1. returns are atomic (tx + over-return guard + refund + audit)', () => {
  const ret = read(RETURNS_SVC);
  assert.ok(ret.includes('return withTransaction(() => {'), 'createReturn must wrap its body in withTransaction');
  assert.ok(ret.includes('remainingQty') && ret.includes('alreadyReturned'), 'createReturn must carry an over-return guard');
  assert.ok(ret.includes('this.inventoryRepo.moveIn('), 'createReturn must restock via moveIn');
  assert.ok(ret.includes('postReturnRefund('), 'createReturn must post the refund');
  assert.match(ret, /actionType:\s*'return\.created'/, 'createReturn must write a return.created audit record');
  assert.match(read(OPS_HANDLER), /'returns:create'\s*,\s*withPermission\('returns\.create_return'/, 'returns:create not returns.create_return-gated');
});

test('H2. RETURNS_IDEMPOTENCY_FIXED — server + DB + UI enforce return idempotency (Phase 150)', () => {
  const ret = read(RETURNS_SVC);
  // Return input carries an idempotency key.
  assert.match(ret, /createReturn\(input:\s*\{[\s\S]*idempotencyKey\??:\s*string/, 'createReturn input must declare idempotencyKey');
  // Missing key is rejected before any mutation.
  assert.ok(/if\s*\(!idempotencyKey\)\s*throw/.test(ret), 'createReturn must reject a missing idempotency key');
  // Replay short-circuit: existing return looked up by idempotency_key BEFORE the insert, and returned.
  const lookup = ret.indexOf('WHERE idempotency_key = ?');
  const insert = ret.indexOf('INSERT INTO returns');
  assert.ok(lookup >= 0 && insert >= 0 && lookup < insert, 'idempotency replay lookup must run before the returns insert');
  assert.ok(ret.includes('replayed: true'), 'a duplicate key must replay the existing return');
  // Persist the key on the new return row.
  assert.match(ret, /INSERT INTO returns\s*\([^)]*idempotency_key[^)]*\)/, 'returns insert must persist idempotency_key');
  // DB-level uniqueness (migration 120), mirroring migration 054 for sales.
  assert.ok(exists(MIGRATION_120), 'returns idempotency migration 120 must exist');
  const mig = read(MIGRATION_120);
  assert.ok(mig.includes('idempotency_key') && /UNIQUE INDEX/i.test(mig) && /ON returns\(idempotency_key\)/i.test(mig), 'migration 120 must add returns.idempotency_key + partial unique index');
  // UI emits a real (non-Date.now-only) idempotency key.
  const ui = read(RETURNS_WS);
  assert.ok(ui.includes('idempotencyKey'), 'returns UI must emit idempotencyKey in the createReturn payload');
  assert.ok(ui.includes('crypto.randomUUID'), 'returns UI idempotency key must use crypto.randomUUID (not Date.now alone)');
});

// ---- I. Direct-mutation anti-pattern guard ------------------------------------------------------------

test('I1. POS UI files contain no direct SQL mutation', () => {
  for (const f of POS_UI_FILES) {
    const src = read(f);
    for (const sql of ['INSERT INTO', 'UPDATE ', 'DELETE FROM', 'db.prepare', 'db.run']) {
      assert.ok(!src.includes(sql), `POS UI must not contain direct SQL (${sql}): ${f}`);
    }
  }
});

test('I2. the sales/returns IPC handlers delegate to services (no inline business SQL, no startup/scheduler/queue)', () => {
  const ops = read(OPS_HANDLER);
  assert.match(ops, /'sales:create'[\s\S]{0,600}salesService\.createSale\(/, 'sales:create must delegate to salesService.createSale');
  assert.match(ops, /'returns:create'[\s\S]{0,600}returnsService\.createReturn\(/, 'returns:create must delegate to returnsService.createReturn');
  assert.ok(!ops.includes('db.prepare') && !ops.includes('db.run'), 'IPC operations handler must not run inline SQL');
  for (const bad of ['setInterval(', 'app.whenReady', 'startScheduler', 'processQueue']) {
    assert.ok(!ops.includes(bad), `IPC operations handler must not carry startup/scheduler/queue logic: ${bad}`);
  }
});

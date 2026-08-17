import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildFinanceCashboxIntelligence } from '../copilotReadOnlyDataContracts';

// Phase 138 guard: read-only FINANCE / CASHBOX intelligence is UI-only, click-gated, and strictly
// non-mutating. It is built from the ALREADY-loaded dashboard summary (a wired read in ALLOWED_METHODS) — no
// new bridge. It never creates a payment, a cashbox entry, an expense/income, or a financial entry, never
// checks out/creates a sale, and never mutates the customer ledger/balance. With no safe finance data it is
// fallback-only and invents nothing. No audio/STT/TTS, no network/LLM, no useEffect, no timers. Source-content
// + pure-mapper behavior checks only.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) {
    if (existsSync(resolve(dir, 'package.json'))) return dir;
    dir = dirname(dir);
  }
  throw new Error('repo root (package.json) not found from copilot-finance-cashbox-intelligence-readonly guard');
}
const ROOT = repoRoot();
const BASE = 'app/ui/modules/copilot';
const read = (p: string): string => readFileSync(resolve(ROOT, p), 'utf8');
function stripTsComments(s: string): string {
  const noBlock = s.replace(/\/\*[\s\S]*?\*\//g, ' ');
  return noBlock.split('\n').map((l) => { const i = l.indexOf('//'); return i >= 0 ? l.slice(0, i) : l; }).join('\n');
}
// Extracts the body of a `const <name> = ...` declaration up to the next top-level `const <other> =`.
function sliceConst(code: string, name: string): string {
  const start = code.indexOf(`const ${name}`);
  assert.ok(start >= 0, `function ${name} not found`);
  const rest = code.slice(start + name.length);
  const nextMatch = rest.match(/\n\s{2}const \w+ = /);
  return nextMatch ? rest.slice(0, nextMatch.index) : rest;
}

const CONTRACTS = `${BASE}/copilotReadOnlyDataContracts.ts`;
const HOOK = `${BASE}/useCopilotReadOnlyDataSnapshot.ts`;
const CARD = `${BASE}/CopilotReadOnlyActionPreviewCard.tsx`;
const PILOT = `${BASE}/copilotReadOnlyActionPilot.ts`;

const contracts = read(CONTRACTS);
const hook = read(HOOK);
const card = read(CARD);
const hookCode = stripTsComments(hook);
const allCode = [CONTRACTS, HOOK, CARD, PILOT].map((f) => stripTsComments(read(f))).join('\n');

const invLoader = sliceConst(hookCode, 'loadInventorySnapshot');
const profitLoader = sliceConst(hookCode, 'loadProfitSnapshot');
const customerLoader = sliceConst(hookCode, 'loadCustomerIntelligence');

test('finance/cashbox intelligence type + pure mapper exist in contracts', () => {
  assert.match(contracts, /export interface CopilotFinanceCashboxIntelligence\b/, 'CopilotFinanceCashboxIntelligence type missing');
  assert.match(contracts, /export function buildFinanceCashboxIntelligence\(/, 'buildFinanceCashboxIntelligence mapper missing');
});

test('finance/cashbox intelligence labels present in the card', () => {
  for (const s of ['ذكاء المالية والخزنة', 'ملخص مالي', 'رصيد الخزنة', 'مبيعات اليوم', 'مصروفات اليوم', 'صافي اليوم', 'السيولة المتاحة', 'ضغط نقدي', 'تنبيهات مالية', 'فرص تحسين مالي', 'لا توجد بيانات مالية آمنة متاحة', 'مراجعة الوضع المالي مطلوبة يدويًا']) {
    assert.ok(card.includes(s), `finance label missing: ${s}`);
  }
});

test('read-only / no-execution finance labels present in the card', () => {
  for (const s of ['قراءة فقط', 'لا يوجد تحصيل أو دفع', 'لا يوجد تعديل على الخزنة', 'لا يوجد قيد مالي']) {
    assert.ok(card.includes(s), `read-only/no-exec finance label missing: ${s}`);
  }
});

test('existing intelligence labels still present (not regressed)', () => {
  for (const s of ['ذكاء المبيعات', 'ذكاء الموردين', 'مسودة إعادة الطلب', 'ذكاء المخزون', 'ذكاء ربح المنتجات', 'اقتراحات التسعير', 'ذكاء العملاء']) {
    assert.ok(card.includes(s), `existing label missing: ${s}`);
  }
});

test('hook builds + exposes financeCashboxIntelligence in the inventory path (no new bridge)', () => {
  assert.ok(hook.includes('buildFinanceCashboxIntelligence'), 'hook must call buildFinanceCashboxIntelligence');
  assert.ok(hook.includes('financeCashboxIntelligence'), 'hook must expose financeCashboxIntelligence state');
  assert.ok(invLoader.includes('buildFinanceCashboxIntelligence'), 'finance intelligence must be built in the inventory loader');
  // No new finance/cashbox read bridge is introduced (frozen ALLOWED_METHODS contract).
  for (const m of ['getCashbox', 'listCashbox', 'cashbox:list', 'listPayments', 'getLedger']) {
    assert.equal(hookCode.includes(m), false, `hook must not call a new finance/cashbox bridge: ${m}`);
  }
});

test('fallback-only + real-read pure mapper behavior — no invented finance data', () => {
  const fb = buildFinanceCashboxIntelligence(null, '2026-07-11T00:00:00.000Z');
  assert.equal(fb.bridgeStatus, 'fallback-only', 'no data → fallback-only');
  assert.equal(fb.cashboxBalance, undefined, 'fallback invents no cashbox balance');
  assert.equal(fb.todaySales, undefined, 'fallback invents no sales');
  assert.equal(fb.todayExpenses, undefined, 'fallback invents no expenses');
  assert.equal(fb.todayNet, undefined, 'fallback invents no net');
  assert.equal(fb.availableCash, undefined, 'fallback invents no available cash');
  assert.equal(fb.cashPressure, 'غير مؤكد', 'fallback cash pressure is uncertain');
  assert.ok(fb.alerts.includes('لا توجد بيانات مالية آمنة متاحة'), 'fallback must state no safe finance data');
  assert.ok(fb.opportunities.includes('مراجعة الوضع المالي مطلوبة يدويًا'), 'fallback must ask for manual review');
  assert.equal(fb.safetyLabel, 'قراءة فقط', 'safety label preserved');

  // Empty object with no numeric fields is still fallback-only (nothing to read).
  const empty = buildFinanceCashboxIntelligence({}, '2026-07-11T00:00:00.000Z');
  assert.equal(empty.bridgeStatus, 'fallback-only', 'empty finance input → fallback-only');

  const stable = buildFinanceCashboxIntelligence(
    { cashboxBalance: 5000, todaySales: 2000, todayExpenses: 500 },
    '2026-07-11T00:00:00.000Z',
  );
  assert.equal(stable.bridgeStatus, 'real-read', 'real data → real-read');
  assert.equal(stable.cashboxBalance, 5000, 'real cashbox balance mapped verbatim');
  assert.equal(stable.todaySales, 2000, 'real today sales mapped verbatim');
  assert.equal(stable.todayExpenses, 500, 'real today expenses mapped verbatim');
  assert.equal(stable.todayNet, 1500, 'todayNet = todaySales - todayExpenses when both exist');
  assert.equal(stable.availableCash, 5000, 'available cash falls back to cashbox balance');
  assert.equal(stable.cashPressure, 'منخفض', 'stable data → low cash pressure');

  // Negative cash → high pressure + negative-balance alert.
  const negative = buildFinanceCashboxIntelligence({ cashboxBalance: -100, todaySales: 1000, todayExpenses: 200 }, '2026-07-11T00:00:00.000Z');
  assert.equal(negative.cashPressure, 'مرتفع', 'negative cash → high pressure');
  assert.ok(negative.alerts.includes('رصيد الخزنة سالب'), 'negative cash → balance alert');

  // Heavy expenses vs sales → medium pressure.
  const heavy = buildFinanceCashboxIntelligence({ cashboxBalance: 10000, todaySales: 1000, todayExpenses: 800 }, '2026-07-11T00:00:00.000Z');
  assert.equal(heavy.cashPressure, 'متوسط', 'expenses heavy vs sales → medium pressure');

  // Alerts/opportunities capped at 3.
  assert.ok(stable.alerts.length <= 3, 'alerts capped at 3');
  assert.ok(stable.opportunities.length <= 3, 'opportunities capped at 3');

  // todayNet not invented when only one side exists.
  const oneSide = buildFinanceCashboxIntelligence({ todaySales: 1000 }, '2026-07-11T00:00:00.000Z');
  assert.equal(oneSide.bridgeStatus, 'real-read', 'a single real field is still real data');
  assert.equal(oneSide.todayNet, undefined, 'no net when only sales exist');
});

test('inventory_analysis uses only existing wired read channels', () => {
  for (const m of ['listProducts', 'getReportsOverview', 'getDashboardSummary']) {
    assert.ok(invLoader.includes(m), `inventory loader must call ${m}`);
  }
  for (const m of ['getFeasibilityProductProfitability', 'getFinanceOverview', 'listCustomers', 'listSuppliers', 'listSales', 'listCashbox', 'listPayments']) {
    assert.equal(invLoader.includes(m), false, `inventory loader must NOT call ${m}`);
  }
});

test('product_profit_check + customer_intelligence stay isolated', () => {
  for (const m of ['listProducts', 'getReportsOverview', 'getDashboardSummary', 'listCustomers', 'listSales']) {
    assert.equal(profitLoader.includes(m), false, `profit loader must NOT call ${m}`);
  }
  assert.ok(customerLoader.includes('listCustomers'), 'customer loader must call listCustomers');
  for (const m of ['listProducts', 'getReportsOverview', 'getDashboardSummary', 'getFeasibilityProductProfitability', 'getFinanceOverview', 'listSales']) {
    assert.equal(customerLoader.includes(m), false, `customer loader must NOT call ${m}`);
  }
});

test('forbidden UNREGISTERED bridge methods are absent', () => {
  for (const m of ['getInventoryIntelligence', 'getProductHealthScores', 'getInsights', 'getFeasibilityInventoryIntelligence']) {
    assert.equal(allCode.includes(m), false, `forbidden unregistered method present: ${m}`);
  }
});

test('contracts stay pure — finance intelligence built locally, no bridge call', () => {
  assert.equal(stripTsComments(contracts).includes('window.daman'), false, 'contracts must remain pure');
});

test('no network / LLM / audio / STT / TTS anywhere in the new UI', () => {
  assert.doesNotMatch(allCode, /\bfetch\s*\(|axios|openai|anthropic|gemini|ollama/i, 'no network/LLM');
  for (const api of ['getUserMedia', 'navigator.mediaDevices', 'SpeechRecognition', 'webkitSpeechRecognition', 'MediaRecorder', 'AudioContext', 'speechSynthesis.speak', 'new Audio(', 'transcribeLocalAudio']) {
    assert.equal(allCode.includes(api), false, `forbidden audio/STT API present: ${api}`);
  }
});

test('no auto-load: no useEffect / timers', () => {
  assert.doesNotMatch(allCode, /useEffect/, 'no useEffect (fetch must be click-gated)');
  assert.doesNotMatch(allCode, /setInterval|setTimeout|requestAnimationFrame/, 'no timers');
});

test('no backend/electron/shared imports; no IPC/preload usage', () => {
  assert.doesNotMatch(allCode, /from '[^']*app\/server|from '[^']*app\/electron|@shared\//, 'no backend/shared imports');
  assert.doesNotMatch(allCode, /ipcRenderer|contextBridge|exposeInMainWorld/, 'no direct IPC/preload usage');
});

test('no mutation / payment / cashbox / expense / income / sale / ledger execution strings in the new UI', () => {
  assert.doesNotMatch(allCode, /\b(insert|update|delete|upsert)\b/i, 'no SQL mutation words');
  assert.doesNotMatch(allCode, /createPayment|payment:create|addCustomerPayment|createCustomerPayment|cashboxService|cashbox:create|createCashboxEntry|cashbox:update|cashbox:adjust/, 'no payment/cashbox calls');
  assert.doesNotMatch(allCode, /createExpense|expense:create|createIncome|income:create/, 'no expense/income creation');
  assert.doesNotMatch(allCode, /createSale|checkout|sales:create|createInvoice|invoice:create|createReturn|return:create|refund:create/, 'no sale/checkout/invoice/return calls');
  assert.doesNotMatch(allCode, /createDiscount|discount:create|applyDiscount/, 'no discount execution');
  assert.doesNotMatch(allCode, /updateCustomerBalance|customerBalance:update|ledger:update|addCustomerLedgerEntry|updateCustomer|customer:update/, 'no customer/ledger mutation');
  assert.doesNotMatch(allCode, /createPurchaseOrder|purchase:create|purchaseOrder:create|createSupplierOrder|supplierOrder:create/, 'no purchase order creation');
  assert.doesNotMatch(allCode, /updateSupplier|supplier:update|sendToSupplier|supplier:send|queueSupplierMessage/, 'no supplier update/send');
  assert.doesNotMatch(allCode, /adjustStock|updateStock|inventory:update|stock:adjust/, 'no inventory mutation');
  assert.doesNotMatch(allCode, /updateProduct|product:update|updatePrice|price:update|setProductPrice|changePrice/, 'no product/price update');
  assert.doesNotMatch(allCode, /queueMessage|sendMessage|whatsapp:(queue|send)|sendWhatsApp/, 'no WhatsApp calls');
  assert.doesNotMatch(allCode, /createFollowupTask|followup:create|createTask|task:create|createCampaign|campaign:create/, 'no followup/task/campaign creation');
  assert.doesNotMatch(allCode, /importProductsFromSession|executeProductImageAttachSession|addProductMedia|pickProductMedia/, 'no import/image-attach execution');
});

test('local fallback retained in the card', () => {
  assert.ok(card.includes('CopilotReadOnlyActionResultCard'), 'local fallback card missing');
  assert.ok(card.includes('pilot.resultPreview'), 'local fallback preview missing');
  assert.ok(card.includes('تعذر قراءة البيانات الآن'), 'error/empty label missing');
});

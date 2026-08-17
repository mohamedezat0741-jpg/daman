import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSalesIntelligence } from '../copilotReadOnlyDataContracts';

// Phase 137 guard: read-only SALES intelligence is UI-only, click-gated, and strictly non-mutating. It is
// built from the ALREADY-loaded dashboard summary (a wired read in ALLOWED_METHODS) — no new bridge. It never
// creates a sale/invoice, checks out, applies a discount/return/refund, or mutates payment/cashbox/ledger.
// With no safe sales data it is fallback-only and invents nothing. No audio/STT/TTS, no network/LLM, no
// useEffect, no timers. Source-content + pure-mapper behavior checks only.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) {
    if (existsSync(resolve(dir, 'package.json'))) return dir;
    dir = dirname(dir);
  }
  throw new Error('repo root (package.json) not found from copilot-sales-intelligence-readonly guard');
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

test('sales intelligence type + pure mapper exist in contracts', () => {
  assert.match(contracts, /export interface CopilotSalesIntelligence\b/, 'CopilotSalesIntelligence type missing');
  assert.match(contracts, /export function buildSalesIntelligence\(/, 'buildSalesIntelligence mapper missing');
});

test('sales intelligence labels present in the card', () => {
  for (const s of ['ذكاء المبيعات', 'ملخص المبيعات', 'إجمالي المبيعات', 'عدد الفواتير', 'متوسط الفاتورة', 'آخر نشاط بيع', 'فواتير مرتفعة القيمة', 'فرص تحسين البيع', 'تنبيهات المبيعات', 'لا توجد بيانات مبيعات آمنة متاحة', 'مراجعة المبيعات مطلوبة يدويًا']) {
    assert.ok(card.includes(s), `sales label missing: ${s}`);
  }
});

test('read-only / no-execution sales labels present in the card', () => {
  for (const s of ['قراءة فقط', 'لا يوجد إنشاء فاتورة', 'لا يوجد تنفيذ بيع أو Checkout', 'لا يوجد خصم أو مرتجع']) {
    assert.ok(card.includes(s), `read-only/no-exec label missing: ${s}`);
  }
});

test('existing intelligence labels still present (not regressed)', () => {
  for (const s of ['ذكاء الموردين', 'مسودة إعادة الطلب', 'ذكاء المخزون', 'ذكاء ربح المنتجات', 'اقتراحات التسعير', 'ذكاء العملاء']) {
    assert.ok(card.includes(s), `existing label missing: ${s}`);
  }
});

test('hook builds + exposes salesIntelligence in the inventory path (no new bridge)', () => {
  assert.ok(hook.includes('buildSalesIntelligence'), 'hook must call buildSalesIntelligence');
  assert.ok(hook.includes('salesIntelligence'), 'hook must expose salesIntelligence state');
  assert.ok(invLoader.includes('buildSalesIntelligence'), 'sales intelligence must be built in the inventory loader');
  // No new sales read bridge is introduced (frozen ALLOWED_METHODS contract).
  assert.equal(hookCode.includes('window.daman.listSales'), false, 'hook must not call a sales list bridge');
});

test('fallback-only + real-read pure mapper behavior — no invented sales data', () => {
  const fb = buildSalesIntelligence(null, '2026-07-06T00:00:00.000Z');
  assert.equal(fb.bridgeStatus, 'fallback-only', 'no data → fallback-only');
  assert.equal(fb.totalSales, undefined, 'fallback invents no total');
  assert.equal(fb.invoiceCount, undefined, 'fallback invents no invoice count');
  assert.equal(fb.averageInvoiceValue, undefined, 'fallback invents no average');
  assert.equal(fb.highValueInvoices.length, 0, 'fallback invents no invoices');
  assert.ok(fb.alerts.includes('لا توجد بيانات مبيعات آمنة متاحة'), 'fallback must state no safe sales data');
  assert.ok(fb.opportunities.includes('مراجعة المبيعات مطلوبة يدويًا'), 'fallback must ask for manual review');
  assert.equal(fb.safetyLabel, 'قراءة فقط', 'safety label preserved');

  const real = buildSalesIntelligence(
    { totalSales: 1000, invoiceCount: 4, recentSales: [
      { invoiceNo: 'INV-1', total: 300, createdAt: '2026-07-06T10:00:00.000Z' },
      { invoiceNo: 'INV-2', total: 700, createdAt: '2026-07-06T09:00:00.000Z' },
    ] },
    '2026-07-06T00:00:00.000Z',
  );
  assert.equal(real.bridgeStatus, 'real-read', 'real data → real-read');
  assert.equal(real.totalSales, 1000, 'real total mapped verbatim');
  assert.equal(real.invoiceCount, 4, 'real invoice count mapped verbatim');
  assert.equal(real.averageInvoiceValue, 250, 'average = total / count');
  assert.equal(real.lastSaleDate, '2026-07-06T10:00:00.000Z', 'last sale is newest-first row');
  assert.equal(real.highValueInvoices[0].total, 700, 'high-value invoices sorted by total desc');
  assert.ok(real.highValueInvoices.length <= 3, 'high-value invoices capped at 3');

  // Missing/zero count → no invented average.
  const zero = buildSalesIntelligence({ totalSales: 0, invoiceCount: 0 }, '2026-07-06T00:00:00.000Z');
  assert.equal(zero.bridgeStatus, 'real-read', 'numeric zero is still real data');
  assert.equal(zero.averageInvoiceValue, undefined, 'no average when invoice count is 0');
});

test('inventory_analysis uses only existing wired read channels', () => {
  for (const m of ['listProducts', 'getReportsOverview', 'getDashboardSummary']) {
    assert.ok(invLoader.includes(m), `inventory loader must call ${m}`);
  }
  for (const m of ['getFeasibilityProductProfitability', 'getFinanceOverview', 'listCustomers', 'listSuppliers', 'listSales']) {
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

test('contracts stay pure — sales intelligence built locally, no bridge call', () => {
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

test('no mutation / sale / checkout / discount / return execution strings in the new UI', () => {
  assert.doesNotMatch(allCode, /\b(insert|update|delete|upsert)\b/i, 'no SQL mutation words');
  assert.doesNotMatch(allCode, /createSale|checkout|sales:create|createInvoice|invoice:create|createReturn|return:create|refund:create/, 'no sale/checkout/invoice/return calls');
  assert.doesNotMatch(allCode, /createDiscount|discount:create|applyDiscount/, 'no discount execution');
  assert.doesNotMatch(allCode, /createPurchaseOrder|purchase:create|purchaseOrder:create|createSupplierOrder|supplierOrder:create/, 'no purchase order creation');
  assert.doesNotMatch(allCode, /updateSupplier|supplier:update|sendToSupplier|supplier:send|queueSupplierMessage/, 'no supplier update/send');
  assert.doesNotMatch(allCode, /adjustStock|updateStock|inventory:update|stock:adjust/, 'no inventory mutation');
  assert.doesNotMatch(allCode, /updateProduct|product:update|updatePrice|price:update|setProductPrice|changePrice/, 'no product/price update');
  assert.doesNotMatch(allCode, /updateCustomer|customer:update|updateCustomerBalance|customerBalance:update|ledger:update|addCustomerLedgerEntry|createCustomerPayment|addCustomerPayment/, 'no customer/ledger mutation');
  assert.doesNotMatch(allCode, /createPayment|payment:create|cashboxService|cashbox:create/, 'no payment/cashbox calls');
  assert.doesNotMatch(allCode, /queueMessage|sendMessage|whatsapp:(queue|send)|sendWhatsApp/, 'no WhatsApp calls');
  assert.doesNotMatch(allCode, /createFollowupTask|followup:create|createTask|task:create|createCampaign|campaign:create/, 'no followup/task/campaign creation');
  assert.doesNotMatch(allCode, /importProductsFromSession|executeProductImageAttachSession|addProductMedia|pickProductMedia/, 'no import/image-attach execution');
});

test('local fallback retained in the card', () => {
  assert.ok(card.includes('CopilotReadOnlyActionResultCard'), 'local fallback card missing');
  assert.ok(card.includes('pilot.resultPreview'), 'local fallback preview missing');
  assert.ok(card.includes('تعذر قراءة البيانات الآن'), 'error/empty label missing');
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSupplierIntelligence, buildReorderDraftPreview } from '../copilotReadOnlyDataContracts';

// Phase 136 guard: read-only SUPPLIER intelligence is UI-only, click-gated, and strictly non-mutating. A safe
// supplier read bridge is NOT wired into this read-only hook (the frozen ALLOWED_METHODS contract), so the
// hook builds supplier intelligence FALLBACK-ONLY from the already-loaded reorder draft — no new bridge, no
// supplier send, no purchase order, no supplier/inventory/customer mutation, no invented supplier data, no
// audio/STT/TTS, no network/LLM, no useEffect, no timers. Source-content + pure-mapper behavior checks only.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) {
    if (existsSync(resolve(dir, 'package.json'))) return dir;
    dir = dirname(dir);
  }
  throw new Error('repo root (package.json) not found from copilot-supplier-intelligence-readonly guard');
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

test('supplier intelligence types + pure mapper exist in contracts', () => {
  assert.match(contracts, /export interface CopilotSupplierIntelligence\b/, 'CopilotSupplierIntelligence type missing');
  assert.match(contracts, /export interface CopilotSupplierCandidate\b/, 'CopilotSupplierCandidate type missing');
  assert.match(contracts, /export function buildSupplierIntelligence\(/, 'buildSupplierIntelligence mapper missing');
});

test('supplier intelligence labels present in the card', () => {
  for (const s of ['ذكاء الموردين', 'ملخص الموردين', 'موردون محتملون', 'منتجات تحتاج مراجعة مورد', 'مستوى مخاطر المورد', 'ملاحظات المورد', 'فرص متابعة المورد', 'لا توجد بيانات مورد آمنة متاحة', 'مراجعة المورد مطلوبة يدويًا']) {
    assert.ok(card.includes(s), `supplier label missing: ${s}`);
  }
});

test('read-only / no-execution supplier labels present in the card', () => {
  for (const s of ['قراءة فقط', 'لا يوجد إرسال للمورد', 'لا يوجد إنشاء أمر شراء', 'لا يوجد تعديل على بيانات المورد']) {
    assert.ok(card.includes(s), `read-only/no-exec label missing: ${s}`);
  }
});

test('existing intelligence labels still present (not regressed)', () => {
  for (const s of ['مسودة إعادة الطلب', 'ذكاء المخزون', 'ذكاء ربح المنتجات', 'اقتراحات التسعير', 'ذكاء العملاء']) {
    assert.ok(card.includes(s), `existing label missing: ${s}`);
  }
});

test('hook builds + exposes supplierIntelligence in the inventory path, fallback-only (no new bridge)', () => {
  assert.ok(hook.includes('buildSupplierIntelligence'), 'hook must call buildSupplierIntelligence');
  assert.ok(hook.includes('supplierIntelligence'), 'hook must expose supplierIntelligence state');
  assert.ok(invLoader.includes('buildSupplierIntelligence'), 'supplier intelligence must be built in the inventory loader');
  // Fallback-only: the hook must NOT introduce a supplier read bridge call.
  assert.equal(hookCode.includes('window.daman.listSuppliers'), false, 'hook must not call a supplier read bridge (fallback-only)');
  assert.match(invLoader, /buildSupplierIntelligence\(\s*null\s*,/, 'supplier intelligence must be fed null (fallback-only)');
});

test('fallback-only pure mapper behavior — no invented supplier data', () => {
  const draft = buildReorderDraftPreview(
    [{ name: 'صنف تجريبي', sku: 'S1', qtyOnHand: 0, minStock: 5 }],
    null,
    '2026-07-06T00:00:00.000Z',
  );
  const fb = buildSupplierIntelligence(null, draft, '2026-07-06T00:00:00.000Z');
  assert.equal(fb.bridgeStatus, 'fallback-only', 'no supplier rows → fallback-only');
  assert.equal(fb.suppliers.length, 0, 'fallback must invent no suppliers');
  assert.ok(fb.notes.includes('لا توجد بيانات مورد آمنة متاحة'), 'fallback must state no safe supplier data');
  assert.ok(fb.followupIdeas.includes('مراجعة المورد مطلوبة يدويًا'), 'fallback must ask for manual supplier review');
  assert.ok(fb.productsNeedingSupplierReview.length > 0, 'review list derives from reorder draft');
  assert.ok(fb.productsNeedingSupplierReview.length <= 5, 'review list capped at 5');
  assert.equal(fb.safetyLabel, 'قراءة فقط', 'safety label preserved');
  // Real rows path stays honest: names mapped verbatim, never invented.
  const real = buildSupplierIntelligence([{ id: 'sup1', name: 'مورد حقيقي', phone: '0100', balance: 50 }], draft, '2026-07-06T00:00:00.000Z');
  assert.equal(real.bridgeStatus, 'real-read', 'real rows → real-read');
  assert.equal(real.suppliers[0].supplierName, 'مورد حقيقي', 'supplier name mapped verbatim');
});

test('inventory_analysis uses only existing wired read channels', () => {
  for (const m of ['listProducts', 'getReportsOverview', 'getDashboardSummary']) {
    assert.ok(invLoader.includes(m), `inventory loader must call ${m}`);
  }
  for (const m of ['getFeasibilityProductProfitability', 'getFinanceOverview', 'listCustomers']) {
    assert.equal(invLoader.includes(m), false, `inventory loader must NOT call ${m}`);
  }
});

test('product_profit_check stays isolated from inventory/customer/supplier bridges', () => {
  for (const m of ['listProducts', 'getReportsOverview', 'getDashboardSummary', 'listCustomers', 'listSuppliers']) {
    assert.equal(profitLoader.includes(m), false, `profit loader must NOT call ${m}`);
  }
});

test('customer_intelligence stays isolated (customers:list only)', () => {
  assert.ok(customerLoader.includes('listCustomers'), 'customer loader must call listCustomers');
  for (const m of ['listProducts', 'getReportsOverview', 'getDashboardSummary', 'getFeasibilityProductProfitability', 'getFinanceOverview', 'listSuppliers']) {
    assert.equal(customerLoader.includes(m), false, `customer loader must NOT call ${m}`);
  }
});

test('forbidden UNREGISTERED bridge methods are absent', () => {
  for (const m of ['getInventoryIntelligence', 'getProductHealthScores', 'getInsights', 'getFeasibilityInventoryIntelligence']) {
    assert.equal(allCode.includes(m), false, `forbidden unregistered method present: ${m}`);
  }
});

test('contracts stay pure — supplier intelligence built locally, no bridge call', () => {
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

test('no mutation / execution / supplier-send strings in the new UI', () => {
  assert.doesNotMatch(allCode, /\b(insert|update|delete|upsert)\b/i, 'no SQL mutation words');
  assert.doesNotMatch(allCode, /createPurchaseOrder|purchase:create|purchaseOrder:create|createSupplierOrder|supplierOrder:create/, 'no purchase order creation');
  assert.doesNotMatch(allCode, /updateSupplier|supplier:update|sendToSupplier|supplier:send|queueSupplierMessage/, 'no supplier update/send');
  assert.doesNotMatch(allCode, /adjustStock|updateStock|inventory:update|stock:adjust/, 'no inventory mutation');
  assert.doesNotMatch(allCode, /updateProduct|product:update|updatePrice|price:update|setProductPrice|changePrice/, 'no product/price update');
  assert.doesNotMatch(allCode, /updateCustomer|customer:update|updateCustomerBalance|customerBalance:update|ledger:update|addCustomerLedgerEntry|createCustomerPayment|addCustomerPayment/, 'no customer/ledger mutation');
  assert.doesNotMatch(allCode, /createPayment|payment:create|cashboxService|cashbox:create/, 'no payment/cashbox calls');
  assert.doesNotMatch(allCode, /queueMessage|sendMessage|whatsapp:(queue|send)|sendWhatsApp/, 'no WhatsApp calls');
  assert.doesNotMatch(allCode, /createFollowupTask|followup:create|createTask|task:create|createCampaign|campaign:create/, 'no followup/task/campaign creation');
  assert.doesNotMatch(allCode, /createSale|checkout|sales:create/, 'no sale/business execution');
  assert.doesNotMatch(allCode, /importProductsFromSession|executeProductImageAttachSession|addProductMedia|pickProductMedia/, 'no import/image-attach execution');
});

test('local fallback retained in the card', () => {
  assert.ok(card.includes('CopilotReadOnlyActionResultCard'), 'local fallback card missing');
  assert.ok(card.includes('pilot.resultPreview'), 'local fallback preview missing');
  assert.ok(card.includes('تعذر قراءة البيانات الآن'), 'error/empty label missing');
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Phase 134 guard: the read-only REORDER DRAFT preview is UI-only, computed purely from the already-loaded
// inventory rows (no new bridge), click-gated, and strictly non-mutating — no purchase order, no inventory
// mutation, no supplier action, no product/customer/price/payment mutation, no WhatsApp, no followup, no
// audio/STT/TTS, no network/LLM, no useEffect, no timers. Source-content checks only.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) {
    if (existsSync(resolve(dir, 'package.json'))) return dir;
    dir = dirname(dir);
  }
  throw new Error('repo root (package.json) not found from copilot-reorder-draft-preview-readonly guard');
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
const cardCode = stripTsComments(card);
const allCode = [CONTRACTS, HOOK, CARD, PILOT].map((f) => stripTsComments(read(f))).join('\n');

const invLoader = sliceConst(hookCode, 'loadInventorySnapshot');
const profitLoader = sliceConst(hookCode, 'loadProfitSnapshot');
const customerLoader = sliceConst(hookCode, 'loadCustomerIntelligence');

test('reorder draft types + pure mapper exist in contracts', () => {
  assert.match(contracts, /export interface CopilotReorderDraftPreview\b/, 'CopilotReorderDraftPreview type missing');
  assert.match(contracts, /export interface CopilotReorderDraftItem\b/, 'CopilotReorderDraftItem type missing');
  assert.match(contracts, /export function buildReorderDraftPreview\(/, 'buildReorderDraftPreview mapper missing');
});

test('hook builds + exposes reorderDraft from the inventory path (no new bridge)', () => {
  assert.ok(hook.includes('buildReorderDraftPreview'), 'hook must call buildReorderDraftPreview');
  assert.ok(hook.includes('reorderDraft'), 'hook must expose reorderDraft state');
  assert.ok(invLoader.includes('buildReorderDraftPreview'), 'reorder draft must be built in the inventory loader');
});

test('reorder draft labels present in the card', () => {
  for (const s of ['مسودة إعادة الطلب', 'منتجات مقترحة للطلب', 'الكمية المقترحة', 'سبب الطلب', 'الأولوية', 'القيمة التقديرية', 'إجمالي المسودة', 'نسخ المسودة']) {
    assert.ok(card.includes(s), `reorder draft label missing: ${s}`);
  }
});

test('read-only / no-execution reorder labels present in the card', () => {
  for (const s of ['قراءة فقط', 'لا يوجد إنشاء أمر شراء', 'لا يوجد تعديل على المخزون', 'لا يوجد إرسال للمورد']) {
    assert.ok(card.includes(s), `read-only/no-exec label missing: ${s}`);
  }
});

test('existing intelligence labels still present (not regressed)', () => {
  for (const s of ['ذكاء المخزون', 'ذكاء ربح المنتجات', 'اقتراحات التسعير', 'ذكاء العملاء']) {
    assert.ok(card.includes(s), `existing label missing: ${s}`);
  }
});

test('inventory_analysis uses ONLY the wired inventory read bridges', () => {
  for (const m of ['listProducts', 'getReportsOverview', 'getDashboardSummary']) {
    assert.ok(invLoader.includes(m), `inventory loader must call ${m}`);
  }
  for (const m of ['getFeasibilityProductProfitability', 'getFinanceOverview', 'listCustomers']) {
    assert.equal(invLoader.includes(m), false, `inventory loader must NOT call ${m}`);
  }
});

test('product_profit_check stays isolated from inventory/customer bridges', () => {
  for (const m of ['listProducts', 'getReportsOverview', 'getDashboardSummary', 'listCustomers']) {
    assert.equal(profitLoader.includes(m), false, `profit loader must NOT call ${m}`);
  }
});

test('customer_intelligence stays isolated (customers:list only)', () => {
  assert.ok(customerLoader.includes('listCustomers'), 'customer loader must call listCustomers');
  for (const m of ['listProducts', 'getReportsOverview', 'getDashboardSummary', 'getFeasibilityProductProfitability', 'getFinanceOverview']) {
    assert.equal(customerLoader.includes(m), false, `customer loader must NOT call ${m}`);
  }
});

test('forbidden UNREGISTERED bridge methods are absent', () => {
  for (const m of ['getInventoryIntelligence', 'getProductHealthScores', 'getInsights', 'getFeasibilityInventoryIntelligence']) {
    assert.equal(allCode.includes(m), false, `forbidden unregistered method present: ${m}`);
  }
});

test('contracts stay pure — reorder draft built locally, no bridge call', () => {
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

test('no mutation / execution strings in the new UI', () => {
  assert.doesNotMatch(allCode, /\b(insert|update|delete|upsert)\b/i, 'no SQL mutation words');
  assert.doesNotMatch(allCode, /createPurchaseOrder|purchase:create|purchaseOrder:create|createSupplierOrder|supplierOrder:create/, 'no purchase order creation');
  assert.doesNotMatch(allCode, /sendToSupplier|supplier:send|queueSupplierMessage/, 'no supplier send');
  assert.doesNotMatch(allCode, /adjustStock|updateStock|inventory:update|stock:adjust/, 'no inventory mutation');
  assert.doesNotMatch(allCode, /updateProduct|product:update|updatePrice|price:update|setProductPrice|changePrice/, 'no product/price update');
  assert.doesNotMatch(allCode, /updateCustomer|customer:update|updateCustomerBalance|customerBalance:update|ledger:update|addCustomerLedgerEntry|createCustomerPayment|addCustomerPayment/, 'no customer/ledger mutation');
  assert.doesNotMatch(allCode, /createPayment|payment:create|cashboxService|cashbox:create/, 'no payment/cashbox calls');
  assert.doesNotMatch(allCode, /queueMessage|sendMessage|whatsapp:(queue|send)|sendWhatsApp/, 'no WhatsApp calls');
  assert.doesNotMatch(allCode, /createFollowupTask|followup:create|createTask|task:create|createCampaign|campaign:create/, 'no followup/task/campaign creation');
  assert.doesNotMatch(allCode, /createSale|checkout|sales:create/, 'no sale/business execution');
  assert.doesNotMatch(allCode, /importProductsFromSession|executeProductImageAttachSession|addProductMedia|pickProductMedia/, 'no import/image-attach execution');
});

test('copy button copies plain text locally via clipboard only', () => {
  assert.ok(cardCode.includes('navigator.clipboard'), 'copy must use the local clipboard');
  assert.ok(card.includes('نسخ المسودة'), 'copy button label missing');
});

test('local fallback retained in the card', () => {
  assert.ok(card.includes('CopilotReadOnlyActionResultCard'), 'local fallback card missing');
  assert.ok(card.includes('pilot.resultPreview'), 'local fallback preview missing');
  assert.ok(card.includes('تعذر قراءة البيانات الآن'), 'error/empty label missing');
});

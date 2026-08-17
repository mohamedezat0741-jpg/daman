import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Phase 132 guard: read-only CUSTOMER intelligence is UI-only, computed from a wired read bridge
// (customers:list), click-gated, and strictly non-mutating — no customer/ledger/payment mutation, no
// WhatsApp, no follow-up/task/campaign creation, no execution, no audio/STT/TTS, no network/LLM, no
// useEffect. Source-content checks only.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) {
    if (existsSync(resolve(dir, 'package.json'))) return dir;
    dir = dirname(dir);
  }
  throw new Error('repo root (package.json) not found from copilot-customer-intelligence-readonly guard');
}
const ROOT = repoRoot();
const BASE = 'app/ui/modules/copilot';
const read = (p: string): string => readFileSync(resolve(ROOT, p), 'utf8');
function stripTsComments(s: string): string {
  const noBlock = s.replace(/\/\*[\s\S]*?\*\//g, ' ');
  return noBlock.split('\n').map((l) => { const i = l.indexOf('//'); return i >= 0 ? l.slice(0, i) : l; }).join('\n');
}

const CONTRACTS = `${BASE}/copilotReadOnlyDataContracts.ts`;
const HOOK = `${BASE}/useCopilotReadOnlyDataSnapshot.ts`;
const CARD = `${BASE}/CopilotReadOnlyActionPreviewCard.tsx`;
const PILOT = `${BASE}/copilotReadOnlyActionPilot.ts`;

const contracts = read(CONTRACTS);
const hook = read(HOOK);
const card = read(CARD);
const pilot = read(PILOT);
const hookCode = stripTsComments(hook);
const allCode = [CONTRACTS, HOOK, CARD, PILOT].map((f) => stripTsComments(read(f))).join('\n');

test('safe wired customer read bridge is used (customers:list via listCustomers)', () => {
  // The hook must consume the already-wired read-only customer bridge, not a new/unregistered one.
  assert.match(hookCode, /window\.daman\.listCustomers\(/, 'hook must call the wired listCustomers read bridge');
});

test('customer_intelligence intent/action + command label exist', () => {
  assert.ok(hook.includes("'customer_intelligence'"), 'customer_intelligence intent missing in hook');
  assert.ok(pilot.includes('customer_intelligence'), 'customer_intelligence marker missing in pilot');
  assert.ok((pilot + card).includes('تحليل عميل'), 'command label "تحليل عميل" missing');
});

test('customer intelligence type + pure mapper exist in contracts', () => {
  assert.match(contracts, /export interface CopilotCustomerIntelligenceSnapshot\b/, 'customer intelligence type missing');
  assert.match(contracts, /export function buildCustomerIntelligenceSnapshot\(/, 'customer intelligence mapper missing');
});

test('customer intelligence labels present in the card', () => {
  for (const s of ['ذكاء العملاء', 'ملخص العميل', 'آخر نشاط', 'إجمالي المشتريات', 'عدد الفواتير', 'الرصيد الحالي', 'آخر فاتورة', 'مستوى المخاطرة', 'فرص متابعة مقترحة', 'تنبيهات العميل']) {
    assert.ok(card.includes(s), `customer label missing: ${s}`);
  }
});

test('read-only / no-execution customer labels present in the card', () => {
  for (const s of ['قراءة فقط', 'لا يوجد تعديل على بيانات العميل', 'لا يوجد تحصيل أو إرسال واتساب', 'لا يوجد إنشاء متابعة']) {
    assert.ok(card.includes(s), `read-only/no-exec label missing: ${s}`);
  }
});

test('existing intelligence + pricing labels still present (not regressed)', () => {
  for (const s of ['ذكاء المخزون', 'ذكاء ربح المنتجات', 'اقتراحات التسعير']) {
    assert.ok(card.includes(s), `existing label missing: ${s}`);
  }
});

test('contracts stay pure — customer snapshot built locally, no bridge call', () => {
  assert.equal(stripTsComments(contracts).includes('window.daman'), false, 'contracts must remain pure');
});

test('forbidden UNREGISTERED bridge methods are absent', () => {
  for (const m of ['getInventoryIntelligence', 'getProductHealthScores', 'getInsights', 'getFeasibilityInventoryIntelligence']) {
    assert.equal(allCode.includes(m), false, `forbidden unregistered method present: ${m}`);
  }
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

test('no customer/ledger/payment/whatsapp/followup/execution mutation strings in the new UI', () => {
  assert.doesNotMatch(allCode, /\b(insert|update|delete|upsert)\b/i, 'no SQL mutation words');
  assert.doesNotMatch(allCode, /updateCustomer|customer:update|updateCustomerBalance|customerBalance:update|ledger:update|addCustomerLedgerEntry|createCustomerPayment|addCustomerPayment/, 'no customer/ledger mutation calls');
  assert.doesNotMatch(allCode, /createPayment|payment:create|cashboxService|cashbox:create/, 'no payment/cashbox calls');
  assert.doesNotMatch(allCode, /queueMessage|sendMessage|whatsapp:(queue|send)|sendWhatsApp/, 'no WhatsApp calls');
  assert.doesNotMatch(allCode, /createFollowupTask|followup:create|createTask|task:create|createCampaign|campaign:create/, 'no followup/task/campaign creation');
  assert.doesNotMatch(allCode, /createSale|checkout|sales:create|createPurchaseOrder|purchase:create/, 'no sale/business execution');
  assert.doesNotMatch(allCode, /updateProduct|product:update|updatePrice|price:update|setProductPrice|changePrice/, 'no product/price update');
  assert.doesNotMatch(allCode, /adjustStock|updateStock|inventory:update|stock:adjust/, 'no inventory mutation');
  assert.doesNotMatch(allCode, /importProductsFromSession|executeProductImageAttachSession|addProductMedia|pickProductMedia/, 'no import/image-attach execution');
});

test('local fallback retained in the card', () => {
  assert.ok(card.includes('CopilotReadOnlyActionResultCard'), 'local fallback card missing');
  assert.ok(card.includes('pilot.resultPreview'), 'local fallback preview missing');
  assert.ok(card.includes('تعذر قراءة البيانات الآن'), 'error/empty label missing');
});

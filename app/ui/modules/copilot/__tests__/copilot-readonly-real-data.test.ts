import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Phase 122B guard: Copilot read-only REAL data integration is UI-only, click-gated, and safe. The contracts
// file is pure (no I/O, no imports). The hook is the ONLY file that touches window.daman and calls ONLY the
// verified wired read bridges. The preview card wires the hook, keeps the local fallback, and never touches
// window.daman. No mutation, no execution, no audio/STT/TTS, no network/LLM, no useEffect-triggered fetch.
// Source-content checks only.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) {
    if (existsSync(resolve(dir, 'package.json'))) return dir;
    dir = dirname(dir);
  }
  throw new Error('repo root (package.json) not found from copilot-readonly-real-data guard');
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

// Phase 132: listCustomers (customers:list, customers.view) is an additional verified-wired read-only bridge.
const ALLOWED_METHODS = ['getReportsOverview', 'getDashboardSummary', 'listProducts', 'getFeasibilityProductProfitability', 'getFinanceOverview', 'listCustomers'];
const FORBIDDEN_UNREGISTERED = ['getInventoryIntelligence', 'getProductHealthScores', 'getInsights', 'getFeasibilityInventoryIntelligence'];

test('the new files exist', () => {
  for (const f of [CONTRACTS, HOOK, CARD]) {
    assert.ok(existsSync(resolve(ROOT, f)), `missing file: ${f}`);
  }
});

test('contracts module is pure: no I/O, no window.daman, no fetch, no server/electron/shared imports', () => {
  const src = stripTsComments(read(CONTRACTS));
  assert.equal(src.includes('window.daman'), false, 'contracts must not touch the bridge');
  assert.doesNotMatch(src, /\bfetch\s*\(|axios/i, 'contracts must not fetch');
  assert.doesNotMatch(src, /from '[^']*app\/server|from '[^']*app\/electron|@shared\//, 'contracts must not import backend/shared');
  assert.match(src, /export function buildInventoryAnalysisSnapshot\(/, 'inventory mapper missing');
  assert.match(src, /export function buildProductProfitSnapshot\(/, 'profit mapper missing');
});

test('hook is the only bridge caller and uses ONLY the allowed wired read methods', () => {
  const src = stripTsComments(read(HOOK));
  const calls = [...src.matchAll(/window\.daman\.(\w+)/g)].map((m) => m[1]);
  assert.ok(calls.length > 0, 'hook must call the read bridge');
  for (const c of calls) {
    assert.ok(ALLOWED_METHODS.includes(c), `hook calls a non-allowed bridge method: window.daman.${c}`);
  }
  for (const m of ALLOWED_METHODS.filter((x) => x !== 'getFinanceOverview')) {
    assert.ok(src.includes(`window.daman.${m}`), `hook must use allowed method: ${m}`);
  }
});

test('HOTFIX-1: intent routing is explicit and exhaustive (no fallthrough to inventory)', () => {
  const src = stripTsComments(read(HOOK));
  assert.match(src, /intent === 'inventory_analysis'/, 'explicit inventory branch missing');
  assert.match(src, /intent === 'product_profit_check'/, 'explicit profit branch missing');
  assert.match(src, /const loadInventorySnapshot\b/, 'inventory loader missing');
  assert.match(src, /const loadProfitSnapshot\b/, 'profit loader missing');
});

test('HOTFIX-1: inventory loader calls ONLY inventory reads; profit loader calls ONLY profit reads', () => {
  const src = stripTsComments(read(HOOK));
  const invStart = src.indexOf('const loadInventorySnapshot');
  const profStart = src.indexOf('const loadProfitSnapshot');
  const routeStart = src.indexOf('const loadSnapshot');
  assert.ok(invStart > -1 && profStart > invStart && routeStart > profStart, 'loaders must be split and ordered');
  const invBody = src.slice(invStart, profStart);
  const profBody = src.slice(profStart, routeStart);

  // inventory loader: has the 3 inventory reads, none of the profit reads
  for (const m of ['listProducts', 'getReportsOverview', 'getDashboardSummary']) {
    assert.ok(invBody.includes(`window.daman.${m}`), `inventory loader must call ${m}`);
  }
  for (const m of ['getFeasibilityProductProfitability', 'getFinanceOverview']) {
    assert.equal(invBody.includes(m), false, `inventory loader must NOT call ${m}`);
  }

  // profit loader: has both profit reads, NONE of the inventory reads
  for (const m of ['getFeasibilityProductProfitability', 'getFinanceOverview']) {
    assert.ok(profBody.includes(`window.daman.${m}`), `profit loader must call ${m}`);
  }
  for (const m of ['listProducts', 'getReportsOverview', 'getDashboardSummary']) {
    assert.equal(profBody.includes(m), false, `profit loader must NOT call ${m} (no inventory fallback for profit)`);
  }
});

test('HOTFIX-1: card snapshot block renders inventory labels and profit labels in separate branches', () => {
  const src = stripTsComments(read(CARD));
  const blockStart = src.indexOf('function CopilotReadOnlySnapshotBlock');
  const blockEnd = src.indexOf('export function CopilotReadOnlyActionPreviewCard');
  assert.ok(blockStart > -1 && blockEnd > blockStart, 'snapshot block component missing');
  const block = src.slice(blockStart, blockEnd);

  const invBranchStart = block.indexOf("snapshot.kind === 'inventory'");
  const profBranchStart = block.lastIndexOf('const d = snapshot.data;');
  assert.ok(invBranchStart > -1 && profBranchStart > invBranchStart, 'inventory/profit branches must be distinct');
  const invBranch = block.slice(invBranchStart, profBranchStart);
  const profBranch = block.slice(profBranchStart);

  for (const s of ['إجمالي المنتجات', 'منخفض المخزون', 'نفد المخزون', 'منتجات غير نشطة', 'قيمة المخزون التقديرية', 'أعلى المخاطر']) {
    assert.ok(invBranch.includes(s), `inventory branch must render label: ${s}`);
  }
  for (const s of ['المنتج:', 'سعر البيع', 'التكلفة', 'الربح', 'هامش الربح', 'درجة الثقة']) {
    assert.ok(profBranch.includes(s), `profit branch must render label: ${s}`);
  }
  // the profit branch must NOT render inventory-only labels
  for (const s of ['إجمالي المنتجات', 'نفد المخزون', 'أعلى المخاطر', 'قيمة المخزون التقديرية']) {
    assert.equal(profBranch.includes(s), false, `profit branch must NOT render inventory label: ${s}`);
  }
});

test('forbidden UNREGISTERED bridge methods are absent everywhere in the new UI', () => {
  const all = [CONTRACTS, HOOK, CARD].map((f) => stripTsComments(read(f))).join('\n');
  for (const m of FORBIDDEN_UNREGISTERED) {
    assert.equal(all.includes(m), false, `forbidden unregistered method present: ${m}`);
  }
});

test('preview card wires the hook and keeps the local fallback; card never touches window.daman', () => {
  const src = stripTsComments(read(CARD));
  assert.match(src, /useCopilotReadOnlyDataSnapshot\(/, 'card must call the hook');
  assert.match(src, /loadSnapshot\(/, 'card must trigger loadSnapshot on click');
  assert.ok(src.includes('CopilotReadOnlyActionResultCard'), 'local fallback result card must remain');
  assert.ok(src.includes('pilot.resultPreview'), 'local fallback preview must remain');
  assert.equal(src.includes('window.daman'), false, 'card must NOT touch the bridge (hook does)');
});

test('no network / LLM / audio / STT / TTS anywhere in the new UI', () => {
  const all = [CONTRACTS, HOOK, CARD].map((f) => stripTsComments(read(f))).join('\n');
  assert.doesNotMatch(all, /\bfetch\s*\(|axios|openai|anthropic|gemini|ollama/i, 'no network/LLM');
  for (const api of ['getUserMedia', 'navigator.mediaDevices', 'SpeechRecognition', 'webkitSpeechRecognition', 'MediaRecorder', 'AudioContext', 'speechSynthesis.speak', 'new Audio(', 'transcribeLocalAudio']) {
    assert.equal(all.includes(api), false, `forbidden audio/STT API present: ${api}`);
  }
});

test('no backend/electron/shared imports; no IPC/preload changes reached from the UI', () => {
  const all = [CONTRACTS, HOOK, CARD].map((f) => stripTsComments(read(f))).join('\n');
  assert.doesNotMatch(all, /from '[^']*app\/server|from '[^']*app\/electron|@shared\//, 'no backend/shared imports');
  assert.doesNotMatch(all, /ipcRenderer|contextBridge|exposeInMainWorld/, 'no direct IPC/preload usage');
});

test('no mutation / execution strings anywhere in the new UI', () => {
  const all = [CONTRACTS, HOOK, CARD].map((f) => stripTsComments(read(f))).join('\n');
  assert.doesNotMatch(all, /\b(insert|update|delete|upsert)\b/i, 'no SQL mutation words');
  assert.doesNotMatch(all, /createSale|checkout|sales:create|queueMessage|sendMessage|whatsapp:(queue|send)|addCustomerPayment|adjustLoyalty|cashboxService|createFollowupTask|followup:create/, 'no business execution calls');
  assert.doesNotMatch(all, /importProductsFromSession|executeProductImageAttachSession|addProductMedia|pickProductMedia/, 'no import/image-attach execution');
});

test('fetch is click-gated: no useEffect-triggered fetch in the new UI', () => {
  const all = [CONTRACTS, HOOK, CARD].map((f) => stripTsComments(read(f))).join('\n');
  assert.doesNotMatch(all, /useEffect/, 'no useEffect (fetch must be click-gated only)');
  assert.doesNotMatch(all, /setInterval|requestAnimationFrame/, 'no timers/auto loops');
});

test('blocked-intent labels retained in the card', () => {
  const src = read(CARD);
  for (const s of ['غير مدعوم للتنفيذ الآن', 'هذا الأمر يحتاج مرحلة تنفيذ منفصلة', 'لا يوجد تنفيذ في هذه المرحلة']) {
    assert.ok(src.includes(s), `blocked label missing: ${s}`);
  }
});

test('read-only + real-data labels present in the card', () => {
  const src = read(CARD);
  for (const s of ['قراءة فقط', 'جاري قراءة البيانات', 'تعذر قراءة البيانات الآن', 'لا يوجد تعديل على البيانات']) {
    assert.ok(src.includes(s), `read-only label missing: ${s}`);
  }
  // real-data snapshot field labels
  for (const s of ['إجمالي المنتجات', 'منخفض المخزون', 'نفد المخزون', 'منتجات غير نشطة', 'قيمة المخزون التقديرية', 'أعلى المخاطر']) {
    assert.ok(src.includes(s), `inventory field label missing: ${s}`);
  }
  for (const s of ['المنتج:', 'سعر البيع', 'التكلفة', 'الربح', 'هامش الربح', 'درجة الثقة']) {
    assert.ok(src.includes(s), `profit field label missing: ${s}`);
  }
});

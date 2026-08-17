import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Phase 141B guard: Feasibility read-only safety. NON-EXECUTING, source-text only. It imports NO runtime
// service. It proves: (A) the feasibility UI + backend + shared contract files exist; (B) the feasibility IPC
// bridges are read/compute methods returning QueryResult (no persistence); (C) there is NO feasibility
// mutation bridge in the IPC contract or feasibility source; (D) the standalone Feasibility page + hook carry
// no business-mutation strings (only client-only export helpers are allowed).

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) {
    if (existsSync(resolve(dir, 'package.json'))) return dir;
    dir = dirname(dir);
  }
  throw new Error('repo root (package.json) not found from feasibility-readonly-guard');
}
const ROOT = repoRoot();
const read = (p: string): string => readFileSync(resolve(ROOT, p), 'utf8');
const exists = (p: string): boolean => existsSync(resolve(ROOT, p));
function stripTsComments(s: string): string {
  const noBlock = s.replace(/\/\*[\s\S]*?\*\//g, ' ');
  return noBlock.split('\n').map((l) => { const i = l.indexOf('//'); return i >= 0 ? l.slice(0, i) : l; }).join('\n');
}

const PAGE = 'app/ui/modules/feasibility/FeasibilityPage.tsx';
const HOOK = 'app/ui/modules/feasibility/hooks/useFeasibilityScenario.ts';
const SVC = 'app/server/services/feasibility/feasibility.service.ts';
const INSIGHTS = 'app/server/services/feasibility/feasibility-insights.service.ts';
const IPC = 'app/shared/types/ipc.ts';

const READ_BRIDGES = [
  'getFeasibilityAnalysis',
  'getFeasibilityOverview',
  'getFeasibilityProductProfitability',
  'getFeasibilityProductHealthScores',
  'getFeasibilityInventoryIntelligence',
  'getFeasibilityInsights',
  'simulateFeasibilityScenario',
];

const FEASIBILITY_MUTATION_BRIDGES = [
  'createFeasibility', 'saveFeasibility', 'updateFeasibility', 'deleteFeasibility', 'persistFeasibility',
  'applyFeasibilityRecommendation', 'executeFeasibilityRecommendation',
  'createScenario', 'saveScenario', 'updateScenario', 'deleteScenario',
];

const BUSINESS_MUTATION_STRINGS = [
  'createSale', 'checkout', 'createInvoice', 'createPayment', 'createCashboxEntry', 'createExpense',
  'createIncome', 'updateCustomerBalance', 'addCustomerLedgerEntry', 'adjustStock', 'updateStock',
  'updateProduct', 'updatePrice', 'updateCustomer', 'createPurchaseOrder', 'queueWhatsAppMessage',
  'sendWhatsApp', 'createCampaign', 'createTask', 'createFollowupTask',
];

const ipc = read(IPC);

// ---- A. Files exist ------------------------------------------------------------------------------------

test('A. feasibility UI + backend + shared files exist', () => {
  for (const f of [PAGE, HOOK, SVC, INSIGHTS, IPC]) {
    assert.ok(exists(f), `expected feasibility file missing: ${f}`);
  }
});

// ---- B. Read/compute bridges are QueryResult style -----------------------------------------------------

test('B. feasibility IPC bridges are read/compute QueryResult methods', () => {
  for (const m of READ_BRIDGES) {
    const line = ipc.split('\n').find((l) => l.includes(`${m}:`) && l.includes('=>'));
    assert.ok(line, `feasibility read bridge missing in ipc: ${m}`);
    assert.ok(/Promise<\s*QueryResult/.test(line as string), `feasibility bridge ${m} must return Promise<QueryResult<...>>`);
  }
});

// ---- C. No feasibility mutation bridge -----------------------------------------------------------------

test('C. no feasibility mutation bridge exists in ipc or feasibility source', () => {
  const svc = read(SVC);
  const insights = read(INSIGHTS);
  const page = read(PAGE);
  const hook = read(HOOK);
  const haystack = [ipc, svc, insights, page, hook].join('\n');
  for (const m of FEASIBILITY_MUTATION_BRIDGES) {
    assert.ok(!haystack.includes(m), `forbidden feasibility mutation bridge present: ${m}`);
  }
});

// ---- D. Standalone page + hook carry no business mutation ----------------------------------------------

test('D1. FeasibilityPage + hook carry no business-mutation strings', () => {
  const page = stripTsComments(read(PAGE));
  const hook = stripTsComments(read(HOOK));
  const combined = `${page}\n${hook}`;
  for (const s of BUSINESS_MUTATION_STRINGS) {
    assert.ok(!combined.includes(s), `forbidden business-mutation string in feasibility UI: ${s}`);
  }
});

test('D2. only client-only export helpers are allowed (no network/LLM/audio)', () => {
  const page = stripTsComments(read(PAGE));
  // Export/download helpers are permitted (client-only, no business mutation).
  // But there must be no network/LLM/audio surface in the standalone page.
  assert.doesNotMatch(page, /\bfetch\s*\(|axios|openai|anthropic|gemini|ollama/i, 'no network/LLM in feasibility page');
  for (const api of ['getUserMedia', 'SpeechRecognition', 'MediaRecorder', 'AudioContext', 'speechSynthesis.speak', 'new Audio(']) {
    assert.ok(!page.includes(api), `forbidden audio/STT API in feasibility page: ${api}`);
  }
});

test('D3. read-only data path — page reads via feasibility read bridges only', () => {
  const page = read(PAGE);
  const hook = read(HOOK);
  const combined = `${page}\n${hook}`;
  // At least one feasibility read bridge must be consumed by the standalone page/hook.
  const usesReadBridge = READ_BRIDGES.some((m) => combined.includes(m));
  assert.ok(usesReadBridge, 'feasibility page/hook must consume at least one read bridge');
});

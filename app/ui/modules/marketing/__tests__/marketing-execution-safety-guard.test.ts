import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Phase 143 guard: Marketing execution-surface safety. NON-EXECUTING, source-text only. It imports NO runtime
// service (importing would risk side effects). It proves, purely by inspecting source as text:
//  (A) MarketingPage never auto-fires an execution bridge on mount — every campaign/coupon/message mutation
//      lives inside a useMutation mutationFn (click-gated); the coupon PREVIEW generation lives only inside an
//      `enabled`-gated useQuery (user-selection gated), never in a bare useEffect/mount window.
//  (B) The Marketing execution-capable IPC handlers are gated (withPermission('marketing.manage') for the
//      execution surface, marketing.view for the coupon preview generator, and withSessionBoundary for the
//      marketingIntelligence read/convert/ack/dismiss surface — "or equivalent" per Phase 143).
//  (C) executeCampaign QUEUES only (whatsapp_queue via createQueueJobs/queueMessage) behind a Marketing.manage
//      permission ensure — it never direct-sends WhatsApp/Telegram nor calls any network/LLM SDK.
//  (D) Follow-up wiring: createFollowupTask is NOT part of the Marketing execution surface (absent from
//      MarketingPage); its only handler (followup:create) lives in the Follow-up module and is permission-gated
//      (followup.manage) and click-gated, never auto-fired from Marketing.
//  (E) The Marketing UI carries no direct network / AI / audio surface.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) {
    if (existsSync(resolve(dir, 'package.json'))) return dir;
    dir = dirname(dir);
  }
  throw new Error('repo root (package.json) not found from marketing-execution-safety-guard');
}
const ROOT = repoRoot();
const read = (p: string): string => readFileSync(resolve(ROOT, p), 'utf8');
const exists = (p: string): boolean => existsSync(resolve(ROOT, p));
function stripTsComments(s: string): string {
  const noBlock = s.replace(/\/\*[\s\S]*?\*\//g, ' ');
  return noBlock.split('\n').map((l) => { const i = l.indexOf('//'); return i >= 0 ? l.slice(0, i) : l; }).join('\n');
}

// Returns which react-query/react hook lexically encloses the character at `idx` — whichever of
// 'mutationFn' | 'queryFn' | 'useEffect(' opens closest before it. Used to prove a bridge call sits inside a
// click-gated mutation and not inside a mount-auto-load window.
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

const PAGE = 'app/ui/modules/marketing/MarketingPage.tsx';
const CATALOG_HANDLER = 'app/electron/ipc/handlers/register-catalog.ts';
const ASSISTANT_HANDLER = 'app/electron/ipc/handlers/register-assistant.ts';
const OPERATIONS_HANDLER = 'app/electron/ipc/handlers/register-operations.ts';
const MASTER_SVC = 'app/server/services/master-data.service.ts';
const IPC = 'app/shared/types/ipc.ts';

// Execution mutations that must ONLY ever appear inside a useMutation mutationFn (click-gated).
const STRICT_MUTATION_BRIDGES = [
  'createCampaign',
  'updateCampaignStatus',
  'executeCampaign',
  'activateMarketingCoupon',
  'queueSmartMessage',
  'refreshMarketingCustomerMemory',
];

// Coupon preview generator — persists a preview coupon but is user-selection gated; allowed ONLY inside an
// `enabled`-gated useQuery, never in a bare useEffect/mount window.
const QUERY_PREVIEW_BRIDGES = ['generateMarketingCoupon'];

// Bridges that must NEVER appear inside the Marketing page at all (direct send / cross-module execution).
const FORBIDDEN_IN_PAGE = [
  'sendWhatsApp',
  'sendTelegram',
  'queueWhatsAppMessage',
  'createFollowupTask',
  'marketingIntelligenceRebuild',
  'marketingIntelligenceConvert',
  'marketingIntelligenceAcknowledge',
  'marketingIntelligenceDismiss',
];

// Full execution-string list that must never be auto-fired inside a useEffect/mount window.
const MOUNT_FORBIDDEN = [
  ...STRICT_MUTATION_BRIDGES,
  ...QUERY_PREVIEW_BRIDGES,
  ...FORBIDDEN_IN_PAGE,
];

const pageRaw = read(PAGE);
const page = stripTsComments(pageRaw);

// ---- A. MarketingPage mount safety --------------------------------------------------------------------

test('A0. MarketingPage exists and loads read queries on mount', () => {
  assert.ok(exists(PAGE), 'MarketingPage.tsx missing');
  assert.ok(page.includes('useQuery'), 'MarketingPage must use useQuery for reads');
  assert.ok(page.includes('listCampaigns'), 'expected campaign read query missing');
});

test('A1. every strict execution mutation is enclosed by a useMutation mutationFn (click-gated)', () => {
  for (const bridge of STRICT_MUTATION_BRIDGES) {
    const needle = `window.daman.${bridge}`;
    const hits = everyIndexOf(page, needle);
    assert.ok(hits.length > 0, `expected execution bridge not found in page: ${bridge}`);
    for (const idx of hits) {
      assert.equal(
        nearestEnclosingHook(page, idx),
        'mutationFn',
        `execution bridge ${bridge} must be inside a useMutation mutationFn (found other hook context)`
      );
    }
  }
});

test('A2. coupon preview generator lives only inside an enabled-gated useQuery, never a mount window', () => {
  for (const bridge of QUERY_PREVIEW_BRIDGES) {
    const needle = `window.daman.${bridge}`;
    const hits = everyIndexOf(page, needle);
    assert.ok(hits.length > 0, `expected coupon preview bridge not found: ${bridge}`);
    for (const idx of hits) {
      assert.equal(
        nearestEnclosingHook(page, idx),
        'queryFn',
        `coupon preview ${bridge} must sit inside a useQuery queryFn`
      );
      const before = page.slice(Math.max(0, idx - 260), idx);
      assert.ok(before.includes('enabled'), `coupon preview ${bridge} useQuery must be enabled-gated (user selection)`);
    }
  }
});

test('A3. no useEffect block auto-fires any marketing execution string', () => {
  for (const idx of everyIndexOf(page, 'useEffect(')) {
    const block = page.slice(idx, idx + 700);
    for (const s of MOUNT_FORBIDDEN) {
      assert.ok(!block.includes(s), `useEffect must not reference execution string: ${s}`);
    }
  }
});

test('A4. cross-module / direct-send execution strings never appear in the Marketing page', () => {
  for (const s of FORBIDDEN_IN_PAGE) {
    assert.ok(!page.includes(s), `forbidden execution string present in Marketing page: ${s}`);
  }
});

// ---- B. Permission gating of the Marketing execution surface ------------------------------------------

test('B1. campaign create/update-status/execute handlers are gated by marketing.manage', () => {
  const h = read(CATALOG_HANDLER);
  assert.match(h, /'marketing:create'\s*,\s*withPermission\('marketing\.manage'/, 'marketing:create not marketing.manage-gated');
  assert.match(h, /'marketing:update-status'\s*,\s*withPermission\('marketing\.manage'/, 'marketing:update-status not marketing.manage-gated');
  assert.match(h, /'marketing:execute'\s*,\s*withPermission\('marketing\.manage'/, 'marketing:execute not marketing.manage-gated');
});

test('B2. smart-message queue, customer-memory refresh, and coupon activate are marketing.manage-gated', () => {
  const h = read(CATALOG_HANDLER);
  assert.match(h, /'marketing\.queueSmartMessage'\s*,\s*withPermission\('marketing\.manage'/, 'queueSmartMessage not marketing.manage-gated');
  assert.match(h, /'marketing\.refreshCustomerMemory'\s*,\s*withPermission\('marketing\.manage'/, 'refreshCustomerMemory not marketing.manage-gated');
  assert.match(h, /'marketing\.activateCoupon'\s*,\s*withPermission\('marketing\.manage'/, 'activateCoupon not marketing.manage-gated');
});

test('B3. coupon preview generator is permission-gated (marketing.view)', () => {
  const h = read(CATALOG_HANDLER);
  assert.match(h, /'marketing\.generateCoupon'\s*,\s*withPermission\('marketing\.(view|manage)'/, 'generateCoupon not permission-gated');
});

test('B4. marketingIntelligence rebuild/convert/acknowledge/dismiss are session-gated (withSessionBoundary)', () => {
  const h = read(ASSISTANT_HANDLER);
  for (const channel of [
    'marketingIntelligence.rebuild',
    'marketingIntelligence.convertOpportunityToPlan',
    'marketingIntelligence.convertDecisionToPlan',
    'marketingIntelligence.acknowledgeAlert',
    'marketingIntelligence.dismissRecommendation',
  ]) {
    const re = new RegExp(`'${channel.replace(/\./g, '\\.')}'\\s*,\\s*withSessionBoundary\\(`);
    assert.match(h, re, `${channel} must be gated by withSessionBoundary`);
  }
});

// ---- C. Campaign execution safety (queue-only, no direct send) ----------------------------------------

function executeCampaignBody(): string {
  const svc = read(MASTER_SVC);
  const start = svc.indexOf('async executeCampaign(');
  assert.ok(start >= 0, 'executeCampaign method not found in master-data.service');
  // Body ends at the next top-level `async `/`private ` method declaration (2-space indent).
  const rest = svc.slice(start + 'async executeCampaign('.length);
  const nextMethod = rest.search(/\n {2}(private |async |public |protected )/);
  return rest.slice(0, nextMethod < 0 ? undefined : nextMethod);
}

test('C1. executeCampaign enforces Marketing.manage and queues only (createQueueJobs -> whatsapp queue)', () => {
  const body = executeCampaignBody();
  assert.match(body, /ensure\(input\.actorUserId,\s*'Marketing',\s*'manage'/, 'executeCampaign missing Marketing.manage ensure');
  assert.ok(body.includes('createQueueJobs'), 'executeCampaign must route through createQueueJobs (queue only)');
  const svc = read(MASTER_SVC);
  const cq = svc.indexOf('private createQueueJobs(');
  assert.ok(cq >= 0, 'createQueueJobs not found');
  assert.ok(svc.slice(cq, cq + 1200).includes('queueMessage'), 'createQueueJobs must enqueue via whatsAppService.queueMessage');
});

test('C2. executeCampaign body performs no direct WhatsApp/Telegram send and no network/LLM call', () => {
  const body = executeCampaignBody();
  for (const forbidden of ['sendWhatsApp', 'whatsapp.send', 'telegram.send', 'bot.sendMessage']) {
    assert.ok(!body.includes(forbidden), `executeCampaign must not direct-send: ${forbidden}`);
  }
  assert.doesNotMatch(body, /\bfetch\s*\(|axios|OpenAI|Anthropic|Gemini/i, 'executeCampaign must not call network/LLM');
});

test('C3. master-data.service carries no network/LLM SDK surface', () => {
  const svc = read(MASTER_SVC);
  assert.doesNotMatch(svc, /\bfetch\s*\(|\baxios\b|OpenAI|Anthropic|\bGemini\b|\bollama\b/i, 'no network/LLM SDK in master-data.service');
});

// ---- D. Follow-up wiring resolution (Phase 142 uncertainty) -------------------------------------------

test('D1. createFollowupTask is NOT part of the Marketing execution surface', () => {
  assert.ok(!page.includes('createFollowupTask'), 'createFollowupTask must not appear in MarketingPage');
  assert.ok(!page.includes('followup:create'), 'followup:create must not appear in MarketingPage');
});

test('D2. the only followup:create handler is permission-gated (followup.manage), not auto-fired', () => {
  const ops = read(OPERATIONS_HANDLER);
  assert.match(ops, /'followup:create'\s*,\s*withPermission\('followup\.manage'/, 'followup:create not followup.manage-gated');
  // createFollowupTask exists in the shared contract as a QueryResult bridge (declaration only, no auto-fire).
  const ipc = read(IPC);
  assert.ok(ipc.includes('createFollowupTask'), 'createFollowupTask contract declaration expected in ipc.ts');
});

// ---- E. No direct network / AI / audio in Marketing UI ------------------------------------------------

test('E1. Marketing page has no direct network / AI surface', () => {
  assert.doesNotMatch(page, /\bfetch\s*\(|\baxios\b|openai|anthropic|gemini|ollama/i, 'no network/LLM in Marketing page');
});

test('E2. Marketing page has no audio / STT surface', () => {
  for (const api of ['getUserMedia', 'SpeechRecognition', 'MediaRecorder', 'AudioContext', 'speechSynthesis.speak', 'new Audio(']) {
    assert.ok(!page.includes(api), `forbidden audio/STT API in Marketing page: ${api}`);
  }
});

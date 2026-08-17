import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Natural Conversation guard: the conversational layer adds MEMORY, not authority.
//
// It may read DAMAN through the already-wired read bridges and it may reword the result. It may not
// mutate, execute, send, persist, poll, listen, or expose reasoning — and only ONE file in the layer is
// allowed to touch the bridge at all. Source-content checks only.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) {
    if (existsSync(resolve(dir, 'package.json'))) return dir;
    dir = dirname(dir);
  }
  throw new Error('repo root (package.json) not found from copilot-natural-conversation-safety guard');
}
const ROOT = repoRoot();
const BASE = 'app/ui/modules/copilot/conversation';
const read = (p: string): string => readFileSync(resolve(ROOT, p), 'utf8');
function stripTsComments(s: string): string {
  const noBlock = s.replace(/\/\*[\s\S]*?\*\//g, ' ');
  return noBlock.split('\n').map((l) => { const i = l.indexOf('//'); return i >= 0 ? l.slice(0, i) : l; }).join('\n');
}

/** The ONLY file permitted to reach the DAMAN bridge. */
const BRIDGE_FILE = 'damanFactSource.ts';

const files = readdirSync(resolve(ROOT, BASE)).filter((f) => f.endsWith('.ts') || f.endsWith('.tsx'));
const codeByFile = new Map(files.map((f) => [f, stripTsComments(read(`${BASE}/${f}`))]));
const allCode = [...codeByFile.values()].join('\n');
const nonBridgeCode = files.filter((f) => f !== BRIDGE_FILE).map((f) => codeByFile.get(f) ?? '').join('\n');
const bridgeCode = codeByFile.get(BRIDGE_FILE) ?? '';

test('the conversation layer exists with its expected parts', () => {
  for (const f of [
    'conversationTypes.ts', 'conversationEngine.ts', 'followUpResolver.ts', 'referenceResolver.ts',
    'timeExpressions.ts', 'clarification.ts', 'responseComposer.ts', 'businessFacts.ts',
    'conversationProvider.ts', 'conversationAudit.ts', 'damanFactSource.ts', 'metricCatalog.ts',
    'useCopilotConversation.ts', 'CopilotConversationPanel.tsx', 'index.ts',
  ]) {
    assert.ok(codeByFile.has(f), `missing conversation file: ${f}`);
  }
});

test('only the fact source touches the DAMAN bridge, and only for reads', () => {
  assert.doesNotMatch(nonBridgeCode, /window\.daman|ipcRenderer|ipcMain|contextBridge|exposeInMainWorld/i, 'only damanFactSource may reach the bridge');
  // the allowlist of read methods the fact source may call
  const called = [...bridgeCode.matchAll(/call<[^>]*>\('([A-Za-z]+)'/g)].map((m) => m[1]);
  const ALLOWED_READS = new Set(['getReportsOverview', 'listProducts', 'listCustomers', 'listRepairs']);
  assert.ok(called.length > 0, 'the fact source must actually read DAMAN');
  for (const method of called) {
    assert.ok(ALLOWED_READS.has(method), `fact source called a non-allowlisted bridge method: ${method}`);
  }
});

test('no mutation, execution, send or import channel anywhere in the layer', () => {
  assert.doesNotMatch(allCode, /createSale|sales:create|checkout|createProduct|updateProduct|updateCustomer|customer:update/i);
  assert.doesNotMatch(allCode, /queueMessage|processQueue|sendQueueItemNow|sendMessage|sendMessageWithAttachment|sendWhatsApp|whatsapp:(queue|send)/i);
  assert.doesNotMatch(allCode, /followup:create|createFollowupTask/i);
  assert.doesNotMatch(allCode, /addCustomerPayment|createPayment|payment:create|cashboxService|cashbox:create|ledgerService|adjustLoyalty/i);
  assert.doesNotMatch(allCode, /importProductsFromFiles|analyzeProductsImportFromFiles|addProductMedia|pickProductMedia/i);
  assert.doesNotMatch(allCode, /INSERT INTO|UPDATE\s+\w+\s+SET|DELETE FROM/i, 'no SQL');
});

test('no audio / STT / TTS APIs — voice stays in the voice runtime', () => {
  for (const api of ['SpeechRecognition', 'webkitSpeechRecognition', 'getUserMedia', 'MediaRecorder', 'speechSynthesis', 'AudioContext', 'new Audio(']) {
    assert.equal(allCode.includes(api), false, `forbidden audio/STT API present: ${api}`);
  }
});

test('no background polling, autonomous loops, wake word or always-listening', () => {
  for (const api of ['setInterval', 'requestAnimationFrame', 'useEffect']) {
    assert.equal(allCode.includes(api), false, `forbidden autonomous mechanism present: ${api}`);
  }
  assert.doesNotMatch(allCode, /wake\s*word|alwaysListening|always_listening|hotword/i);
});

test('no uncontrolled permanent memory', () => {
  assert.doesNotMatch(allCode, /localStorage|sessionStorage|indexedDB/i, 'conversation memory must stay in-session');
});

test('no backend / electron / shared coupling', () => {
  assert.doesNotMatch(allCode, /from '[^']*app\/server|from '[^']*app\/electron|@shared\//, 'no backend/shared import');
});

test('conversation memory is bounded', () => {
  const types = codeByFile.get('conversationTypes.ts') ?? '';
  assert.match(types, /maxMessages:\s*\d+/, 'message history must have a ceiling');
  assert.match(types, /maxProviderTurns:\s*\d+/, 'provider context must have a ceiling');
  assert.match(types, /maxRecentReferences:\s*\d+/, 'remembered references must have a ceiling');
  assert.match(types, /\.slice\(-COPILOT_CONVERSATION_LIMITS\.maxMessages\)/, 'history must actually be trimmed');
});

test('a write request can never be authorized by conversation, at the type level', () => {
  const types = codeByFile.get('conversationTypes.ts') ?? '';
  assert.match(types, /authorizedByConversation:\s*false/, 'the flag must be pinned to the literal false');
  assert.match(types, /requiresApproval:\s*true/);
  assert.match(types, /requiresPermission:\s*true/);
  const sensitive = codeByFile.get('sensitiveActions.ts') ?? '';
  assert.match(sensitive, /authorizedByConversation:\s*false/, 'every built write request is unauthorized');
  assert.equal(/authorizedByConversation:\s*true/.test(allCode), false, 'nothing may set it to true');
});

test('the provider is an abstraction, not a hard-wired engine', () => {
  const provider = codeByFile.get('conversationProvider.ts') ?? '';
  assert.match(provider, /export interface CopilotConversationProviderPort/);
  assert.match(provider, /isAvailable\(\)/);
  assert.match(provider, /supportsStreaming\(\)/);
  assert.doesNotMatch(allCode, /ollama|openai|anthropic|gemini|11434/i, 'no engine may be hard-wired into the conversation layer');
  assert.doesNotMatch(allCode, /\bfetch\s*\(|axios|XMLHttpRequest|WebSocket/, 'the conversation layer performs no network I/O of its own');
});

test('the code-owned system prompt forbids invented values and hidden reasoning', () => {
  const provider = codeByFile.get('conversationProvider.ts') ?? '';
  assert.match(provider, /COPILOT_CONVERSATION_SYSTEM_PROMPT/);
  assert.ok(provider.includes('ممنوع'), 'the prompt must forbid inventing values');
  assert.ok(provider.includes('لا تشرح طريقة تفكيرك'), 'the prompt must forbid exposing reasoning');
});

test('provider output is always sanitized before it can be shown', () => {
  const provider = codeByFile.get('conversationProvider.ts') ?? '';
  assert.match(provider, /sanitizeProviderText\(/, 'the provider path must sanitize');
  const hook = codeByFile.get('useCopilotConversation.ts') ?? '';
  assert.match(hook, /sanitizeProviderText\(/, 'streamed chunks must be sanitized too');
  const facts = codeByFile.get('businessFacts.ts') ?? '';
  assert.match(facts, /<think>/, 'reasoning blocks must be stripped');
  assert.match(facts, /invented_number/, 'an untraceable number must be a rejection reason');
});

test('the audit records identifiers only — no prose, no reasoning, no secrets', () => {
  const audit = codeByFile.get('conversationAudit.ts') ?? '';
  assert.match(audit, /authorizedByConversation:\s*false/);
  for (const forbidden of ['userText', 'promptText', 'reasoning', 'chainOfThought', 'password', 'apiKey', 'token:']) {
    assert.equal(audit.includes(forbidden), false, `audit must not carry ${forbidden}`);
  }
});

test('the layer is a single conversational brain shared with voice', () => {
  const shell = read('app/ui/modules/copilot/CopilotExperienceShell.tsx');
  assert.match(shell, /useCopilotConversation\(/, 'the drawer must own one conversation');
  assert.match(shell, /conversation\.submit\(text, inputMode\)/, 'one submit path');
  const submits = [...shell.matchAll(/useCopilotConversation\(/g)].length;
  assert.equal(submits, 1, 'exactly one conversation controller — no second brain');
});

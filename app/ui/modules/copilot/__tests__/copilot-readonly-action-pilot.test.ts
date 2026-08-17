import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildCopilotReadOnlyActionPilot, COPILOT_READONLY_SUPPORTED_INTENTS, COPILOT_READONLY_BLOCKED_INTENTS } from '../copilotReadOnlyActionPilot';
import { buildCopilotIntentDraft } from '../copilotIntentStub';

// Phase 117N guard: read-only action pilot. Supports ONLY inventory_analysis + product_profit_check, as a
// LOCAL preview. Everything else is blocked. No mutation, no backend, no execution, no second classifier.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) {
    if (existsSync(resolve(dir, 'package.json'))) return dir;
    dir = dirname(dir);
  }
  throw new Error('repo root (package.json) not found from copilot-readonly-action-pilot guard');
}
const ROOT = repoRoot();
const BASE = 'app/ui/modules/copilot';
const read = (p: string): string => readFileSync(resolve(ROOT, p), 'utf8');
function stripTsComments(s: string): string {
  const noBlock = s.replace(/\/\*[\s\S]*?\*\//g, ' ');
  return noBlock.split('\n').map((l) => { const i = l.indexOf('//'); return i >= 0 ? l.slice(0, i) : l; }).join('\n');
}
const pilotSrc = read(`${BASE}/copilotReadOnlyActionPilot.ts`);
const previewCard = read(`${BASE}/CopilotReadOnlyActionPreviewCard.tsx`);
const resultCard = read(`${BASE}/CopilotReadOnlyActionResultCard.tsx`);
const FILES = ['copilotReadOnlyActionPilot.ts', 'CopilotReadOnlyActionPreviewCard.tsx', 'CopilotReadOnlyActionResultCard.tsx', 'CopilotIntentPreviewCard.tsx'];
const allCode = FILES.map((f) => stripTsComments(read(`${BASE}/${f}`))).join('\n');

const pilotFor = (text: string) => buildCopilotReadOnlyActionPilot(buildCopilotIntentDraft(text, 'i'), 'p');

test('pilot helper + preview + result cards exist', () => {
  assert.match(pilotSrc, /export function buildCopilotReadOnlyActionPilot\(/);
  assert.match(pilotSrc, /export interface CopilotReadOnlyActionPilot\b/);
  assert.match(previewCard, /export function CopilotReadOnlyActionPreviewCard\(/);
  assert.match(resultCard, /export function CopilotReadOnlyActionResultCard\(/);
});

test('supported intents are exactly the two read-only ones; blocked list covers the rest', () => {
  assert.deepEqual([...COPILOT_READONLY_SUPPORTED_INTENTS].sort(), ['inventory_analysis', 'product_profit_check']);
  for (const i of ['product_import', 'image_attach', 'pos_sale_draft', 'whatsapp_draft', 'customer_followup', 'purchase_order_draft', 'unknown']) {
    assert.ok(COPILOT_READONLY_BLOCKED_INTENTS.includes(i as never), `blocked list must include: ${i}`);
  }
});

test('read-only intents produce a local preview; others are blocked', () => {
  const inv = pilotFor('إيه الأصناف تحت حد الطلب');
  assert.equal(inv.sourceIntent, 'inventory_analysis');
  assert.equal(inv.supported, true);
  assert.equal(inv.status, 'preview_available');
  assert.ok(inv.resultPreview && inv.resultPreview.confidence === 'medium');
  const profit = pilotFor('ربح المنتج ده كام');
  assert.equal(profit.sourceIntent, 'product_profit_check');
  assert.equal(profit.status, 'preview_available');
  const wa = pilotFor('ابعتله واتساب');
  assert.equal(wa.supported, false);
  assert.equal(wa.status, 'blocked');
  const sale = pilotFor('جهز بيع للعميل احمد');
  assert.equal(sale.supported, false);
  assert.equal(sale.status, 'blocked');
});

test('pilot consumes an existing intentDraft (no second classifier)', () => {
  assert.match(pilotSrc, /buildCopilotReadOnlyActionPilot\(intentDraft:/, 'pilot must take an intentDraft input');
  assert.doesNotMatch(pilotSrc, /classifyCopilotIntent\(/, 'pilot must not classify (no duplication)');
  assert.doesNotMatch(pilotSrc, /buildCopilotIntentDraft\(/, 'pilot must not build a fresh intent draft');
});

test('required Arabic labels present', () => {
  for (const s of ['معاينة قراءة فقط', 'عرض المعاينة', 'لا يوجد تعديل على البيانات', 'هذا الأمر يحتاج مرحلة تنفيذ منفصلة', 'لا يوجد تنفيذ في هذه المرحلة', 'مدعوم كقراءة فقط', 'غير مدعوم للتنفيذ الآن']) {
    assert.ok(previewCard.includes(s), `preview label missing: ${s}`);
  }
  assert.ok(resultCard.includes('نتيجة المعاينة'), 'result header missing');
  assert.ok(resultCard.includes('لا يوجد تعديل على البيانات'), 'result safety missing');
});

test('NO mic / STT / TTS / audio / backend / execution calls', () => {
  for (const api of ['navigator.mediaDevices', 'getUserMedia', 'SpeechRecognition', 'webkitSpeechRecognition', 'MediaRecorder', 'AudioContext', 'speechSynthesis.speak', 'new Audio(']) {
    assert.equal(allCode.includes(api), false, `forbidden audio/mic API present: ${api}`);
  }
  assert.doesNotMatch(allCode, /window\.daman|ipcRenderer|from '[^']*app\/server|from '[^']*app\/electron|@shared\//);
  assert.doesNotMatch(allCode, /\bfetch\s*\(|axios|openai|anthropic|gemini|ollama/i);
  assert.doesNotMatch(allCode, /assistant\.transcribeLocalAudio|createLocalSttEngine|local-stt-engine/);
  // No executable business/mutation calls (intent NAME strings are allowed; call patterns are not).
  assert.doesNotMatch(allCode, /createSale\(|checkout\(|queueMessage\(|sendMessage\(|createFollowupTask\(|addCustomerPayment\(|adjustLoyalty\(|importProductsFromSession\(|executeProductImageAttachSession\(|addProductMedia\(/);
  assert.doesNotMatch(allCode, /useEffect|setInterval|setTimeout/);
});

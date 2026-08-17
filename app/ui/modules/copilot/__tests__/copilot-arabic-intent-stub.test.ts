import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeArabicInput, classifyCopilotIntent, buildCopilotIntentDraft } from '../copilotIntentStub';

// Phase 117D guard: the Arabic intent layer is a pure LOCAL stub — deterministic classification + a local
// draft card. No AI, no LLM, no STT, no bridge, no execution. Functional + source-content checks.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) {
    if (existsSync(resolve(dir, 'package.json'))) return dir;
    dir = dirname(dir);
  }
  throw new Error('repo root (package.json) not found from copilot-arabic-intent-stub guard');
}
const ROOT = repoRoot();
const BASE = 'app/ui/modules/copilot';
const read = (p: string): string => readFileSync(resolve(ROOT, p), 'utf8');
function stripTsComments(s: string): string {
  const noBlock = s.replace(/\/\*[\s\S]*?\*\//g, ' ');
  return noBlock.split('\n').map((l) => { const i = l.indexOf('//'); return i >= 0 ? l.slice(0, i) : l; }).join('\n');
}
const stub = read(`${BASE}/copilotIntentStub.ts`);
const previewCard = read(`${BASE}/CopilotIntentPreviewCard.tsx`);
const stubCode = stripTsComments(stub);

test('functions exist and all intent types are defined', () => {
  assert.equal(typeof normalizeArabicInput, 'function');
  assert.equal(typeof classifyCopilotIntent, 'function');
  assert.equal(typeof buildCopilotIntentDraft, 'function');
  for (const t of ['product_import', 'image_attach', 'inventory_analysis', 'pos_sale_draft', 'whatsapp_draft', 'customer_followup', 'purchase_order_draft', 'product_profit_check', 'unknown']) {
    assert.ok(stub.includes(`'${t}'`), `intent type missing: ${t}`);
  }
});

test('Arabic normalization', () => {
  assert.equal(normalizeArabicInput('أحمد'), 'احمد');
  assert.equal(normalizeArabicInput('إإآ'), 'ااا');
  assert.equal(normalizeArabicInput('على'), 'علي');
  assert.equal(normalizeArabicInput('مَخْزُون'), 'مخزون');
  assert.equal(normalizeArabicInput('  Hello   World  '), 'hello world');
});

test('sample phrases classify correctly', () => {
  assert.equal(classifyCopilotIntent('استورد ملف المنتجات'), 'product_import');
  assert.equal(classifyCopilotIntent('اربط صور المنتجات'), 'image_attach');
  assert.equal(classifyCopilotIntent('إيه الأصناف تحت حد الطلب'), 'inventory_analysis');
  assert.equal(classifyCopilotIntent('جهز بيع للعميل أحمد'), 'pos_sale_draft');
  assert.equal(classifyCopilotIntent('ابعتله واتساب'), 'whatsapp_draft');
  assert.equal(classifyCopilotIntent('اعمل متابعة للعميل'), 'customer_followup');
  assert.equal(classifyCopilotIntent('جهز طلب شراء'), 'purchase_order_draft');
  assert.equal(classifyCopilotIntent('ربح المنتج ده كام'), 'product_profit_check');
  assert.equal(classifyCopilotIntent('ازيك عامل ايه النهارده'), 'unknown');
});

test('draft safety mapping (read-only vs needs-approval vs blocked)', () => {
  const inv = buildCopilotIntentDraft('إيه الأصناف تحت حد الطلب', 'a');
  assert.equal(inv.needsApproval, false);
  assert.equal(inv.status, 'preview_ready');
  const imp = buildCopilotIntentDraft('استورد ملف المنتجات', 'b');
  assert.equal(imp.needsApproval, true);
  assert.equal(imp.status, 'needs_approval');
  const profit = buildCopilotIntentDraft('ربح المنتج ده كام', 'c');
  assert.equal(profit.needsApproval, false);
  const unknown = buildCopilotIntentDraft('ازيك', 'd');
  assert.equal(unknown.status, 'blocked');
});

test('intent preview card shows the no-execution safety line (Phase 120 compact card)', () => {
  // Phase 120 density polish: the intent card is compact (title + status badge + read-only action preview).
  // The safety guarantee it must still communicate here is the no-execution line; the fuller local-draft / no-AI
  // copy lives in the shell/experience layer. copilot-final-drawer-usability guards the card stays compact.
  assert.ok(previewCard.includes('لا يوجد تنفيذ في هذه المرحلة'), 'no-execution safety line missing');
});

test('stub is pure: no bridge/backend/fetch/LLM/mic/exec', () => {
  assert.doesNotMatch(stubCode, /window\.daman|ipcRenderer|from '[^']*app\/server|from '[^']*app\/electron|@shared\//);
  assert.doesNotMatch(stubCode, /\bfetch\s*\(|axios|openai|anthropic|gemini|ollama/i);
  assert.doesNotMatch(stubCode, /getUserMedia|SpeechRecognition|webkitSpeechRecognition|MediaRecorder/);
  assert.doesNotMatch(stubCode, /importProductsFromSession|executeProductImageAttachSession|pickProductMedia|addProductMedia|createSale|checkout|queueMessage|sendMessage/i);
  assert.doesNotMatch(stubCode, /useEffect/);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// MKI-16B UI guard: the extraction-review mode + local AI panel. Click-gated bridges only, degraded mode with the
// canonical Arabic message, model selection ONLY from the local allow-listed models (no free model/base-URL/prompt
// inputs), claims viewer filters, evidence highlight from STORED offsets (no fake highlight for undecided
// evidence), and a hard absence of approve/publish surfaces.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) { if (existsSync(resolve(dir, 'package.json'))) return dir; dir = dirname(dir); }
  throw new Error('repo root not found');
}
const ROOT = repoRoot();
const read = (p: string) => readFileSync(resolve(ROOT, p), 'utf8');
const review = read('app/ui/modules/mobile-knowledge/cockpit/ExtractionReviewWorkspace.tsx');
const aiPanel = read('app/ui/modules/mobile-knowledge/cockpit/LocalAiPanel.tsx');
const shell = read('app/ui/modules/mobile-knowledge/cockpit/MobileKnowledgeCockpitShell.tsx');
const registry = read('app/ui/modules/mobile-knowledge/cockpit/TrustedSourceRegistry.tsx');
const all = review + aiPanel;
function everyIndexOf(s: string, needle: string): number[] { const out: number[] = []; let i = s.indexOf(needle); while (i >= 0) { out.push(i); i = s.indexOf(needle, i + 1); } return out; }

test('A. bridges: only the six MKI-16B channels (+getRawDocument for evidence), click-gated in mutations, no effects', () => {
  const ALLOWED = new Set([
    'mobileKnowledgeGetOllamaExtractionHealth', 'mobileKnowledgeListOllamaExtractionModels',
    'mobileKnowledgeListDocumentClaims', 'mobileKnowledgeGetExtractionSummary',
    'mobileKnowledgeStartDocumentExtraction', 'mobileKnowledgeCancelDocumentExtraction',
    'mobileKnowledgeGetRawDocument',
  ]);
  for (const src of [review, aiPanel]) {
    for (const c of src.match(/daman\(\)\.([a-zA-Z]+)/g) ?? []) assert.ok(ALLOWED.has(c.replace('daman().', '')), `unexpected bridge: ${c}`);
    for (const idx of everyIndexOf(src, 'daman().')) {
      const before = src.lastIndexOf('mutationFn', idx);
      const eff = src.lastIndexOf('useEffect(', idx);
      assert.ok(before >= 0 && before > eff, 'bridge call must be inside a mutationFn');
    }
    assert.ok(!src.includes('useEffect('), 'zero effects — nothing auto-runs');
  }
});

test('B. degraded mode: canonical Arabic message; extraction disabled without Ollama or without a model', () => {
  const MSG = 'محرك الذكاء المحلي غير متاح. يمكنك متابعة الالتقاط والمراجعة اليدوية.';
  assert.ok(aiPanel.includes(`'${MSG}'`) || aiPanel.includes(MSG), 'canonical message in the AI panel');
  assert.ok(review.includes('DEGRADED_MESSAGE_AR'), 'review mode shows the same canonical message');
  assert.ok(review.includes("aiHealth?.status === 'online'") && review.includes('!!selectedModel'), 'canExtract requires online + model');
  assert.ok(review.includes('disabled={!canExtract}'), 'extraction button disabled in degraded mode');
});

test('C. model policy UI: list comes from the local health call; NO free model input, NO base-URL input, NO prompt input', () => {
  assert.ok(aiPanel.includes('health.models.map'), 'models rendered from the local list only');
  assert.ok(!/<input[^>]*model/i.test(aiPanel), 'no free-text model input');
  assert.ok(!/baseUrl\s*[:=][^)]*input|<input[^>]*url/i.test(aiPanel + review), 'no base-URL input');
  assert.ok(!/prompt/i.test(aiPanel.match(/<input[\s\S]*?>/g)?.join('') ?? ''), 'no prompt input');
  assert.ok(!review.includes('<textarea'), 'review mode has no free prompt textarea');
  assert.ok(aiPanel.includes('baseUrlHost'), 'only the masked host is displayed');
});

test('D. claims viewer: the five required filters; Arabic field names; NO approve/publish surface', () => {
  for (const f of ['بانتظار المراجعة', 'مرفوض تقنيًا', 'دليل حرفي', 'دليل مُوحَّد', 'غير مُعيَّن']) assert.ok(review.includes(f), `filter present: ${f}`);
  assert.ok(review.includes('data-section="claims-filters"'), 'filters section present');
  assert.ok(review.includes("FIELD_AR"), 'Arabic field labels');
  // no approve/publish ACTION: no mutation and no button ever carries an approve/publish verb (explanatory
  // wording about the future 16C phase is fine — actions are what matter)
  assert.ok(!/approveMutation|publishMutation|approveClaim|publishFact/.test(review), 'no approve/publish mutation');
  for (const btn of review.match(/<button[\s\S]*?<\/button>/g) ?? []) {
    assert.ok(!/(^|[^ل])اعتماد|نشر الحقائق|approve|publish/i.test(btn), `no approve/publish button: ${btn.slice(0, 60)}`);
  }
  assert.ok(review.includes('جاهز لمرحلة المراجعة البشرية — لا توجد كتابة حقائق في هذه المرحلة'), 'human-review-ready closing state');
});

test('E. evidence viewer: highlight strictly from STORED offsets; undecided evidence gets NO fake highlight', () => {
  assert.ok(review.includes('claim.startOffset') && review.includes('claim.endOffset') && review.includes('<mark'), 'highlight built from stored offsets');
  assert.ok(!review.includes('indexOf(claim.evidenceQuote'), 'no UI text-search fallback for the highlight');
  assert.ok(review.includes('لا يُعرض تظليل زائف'), 'not_found/ambiguous show an explicit no-highlight state');
  assert.ok(review.includes('data-section="evidence-highlight"'), 'evidence section present');
});

test('F. five review steps exist; one step mounted at a time; entry points wired (shell mode switch + document card)', () => {
  for (const s of ['المستند', 'تشغيل الاستخراج', 'الادعاءات', 'الأدلة', 'ملخص المراجعة']) assert.ok(review.includes(`'${s}'`) || review.includes(`"${s}"`) || review.includes(s), `step present: ${s}`);
  for (let n = 1; n <= 5; n += 1) assert.ok(review.includes(`{step === ${n} ?`), `step ${n} conditional`);
  assert.ok(shell.includes('data-section="processing-mode-switch"') && shell.includes('<ExtractionReviewWorkspace'), 'mode switch inside the processing space');
  assert.ok(shell.includes('data-section="ai-indicator"'), 'Ollama indicator in the command bar');
  assert.ok(registry.includes('data-section="doc-extract-open"') && registry.includes('استخراج المواصفات'), 'document card opens the review mode');
});

// ---- MKI-16B-R1: failed-state recovery panel ----
test('H. failed state shows a dedicated recovery panel — never the normal extract button beside a failure', () => {
  assert.ok(review.includes('data-section="failed-recovery-panel"'), 'recovery panel exists');
  assert.ok(review.includes('فشل الاستخراج السابق'), 'Arabic failure heading');
  assert.ok(review.includes('هل يمكن إعادة المحاولة؟'), 'retryability question');
  assert.ok(review.includes('إعادة محاولة الاستخراج'), 'retry button label');
  assert.ok(review.includes('data-section="retry-blocked-reason"'), 'non-retryable shows the blocked reason');
  assert.ok(review.includes("claims?.state.jobStatus === 'failed' ?"), 'panel vs normal button are mutually exclusive branches');
  assert.ok(review.includes('FAILURE_AR'), 'Arabic wording per STRUCTURED category (no free-text parsing)');
  assert.ok(review.includes('آخر محاولة') && review.includes('الموديل الحالي'), 'last attempt time + current model shown');
});

test('I. retry success flows into the claims step automatically (same navigation as a normal success)', () => {
  assert.ok(review.includes("if (r.status === 'extracted' || r.status === 'already_extracted') setStep(3)"), 'auto-navigate to claims after success');
  assert.ok(review.includes('loadClaims.mutate()'), 'claims refreshed');
});

// ---- MKI-16B-R3: idempotent success + server-side state reconciliation ----
test('J. idempotent success behaves EXACTLY like a fresh success: claims step, state refresh, panel hidden by refreshed status', () => {
  // already_extracted takes the same success branch: ok tone + navigate to claims
  assert.ok(review.includes("r.status === 'extracted' || r.status === 'already_extracted' ? 'ok'"), 'already_extracted rendered as success');
  assert.ok(review.includes("if (r.status === 'extracted' || r.status === 'already_extracted') setStep(3)"), 'already_extracted navigates to claims');
  // the state ALWAYS refreshes right after the run — the recovery panel reads jobStatus from the server, so a
  // reconciled job (failed -> extracted) hides the panel with zero client-side guessing
  const onSuccess = review.slice(review.indexOf('const startExtraction'), review.indexOf('const cancelExtraction'));
  assert.ok(onSuccess.includes('loadClaims.mutate()'), 'claims/state refreshed after every run result');
  assert.ok(review.includes("claims?.state.jobStatus === 'failed' ?"), 'panel visibility driven ONLY by the refreshed server status');
  // the idempotent message from the server is what gets displayed (no client-side rewriting)
  assert.ok(onSuccess.includes('text: r.message'), 'server message displayed verbatim');
  assert.ok(review.includes('idempotent'), 'idempotent wording present for the operator');
});

test('G. no network / persistence / crash surface from the renderer', () => {
  assert.doesNotMatch(all, /\bfetch\s*\(|axios|XMLHttpRequest|WebSocket/i, 'no renderer network');
  for (const bad of ['localStorage', 'sessionStorage', 'createObjectURL', 'writeFile']) assert.ok(!all.includes(bad), `no persistence: ${bad}`);
  assert.doesNotMatch(all, /<img\b/i);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// MKI-16P UI guard: the source & evidence intake readiness panel is READ-ONLY preview with no create/import/publish
// action. Source-text only. Proves it renders the summary + source/document/request/risk tabs + the PREVIEW-ONLY
// banner, calls only read-only readiness bridges (inside mutationFn, never useEffect), exposes NO Register Source /
// Import / Upload / Attach / Extract / Create Claim / Approve / Publish / Promote Tier / Generate control, RTL.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) { if (existsSync(resolve(dir, 'package.json'))) return dir; dir = dirname(dir); }
  throw new Error('repo root not found');
}
const ROOT = repoRoot();
const read = (p: string): string => readFileSync(resolve(ROOT, p), 'utf8');
function stripComments(s: string): string {
  const noBlock = s.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\{\/\*[\s\S]*?\*\/\}/g, ' ');
  return noBlock.split('\n').map((l) => { const i = l.indexOf('//'); return i >= 0 ? l.slice(0, i) : l; }).join('\n');
}
const PANEL = 'app/ui/modules/mobile-knowledge/cockpit/EvidenceIntakeReadinessPanel.tsx';
const src = read(PANEL);
const code = stripComments(src);
const ALLOWED = new Set([
  'mobileKnowledgeListTrustedSourceCandidates', 'mobileKnowledgeListEvidenceDocumentCandidates', 'mobileKnowledgeMatchDocumentsToEvidenceRequests',
  'mobileKnowledgeGetEvidenceIntakeReadiness', 'mobileKnowledgeGetEvidenceIntakeRiskSummary',
]);

test('A. panel exists and is mounted in Device 360', () => {
  assert.ok(existsSync(resolve(ROOT, PANEL)), 'panel exists');
  const d360 = read('app/ui/modules/mobile-knowledge/cockpit/DeviceKnowledge360Panel.tsx');
  assert.ok(d360.includes('EvidenceIntakeReadinessPanel') && d360.includes('data-section="device360-evidence-intake"'), 'mounted');
});

test('B. the PREVIEW-ONLY banner with all three clauses is present', () => {
  for (const c of ['SOURCE', 'EVIDENCE INTAKE PREVIEW ONLY', 'NO SOURCE OR DOCUMENT WILL BE CREATED', 'NO CLAIM OR FACT WILL BE PUBLISHED']) assert.ok(src.includes(c), `banner clause: ${c}`);
});

test('C. required intake sections render', () => {
  for (const s of ['evidence-intake-summary', 'evidence-intake-tabs', 'evidence-intake-sources', 'evidence-intake-documents', 'evidence-intake-requests', 'evidence-intake-risks']) {
    assert.ok(src.includes(`data-section="${s}"`), `section: ${s}`);
  }
});

test('D. NO create / import / publish / business action control anywhere', () => {
  for (const bad of ['Register Source', 'Import', 'Upload', 'Attach', 'Extract', 'Create Claim', 'Approve', 'Publish', 'Promote Tier', 'Generate Embedding', 'createProduct(', 'updateProduct(', 'adjustStock', 'updatePrice']) {
    assert.ok(!code.includes(bad), `must not reference: ${bad}`);
  }
  for (const bad of ['تسجيل مصدر', 'استيراد', 'رفع', 'إرفاق', 'استخراج', 'إنشاء ادعاء', 'اعتماد', 'نشر', 'ترقية']) assert.ok(!code.includes(`>${bad}<`), `no action button: ${bad}`);
});

test('E. only read-only readiness bridges are used, inside a mutationFn (never useEffect)', () => {
  const calls = [...code.matchAll(/daman\(\)\.([a-zA-Z0-9]+)/g)].map((m) => m[1]);
  for (const c of calls) assert.ok(ALLOWED.has(c), `unexpected bridge: ${c}`);
  for (const idx of [...code.matchAll(/daman\(\)\./g)].map((m) => m.index ?? 0)) {
    const before = code.lastIndexOf('mutationFn', idx); const eff = code.lastIndexOf('useEffect(', idx);
    assert.ok(before >= 0 && before > eff, 'bridge call inside a mutationFn');
  }
  assert.doesNotMatch(code, /\bfetch\s*\(|\baxios\b|XMLHttpRequest|WebSocket/i, 'no network');
});

test('F. RTL + empty/loading/error states', () => {
  assert.ok(src.includes('لم تُفحص الجاهزية'), 'empty state');
  assert.ok(src.includes('isPending'), 'loading state');
  assert.ok(src.includes('error ?') || src.includes('{error'), 'error state');
});

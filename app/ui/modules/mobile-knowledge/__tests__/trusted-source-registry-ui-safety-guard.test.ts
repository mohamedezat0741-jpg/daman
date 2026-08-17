import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// MKI-16A guard: the Trusted Source Registry UI — click-gated bridges only, NO delete surface (deactivate only),
// local-file capture via FileReader only (no network/upload), purge is evaluate + mark only, hosted in the
// partners space, and the platform audit trail is browsable in the observatory.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) { if (existsSync(resolve(dir, 'package.json'))) return dir; dir = dirname(dir); }
  throw new Error('repo root not found');
}
const ROOT = repoRoot();
const read = (p: string) => readFileSync(resolve(ROOT, p), 'utf8');
const REG = 'app/ui/modules/mobile-knowledge/cockpit/TrustedSourceRegistry.tsx';
const reg = read(REG);
const partners = read('app/ui/modules/mobile-knowledge/cockpit/SupplierPartnersSpace.tsx');
const queue = read('app/ui/modules/mobile-knowledge/cockpit/MobileKnowledgeWorkQueue.tsx');
const observatory = read('app/ui/modules/mobile-knowledge/cockpit/MobileKnowledgeQualityObservatory.tsx');
function everyIndexOf(s: string, needle: string): number[] { const out: number[] = []; let i = s.indexOf(needle); while (i >= 0) { out.push(i); i = s.indexOf(needle, i + 1); } return out; }

test('A. the registry calls ONLY the MKI-16A bridges, all inside mutationFn, never in useEffect', () => {
  const ALLOWED = new Set([
    'mobileKnowledgeListTrustedSources', 'mobileKnowledgeCreateTrustedSource', 'mobileKnowledgeSetTrustedSourceActive',
    'mobileKnowledgeListAcquisitionJobs', 'mobileKnowledgeCreateAcquisitionJob', 'mobileKnowledgeCaptureAcquisitionDocument',
    'mobileKnowledgeGetAcquisitionJob', 'mobileKnowledgeEvaluateDocumentPurge', 'mobileKnowledgeMarkDocumentPurgeable',
  ]);
  for (const c of reg.match(/daman\(\)\.([a-zA-Z]+)/g) ?? []) assert.ok(ALLOWED.has(c.replace('daman().', '')), `unexpected bridge: ${c}`);
  for (const idx of everyIndexOf(reg, 'daman().')) {
    const before = reg.lastIndexOf('mutationFn', idx);
    const eff = reg.lastIndexOf('useEffect(', idx);
    assert.ok(before >= 0 && before > eff, 'bridge call must be inside a mutationFn');
  }
  assert.ok(!reg.includes('useEffect('), 'registry runs zero effects');
});

test('B. NO delete surface: deactivate wording only; no delete bridge exists', () => {
  // no delete-style bridge or action anywhere; the only "حذف" occurrences are the explicit no-delete statements
  assert.ok(!/daman\(\)\.\w*[Dd]elete|\bremove[A-Z]/.test(reg), 'no delete/remove bridge call');
  const arabicDeleteMentions = (reg.match(/حذف/g) ?? []).length;
  const noDeleteStatements = (reg.match(/لا حذف|لا تُحذف|الحذف الفعلي خارج نطاق/g) ?? []).length;
  assert.equal(arabicDeleteMentions, noDeleteStatements, 'every "حذف" mention is a no-delete statement');
  assert.ok(reg.includes('إيقاف المصدر (لا حذف — الدليل يبقى)'), 'deactivate is the only lifecycle-down action');
  assert.ok(reg.includes('mobileKnowledgeSetTrustedSourceActive'), 'activate/deactivate bridge used');
});

test('C. capture is local-only: paste or FileReader; no network/upload/persistence', () => {
  assert.ok(reg.includes('new FileReader()') && reg.includes('readAsText'), 'local file read via FileReader');
  assert.doesNotMatch(reg, /\bfetch\s*\(|axios|XMLHttpRequest|FormData|WebSocket/i, 'no network');
  for (const bad of ['createObjectURL', 'writeFile', 'localStorage', 'sessionStorage', 'webkitdirectory']) assert.ok(!reg.includes(bad), `no persistence/scan: ${bad}`);
  assert.ok(reg.includes('التقاط المستند (خالد + بصمة)'), 'immutable capture wording');
});

test('D. purge surface is evaluate + mark ONLY', () => {
  assert.ok(reg.includes('mobileKnowledgeEvaluateDocumentPurge') && reg.includes('mobileKnowledgeMarkDocumentPurgeable'), 'both purge bridges present');
  assert.ok(reg.includes('الحذف الفعلي خارج نطاق هذه المرحلة'), 'physical delete out of scope stated');
});

test('E. hosted correctly: partners third segment; jobs in the work queue; platform audit in the observatory', () => {
  assert.ok(partners.includes('<TrustedSourceRegistry') && partners.includes('المصادر الموثوقة'), 'registry is the third partners segment');
  assert.ok(queue.includes('mobileKnowledgeListAcquisitionJobs') && queue.includes('مهام اكتساب المعرفة'), 'acquisition jobs surface in the central work queue');
  assert.ok(observatory.includes('mobileKnowledgeListKnowledgeAuditEvents') && observatory.includes('منصة المعرفة'), 'platform audit browsable in the history segment');
});

test('F. Arabic-first labels and trust tiers are explicit', () => {
  for (const s of ['سجل المصادر الموثوقة', 'طبقة الثقة', 'مهمة اكتساب جديدة', 'T0 — مصنّع رسمي', 'T3 — مجتمعي/يدوي']) assert.ok(reg.includes(s), `label present: ${s}`);
});

// ---- MKI-16A raw-document UX patch guards ----

test('G. the job target is a bounded single-line LABEL, clearly separated from document content', () => {
  assert.ok(reg.includes('const MAX_TARGET_CHARS = 160'), 'target bounded to 160');
  assert.ok(reg.includes('maxLength={MAX_TARGET_CHARS}'), 'input enforces maxLength');
  assert.ok(reg.includes(".replace(/[\\r\\n]+/g, ' ')"), 'line breaks are stripped on input');
  assert.ok(reg.includes('الجهاز أو موضوع المهمة'), 'clear label');
  assert.ok(reg.includes('اكتب اسم الجهاز أو موضوع البحث، وليس نص المستند.'), 'helper text');
  assert.ok(reg.includes('مثال: Samsung Galaxy A15'), 'placeholder');
  // the service enforces the same contract (defense in depth)
  const svc = read('app/server/services/mobile-knowledge/mobile-knowledge-acquisition-job.service.ts');
  assert.ok(svc.includes('MAX_TARGET_REF_CHARS = 160') && svc.includes('normalizeTargetRef'), 'service-side single-line bound');
});

test('H. duplicate OPEN job (same source + normalized target) warns before creating — no forced block', () => {
  assert.ok(reg.includes('duplicateOpenJob'), 'duplicate open-job detection exists');
  assert.ok(reg.includes("['draft', 'captured'].includes(j.status)"), 'only OPEN jobs count');
  assert.ok(reg.includes('توجد مهمة مفتوحة بنفس المصدر والهدف'), 'Arabic warning text');
  assert.ok(reg.includes('تأكيد الإنشاء رغم التحذير'), 'second explicit click still allowed (service contract does not block)');
});

test('I. drawer is split into local tabs (overview / new job / jobs / documents) without touching cockpit nav', () => {
  assert.ok(reg.includes('data-section="source-drawer-tabs"'), 'local tabs exist');
  for (const t of ['نظرة عامة', 'مهمة جديدة', 'المهام', 'المستندات']) assert.ok(reg.includes(`'${t}'`), `tab present: ${t}`);
  const shell = read('app/ui/modules/mobile-knowledge/cockpit/MobileKnowledgeCockpitShell.tsx');
  assert.ok(!shell.includes('source-drawer-tabs'), 'cockpit global navigation untouched');
});

test('J. mixed-direction text is handled: dir=auto/ltr + overflow-wrap anywhere; no raw-content headlines in the queue', () => {
  assert.ok((reg.match(/overflowWrap: 'anywhere'/g) ?? []).length >= 3, 'long latin text wraps in cards');
  assert.ok(reg.includes('dir="auto"'), 'direction-aware rendering');
  assert.ok(queue.includes('max-w-[420px] truncate') && queue.includes('title={j.targetRef}'), 'queue titles are truncated labels, never raw content blocks');
});

test('K. after creating a job it becomes the ACTIVE job and the capture section is explicit', () => {
  assert.ok(reg.includes("setActiveJobId(d.id)") && reg.includes("setTab('documents')"), 'new job auto-selected and capture tab opened');
  assert.ok(reg.includes('data-section="capture-current-job"'), 'explicit capture-for-current-job section');
  assert.ok(reg.includes('التقاط مستند للمهمة الحالية'), 'Arabic capture heading');
  assert.ok(reg.includes('هدف المهمة أعلاه مجرد اسم'), 'target vs content separation stated');
});

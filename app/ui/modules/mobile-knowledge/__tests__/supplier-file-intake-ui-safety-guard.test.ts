import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Phase MKI-15 (Workstream A) guard: the local file intake panel reads the picked file ONLY via FileReader in the
// renderer, supports exactly the backend-supported formats, enforces the SAME size limits as the backend analyzer,
// keeps paste mode as a fallback, and has zero network / upload / directory-scan / persistence surface.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) { if (existsSync(resolve(dir, 'package.json'))) return dir; dir = dirname(dir); }
  throw new Error('repo root not found');
}
const ROOT = repoRoot();
const read = (p: string) => readFileSync(resolve(ROOT, p), 'utf8');
const PANEL = 'app/ui/modules/mobile-knowledge/components/SupplierFileIntakePanel.tsx';
const TYPES = 'app/ui/modules/mobile-knowledge/components/supplier-acceptance-view-types.ts';
const panel = read(PANEL);
const types = read(TYPES);

test('A. real local file picker exists with EXACTLY the backend-supported formats; paste stays as fallback', () => {
  assert.ok(panel.includes('type="file"'), 'a real file input exists');
  assert.ok(panel.includes('accept=".csv,.json,.txt,.html,.htm,.xlsx"'), 'accept list matches backend formats only');
  assert.ok(!/accept="[^"]*(pdf|docx?|png|jpe?g|zip)/i.test(panel), 'no unsupported formats offered');
  assert.ok(panel.includes("setMode('paste')") && panel.includes('لصق نصي'), 'paste fallback mode present');
});

test('B. CSV/JSON/TXT/HTML read as local text; XLSX read as base64 — FileReader only', () => {
  assert.ok(panel.includes('readAsText(file)'), 'text formats read as text');
  assert.ok(panel.includes('readAsArrayBuffer(file)'), 'xlsx read as buffer');
  assert.ok(panel.includes('bufferToBase64'), 'xlsx converted to base64 for the existing parser');
  assert.ok(panel.includes('new FileReader()'), 'FileReader is the only read mechanism');
});

test('C. UI limits mirror the backend MKI-10B limits exactly', () => {
  const backend = read('app/server/services/mobile-knowledge/mobile-knowledge-source-acquisition.service.ts');
  const maxText = backend.match(/const MAX_TEXT = ([\d_]+);/)![1];
  const maxB64 = backend.match(/const MAX_BASE64 = ([\d_]+);/)![1];
  assert.ok(types.includes(`export const INTAKE_MAX_TEXT = ${maxText};`), `INTAKE_MAX_TEXT === backend MAX_TEXT (${maxText})`);
  assert.ok(types.includes(`export const INTAKE_MAX_BASE64 = ${maxB64};`), `INTAKE_MAX_BASE64 === backend MAX_BASE64 (${maxB64})`);
  assert.ok(panel.includes('INTAKE_MAX_TEXT') && panel.includes('INTAKE_MAX_BASE64'), 'panel enforces both limits before preview');
});

test('D. all intake states are surfaced in Arabic', () => {
  for (const s of ['لا يوجد ملف محدد', 'الملف جاهز للمعاينة', 'جارٍ التحليل', 'Preview ناجح', 'Preview مرفوض', 'أكبر من الحد', 'غير مدعوم']) {
    assert.ok(panel.includes(s), `intake state present: ${s}`);
  }
});

test('E. no network, no upload, no directory scanning, no file persistence, no bridge', () => {
  assert.doesNotMatch(panel, /\bfetch\s*\(|\baxios\b|XMLHttpRequest|\.request\s*\(|FormData|upload/i);
  assert.ok(!panel.includes('webkitdirectory') && !panel.includes('showDirectoryPicker'), 'no directory scanning');
  for (const bad of ['writeFile', 'createObjectURL', 'localStorage', 'sessionStorage', 'ipcRenderer', 'daman(']) assert.ok(!panel.includes(bad), `no persistence/bridge surface: ${bad}`);
  assert.doesNotMatch(panel, /node:fs|require\(/, 'no fs access');
});

test('F. every intake change flows through onIntake so the parent invalidates preview/approval', () => {
  assert.ok(panel.includes('onIntake: (file: IntakeFile | null) => void'), 'onIntake prop contract present');
  assert.ok(panel.includes('onIntake(null)'), 'clearing/removing a file notifies the parent');
  // provenance display appears only AFTER a preview (server-computed SHA-256).
  assert.ok(panel.includes('SHA-256: {preview.provenance.fileSha256}'), 'SHA-256 shown from server provenance');
  for (const meta of ['عدد الصفوف', 'Template Version', 'Acceptance Scope']) assert.ok(panel.includes(meta), `provenance meta shown: ${meta}`);
});

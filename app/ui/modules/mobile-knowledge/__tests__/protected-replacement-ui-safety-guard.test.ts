import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// MKI-16G UI guard: the protected-replacement panel is PREVIEW-ONLY. It bridges ONLY the one read-only preview
// channel (in a mutationFn, no effects), shows a PREVIEW-ONLY banner, and exposes NO live-execution affordance:
// no Replace / Publish / Supersede / Approve-and-Apply / Execute / Create-v2 button or bridge.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) { if (existsSync(resolve(dir, 'package.json'))) return dir; dir = dirname(dir); }
  throw new Error('repo root not found');
}
const ROOT = repoRoot();
const read = (p: string) => readFileSync(resolve(ROOT, p), 'utf8');
const PANEL = 'app/ui/modules/mobile-knowledge/cockpit/ProtectedReplacementPreviewPanel.tsx';
const panel = read(PANEL);
const parent = read('app/ui/modules/mobile-knowledge/cockpit/DeviceKnowledge360Panel.tsx');

test('A. bridges ONLY the read-only preview channel, inside a mutationFn, no effects', () => {
  const calls = (panel.match(/daman\(\)\.([a-zA-Z0-9]+)/g) ?? []).map((c) => c.replace('daman().', ''));
  assert.deepEqual([...new Set(calls)], ['mobileKnowledgePreviewProtectedReplacement']);
  assert.ok(!panel.includes('useEffect('), 'no effects; click-gated');
});

test('B. NO live-execution / mutation bridge or button', () => {
  for (const bad of ['mobileKnowledgePublish', 'mobileKnowledgeResolve', 'mobileKnowledgeInvalidate', 'mobileKnowledgeTransition',
    'mobileKnowledgeCreate', 'mobileKnowledgeAdopt', 'executeProtectedReplacement', 'applyProtectedReplacement']) {
    assert.ok(!panel.includes(bad), `must not call a mutation bridge: ${bad}`);
  }
  // no execute-intent button labels (Arabic or English)
  for (const label of ['استبدال', 'نشر', 'اعتمِد ونفّذ', 'تنفيذ', 'Replace', 'Publish', 'Supersede', 'Execute', 'Create v2', 'Apply']) {
    assert.ok(!panel.includes(`>${label}<`) && !panel.includes(`label="${label}"`) && !panel.includes(`label={'${label}'}`), `must not expose an execute button: ${label}`);
  }
});

test('C. PREVIEW-ONLY banner + preview-only markers present', () => {
  assert.ok(panel.includes('PREVIEW ONLY') && panel.includes('NO LIVE REPLACEMENT') && panel.includes('NO DATABASE WRITE'), 'preview-only banner present');
  assert.ok(panel.includes('data-section="protected-replacement-root"') && panel.includes('data-section="protected-replacement-result"'), 'sections present');
});

test('D. mounted read-only inside Device Knowledge 360; parent gains no replacement bridge', () => {
  assert.ok(parent.includes('ProtectedReplacementPreviewPanel') && parent.includes('data-section="device360-protected-replacement"'), 'mounted in 360');
  assert.ok(!/daman\(\)\.mobileKnowledgePreviewProtectedReplacement/.test(parent), 'parent does not call the bridge directly');
});

test('E. panel file exists', () => {
  assert.ok(existsSync(resolve(ROOT, PANEL)), 'panel exists');
});

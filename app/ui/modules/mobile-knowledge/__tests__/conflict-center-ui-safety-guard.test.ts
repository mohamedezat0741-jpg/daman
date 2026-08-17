import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// MKI-16I UI guard: the conflict center is READ-ONLY. It bridges ONLY read conflict channels (in a mutationFn, no
// effects), shows tabs + cards + a drawer with a READ-ONLY banner, and exposes NO live-resolution affordance: no
// Resolve / Execute / Publish / Approve / Retire / Invalidate / Replace / resolve-all / select-all button or bridge.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) { if (existsSync(resolve(dir, 'package.json'))) return dir; dir = dirname(dir); }
  throw new Error('repo root not found');
}
const ROOT = repoRoot();
const read = (p: string) => readFileSync(resolve(ROOT, p), 'utf8');
const PANEL = 'app/ui/modules/mobile-knowledge/cockpit/ConflictCenterPanel.tsx';
const panel = read(PANEL);
const parent = read('app/ui/modules/mobile-knowledge/cockpit/DeviceKnowledge360Panel.tsx');

test('A. bridges ONLY read conflict channels, in a mutationFn, no effects', () => {
  const ALLOWED = new Set(['mobileKnowledgeListKnowledgeConflicts', 'mobileKnowledgeGetKnowledgeConflict', 'mobileKnowledgeGetKnowledgeConflictSummary', 'mobileKnowledgeGetKnowledgeConflictCounts', 'mobileKnowledgeGetKnowledgeConflictTimeline', 'mobileKnowledgeGetKnowledgeConflictPreviewRoute']);
  const calls = (panel.match(/daman\(\)\.([a-zA-Z0-9]+)/g) ?? []).map((c) => c.replace('daman().', ''));
  assert.ok(calls.length > 0);
  for (const c of calls) assert.ok(ALLOWED.has(c), `unexpected bridge: ${c}`);
  assert.ok(!panel.includes('useEffect('), 'no effects; click-gated');
});

test('B. NO live-resolution bridge or button; no select-all / resolve-all', () => {
  for (const bad of ['mobileKnowledgePublish', 'mobileKnowledgeResolve', 'mobileKnowledgeInvalidate', 'mobileKnowledgeTransition', 'mobileKnowledgeCreate', 'mobileKnowledgeAdopt', 'mobileKnowledgeSubmit']) {
    assert.ok(!panel.includes(bad), `must not call: ${bad}`);
  }
  for (const label of ['حل الآن', 'حل جماعي', 'تحديد الكل', 'تنفيذ', 'نشر', 'اعتماد', 'تقاعد', 'إبطال', 'استبدال', 'Resolve', 'Execute', 'Publish', 'Approve', 'Retire', 'Replace', 'Select all']) {
    assert.ok(!panel.includes(`>${label}<`) && !panel.includes(`label="${label}"`), `must not expose a resolution affordance: ${label}`);
  }
  assert.ok(!panel.includes('type="checkbox"'), 'no select-all checkboxes');
});

test('C. READ-ONLY banner + tabs + cards + drawer sections present', () => {
  assert.ok(panel.includes('READ-ONLY CONFLICT CENTER') && panel.includes('NO LIVE RESOLUTION'), 'read-only banner present');
  for (const s of ['conflict-center-root', 'conflict-center-summary', 'conflict-center-tabs', 'conflict-center-cards', 'conflict-center-drawer']) {
    assert.ok(panel.includes(`data-section="${s}"`), `missing section: ${s}`);
  }
});

test('D. mounted read-only inside Device Knowledge 360; parent gains no conflict bridge', () => {
  assert.ok(parent.includes('ConflictCenterPanel') && parent.includes('data-section="device360-conflict-center"'), 'mounted in 360');
  assert.ok(!/daman\(\)\.mobileKnowledgeListKnowledgeConflicts/.test(parent), 'parent does not call the bridge directly');
});

test('E. panel file exists', () => { assert.ok(existsSync(resolve(ROOT, PANEL)), 'panel exists'); });

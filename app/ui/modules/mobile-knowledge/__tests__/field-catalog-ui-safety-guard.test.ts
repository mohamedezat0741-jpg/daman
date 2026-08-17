import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// MKI-16J UI guard: the field catalog panel is READ-ONLY registry/readiness. It bridges ONLY read catalog channels
// (in a mutationFn, no effects) and exposes NO publish/execute/write affordance — it is a reference view only.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) { if (existsSync(resolve(dir, 'package.json'))) return dir; dir = dirname(dir); }
  throw new Error('repo root not found');
}
const ROOT = repoRoot();
const read = (p: string) => readFileSync(resolve(ROOT, p), 'utf8');
const PANEL = 'app/ui/modules/mobile-knowledge/cockpit/FieldCatalogPanel.tsx';
const panel = read(PANEL);
const parent = read('app/ui/modules/mobile-knowledge/cockpit/DeviceKnowledge360Panel.tsx');

test('A. bridges ONLY read catalog channels, in a mutationFn, no effects', () => {
  const ALLOWED = new Set(['mobileKnowledgeGetFieldCatalog', 'mobileKnowledgeGetFieldGroups', 'mobileKnowledgeGetFieldCoverageSummary', 'mobileKnowledgeGetCatalogField', 'mobileKnowledgeResolveFieldKey', 'mobileKnowledgeValidateCatalogFieldValue']);
  const calls = (panel.match(/daman\(\)\.([a-zA-Z0-9]+)/g) ?? []).map((c) => c.replace('daman().', ''));
  assert.ok(calls.length > 0);
  for (const c of calls) assert.ok(ALLOWED.has(c), `unexpected bridge: ${c}`);
  assert.ok(!panel.includes('useEffect('), 'no effects; click-gated');
});

test('B. NO publish/execute/write bridge or button', () => {
  for (const bad of ['mobileKnowledgePublish', 'mobileKnowledgeCreate', 'mobileKnowledgeResolve', 'mobileKnowledgeTransition', 'mobileKnowledgeInvalidate', 'mobileKnowledgeAdopt']) {
    assert.ok(!panel.includes(bad), `must not call: ${bad}`);
  }
  for (const label of ['نشر', 'إنشاء', 'اعتماد', 'تنفيذ', 'Publish', 'Create', 'Execute']) {
    assert.ok(!panel.includes(`>${label}<`) && !panel.includes(`label="${label}"`), `must not expose a write button: ${label}`);
  }
});

test('C. read sections present', () => {
  for (const s of ['field-catalog-root', 'field-catalog-summary', 'field-catalog-groups', 'field-catalog-fields']) {
    assert.ok(panel.includes(`data-section="${s}"`), `missing section: ${s}`);
  }
});

test('D. mounted read-only inside Device Knowledge 360; parent gains no catalog bridge', () => {
  assert.ok(parent.includes('FieldCatalogPanel') && parent.includes('data-section="device360-field-catalog"'), 'mounted in 360');
  assert.ok(!/daman\(\)\.mobileKnowledgeGetFieldCatalog/.test(parent), 'parent does not call the bridge directly');
});

test('E. panel file exists', () => { assert.ok(existsSync(resolve(ROOT, PANEL)), 'panel exists'); });

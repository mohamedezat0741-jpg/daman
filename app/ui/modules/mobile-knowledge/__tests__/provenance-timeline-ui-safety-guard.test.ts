import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// MKI-16H UI guard: the provenance timeline panel is READ-ONLY. It bridges ONLY read version/graph/comparison
// channels (in a mutationFn, no effects), shows current/historical badges, an integrity panel and a compare view,
// and exposes NO live-mutation affordance: no Replace / Supersede / Publish / Create-v2 / Execute button or bridge.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) { if (existsSync(resolve(dir, 'package.json'))) return dir; dir = dirname(dir); }
  throw new Error('repo root not found');
}
const ROOT = repoRoot();
const read = (p: string) => readFileSync(resolve(ROOT, p), 'utf8');
const PANEL = 'app/ui/modules/mobile-knowledge/cockpit/ProvenanceTimelinePanel.tsx';
const panel = read(PANEL);
const parent = read('app/ui/modules/mobile-knowledge/cockpit/DeviceKnowledge360Panel.tsx');

test('A. bridges ONLY read-only version channels, in a mutationFn, no effects', () => {
  const ALLOWED = new Set(['mobileKnowledgeGetFactVersionChain', 'mobileKnowledgeGetFactSupersessionGraph', 'mobileKnowledgeGetFactVersionComparison', 'mobileKnowledgeGetProvenanceIntegritySummary', 'mobileKnowledgeSimulateFactSupersession']);
  const calls = (panel.match(/daman\(\)\.([a-zA-Z0-9]+)/g) ?? []).map((c) => c.replace('daman().', ''));
  assert.ok(calls.length > 0);
  for (const c of calls) assert.ok(ALLOWED.has(c), `unexpected bridge: ${c}`);
  assert.ok(!panel.includes('useEffect('), 'no effects; click-gated');
});

test('B. NO live-mutation bridge or execute button', () => {
  for (const bad of ['mobileKnowledgePublish', 'mobileKnowledgeResolve', 'mobileKnowledgeInvalidate', 'mobileKnowledgeTransition', 'mobileKnowledgeCreate', 'executeProtectedReplacement', 'mobileKnowledgePreviewProtectedReplacement']) {
    assert.ok(!panel.includes(bad), `must not call: ${bad}`);
  }
  for (const label of ['استبدال', 'نشر', 'إنشاء إصدار', 'تنفيذ', 'Replace', 'Supersede', 'Publish', 'Create v2', 'Execute']) {
    assert.ok(!panel.includes(`>${label}<`) && !panel.includes(`label="${label}"`), `must not expose an execute button: ${label}`);
  }
});

test('C. read sections present (timeline + integrity + compare)', () => {
  for (const s of ['provenance-timeline-root', 'provenance-timeline-summary', 'provenance-timeline-versions']) {
    assert.ok(panel.includes(`data-section="${s}"`), `missing section: ${s}`);
  }
  assert.ok(panel.includes('حالية') && panel.includes('تاريخية'), 'current/historical badges present');
  assert.ok(panel.includes('derived_effective_time'), 'derived-effective-time note present');
});

test('D. mounted read-only inside Device Knowledge 360; parent gains no version bridge', () => {
  assert.ok(parent.includes('ProvenanceTimelinePanel') && parent.includes('data-section="device360-provenance-timeline"'), 'mounted in 360');
  assert.ok(!/daman\(\)\.mobileKnowledgeGetFactVersionChain/.test(parent), 'parent does not call the bridge directly');
});

test('E. panel file exists', () => { assert.ok(existsSync(resolve(ROOT, PANEL)), 'panel exists'); });

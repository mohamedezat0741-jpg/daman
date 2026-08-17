import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Phase MKI-15/15X guard: the mapping suggestion UI is READ-ONLY and advisory. The panel is purely presentational;
// suggestions load strictly on click through the read-only suggest bridge (processing workspace + template studio);
// NO template is ever created/updated from the suggestion flow; low confidence stays a manual decision.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) { if (existsSync(resolve(dir, 'package.json'))) return dir; dir = dirname(dir); }
  throw new Error('repo root not found');
}
const ROOT = repoRoot();
const read = (p: string) => readFileSync(resolve(ROOT, p), 'utf8');
const panel = read('app/ui/modules/mobile-knowledge/components/SupplierMappingSuggestionPanel.tsx');
const processing = read('app/ui/modules/mobile-knowledge/cockpit/SupplierProcessingWorkspace.tsx');
const studio = read('app/ui/modules/mobile-knowledge/cockpit/SupplierTemplateStudio.tsx');
const flow = read('app/ui/modules/mobile-knowledge/workspace/acceptance-flow.ts');

test('A. panel is presentational: no bridge, no persistence, no template mutation', () => {
  for (const bad of ['daman(', 'ipcRenderer', 'CreateSourceMappingTemplate', 'UpdateSourceMappingTemplate', 'localStorage', 'sessionStorage']) {
    assert.ok(!panel.includes(bad), `panel must not reference: ${bad}`);
  }
  assert.doesNotMatch(panel, /\bfetch\s*\(|\baxios\b|XMLHttpRequest/i);
});

test('B. suggestions load ONLY on explicit click via the read-only suggest bridge in a mutationFn', () => {
  for (const [name, src] of [['processing', processing], ['studio', studio]] as const) {
    const idx = src.indexOf('daman().mobileKnowledgeSuggestHeaderMappings');
    assert.ok(idx >= 0, `${name} uses the read-only suggest bridge`);
    const before = src.lastIndexOf('mutationFn', idx);
    const eff = src.lastIndexOf('useEffect(', idx);
    assert.ok(before >= 0 && before > eff, `${name}: suggest call must be inside a mutationFn`);
  }
  assert.ok(panel.includes('onLoad: () => void') && panel.includes('onClick={onLoad}'), 'panel exposes a click-gated load only');
  assert.ok(processing.includes('onLoad={() => suggestMutation.mutate()}'), 'processing wires load to an explicit click');
  assert.ok(studio.includes('suggestMutation.mutate(selected)'), 'studio analysis is click-gated');
});

test('C. suggestion flow never auto-creates/auto-updates a template', () => {
  for (const bad of ['mobileKnowledgeCreateSourceMappingTemplate', 'mobileKnowledgeUpdateSourceMappingTemplate', 'mobileKnowledgeDeactivateSourceMappingTemplate']) {
    assert.ok(!processing.includes(bad) && !panel.includes(bad) && !studio.includes(bad), `suggestion flow must not call ${bad}`);
  }
  assert.ok(panel.includes('لا تُحفظ تلقائيًا'), 'panel states suggestions are never auto-saved');
  assert.ok(studio.includes('تأكيد صريح'), 'studio states saving requires explicit confirmation elsewhere');
});

test('D. classification + confidence are surfaced in Arabic; low confidence flagged manual', () => {
  for (const label of ['مُطابَق', 'خارج النطاق (مالي/مخزون)', 'يحتاج مراجعة (ادعاء توافق)', 'غير معروف']) assert.ok(panel.includes(label), `classification label: ${label}`);
  for (const conf of ['ثقة عالية', 'ثقة متوسطة', 'ثقة منخفضة']) assert.ok(panel.includes(conf), `confidence label: ${conf}`);
  assert.ok(panel.includes('requiresManualDecision'), 'manual-decision flag rendered');
  assert.ok(panel.includes('duplicateTargetWith') && panel.includes('duplicateTargets'), 'duplicate-target info rendered');
});

test('E. suggestions are invalidated with the preview on file/template change', () => {
  assert.match(flow, /preview:\s*null,\s*suggestions:\s*null/, 'shared invalidation clears suggestions');
  assert.ok(processing.includes('invalidateDerived('), 'processing uses the shared invalidation');
});

test('F. the studio shows a per-column decision table with samples — no raw JSON on screen', () => {
  for (const col of ['العمود الأصلي', 'عينات فعلية', 'الاقتراح', 'القرار النهائي', 'أثر القرار']) assert.ok(studio.includes(col), `studio column: ${col}`);
  assert.ok(!studio.includes('JSON.stringify(mapping'), 'no raw JSON dump rendered');
});

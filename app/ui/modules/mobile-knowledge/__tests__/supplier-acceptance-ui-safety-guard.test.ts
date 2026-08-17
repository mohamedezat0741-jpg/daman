import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Phase MKI-14A -> MKI-15X guard: the supplier acceptance FLOW (processing workspace + approval bar + shared flow
// state) is preview-first and click-gated; approval is gated by reconciliation + explicit confirmation +
// approve:true with server-side re-verification; changing the file/template invalidates the preview; and the flow
// has no product/stock/price/POS/messaging/network/image surface.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) { if (existsSync(resolve(dir, 'package.json'))) return dir; dir = dirname(dir); }
  throw new Error('repo root not found');
}
const ROOT = repoRoot();
const read = (p: string) => readFileSync(resolve(ROOT, p), 'utf8');
const PROCESSING = 'app/ui/modules/mobile-knowledge/cockpit/SupplierProcessingWorkspace.tsx';
const BAR = 'app/ui/modules/mobile-knowledge/cockpit/SupplierApprovalBar.tsx';
const FLOW = 'app/ui/modules/mobile-knowledge/workspace/acceptance-flow.ts';
const PANEL = 'app/ui/modules/mobile-knowledge/components/SupplierFileIntakePanel.tsx';
const SUGGEST_PANEL = 'app/ui/modules/mobile-knowledge/components/SupplierMappingSuggestionPanel.tsx';
const processing = read(PROCESSING);
const bar = read(BAR);
const flow = read(FLOW);
const panel = read(PANEL);
const suggestPanel = read(SUGGEST_PANEL);
const all = [processing, bar, flow, panel, suggestPanel].join('\n');
const PROCESSING_BRIDGES = ['mobileKnowledgeListSourceSuppliers', 'mobileKnowledgeListSourceMappingTemplates', 'mobileKnowledgePreviewSupplierAcceptance', 'mobileKnowledgeSuggestHeaderMappings'];
const BAR_BRIDGES = ['mobileKnowledgeApproveSupplierAcceptance', 'mobileKnowledgeReconcileSupplierAcceptance', 'mobileKnowledgeRejectSupplierAcceptance'];
function everyIndexOf(s: string, needle: string): number[] { const out: number[] = []; let i = s.indexOf(needle); while (i >= 0) { out.push(i); i = s.indexOf(needle, i + 1); } return out; }

test('files exist and the flow is split processing -> approval bar with shared state', () => {
  for (const p of [PROCESSING, BAR, FLOW, PANEL, SUGGEST_PANEL]) assert.ok(existsSync(resolve(ROOT, p)), `${p} missing`);
  assert.ok(processing.includes('AcceptanceFlowState'), 'processing shares the flow state');
  assert.ok(processing.includes('<SupplierApprovalBar'), 'processing hosts the standalone approval bar');
});

test('A. each surface calls ONLY its allowed acceptance bridges; presentational components call none', () => {
  for (const c of processing.match(/daman\(\)\.([a-zA-Z]+)/g) ?? []) assert.ok(PROCESSING_BRIDGES.includes(c.replace('daman().', '')), `processing: unexpected bridge ${c}`);
  for (const c of bar.match(/daman\(\)\.([a-zA-Z]+)/g) ?? []) assert.ok(BAR_BRIDGES.includes(c.replace('daman().', '')), `approval bar: unexpected bridge ${c}`);
  for (const [name, src] of [['flow', flow], ['panel', panel], ['suggestPanel', suggestPanel]] as const) {
    assert.ok(!src.includes('daman(') && !src.includes('ipcRenderer'), `${name} must not call a bridge`);
  }
});

test('B. no useEffect executes a bridge; every call inside a mutationFn', () => {
  for (const src of [processing, bar]) {
    for (const idx of everyIndexOf(src, 'useEffect(')) { const block = src.slice(idx, idx + 400); assert.ok(!block.includes('daman(') && !block.includes('.mutate('), 'useEffect must not execute IPC'); }
    for (const idx of everyIndexOf(src, 'daman().')) { const before = src.lastIndexOf('mutationFn', idx); const eff = src.lastIndexOf('useEffect(', idx); assert.ok(before >= 0 && before > eff, 'bridge call must be inside a mutationFn'); }
  }
});

test('C. approval gates: reconciliation + explicit confirmation + approve:true + expiry; NO escape hatch', () => {
  assert.match(bar, /approve:\s*true/);
  assert.ok(bar.includes('!confirmChecked') && bar.includes('!reconciliationHolds'), 'approveDisabled includes confirmation + reconciliation');
  assert.ok(bar.includes('Date.parse(preview.expiresAt)'), 'expiry blocks approval');
  assert.ok(bar.includes('fileSha256: preview.provenance.fileSha256') && bar.includes('templateVersion: preview.provenance.templateVersion'), 'hash + template version sent for server re-verification');
  assert.doesNotMatch(all, /bypass|force[_ ]?approve|skipReconciliation/i);
});

test('C2. file/template/supplier change invalidates preview + suggestions (no stale approval)', () => {
  assert.ok(flow.includes('export function invalidateDerived'), 'shared invalidation helper exists');
  assert.match(flow, /preview:\s*null,\s*suggestions:\s*null/, 'invalidation clears preview + suggestions');
  assert.ok(processing.includes('invalidateDerived({ supplierId') && processing.includes('invalidateDerived({ templateId') && processing.includes('invalidateDerived({ intake })'), 'supplier/template/file changes all invalidate');
});

test('D. no product / stock / price / POS / messaging surface', () => {
  for (const bad of ['createSale', 'createProduct(', 'updateProduct(', 'adjustStock', 'updateStock', 'updatePrice', 'addToInvoice', 'queueWhatsApp', 'sendWhatsApp', 'createCampaign', 'executeCampaign', 'telegram']) assert.ok(!all.includes(bad), `must not reference: ${bad}`);
});

test('E. no network / image download / file persistence', () => {
  assert.doesNotMatch(all, /\bfetch\s*\(|\baxios\b|XMLHttpRequest|\.request\s*\(/i);
  assert.doesNotMatch(all, /<img\b/i);
  for (const dl of ['createObjectURL', 'writeFile', 'localStorage', 'sessionStorage']) assert.ok(!all.includes(dl), `no persistence/export: ${dl}`);
});

test('F. required safety wording present in the flow', () => {
  assert.ok(bar.includes('لا يُنشأ منتج ولا يتغير مخزون أو سعر'), 'no-product wording in the confirmation');
  assert.ok(bar.includes('MKI-9D'), 'importer-only persistence stated');
  assert.ok(bar.includes('الاعتماد محظور ولا يوجد أي تجاوز'), 'blocking wording when reconciliation fails');
});

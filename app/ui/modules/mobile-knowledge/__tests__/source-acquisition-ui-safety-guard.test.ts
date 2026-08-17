import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Phase MKI-10B_FULL guard: the Source Acquisition Inbox UI is collapsed by default, click-gated, mutation-free
// except via approve:true through the source-acquisition bridge, and carries no product/stock/price/POS/messaging/
// network/image surface. NON-EXECUTING source scan of the component file.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) { if (existsSync(resolve(dir, 'package.json'))) return dir; dir = dirname(dir); }
  throw new Error('repo root not found');
}
const ROOT = repoRoot();
const COMPONENT = 'app/ui/modules/mobile-knowledge/components/SourceAcquisitionInbox.tsx';
const PAGE = 'app/ui/modules/mobile-knowledge/cockpit/SupplierProcessingWorkspace.tsx'; // MKI-15X host
const cmp = readFileSync(resolve(ROOT, COMPONENT), 'utf8');
const page = readFileSync(resolve(ROOT, PAGE), 'utf8');

const BRIDGES = ['mobileKnowledgeAnalyzeSourceAcquisition', 'mobileKnowledgeApproveSourceAcquisitionRoute', 'mobileKnowledgeRejectSourceAcquisitionSession', 'mobileKnowledgeGetSourceAcquisitionSession'];

function everyIndexOf(s: string, needle: string): number[] { const out: number[] = []; let i = s.indexOf(needle); while (i >= 0) { out.push(i); i = s.indexOf(needle, i + 1); } return out; }

test('component exists and is rendered by the page', () => {
  assert.ok(existsSync(resolve(ROOT, COMPONENT)), 'component must exist');
  assert.ok(page.includes('<SourceAcquisitionInbox'), 'page must render the inbox');
  assert.ok(page.includes("from '../components/SourceAcquisitionInbox'"), 'page must import the inbox');
});

test('A. only mobileKnowledge source-acquisition bridges are called', () => {
  const calls = cmp.match(/daman\(\)\.([a-zA-Z]+)/g) ?? [];
  for (const c of calls) {
    const name = c.replace('daman().', '');
    assert.ok(BRIDGES.includes(name), `component may only call source-acquisition bridges, found: ${name}`);
  }
});

test('B. no useEffect executes a bridge or a mutation (no auto-run on mount)', () => {
  for (const idx of everyIndexOf(cmp, 'useEffect(')) {
    const block = cmp.slice(idx, idx + 400);
    for (const b of [...BRIDGES, '.mutate(']) assert.ok(!block.includes(b), `useEffect must not execute: ${b}`);
  }
});

test('C. every bridge call is inside a useMutation mutationFn (click-gated)', () => {
  for (const b of BRIDGES) {
    for (const idx of everyIndexOf(cmp, `daman().${b}`)) {
      const before = cmp.lastIndexOf('mutationFn', idx);
      const eff = cmp.lastIndexOf('useEffect(', idx);
      assert.ok(before >= 0 && before > eff, `${b} must be inside a useMutation mutationFn`);
    }
  }
});

test('D. collapsed by default; toggle only flips local state', () => {
  assert.match(cmp, /const \[open, setOpen\] = useState\(false\)/, 'inbox collapsed by default');
  assert.match(cmp, /onClick=\{\(\) => setOpen\(\(v\) => !v\)\}/, 'toggle flips local state only');
  for (const idx of everyIndexOf(cmp, 'setOpen((v) => !v)')) {
    const around = cmp.slice(idx, idx + 40);
    assert.ok(!around.includes('.mutate(') && !around.includes('daman('), 'toggle must not execute a bridge');
  }
});

test('E. approve sends approve:true and is gated by an explicit confirmation', () => {
  assert.match(cmp, /approve:\s*true/, 'approve must send approve:true');
  assert.ok(cmp.includes('confirmChecked'), 'approve must be gated by an explicit confirmation checkbox');
  assert.ok(cmp.includes('approveDisabled') && cmp.includes('!confirmChecked'), 'approve button disabled until confirmed');
});

test('F. no product / stock / price / POS / messaging surface', () => {
  for (const bad of [
    'createSale', 'checkout', 'createReturn', 'createProduct(', 'updateProduct(', 'products:create', 'products:update',
    'createPurchase', 'adjustStock', 'updateStock', 'updatePrice', 'priceRetail', 'addProductMedia', 'addToInvoice',
    'queueWhatsApp', 'sendWhatsApp', 'createCampaign', 'executeCampaign', 'addTransaction', 'telegram',
  ]) assert.ok(!cmp.includes(bad), `inbox must not reference: ${bad}`);
});

test('G. no network, no image download', () => {
  assert.doesNotMatch(cmp, /\bfetch\s*\(|\baxios\b|XMLHttpRequest|\.request\s*\(/i, 'no network');
  assert.doesNotMatch(cmp, /<img\b/i, 'no <img> elements');
  for (const dl of ['download', 'createObjectURL', 'writeFile']) assert.ok(!cmp.includes(dl), `no image download: ${dl}`);
});

test('H. safety warning + out-of-scope + cautious candidate wording are present', () => {
  assert.ok(cmp.includes('does not create products'), 'no-mutation warning must be shown');
  assert.ok(cmp.includes('outOfScopeColumns'), 'out-of-scope columns must be rendered');
  assert.ok(cmp.includes('ليست اعتماد') && cmp.includes('يحتاج مراجعة'), 'candidates must be flagged as not final approval / needs review');
});

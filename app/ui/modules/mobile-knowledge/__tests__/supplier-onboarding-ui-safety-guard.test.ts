import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Phase MKI-11A guard: the Supplier Onboarding Wizard UI is collapsed by default, click-gated, mutation-free except
// via approve:true through the onboarding bridge, and carries no product/stock/price/POS/messaging/network/image
// surface. NON-EXECUTING source scan of the component file.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) { if (existsSync(resolve(dir, 'package.json'))) return dir; dir = dirname(dir); }
  throw new Error('repo root not found');
}
const ROOT = repoRoot();
const COMPONENT = 'app/ui/modules/mobile-knowledge/components/SupplierOnboardingWizard.tsx';
const PAGE = 'app/ui/modules/mobile-knowledge/cockpit/Supplier360View.tsx'; // MKI-15X host
const cmp = readFileSync(resolve(ROOT, COMPONENT), 'utf8');
const page = readFileSync(resolve(ROOT, PAGE), 'utf8');
const BRIDGES = [
  'mobileKnowledgeListSourceSuppliers', 'mobileKnowledgeCreateSourceSupplier', 'mobileKnowledgeListSourceMappingTemplates',
  'mobileKnowledgeCreateSourceMappingTemplate', 'mobileKnowledgeDeactivateSourceMappingTemplate',
  'mobileKnowledgeAnalyzeSourceWithTemplate', 'mobileKnowledgeApproveSourceWithTemplateRoute',
];
function everyIndexOf(s: string, needle: string): number[] { const out: number[] = []; let i = s.indexOf(needle); while (i >= 0) { out.push(i); i = s.indexOf(needle, i + 1); } return out; }

test('component exists and is rendered by the page', () => {
  assert.ok(existsSync(resolve(ROOT, COMPONENT)));
  assert.ok(page.includes('<SupplierOnboardingWizard'), 'page must render the wizard');
  assert.ok(page.includes("from '../components/SupplierOnboardingWizard'"), 'page must import the wizard');
});

test('A. only mobileKnowledge onboarding bridges are called', () => {
  const calls = cmp.match(/daman\(\)\.([a-zA-Z]+)/g) ?? [];
  for (const c of calls) { const name = c.replace('daman().', ''); assert.ok(BRIDGES.includes(name), `unexpected bridge: ${name}`); }
});

test('B. no useEffect executes a bridge or mutation', () => {
  for (const idx of everyIndexOf(cmp, 'useEffect(')) {
    const block = cmp.slice(idx, idx + 400);
    for (const b of [...BRIDGES, '.mutate(']) assert.ok(!block.includes(b), `useEffect must not execute: ${b}`);
  }
});

test('C. every bridge call is inside a useMutation mutationFn', () => {
  for (const b of BRIDGES) for (const idx of everyIndexOf(cmp, `daman().${b}`)) {
    const before = cmp.lastIndexOf('mutationFn', idx); const eff = cmp.lastIndexOf('useEffect(', idx);
    assert.ok(before >= 0 && before > eff, `${b} must be inside a useMutation mutationFn`);
  }
});

test('D. collapsed by default; toggle only flips local state', () => {
  assert.match(cmp, /const \[open, setOpen\] = useState\(false\)/);
  assert.match(cmp, /onClick=\{\(\) => setOpen\(\(v\) => !v\)\}/);
});

test('E. approve sends approve:true and is gated by an explicit confirmation', () => {
  assert.match(cmp, /approve:\s*true/);
  assert.ok(cmp.includes('confirmChecked') && cmp.includes('approveDisabled') && cmp.includes('!confirmChecked'), 'approve gated by explicit confirmation');
});

test('F. no product / stock / price / POS / messaging surface', () => {
  for (const bad of ['createSale', 'checkout', 'createProduct(', 'updateProduct(', 'adjustStock', 'updateStock', 'updatePrice', 'priceRetail', 'addToInvoice', 'queueWhatsApp', 'sendWhatsApp', 'createCampaign', 'executeCampaign', 'addTransaction', 'telegram']) assert.ok(!cmp.includes(bad), `must not reference: ${bad}`);
});

test('G. no network, no image download', () => {
  assert.doesNotMatch(cmp, /\bfetch\s*\(|\baxios\b|XMLHttpRequest|\.request\s*\(/i);
  assert.doesNotMatch(cmp, /<img\b/i);
  for (const dl of ['download', 'createObjectURL', 'writeFile']) assert.ok(!cmp.includes(dl), `no image download: ${dl}`);
});

test('H. warnings: no-products, out-of-scope, supplier-sku-external, candidates-not-governed', () => {
  assert.ok(cmp.includes('does not create products'));
  assert.ok(cmp.includes('outOfScopeColumns'));
  assert.ok(cmp.includes('supplier_sku_external') && cmp.includes('external reference only'));
  assert.ok(cmp.includes('ليست اعتماد'), 'compatibility candidates flagged not governed');
});

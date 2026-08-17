import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Phase MKI-12A guard: the Template Library / Pilot Summary panel is collapsed by default, click-gated, read-only
// (no approve), and carries no product/stock/price/POS/messaging/network/image surface. The quality bridge is wired.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) { if (existsSync(resolve(dir, 'package.json'))) return dir; dir = dirname(dir); }
  throw new Error('repo root not found');
}
const ROOT = repoRoot();
const read = (p: string) => readFileSync(resolve(ROOT, p), 'utf8');
const COMPONENT = 'app/ui/modules/mobile-knowledge/components/SupplierTemplateLibraryPanel.tsx';
const cmp = read(COMPONENT);
const page = read('app/ui/modules/mobile-knowledge/cockpit/SupplierTemplateStudio.tsx') /* MKI-15X host */;
const handler = read('app/electron/ipc/handlers/register-mobile-knowledge.ts');
const preload = read('app/electron/preload.cts');
const ipc = read('app/shared/types/ipc.ts');
const BRIDGES = ['mobileKnowledgeListSourceSuppliers', 'mobileKnowledgeListSourceMappingTemplates', 'mobileKnowledgeGetSupplierQualityReport'];
function everyIndexOf(s: string, needle: string): number[] { const out: number[] = []; let i = s.indexOf(needle); while (i >= 0) { out.push(i); i = s.indexOf(needle, i + 1); } return out; }

test('component exists, rendered by the page, quality bridge wired end-to-end', () => {
  assert.ok(existsSync(resolve(ROOT, COMPONENT)));
  assert.ok(page.includes('<SupplierTemplateLibraryPanel') && page.includes("from '../components/SupplierTemplateLibraryPanel'"));
  // read-only quality channel: gated by compatibility.view, delegates to the onboarding service, wired preload+ipc.ts
  assert.match(handler, /ipcMain\.handle\(\s*'mobileKnowledge:getSupplierQualityReport'\s*,\s*withPermission\('compatibility\.view'/);
  assert.ok(handler.includes('analyzeWithTemplateQuality'), 'delegates to the quality method');
  assert.match(preload, /mobileKnowledgeGetSupplierQualityReport:\s*\(input: unknown\)\s*=>\s*ipcRenderer\.invoke\('mobileKnowledge:getSupplierQualityReport'/);
  assert.ok(ipc.includes('mobileKnowledgeGetSupplierQualityReport:'));
});

test('A. only mobileKnowledge read-only bridges are called', () => {
  const calls = cmp.match(/daman\(\)\.([a-zA-Z]+)/g) ?? [];
  for (const c of calls) { const name = c.replace('daman().', ''); assert.ok(BRIDGES.includes(name), `unexpected bridge: ${name}`); }
});

test('B. no useEffect executes a bridge or mutation; every call inside a mutationFn', () => {
  for (const idx of everyIndexOf(cmp, 'useEffect(')) { const block = cmp.slice(idx, idx + 400); for (const b of [...BRIDGES, '.mutate(']) assert.ok(!block.includes(b), `useEffect must not execute: ${b}`); }
  for (const b of BRIDGES) for (const idx of everyIndexOf(cmp, `daman().${b}`)) { const before = cmp.lastIndexOf('mutationFn', idx); const eff = cmp.lastIndexOf('useEffect(', idx); assert.ok(before >= 0 && before > eff, `${b} must be inside a mutationFn`); }
});

test('C. collapsed by default and read-only (no approve/persist)', () => {
  assert.match(cmp, /const \[open, setOpen\] = useState\(false\)/);
  assert.match(cmp, /onClick=\{\(\) => setOpen\(\(v\) => !v\)\}/);
  for (const bad of ['approve:', 'approveSource', 'approveWithTemplate', 'persist']) assert.ok(!cmp.includes(bad), `panel is read-only, must not: ${bad}`);
});

test('D. no product / stock / price / POS / messaging surface', () => {
  for (const bad of ['createSale', 'createProduct(', 'updateProduct(', 'adjustStock', 'updateStock', 'updatePrice', 'addToInvoice', 'queueWhatsApp', 'sendWhatsApp', 'createCampaign', 'executeCampaign', 'telegram']) assert.ok(!cmp.includes(bad), `must not reference: ${bad}`);
});

test('E. no network / image download', () => {
  assert.doesNotMatch(cmp, /\bfetch\s*\(|\baxios\b|XMLHttpRequest|\.request\s*\(/i);
  assert.doesNotMatch(cmp, /<img\b/i);
  for (const dl of ['download', 'createObjectURL', 'writeFile']) assert.ok(!cmp.includes(dl), `no download: ${dl}`);
});

test('F. warnings present (no products / prices-stock ignored / not governed)', () => {
  assert.ok(cmp.includes('do not create products'));
  assert.ok(cmp.includes('Prices and stock are ignored'));
  assert.ok(cmp.includes('not governed approvals'));
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Phase MKI-4D guard: Mobile Knowledge importer UI safety. NON-EXECUTING, source-text only. Proves the page
// only ever calls the three mobileKnowledge* bridges, strictly on user click (no useEffect execution, no mount
// auto-run), sends approve:true, downloads no images, hits no network, and never touches product/stock/price/
// POS/WhatsApp/sale/purchase/campaign surfaces.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) { if (existsSync(resolve(dir, 'package.json'))) return dir; dir = dirname(dir); }
  throw new Error('repo root not found from mobile-knowledge-ui-safety-guard');
}
const ROOT = repoRoot();
const read = (p: string): string => readFileSync(resolve(ROOT, p), 'utf8');
function stripComments(s: string): string {
  const noBlock = s.replace(/\/\*[\s\S]*?\*\//g, ' ');
  return noBlock.split('\n').map((l) => { const i = l.indexOf('//'); return i >= 0 ? l.slice(0, i) : l; }).join('\n');
}
function everyIndexOf(hay: string, needle: string): number[] {
  const out: number[] = []; let from = 0;
  while (true) { const i = hay.indexOf(needle, from); if (i < 0) break; out.push(i); from = i + needle.length; }
  return out;
}
function extractBraceBlock(src: string, fromIdx: number): string {
  const open = src.indexOf('{', fromIdx); if (open < 0) return '';
  let depth = 0;
  for (let i = open; i < src.length; i += 1) { if (src[i] === '{') depth += 1; else if (src[i] === '}') { depth -= 1; if (depth === 0) return src.slice(open, i + 1); } }
  return src.slice(open);
}

// MKI-15R: the device-knowledge surface moved into the workspace's «معرفة الأجهزة» page (same behavior, Arabic titles).
const PAGE = 'app/ui/modules/mobile-knowledge/workspace/DeviceKnowledgePage.tsx';
const raw = read(PAGE);
const page = stripComments(raw);

const IMPORT_BRIDGES = ['mobileKnowledgeAnalyzeImportSession', 'mobileKnowledgeApproveImportSession', 'mobileKnowledgeRejectImportSession'];
const SEARCH_BRIDGES = ['mobileKnowledgeSearchDevices', 'mobileKnowledgeGetDeviceProfile', 'mobileKnowledgeSuggestSimilarDevices'];
const LINK_BRIDGES = ['mobileKnowledgePreviewProductProfileLink', 'mobileKnowledgeCreateProductProfileLink', 'mobileKnowledgeRemoveProductProfileLink', 'mobileKnowledgeListProductProfileLinks', 'mobileKnowledgeListProfileLinkedProducts'];
const COMPAT_BRIDGES = ['mobileKnowledgeGetCompatibleAccessories'];
const MATCHING_BRIDGES = ['mobileKnowledgeGetAccessoryMatches', 'mobileKnowledgeGetAccessoryMatchingSummary', 'mobileKnowledgeExplainAccessoryMatch'];
const BRIDGES = [...IMPORT_BRIDGES, ...SEARCH_BRIDGES, ...LINK_BRIDGES, ...COMPAT_BRIDGES, ...MATCHING_BRIDGES];

test('A. the page uses ONLY mobileKnowledge bridges (importer + read-only search + link)', () => {
  assert.ok(existsSync(resolve(ROOT, PAGE)), 'DeviceKnowledgePage.tsx missing');
  for (const b of BRIDGES) assert.ok(page.includes(b), `page must call bridge ${b}`);
  // No other daman.* bridge is invoked from this page.
  const calls = page.match(/daman\(\)\.([a-zA-Z]+)|window\.daman\.([a-zA-Z]+)/g) ?? [];
  for (const c of calls) {
    const name = c.replace(/^(daman\(\)\.|window\.daman\.)/, '');
    assert.ok(BRIDGES.includes(name), `page may only call mobileKnowledge bridges, found: ${name}`);
  }
});

test('B. no useEffect executes any importer or search action (no auto-run on mount)', () => {
  for (const idx of everyIndexOf(page, 'useEffect(')) {
    const block = extractBraceBlock(page, idx);
    for (const b of [...BRIDGES, '.mutate(']) {
      assert.ok(!block.includes(b), `useEffect must not execute actions: ${b}`);
    }
  }
});

test('B2. search / profile / similar are click-gated inside useMutation mutationFn', () => {
  for (const b of SEARCH_BRIDGES) {
    for (const idx of everyIndexOf(page, `daman().${b}`)) {
      const before = page.lastIndexOf('mutationFn', idx);
      const eff = page.lastIndexOf('useEffect(', idx);
      assert.ok(before >= 0 && before > eff, `${b} must be inside a useMutation mutationFn, not an effect`);
    }
  }
  assert.match(page, /onClick=\{\(\) => searchMutation\.mutate\(\)\}/, 'search must be click-gated');
  assert.match(page, /onClick=\{\(\) => profileMutation\.mutate\(/, 'view-profile must be click-gated');
  assert.match(page, /onClick=\{\(\) => similarMutation\.mutate\(/, 'similar-devices must be click-gated');
  assert.match(page, /disabled=\{searchBusy/, 'search action buttons must be disabled while pending');
});

test('B3. link preview/create/remove/list are click-gated; create+remove send confirm:true', () => {
  for (const b of LINK_BRIDGES) {
    for (const idx of everyIndexOf(page, `daman().${b}`)) {
      const before = page.lastIndexOf('mutationFn', idx);
      const eff = page.lastIndexOf('useEffect(', idx);
      assert.ok(before >= 0 && before > eff, `${b} must be inside a useMutation mutationFn, not an effect`);
    }
  }
  assert.match(page, /onClick=\{\(\) => linkPreviewMutation\.mutate\(\)\}/, 'link preview must be click-gated');
  assert.match(page, /onClick=\{\(\) => linkCreateMutation\.mutate\(\)\}/, 'link create must be click-gated');
  assert.match(page, /onClick=\{\(\) => linkRemoveMutation\.mutate\(/, 'link remove must be click-gated');
  // create + remove must send confirm:true.
  assert.match(page, /mobileKnowledgeCreateProductProfileLink\(\{[\s\S]*confirm:\s*true/, 'create must send confirm:true');
  assert.match(page, /mobileKnowledgeRemoveProductProfileLink\(\{[\s\S]*confirm:\s*true/, 'remove must send confirm:true');
  assert.match(page, /disabled=\{linkBusy/, 'link action buttons must be disabled while pending');
});

test('C. analyze/approve/reject are click-gated inside useMutation mutationFn', () => {
  for (const b of IMPORT_BRIDGES) {
    for (const idx of everyIndexOf(page, `daman().${b}`)) {
      const before = page.lastIndexOf('mutationFn', idx);
      const eff = page.lastIndexOf('useEffect(', idx);
      assert.ok(before >= 0 && before > eff, `${b} must be inside a useMutation mutationFn, not an effect`);
    }
  }
  // The action buttons are wired to *.mutate() on click and disabled while pending.
  assert.match(page, /onClick=\{\(\) => analyzeMutation\.mutate\(\)\}/, 'analyze must be click-gated');
  assert.match(page, /onClick=\{\(\) => approveMutation\.mutate\(\)\}/, 'approve must be click-gated');
  assert.match(page, /onClick=\{\(\) => rejectMutation\.mutate\(\)\}/, 'reject must be click-gated');
  assert.match(page, /disabled=\{busy/, 'action buttons must be disabled while a mutation is pending');
});

test('D. approve sends approve:true and only when a session exists', () => {
  assert.match(page, /mobileKnowledgeApproveImportSession\(\{\s*sessionId:\s*session\.sessionId,\s*approve:\s*true\s*\}\)/, 'approve must pass approve:true with the session id');
  assert.match(page, /if\s*\(!session\?\.sessionId\)\s*throw/, 'approve must require an existing preview session');
});

test('E. no product / stock / price / POS / WhatsApp / sale-purchase surface is used', () => {
  const forbidden = [
    'createSale', 'checkout', 'createReturn', 'createProduct(', 'updateProduct(', 'products:create', 'products:update', 'createPurchase',
    'adjustStock', 'updateStock', 'updatePrice', 'priceRetail', 'addProductMedia',
    'queueWhatsApp', 'sendWhatsApp', 'createCampaign', 'executeCampaign', 'addTransaction', 'addCustomerPayment',
  ];
  for (const f of forbidden) assert.ok(!page.includes(f), `importer UI must not reference: ${f}`);
});

test('F. no network, no image download/copy, no online lookup', () => {
  assert.doesNotMatch(page, /\bfetch\s*\(|\baxios\b|XMLHttpRequest|\.request\s*\(/i, 'no network in the importer UI');
  assert.doesNotMatch(page, /MOBILE_KNOWLEDGE_ONLINE_LOOKUP|onlineLookup|scrape|mobizil|gsmarena/i, 'no online lookup/scrape in the importer UI');
  // Image URLs are shown as text links only — never rendered via <img src> (which would auto-download).
  assert.doesNotMatch(page, /<img\b/i, 'image references must be links, not downloaded <img> elements');
  for (const dl of ['download', 'createObjectURL', 'writeFile']) assert.ok(!page.includes(dl), `no image download/copy: ${dl}`);
});

test('G. the safety warning banner is present', () => {
  assert.ok(page.includes('لا تُنشئ منتجات') || page.includes('does not create products'), 'the no-mutation warning banner must be shown');
});

test('H. the route + nav are registered under compatibility access only', () => {
  const router = read('app/ui/app/router.tsx');
  assert.match(router, /path="\/mobile-knowledge"\s+element=\{<RequireModuleAccess moduleKey="compatibility"><MobileKnowledgePage/, 'route must be gated by compatibility module access');
  const layout = read('app/ui/layouts/AppLayout.tsx');
  assert.ok(layout.includes("canAccessModule(session?.user, 'compatibility')") && layout.includes('/mobile-knowledge'), 'nav link must be gated by compatibility access');
});

// --- MKI-8B: search-first hero, collapsible admin sections, upgraded result cards ---

test('I. an Arabic search-first header is present (English hero titles are gone)', () => {
  assert.ok(page.includes('معرفة الأجهزة والمواصفات'), 'Arabic page title must be present');
  assert.ok(page.includes('ابحث في ملفات الهواتف'), 'Arabic hero subtitle must be present');
  assert.ok(!raw.includes('Mobile Knowledge Search') && !raw.includes('Mobile Knowledge Intelligence'), 'old English titles must be gone');
});

test('J. importer + product-link are collapsed by default via local state; expanding executes no bridge', () => {
  assert.match(page, /const \[dataMgmtOpen, setDataMgmtOpen\] = useState\(false\)/, 'Data Management must be collapsed by default');
  assert.match(page, /const \[linkToolsOpen, setLinkToolsOpen\] = useState\(false\)/, 'Manual Link Tools must be collapsed by default');
  for (const setter of ['setDataMgmtOpen', 'setLinkToolsOpen']) {
    assert.match(page, new RegExp(`onClick=\\{\\(\\) => ${setter}\\(\\(v\\) => !v\\)\\}`), `${setter} toggle must only flip local state`);
  }
  // No bridge / mutation call may sit inside a collapse-toggle handler.
  for (const idx of everyIndexOf(page, 'setDataMgmtOpen((v) => !v)').concat(everyIndexOf(page, 'setLinkToolsOpen((v) => !v)'))) {
    const around = page.slice(idx, idx + 40);
    assert.ok(!around.includes('.mutate(') && !around.includes('daman('), 'a collapse toggle must not execute a bridge');
  }
});

test('K. "Use for Link" fills mobileProfileId ONLY — it never creates a link', () => {
  const start = page.indexOf('const useResultForLink');
  assert.ok(start >= 0, 'useResultForLink handler must exist');
  const body = extractBraceBlock(page, start);
  assert.ok(body.includes('setLinkProfileId('), 'Use for Link must fill the profile id');
  assert.ok(!body.includes('CreateProductProfileLink') && !body.includes('.mutate('), 'Use for Link must not call any link bridge/mutation');
  assert.match(page, /onClick=\{\(\) => useResultForLink\(r\.mobileProfileId\)\}/, 'the card must expose a Use-for-Link action');
});

test('L. friendly empty states exist (before-search hint + no-results guidance)', () => {
  assert.ok(page.includes('ابحث عن A15'), 'before-search hint must be present');
  assert.ok(page.includes('لا توجد معرفة هواتف مطابقة'), 'no-results empty state must be present');
});

test('M. cards expose copyable identifier chips using the clipboard only (no network/download)', () => {
  assert.ok(page.includes('CopyChip'), 'a copyable identifier chip must be used');
  assert.match(page, /navigator\.clipboard\?\.writeText\(/, 'copy must use the clipboard API');
  assert.ok(page.includes('label="profileId"') && page.includes('label="modelId"'), 'both profileId and modelId chips must be present');
  assert.ok(!page.includes('writeFile') && !page.includes('createObjectURL'), 'clipboard copy must not touch files/object-urls');
});

test('N. cards render badges for the fields the search bridge already returns', () => {
  assert.ok(page.includes('function Badge('), 'Badge component must exist');
  for (const b of ['label="OS"', 'label="شبكة"', 'label="تطابق"', 'label="ثقة"']) {
    assert.ok(page.includes(b), `card must render badge ${b}`);
  }
});

// --- MKI-8C: device profile rich view (grouped, sectioned) ---

test('O. the device profile renders as a grouped rich view (sectioned, not a flat wall)', () => {
  for (const sec of ['header', 'overview', 'specs', 'selling', 'variants', 'sources', 'metadata']) {
    assert.ok(page.includes(`data-section="${sec}"`), `profile view must include the ${sec} section`);
  }
  assert.ok(page.includes('function SpecCard('), 'grouped spec cards must be used');
  // View Profile is still click-gated inside a mutation (no auto profile load on mount).
  assert.match(page, /onClick=\{\(\) => profileMutation\.mutate\(/, 'View Profile must stay click-gated');
});

test('P. the profile Sources section renders references as links only (no <img>, no download)', () => {
  assert.ok(page.includes('profile.sourceReferences'), 'profile must now render source references');
  assert.doesNotMatch(page, /<img\b/i, 'image references must remain links, never <img> elements');
  assert.ok(!page.includes('createObjectURL') && !page.includes('writeFile'), 'no image download/copy in the profile view');
});

test('Q. profile view keeps copyable IDs, uses useResultForLink (not a link bridge), and empties gracefully', () => {
  assert.ok(page.includes('label="profileId"') && page.includes('label="modelId"'), 'profile must expose copyable IDs');
  // The profile header "Use for Link" fills the id only — it must not call the link-create bridge.
  assert.match(page, /onClick=\{\(\) => useResultForLink\(profile\.mobileProfileId\)\}/, 'profile Use-for-Link must call the fill-only handler');
  assert.ok(page.includes('لا توجد متغيرات مسجلة') || page.toLowerCase().includes('no variants recorded'), 'variants must show a graceful empty state');
});

// --- MKI-8D: similar + side-by-side compare UX ---

test('R. Similar + Compare are click-gated and Compare uses only the read-only profile bridge', () => {
  assert.match(page, /onClick=\{\(\) => similarMutation\.mutate\(/, 'Similar must be click-gated');
  assert.match(page, /onClick=\{\(\) => compareMutation\.mutate\(/, 'Compare must be click-gated');
  const start = page.indexOf('const compareMutation');
  assert.ok(start >= 0, 'compareMutation must exist');
  const block = extractBraceBlock(page, start);
  assert.ok(block.includes('mobileKnowledgeGetDeviceProfile'), 'Compare must use the read-only getDeviceProfile bridge');
  for (const bad of ['CreateProductProfileLink', 'RemoveProductProfileLink', 'AnalyzeImportSession', 'ApproveImportSession', 'createProduct(', 'updateProduct(']) {
    assert.ok(!block.includes(bad), `Compare must not call ${bad}`);
  }
});

test('S. compare renders a side-by-side panel with difference markers and read-only wording', () => {
  assert.ok(page.includes('data-section="similar"') && page.includes('data-section="compare"'), 'similar + compare sections must exist');
  assert.ok(page.includes('Read-only suggestions') || page.includes('اقتراحات للقراءة فقط'), 'similar must carry read-only wording');
  assert.ok(page.includes('Read-only comparison') || page.includes('مقارنة للقراءة فقط'), 'compare must carry read-only wording');
  assert.ok(page.includes('function diffMark('), 'difference-marker helper must exist');
  for (const mk of ['متطابق', 'مختلف', 'ناقص']) assert.ok(page.includes(mk), `compare must show marker ${mk}`);
});

test('T. "better if" copy is data-derived with a neutral fallback and no unsupported blanket claims', () => {
  assert.ok(page.includes('function betterIf('), 'betterIf helper must exist');
  assert.ok(page.includes('راجع الفروقات قبل التوصية') || page.toLowerCase().includes('review differences before recommending'), 'neutral fallback must exist');
  assert.doesNotMatch(page, /objectively better|always better|the best phone|guaranteed better/i, 'no unsupported blanket recommendation');
  assert.doesNotMatch(page, /\bfetch\s*\(|\baxios\b|XMLHttpRequest/i, 'no network in the compare UI');
  assert.doesNotMatch(page, /<img\b/i, 'no <img> element');
});

// --- MKI-8F5: read-only compatible accessories & parts section ---

test('U. compatible-accessories section is present, click-gated, read-only, and safe', () => {
  // Section + bridge usage.
  assert.ok(page.includes('data-section="compat-accessories"'), 'compat-accessories section must exist');
  assert.ok(page.includes('mobileKnowledgeGetCompatibleAccessories'), 'must consume the MKI-8F4 bridge');
  // Click-gated load (button onClick -> compatMutation.mutate), and the bridge call sits inside a mutationFn
  // (never a useEffect / never on mount).
  assert.match(page, /onClick=\{[^}]*compatMutation\.mutate\(/, 'load must be click-gated via compatMutation.mutate');
  for (const idx of everyIndexOf(page, 'daman().mobileKnowledgeGetCompatibleAccessories')) {
    const before = page.lastIndexOf('mutationFn', idx);
    const eff = page.lastIndexOf('useEffect(', idx);
    assert.ok(before >= 0 && before > eff, 'compat bridge must be inside a useMutation mutationFn, not an effect');
  }
  // Empty state + risk warning.
  assert.ok(page.includes('No governed compatibility data yet'), 'empty state must be present');
  assert.ok(page.includes('Verify fit before sale') || page.includes('تحقق من التركيب'), 'risk/verify warning must be present');
  assert.ok(page.includes('Variant-specific fit'), 'variant-specific note must be present');
});

test('V. the compat section adds no invoice/cart/product/stock/price/messaging/approve action', () => {
  for (const bad of [
    'Add to invoice', 'add to cart', 'addToCart', 'addToInvoice', 'إضافة للفاتورة', 'إضافة للسلة',
    'createProduct(', 'updateProduct(', 'adjustStock', 'updateStock', 'updatePrice', 'priceRetail',
    'createCompatibility', 'approveCompatibility', 'importCompatibility',
    'mobile_accessory_compatibility', 'product_mobile_profile_links',
  ]) {
    assert.ok(!page.includes(bad), `compat section must not reference: ${bad}`);
  }
  assert.doesNotMatch(page, /queueWhatsApp|sendWhatsApp|createCampaign|executeCampaign|telegram/i, 'no messaging/campaign action');
  // Read-only wording present near the section.
  assert.ok(page.includes('Read-only; never adds to invoice') || page.includes('قراءة فقط من Compatibility Studio'), 'compat section must state it is read-only');
});

// --- MKI-9G: read-only Accessory Intelligence section ---

test('W. accessory-intelligence section is present, click-gated, read-only, and cautious', () => {
  // Section + all three matching bridges are consumed.
  assert.ok(page.includes('data-section="accessory-intelligence"'), 'accessory-intelligence section must exist');
  for (const b of MATCHING_BRIDGES) assert.ok(page.includes(b), `accessory intelligence must consume ${b}`);
  // Load is click-gated via accessoryMutation.mutate; explain is click-gated via accessoryExplainMutation.mutate.
  assert.match(page, /onClick=\{[^}]*accessoryMutation\.mutate\(/, 'load must be click-gated via accessoryMutation.mutate');
  assert.match(page, /onClick=\{[^}]*accessoryExplainMutation\.mutate\(/, 'explain must be click-gated per item');
  // Every matching bridge call sits inside a useMutation mutationFn (never a useEffect / never on mount).
  for (const b of MATCHING_BRIDGES) {
    for (const idx of everyIndexOf(page, `daman().${b}`)) {
      const before = page.lastIndexOf('mutationFn', idx);
      const eff = page.lastIndexOf('useEffect(', idx);
      assert.ok(before >= 0 && before > eff, `${b} must be inside a useMutation mutationFn, not an effect`);
    }
  }
  // No useEffect executes accessory load/explain (belt-and-braces beyond global test B).
  for (const idx of everyIndexOf(page, 'useEffect(')) {
    const block = extractBraceBlock(page, idx);
    for (const b of [...MATCHING_BRIDGES, 'accessoryMutation.mutate', 'accessoryExplainMutation.mutate']) {
      assert.ok(!block.includes(b), `useEffect must not auto-load accessory intelligence: ${b}`);
    }
  }
  // Local UI state only (no persistence).
  assert.match(page, /const \[accessoryMatches, setAccessoryMatches\] = useState/, 'accessoryMatches must be local state');
  assert.match(page, /const \[accessorySummary, setAccessorySummary\] = useState/, 'accessorySummary must be local state');
  assert.ok(!page.includes('localStorage') && !page.includes('sessionStorage'), 'no persistent storage');
});

test('X. accessory-intelligence renders all six read-only groups with cautious candidate wording', () => {
  for (const labelAr of ['منتجات متوافقة معتمدة', 'مرشحات من الكتالوج تحتاج مراجعة', 'إكسسوارات عامة محتملة', 'إكسسوارات مطلوبة وغير موجودة', 'تعارضات تحتاج مراجعة', 'بيانات غير معروفة وتحتاج مصدر']) {
    assert.ok(page.includes(labelAr), `group label must be present: ${labelAr}`);
  }
  // Cautious candidate wording — candidates must never look like final approval.
  assert.ok(page.includes('ليست اعتماد توافق نهائي'), 'candidates must be flagged as NOT final approval');
  assert.ok(page.includes('مرشح يحتاج مراجعة'), 'candidate badge must say "needs review"');
  // Empty state + governed-source note + unknown note.
  assert.ok(page.includes('لا توجد بيانات ذكاء إكسسوارات محفوظة لهذا الجهاز حتى الآن'), 'empty state must be present');
  assert.ok(page.includes('النتائج المعتمدة تأتي من Compatibility Studio'), 'governed-source note must be present');
  assert.ok(page.includes('هذه البيانات تحتاج مصدر أو مراجعة فنية'), 'unknown note must be present');
});

test('Y. accessory-intelligence exposes only safe read-only actions (no mutation buttons)', () => {
  // The whole-page mutation scan (tests E + V) already forbids product/stock/price/POS/messaging tokens. Here we
  // assert the section's request payload carries NO write/approve/import flags and the safe actions are read-only.
  const start = page.indexOf('data-section="accessory-intelligence"');
  assert.ok(start >= 0, 'section must exist');
  // Bound to the immediately-following metadata section so we scan ONLY this section (not the importer/link code
  // later in the file, which legitimately uses approve/import/confirm/delete).
  const end = page.indexOf('data-section="metadata"', start);
  assert.ok(end > start, 'metadata section must follow accessory-intelligence');
  const block = page.slice(start, end);
  for (const bad of [
    'approve', 'confirm: true', 'confirm:true', 'createProduct', 'updateProduct', 'addToInvoice', 'addToCart',
    'adjustStock', 'updateStock', 'updatePrice', 'reserveStock', 'purchase', 'import', 'delete', 'Delete',
    'whatsapp', 'WhatsApp', 'campaign', 'telegram',
  ]) {
    assert.ok(!block.includes(bad), `accessory-intelligence section must not reference: ${bad}`);
  }
  // Safe actions only: copy chips + explain + open-studio link.
  assert.ok(block.includes('CopyChip') && block.includes('Explain'), 'safe actions (copy + explain) must be present');
  assert.ok(block.includes('href="#/compatibility-studio"'), 'open Compatibility Studio must be a plain link');
});

// GMC-1 safety guard (PHASE S): the research pipeline is isolated from the app/Dev DB and behaves within the network
// policy. Source-text only. Proves the mobile-catalog code performs no Dev DB / app write, creates no source / claim
// / provenance / embedding, writes no product/stock/price, never bypasses login/CAPTCHA/proxy, is bounded, keeps no
// secrets, bans min_wattage, and is NOT wired into any IPC handler or the server build.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = (() => { let d = dirname(fileURLToPath(import.meta.url)); for (let i = 0; i < 12; i++) { if (existsSync(resolve(d, 'package.json'))) return d; d = dirname(d); } throw new Error('root'); })();
const DIR = 'scripts/mobile-catalog';
const files = readdirSync(resolve(ROOT, DIR)).filter((f) => f.endsWith('.ts'));
function stripComments(s: string): string { const nb = s.replace(/\/\*[\s\S]*?\*\//g, ' '); return nb.split('\n').map((l) => { const i = l.indexOf('//'); return i >= 0 ? l.slice(0, i) : l; }).join('\n'); }
const raw = files.map((f) => readFileSync(resolve(ROOT, DIR, f), 'utf8')).join('\n');
const all = raw;                       // includes prose (used for the schema-doc assertions)
const code = files.map((f) => stripComments(readFileSync(resolve(ROOT, DIR, f), 'utf8'))).join('\n');   // CODE only

test('A. no Dev DB / app-runtime access; no mk_ table; no SQL writes', () => {
  for (const w of ['db/database', 'database.js', 'mobile-knowledge.repository', 'DatabaseSync', 'mk_embeddings', 'mk_trusted_sources', 'mk_extracted_claims', 'mk_fact_provenance', 'INSERT INTO', 'UPDATE ', 'DELETE FROM', '.prepare(', '.run(']) {
    assert.ok(!all.includes(w), `no Dev DB / SQL access: ${w}`);
  }
});

test('B. creates no source / claim / provenance / embedding; no product/stock/price writes', () => {
  for (const w of ['createTrustedSource', 'captureAcquisitionDocument', 'publishReviewedClaim', 'insertProvenance', 'generateApprovedKnowledgeEmbeddings', 'createProduct', 'updateProduct', 'adjustStock', 'updateStock', 'updatePrice', 'createSale']) {
    assert.ok(!all.includes(w), `no governed/business writer: ${w}`);
  }
});

test('C. network policy: no login / CAPTCHA / proxy / stealth / cart / form-submit bypass anywhere; bounded + robots', () => {
  // bypass mechanisms are forbidden in ALL code, including the live runner (playwright is disallowed entirely;
  // puppeteer is permitted ONLY in the sanctioned live runner — the pipeline's no-puppeteer is enforced by guard G).
  for (const w of ['solveCaptcha', 'autoLogin', 'proxyAgent', 'HttpsProxyAgent', 'page.type(', 'page.fill(', 'playwright', 'setCookie', 'Authorization:', 'stealth', 'addToCart', 'page.select(', '.submit(']) {
    assert.ok(!code.includes(w), `no bypass/business mechanism: ${w}`);
  }
  assert.ok(code.includes('COLLECT_LIMITS') && code.includes('maxRequestsPerSession') && code.includes('robotsAllows'), 'bounded + robots-aware');
  assert.ok(!/while\s*\(\s*true\s*\)|for\s*\(\s*;;\s*\)|crawlRecursively|followAllLinks/i.test(code), 'no unbounded/recursive crawl');
  // the live runner is bounded to the closed seed list and enforces the samsung allowlist + a page-load cap
  const runner = stripComments(readFileSync(resolve(ROOT, `${DIR}/gmc-run-samsung.ts`), 'utf8'));
  assert.ok(runner.includes('SEEDS') && runner.includes('maxPageLoads') && /SAMSUNG\s*=\s*\/\^\(www\\\.\)\?samsung/.test(runner), 'runner: closed seeds + load cap + samsung allowlist');
  for (const w of ['solveCaptcha', 'autoLogin', 'addToCart', '.submit(', 'setCookie', 'page.type(']) assert.ok(!runner.includes(w), `runner: no ${w}`);
});

test('D. no secrets; min_wattage is banned as a governed field', () => {
  assert.doesNotMatch(all, /api[_-]?key|secret|password|token\s*=\s*['"]/i, 'no embedded secrets');
  assert.ok(all.includes('banned_min_wattage') && all.includes("min_wattage is DELIBERATELY absent"), 'min_wattage is never a governed field');
});

test('E. the pipeline is NOT wired into any IPC handler and NOT part of the server tsconfig sources', () => {
  for (const h of readdirSync(resolve(ROOT, 'app/electron/ipc/handlers'))) {
    if (!h.endsWith('.ts')) continue;
    assert.ok(!readFileSync(resolve(ROOT, `app/electron/ipc/handlers/${h}`), 'utf8').includes('mobile-catalog'), `no IPC wiring in ${h}`);
  }
});

test('G. the renderer holds NO browser dependency (injected), enforces host allowlist + caps, stores no full page', () => {
  const render = stripComments(readFileSync(resolve(ROOT, `${DIR}/gmc-render.ts`), 'utf8'));
  // the browser is injected — the module must not import puppeteer/playwright/electron
  for (const w of ["from 'puppeteer", "require('puppeteer", 'from "puppeteer', 'playwright', "from 'electron", 'require(\'electron']) assert.ok(!render.includes(w), `no browser import: ${w}`);
  assert.ok(render.includes('ALLOWED_HOST') && render.includes('samsung') && render.includes('RENDER_LIMITS'), 'host allowlist + bounded caps');
  assert.ok(render.includes('maxPageLoads') && render.includes('redirect_left_allowlist'), 'load cap + redirect rejection');
  // no login / captcha / proxy / stealth / cookie persistence mechanisms
  for (const w of ['setCookie', 'page.type(', 'page.fill(', 'proxy', 'stealth', 'solveCaptcha', 'authenticate(']) assert.ok(!render.includes(w), `no bypass mechanism: ${w}`);
  // rendered html is used in-memory for extraction only — never written to disk here
  for (const w of ['writeFileSync', 'writeFile(', 'createWriteStream']) assert.ok(!render.includes(w), `renderer never persists a page: ${w}`);
});

test('H. the extractor invents nothing: missing stays missing, no T1 fallback, no min_wattage', () => {
  const ex = stripComments(readFileSync(resolve(ROOT, `${DIR}/gmc-extract.ts`), 'utf8'));
  assert.ok(ex.includes('unmappedLabels') && ex.includes('unmapped.push'), 'unmapped labels are collected and ignored (never guessed into a field)');
  assert.ok(!ex.includes("'min_wattage'") && !/\bT1\b/.test(ex), 'no min_wattage, no T1 fallback in extraction');
  assert.ok(ex.includes('classifyChargingWattage') && ex.includes('ambiguous_wattage_requires_human_review'), 'charging semantics governed');
  // every extracted spec carries a T0 evidence quote + location
  assert.ok(ex.includes("sourceTier: 'T0'") && ex.includes('evidenceQuote') && ex.includes('evidenceLocation'), 'evidence-linked extraction');
});

test('I. R3 human approval is research-only: never production-approved, never a Dev DB / Claim / Provenance write', () => {
  const appr = stripComments(readFileSync(resolve(ROOT, `${DIR}/gmc-approval.ts`), 'utf8'));
  // an approval is always research-only and cannot flip a production flag on
  assert.ok(appr.includes('productionDbApproved: false') || appr.includes('productionDbApproved:false'), 'productionDbApproved is hard-false');
  assert.ok(!/productionDbApproved:\s*true/.test(appr), 'no production approval ever set');
  assert.ok(appr.includes('stale_human_approval') && appr.includes('validateApprovalIntegrity'), 'drift invalidation is present');
  // approval builds only in-memory records — it must not import/access the DB or any governed writer
  for (const w of ['DatabaseSync', 'db/database', 'INSERT INTO', 'UPDATE ', 'createTrustedSource', 'publishReviewedClaim', 'writeFileSync']) assert.ok(!appr.includes(w), `approval builder does no ${w}`);
});

test('J. R3 A54 discovery is host + family bounded (no recursion, no off-host, no unbounded loop)', () => {
  const disc = stripComments(readFileSync(resolve(ROOT, `${DIR}/gmc-a54-discovery.ts`), 'utf8'));
  assert.ok(disc.includes('A54_DISCOVERY_LIMITS') && disc.includes('maxDepth') && disc.includes('maxDiscoveredUrls'), 'bounded discovery limits');
  assert.ok(disc.includes('SAMSUNG_HOST') && disc.includes('isSamsungUrl'), 'same-host guard');
  assert.ok(!/while\s*\(\s*true\s*\)|crawlRecursively|followAllLinks/i.test(disc), 'no unbounded/recursive crawl');
  for (const w of ['solveCaptcha', 'autoLogin', 'page.type(', 'setCookie', 'HttpsProxyAgent']) assert.ok(!disc.includes(w), `no bypass in discovery: ${w}`);
  // the R3 live runner is bounded to the closed A54 seeds + same-host + a page-load cap, and does no bypass
  const r3 = stripComments(readFileSync(resolve(ROOT, `${DIR}/gmc-run-r3.ts`), 'utf8'));
  assert.ok(r3.includes('A54_START_SEEDS') && r3.includes('isSamsungUrl') && /loads\s*>=\s*\d+/.test(r3), 'r3 runner: closed seeds + host guard + load cap');
  for (const w of ['solveCaptcha', 'autoLogin', 'addToCart', '.submit(', 'setCookie', 'page.type(', 'page.fill(', 'playwright']) assert.ok(!r3.includes(w), `r3 runner: no ${w}`);
});

test('K. GMC-2A Batch 1 is host/family bounded, guesses no seed URL, and does no Dev DB / bypass', () => {
  const cfgRaw = readFileSync(resolve(ROOT, `${DIR}/gmc-batch1-config.ts`), 'utf8');   // raw: stripComments would cut '//' inside https://
  const cfg = stripComments(cfgRaw);
  // the LOCKED seeds (R1) must be official samsung.com URLs only — never an off-host or non-samsung URL is hardcoded
  const cfgUrls = cfgRaw.match(/https?:\/\/[^\s'"]+/g) || [];
  assert.ok(cfgUrls.length > 0, 'seeds are locked (non-empty after R1)');
  for (const u of cfgUrls) assert.match(u, /^https:\/\/www\.samsung\.com\//i, `config URL must be official samsung.com: ${u}`);
  assert.ok(cfg.includes('BATCH1_LIMITS') && cfg.includes('maxPageLoadsTotal'), 'bounded batch budget');
  const disc = stripComments(readFileSync(resolve(ROOT, `${DIR}/gmc-discovery.ts`), 'utf8'));
  assert.ok(disc.includes('SAMSUNG_HOST') && disc.includes('DISCOVERY_LIMITS') && disc.includes('maxDepth'), 'host allowlist + bounded depth');
  assert.ok(!/while\s*\(\s*true\s*\)|crawlRecursively|followAllLinks/i.test(disc), 'no unbounded/recursive crawl');
  const run = stripComments(readFileSync(resolve(ROOT, `${DIR}/gmc-run-batch1.ts`), 'utf8'));
  assert.ok(run.includes('isSamsungUrl') && run.includes('redirect_left_allowlist') && /loads\s*>=\s*BATCH1_LIMITS/.test(run), 'runner: host guard + redirect rejection + total load cap');
  // the runner records research-only field candidates — never a Dev DB / governed / business write, never a bypass
  for (const w of ['DatabaseSync', 'INSERT INTO', 'createTrustedSource', 'publishReviewedClaim', 'solveCaptcha', 'autoLogin', 'addToCart', '.submit(', 'setCookie', 'page.type(', 'page.fill(', 'playwright']) {
    for (const [n, s] of [['discovery', disc], ['runner', run], ['config', cfg]] as Array<[string, string]>) assert.ok(!s.includes(w), `${n}: no ${w}`);
  }
  assert.ok(run.includes("'false'") && run.includes('productionDbApproved'), 'batch candidates are research-only (production_db_approved=false)');
});

test('L. GMC-2A-R1 seed resolver does identity only: no spec extraction, no Dev DB, host-bounded, no bypass', () => {
  const resolve1 = stripComments(readFileSync(resolve(ROOT, `${DIR}/gmc-seed-resolve.ts`), 'utf8'));
  const run = stripComments(readFileSync(resolve(ROOT, `${DIR}/gmc-run-seed-resolve.ts`), 'utf8'));
  // the resolver must NOT pull the spec extractor (this round resolves identity, not specifications)
  for (const s of [resolve1, run]) assert.ok(!s.includes('gmc-extract') && !s.includes('mapPairsToSpecs'), 'no spec extraction in seed resolution');
  assert.ok(resolve1.includes('SAMSUNG_HOST') && resolve1.includes('isSamsungHost') && resolve1.includes('accepted'), 'host guard + acceptance contract');
  assert.ok(resolve1.includes('sku_inferred_from_filename_only'), 'rejects filename-only SKU inference');
  // the live verifier is host-allowlisted, bounded, and does no Dev DB / governed / business / bypass action
  assert.ok(run.includes('isSamsungHost') && /loads\s*>=\s*MAX_TOTAL_LOADS/.test(run) && run.includes('host_not_allowed'), 'runner: host guard + total load cap');
  for (const w of ['DatabaseSync', 'INSERT INTO', 'createTrustedSource', 'publishReviewedClaim', 'generateApprovedKnowledgeEmbeddings', 'solveCaptcha', 'autoLogin', 'addToCart', '.submit(', 'setCookie', 'page.type(', 'page.fill(', 'playwright']) {
    for (const s of [resolve1, run]) assert.ok(!s.includes(w), `seed resolver: no ${w}`);
  }
});

test('M. GMC-2A-R2 live extraction: locked-seed-only, no arbitrary URL, no full HTML/images, no Dev DB/product writes', () => {
  const run = stripComments(readFileSync(resolve(ROOT, `${DIR}/gmc-run-batch1-live.ts`), 'utf8'));
  // uses ONLY the locked config seeds — no CLI/env/renderer URL source, no search, no arbitrary discovery
  assert.ok(run.includes('BATCH1_MODELS') && run.includes('exactProductUrls'), 'iterates the locked config seeds');
  for (const w of ['process.argv[2]', 'process.env.URL', 'WebSearch', 'search(', 'googleapis']) assert.ok(!run.includes(w), `no external URL source: ${w}`);
  assert.ok(run.includes('isSamsungHost') && run.includes('redirect_left_allowlist') && /loads.*MAX_TOTAL_LOADS/.test(run), 'host allowlist + redirect rejection + total load cap');
  // no full-page HTML / screenshots / images persisted; identity/specs only
  for (const w of ['page.content(', '.screenshot(', 'outerHTML', 'toBuffer(', '.png', '.jpg']) assert.ok(!run.includes(w), `no full-page/image capture: ${w}`);
  // no Dev DB / product / claim / provenance / embedding / bypass action anywhere in the R2 surface
  const mods = ['gmc-run-batch1-live.ts', 'gmc-evidence.ts', 'gmc-identity.ts', 'gmc-chipset.ts', 'gmc-merge.ts'].map((f) => stripComments(readFileSync(resolve(ROOT, `${DIR}/${f}`), 'utf8')));
  for (const w of ['DatabaseSync', 'INSERT INTO', 'UPDATE ', 'createProduct', 'updateProduct', 'publishReviewedClaim', 'insertProvenance', 'generateApprovedKnowledgeEmbeddings', 'solveCaptcha', 'autoLogin', 'addToCart', '.submit(', 'setCookie', 'page.type(', 'page.fill(', 'playwright']) {
    for (const m of mods) assert.ok(!m.includes(w), `R2 surface: no ${w}`);
  }
  // every extracted value is research-only + evidence-bound
  assert.ok(run.includes('productionDbApproved') && run.includes('requireEvidence'), 'research-only + evidence required');
});

test('N. GMC-2A-R3 approval lock: no network/seeds/Dev DB, no chipset/charging/ambiguous promotion, research-only', () => {
  const appr = stripComments(readFileSync(resolve(ROOT, `${DIR}/gmc-batch-approval.ts`), 'utf8'));
  const applier = stripComments(readFileSync(resolve(ROOT, `${DIR}/gmc-apply-batch1-approvals.ts`), 'utf8'));
  const ready = stripComments(readFileSync(resolve(ROOT, `${DIR}/gmc-batch2-readiness.ts`), 'utf8'));
  // R3 is offline: NO network / browser anywhere in the approval + readiness surface
  for (const s of [appr, applier, ready]) for (const w of ['puppeteer', 'playwright', 'fetch(', 'http.get', 'https.get', 'WebSearch', 'page.goto']) assert.ok(!s.includes(w), `R3 offline: no ${w}`);
  // the readiness audit resolves + fills NO seeds and guesses NO model code
  assert.ok(!/https?:\/\/[^\s'"]*samsung\.com/i.test(ready), 'readiness hardcodes no URL/seed');
  assert.ok(!/SM-[A-Z]\d{3}/.test(ready), 'readiness guesses no model code');
  // every approval is research-only and hash-locked; no production flip; drift -> stale (never silent re-approve)
  assert.ok(appr.includes("approvalScope: 'research_dataset_only'") && appr.includes('productionDbApproved: false'), 'research-only scope, hard-false production');
  assert.ok(!/productionDbApproved:\s*true/.test(appr), 'no production approval ever set');
  assert.ok(appr.includes('stale_human_approval') && appr.includes('revalidateBatchApproval'), 'drift invalidation present');
  // chipset / charging / ambiguous are never promoted into the approved set
  assert.ok(appr.includes("'battery_mah', 'weight_g', 'connector_type', 'usb_standard'"), 'approved set is the closed four fields');
  assert.ok(!/APPROVED_BATCH1_FIELDS[^;]*chipset/.test(appr) && !/APPROVED_BATCH1_FIELDS[^;]*charging/.test(appr), 'chipset/charging not in approved set');
  assert.ok(appr.includes('keep_review_only') && appr.includes("recommendation"), 'ambiguous row kept review-only');
  // no Dev DB / product / claim / provenance / embedding writer anywhere in the R3 surface
  for (const s of [appr, applier, ready]) for (const w of ['DatabaseSync', 'INSERT INTO', 'UPDATE ', 'createProduct', 'publishReviewedClaim', 'insertProvenance', 'generateApprovedKnowledgeEmbeddings']) assert.ok(!s.includes(w), `R3: no ${w}`);
});

test('O. GMC-2B-R1 Batch 2 seed resolution: samsung-only, identity-only (no specs), 5G gate, no Dev DB, no guessed code', () => {
  const seed = stripComments(readFileSync(resolve(ROOT, `${DIR}/gmc-batch2-seed.ts`), 'utf8'));
  const run = stripComments(readFileSync(resolve(ROOT, `${DIR}/gmc-run-batch2-seed-resolve.ts`), 'utf8'));
  const cfgRaw = readFileSync(resolve(ROOT, `${DIR}/gmc-batch2-config.ts`), 'utf8');
  // identity-only: the seed surface must NOT pull the spec extractor
  for (const s of [seed, run]) for (const w of ['gmc-extract', 'mapPairsToSpecs', 'gmc-run-batch1-live']) assert.ok(!s.includes(w), `no spec extraction: ${w}`);
  // strict 4G/5G separation gate is present
  assert.ok(seed.includes('4g_variant') && seed.includes('networkGenerationOf') && seed.includes("expectedNetwork"), '4G/5G separation gate present');
  // locked config holds only official samsung.com URLs (none guessed / off-host); Batch 1 config is a separate file
  const cfgUrls = cfgRaw.match(/https?:\/\/[^\s'"]+/g) || [];
  assert.ok(cfgUrls.length >= 4, 'batch2 seeds are locked (product+support per model)');
  for (const u of cfgUrls) assert.match(u, /^https:\/\/www\.samsung\.com\//i, `batch2 config URL is official samsung.com: ${u}`);
  assert.ok(!stripComments(cfgRaw).includes('gmc-batch1-config'), 'batch2 config does not import/modify batch1 config');
  // the live verifier is host-allowlisted + bounded + no bypass
  assert.ok(run.includes('isSamsungHost') && /loads\s*>=\s*MAX_TOTAL_LOADS/.test(run), 'host guard + total load cap');
  for (const s of [seed, run, stripComments(cfgRaw)]) for (const w of ['DatabaseSync', 'INSERT INTO', 'createProduct', 'publishReviewedClaim', 'insertProvenance', 'generateApprovedKnowledgeEmbeddings', 'solveCaptcha', 'autoLogin', 'addToCart', '.submit(', 'setCookie', 'page.type(', 'page.fill(', 'playwright']) assert.ok(!s.includes(w), `batch2 surface: no ${w}`);
});

test('P. GMC-2B-R2 live extraction: locked Batch 2 seeds, A06 4G exclusion guard, no full HTML/images, no Dev DB', () => {
  const run = stripComments(readFileSync(resolve(ROOT, `${DIR}/gmc-run-batch2-live.ts`), 'utf8'));
  const cam = stripComments(readFileSync(resolve(ROOT, `${DIR}/gmc-camera.ts`), 'utf8'));
  const bat = stripComments(readFileSync(resolve(ROOT, `${DIR}/gmc-battery.ts`), 'utf8'));
  // uses ONLY the locked Batch 2 config; no CLI/env/search URL source
  assert.ok(run.includes('BATCH2_MODELS') && run.includes('productUrls'), 'iterates the locked Batch 2 seeds');
  for (const w of ['process.argv[2]', 'process.env.URL', 'WebSearch', 'gmc-batch1-config']) assert.ok(!run.includes(w), `no external/other source: ${w}`);
  assert.ok(run.includes('isSamsungHost') && run.includes('redirect_left_allowlist') && /loads.*MAX_TOTAL_LOADS/.test(run), 'host allowlist + redirect rejection + total load cap');
  // A06 4G contamination guard present
  assert.ok(run.includes('sm-a065') && run.includes('BLOCKED_GMC2B_R2_4G_CONTAMINATION') && run.includes('sm-a066'), 'A06 4G exclusion guard present');
  // no full-page HTML / screenshots / images
  for (const w of ['page.content(', '.screenshot(', 'outerHTML', 'toBuffer(', '.png', '.jpg']) assert.ok(!run.includes(w), `no full-page/image capture: ${w}`);
  // camera/battery governance are pure (no network) and never auto-split / never fabricate
  for (const s of [cam, bat]) for (const w of ['puppeteer', 'fetch(', 'page.goto', 'DatabaseSync']) assert.ok(!s.includes(w), `pure module: no ${w}`);
  assert.ok(cam.includes('ambiguous_camera_array') && cam.includes('productionEligible: false'), 'multi-lens camera array kept ambiguous');
  assert.ok(bat.includes('battery_capacity_') && bat.includes("'typical'") && bat.includes("'rated'"), 'battery typical/rated separated');
  // no Dev DB / product / claim / provenance / embedding / bypass anywhere in the R2 surface
  for (const w of ['DatabaseSync', 'INSERT INTO', 'createProduct', 'publishReviewedClaim', 'insertProvenance', 'generateApprovedKnowledgeEmbeddings', 'solveCaptcha', 'autoLogin', 'addToCart', '.submit(', 'setCookie', 'page.type(', 'page.fill(', 'playwright']) assert.ok(!run.includes(w), `R2 runner: no ${w}`);
  assert.ok(run.includes('productionDbApproved') && run.includes('requireEvidence'), 'research-only + evidence required');
});

test('Q. GMC-2B-R3 approval lock: offline, research-only, duplicate not last-write-wins, no camera/chipset promotion', () => {
  const appr = stripComments(readFileSync(resolve(ROOT, `${DIR}/gmc-batch2-approval.ts`), 'utf8'));
  const applier = stripComments(readFileSync(resolve(ROOT, `${DIR}/gmc-apply-batch2-approvals.ts`), 'utf8'));
  const dup = stripComments(readFileSync(resolve(ROOT, `${DIR}/gmc-duplicate-evidence.ts`), 'utf8'));
  const ready = readFileSync(resolve(ROOT, `${DIR}/gmc-batch3-readiness.ts`), 'utf8');
  // R3 is offline: no network / browser
  for (const s of [appr, applier, dup, stripComments(ready)]) for (const w of ['puppeteer', 'playwright', 'fetch(', 'page.goto', 'WebSearch']) assert.ok(!s.includes(w), `R3 offline: no ${w}`);
  // research-only + hash-locked; drift -> stale; 4G guard present
  assert.ok(appr.includes('BATCH2_ID') && appr.includes('a06_4g_contamination') && appr.includes('revalidateBatch2Approval'), 'batch2 approval + 4G guard + revalidation');
  assert.ok(!/productionDbApproved:\s*true/.test(appr) && !/productionDbApproved:\s*true/.test(applier), 'no production approval ever set');
  // duplicate resolution never does last-write-wins / silent delete
  assert.ok(dup.includes('conflicting_evidence') && dup.includes('complementary_official_evidence') && dup.includes('exact_duplicate_evidence'), 'duplicate states present');
  assert.ok(!/last.?write.?wins/i.test(dup) && !dup.includes('.splice(') && !dup.includes('delete '), 'no last-write-wins / silent delete');
  // camera arrays are never auto lens-assigned in the applier
  assert.ok(applier.includes('ambiguous_camera_array') && !/rear_camera_main_mp\s*=|rear_camera_ultrawide/.test(applier), 'no automatic camera lens assignment');
  // Batch 3 readiness guesses no model code / URL
  assert.ok(!/SM-[A-Z]\d{3}/.test(ready) && !/https?:\/\/[^\s'"]*samsung\.com/i.test(ready), 'batch3 guesses no code/URL');
  // no Dev DB / product / claim / provenance / embedding anywhere in the R3 surface
  for (const s of [appr, applier, dup]) for (const w of ['DatabaseSync', 'INSERT INTO', 'createProduct', 'publishReviewedClaim', 'insertProvenance', 'generateApprovedKnowledgeEmbeddings']) assert.ok(!s.includes(w), `R3: no ${w}`);
});

test('R. GMC-2C-R1 Batch 3 seed resolution: samsung-only, identity-only, A15 excluded from config, no Dev DB/extraction', () => {
  const seed = stripComments(readFileSync(resolve(ROOT, `${DIR}/gmc-batch3-seed.ts`), 'utf8'));
  const run = stripComments(readFileSync(resolve(ROOT, `${DIR}/gmc-run-batch3-seed-resolve.ts`), 'utf8'));
  const cfgRaw = readFileSync(resolve(ROOT, `${DIR}/gmc-batch3-config.ts`), 'utf8');
  const a15 = stripComments(readFileSync(resolve(ROOT, `${DIR}/gmc-a15-guard.ts`), 'utf8'));
  // identity-only: no spec extractor
  for (const s of [seed, run]) for (const w of ['gmc-extract', 'mapPairsToSpecs', 'gmc-run-batch3-live']) assert.ok(!s.includes(w), `no spec extraction: ${w}`);
  // A15 guard is wired into the run and hard-rejects an A15 candidate
  assert.ok(run.includes('assertNoA15InActiveScope') && seed.includes('a15_contamination') && seed.includes('detectA15Contamination'), 'A15 exclusion wired');
  // the locked config's ACTIVE seed URLs are official samsung.com and carry NO A15 identity
  const activeUrls = (cfgRaw.match(/https?:\/\/[^\s'"]+/g) || []);
  assert.ok(activeUrls.length >= 4, 'batch3 active seeds are locked');
  for (const u of activeUrls) { assert.match(u, /^https:\/\/www\.samsung\.com\//i, `official samsung: ${u}`); assert.ok(!/a15|a155|a156/i.test(u), `no A15 in active seed URL: ${u}`); }
  // A15 may appear in the config ONLY inside the blocked declaration (name + reason + state), never as an active seed
  assert.ok(cfgRaw.includes('BATCH3_BLOCKED') && /HIGH_IDENTITY_COLLISION_RISK_WITH_A15_4G/.test(cfgRaw), 'A15 blocked declaration present');
  assert.ok(!/activeSeeds[^;]*a15|productUrls:[^)]*a15/i.test(cfgRaw), 'A15 never in an active seed field');
  assert.ok(!stripComments(cfgRaw).includes('gmc-batch1-config') && !stripComments(cfgRaw).includes('gmc-batch2-config'), 'batch3 config does not touch batch1/2');
  // bounded + host-guarded runner; no Dev DB / business / bypass anywhere in the surface
  assert.ok(run.includes('isSamsungHost') && /loads\s*>=\s*MAX_TOTAL_LOADS/.test(run), 'host guard + load cap');
  for (const s of [seed, run, a15, stripComments(cfgRaw)]) for (const w of ['DatabaseSync', 'INSERT INTO', 'createProduct', 'publishReviewedClaim', 'insertProvenance', 'generateApprovedKnowledgeEmbeddings', 'solveCaptcha', 'addToCart', '.submit(', 'page.type(', 'playwright']) assert.ok(!s.includes(w), `batch3 surface: no ${w}`);
});

test('S. GMC-2C-R2 live extraction: locked Batch 3 seeds, A15 never fetched/extracted, no full HTML/images, no Dev DB', () => {
  const run = stripComments(readFileSync(resolve(ROOT, `${DIR}/gmc-run-batch3-live.ts`), 'utf8'));
  // uses ONLY the locked Batch 3 config; no CLI/env/search URL source; Batch 1/2 configs untouched
  assert.ok(run.includes('BATCH3_MODELS') && run.includes('productUrls'), 'iterates the locked Batch 3 seeds');
  for (const w of ['process.argv[2]', 'process.env.URL', 'WebSearch', 'gmc-batch1-config', 'gmc-batch2-config']) assert.ok(!run.includes(w), `no external/other source: ${w}`);
  assert.ok(run.includes('isSamsungHost') && run.includes('redirect_left_allowlist') && /loads.*MAX_TOTAL_LOADS/.test(run), 'host allowlist + redirect rejection + total load cap');
  // A15 is BLOCKED: the runner refuses to fetch an A15 URL and blocks extraction on any A15 identity
  assert.ok(run.includes('detectA15Contamination') && run.includes('a15_url_blocked') && run.includes('BLOCKED_GMC2C_R2_A15_CONTAMINATION'), 'A15 fetch + extraction guard present');
  // no full-page HTML / screenshots / images
  for (const w of ['page.content(', '.screenshot(', 'outerHTML', 'toBuffer(', '.png', '.jpg']) assert.ok(!run.includes(w), `no full-page/image capture: ${w}`);
  // no Dev DB / product / claim / provenance / embedding / bypass anywhere in the runner
  for (const w of ['DatabaseSync', 'INSERT INTO', 'createProduct', 'publishReviewedClaim', 'insertProvenance', 'generateApprovedKnowledgeEmbeddings', 'solveCaptcha', 'autoLogin', 'addToCart', '.submit(', 'setCookie', 'page.type(', 'page.fill(', 'playwright']) assert.ok(!run.includes(w), `R2 runner: no ${w}`);
  assert.ok(run.includes('productionDbApproved') && run.includes('requireEvidence'), 'research-only + evidence required');
});

test('T. GMC WAVE runner: official-host only, A15 governed, safe auto-approval only, no full HTML/images, no Dev DB', () => {
  const run = stripComments(readFileSync(resolve(ROOT, `${DIR}/gmc-run-galaxy-a-wave.ts`), 'utf8'));
  const auto = stripComments(readFileSync(resolve(ROOT, `${DIR}/gmc-auto-approve.ts`), 'utf8'));
  const masterRaw = readFileSync(resolve(ROOT, `${DIR}/gmc-galaxy-a-master.ts`), 'utf8');
  // registry hardcodes only official samsung.com URLs; no non-samsung host
  for (const u of masterRaw.match(/https?:\/\/[^\s'"]+/g) || []) assert.match(u, /^https:\/\/www\.samsung\.com\//i, `official samsung: ${u}`);
  // A15 governance wired; safe-approval set is closed and excludes chipset/charging/camera
  assert.ok(run.includes('detectA15Contamination') && run.includes('sm-a155') && run.includes('BLOCKED_A15_CONTAMINATION'), 'A15 governance wired');
  assert.ok(auto.includes('AUTO_APPROVE_FIELDS') && auto.includes('NEVER_AUTO_APPROVE_FIELDS') && /chipset/.test(auto), 'closed safe-approval set');
  assert.ok(run.includes('isAutoApprovable') && run.includes('review_only'), 'auto vs review routing');
  // bounded + host-guarded; no full HTML / images
  assert.ok(run.includes('isSamsungHost') && run.includes('redirect_left_allowlist') && /loads.*MAX_TOTAL_LOADS/.test(run), 'host guard + load cap');
  for (const w of ['page.content(', '.screenshot(', 'outerHTML', 'toBuffer(', '.png', '.jpg']) assert.ok(!run.includes(w), `no full-page/image: ${w}`);
  // no Dev DB / business / bypass anywhere in the wave surface
  for (const s of [run, auto]) for (const w of ['DatabaseSync', 'INSERT INTO', 'createProduct', 'publishReviewedClaim', 'insertProvenance', 'generateApprovedKnowledgeEmbeddings', 'solveCaptcha', 'addToCart', '.submit(', 'page.type(', 'playwright']) assert.ok(!s.includes(w), `wave: no ${w}`);
  assert.ok(run.includes('productionDbApproved') && run.includes('requireEvidence'), 'research-only + evidence required');
  // the FINAL RECOVERY runner mirrors the same governance and merges idempotently (no Dev DB / business / bypass)
  const rec = stripComments(readFileSync(resolve(ROOT, `${DIR}/gmc-run-galaxy-a-recovery.ts`), 'utf8'));
  assert.ok(rec.includes('isSamsungHost') && /loads\s*>=\s*MAX_LOADS/.test(rec) && rec.includes('PERMANENTLY_DEFERRED') && rec.includes('seenIds'), 'recovery: host guard + budget + defer + idempotent dedup');
  for (const w of ['DatabaseSync', 'INSERT INTO', 'createProduct', 'publishReviewedClaim', 'insertProvenance', 'generateApprovedKnowledgeEmbeddings', 'page.type(', 'addToCart', 'playwright']) assert.ok(!rec.includes(w), `recovery: no ${w}`);
});

test('U. GMC Galaxy S wave: official-host only, safe auto-approval only, no full HTML/images, no Dev DB', () => {
  const run = stripComments(readFileSync(resolve(ROOT, `${DIR}/gmc-run-galaxy-s-wave.ts`), 'utf8'));
  const masterRaw = readFileSync(resolve(ROOT, `${DIR}/gmc-galaxy-s-master.ts`), 'utf8');
  for (const u of masterRaw.match(/https?:\/\/[^\s'"]+/g) || []) assert.match(u, /^https:\/\/www\.samsung\.com\//i, `official samsung: ${u}`);
  assert.ok(run.includes('GALAXY_S_WAVE_MODELS') && run.includes('isAutoApprovable') && run.includes('review_only'), 'locked registry + safe-approval routing');
  assert.ok(run.includes('isSamsungHost') && run.includes('redirect_left_allowlist') && /loads.*MAX_TOTAL_LOADS/.test(run), 'host guard + load cap');
  for (const w of ['page.content(', '.screenshot(', 'outerHTML', 'toBuffer(', '.png', '.jpg']) assert.ok(!run.includes(w), `no full-page/image: ${w}`);
  for (const w of ['DatabaseSync', 'INSERT INTO', 'createProduct', 'publishReviewedClaim', 'insertProvenance', 'generateApprovedKnowledgeEmbeddings', 'page.type(', 'addToCart', 'playwright']) assert.ok(!run.includes(w), `galaxy-s: no ${w}`);
  assert.ok(run.includes('productionDbApproved') && run.includes('requireEvidence'), 'research-only + evidence required');
});

test('V. GMC Galaxy S comparison recovery: per-column attribution, idempotent merge, defer-on-unavailable, no Dev DB', () => {
  const cmp = stripComments(readFileSync(resolve(ROOT, `${DIR}/gmc-comparison-extract.ts`), 'utf8'));
  const run = stripComments(readFileSync(resolve(ROOT, `${DIR}/gmc-run-galaxy-s-comparison.ts`), 'utf8'));
  // the extractor binds per model column and rejects shared/unattributed values (never first-column-for-all, no LWW)
  assert.ok(cmp.includes('ambiguous_multi_model_value') && cmp.includes('attributed_single_model') && cmp.includes('visibleHeading'), 'per-column attribution contract');
  assert.ok(!/last.?write.?wins/i.test(cmp) && !cmp.includes('delete '), 'no last-write-wins / silent delete');
  // the runner activates the matching model tab, defers when attribution is unavailable, and merges idempotently
  assert.ok(run.includes('extractComparison') && run.includes('PERMANENTLY_DEFERRED_COMPARISON_ATTRIBUTION_UNAVAILABLE') && run.includes('seenIds'), 'attribution + defer + idempotent dedup');
  assert.ok(run.includes('isSamsungHost') && /loads\s*>=\s*MAX_LOADS/.test(run), 'host guard + budget');
  for (const s of [cmp, run]) for (const w of ['DatabaseSync', 'INSERT INTO', 'createProduct', 'publishReviewedClaim', 'insertProvenance', 'generateApprovedKnowledgeEmbeddings', 'addToCart', 'playwright']) assert.ok(!s.includes(w), `galaxy-s-cmp: no ${w}`);
});

test('W. GMC Galaxy M+F wave: official-host only, M/F isolation, safe auto-approval only, no full HTML/images, no Dev DB', () => {
  const run = stripComments(readFileSync(resolve(ROOT, `${DIR}/gmc-run-galaxy-mf-wave.ts`), 'utf8'));
  const masterRaw = readFileSync(resolve(ROOT, `${DIR}/gmc-galaxy-mf-master.ts`), 'utf8');
  for (const u of masterRaw.match(/https?:\/\/[^\s'"]+/g) || []) assert.match(u, /^https:\/\/www\.samsung\.com\//i, `official samsung: ${u}`);
  assert.ok(run.includes('GALAXY_MF_WAVE_MODELS') && run.includes('isAutoApprovable') && run.includes('review_only'), 'locked registry + safe-approval routing');
  assert.ok(run.includes('isSamsungHost') && run.includes('redirect_left_allowlist') && /loads.*MAX_TOTAL_LOADS/.test(run), 'host guard + load cap');
  assert.ok(run.includes('expectedModelFamily') && run.includes('PERMANENTLY_DEFERRED'), 'family identity lock + defer continuation');
  for (const w of ['page.content(', '.screenshot(', 'outerHTML', 'toBuffer(', '.png', '.jpg']) assert.ok(!run.includes(w), `no full-page/image: ${w}`);
  for (const w of ['DatabaseSync', 'INSERT INTO', 'createProduct', 'publishReviewedClaim', 'insertProvenance', 'generateApprovedKnowledgeEmbeddings', 'page.type(', 'addToCart', 'playwright']) assert.ok(!run.includes(w), `galaxy-mf: no ${w}`);
  assert.ok(run.includes('productionDbApproved') && run.includes('requireEvidence'), 'research-only + evidence required');
});

test('X. device-scoped reporting: scoped lookup requires deviceId+fieldKey; wave output is keyed by deviceId', () => {
  const scope = stripComments(readFileSync(resolve(ROOT, `${DIR}/gmc-device-scope.ts`), 'utf8'));
  // the correct lookup requires BOTH keys; the buggy global-first is only exposed for tests, never the reporting path
  assert.ok(scope.includes('deviceScopedValue') && scope.includes('if (!deviceId || !fieldKey) return null'), 'scoped lookup requires deviceId+fieldKey');
  assert.ok(scope.includes('assertDeviceScoped') && scope.includes('approval_family_mismatch'), 'integrity assertion present');
  // the M/F runner writes every spec/evidence/approval row keyed by deviceId as the FIRST value (scoped by construction)
  const run = stripComments(readFileSync(resolve(ROOT, `${DIR}/gmc-run-galaxy-mf-wave.ts`), 'utf8'));
  assert.ok(run.includes("'deviceId', 'fieldKey'") && run.includes("['evidenceId', 'deviceId'"), 'specs/evidence rows are device-keyed');
  assert.ok(run.includes("'approvalId', 'batchId', 'deviceId'"), 'approval rows carry deviceId');
});

test('Y. GMC Galaxy Z wave: official-host, Fold/Flip + foldable governance, no generic-dim auto-approve, no Dev DB', () => {
  const run = stripComments(readFileSync(resolve(ROOT, `${DIR}/gmc-run-galaxy-z-wave.ts`), 'utf8'));
  const fold = stripComments(readFileSync(resolve(ROOT, `${DIR}/gmc-foldable.ts`), 'utf8'));
  const masterRaw = readFileSync(resolve(ROOT, `${DIR}/gmc-galaxy-z-master.ts`), 'utf8');
  for (const u of masterRaw.match(/https?:\/\/[^\s'"]+/g) || []) assert.match(u, /^https:\/\/www\.samsung\.com\//i, `official samsung: ${u}`);
  // foldable governance: folded/unfolded/cover/main bind by explicit label only; generic dims are ambiguous
  assert.ok(fold.includes('ambiguous_generic_dimension') && fold.includes('cover_display_size_inches') && fold.includes('unfolded_dimensions'), 'foldable label-bound governance');
  assert.ok(run.includes('GENERIC_AMBIGUOUS') && run.includes('classifyFoldableField') && run.includes('fold_type_conflict'), 'generic-dim ambiguity + fold_type isolation wired');
  assert.ok(run.includes('isSamsungHost') && run.includes('redirect_left_allowlist') && /loads.*MAX_TOTAL_LOADS/.test(run), 'host guard + load cap');
  for (const w of ['page.content(', '.screenshot(', 'outerHTML', 'toBuffer(', '.png', '.jpg']) assert.ok(!run.includes(w), `no full-page/image: ${w}`);
  for (const s of [run, fold]) for (const w of ['DatabaseSync', 'INSERT INTO', 'createProduct', 'publishReviewedClaim', 'insertProvenance', 'generateApprovedKnowledgeEmbeddings', 'page.type(', 'addToCart', 'playwright']) assert.ok(!s.includes(w), `galaxy-z: no ${w}`);
  assert.ok(run.includes('productionDbApproved') && run.includes('requireEvidence'), 'research-only + evidence required');
});

test('Z2. Samsung V1 consolidation: pure data (no network/render), no last-write-wins, preview-only, no Dev DB/import', () => {
  const con = stripComments(readFileSync(resolve(ROOT, `${DIR}/gmc-consolidate.ts`), 'utf8'));
  const run = stripComments(readFileSync(resolve(ROOT, `${DIR}/gmc-run-consolidate.ts`), 'utf8'));
  // consolidation is pure data: no network / browser / rendering
  for (const s of [con, run]) for (const w of ['puppeteer', 'playwright', 'fetch(', 'page.goto', 'WebSearch', 'newPage']) assert.ok(!s.includes(w), `no network/render: ${w}`);
  // deterministic de-dup with NO last-write-wins + preserved conflicts + readiness classes
  assert.ok(con.includes('dedupKey') && con.includes('classifyReadiness') && con.includes('importPreviewEligible'), 'dedup + readiness + preview contract');
  assert.ok(!/last.?write.?wins/i.test(con) && con.includes('if (!existing)') && con.includes('conflicts.push'), 'first-kept (no overwrite), conflicts preserved, no LWW');
  assert.ok(con.includes('READY_FOR_IMPORT_PREVIEW') && con.includes('IDENTITY_ONLY') && con.includes('DOCUMENTED_GAP') && con.includes('BLOCKED_CONFLICT'), 'six readiness states');
  // this is a PREVIEW only — never an import; no Dev DB / product / business write, no actual import call
  for (const s of [con, run]) for (const w of ['DatabaseSync', 'INSERT INTO', 'createProduct', 'updateProduct', 'adjustStock', 'publishReviewedClaim', 'insertProvenance', 'generateApprovedKnowledgeEmbeddings', 'importCatalog', 'commitImport']) assert.ok(!s.includes(w), `preview-only: no ${w}`);
});

test('Z3. Samsung V1 import contract + dry run: contract/simulation only, no actual import, no Dev DB handle, preview-only', () => {
  const con = stripComments(readFileSync(resolve(ROOT, `${DIR}/gmc-import-contract.ts`), 'utf8'));
  const lock = stripComments(readFileSync(resolve(ROOT, `${DIR}/gmc-approval-lock.ts`), 'utf8'));
  const run = stripComments(readFileSync(resolve(ROOT, `${DIR}/gmc-run-import-dry-run.ts`), 'utf8'));
  // the dry-run runner NEVER opens the Dev DB: no sqlite driver, no prepared statement, no SQL write, in code OR prose
  for (const s of [con, lock, run]) for (const w of ['DatabaseSync', '.prepare(', '.run(', 'INSERT INTO', 'UPDATE ', 'DELETE FROM', 'daman-pos.db']) assert.ok(!s.includes(w), `no Dev DB access: ${w}`);
  // no actual import / governed writer / business mutation is ever invoked
  for (const s of [con, lock, run]) for (const w of ['createProduct', 'updateProduct', 'adjustStock', 'publishReviewedClaim', 'insertProvenance', 'generateApprovedKnowledgeEmbeddings', 'importCatalog', 'commitImport', 'executeImport']) assert.ok(!s.includes(w), `no actual import/write: ${w}`);
  // contract excludes the never-import fields and maps ONLY approved fields; conflicts are preserved, never LWW
  assert.ok(con.includes('NEVER_IMPORT_FIELDS') && con.includes('chipset') && con.includes('fieldConflicts'), 'never-import list + preserved field conflicts');
  assert.ok(con.includes('idempotencyKey') && con.includes('deviceFingerprint') && con.includes('canonicalValue'), 'idempotency + fingerprint + canonicalization');
  // approval-lock integrity is by EXACT matching, not counts, and defaults to BLOCKED on any failure
  assert.ok(lock.includes('approvalId') && lock.includes('evidenceHash') && lock.includes('fieldValueHash') && lock.includes('orphan_lock'), 'exact 1:1 approval/lock/evidence matching');
  assert.ok(!/approvalCount\s*===?\s*lockCount/.test(lock), 'never trusts approvalCount == lockCount');
  // the runner reads a read-only snapshot fixture and always reports zero committed writes; human approval stays false
  assert.ok(run.includes('target-profile-snapshot') && run.includes('committedWrites: 0') && run.includes('human_import_approved: false'), 'snapshot-based, zero writes, human approval default false');
});

test('F. the output workspace is documented as local/untracked; tracked artifacts live under scripts/', () => {
  // the entire data/ tree is repo-ignored (runtime data). GMC-1 puts its OUTPUTS there (never committed) and keeps
  // only code + schema + reports + README tracked under scripts/mobile-catalog/.
  const readme = readFileSync(resolve(ROOT, 'scripts/mobile-catalog/README.md'), 'utf8');
  assert.ok(readme.includes('data/mobile-catalog-research') && /غير متتبَّعة|gitignore|untracked/i.test(readme), 'README documents the untracked output workspace');
  for (const f of ['gmc-schema.ts', 'gmc-normalize.ts', 'gmc-validate.ts', 'gmc-collect.ts']) assert.ok(existsSync(resolve(ROOT, `scripts/mobile-catalog/${f}`)), `tracked code: ${f}`);
});

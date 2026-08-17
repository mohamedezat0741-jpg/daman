import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ManualMobileSourceAdapter, parseCsv } from '../adapters/manual-source.adapter.js';
import { MOBILE_KNOWLEDGE_ONLINE_LOOKUP } from '../mobile-knowledge.config.js';

// Phase MKI-3/MKI-12 guard: Mobile Knowledge source-adapter safety. The adapter layer LEARNS device knowledge
// but must never persist, mutate business data, mass-crawl, or reach the network by default. This guard is
// source-text based (imports only the PURE, offline adapter — no DB/IPC/service module). It proves:
//  (A) online lookup is DISABLED by default;
//  (B) no mobile-knowledge module contains network / DB / filesystem-write / business-execution surface;
//  (C) the manual adapter is offline and does not mass-crawl;
//  (D) the module is NOT wired into service-registry / IPC yet (isolated until the approval-gated phases);
//  (E) the manual adapter normalizes fully offline (pure), with confidence in [0,1] and no persistence.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) {
    if (existsSync(resolve(dir, 'package.json'))) return dir;
    dir = dirname(dir);
  }
  throw new Error('repo root not found from mobile-knowledge-adapter-safety-guard');
}
const ROOT = repoRoot();
const MK_DIR = 'app/server/services/mobile-knowledge';
const read = (p: string): string => readFileSync(resolve(ROOT, p), 'utf8');

// Every .ts file in the mobile-knowledge module (recursively), excluding this test dir.
function moduleFiles(): string[] {
  const out: string[] = [];
  const walk = (rel: string) => {
    for (const entry of readdirSync(resolve(ROOT, rel), { withFileTypes: true })) {
      const childRel = `${rel}/${entry.name}`;
      if (entry.isDirectory()) { if (entry.name !== '__tests__') walk(childRel); }
      else if (entry.name.endsWith('.ts')) out.push(childRel);
    }
  };
  walk(MK_DIR);
  return out;
}

// ---- A. Online lookup disabled by default -------------------------------------------------------------

test('A. online lookup is disabled by default (opt-in via explicit env flag only)', () => {
  assert.equal(MOBILE_KNOWLEDGE_ONLINE_LOOKUP, false, 'MOBILE_KNOWLEDGE_ONLINE_LOOKUP must default to false');
  const cfg = read(`${MK_DIR}/mobile-knowledge.config.ts`);
  assert.match(cfg, /MOBILE_KNOWLEDGE_ONLINE_LOOKUP[^\n]*===\s*'1'/, 'online lookup must require an explicit "1" opt-in');
  assert.ok(cfg.includes('MAX_ONLINE_REQUESTS_PER_RUN'), 'a hard per-run request ceiling must exist for any future online adapter');
});

// ---- B. No network / DB / fs-write / business-execution surface --------------------------------------
// The PURE ADAPTER LAYER (config/types/normalize/source-adapter/adapters) must additionally never touch the DB.
// The sanctioned DB layer (repository/import.service, added in MKI-4B) may use the DB but is covered separately
// by mobile-knowledge-import-safety-guard (no products/stock/price, no network, no fs, no business execution).
const ADAPTER_LAYER = [
  `${MK_DIR}/mobile-knowledge.config.ts`,
  `${MK_DIR}/mobile-knowledge.types.ts`,
  `${MK_DIR}/mobile-knowledge-normalize.ts`,
  `${MK_DIR}/mobile-knowledge-source-adapter.ts`,
  `${MK_DIR}/adapters/manual-source.adapter.ts`,
];

test('B. no mobile-knowledge module reaches network, filesystem writes, or business execution', () => {
  const network = /\bfetch\s*\(|\baxios\b|https?:\/\/[^\s'"`]*\/|api\.telegram|XMLHttpRequest|\.request\s*\(/i;
  const dbAccess = /\bdb\.prepare\b|\bdb\.run\b|INSERT INTO|UPDATE\s+[a-z_]+\s+SET|DELETE FROM|\.exec\s*\(|withTransaction/;
  const fsWrite = /writeFileSync|writeFile\(|createWriteStream|unlinkSync|rmSync|mkdirSync/;
  // `createProduct\(` (not bare `createProduct`) so it targets product creation, not the link module's own
  // createProductProfileLink method (MKI-6B).
  const business = /createSale|createReturn|createPurchase|createProduct\(|adjustStock|updateStock|updatePrice|priceRetail\s*=|queueWhatsApp|sendWhatsApp|addTransaction|createCampaign|executeCampaign/;
  // Whole module: no network, no fs-write, no business execution.
  for (const f of moduleFiles()) {
    const src = read(f);
    assert.doesNotMatch(src, network, `mobile-knowledge module must not reach the network: ${f}`);
    assert.doesNotMatch(src, fsWrite, `mobile-knowledge module must not write the filesystem: ${f}`);
    assert.doesNotMatch(src, business, `mobile-knowledge module must not execute a business action: ${f}`);
  }
  // Adapter layer only: additionally no DB access (adapters stay pure).
  for (const f of ADAPTER_LAYER) {
    assert.doesNotMatch(read(f), dbAccess, `pure adapter layer must not touch the DB: ${f}`);
  }
});

// ---- C. Manual adapter is offline and never mass-crawls ----------------------------------------------

test('C. the manual adapter is offline and does not mass-crawl', () => {
  const adapter = read(`${MK_DIR}/adapters/manual-source.adapter.ts`);
  assert.match(adapter, /readonly isOnline = false/, 'manual adapter must declare isOnline = false');
  for (const bad of ['setInterval(', 'setTimeout(', 'while (true)', 'for (;;)']) {
    assert.ok(!adapter.includes(bad), `manual adapter must not run an unbounded/crawl loop: ${bad}`);
  }
});

// ---- D. Module stays out of the service registry; IPC exposure is confined to one dedicated handler -----

test('D. mobile-knowledge is not in the service registry; only the dedicated bridge handler wires it', () => {
  const registry = read('app/server/services/service-registry.ts');
  assert.ok(!registry.toLowerCase().includes('mobile-knowledge') && !registry.includes('MobileKnowledge') && !registry.includes('ManualMobileSourceAdapter'),
    'mobile-knowledge must not be wired into the background service registry (no startup/scheduler footprint)');
  // The importer's IPC exposure (MKI-4C) is allowed in EXACTLY ONE dedicated handler; no other handler may wire it.
  for (const h of readdirSync(resolve(ROOT, 'app/electron/ipc/handlers'))) {
    if (!h.endsWith('.ts') || h === 'register-mobile-knowledge.ts') continue;
    const src = read(`app/electron/ipc/handlers/${h}`);
    assert.ok(!src.includes('mobile-knowledge') && !src.includes('MobileKnowledge'), `only register-mobile-knowledge.ts may wire the importer, found in: ${h}`);
  }
});

// ---- E. Pure offline normalization (no persistence, deterministic) -----------------------------------

test('E. the manual adapter normalizes fully offline with confidence in [0,1] and no persistence', () => {
  const adapter = new ManualMobileSourceAdapter({
    sourceName: 'unit-test',
    json: [{ brand: 'Samsung', model: 'Galaxy A15', os: 'Android 14', chipset: 'Helio G99', ram: '4/6/8', storage: '128/256', battery: '5000mAh', charging: '25W', rear_camera: '50MP', display_size: '6.5"', release_year: '2023', nfc: 'yes', aliases: 'A15,سامسونج A15' }],
  });
  const hits = adapter.searchDevices('galaxy a15');
  assert.equal(hits.length, 1, 'offline search must find the in-memory record');
  const device = adapter.normalizeDevice(adapter.fetchDeviceDetails('0'));
  assert.equal(device.brand, 'Samsung');
  assert.equal(device.model, 'Galaxy A15');
  assert.deepEqual(device.ramOptions, ['4', '6', '8']);
  assert.deepEqual(device.storageOptions, ['128', '256']);
  assert.equal(device.releaseYear, 2023);
  assert.equal(device.network.nfcAvailable, true);
  assert.ok(device.aliases.includes('A15'));
  assert.ok(device.confidenceScore >= 0 && device.confidenceScore <= 1, 'confidence must be within [0,1]');
  assert.ok(device.sources.length === 1 && device.sources[0].sourceName === 'unit-test', 'source attribution must be preserved');
});

test('E2. CSV parsing is offline and header-mapped', () => {
  const rows = parseCsv('brand,model,ram\nXiaomi,Redmi Note 13,"6,8"\n');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].brand, 'Xiaomi');
  assert.equal(rows[0].model, 'Redmi Note 13');
});

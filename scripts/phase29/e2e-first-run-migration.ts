import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { assert, assertEqual, bootstrapIsolatedEnv, printSuccess } from './_helpers.js';

const { tempRoot } = bootstrapIsolatedEnv('daman-phase29-first-run-migration');

const dataDir = process.env.DAMAN_DATA_DIR!;
const dbPath = process.env.DAMAN_DB_PATH!;
const migrationsDir = path.resolve('app/server/db/migrations');

function applyMigrationsUpTo(dbFilePath: string, maxFileInclusive: string) {
  fs.mkdirSync(path.dirname(dbFilePath), { recursive: true });
  const legacyDb = new DatabaseSync(dbFilePath);
  try {
    legacyDb.exec(`
      CREATE TABLE IF NOT EXISTS _migrations (
        file_name TEXT PRIMARY KEY,
        applied_at TEXT NOT NULL
      );
    `);

    const migrationFiles = fs.readdirSync(migrationsDir)
      .filter((name) => name.endsWith('.sql'))
      .sort()
      .filter((name) => name <= maxFileInclusive);

    for (const file of migrationFiles) {
      const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
      legacyDb.exec(sql);
      legacyDb.prepare(`INSERT OR REPLACE INTO _migrations (file_name, applied_at) VALUES (?, ?)`)
        .run(file, new Date().toISOString());
    }

    return migrationFiles;
  } finally {
    legacyDb.close();
  }
}

async function run() {
  assert(!fs.existsSync(dataDir), 'isolated data dir must not exist before first run');

  const { SystemService } = await import('../../app/server/services/system.service.js');
  const { db } = await import('../../app/server/db/database.js');

  const system = new SystemService();
  const firstRun = system.ensureInitialized();

  assert('migrations' in firstRun, 'first run must return migration metadata');
  assert(fs.existsSync(dataDir), 'first run must create data dir');
  assert(fs.existsSync(dbPath), 'first run must create sqlite db');
  assertEqual(firstRun.coreSeedReady, true, 'first run must seed core operational data');
  assertEqual(firstRun.migrations.available >= 38, true, 'first run must see all migrations');
  assertEqual(firstRun.migrations.applied >= 38, true, 'first run must apply all migrations on empty environment');

  const usersCount = Number((db.prepare(`SELECT COUNT(*) as count FROM users`).get() as { count: number }).count);
  const walletsCount = Number((db.prepare(`SELECT COUNT(*) as count FROM wallets`).get() as { count: number }).count);
  const productsCount = Number((db.prepare(`SELECT COUNT(*) as count FROM products`).get() as { count: number }).count);
  assert(usersCount >= 2, 'first run must seed users');
  assert(walletsCount >= 2, 'first run must seed wallets');
  assert(productsCount >= 3, 'first run must seed products');

  const firstRunSnapshot = {
    usersCount,
    walletsCount,
    productsCount,
    tablesCount: firstRun.tables.length
  };

  // Close the live DB handle before deleting the data dir; otherwise Windows throws
  // EBUSY trying to unlink the still-open sqlite file.
  const { reopenDb, closeDb, db: liveDb } = await import('../../app/server/db/database.js');
  closeDb();

  // Simulate legacy DB before migration 038.
  fs.rmSync(dataDir, { recursive: true, force: true });
  const legacyApplied = applyMigrationsUpTo(dbPath, '037_product_media_gallery.sql');

  closeDb();
  reopenDb();

  // Insert only the FK targets the legacy product_marketing_assets row needs (products + users),
  // instead of full runSeed() — runSeed now seeds staff (migration 051), which does not exist in
  // this pre-038 (<=037) legacy schema. repairDatabase() below applies 038+ and backfills.
  const fixtureNow = new Date().toISOString();
  liveDb.prepare(`
    INSERT OR IGNORE INTO users (id, username, full_name, password_hash, created_at)
    VALUES (?, ?, ?, ?, ?)
  `).run('user-admin', 'admin', 'Admin', 'x', fixtureNow);
  liveDb.prepare(`
    INSERT OR IGNORE INTO products (id, sku, name, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?)
  `).run('prod-phone', 'SKU-PHONE-001', 'هاتف', fixtureNow, fixtureNow);

  const legacyAssetId = crypto.randomUUID();
  liveDb.prepare(`
    INSERT INTO product_marketing_assets (
      id, product_id, asset_path, asset_kind, is_primary, created_at, created_by, sort_order, thumbnail_path, duration_seconds
    ) VALUES (?, ?, ?, 'image', 1, ?, ?, 0, NULL, NULL)
  `).run(legacyAssetId, 'prod-phone', path.join(dataDir, 'legacy-media', 'hero.jpg'), new Date().toISOString(), 'user-admin');

  // Use a fresh SystemService so this.initialized is false; otherwise repairDatabase()
  // short-circuits ensureCoreInitialized() and skips applying the pending (038+) migrations
  // on this legacy <=037 db, then getHealthSummary() counts the not-yet-created staff table.
  const migrationResult = new SystemService().repairDatabase();
  assertEqual(migrationResult.migrations.applied >= 1, true, 'repair must apply pending migration(s) on legacy db');

  const migratedAsset = liveDb.prepare(`
    SELECT variant_type as variantType, variant_value as variantValue, caption, marketing_note as marketingNote
    FROM product_marketing_assets
    WHERE id = ?
  `).get(legacyAssetId) as { variantType: string; variantValue: string | null; caption: string | null; marketingNote: string | null } | undefined;

  assert(migratedAsset, 'legacy asset row must survive migration');
  assertEqual(migratedAsset.variantType, 'general', 'migration 038 must backfill default variant_type');
  assertEqual(migratedAsset.variantValue, null, 'migration 038 must preserve null variant_value by default');
  assertEqual(migratedAsset.caption, null, 'migration 038 must preserve null caption by default');
  assertEqual(migratedAsset.marketingNote, null, 'migration 038 must preserve null marketing_note by default');

  const appliedAfterRepair = liveDb.prepare(`SELECT COUNT(*) as count FROM _migrations`).get() as { count: number };
  assertEqual(appliedAfterRepair.count, fs.readdirSync(migrationsDir).filter((name) => name.endsWith('.sql')).length, 'repair must bring legacy db to latest migration count');

  printSuccess('Phase 29 first-run + migration drill', {
    tempRoot,
    firstRunSnapshot,
    legacyMigrationsApplied: legacyApplied.length,
    migrationsAfterRepair: appliedAfterRepair.count,
    migratedAssetId: legacyAssetId
  });
}

await run();

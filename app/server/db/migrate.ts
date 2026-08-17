import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db, withTransaction } from './database.js';

function getMigrationsDir() {
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  return path.join(currentDir, 'migrations');
}

function isDuplicateColumnError(error: unknown) {
  return error instanceof Error && /duplicate column name/i.test(error.message);
}

function splitSqlStatements(sql: string) {
  return sql
    .split(/;\s*(?:\r?\n|$)/g)
    .map((statement) => statement.trim())
    .filter(Boolean);
}

function execMigrationSql(sql: string) {
  try {
    db.exec(sql);
    return;
  } catch (error) {
    if (!isDuplicateColumnError(error) && !/cannot start a transaction within a transaction/i.test(String(error))) {
      throw error;
    }
  }

  for (const statement of splitSqlStatements(sql)) {
    const normalized = statement.trim().toUpperCase();
    if (
      normalized === 'BEGIN' ||
      normalized === 'COMMIT' ||
      normalized === 'ROLLBACK' ||
      normalized.startsWith('SAVEPOINT') ||
      normalized.startsWith('RELEASE')
    ) {
      continue;
    }

    try {
      db.exec(statement);
    } catch (error) {
      if (!isDuplicateColumnError(error)) throw error;
    }
  }
}

export function runMigrations() {
  db.prepare(`
    CREATE TABLE IF NOT EXISTS _migrations (
      file_name TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL
    )
  `).run();

  // Normalization: if an older temporary migration name was applied (999...),
  // and we now ship a normalized file name (087_telegram_runtime_observer.sql),
  // replace the record so history remains consistent and the new file is not reapplied.
  try {
    const has999 = db.prepare(`SELECT 1 FROM _migrations WHERE file_name = ?`).get('999_add_telegram_observer.sql');
    const has087 = db.prepare(`SELECT 1 FROM _migrations WHERE file_name = ?`).get('087_telegram_runtime_observer.sql');
    const migrationsDir = getMigrationsDir();
    const file087Exists = fs.existsSync(path.join(migrationsDir, '087_telegram_runtime_observer.sql'));
    if (has999 && !has087 && file087Exists) {
      // safely rename the record
      withTransaction(() => {
        db.prepare(`UPDATE _migrations SET file_name = ? WHERE file_name = ?`).run('087_telegram_runtime_observer.sql', '999_add_telegram_observer.sql');
      });
    }
  } catch {
    // swallow normalization errors - migrations should continue normally
  }

  const migrationsDir = getMigrationsDir();
  const files = fs.readdirSync(migrationsDir).filter((name) => name.endsWith('.sql')).sort();

  let applied = 0;
  for (const file of files) {
    const exists = db.prepare(`SELECT 1 FROM _migrations WHERE file_name = ?`).get(file);
    if (exists) continue;

    const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
    withTransaction(() => {
      execMigrationSql(sql);
      db.prepare(`INSERT INTO _migrations (file_name, applied_at) VALUES (?, ?)`).run(file, new Date().toISOString());
    });
    applied += 1;
  }

  return { applied, available: files.length };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = runMigrations();
  console.log(`Applied ${result.applied} new migration(s). Total available: ${result.available}.`);
}

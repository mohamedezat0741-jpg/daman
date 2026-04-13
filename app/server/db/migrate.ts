import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db, withTransaction } from './database.js';

function getMigrationsDir() {
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  return path.join(currentDir, 'migrations');
}

export function runMigrations() {
  db.prepare(`
    CREATE TABLE IF NOT EXISTS _migrations (
      file_name TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL
    )
  `).run();

  const migrationsDir = getMigrationsDir();
  const files = fs.readdirSync(migrationsDir).filter((name) => name.endsWith('.sql')).sort();

  let applied = 0;
  for (const file of files) {
    const exists = db.prepare(`SELECT 1 FROM _migrations WHERE file_name = ?`).get(file);
    if (exists) continue;

    const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
    withTransaction(() => {
      db.exec(sql);
      db.prepare(`INSERT INTO _migrations (file_name, applied_at) VALUES (?, ?)`).run(file, new Date().toISOString());
    });
    applied += 1;
  }

  return { applied, available: files.length };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const result = runMigrations();
  console.log(`Applied ${result.applied} new migration(s). Total available: ${result.available}.`);
}

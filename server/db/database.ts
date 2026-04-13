import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

let resolvedDataDir: string | null = null;
let singletonDb: DatabaseSync | null = null;
let transactionDepth = 0;

export function getDataDir() {
  if (resolvedDataDir) return resolvedDataDir;
  const preferred = process.env.DAMAN_DATA_DIR?.trim();
  resolvedDataDir = preferred ? path.resolve(preferred) : path.join(process.cwd(), 'data');
  fs.mkdirSync(resolvedDataDir, { recursive: true });
  return resolvedDataDir;
}

export function getDatabasePath() {
  const explicit = process.env.DAMAN_DB_PATH?.trim();
  if (explicit) {
    const full = path.resolve(explicit);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    return full;
  }
  return path.join(getDataDir(), 'daman-pos.db');
}

export function getDb() {
  if (!singletonDb) {
    singletonDb = new DatabaseSync(getDatabasePath());
    singletonDb.exec('PRAGMA foreign_keys = ON;');
    singletonDb.exec('PRAGMA journal_mode = WAL;');
    singletonDb.exec('PRAGMA busy_timeout = 5000;');
  }
  return singletonDb;
}

export const db = new Proxy({} as DatabaseSync, {
  get(_target, prop) {
    const value = Reflect.get(getDb() as unknown as object, prop);
    return typeof value === 'function' ? value.bind(getDb()) : value;
  },
  set(_target, prop, value) {
    return Reflect.set(getDb() as unknown as object, prop, value);
  }
}) as DatabaseSync;

export function withTransaction<T>(work: () => T): T {
  const sqlite = getDb();
  const nested = transactionDepth > 0;
  const savepointName = `sp_${transactionDepth + 1}`;

  if (nested) {
    sqlite.exec(`SAVEPOINT ${savepointName};`);
  } else {
    sqlite.exec('BEGIN IMMEDIATE;');
  }

  transactionDepth += 1;
  try {
    const result = work();
    transactionDepth -= 1;
    if (nested) {
      sqlite.exec(`RELEASE SAVEPOINT ${savepointName};`);
    } else {
      sqlite.exec('COMMIT;');
    }
    return result;
  } catch (error) {
    transactionDepth = Math.max(0, transactionDepth - 1);
    if (nested) {
      sqlite.exec(`ROLLBACK TO SAVEPOINT ${savepointName};`);
      sqlite.exec(`RELEASE SAVEPOINT ${savepointName};`);
    } else {
      sqlite.exec('ROLLBACK;');
    }
    throw error;
  }
}

export function closeDb() {
  if (transactionDepth > 0) throw new Error('لا يمكن إغلاق قاعدة البيانات أثناء وجود transaction مفتوح');
  try {
    getDb().close();
  } catch {
    // ignore repeated close attempts
  }
}

export function reopenDb() {
  try {
    getDb().open();
  } catch {
    singletonDb = new DatabaseSync(getDatabasePath());
    singletonDb.exec('PRAGMA foreign_keys = ON;');
    singletonDb.exec('PRAGMA journal_mode = WAL;');
    singletonDb.exec('PRAGMA busy_timeout = 5000;');
  }
  transactionDepth = 0;
  return getDb();
}


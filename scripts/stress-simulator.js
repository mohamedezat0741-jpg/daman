import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '..');
const dbPath = process.env.DAMAN_DB_PATH?.trim()
  ? path.resolve(process.env.DAMAN_DB_PATH)
  : path.join(projectRoot, 'data', 'daman-pos.db');

if (!fs.existsSync(dbPath)) {
  console.error(`Database not found: ${dbPath}`);
  process.exit(1);
}

const db = new DatabaseSync(dbPath, { readOnly: true });
const iterations = Number(process.env.STRESS_ITERATIONS ?? 250);
const startedAt = Date.now();

const permissionCountStmt = db.prepare('SELECT COUNT(*) as count FROM permissions');
const roleMatrixStmt = db.prepare(`
  SELECT r.code as roleCode, COUNT(rp.permission_id) as directCount
  FROM roles r
  LEFT JOIN role_permissions rp ON rp.role_id = r.id
  GROUP BY r.id, r.code
  ORDER BY r.code ASC
`);
const auditStmt = db.prepare('SELECT COUNT(*) as count FROM audit_logs');
const walletStmt = db.prepare('SELECT COUNT(*) as count FROM wallet_transactions');

for (let i = 0; i < iterations; i += 1) {
  permissionCountStmt.get();
  roleMatrixStmt.all();
  auditStmt.get();
  walletStmt.get();
}

const elapsedMs = Date.now() - startedAt;
console.log(JSON.stringify({ ok: true, iterations, elapsedMs, avgMsPerIteration: Number((elapsedMs / iterations).toFixed(2)) }, null, 2));
db.close();

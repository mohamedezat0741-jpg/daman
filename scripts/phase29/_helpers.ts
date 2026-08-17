import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

export function assertEqual<T>(actual: T, expected: T, message: string) {
  if (actual !== expected) {
    throw new Error(`${message}. expected=${String(expected)} actual=${String(actual)}`);
  }
}

export function assertApprox(actual: number, expected: number, message: string, epsilon = 0.0001) {
  if (Math.abs(Number(actual) - Number(expected)) > epsilon) {
    throw new Error(`${message}. expected=${expected} actual=${actual}`);
  }
}

export function bootstrapIsolatedEnv(prefix: string) {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), `${prefix}-`));
  process.env.DAMAN_DATA_DIR = path.join(tempRoot, 'data');
  process.env.DAMAN_DB_PATH = path.join(tempRoot, 'data', 'daman-pos.db');
  return { tempRoot };
}

export async function initCore() {
  const { SystemService } = await import('../../app/server/services/system.service.js');
  const result = new SystemService().ensureInitialized();
  assert(result.coreSeedReady, 'core seed was not prepared');
  return result;
}

export async function getDb() {
  const { db } = await import('../../app/server/db/database.js');
  return db;
}

export async function openShiftForE2E(opts?: { staffId?: string; cashboxId?: string; openingAmount?: number; actorUserId?: string; testMode?: boolean }) {
  const { ShiftEngineService } = await import('../../app/server/services/shift-engine.service.js');
  return new ShiftEngineService().openShift({
    staffId: opts?.staffId ?? 'staff-1',
    cashboxId: opts?.cashboxId ?? 'cashbox-main',
    openingAmount: opts?.openingAmount ?? 0,
    actorUserId: opts?.actorUserId ?? 'user-admin',
    testMode: opts?.testMode ?? true
  });
}

export async function getReportsOverview() {
  const { QueryService } = await import('../../app/server/services/query.service.js');
  return new QueryService().getReportsOverview();
}

export async function assertFinancialConsistency(label: string) {
  const consistency = (await getReportsOverview()).consistency;
  assertEqual(Boolean(consistency.allConsistent), true, `${label}: financial consistency must stay green`);
  assertApprox(Number(consistency.mismatchCount ?? 0), 0, `${label}: financial mismatch count must be zero`);
  return consistency;
}

export function printSuccess(label: string, payload: Record<string, unknown>) {
  console.log(`${label} passed.`, payload);
}

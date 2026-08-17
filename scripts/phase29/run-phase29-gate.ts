import { spawnSync } from 'node:child_process';

type Step = { name: string; command: string };
type StepResult = { name: string; ok: boolean; status: number | null; signal: NodeJS.Signals | null; durationMs: number };

const steps: Step[] = [
  { name: 'lint', command: 'node scripts/check-runtime.mjs && node scripts/run-tsc.mjs --noEmit -p tsconfig.server.json && node scripts/run-tsc.mjs --noEmit -p tsconfig.electron.json' },
  { name: 'verify:roles', command: 'node scripts/check-runtime.mjs && node scripts/run-tsx.mjs scripts/phase29/role-verification.ts' },
  { name: 'verify:auth', command: 'node scripts/check-runtime.mjs && node scripts/run-tsx.mjs scripts/phase29/authorization-hardening.ts' },
  { name: 'verify:matrix', command: 'node scripts/check-runtime.mjs && node scripts/run-tsx.mjs scripts/phase29/authorization-matrix.ts' },
  { name: 'verify:frontend-auth', command: 'node scripts/check-runtime.mjs && node scripts/run-tsx.mjs scripts/phase29/frontend-auth-review.mjs' },
  { name: 'verify:permissions:canonical', command: 'node scripts/check-runtime.mjs && node scripts/run-tsx.mjs scripts/phase29/permission-canonicalization.ts' },
  { name: 'verify:audit-normalization', command: 'node scripts/check-runtime.mjs && node scripts/run-tsx.mjs scripts/phase29/audit-normalization-review.mjs' },
  { name: 'verify:statement-clarity', command: 'node scripts/phase29/statement-clarity-review.mjs' },
  { name: 'regression', command: 'node scripts/check-runtime.mjs && node scripts/run-tsx.mjs scripts/regression.ts' },
  { name: 'e2e:repair-financial', command: 'node scripts/check-runtime.mjs && node scripts/run-tsx.mjs scripts/phase29/e2e-repair-financial-flow.ts' },
  { name: 'e2e:customer-ledger', command: 'node scripts/check-runtime.mjs && node scripts/run-tsx.mjs scripts/phase29/e2e-customer-ledger-flow.ts' },
  { name: 'e2e:supplier-ledger', command: 'node scripts/check-runtime.mjs && node scripts/run-tsx.mjs scripts/phase29/e2e-supplier-ledger-flow.ts' },
  { name: 'e2e:adjustment-reconciliation', command: 'node scripts/check-runtime.mjs && node scripts/run-tsx.mjs scripts/phase29/e2e-adjustment-reconciliation-flow.ts' },
  { name: 'e2e:statement-golden', command: 'node scripts/check-runtime.mjs && node scripts/run-tsx.mjs scripts/phase29/e2e-statement-golden.ts' },
  { name: 'e2e:critical', command: 'node scripts/check-runtime.mjs && node scripts/run-tsx.mjs scripts/phase29/e2e-critical-flows.ts' },
  { name: 'e2e:backup-restore', command: 'node scripts/check-runtime.mjs && node scripts/run-tsx.mjs scripts/phase29/e2e-backup-restore.ts' },
  { name: 'audit:data-consistency', command: 'node scripts/check-runtime.mjs && node scripts/run-tsx.mjs scripts/phase29/data-consistency-audit.ts' },
  { name: 'e2e:first-run-migration', command: 'node scripts/check-runtime.mjs && node scripts/run-tsx.mjs scripts/phase29/e2e-first-run-migration.ts' },
  { name: 'smoke', command: 'node scripts/check-runtime.mjs && node scripts/run-tsx.mjs scripts/smoke.ts' },
  { name: 'build', command: 'node scripts/check-runtime.mjs && node scripts/run-vite.mjs build && node scripts/run-tsc.mjs -p tsconfig.server.json && node scripts/sync-assets.mjs server && node scripts/run-tsc.mjs -p tsconfig.electron.json && node scripts/sync-assets.mjs electron' },
];

function runStep(step: Step): StepResult {
  const startedAt = Date.now();
  const isWindows = process.platform === 'win32';
  const command = isWindows ? 'cmd.exe' : 'bash';
  const args = isWindows ? ['/d', '/s', '/c', step.command] : ['-lc', step.command];
  const result = spawnSync(command, args, {
    stdio: 'inherit',
    env: process.env,
  });
  return {
    name: step.name,
    ok: result.status === 0,
    status: result.status,
    signal: result.signal,
    durationMs: Date.now() - startedAt,
  };
}

const suiteStartedAt = Date.now();
const results: StepResult[] = [];
for (const step of steps) {
  console.log(`\n[phase29] starting ${step.name}`);
  const result = runStep(step);
  results.push(result);
  if (!result.ok) {
    console.error(`\n[phase29] FAILED at ${step.name} (exit=${String(result.status)} signal=${String(result.signal)})`);
    console.error(JSON.stringify({ allPassed: false, failedStep: step.name, durationMs: Date.now() - suiteStartedAt, results }, null, 2));
    process.exit(result.status ?? 1);
  }
}
console.log(JSON.stringify({ allPassed: true, durationMs: Date.now() - suiteStartedAt, stepCount: results.length, results }, null, 2));

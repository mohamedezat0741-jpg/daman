import { spawnSync } from 'node:child_process';

type Step = { name: string; command: string };
type StepResult = { name: string; ok: boolean; status: number | null; signal: NodeJS.Signals | null; durationMs: number };

const steps: Step[] = [
  { name: 'lint', command: 'node scripts/check-runtime.mjs && node scripts/run-tsc.mjs --noEmit -p tsconfig.server.json && node scripts/run-tsc.mjs --noEmit -p tsconfig.electron.json' },
  { name: 'regression', command: 'node scripts/check-runtime.mjs && node scripts/run-tsx.mjs scripts/regression.ts' },
  { name: 'e2e:critical', command: 'node scripts/check-runtime.mjs && node scripts/run-tsx.mjs scripts/phase29/e2e-critical-flows.ts' },
  { name: 'e2e:backup-restore', command: 'node scripts/check-runtime.mjs && node scripts/run-tsx.mjs scripts/phase29/e2e-backup-restore.ts' },
  { name: 'audit:data-consistency', command: 'node scripts/check-runtime.mjs && node scripts/run-tsx.mjs scripts/phase29/data-consistency-audit.ts' },
  { name: 'e2e:first-run-migration', command: 'node scripts/check-runtime.mjs && node scripts/run-tsx.mjs scripts/phase29/e2e-first-run-migration.ts' },
  { name: 'smoke', command: 'node scripts/check-runtime.mjs && node scripts/run-tsx.mjs scripts/smoke.ts' },
  { name: 'build', command: 'node scripts/check-runtime.mjs && node scripts/run-vite.mjs build && node scripts/run-tsc.mjs -p tsconfig.server.json && node scripts/sync-assets.mjs server && node scripts/run-tsc.mjs -p tsconfig.electron.json && node scripts/sync-assets.mjs electron' },
];

function runStep(step: Step): StepResult {
  const startedAt = Date.now();
  const result = spawnSync('bash', ['-lc', step.command], {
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

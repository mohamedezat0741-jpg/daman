import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const runner = path.resolve(__dirname, '../run-tsx.mjs');

const flows = [
  { key: 'sales', file: 'e2e-sales-flow.ts' },
  { key: 'purchase', file: 'e2e-purchase-flow.ts' },
  { key: 'wallet', file: 'e2e-wallet-flow.ts' },
  { key: 'service-machine', file: 'e2e-service-machine-flow.ts' },
  { key: 'repair-financial', file: 'e2e-repair-financial-flow.ts' },
  { key: 'customer-ledger', file: 'e2e-customer-ledger-flow.ts' },
  { key: 'supplier-ledger', file: 'e2e-supplier-ledger-flow.ts' },
  { key: 'adjustment-reconciliation', file: 'e2e-adjustment-reconciliation-flow.ts' },
  { key: 'statement-golden', file: 'e2e-statement-golden.ts' }
];

const startedAt = Date.now();
for (const flow of flows) {
  console.log(`\n=== Running Phase 29 ${flow.key} flow ===`);
  execFileSync(process.execPath, [runner, path.resolve(__dirname, flow.file)], { stdio: 'inherit' });
}

console.log('\nPhase 29 critical flows suite passed.', {
  flowCount: flows.length,
  durationMs: Date.now() - startedAt
});

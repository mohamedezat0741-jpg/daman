import fs from 'node:fs';

const mustContain = [
  ['app/server/repositories/cashbox.repository.ts', 'cashboxControlService.ensureAction'],
  ['app/server/services/cash-management.service.ts', "action: 'transfer_out'"],
  ['app/server/services/cash-management.service.ts', "action: 'transfer_in'"],
  ['app/server/services/cash-management.service.ts', "action: 'reconcile'"],
  ['app/server/services/cash-management.service.ts', "action: 'open_drawer'"],
  ['app/server/services/cash-management.service.ts', "action: 'close_drawer'"],
  ['app/server/services/cashbox-control.service.ts', 'isMovementAction'],
  ['app/server/services/cashbox-control.service.ts', 'requireApprovalAbove'],
  ['app/server/services/cashbox-control.service.ts', 'allowNegative'],
  ['app/electron/preload.cts', 'updateCashboxPolicy'],
  ['app/electron/preload.cts', 'setCashboxState'],
  ['app/electron/preload.cts', 'getCashboxAuditLogs']
];

const failures = [];
for (const [file, needle] of mustContain) {
  const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  if (!text.includes(needle)) failures.push(`${file} missing ${needle}`);
}

const forbiddenDirectCashboxWrites = [];
for (const file of collect('app/server')) {
  if (!file.endsWith('.ts')) continue;
  const text = fs.readFileSync(file, 'utf8');
  if (!text.includes('INSERT INTO cashbox_transactions')) continue;
  if (!file.endsWith('cashbox.repository.ts')) {
    forbiddenDirectCashboxWrites.push(file);
  }
}

if (forbiddenDirectCashboxWrites.length) {
  failures.push(`Direct cashbox transaction writes outside repository: ${[...new Set(forbiddenDirectCashboxWrites)].join(', ')}`);
}

if (failures.length) {
  console.error('Financial enforcement contract failed:');
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}

console.log('Financial enforcement contract OK');

function collect(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) out.push(...collect(path));
    else out.push(path);
  }
  return out;
}

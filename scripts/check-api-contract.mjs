import fs from 'node:fs';

const required = [
  {
    name: 'setCashboxState',
    channel: 'cashbox:set-state',
    preloadPattern: 'setCashboxState:',
    ipcPattern: "ipcMain.handle('cashbox:set-state'",
    typePattern: 'setCashboxState: (input: unknown) => GenericQuery;'
  },
  {
    name: 'updateCashboxPolicy',
    channel: 'cashbox:update-policy',
    preloadPattern: 'updateCashboxPolicy:',
    ipcPattern: "ipcMain.handle('cashbox:update-policy'",
    typePattern: 'updateCashboxPolicy: (input: unknown) => GenericQuery;'
  },
  {
    name: 'getCashboxAuditLogs',
    channel: 'cashbox:audit-logs',
    preloadPattern: 'getCashboxAuditLogs:',
    ipcPattern: "ipcMain.handle('cashbox:audit-logs'",
    typePattern: 'getCashboxAuditLogs: (input?: unknown) => Promise<QueryResult<CashboxAuditLogRow[]>>;'
  }
];

const groups = [
  {
    name: 'app',
    preload: 'app/electron/preload.cts',
    ipc: 'app/electron/ipc/handlers/register-operations.ts',
    types: 'app/shared/types/ipc.ts'
  }
];

const failures = [];
for (const group of groups) {
  const preload = fs.readFileSync(group.preload, 'utf8');
  const ipc = fs.readFileSync(group.ipc, 'utf8');
  const types = fs.readFileSync(group.types, 'utf8');
  for (const item of required) {
    if (!preload.includes(item.preloadPattern) || !preload.includes(item.channel)) failures.push(`${group.name}: missing preload ${item.name}`);
    if (!ipc.includes(item.ipcPattern)) failures.push(`${group.name}: missing ipc ${item.channel}`);
    if (!types.includes(item.typePattern)) failures.push(`${group.name}: missing type ${item.name}`);
  }
}

if (failures.length) {
  console.error('[api-contract] FAILED');
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}
console.log('[api-contract] OK: cashbox API contract is wired in app layer.');

import fs from 'node:fs';

const checks = [
  ['staff session header component', 'app/ui/modules/common/StaffSessionHeader.tsx', 'listActiveStaffSessions'],
  ['POS staff context header', 'app/ui/modules/pos/PosPage.tsx', 'StaffSessionHeader mode="sale"'],
  ['daily cashbox staff context header', 'app/ui/modules/cashbox/CashboxPage.tsx', 'StaffSessionHeader mode="cashbox"'],
  ['main cashbox staff context header', 'app/ui/modules/main-cashbox/MainCashboxPage.tsx', 'StaffSessionHeader mode="financial"'],
  ['expenses staff context header', 'app/ui/modules/expenses/ExpensesPage.tsx', 'StaffSessionHeader mode="financial"'],
  ['returns staff context header', 'app/ui/modules/returns/ReturnsPage.tsx', 'StaffSessionHeader mode="returns"'],
  ['active sessions IPC', 'app/electron/ipc/handlers/register-operations.ts', 'sales-staff:active-sessions'],
  ['active sessions preload bridge', 'app/electron/preload.cts', 'listActiveStaffSessions']
];

let failed = 0;
for (const [name, file, needle] of checks) {
  const ok = fs.existsSync(file) && fs.readFileSync(file, 'utf8').includes(needle);
  console.log(`${ok ? 'OK' : 'FAIL'} ${name}`);
  if (!ok) failed += 1;
}

if (failed) {
  console.error(`Staff context delivery gate failed: ${failed} checks failed`);
  process.exit(1);
}
console.log('Staff context delivery gate passed.');

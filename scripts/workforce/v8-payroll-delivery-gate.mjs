import fs from 'node:fs';

const checks = [
  ['migration 062', 'app/server/db/migrations/062_payroll_delivery_hardening.sql', 'correction_of_run_id'],
  ['payroll CSV export service', 'app/server/services/staff.service.ts', 'exportPayrollRunCsv'],
  ['payroll HTML export service', 'app/server/services/staff.service.ts', 'exportPayrollRunHtml'],
  ['payroll correction service', 'app/server/services/staff.service.ts', 'createPayrollCorrectionRun'],
  ['IPC export CSV', 'app/electron/ipc/handlers/register-operations.ts', 'sales-staff:export-payroll-run-csv'],
  ['IPC correction', 'app/electron/ipc/handlers/register-operations.ts', 'sales-staff:create-payroll-correction-run'],
  ['preload export bridge', 'app/electron/preload.cts', 'exportSalesStaffPayrollRunCsv'],
  ['UI correction action', 'app/ui/modules/sales-staff/SalesStaffPage.tsx', 'إنشاء تصحيح']
];

let failed = 0;
for (const [name, file, needle] of checks) {
  const ok = fs.existsSync(file) && fs.readFileSync(file, 'utf8').includes(needle);
  console.log(`${ok ? 'OK' : 'FAIL'} ${name}`);
  if (!ok) failed += 1;
}

if (failed) {
  console.error(`Workforce delivery gate failed: ${failed} checks failed`);
  process.exit(1);
}
console.log('Workforce delivery gate passed.');

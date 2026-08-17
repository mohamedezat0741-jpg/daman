// Shared shift setup for non-phase29 tooling scripts.
// SalesService.createSale (and cashbox cash movements) require an active staff
// with an open shift bound to the operating cashbox. These scripts run against
// an isolated temp DB seeded via SystemService.ensureInitialized(), so they must
// open that shift themselves before any sale/cash operation.
export async function openScriptShiftForE2E(opts?: { staffId?: string; cashboxId?: string; openingAmount?: number; actorUserId?: string; testMode?: boolean }) {
  const { ShiftEngineService } = await import('../app/server/services/shift-engine.service.js');
  return new ShiftEngineService().openShift({
    staffId: opts?.staffId ?? 'staff-1',
    cashboxId: opts?.cashboxId ?? 'cashbox-main',
    openingAmount: opts?.openingAmount ?? 0,
    actorUserId: opts?.actorUserId ?? 'user-admin',
    testMode: opts?.testMode ?? true
  });
}

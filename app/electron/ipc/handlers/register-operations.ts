import { dialog, ipcMain } from '../../electron-shim.js';
import { IpcRegisterContext } from '../context.js';
import { AuditExportRow, IpcBoundaryHelpers, countChangedFields, saveGeneratedFile, saveGeneratedPdf } from '../shared.js';
import { getCanonicalDeviceKey } from '../../device-identity.js';
import { buildCashboxEvent, buildExpenseEvent, buildPosSaleEvent, buildReturnEvent } from '../../../server/services/intelligence-events.js';
import { invoiceTrackingService } from '../../../server/services/tracking/invoice-tracking.service.js';
import { repairTrackingService } from '../../../server/services/tracking/repair-tracking.service.js';
import type { CreateFollowupTaskInput, ListFollowupTasksFilters, SuggestFollowupsOptions } from '../../../shared/types/ipc.js';

export function registerOperationsHandlers(context: IpcRegisterContext, helpers: IpcBoundaryHelpers) {
  const {
    queryService,
    purchaseService,
    stockCountService,
    documentService,
    barcodeService,
    salesService,
    returnsService,
    expenseService,
    perfumeService,
    cashManagementService,
    fraudDetectionService,
    intelligenceRuntimeService,
    salesStaffService
  } = context;
  const { withPermission, stampActor } = helpers;
  const getAttendanceScannerIdentity = () => getCanonicalDeviceKey();

  // Phase 96: read-only invoice tracking lookup. No mutation; calls lookupByTrackingCode only
  // (never ensureTrackingCode). Returns a SAFE view or null; no path/internal details leaked.
  ipcMain.handle('tracking:invoice-lookup', withPermission('reports.view', (_session, code) =>
    invoiceTrackingService.lookupByTrackingCode(String((code as unknown) ?? ''))));

  // Phase 102: read-only repair tracking lookup. No mutation, no code generation — resolves the SAFE
  // view via lookupByTrackingCode only. Returns the view or null; no PII/internal details leaked.
  ipcMain.handle('tracking:repair-lookup', withPermission('repairs.view', (_session, code) =>
    repairTrackingService.lookupByTrackingCode(String((code as unknown) ?? ''))));

  // Phase 107: follow-up tasks (manual lifecycle). Read-only list/get + permission-gated create/transition.
  // The service writes ONLY followup_tasks; no WhatsApp/assistant/financial side effects.
  ipcMain.handle('followup:list', withPermission('followup.view', (_session, input) =>
    context.followupTaskService.listTasks((input ?? {}) as ListFollowupTasksFilters)));
  ipcMain.handle('followup:get', withPermission('followup.view', (_session, id) =>
    context.followupTaskService.getTask(String((id as unknown) ?? ''))));
  ipcMain.handle('followup:create', withPermission('followup.manage', (session, input) =>
    context.followupTaskService.createTask(input as CreateFollowupTaskInput, session.user.id)));
  ipcMain.handle('followup:transition', withPermission('followup.manage', (session, input) =>
    context.followupTaskService.transitionTask(
      String((input as { id?: unknown })?.id ?? ''),
      String((input as { status?: unknown })?.status ?? ''),
      session.user.id,
    )));
  // Phase 108: read-only suggestions (no persist). Computes candidates from signals; the user must click
  // create (existing followup:create) to materialize a task. No mutation, no WhatsApp, no assistant.
  ipcMain.handle('followup:suggest', withPermission('followup.view', (_session, input) =>
    context.followupTaskService.suggestFollowups((input ?? {}) as SuggestFollowupsOptions)));
  // Phase 110: prepare a WhatsApp DRAFT for a task (text only). Read-only; returns the draft for review.
  // Never queues/sends; manual send stays in WhatsApp Center under whatsapp.manage.
  ipcMain.handle('followup:prepare-whatsapp-draft', withPermission('followup.manage', (_session, taskId) =>
    context.followupTaskService.prepareWhatsappDraft(String((taskId as unknown) ?? ''))));

  ipcMain.handle('purchases:overview', withPermission('purchases.view', () => queryService.getPurchasesOverview()));
  ipcMain.handle('purchases:create', withPermission('purchases.create', (session, input) => purchaseService.createPurchase(stampActor(session, input, ['userId']))));
  ipcMain.handle('purchases:update-draft', withPermission('purchases.edit', (session, input) => purchaseService.updateDraft(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('purchases:cancel-draft', withPermission('purchases.delete', (session, input) => purchaseService.cancelDraft(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('purchases:add-payment', withPermission('purchases.post', (session, input) => purchaseService.addPayment(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('purchases:details', withPermission('purchases.view', (_session, purchaseId: string) => queryService.getPurchaseDetails(purchaseId)));
  ipcMain.handle('purchases:post', withPermission('purchases.post', (session, input) => purchaseService.postPurchase(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('supplier-returns:create', withPermission('purchases.post', (session, input) => purchaseService.createSupplierReturn(stampActor(session, input, ['userId']))));
  ipcMain.handle('invoice-archive:overview', withPermission('reports.view', (_session, search = '') => queryService.getInvoiceArchiveOverview(search)));
  ipcMain.handle('invoice-archive:document', withPermission('reports.view', (_session, docType: string, entityId: string) => queryService.getArchiveDocument(docType, entityId)));
  ipcMain.handle('invoice-archive:export-pdf', withPermission('reports.export', async (session, docType: string, entityId: string, _actorUserId: string) => saveGeneratedPdf(await documentService.exportArchiveDocumentPdf(docType, entityId, session.user.id))));
  ipcMain.handle('invoice-archive:bulk-export-pdf', withPermission('reports.export', async (session, documents: Array<{ docType: string; entityId: string }>, _actorUserId: string) => saveGeneratedPdf(await documentService.exportArchiveBundlePdf(documents, session.user.id))));


  ipcMain.handle('stock-count:overview', withPermission('stock_count.view', () => queryService.getStockCountOverview()));
  ipcMain.handle('stock-count:create', withPermission('stock_count.create', (session, input) => stockCountService.createSession(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('stock-count:details', withPermission('stock_count.view', (_session, sessionId: string) => queryService.getStockCountSessionDetails(sessionId)));
  ipcMain.handle('stock-count:update', withPermission('stock_count.edit', (session, input) => stockCountService.updateSession(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('stock-count:approve', withPermission('stock_count.approve', (session, input) => stockCountService.approveSession(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('stock-count:recount', withPermission('stock_count.create', (session, input) => stockCountService.recountSession(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('stock-count:post', withPermission('stock_count.post', (session, input) => stockCountService.postSession(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('stock-count:export-sheet', withPermission('stock_count.export', async (session, sessionId: string, _actorUserId: string) => {
    const defaultPath = `stock-count-${new Date().toISOString().slice(0, 10)}.xlsx`;
    const { canceled, filePath } = await dialog.showSaveDialog({ title: 'تصدير ورقة الجرد', defaultPath, filters: [{ name: 'Excel', extensions: ['xlsx'] }] });
    if (canceled || !filePath) return { canceled: true };
    return stockCountService.exportSessionSheet({ sessionId, actorUserId: session.user.id, filePath });
  }));
  ipcMain.handle('stock-count:export-pdf', withPermission('stock_count.export', async (session, sessionId: string, _actorUserId: string) => saveGeneratedPdf(await documentService.exportStockCountSheetPdf(sessionId, session.user.id))));
  ipcMain.handle('stock-count:import-sheet', withPermission('stock_count.import', async (session, sessionId: string, _actorUserId: string) => {
    const { canceled, filePaths } = await dialog.showOpenDialog({ title: 'استيراد ورقة الجرد', properties: ['openFile'], filters: [{ name: 'Excel', extensions: ['xlsx'] }] });
    if (canceled || !filePaths.length) return { canceled: true };
    return stockCountService.importSessionSheet({ sessionId, actorUserId: session.user.id, filePath: filePaths[0] });
  }));

  ipcMain.handle('barcode:overview', withPermission('barcode.view', (_session, search = '') => queryService.getBarcodeOverview(search)));
  ipcMain.handle('barcode:config-save', withPermission('barcode.manage', (session, input) => barcodeService.saveConfig(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('barcode:generate-missing', withPermission('barcode.manage', (session, input) => barcodeService.generateMissingBarcodes(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('barcode:build-labels', withPermission('barcode.manage', (_session, input) => barcodeService.buildLabels(input)));
  ipcMain.handle('loyalty:overview', withPermission('customers.view', () => queryService.getLoyaltyOverview()));
  ipcMain.handle('summary:overview', withPermission('reports.view', () => queryService.getSummaryOverview()));
  ipcMain.handle('audit:list', withPermission('audit.view', (_session, filters) => queryService.listAuditLogs(filters)));
  ipcMain.handle('audit:details', withPermission('audit.view', (_session, auditLogId: string) => queryService.getAuditLogDetails(String(auditLogId || ''))));
  ipcMain.handle('fraud:risk-dashboard', withPermission('fraud_risk.view', (_session, filters = {}) => fraudDetectionService.getRiskDashboard(filters ?? {})));
  ipcMain.handle('fraud:resolve-flag', withPermission('fraud_risk.resolve', (session, input: { flagId: string; resolutionNote: string }) => fraudDetectionService.resolveFlag({ flagId: String(input?.flagId ?? ''), resolutionNote: String(input?.resolutionNote ?? ''), actorUserId: session.user.id })));
  ipcMain.handle('intelligence:logs', withPermission('fraud_risk.view', (_session, filters = {}) => intelligenceRuntimeService.listLogs(filters ?? {})));
  ipcMain.handle('intelligence:approve', withPermission('fraud_risk.resolve', (session, input: { logId: string }) => intelligenceRuntimeService.resolveApproval({ logId: String(input?.logId ?? ''), actorUserId: session.user.id, approved: true })));
  ipcMain.handle('intelligence:reject', withPermission('fraud_risk.resolve', (session, input: { logId: string }) => intelligenceRuntimeService.resolveApproval({ logId: String(input?.logId ?? ''), actorUserId: session.user.id, approved: false })));
  ipcMain.handle('audit:export-csv', withPermission('audit.view', async (_session, filters) => {
    const result = queryService.listAuditLogs({ ...(filters ?? {}), page: 1, pageSize: 5000 }) as { items?: AuditExportRow[] };
    const rows = Array.isArray(result?.items) ? result.items : [];
    const { canceled, filePath } = await dialog.showSaveDialog({ title: 'تصدير سجل التدقيق', defaultPath: `audit-${new Date().toISOString().slice(0,10)}.csv`, filters: [{ name: 'CSV', extensions: ['csv'] }] });
    if (canceled || !filePath) return { canceled: true };
    const escape = (value: unknown) => `"${String(value ?? '').replace(/"/g, '""')}"`;
    const csv = [
      'actorName,actorUsername,moduleKey,actionType,entityType,entityId,createdAt,changedFieldsCount,metadataJson,beforeJson,afterJson',
      ...rows.map((row) => [row.actorName || '', row.actorUsername || '', row.moduleKey || '', row.actionType || '', row.entityType || '', row.entityId || '', row.createdAt || '', countChangedFields(row.beforeJson, row.afterJson), row.metadataJson || '', row.beforeJson || '', row.afterJson || ''].map(escape).join(','))
    ].join('\n');
    const fs = await import('node:fs');
    fs.writeFileSync(filePath, csv, 'utf8');
    return { canceled: false, filePath, count: rows.length };
  }));

  ipcMain.handle('sales:list', withPermission('pos.view', (_session, search = '') => queryService.listSales(search)));
  ipcMain.handle('sales:get-details', withPermission('pos.view', (_session, saleId: string) => queryService.getSaleDetails(saleId)));
  ipcMain.handle('sales:create', withPermission('pos.create_sale', async (session, input) => {
    const stamped = stampActor(session, input, ['userId']);
    intelligenceRuntimeService.enforce(buildPosSaleEvent(stamped, session.user.id));
    const result = await salesService.createSale(stamped);
    // Phase 98B: post-sale, non-financial. Attach a public tracking code to the receipt payload so the
    // tracking QR renders. ensureTrackingCode writes ONLY public_tracking_code; failure is non-fatal and
    // never blocks the (already-committed) sale.
    try {
      if (result?.saleId && result?.printRequest?.payload) {
        result.printRequest.payload.publicTrackingCode = invoiceTrackingService.ensureTrackingCode(result.saleId);
      }
    } catch (error) {
      console.warn('[tracking] failed to attach invoice public tracking code', error);
    }
    return result;
  }));
  ipcMain.handle('returns:create', withPermission('returns.create_return', async (session, input) => {
    const stamped = stampActor(session, input, ['userId']);
    intelligenceRuntimeService.enforce(buildReturnEvent(stamped, session.user.id));
    return returnsService.createReturn(stamped);
  }));
  ipcMain.handle('expenses:create', withPermission('expenses.create', async (session, input) => {
    const stamped = stampActor(session, input, ['userId']);
    intelligenceRuntimeService.enforce(buildExpenseEvent(stamped, session.user.id));
    return expenseService.createExpense(stamped);
  }));
  ipcMain.handle('expenses:create-category', withPermission('expenses.create_category', (session, input) => expenseService.createExpenseCategory(stampActor(session, input, ['userId']))));
  ipcMain.handle('perfumes:produce', withPermission('perfumes.manage_production', (session, input) => perfumeService.produceBatch(stampActor(session, input, ['userId']))));
  ipcMain.handle('cashbox:transfer-to-main', withPermission('cashbox.transfer', async (session, input) => {
    const stamped = stampActor(session, input, ['userId']);
    intelligenceRuntimeService.enforce(buildCashboxEvent('cashbox.transfer_to_main.requested', stamped, session.user.id, 'cashbox:transfer-to-main'));
    return cashManagementService.transferToMainCashbox(stamped);
  }));
  ipcMain.handle('cashbox:reconcile', withPermission('cashbox.reconcile', async (session, input) => {
    const stamped = stampActor(session, input, ['userId']);
    intelligenceRuntimeService.enforce(buildCashboxEvent('cashbox.reconcile.requested', stamped, session.user.id, 'cashbox:reconcile'));
    return cashManagementService.reconcileCashbox(stamped);
  }));
  ipcMain.handle('cashbox:set-state', withPermission('cashbox.manage', (session, input) => cashManagementService.setCashboxState(stampActor(session, input, ['userId']))));
  ipcMain.handle('cashbox:update-policy', withPermission('cashbox.manage', (session, input) => cashManagementService.updateCashboxPolicy(stampActor(session, input, ['userId']))));
  ipcMain.handle('cashbox:audit-logs', withPermission('cashbox.view', (_session, input) => cashManagementService.getCashboxAuditLogs(input ?? {})));

  ipcMain.handle('drawer:open', withPermission('cashbox.operate', (session, input) => cashManagementService.openDrawer(stampActor(session, input, ['userId']))));
  ipcMain.handle('drawer:close', withPermission('cashbox.close_session', async (session, input) => {
    const stamped = stampActor(session, input, ['userId']);
    intelligenceRuntimeService.enforce(buildCashboxEvent('drawer.close.requested', stamped, session.user.id, 'drawer:close'));
    return cashManagementService.closeDrawer(stamped);
  }));
  ipcMain.handle('sales-staff:list', withPermission('sales_staff.view', () => salesStaffService.listStaff()));
  ipcMain.handle('employee-schedule:get-by-employee', withPermission('sales_staff.view', (_session, input) => context.employeeScheduleService.getByEmployee(String((input as any)?.staffId ?? ''))));
  ipcMain.handle('employee-schedule:save', withPermission('sales_staff.manage', async (session, input) => {
    const payload = stampActor(session, input, ['actorUserId']) as any;
    const result = context.employeeScheduleService.save(payload);
    await context.whatsAppSchedulerService.syncUpcomingJobs({ staffId: result.staffId, daysAhead: 7 });
    return result;
  }));
  ipcMain.handle('employee-schedule:toggle-auto-qr', withPermission('sales_staff.manage', async (session, input) => {
    const payload = stampActor(session, input, ['actorUserId']) as any;
    const result = context.employeeScheduleService.toggleAutoQr(payload);
    await context.whatsAppSchedulerService.syncUpcomingJobs({ staffId: result.staffId, daysAhead: 7 });
    return result;
  }));
  ipcMain.handle('employee-schedule:upcoming-deliveries', withPermission('sales_staff.view', (_session, input) => context.employeeScheduleService.getUpcomingDeliveries(Number((input as any)?.limit ?? 50))));
  ipcMain.handle('sales-staff:create', withPermission('sales_staff.manage', (session, input) => salesStaffService.createStaff(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('sales-staff:update', withPermission('sales_staff.manage', (session, input) => salesStaffService.updateStaff(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('sales-staff:link-user', withPermission('sales_staff.manage', (session, input) => salesStaffService.linkToUser(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('sales-staff:assign-cashbox', withPermission('sales_staff.shift_control', (session, input) => salesStaffService.assignToCashbox(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('sales-staff:assign-shift', withPermission('sales_staff.shift_control', (session, input) => salesStaffService.assignToShift(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('sales-staff:contexts', withPermission('sales_staff.view', () => salesStaffService.getOperationalContexts()));
  ipcMain.handle('sales-staff:open-shifts', withPermission('sales_staff.view', () => salesStaffService.listOpenShifts()));
  ipcMain.handle('sales-staff:active-sessions', withPermission('sales_staff.view', () => salesStaffService.listActiveStaffSessions()));
  ipcMain.handle('sales-staff:report', withPermission('sales_staff.view', (_session, input) => salesStaffService.getStaffReport(input ?? {})));
  ipcMain.handle('sales-staff:add-payroll-adjustment', withPermission('staff_payroll.manage', (session, input) => salesStaffService.addPayrollAdjustment(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('sales-staff:payroll-runs', withPermission('staff_payroll.view', () => salesStaffService.listPayrollRuns()));
  ipcMain.handle('sales-staff:payroll-run-details', withPermission('staff_payroll.view', (_session, input) => salesStaffService.getPayrollRun(input ?? {})));
  ipcMain.handle('sales-staff:create-payroll-run', withPermission('staff_payroll.manage', (session, input) => salesStaffService.createPayrollRun(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('sales-staff:approve-payroll-run', withPermission('staff_payroll.approve', (session, input) => salesStaffService.approvePayrollRun(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('sales-staff:pay-payroll-run', withPermission('staff_payroll.pay', (session, input) => salesStaffService.markPayrollRunPaid(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('sales-staff:export-payroll-run-csv', withPermission('staff_payroll.export', async (session, input) => saveGeneratedFile(salesStaffService.exportPayrollRunCsv(stampActor(session, input, ['actorUserId'])), [{ name: 'CSV', extensions: ['csv'] }])));
  ipcMain.handle('sales-staff:export-payroll-run-html', withPermission('staff_payroll.export', async (session, input) => saveGeneratedFile(salesStaffService.exportPayrollRunHtml(stampActor(session, input, ['actorUserId'])), [{ name: 'HTML', extensions: ['html'] }])));
  ipcMain.handle('sales-staff:create-payroll-correction-run', withPermission('staff_payroll.correct', (session, input) => salesStaffService.createPayrollCorrectionRun(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('sales-staff:intelligence-get', withPermission('workforce_intelligence.view', (_session, input) => salesStaffService.getStaffIntelligence(input ?? {})));
  ipcMain.handle('sales-staff:intelligence-actions', withPermission('workforce_intelligence.view', (_session, input = {}) => salesStaffService.listStaffIntelligenceActions(input ?? {})));
  ipcMain.handle('sales-staff:intelligence-generate-actions', withPermission('workforce_intelligence.act', (session, input = {}) => salesStaffService.generateStaffIntelligenceActions(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('sales-staff:intelligence-resolve-action', withPermission('workforce_intelligence.act', (session, input) => salesStaffService.resolveStaffIntelligenceAction(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('sales-staff:open-shift', withPermission('sales_staff.shift_control', (session, input) => salesStaffService.openShift(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('sales-staff:attach-open-shift', withPermission('sales_staff.shift_control', (session, input) => salesStaffService.attachOpenShift(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('sales-staff:close-shift', withPermission('sales_staff.shift_control', (session, input) => salesStaffService.closeShift(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('sales-staff:check-in', withPermission('sales_staff.shift_control', (session, input) => salesStaffService.checkIn(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('sales-staff:check-out', withPermission('sales_staff.shift_control', (session, input) => salesStaffService.checkOut(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('sales-staff:attendance-desk', withPermission('sales_staff.view', () => salesStaffService.listAttendanceDesk()));
  ipcMain.handle('sales-staff:attendance-check-in', withPermission('sales_staff.shift_control', (session, input) => salesStaffService.executeAttendanceAction({ ...stampActor(session, input, ['actorUserId']), action: 'CHECK_IN' } as any)));
  ipcMain.handle('sales-staff:attendance-action', withPermission('sales_staff.shift_control', (session, input) => salesStaffService.executeAttendanceAction(stampActor(session, input, ['actorUserId']) as any)));
  ipcMain.handle('sales-staff:attendance-current-state', withPermission('sales_staff.view', (_session, input) => salesStaffService.getCurrentAttendanceState(String((input as any)?.staffId ?? ''))));
  ipcMain.handle('sales-staff:attendance-check-out', withPermission('sales_staff.shift_control', (session, input) => salesStaffService.executeAttendanceAction({ ...stampActor(session, input, ['actorUserId']), action: 'CHECK_OUT' } as any))); 
  ipcMain.handle('sales-staff:attendance-identity-overview', withPermission('sales_staff.view', () => salesStaffService.getAttendanceIdentityOverview()));
  ipcMain.handle('sales-staff:attendance-generate-qr-pin', withPermission('sales_staff.shift_control', (session, input) => salesStaffService.generateAttendanceQrPin(stampActor(session, input, ['actorUserId']))));
  // Identity wrapper only. The service validates QR/PIN, then routes attendance through executeAttendanceAction.
  ipcMain.handle('sales-staff:attendance-verify-qr-pin', withPermission('sales_staff.shift_control', (session, input) => salesStaffService.verifyQrPinAttendance(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('sales-staff:attendance-card-issue', withPermission('sales_staff.shift_control', (session, input) => salesStaffService.issueAttendanceQrCard(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('sales-staff:attendance-card-revoke', withPermission('sales_staff.shift_control', (session, input) => salesStaffService.revokeAttendanceQrCard(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('sales-staff:attendance-card-renew', withPermission('sales_staff.shift_control', (session, input) => salesStaffService.renewAttendanceQrCard(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('sales-staff:attendance-scanner-device-trust', withPermission('sales_staff.shift_control', (session, input) => {
    const payload = (input ?? {}) as Record<string, unknown>;
    return salesStaffService.trustAttendanceScannerDevice({
      actorUserId: session.user.id,
      deviceKey: getAttendanceScannerIdentity(),
      label: typeof payload.label === 'string' ? payload.label : null
    });
  }));
  // Identity wrapper only. Scanner trust/fraud checks happen here, but attendance execution remains unified in the service.
  ipcMain.handle('sales-staff:attendance-card-scan', withPermission('sales_staff.shift_control', (session, input) => {
    const payload = (input ?? {}) as Record<string, unknown>;
    const deviceKey = getAttendanceScannerIdentity();
    return salesStaffService.scanAttendanceQrCard({
      qrToken: String(payload.qrToken ?? ''),
      actorUserId: session.user.id,
      testMode: Boolean(payload.testMode),
      deviceKey,
      scannerLabel: typeof payload.scannerLabel === 'string' ? payload.scannerLabel : null,
      metadata: payload.metadata && typeof payload.metadata === 'object' ? (payload.metadata as Record<string, unknown>) : null
    });
  }));
  ipcMain.handle('sales-staff:attendance-device-trust-request', withPermission('sales_staff.view', (session, input) => {
    const payload = (input ?? {}) as Record<string, unknown>;
    return salesStaffService.requestAttendanceDeviceTrust({
      deviceKey: getAttendanceScannerIdentity(),
      scannerLabel: typeof payload.scannerLabel === 'string' ? payload.scannerLabel : null,
      staffId: typeof payload.staffId === 'string' && payload.staffId.trim() ? payload.staffId : null,
      actorUserId: session.user.id,
      reason: typeof payload.reason === 'string' ? payload.reason : null
    });
  }));
  ipcMain.handle('sales-staff:attendance-scanner-device-approve', withPermission('sales_staff.shift_control', (session, input) => salesStaffService.approveAttendanceScannerDevice(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('sales-staff:attendance-scanner-device-reject', withPermission('sales_staff.shift_control', (session, input) => salesStaffService.rejectAttendanceScannerDevice(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('sales-staff:attendance-live-control', withPermission('sales_staff.view', (_session, input) => salesStaffService.getAttendanceOperationsLiveControl(input ?? {})));
  ipcMain.handle('sales-staff:attendance-request-override', withPermission('sales_staff.shift_control', (session, input) => salesStaffService.requestAttendanceManagerOverride(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('sales-staff:attendance-resolve-override', withPermission('sales_staff.shift_control', (session, input) => salesStaffService.resolveAttendanceManagerOverride(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('sales-staff:attendance-payroll-risks', withPermission('staff_payroll.view', (_session, input) => salesStaffService.listAttendancePayrollRisks(input ?? {})));
  ipcMain.handle('sales-staff:attendance-card-print', withPermission('sales_staff.shift_control', (session, input) => salesStaffService.printAttendanceQrCard(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('sales-staff:attendance-card-whatsapp', withPermission('sales_staff.shift_control', (session, input) => salesStaffService.queueAttendanceQrCardWhatsApp(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('sales-staff:attendance-create-device', withPermission('sales_staff.shift_control', (session, input) => salesStaffService.createAttendanceDevice(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('sales-staff:attendance-map-biometric', withPermission('sales_staff.shift_control', (session, input) => salesStaffService.mapBiometricStaff(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('sales-staff:attendance-ingest-biometric-log', withPermission('sales_staff.shift_control', (session, input) => salesStaffService.ingestBiometricAttendanceLog(stampActor(session, input, ['actorUserId']))));
}

export function registerOperationsHandlers_Temp(context: IpcRegisterContext, helpers: IpcBoundaryHelpers) {
  const { salesStaffService } = context;
  const { withPermission, stampActor } = helpers;

  ipcMain.handle('sales-staff:attendance-device-trust-request', withPermission('sales_staff.view', (session, input) => {
    const payload = (input ?? {}) as Record<string, unknown>;
    const deviceKey = getCanonicalDeviceKey();
    return salesStaffService.requestAttendanceDeviceTrust({
      deviceKey,
      scannerLabel: typeof payload.scannerLabel === 'string' ? payload.scannerLabel : null,
      staffId: typeof payload.staffId === 'string' && payload.staffId.trim() ? payload.staffId : null,
      actorUserId: session.user.id,
      reason: typeof payload.reason === 'string' ? payload.reason : null
    });
  }));
  ipcMain.handle('sales-staff:attendance-scanner-device-approve', withPermission('sales_staff.shift_control', (session, input) => salesStaffService.approveAttendanceScannerDevice(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('sales-staff:attendance-scanner-device-reject', withPermission('sales_staff.shift_control', (session, input) => salesStaffService.rejectAttendanceScannerDevice(stampActor(session, input, ['actorUserId']))));
}

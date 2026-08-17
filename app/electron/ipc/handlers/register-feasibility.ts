import { ipcMain } from '../../electron-shim.js';
import { IpcRegisterContext } from '../context.js';
import { IpcBoundaryHelpers } from '../shared.js';

export function registerFeasibilityHandlers(context: IpcRegisterContext, helpers: IpcBoundaryHelpers) {
  const { feasibilityService } = context;
  const { withPermission } = helpers;

  ipcMain.handle('feasibility.analysis', withPermission('feasibility.view', (_session, filters = {}) => {
    return feasibilityService.getAnalysis(filters as any);
  }));

  ipcMain.handle('feasibility.getOverview', withPermission('feasibility.view', (_session, filters = {}) => {
    return feasibilityService.getOverview(filters as any);
  }));

  ipcMain.handle('feasibility.getProductProfitability', withPermission('feasibility.view', (_session, filters = {}) => {
    return feasibilityService.getProductProfitability(filters as any);
  }));

  ipcMain.handle('feasibility.simulate', withPermission('feasibility.view', (_session, input = {}) => {
    return feasibilityService.simulateScenario(input as any);
  }));
}

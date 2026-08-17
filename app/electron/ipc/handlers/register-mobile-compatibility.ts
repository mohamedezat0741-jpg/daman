// IPC handlers for the Mobile Compatibility Center (Phase 03).
// Read operations are permission-gated (mobile_compatibility.view); workshop submit needs .review; product-linking
// needs .link_product. Inputs are coerced manually (repo convention). Responses are bounded and deterministic. No
// filesystem paths, runtime feeds, contacts, prices, inventory, or financial mutations are ever exposed or performed.

import { ipcMain } from '../../electron-shim.js';
import { IpcRegisterContext } from '../context.js';
import { IpcBoundaryHelpers } from '../shared.js';

type Dict = Record<string, unknown>;
const asObj = (v: unknown): Dict => (v && typeof v === 'object' ? (v as Dict) : {});
const str = (v: unknown): string => (v === undefined || v === null ? '' : String(v));
const optStr = (v: unknown): string | undefined => (v === undefined || v === null || v === '' ? undefined : String(v));

export function registerMobileCompatibilityHandlers(context: IpcRegisterContext, helpers: IpcBoundaryHelpers) {
  const { mobileCompatibilityService } = context;
  const { withPermission } = helpers;

  ipcMain.handle(
    'mobileCompatibility:searchCatalog',
    withPermission('mobile_compatibility.view', (_session, input: unknown) => {
      const i = asObj(input);
      return mobileCompatibilityService.search(str(i.query), i.limit);
    }),
  );

  ipcMain.handle(
    'mobileCompatibility:getDeviceProfile',
    withPermission('mobile_compatibility.view', (_session, input: unknown) =>
      mobileCompatibilityService.deviceProfile(str(asObj(input).catalogRowId)),
    ),
  );

  ipcMain.handle(
    'mobileCompatibility:getDeviceCompatibleProducts',
    withPermission('mobile_compatibility.view', (_session, input: unknown) => {
      const i = asObj(input);
      return mobileCompatibilityService.deviceProducts(str(i.catalogRowId), {
        category: optStr(i.category),
        sourceOrg: optStr(i.sourceOrg),
        limit: i.limit,
        offset: i.offset,
      });
    }),
  );

  ipcMain.handle(
    'mobileCompatibility:getProductCompatibleDevices',
    withPermission('mobile_compatibility.view', (_session, input: unknown) =>
      mobileCompatibilityService.productDevices(str(asObj(input).partId)),
    ),
  );

  ipcMain.handle(
    'mobileCompatibility:getUnresolvedModels',
    withPermission('mobile_compatibility.view', (_session, input: unknown) => {
      const i = asObj(input);
      return mobileCompatibilityService.unresolved(i.limit, i.offset);
    }),
  );

  ipcMain.handle(
    'mobileCompatibility:getCompatibilityWarnings',
    withPermission('mobile_compatibility.view', (_session, input: unknown) => {
      const i = asObj(input);
      return mobileCompatibilityService.compatibilityWarnings(str(i.catalogRowId), optStr(i.partId));
    }),
  );

  ipcMain.handle(
    'mobileCompatibility:getWorkshopHistory',
    withPermission('mobile_compatibility.view', (_session, input: unknown) => {
      const i = asObj(input);
      return mobileCompatibilityService.workshopHistory({
        catalogRowId: optStr(i.catalogRowId),
        partId: optStr(i.partId),
        limit: i.limit,
        offset: i.offset,
      });
    }),
  );

  // Workshop submit — technical/review staff. Operator is stamped server-side from the session (never trusted input).
  ipcMain.handle(
    'mobileCompatibility:createWorkshopVerification',
    withPermission('mobile_compatibility.review', (session, input: unknown) => {
      const i = asObj(input);
      return mobileCompatibilityService.createWorkshopVerification(
        {
          catalogRowId: str(i.catalogRowId),
          deviceModel: optStr(i.deviceModel),
          partId: optStr(i.partId),
          productTitle: optStr(i.productTitle),
          installationResult: optStr(i.installationResult),
          fitResult: optStr(i.fitResult),
          displayTouchResult: optStr(i.displayTouchResult),
          fingerprintResult: optStr(i.fingerprintResult),
          frameResult: optStr(i.frameResult),
          connectorFlexObservation: optStr(i.connectorFlexObservation),
          notes: optStr(i.notes),
          overallResult: str(i.overallResult),
        },
        session.user.id,
      );
    }),
  );

  // Product↔device link — authorized supervisor only. Explicit user action; actor stamped from session.
  ipcMain.handle(
    'mobileCompatibility:linkProductToDevice',
    withPermission('mobile_compatibility.link_product', (session, input: unknown) => {
      const i = asObj(input);
      return mobileCompatibilityService.linkProductToDevice(
        {
          productId: str(i.productId),
          catalogRowId: str(i.catalogRowId),
          deviceModel: optStr(i.deviceModel),
          relationType: optStr(i.relationType),
          notes: optStr(i.notes),
        },
        session.user.id,
      );
    }),
  );

  ipcMain.handle(
    'mobileCompatibility:getProductLinks',
    withPermission('mobile_compatibility.view', (_session, input: unknown) => {
      const i = asObj(input);
      return mobileCompatibilityService.productLinks({
        productId: optStr(i.productId),
        catalogRowId: optStr(i.catalogRowId),
        limit: i.limit,
      });
    }),
  );

  // POS non-blocking helper: check a product against the selected customer device.
  ipcMain.handle(
    'mobileCompatibility:checkProductForDevice',
    withPermission('mobile_compatibility.view', (_session, input: unknown) => {
      const i = asObj(input);
      return mobileCompatibilityService.checkProductForDevice(str(i.productId), str(i.catalogRowId));
    }),
  );
}

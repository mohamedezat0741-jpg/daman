import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

function read(rel) {
  // This repo keeps app source under app/. Resolve legacy bare paths (shared/, ui/, server/, electron/)
  // to their app/-prefixed location so both bare and app/-prefixed entries read the real file.
  const candidates = rel.startsWith('app/') ? [rel] : [rel, `app/${rel}`];
  for (const c of candidates) {
    const full = resolve(process.cwd(), c);
    if (existsSync(full)) return readFileSync(full, 'utf8');
  }
  return readFileSync(resolve(process.cwd(), rel), 'utf8');
}
function assert(condition, message) {
  if (!condition) throw new Error(message);
}
function assertIncludes(content, needle, message) {
  assert(content.includes(needle), message);
}
function assertNotIncludes(content, needle, message) {
  assert(!content.includes(needle), message);
}
function assertNoLegacyUiModuleNames() {
  const files = [
    'shared/auth/permission-engine.ts',
    'ui/app/router.tsx',
    'ui/layouts/AppLayout.tsx',
    'app/ui/app/router.tsx',
    'app/ui/layouts/AppLayout.tsx',
  ];
  const forbidden = ['AuditWatch', 'Barcode Center', 'Sales Staff'];
  for (const file of files) {
    const content = read(file);
    for (const needle of forbidden) {
      assertNotIncludes(content, needle, `${file} still contains legacy module name ${needle}`);
    }
  }
}
function assertWalletUiUsesUnifiedPermissionKeys() {
  const files = [
    'ui/modules/wallet-transfers/WalletTransfersPage.tsx',
    'app/ui/modules/wallet-transfers/WalletTransfersPage.tsx',
  ];
  for (const file of files) {
    const content = read(file);
    assertIncludes(content, "hasPermission('wallet_transfers', 'view')", `${file} must use wallet_transfers.view`);
    assertNotIncludes(content, "hasPermission('Wallet Transfers', 'view')", `${file} still uses legacy Wallet Transfers label`);
  }
}
function assertReturnsAndAuditVisibleInMenu() {
  const files = ['ui/layouts/AppLayout.tsx', 'app/ui/layouts/AppLayout.tsx'];
  for (const file of files) {
    const content = read(file);
    assertIncludes(content, "returns: 'سجل المرتجعات'", `${file} must expose سجل المرتجعات in labels`);
    assertIncludes(content, "audit: 'سجل المراجعة'", `${file} must expose سجل المراجعة in labels`);
  }
}
function assertCanonicalAccessKeysUsed() {
  const files = ['ui/layouts/AppLayout.tsx', 'app/ui/layouts/AppLayout.tsx'];
  for (const file of files) {
    const content = read(file);
    assertIncludes(content, "invoice_archive: 'reports'", `${file} should map invoice archive to reports permission`);
    assertIncludes(content, "wallets: 'wallet_transfers'", `${file} should map wallets to wallet_transfers permission`);
    assertIncludes(content, "main_cashbox: 'cashbox'", `${file} should map main cashbox to cashbox permission`);
    assertIncludes(content, "summary: 'dashboard'", `${file} should map summary to dashboard permission`);
  }
}
function assertBackendUsesCanonicalModuleKeys() {
  const backendForbidden = ['Wallet Transfers', 'Service Machines', 'Financial Control', 'Products', 'POS'];
  const files = [
    'server/services/wallet-transfer.service.ts',
    'server/services/service-machine.service.ts',
    'server/services/financial-control.service.ts',
    'server/services/financial-adjustment.service.ts',
    'server/services/sales.service.ts',
    'server/services/master-data.service.ts',
    'server/services/product-media.service.ts',
    'server/services/inventory-io.service.ts',
  ];
  for (const file of files) {
    const content = read(file);
    for (const token of backendForbidden) {
      assertNotIncludes(content, `'${token}'`, `${file} still uses legacy module label ${token}`);
    }
  }
}

assertNoLegacyUiModuleNames();
assertWalletUiUsesUnifiedPermissionKeys();
assertReturnsAndAuditVisibleInMenu();
assertCanonicalAccessKeysUsed();
assertBackendUsesCanonicalModuleKeys();
console.log(JSON.stringify({ ok: true, checks: 5, name: 'frontend-auth-review' }, null, 2));

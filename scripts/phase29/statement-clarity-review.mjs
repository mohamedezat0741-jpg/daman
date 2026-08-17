import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();

function read(relPath) {
  // Resolve legacy bare paths (shared/, server/, ui/, electron/) to their app/-prefixed location.
  const candidates = relPath.startsWith('app/') ? [relPath] : [relPath, `app/${relPath}`];
  for (const c of candidates) {
    const full = path.join(root, c);
    if (fs.existsSync(full)) return fs.readFileSync(full, 'utf8');
  }
  return fs.readFileSync(path.join(root, relPath), 'utf8');
}

function assertIncludes(content, needle, message) {
  if (!content.includes(needle)) {
    throw new Error(`${message}. Missing: ${needle}`);
  }
}

const ledgerFiles = [
  'shared/finance/customer-ledger.ts',
  'app/shared/finance/customer-ledger.ts',
];
for (const file of ledgerFiles) {
  const content = read(file);
  assertIncludes(content, 'getCustomerBalanceHeadline', `${file} must expose balance headline helper`);
  assertIncludes(content, 'getCustomerBalanceDescription', `${file} must expose balance description helper`);
  assertIncludes(content, 'getCustomerLedgerReferenceDescription', `${file} must expose reference description helper`);
}

const documentFiles = [
  'server/services/document.service.ts',
  'app/server/services/document.service.ts',
];
for (const file of documentFiles) {
  const content = read(file);
  assertIncludes(content, 'getCustomerBalanceHeadline', `${file} must use balance headline helper in statements`);
  assertIncludes(content, 'getCustomerBalanceDescription', `${file} must use balance description helper in statements`);
  assertIncludes(content, 'getCustomerLedgerReferenceDescription', `${file} must humanize ledger references in statements`);
}

const customerActivityFiles = [
  'ui/modules/customers/sections/CustomerActivitySection.tsx',
  'app/ui/modules/customers/sections/CustomerActivitySection.tsx',
];
for (const file of customerActivityFiles) {
  const content = read(file);
  assertIncludes(content, 'getCustomerLedgerDisplayTitle', `${file} must derive customer ledger labels from shared finance helpers`);
  assertIncludes(content, 'getCustomerLedgerReferenceDescription', `${file} must show humanized reference descriptions`);
}

console.log('Statement clarity review passed.', {
  checkedLedgerFiles: ledgerFiles.length,
  checkedDocumentFiles: documentFiles.length,
  checkedCustomerActivityFiles: customerActivityFiles.length,
});

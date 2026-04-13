export const MODULES = [
  'POS', 'Returns', 'Products', 'Categories', 'Customers', 'Suppliers', 'Purchases', 'Invoice Archive', 'Expenses',
  'Wallet Transfers', 'Service Machines', 'Wallets', 'Terminals', 'Perfumes', 'Stock Count', 'Barcode Center', 'Cashbox', 'Main Cashbox', 'Drawer Settlement',
  'Reports', 'Dashboard', 'Summary', 'Marketing', 'Repairs', 'Sales Staff',
  'Settings', 'AuditWatch', 'Admin', 'Developer Assistant'
] as const;

export type ModuleKey = (typeof MODULES)[number];

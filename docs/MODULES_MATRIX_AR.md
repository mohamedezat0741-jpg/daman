# Matrix

| Module | UI Route | Tables | Service | Status |
|---|---|---|---|---|
| POS | `/pos` | sales, sale_items, sale_payments | sales.service | production-grade base |
| Returns | `/returns` | returns, return_items | returns.service | production-grade base |
| Products | `/products` | products, product_barcodes, product_price_history | product/inventory services | strong |
| Categories | `/categories` | categories | master-data.service | good |
| Customers | `/customers` | customers, customer_ledgers, loyalty_ledgers | customer.service | good base, needs deeper analytics/export |
| Suppliers | `/suppliers` | suppliers, supplier_ledgers | master-data/query services | good base |
| Expenses | `/expenses` | expenses, expense_categories | expense.service | good |
| Wallets | `/wallets` | wallets, wallet_transactions, wallet_transfers | wallet/master-data services | strong |
| Terminals | `/terminals` | terminals | query/master-data services | usable |
| Perfumes | `/perfumes` | perfume_* | perfume.service | strong |
| Cashbox | `/cashbox` | cashboxes, cashbox_transactions | cash-management.service | strong |
| Main Cashbox | `/main-cashbox` | main_cashbox_transactions | cash-management/query services | good |
| Drawer Settlement | `/drawer-settlement` | drawer_sessions, drawer_movements | cash-management/query services | strong |
| Reports | `/reports` | query layer | query.service | strong |
| Dashboard | `/` | query layer | query.service | strong |
| Summary | `/summary` | query layer | query.service | strong |
| Marketing | `/marketing` | marketing_campaigns, marketing_logs, message_templates | master-data/query services | partial |
| Repairs | `/repairs` | repairs, repair_status_history, repair_payments | repair/master-data services | strong |
| Sales Staff | `/sales-staff` | sales-linked analytics | query/sales-staff services | partial |
| Settings | `/settings` | app_settings | master-data.service | good |
| AuditWatch | `/audit` | audit_logs | query.service | good |
| Admin | `/admin` | users, roles, permissions | admin.service + query.service | good base, permissions editor missing |
| Purchases | `/purchases` | purchases, purchase_items, purchase_payments, supplier_returns | purchase.service | good base, export/print deeper work pending |
| Invoice Archive | `/invoice-archive` | query layer | query.service | usable, needs deeper bulk export |
| Stock Count | `/stock-count` | stock_count_sessions, stock_count_lines | stock-count.service | good base |
| Barcode Center | `/barcode-center` | app_settings + products | barcode.service | good |

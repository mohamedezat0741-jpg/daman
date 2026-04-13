import { db, withTransaction } from './database.js';
import { hashPassword } from '../services/password.service.js';

function hasCoreSeed() {
  const row = db.prepare(`SELECT COUNT(*) as count FROM products`).get() as { count: number };
  return row.count > 0;
}

function upsertSetting(key: string, value: unknown) {
  db.prepare(`
    INSERT INTO app_settings (key, value_json, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at
  `).run(key, JSON.stringify(value), new Date().toISOString());
}

function ensureWarehouseProduct(warehouseId: string, productId: string, qty: number) {
  db.prepare(`
    INSERT INTO inventory_balances (id, warehouse_id, product_id, qty_on_hand, qty_reserved)
    VALUES (?, ?, ?, ?, 0)
    ON CONFLICT(warehouse_id, product_id) DO UPDATE SET qty_on_hand = excluded.qty_on_hand
  `).run(crypto.randomUUID(), warehouseId, productId, qty);
}

function ensureWalletOpeningBalance(walletId: string, amount: number, actorUserId: string, createdAt: string) {
  if (amount <= 0) return;
  const refId = `seed-${walletId}`;
  db.prepare(`
    INSERT OR IGNORE INTO wallet_transactions (
      id, wallet_id, direction, amount, fee_amount, net_amount, ref_type, ref_id, reference_code, created_at, created_by
    ) VALUES (?, ?, 'in', ?, 0, ?, 'seed_opening_balance', ?, 'SEED', ?, ?)
  `).run(crypto.randomUUID(), walletId, amount, amount, refId, createdAt, actorUserId);

  db.prepare(`
    INSERT OR IGNORE INTO financial_ledger_entries (
      id, account_type, account_id, direction, amount, fee_amount, net_amount,
      entity_type, entity_id, ref_type, reference_code, note,
      counterparty_account_type, counterparty_account_id, metadata_json, created_at, created_by
    ) VALUES (?, 'wallet', ?, 'in', ?, 0, ?, 'seed_opening_balance', ?, 'seed_opening_balance', 'SEED', 'رصيد افتتاحي للمحفظة', NULL, NULL, NULL, ?, ?)
  `).run(crypto.randomUUID(), walletId, amount, amount, refId, createdAt, actorUserId);
}

export function runSeed() {
  if (hasCoreSeed()) {
    return { seeded: false, reason: 'already-seeded' as const };
  }

  withTransaction(() => {
    const now = new Date().toISOString();

    const storeId = 'store-main';
    const warehouseId = 'wh-main';
    const adminId = 'user-admin';
    const cashierId = 'user-cashier';
    const roleAdminId = 'role-admin';
    const roleCashierId = 'role-cashier';
    const cashboxId = 'cashbox-main';
    const mainCashboxId = 'cashbox-hq';
    const wallet1 = 'wallet-vodafone';
    const wallet2 = 'wallet-etisalat';
    const terminal1 = 'terminal-fawry';
    const customerCash = 'cust-cash';
    const customerVip = 'cust-vip';
    const categoryPhones = 'cat-phones';
    const categoryPerfumes = 'cat-perfumes';
    const p1 = 'prod-phone';
    const p2 = 'prod-headphones';
    const p3 = 'prod-perfume';

    db.prepare(`INSERT OR IGNORE INTO stores (id, code, name, currency_code, timezone, created_at) VALUES (?, ?, ?, 'EGP', 'Africa/Cairo', ?)`)
      .run(storeId, 'MAIN', 'الفرع الرئيسي', now);

    db.prepare(`INSERT OR IGNORE INTO warehouses (id, name, code, warehouse_type) VALUES (?, ?, ?, 'main')`)
      .run(warehouseId, 'المخزن الرئيسي', 'MAIN-WH');

    db.prepare(`INSERT OR IGNORE INTO roles (id, code, name_ar, created_at) VALUES (?, 'admin', 'مدير النظام', ?), (?, 'cashier', 'كاشير', ?)`)
      .run(roleAdminId, now, roleCashierId, now);

    const permissions = [
      ['perm-pos-sale', 'POS', 'create_sale', 'POS.CREATE_SALE'],
      ['perm-ret-return', 'Returns', 'create_return', 'RETURNS.CREATE'],
      ['perm-prod-view', 'Products', 'view', 'PRODUCTS.VIEW'],
      ['perm-dashboard-view', 'Dashboard', 'view', 'DASHBOARD.VIEW'],
      ['perm-admin', 'Admin', 'manage', 'ADMIN.MANAGE'],
      ['perm-settings', 'Settings', 'manage', 'SETTINGS.MANAGE'],
      ['perm-cashbox-reconcile', 'Cashbox', 'reconcile', 'CASHBOX.RECONCILE'],
      ['perm-cashbox-close-session', 'Cashbox', 'close_session', 'CASHBOX.CLOSE_SESSION'],
      ['perm-fin-control-manage', 'Financial Control', 'manage', 'FINANCIAL_CONTROL.MANAGE'],
      ['perm-fin-control-adjust', 'Financial Control', 'adjust', 'FINANCIAL_CONTROL.ADJUST'],
      ['perm-repairs-create', 'Repairs', 'create', 'REPAIRS.CREATE'],
      ['perm-repairs-edit-status', 'Repairs', 'edit_status', 'REPAIRS.EDIT_STATUS'],
      ['perm-repairs-collect-payment', 'Repairs', 'collect_payment', 'REPAIRS.COLLECT_PAYMENT'],
      ['perm-wallet-transfers-create', 'Wallet Transfers', 'create', 'WALLET_TRANSFERS.CREATE'],
      ['perm-wallet-transfers-reverse', 'Wallet Transfers', 'reverse', 'WALLET_TRANSFERS.REVERSE'],
      ['perm-wallet-transfers-unlock-wallet', 'Wallet Transfers', 'unlock_wallet', 'WALLET_TRANSFERS.UNLOCK_WALLET']
    ];
    for (const [id, moduleKey, actionKey, code] of permissions) {
      db.prepare(`INSERT OR IGNORE INTO permissions (id, module_key, action_key, code) VALUES (?, ?, ?, ?)`)
        .run(id, moduleKey, actionKey, code);
    }

    db.prepare(`INSERT OR IGNORE INTO users (id, username, full_name, password_hash, is_active, created_at) VALUES (?, 'admin', 'مدير النظام', ?, 1, ?), (?, 'cashier', 'موظف الكاشير', ?, 1, ?)`)
      .run(adminId, hashPassword('demo-admin'), now, cashierId, hashPassword('demo-cashier'), now);

    db.prepare(`INSERT OR IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?), (?, ?)`)
      .run(adminId, roleAdminId, cashierId, roleCashierId);

    for (const permId of permissions.map((item) => item[0])) {
      db.prepare(`INSERT OR IGNORE INTO role_permissions (role_id, permission_id) VALUES (?, ?)`)
        .run(roleAdminId, permId);
    }
    db.prepare(`INSERT OR IGNORE INTO role_permissions (role_id, permission_id) VALUES
      (?, 'perm-pos-sale'),
      (?, 'perm-dashboard-view'),
      (?, 'perm-ret-return'),
      (?, 'perm-cashbox-reconcile'),
      (?, 'perm-cashbox-close-session'),
      (?, 'perm-repairs-create'),
      (?, 'perm-repairs-edit-status'),
      (?, 'perm-repairs-collect-payment'),
      (?, 'perm-wallet-transfers-create')`)
      .run(roleCashierId, roleCashierId, roleCashierId, roleCashierId, roleCashierId, roleCashierId, roleCashierId, roleCashierId, roleCashierId);

    db.prepare(`INSERT OR IGNORE INTO cashboxes (id, code, name, cashbox_kind, is_active) VALUES (?, 'POS-1', 'خزنة نقطة البيع', 'branch', 1), (?, 'HQ', 'الخزنة الرئيسية', 'main', 1)`)
      .run(cashboxId, mainCashboxId);

    db.prepare(`INSERT OR IGNORE INTO wallets (id, code, name, wallet_type, provider, phone, is_active) VALUES
      (?, 'VF-CASH', 'فودافون كاش', 'ewallet', 'Vodafone Cash', '01000000000', 1),
      (?, 'ET-CASH', 'اتصالات كاش', 'ewallet', 'Etisalat Cash', '01100000000', 1)
    `).run(wallet1, wallet2);

    db.prepare(`INSERT OR IGNORE INTO terminals (id, code, name, provider, is_active) VALUES (?, 'TERM-1', 'ماكينة 1', 'Fawry', 1)`)
      .run(terminal1);

    ensureWalletOpeningBalance(wallet1, 1500, adminId, now);
    ensureWalletOpeningBalance(wallet2, 750, adminId, now);

    db.prepare(`INSERT OR IGNORE INTO sales_staff (id, code, full_name, phone, commission_rate, monthly_target, user_id, is_active, created_at) VALUES
      ('staff-1', 'SALE-001', 'محمد عزت', '01022223333', 2.5, 250000, 'user-cashier', 1, ?),
      ('staff-2', 'SALE-002', 'سارة خالد', '01044445555', 3, 300000, NULL, 1, ?)
    `).run(now, now);

    db.prepare(`INSERT OR IGNORE INTO categories (id, parent_id, name, slug, created_at) VALUES (?, NULL, 'هواتف', 'phones', ?), (?, NULL, 'عطور', 'perfumes', ?)`)
      .run(categoryPhones, now, categoryPerfumes, now);

    db.prepare(`INSERT OR IGNORE INTO customers (id, code, name, phone, whatsapp, loyalty_points, balance, is_active, created_at) VALUES
      (?, 'CASH', 'عميل نقدي', NULL, NULL, 0, 0, 1, ?),
      (?, 'VIP-001', 'أحمد سامح', '01012345678', '01012345678', 120, 0, 1, ?)
    `).run(customerCash, now, customerVip, now);

    db.prepare(`INSERT OR IGNORE INTO suppliers (id, code, name, phone, whatsapp, balance, created_at) VALUES
      ('sup-1', 'SUP-001', 'المورد العام', '01200000000', '01200000000', 0, ?)
    `).run(now);

    db.prepare(`INSERT OR IGNORE INTO expense_categories (id, name) VALUES ('exp-rent', 'إيجار'), ('exp-delivery', 'شحن')`).run();

    db.prepare(`INSERT OR IGNORE INTO products (
        id, sku, name, short_name, category_id, product_type, unit_name, purchase_unit_name, sale_unit_name, brand_name, supplier_name, price_retail, price_wholesale, cost_price, tax_rate, min_stock, reorder_qty, shelf_code, unit_size_value, unit_size_unit, package_units_count, is_active, notes, created_at, updated_at
      ) VALUES
        (?, 'SKU-PHONE-001', 'هاتف DAMAN X1', 'DAMAN X1', ?, 'standard', 'قطعة', 'قطعة', 'قطعة', 'DAMAN', 'المورد العام', 14999, 14500, 12000, 14, 2, 4, 'A-01', NULL, NULL, 1, 1, NULL, ?, ?),
        (?, 'SKU-HEAD-001', 'سماعة لاسلكية', 'سماعة', ?, 'standard', 'قطعة', 'قطعة', 'قطعة', 'DAMAN Audio', 'المورد العام', 899, 850, 600, 14, 3, 6, 'B-02', NULL, NULL, 1, 1, NULL, ?, ?),
        (?, 'SKU-PERF-001', 'عطر ليلي 50مل', 'عطر ليلي', ?, 'perfume', 'عبوة', 'عبوة', 'عبوة', 'DAMAN Scents', 'المورد العام', 699, 650, 350, 14, 4, 6, 'P-01', 50, 'ml', 1, 1, NULL, ?, ?)
    `).run(p1, categoryPhones, now, now, p2, categoryPhones, now, now, p3, categoryPerfumes, now, now);

    db.prepare(`INSERT OR IGNORE INTO product_barcodes (id, product_id, code, code_type, is_primary) VALUES
      ('bar-1', ?, '6223000000011', 'EAN13', 1),
      ('bar-2', ?, '6223000000012', 'EAN13', 1),
      ('bar-3', ?, '6223000000013', 'EAN13', 1)
    `).run(p1, p2, p3);

    db.prepare(`INSERT OR IGNORE INTO perfume_materials (id, product_id, concentration) VALUES ('mat-1', ?, 0.2)`).run(p3);

    ensureWarehouseProduct(warehouseId, p1, 8);
    ensureWarehouseProduct(warehouseId, p2, 14);
    ensureWarehouseProduct(warehouseId, p3, 18);

    db.prepare(`INSERT OR IGNORE INTO repairs (id, repair_no, customer_id, device_name, issue_description, status, estimated_cost, deposit_amount, created_at)
      VALUES ('rep-1', 'REP-0001', ?, 'هاتف سامسونج', 'تغيير شاشة', 'received', 1800, 200, ?)`)
      .run(customerVip, now);

    db.prepare(`INSERT OR IGNORE INTO message_templates (id, code, name, body_text)
      VALUES ('msg-tpl-1', 'WELCOME', 'رسالة واتساب ترحيب', 'مرحبًا {{name}}، أهلًا بك في DAMAN POS')`).run();

    db.prepare(`INSERT OR IGNORE INTO marketing_campaigns (id, name, segment_json, template_id, status, created_at)
      VALUES ('mkt-camp-1', 'حملة عملاء VIP', ?, 'msg-tpl-1', 'draft', ?)`)
      .run(JSON.stringify({ audience: 'customers', tag: 'vip' }), now);


    db.prepare(`INSERT OR IGNORE INTO perfume_formulas (id, code, name, output_ml, total_cost, created_at, updated_at) VALUES ('formula-1', 'FORM-001', 'تركيبة العطر الليلي', 50, 350, ?, ?)`).run(now, now);
    db.prepare(`INSERT OR IGNORE INTO perfume_formula_items (id, formula_id, material_product_id, percentage, qty_ml, cost_snapshot) VALUES ('formula-item-1', 'formula-1', ?, 100, 50, 350)`).run(p3);

    const perfumeBrand = 'perf-brand-1';
    const perfumeItem = 'perf-item-1';
    const perfumeItem2 = 'perf-item-2';
    const perfumeSize30 = 'perf-size-30';
    const perfumeSize50 = 'perf-size-50';
    const rawOil = 'raw-oil-1';
    const rawAlcohol = 'raw-alcohol-1';
    const rawFixative = 'raw-fixative-1';
    const newFormula = 'perf-formula-v2-1';
    const size30Product = 'prod-perf-v2-30';
    const size50Product = 'prod-perf-v2-50';

    db.prepare(`INSERT OR IGNORE INTO perfume_brands (id, code, name, origin_country, notes, is_active, created_at, updated_at) VALUES (?, 'DS', 'DAMAN Scents', 'Egypt', 'البراند الأساسي لقسم العطور', 1, ?, ?)`)
      .run(perfumeBrand, now, now);
    db.prepare(`INSERT OR IGNORE INTO perfume_items (id, code, name, brand_id, category, fragrance_family, concentration_type, gender_target, launch_year, is_active, notes, created_at, updated_at)
      VALUES (?, 'A', 'عطر A', ?, 'رجالي', 'Woody', 'EDP', 'رجالي', 2025, 1, 'العطر الأساسي لقسم التركيبات', ?, ?),
             (?, 'Y', 'عطر Y', ?, 'شرقي', 'Oriental', 'EDP', 'يونيسكس', 2025, 1, 'عطر مقترح للعملاء', ?, ?)`)
      .run(perfumeItem, perfumeBrand, now, now, perfumeItem2, perfumeBrand, now, now);

    db.prepare(`INSERT OR IGNORE INTO products (
      id, sku, name, short_name, category_id, product_type, unit_name, purchase_unit_name, sale_unit_name, brand_name, price_retail, price_wholesale, cost_price, tax_rate, min_stock, reorder_qty, shelf_code, unit_size_value, unit_size_unit, package_units_count, is_active, notes, created_at, updated_at
    ) VALUES
      (?, 'PERF-A-30', 'عطر A 30ml', 'عطر A', ?, 'perfume', 'عبوة', 'عبوة', 'عبوة', 'DAMAN Scents', 450, 430, 0, 14, 0, 4, 'P-10', 30, 'ml', 1, 1, NULL, ?, ?),
      (?, 'PERF-A-50', 'عطر A 50ml', 'عطر A', ?, 'perfume', 'عبوة', 'عبوة', 'عبوة', 'DAMAN Scents', 650, 620, 0, 14, 0, 4, 'P-11', 50, 'ml', 1, 1, NULL, ?, ?)
    `).run(size30Product, categoryPerfumes, now, now, size50Product, categoryPerfumes, now, now);
    db.prepare(`INSERT OR IGNORE INTO product_barcodes (id, product_id, code, code_type, is_primary) VALUES
      ('bar-perf-a-30', ?, '6223000001030', 'EAN13', 1),
      ('bar-perf-a-50', ?, '6223000001050', 'EAN13', 1)
    `).run(size30Product, size50Product);
    db.prepare(`INSERT OR IGNORE INTO perfume_sizes (id, perfume_id, size_ml, barcode, price, product_id, created_at, updated_at) VALUES
      (?, ?, 30, '6223000001030', 450, ?, ?, ?),
      (?, ?, 50, '6223000001050', 650, ?, ?, ?)
    `).run(perfumeSize30, perfumeItem, size30Product, now, now, perfumeSize50, perfumeItem, size50Product, now, now);

    db.prepare(`INSERT OR IGNORE INTO perfume_raw_materials_v2 (id, name, material_type, unit_name, cost_per_ml, stock_ml, min_stock_ml, notes, created_at, updated_at) VALUES
      (?, 'زيت عطري A', 'oil', 'ml', 12, 5000, 500, NULL, ?, ?),
      (?, 'كحول عطري', 'alcohol', 'ml', 1.5, 8000, 800, NULL, ?, ?),
      (?, 'مثبت عطري', 'fixative', 'ml', 3, 3000, 300, NULL, ?, ?)
    `).run(rawOil, now, now, rawAlcohol, now, now, rawFixative, now, now);
    db.prepare(`INSERT OR IGNORE INTO perfume_formulas_v2 (id, perfume_id, cost_per_ml, created_at, updated_at) VALUES (?, ?, 5.85, ?, ?)`)
      .run(newFormula, perfumeItem, now, now);
    db.prepare(`INSERT OR IGNORE INTO perfume_formula_lines_v2 (id, formula_id, material_id, percentage, sort_order) VALUES
      ('pfl-v2-1', ?, ?, 40, 1),
      ('pfl-v2-2', ?, ?, 30, 2),
      ('pfl-v2-3', ?, ?, 30, 3)
    `).run(newFormula, rawOil, newFormula, rawAlcohol, newFormula, rawFixative);
    db.prepare(`INSERT OR IGNORE INTO perfume_recommendations_v2 (id, perfume_id, recommended_perfume_id, score, reason, created_at)
      VALUES ('perf-rec-1', ?, ?, 0.9, 'يناسب نفس الذوق مع ثبات أعلى', ?)`)
.run(perfumeItem, perfumeItem2, now);
    ensureWarehouseProduct(warehouseId, size30Product, 4);
    ensureWarehouseProduct(warehouseId, size50Product, 6);

    upsertSetting('app.general', {
      companyName: 'DAMAN POS',
      currency: 'EGP',
      locale: 'ar-EG',
      direction: 'rtl'
    });
    upsertSetting('sales.policy', {
      allowNegativeStock: false,
      defaultReceiptProfile: 'thermal80',
      requireCustomerForReturn: false,
      allowNegativeCashbox: false,
      allowNegativeWallet: false,
      allowCustomerOverpayment: false,
      allowRepairOverpayment: false,
      allowPurchaseOverpayment: false,
      blockInactiveCustomerSales: true
    });
    upsertSetting('loyalty.config', {
      enabled: true,
      amountPerPoint: 10,
      pointValue: 0.05
    });
    upsertSetting('system.lifecycle', {
      seededAt: now,
      version: '0.4.0'
    });
    upsertSetting('whatsapp.config', {
      enabled: true,
      autoStart: false,
      headless: true,
      sessionName: 'daman-pos',
      browserExecutablePath: '',
      testPhone: '',
      testMessage: 'هذه رسالة تجريبية من مركز واتساب داخل DAMAN POS'
    });
  });

  return { seeded: true };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const result = runSeed();
  console.log(result.seeded ? 'Seed data inserted successfully.' : `Seed skipped: ${result.reason}`);
}

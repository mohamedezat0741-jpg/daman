import { db } from '../db/database.js';

type CashboxAccountRow = {
  cashboxId: string;
  accountId: string;
  accountType: 'cash';
  accountKey: string;
};

function normalizeCode(value: string) {
  return String(value || '').trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'UNKNOWN';
}

export class FinancialAccountService {
  ensureCashboxAccount(cashboxId: string): CashboxAccountRow {
    const cashbox = db.prepare(`SELECT id, code FROM cashboxes WHERE id = ? LIMIT 1`).get(cashboxId) as { id: string; code: string } | undefined;
    if (!cashbox) throw new Error('الخزنة غير موجودة لإنشاء حساب مالي لها');

    const existing = db.prepare(`
      SELECT cashbox_id as cashboxId, account_id as accountId, account_type as accountType, account_key as accountKey
      FROM cashbox_accounts
      WHERE cashbox_id = ?
      LIMIT 1
    `).get(cashbox.id) as CashboxAccountRow | undefined;
    if (existing) return existing;

    const accountId = `ACC_CASH_${normalizeCode(cashbox.code || cashbox.id)}`;
    const accountKey = `cash:${accountId}`;
    const createdAt = new Date().toISOString();
    db.prepare(`
      INSERT OR IGNORE INTO cashbox_accounts (cashbox_id, account_id, account_type, account_key, created_at)
      VALUES (?, ?, 'cash', ?, ?)
    `).run(cashbox.id, accountId, accountKey, createdAt);

    const row = db.prepare(`
      SELECT cashbox_id as cashboxId, account_id as accountId, account_type as accountType, account_key as accountKey
      FROM cashbox_accounts
      WHERE cashbox_id = ?
      LIMIT 1
    `).get(cashbox.id) as CashboxAccountRow | undefined;
    if (!row) throw new Error('فشل إنشاء حساب الخزنة المالي');
    return row;
  }
}

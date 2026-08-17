import crypto from 'node:crypto';
import { db } from '../db/database.js';

export class CustomerAccountService {
  addEntry(input: {
    customerId: string;
    entryType: 'debit' | 'credit';
    amount: number;
    refType: string;
    refId: string;
    createdAt: string;
    createdBy: string;
  }) {
    const current = db.prepare(`SELECT balance FROM customers WHERE id = ?`).get(input.customerId) as { balance: number } | undefined;
    if (!current) throw new Error('العميل غير موجود');
    const nextBalance = input.entryType === 'debit'
      ? current.balance + input.amount
      : current.balance - input.amount;

    db.prepare(`UPDATE customers SET balance = ? WHERE id = ?`).run(nextBalance, input.customerId);
    db.prepare(`
      INSERT INTO customer_ledgers (
        id, customer_id, entry_type, amount, balance_after, ref_type, ref_id, created_at, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      crypto.randomUUID(),
      input.customerId,
      input.entryType,
      input.amount,
      nextBalance,
      input.refType,
      input.refId,
      input.createdAt,
      input.createdBy
    );

    return nextBalance;
  }
}

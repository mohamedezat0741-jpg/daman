import crypto from 'node:crypto';
import { db } from '../db/database.js';
import { prepareFinancialIntegrityContext, assertLedgerWriteRecorded } from './financial-integrity-guard.js';

export type JournalAccountType = 'cash' | 'cashbox' | 'main_cashbox' | 'wallet' | 'revenue' | 'expense' | 'system';
type JournalSide = 'debit' | 'credit';

export type JournalLineInput = {
  accountType: JournalAccountType;
  accountId: string;
  side: JournalSide;
  amount: number;
  note?: string;
};

type BalancedJournalInput = {
  entryType: string;
  entityType: string;
  entityId: string;
  refType: string;
  referenceCode?: string | null;
  lines: JournalLineInput[];
  metadata?: Record<string, unknown>;
  correlationId?: string | null;
  createdAt: string;
  createdBy: string;
};

function round2(value: number) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

function buildAccountKey(accountType: JournalAccountType, accountId: string) {
  return `${accountType}:${accountId}`;
}

export class FinancialJournalService {
  postBalancedEntry(input: BalancedJournalInput) {
    if (!input.entryType?.trim()) throw new Error('entryType مطلوب للقيد المالي');
    if (!input.entityType?.trim()) throw new Error('entityType مطلوب للقيد المالي');
    if (!input.entityId?.trim()) throw new Error('entityId مطلوب للقيد المالي');
    if (!input.refType?.trim()) throw new Error('refType مطلوب للقيد المالي');
    if (!Array.isArray(input.lines) || input.lines.length < 2) throw new Error('القيد المالي يحتاج طرفين على الأقل');

    const lines = input.lines.map((line, index) => {
      const amount = round2(Number(line.amount ?? 0));
      if (!line.accountId?.trim()) throw new Error('accountId مطلوب في سطر القيد المالي');
      if (line.side !== 'debit' && line.side !== 'credit') throw new Error('طرف القيد المالي غير صالح');
      if (!Number.isFinite(amount) || amount <= 0) throw new Error('قيمة سطر القيد المالي يجب أن تكون أكبر من صفر');
      return {
        ...line,
        amount,
        lineOrder: index + 1,
        accountKey: buildAccountKey(line.accountType, line.accountId)
      };
    });

    const totalDebit = round2(lines.filter((line) => line.side === 'debit').reduce((sum, line) => sum + line.amount, 0));
    const totalCredit = round2(lines.filter((line) => line.side === 'credit').reduce((sum, line) => sum + line.amount, 0));
    if (Math.abs(totalDebit - totalCredit) > 0.009) {
      throw new Error(`القيد المالي غير متزن: debit=${totalDebit}, credit=${totalCredit}`);
    }

    const guard = prepareFinancialIntegrityContext({
      scope: 'financial_journal.post_balanced_entry',
      origin: `${input.entityType}:${input.refType}`,
      entityType: input.entityType,
      entityId: input.entityId,
      refType: input.refType,
      metadata: input.metadata,
      correlationId: input.correlationId ?? undefined,
      createdAt: input.createdAt,
      createdBy: input.createdBy
    });

    const journalId = crypto.randomUUID();
    const result = db.prepare(`
      INSERT INTO financial_journal_entries (
        id, entry_type, entity_type, entity_id, ref_type, reference_code,
        total_debit, total_credit, status, metadata_json, correlation_id,
        created_at, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'posted', ?, ?, ?, ?)
    `).run(
      journalId,
      input.entryType,
      input.entityType,
      input.entityId,
      input.refType,
      input.referenceCode ?? null,
      totalDebit,
      totalCredit,
      JSON.stringify(guard.metadata),
      guard.correlationId,
      input.createdAt,
      input.createdBy
    );

    const insertLine = db.prepare(`
      INSERT INTO financial_journal_lines (
        id, journal_id, account_type, account_id, account_key,
        side, amount, note, line_order, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const line of lines) {
      insertLine.run(
        crypto.randomUUID(),
        journalId,
        line.accountType,
        line.accountId,
        line.accountKey,
        line.side,
        line.amount,
        line.note ?? null,
        line.lineOrder,
        input.createdAt
      );
    }

    assertLedgerWriteRecorded({
      scope: 'financial_journal.post_balanced_entry',
      entityType: input.entityType,
      entityId: input.entityId,
      refType: input.refType,
      correlationId: guard.correlationId,
      metadata: guard.metadata,
      createdAt: input.createdAt,
      createdBy: input.createdBy,
      changes: Number(result.changes ?? 0)
    });

    return { journalId, totalDebit, totalCredit };
  }

  getAccountBalance(accountType: JournalAccountType, accountId: string) {
    const row = db.prepare(`
      SELECT COALESCE(SUM(CASE side WHEN 'debit' THEN amount ELSE -amount END), 0) as balance
      FROM financial_journal_lines
      WHERE account_type = ? AND account_id = ?
    `).get(accountType, accountId) as { balance: number } | undefined;
    return Number(row?.balance ?? 0);
  }
}

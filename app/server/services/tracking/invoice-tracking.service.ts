import { randomBytes } from 'node:crypto';
import { db } from '../../db/database.js';
import {
  encodeTrackingCode,
  isValidTrackingCode,
  normalizeTrackingCodeInput,
} from '../../../shared/tracking/tracking-code.js';
import type { InvoiceTrackingView } from '../../../shared/types/ipc.js';

// Phase 95B/96: invoice public tracking foundation. The SAFE InvoiceTrackingView (excludes
// cost_price, margins, internal ids, customer PII, and ledger details) is declared in
// shared/types/ipc.ts. This service NEVER touches createSale, totals, tax, discount, payments, or
// cashbox; the only column it ever writes is sales.public_tracking_code.

const MAX_GENERATION_ATTEMPTS = 5;

export class InvoiceTrackingService {
  // Idempotent: returns the existing code for a sale, or generates + persists a unique one.
  // Writes ONLY the public_tracking_code column (race-safe via WHERE ... IS NULL + unique index).
  ensureTrackingCode(saleId: string): string {
    const existing = db
      .prepare('SELECT public_tracking_code AS code FROM sales WHERE id = ?')
      .get(saleId) as { code: string | null } | undefined;
    if (!existing) {
      throw new Error('sale_not_found');
    }
    if (existing.code) {
      return existing.code;
    }
    for (let attempt = 0; attempt < MAX_GENERATION_ATTEMPTS; attempt += 1) {
      const candidate = encodeTrackingCode(randomBytes(10));
      try {
        const result = db
          .prepare('UPDATE sales SET public_tracking_code = ? WHERE id = ? AND public_tracking_code IS NULL')
          .run(candidate, saleId) as { changes: number | bigint };
        if (Number(result.changes) > 0) {
          return candidate;
        }
        // changes === 0 => a concurrent writer already set a code; re-read and return it.
        const reread = db
          .prepare('SELECT public_tracking_code AS code FROM sales WHERE id = ?')
          .get(saleId) as { code: string | null } | undefined;
        if (reread?.code) {
          return reread.code;
        }
      } catch (error) {
        // UNIQUE collision on the candidate => retry with fresh randomness.
        if (attempt === MAX_GENERATION_ATTEMPTS - 1) {
          throw error;
        }
      }
    }
    throw new Error('tracking_code_generation_failed');
  }

  // Read-only: resolve a sale's SAFE public status by tracking code. Returns null on invalid/not-found.
  lookupByTrackingCode(code: string): InvoiceTrackingView | null {
    const normalized = normalizeTrackingCodeInput(code);
    if (!isValidTrackingCode(normalized)) {
      return null;
    }
    const sale = db
      .prepare(
        `SELECT invoice_no AS invoiceNo, status, created_at AS createdAt, total
         FROM sales
         WHERE public_tracking_code = ?`,
      )
      .get(normalized) as { invoiceNo: string; status: string; createdAt: string; total: number } | undefined;
    if (!sale) {
      return null;
    }
    const items = db
      .prepare(
        `SELECT COUNT(*) AS n
         FROM sale_items si JOIN sales s ON s.id = si.sale_id
         WHERE s.public_tracking_code = ?`,
      )
      .get(normalized) as { n: number };
    const pay = db
      .prepare(
        `SELECT COALESCE(SUM(sp.amount), 0) AS paid
         FROM sale_payments sp JOIN sales s ON s.id = sp.sale_id
         WHERE s.public_tracking_code = ?`,
      )
      .get(normalized) as { paid: number };
    const ret = db
      .prepare(
        `SELECT COUNT(*) AS n
         FROM return_items ri
           JOIN returns r ON r.id = ri.return_id
           JOIN sales s ON s.id = r.sale_id
         WHERE s.public_tracking_code = ?`,
      )
      .get(normalized) as { n: number };

    const total = Number(sale.total ?? 0);
    const paid = Number(pay.paid ?? 0);
    const paymentStatus: InvoiceTrackingView['paymentStatus'] =
      total > 0 && paid >= total ? 'paid' : paid > 0 ? 'partial' : 'unpaid';

    return {
      trackingCode: normalized,
      invoiceNo: sale.invoiceNo,
      status: sale.status,
      createdAt: sale.createdAt,
      itemCount: Number(items.n ?? 0),
      total,
      paymentStatus,
      returned: Number(ret.n ?? 0) > 0,
    };
  }
}

// Ready instance for a future consumer (P96 IPC/UI). Not wired to any IPC route in Phase 95B.
export const invoiceTrackingService = new InvoiceTrackingService();

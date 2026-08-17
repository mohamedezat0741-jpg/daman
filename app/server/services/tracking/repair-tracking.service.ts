import { randomBytes } from 'node:crypto';
import { db } from '../../db/database.js';
import {
  encodeTrackingCode,
  isValidTrackingCode,
  normalizeTrackingCodeInput,
} from '../../../shared/tracking/tracking-code.js';
import type { RepairTrackingView } from '../../../shared/types/ipc.js';

// Phase 101/102: repair public tracking foundation. Reuses the shared TRK- code util (no new util).
// The SAFE RepairTrackingView (excludes internal id, customer_id, customer name/phone PII, ledger,
// payment-channel details, repair_status_history notes, and any raw cost/margin/profit) is declared in
// shared/types/ipc.ts. amountDue is the customer-facing remainder of the quote (estimated_cost − paid),
// never an internal cost. This service NEVER touches repair status, repair_payments, customer_ledgers,
// cashbox, wallet, terminal, delivered_at, or postRepairChargeIfNeeded; the only column it ever writes
// is repairs.public_tracking_code.

const MAX_GENERATION_ATTEMPTS = 5;

export class RepairTrackingService {
  // Idempotent: returns the existing code for a repair, or generates + persists a unique one.
  // Writes ONLY the public_tracking_code column (race-safe via WHERE ... IS NULL + unique index).
  ensureTrackingCode(repairId: string): string {
    const existing = db
      .prepare('SELECT public_tracking_code AS code FROM repairs WHERE id = ?')
      .get(repairId) as { code: string | null } | undefined;
    if (!existing) {
      throw new Error('repair_not_found');
    }
    if (existing.code) {
      return existing.code;
    }
    for (let attempt = 0; attempt < MAX_GENERATION_ATTEMPTS; attempt += 1) {
      const candidate = encodeTrackingCode(randomBytes(10));
      try {
        const result = db
          .prepare('UPDATE repairs SET public_tracking_code = ? WHERE id = ? AND public_tracking_code IS NULL')
          .run(candidate, repairId) as { changes: number | bigint };
        if (Number(result.changes) > 0) {
          return candidate;
        }
        // changes === 0 => a concurrent writer already set a code; re-read and return it.
        const reread = db
          .prepare('SELECT public_tracking_code AS code FROM repairs WHERE id = ?')
          .get(repairId) as { code: string | null } | undefined;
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

  // Read-only: resolve a repair's SAFE public status by tracking code. Returns null on invalid/not-found.
  lookupByTrackingCode(code: string): RepairTrackingView | null {
    const normalized = normalizeTrackingCodeInput(code);
    if (!isValidTrackingCode(normalized)) {
      return null;
    }
    const repair = db
      .prepare(
        `SELECT id, repair_no AS repairNo, device_name AS deviceName, status,
                created_at AS createdAt, estimated_cost AS estimatedCost
         FROM repairs
         WHERE public_tracking_code = ?`,
      )
      .get(normalized) as
      | { id: string; repairNo: string; deviceName: string; status: string; createdAt: string; estimatedCost: number }
      | undefined;
    if (!repair) {
      return null;
    }
    // Timeline = status transitions + timestamps ONLY (notes are intentionally excluded).
    const timeline = db
      .prepare(
        `SELECT new_status AS status, changed_at AS at
         FROM repair_status_history
         WHERE repair_id = ?
         ORDER BY changed_at ASC`,
      )
      .all(repair.id) as Array<{ status: string; at: string }>;
    const pay = db
      .prepare('SELECT COALESCE(SUM(amount), 0) AS paid FROM repair_payments WHERE repair_id = ?')
      .get(repair.id) as { paid: number };

    const estimatedCost = Number(repair.estimatedCost ?? 0);
    const paid = Number(pay.paid ?? 0);
    const amountDue = Math.max(0, estimatedCost - paid);
    const paymentStatus: RepairTrackingView['paymentStatus'] =
      estimatedCost > 0 && paid >= estimatedCost ? 'paid' : paid > 0 ? 'partial' : 'unpaid';
    const updatedAt = timeline.length > 0 ? timeline[timeline.length - 1].at : repair.createdAt;

    return {
      trackingCode: normalized,
      repairNo: repair.repairNo,
      deviceName: repair.deviceName,
      status: repair.status,
      createdAt: repair.createdAt,
      updatedAt,
      timeline,
      amountDue,
      paymentStatus,
    };
  }
}

// Ready instance for a future consumer (Phase 102 IPC/UI). Not wired to any IPC route in Phase 101.
export const repairTrackingService = new RepairTrackingService();

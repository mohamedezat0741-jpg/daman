import { withTransaction, db } from '../db/database.js';
import { AuditService } from './audit.service.js';

export class SalesStaffService {
  constructor(private readonly auditService = new AuditService()) {}

  createStaff(input: {
    code: string;
    fullName: string;
    phone?: string;
    commissionRate: number;
    monthlyTarget: number;
    userId?: string;
    actorUserId: string;
  }) {
    if (!input.code.trim()) throw new Error('كود المندوب مطلوب');
    if (!input.fullName.trim()) throw new Error('اسم المندوب مطلوب');

    return withTransaction(() => {
      const salesStaffId = crypto.randomUUID();
      const createdAt = new Date().toISOString();
      db.prepare(`
        INSERT INTO sales_staff (
          id, code, full_name, phone, commission_rate, monthly_target, user_id, is_active, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)
      `).run(
        salesStaffId,
        input.code.trim(),
        input.fullName.trim(),
        input.phone?.trim() || null,
        input.commissionRate,
        input.monthlyTarget,
        input.userId || null,
        createdAt
      );

      this.auditService.record({
        actorUserId: input.actorUserId,
        actionType: 'sales_staff.created',
        moduleKey: 'Sales Staff',
        entityType: 'sales_staff',
        entityId: salesStaffId,
        metadata: input,
        createdAt
      });

      return { salesStaffId, createdAt };
    });
  }

  addCommission(input: { salesStaffId: string; saleId: string; saleTotal: number; createdAt: string }) {
    const staff = db.prepare(`SELECT commission_rate as commissionRate FROM sales_staff WHERE id = ?`).get(input.salesStaffId) as { commissionRate: number } | undefined;
    if (!staff) return null;
    const commissionAmount = Number(((input.saleTotal * staff.commissionRate) / 100).toFixed(2));
    db.prepare(`
      INSERT INTO sales_staff_commissions (id, sales_staff_id, sale_id, commission_amount, commission_rate, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(crypto.randomUUID(), input.salesStaffId, input.saleId, commissionAmount, staff.commissionRate, input.createdAt);
    return { commissionAmount, commissionRate: staff.commissionRate };
  }
}

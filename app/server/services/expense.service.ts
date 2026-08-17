import { withTransaction } from '../db/database.js';
import { CashboxRepository } from '../repositories/cashbox.repository.js';
import { AuditService } from './audit.service.js';
import { db } from '../db/database.js';
import { PermissionService } from './permission.service.js';
import { FinancialPostingService } from './financial-posting.service.js';

function normalizeExpenseCategoryName(value: string) {
  return String(value ?? '').trim().replace(/\s+/g, ' ');
}

export class ExpenseService {
  constructor(
    private readonly cashboxRepo = new CashboxRepository(),
    private readonly auditService = new AuditService(),
    private readonly permissionService = new PermissionService(),
    private readonly financialPostingService = new FinancialPostingService(cashboxRepo)
  ) {}


  createExpenseCategory(input: {
    name: string;
    userId: string;
  }) {
    this.permissionService.ensure(input.userId, 'Expenses', 'create_category', 'ليس لديك صلاحية إضافة بند مصروف جديد');
    const name = normalizeExpenseCategoryName(input.name);
    if (!name) throw new Error('اسم بند المصروف مطلوب');

    return withTransaction(() => {
      const existing = db.prepare(`SELECT id, name FROM expense_categories WHERE LOWER(TRIM(name)) = LOWER(TRIM(?)) LIMIT 1`).get(name) as { id: string; name: string } | undefined;
      if (existing?.id) throw new Error('بند المصروف موجود بالفعل');

      const categoryId = crypto.randomUUID();
      const createdAt = new Date().toISOString();
      db.prepare(`INSERT INTO expense_categories (id, name) VALUES (?, ?)`).run(categoryId, name);

      this.auditService.record({
        actorUserId: input.userId,
        actionType: 'expense.category_created',
        moduleKey: 'Expenses',
        entityType: 'expense_category',
        entityId: categoryId,
        metadata: { name },
        createdAt
      });

      return { categoryId, name, createdAt };
    });
  }

  createExpense(input: {
    categoryId: string;
    cashboxId: string;
    amount: number;
    note?: string;
    userId: string;
  }) {
    this.permissionService.ensure(input.userId, 'Expenses', 'create', 'ليس لديك صلاحية تسجيل مصروف');
    if (input.amount <= 0) throw new Error('قيمة المصروف يجب أن تكون أكبر من صفر');

    return withTransaction(() => {
      const category = db.prepare(`SELECT id FROM expense_categories WHERE id = ? LIMIT 1`).get(input.categoryId) as { id: string } | undefined;
      if (!category?.id) throw new Error('بند المصروف غير موجود');

      const expenseId = crypto.randomUUID();
      const createdAt = new Date().toISOString();
      db.prepare(`
        INSERT INTO expenses (id, category_id, cashbox_id, amount, note, created_at, created_by)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(
        expenseId,
        input.categoryId,
        input.cashboxId,
        input.amount,
        input.note ?? null,
        createdAt,
        input.userId
      );

      this.financialPostingService.postExpense({
        entityType: 'expense',
        entityId: expenseId,
        amount: input.amount,
        method: 'cash',
        cashboxId: input.cashboxId,
        note: input.note ?? 'مصروف',
        categoryId: input.categoryId,
        createdAt,
        createdBy: input.userId
      });

      this.auditService.record({
        actorUserId: input.userId,
        actionType: 'expense.created',
        moduleKey: 'Expenses',
        entityType: 'expense',
        entityId: expenseId,
        metadata: input,
        createdAt
      });

      return { expenseId, createdAt };
    });
  }
}

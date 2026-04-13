import { db } from '../db/database.js';

type RawRuleRecord = Record<string, unknown> | null | undefined;

export type SalesPolicyRules = {
  defaultReceiptProfile: string;
  allowNegativeStock: boolean;
  requireCustomerForReturn: boolean;
  allowNegativeCashbox: boolean;
  allowNegativeWallet: boolean;
  allowCustomerOverpayment: boolean;
  allowRepairOverpayment: boolean;
  allowPurchaseOverpayment: boolean;
  blockInactiveCustomerSales: boolean;
};

const DEFAULT_RULES: SalesPolicyRules = {
  defaultReceiptProfile: 'thermal80',
  allowNegativeStock: false,
  requireCustomerForReturn: false,
  allowNegativeCashbox: false,
  allowNegativeWallet: false,
  allowCustomerOverpayment: false,
  allowRepairOverpayment: false,
  allowPurchaseOverpayment: false,
  blockInactiveCustomerSales: true
};

function normalizeBoolean(value: unknown, fallback: boolean) {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (['true', '1', 'yes', 'on'].includes(normalized)) return true;
    if (['false', '0', 'no', 'off'].includes(normalized)) return false;
  }
  return fallback;
}

function normalizeString(value: unknown, fallback: string) {
  const normalized = typeof value === 'string' ? value.trim() : '';
  return normalized || fallback;
}

export function normalizeSalesPolicy(value: RawRuleRecord): SalesPolicyRules {
  const source = value && typeof value === 'object' ? value : {};
  return {
    defaultReceiptProfile: normalizeString(source.defaultReceiptProfile, DEFAULT_RULES.defaultReceiptProfile),
    allowNegativeStock: normalizeBoolean(source.allowNegativeStock, DEFAULT_RULES.allowNegativeStock),
    requireCustomerForReturn: normalizeBoolean(source.requireCustomerForReturn, DEFAULT_RULES.requireCustomerForReturn),
    allowNegativeCashbox: normalizeBoolean(source.allowNegativeCashbox, DEFAULT_RULES.allowNegativeCashbox),
    allowNegativeWallet: normalizeBoolean(source.allowNegativeWallet, DEFAULT_RULES.allowNegativeWallet),
    allowCustomerOverpayment: normalizeBoolean(source.allowCustomerOverpayment, DEFAULT_RULES.allowCustomerOverpayment),
    allowRepairOverpayment: normalizeBoolean(source.allowRepairOverpayment, DEFAULT_RULES.allowRepairOverpayment),
    allowPurchaseOverpayment: normalizeBoolean(source.allowPurchaseOverpayment, DEFAULT_RULES.allowPurchaseOverpayment),
    blockInactiveCustomerSales: normalizeBoolean(source.blockInactiveCustomerSales, DEFAULT_RULES.blockInactiveCustomerSales)
  };
}

export class BusinessRulesService {
  getRules(): SalesPolicyRules {
    const row = db.prepare(`SELECT value_json as valueJson FROM app_settings WHERE key = 'sales.policy'`).get() as { valueJson?: string } | undefined;
    if (!row?.valueJson) return { ...DEFAULT_RULES };
    try {
      return normalizeSalesPolicy(JSON.parse(row.valueJson));
    } catch {
      return { ...DEFAULT_RULES };
    }
  }

  assertCustomerPaymentAllowed(currentBalance: number, amount: number) {
    const rules = this.getRules();
    if (rules.allowCustomerOverpayment) return;
    const normalizedBalance = Number(currentBalance ?? 0);
    const normalizedAmount = Number(amount ?? 0);
    if (normalizedAmount <= 0) return;
    if (normalizedBalance <= 0) throw new Error('لا يمكن تسجيل سداد على عميل ليس عليه رصيد مستحق');
    if (normalizedAmount - normalizedBalance > 0.01) {
      throw new Error(`السداد يتجاوز المديونية الحالية للعميل (${normalizedBalance})`);
    }
  }

  assertRepairPaymentAllowed(remainingBalance: number, amount: number) {
    const rules = this.getRules();
    if (rules.allowRepairOverpayment) return;
    if (Number(amount ?? 0) - Number(remainingBalance ?? 0) > 0.01) {
      throw new Error(`الدفعة أكبر من المتبقي على أمر الصيانة (${remainingBalance})`);
    }
  }

  assertPurchasePaymentAllowed(remainingBalance: number, amount: number) {
    const rules = this.getRules();
    if (rules.allowPurchaseOverpayment) return;
    if (Number(amount ?? 0) - Number(remainingBalance ?? 0) > 0.01) {
      throw new Error(`السداد يتجاوز المتبقي على فاتورة الشراء (${remainingBalance})`);
    }
  }

  assertCustomerAllowedForReturn(customerId?: string | null) {
    const rules = this.getRules();
    if (rules.requireCustomerForReturn && !String(customerId ?? '').trim()) {
      throw new Error('سياسة البيع الحالية تلزم تحديد العميل قبل حفظ المرتجع');
    }
  }

  assertInactiveCustomerSalesAllowed(isActive: boolean) {
    const rules = this.getRules();
    if (rules.blockInactiveCustomerSales && !isActive) {
      throw new Error('العميل غير نشط ولا تسمح قواعد التشغيل الحالية بالبيع له');
    }
  }

  shouldAllowNegativeStock() {
    return this.getRules().allowNegativeStock;
  }

  shouldAllowNegativeCashbox() {
    return this.getRules().allowNegativeCashbox;
  }

  shouldAllowNegativeWallet() {
    return this.getRules().allowNegativeWallet;
  }
}

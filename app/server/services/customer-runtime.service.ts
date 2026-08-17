import { db } from '../db/database.js';
import type { CustomerRuntimeMode, CustomerRuntimeSnapshot } from '../../shared/types/domain.js';

type RuntimeCustomerRow = {
  id?: string | null;
  name?: string | null;
  phone?: string | null;
  whatsapp?: string | null;
  customerType?: string | null;
  customer_type?: string | null;
  customerMode?: string | null;
  customer_mode?: string | null;
  isAnonymous?: number | boolean | null;
  is_anonymous?: number | boolean | null;
  isQuickCustomer?: number | boolean | null;
  is_quick_customer?: number | boolean | null;
  marketingOptIn?: number | boolean | null;
  marketing_opt_in?: number | boolean | null;
};

const LEGACY_CASH_IDS = new Set(['cust-cash', 'cash-customer', 'cash']);
const LEGACY_CASH_CODES = new Set(['CASH']);
const LEGACY_CASH_NAMES = new Set(['عميل نقدي', 'cash customer', 'cash']);

function asFlag(value: number | boolean | null | undefined, fallback = false) {
  if (typeof value === 'boolean') return value;
  if (value == null) return fallback;
  return Number(value) === 1;
}

export function normalizePhoneForLookup(value?: string | null) {
  const arabicDigits: Record<string, string> = {
    '٠': '0',
    '١': '1',
    '٢': '2',
    '٣': '3',
    '٤': '4',
    '٥': '5',
    '٦': '6',
    '٧': '7',
    '٨': '8',
    '٩': '9',
    '۰': '0',
    '۱': '1',
    '۲': '2',
    '۳': '3',
    '۴': '4',
    '۵': '5',
    '۶': '6',
    '۷': '7',
    '۸': '8',
    '۹': '9'
  };
  const normalized = String(value ?? '')
    .replace(/[٠-٩۰-۹]/g, (digit) => arabicDigits[digit] ?? digit)
    .replace(/[^\d]/g, '');
  return normalized || null;
}

export function isLegacyCashCustomer(row?: RuntimeCustomerRow | null) {
  if (!row) return false;
  const id = String(row.id ?? '').trim().toLowerCase();
  const code = String((row as any).code ?? '').trim().toUpperCase();
  const name = String(row.name ?? '').trim();
  return LEGACY_CASH_IDS.has(id)
    || LEGACY_CASH_CODES.has(code)
    || LEGACY_CASH_NAMES.has(name)
    || LEGACY_CASH_NAMES.has(name.toLowerCase());
}

export function resolveCustomerRuntimeMode(row?: RuntimeCustomerRow | null): CustomerRuntimeMode {
  if (!row?.id) return 'anonymous';
  if (asFlag(row.isAnonymous ?? row.is_anonymous) || isLegacyCashCustomer(row)) return 'anonymous';

  const rawMode = String(row.customerMode ?? row.customer_mode ?? '').trim();
  if (rawMode === 'anonymous' || rawMode === 'quick' || rawMode === 'registered' || rawMode === 'business') {
    return rawMode;
  }

  if (asFlag(row.isQuickCustomer ?? row.is_quick_customer)) return 'quick';
  const customerType = String(row.customerType ?? row.customer_type ?? '').trim();
  if (['business', 'wholesale', 'corporate', 'credit'].includes(customerType)) return 'business';
  return 'registered';
}

export function buildCustomerRuntimeSnapshot(row?: RuntimeCustomerRow | null): CustomerRuntimeSnapshot {
  const mode = resolveCustomerRuntimeMode(row);
  const isAnonymous = mode === 'anonymous';
  const isQuickCustomer = mode === 'quick';
  const isBusiness = mode === 'business';
  const isRegistered = mode === 'registered';
  const phone = row?.phone?.trim() || row?.whatsapp?.trim() || null;
  const marketingOptIn = asFlag(row?.marketingOptIn ?? row?.marketing_opt_in, true);
  const hasContact = Boolean(phone);
  const customerId = isAnonymous ? null : String(row?.id ?? '').trim() || null;
  const confidenceLevel = isAnonymous ? 'low' : isQuickCustomer ? (hasContact ? 'medium' : 'low') : 'high';

  return {
    mode,
    customerId,
    displayName: isAnonymous ? 'بيع سريع' : String(row?.name ?? '').trim() || 'عميل',
    phone,
    isMarketingEligible: Boolean(customerId && marketingOptIn && hasContact),
    isLoyaltyEligible: Boolean(customerId && !isAnonymous),
    isCouponEligible: Boolean(customerId && !isAnonymous && marketingOptIn),
    isAnonymous,
    isQuickCustomer,
    isRegistered,
    isBusiness,
    confidenceLevel
  };
}

export function getCustomerRuntimeSnapshot(customerId?: string | null): CustomerRuntimeSnapshot {
  const id = String(customerId ?? '').trim();
  if (!id) return buildCustomerRuntimeSnapshot(null);
  const row = db.prepare(`
    SELECT
      id,
      code,
      name,
      phone,
      whatsapp,
      customer_type as customerType,
      customer_mode as customerMode,
      is_anonymous as isAnonymous,
      is_quick_customer as isQuickCustomer,
      marketing_opt_in as marketingOptIn
    FROM customers
    WHERE id = ?
    LIMIT 1
  `).get(id) as RuntimeCustomerRow | undefined;
  return buildCustomerRuntimeSnapshot(row ?? null);
}

export function assertRealCustomerForMarketing(customerId?: string | null) {
  const snapshot = getCustomerRuntimeSnapshot(customerId);
  if (snapshot.isAnonymous || !snapshot.customerId) {
    throw new Error('لا يمكن استخدام البيع السريع أو عميل نقدي داخل التسويق أو الكوبونات.');
  }
  return snapshot;
}

export function customerMarketingEligibleWhere(alias = 'c') {
  return [
    customerRealWhere(alias),
    `COALESCE(${alias}.marketing_opt_in, 1) = 1`
  ].join(' AND ');
}

export function customerRealWhere(alias = 'c') {
  return [
    `${alias}.id IS NOT NULL`,
    `COALESCE(${alias}.is_anonymous, 0) = 0`,
    `COALESCE(${alias}.customer_mode, 'registered') <> 'anonymous'`,
    `LOWER(TRIM(COALESCE(${alias}.id, ''))) NOT IN ('cust-cash', 'cash-customer', 'cash')`,
    `UPPER(TRIM(COALESCE(${alias}.code, ''))) <> 'CASH'`,
    `TRIM(COALESCE(${alias}.name, '')) NOT IN ('عميل نقدي', 'Cash Customer', 'cash customer', 'CASH CUSTOMER')`
  ].join(' AND ');
}

export function isCustomerMarketingEligibleRow(row?: RuntimeCustomerRow | null) {
  const snapshot = buildCustomerRuntimeSnapshot(row);
  return snapshot.isMarketingEligible;
}

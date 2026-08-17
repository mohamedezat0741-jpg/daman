export type SqlParam = string | number | null;

export function parseJsonSafely<T>(value: string | null | undefined, fallback: T): T {
  if (!value) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

export function clampPositiveInt(value: unknown, fallback: number, min = 1, max = 500) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return fallback;
  return Math.max(min, Math.min(max, Math.trunc(numeric)));
}

export interface DateRangeFilter {
  from?: string;
  to?: string;
}

const REPORT_DATE_COLUMNS: Record<string, string | null> = {
  sales: 'created_at',
  invoices: null,
  invoice_items: null,
  returns: 'created_at',
  expenses: 'created_at',
  payments: null,
  treasury_transactions: null,
  wallet_transactions: 'created_at',
  purchases: 'created_at',
  purchase_items: null,
  products: 'created_at',
  stock_movements: null,
  customers: 'created_at',
  suppliers: 'created_at',
  drawer_sessions: 'opened_at',
  settlements: null,
  cashbox_transactions: 'created_at',
  main_cashbox_transactions: 'created_at',
  customer_ledgers: 'created_at',
  supplier_ledgers: 'created_at',
  sales_staff_commissions: 'created_at',
  staff_payroll_payment_events: 'paid_at',
  staff_payroll_runs: 'paid_at',
  repair_payments: 'created_at',
  repairs: 'created_at',
  supplier_returns: 'created_at',
  sale_payments: null,
  purchase_payments: 'created_at',
  wallet_transfer_operations: 'created_at',
  inventory_movements: 'created_at',
  service_machine_settlements: 'created_at',
};

export function getDateColumn(tableName: string): string | null {
  return REPORT_DATE_COLUMNS[tableName] ?? null;
}

export function getRequiredDateColumn(tableName: string): string {
  const column = getDateColumn(tableName);
  if (!column) {
    throw new Error(`No report date column configured for table: ${tableName}`);
  }
  return column;
}

export function qualifyDateColumn(tableName: string, alias?: string): string | null {
  const column = getDateColumn(tableName);
  if (!column) return null;
  return alias ? `${alias}.${column}` : column;
}

type ReportDateFilterOptions = {
  reportName: string;
  tableName: string;
  alias?: string;
  filters?: DateRangeFilter;
};

function shouldLogReportDateFilters() {
  const electronProcess = process as NodeJS.Process & { defaultApp?: boolean };
  return process.env.NODE_ENV !== 'production' || Boolean(process.env.VITE_DEV_SERVER_URL) || Boolean(electronProcess.defaultApp);
}

export function buildReportDateFilter({ reportName, tableName, alias, filters }: ReportDateFilterOptions) {
  const dateColumn = getRequiredDateColumn(tableName);
  const qualifiedColumn = qualifyDateColumn(tableName, alias) ?? (alias ? `${alias}.${dateColumn}` : dateColumn);
  return buildDateRangeWhere(qualifiedColumn, filters);
}

export function traceReportSql(reportName: string, sql: string, params: SqlParam[] = []) {
  if (sql.includes("posted_at")) {
    throw new Error(`🚨 posted_at leak detected in ${reportName}`);
  }
  return sql;
}

export function buildDateRangeWhere(column: string, filters?: DateRangeFilter) {
  const clauses: string[] = [];
  const params: SqlParam[] = [];
  if (filters?.from) {
    clauses.push(`date(${column}) >= date(?)`);
    params.push(filters.from);
  }
  if (filters?.to) {
    clauses.push(`date(${column}) <= date(?)`);
    params.push(filters.to);
  }
  return { clause: clauses.length ? ` AND ${clauses.join(' AND ')}` : '', params };
}

export interface FinancialConsistencyBucket {
  label: string;
  expected: number;
  actual: number;
  difference: number;
  ok: boolean;
}

export function roundMoney(value: number) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

export function buildConsistencyBucket(label: string, expected: number, actual: number): FinancialConsistencyBucket {
  const cleanExpected = roundMoney(expected ?? 0);
  const cleanActual = roundMoney(actual ?? 0);
  const difference = roundMoney(cleanActual - cleanExpected);
  return {
    label,
    expected: cleanExpected,
    actual: cleanActual,
    difference,
    ok: Math.abs(difference) < 0.01
  };
}

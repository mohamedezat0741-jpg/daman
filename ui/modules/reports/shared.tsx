import type { ReactNode } from 'react';
import type {
  FinancialConsistencyBucket,
  FinancialConsistencyBucketDetail,
  FinancialConsistencyIssue,
  QueryResult,
  ReconcileActionType,
  SeverityLevel
} from '../../../shared/types/ipc.js';
import { formatMoney } from '../common/ModuleShell';

export type SeverityFilter = 'all' | SeverityLevel;
export type ActionRequest = { actionType: ReconcileActionType; referenceId: string };

export type DetailGroup = {
  bucket?: FinancialConsistencyBucket;
  expected: FinancialConsistencyBucketDetail[];
  actual: FinancialConsistencyBucketDetail[];
};

export function formatDifference(value: number) {
  const sign = value > 0 ? '+' : '';
  return `${sign}${formatMoney(value)}`;
}

export function SectionTitle({ children }: { children: ReactNode }) {
  return <h3 className="mb-3 text-lg font-bold">{children}</h3>;
}

export function ensureOk<T>(result: QueryResult<T>) {
  if (!result.ok) throw new Error(result.error || 'خطأ غير متوقع');
  return result.data as T;
}

export const domainLabels: Record<string, string> = {
  customers: 'العملاء',
  suppliers: 'الموردون',
  customer_payments: 'سداد العملاء',
  purchase_payments: 'سداد المشتريات'
};

export const severityLabels: Record<Exclude<SeverityFilter, 'all'>, string> = {
  high: 'عالية',
  medium: 'متوسطة',
  low: 'منخفضة'
};

export const actionLabelMap: Record<ReconcileActionType, string> = {
  sync_customer_balance: 'مزامنة رصيد العميل',
  sync_supplier_balance: 'مزامنة رصيد المورد'
};

export type RunBatchActions = (actions: ActionRequest[], label: string) => Promise<void>;
export type RunIssueAction = (issue: FinancialConsistencyIssue) => Promise<void>;

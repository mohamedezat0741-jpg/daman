import type { SplitPaymentRow } from '../components/payment/PaymentPanel';

export type SplitSummary = { allocated: number; remaining: number; issue: string | null; pending: number; failed: number; overPaid: number };

export function normalizeAllocation(row: SplitPaymentRow): SplitPaymentRow {
  return { ...row, status: row.status ?? 'confirmed', source: row.source ?? 'checkout' };
}

export function computeSplitSummary(
  splitRows: SplitPaymentRow[],
  grandTotal: number,
  cashboxId: string | null | undefined,
  splitEnabled: boolean
): SplitSummary {
  if (!splitEnabled) return { allocated: grandTotal, remaining: 0, issue: null, pending: 0, failed: 0, overPaid: 0 };
  const rows = splitRows.map(normalizeAllocation);
  const confirmed = rows.filter((row) => row.status === 'confirmed');
  const pending = rows.filter((row) => row.status === 'pending' || row.status === 'draft').length;
  const failed = rows.filter((row) => row.status === 'failed').length;
  const allocated = confirmed.reduce((sum, row) => sum + Number(row.amount || 0), 0);
  const remainingRaw = grandTotal - allocated;
  const remaining = Math.max(0, remainingRaw);
  const overPaid = Math.max(0, -remainingRaw);
  let issue: string | null = null;
  if (!rows.length) issue = 'أضف طريقة دفع واحدة على الأقل.';
  else if (rows.some((row) => Number(row.amount || 0) <= 0)) issue = 'كل طريقة دفع يجب أن تكون أكبر من صفر.';
  else if (failed > 0) issue = 'هناك عملية دفع فاشلة، احذفها أو أعد تنفيذها.';
  else if (pending > 0) issue = 'هناك عملية دفع تنتظر التأكيد من ورقة العمليات.';
  else if (remaining > 0.01) issue = 'المدفوع أقل من المطلوب.';
  else if (overPaid > 0.01) issue = 'المدفوع أكبر من المطلوب ويحتاج مراجعة.';
  else if (rows.some((row) => row.method === 'wallet' && row.source !== 'operation_sheet' && !row.walletId && !row.channelId)) issue = 'دفع المحفظة يجب أن يحدد قناة أو يأتي من ورقة العمليات.';
  else if (rows.some((row) => (row.method === 'card' || row.method === 'machine') && row.source !== 'operation_sheet' && !row.terminalId && !row.channelId)) issue = 'البطاقة أو الماكينة تحتاج قناة تنفيذ أو تأكيد من ورقة العمليات.';
  else if (rows.some((row) => row.method === 'cash') && !cashboxId) issue = 'الدفع النقدي يحتاج خزنة مرتبطة.';
  return { allocated, remaining, issue, pending, failed, overPaid };
}

export function mergePaymentAllocation(
  current: SplitPaymentRow[],
  entry: Omit<SplitPaymentRow, 'id'>,
  id: string,
  targetRowId?: string | null
): SplitPaymentRow[] {
  const nextAmount = Number(entry.amount || 0);
  const allocation: SplitPaymentRow = {
    ...entry,
    id,
    amount: String(nextAmount),
    status: entry.status ?? 'confirmed',
    source: entry.source ?? 'operation_sheet'
  };
  let replaced = false;
  const next = current.map((row) => {
    const sameMethod = row.method === allocation.method || (allocation.method === 'card' && row.method === 'machine');
    const sameAmount = Math.abs(Number(row.amount || 0) - nextAmount) <= 0.01;
    const requestedRow = !!targetRowId && row.id === targetRowId;
    const canReplace = requestedRow || (sameMethod && sameAmount && row.status !== 'confirmed' && row.source !== 'operation_sheet');
    if (!replaced && canReplace) {
      replaced = true;
      return { ...row, ...allocation, id: row.id };
    }
    return row;
  }).filter((row) => !(row.source === 'checkout' && Number(row.amount || 0) <= 0));
  return replaced ? next : [allocation, ...next];
}

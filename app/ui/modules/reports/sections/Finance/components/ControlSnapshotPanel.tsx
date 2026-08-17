import { TableShell } from '../../../../common/ModuleShell';
import type { FinanceOverview } from '../../../../../../shared/types/ipc';

type Props = { finance?: FinanceOverview };

export function ControlSnapshotPanel({ finance }: Props) {
  const snapshot = finance?.financialControlSnapshot;
  const rows = snapshot ? [
    ['قواعد العكس المدعومة', String(snapshot.supportedReversalRules)],
    ['عكوس منفذة', String(snapshot.executedReversals)],
    ['عكوس متخطاة', String(snapshot.skippedReversals)],
    ['مزامنات منفذة', String(snapshot.executedReconciliations)],
    ['مزامنات متخطاة', String(snapshot.skippedReconciliations)],
    ['تسويات منفذة', String(snapshot.executedAdjustments)],
    ['تحويلات محافظ منشورة', String(snapshot.postedWalletTransfers)],
    ['عمليات ماكينات منشورة', String(snapshot.postedServiceMachineTransactions)]
  ] : [];

  return (
    <section className="rounded-3xl border border-slate-800/80 bg-slate-950/70 p-5">
      <header className="mb-4">
        <h4 className="text-xl font-bold text-white">لقطة الرقابة المالية</h4>
        <p className="mt-1 text-sm text-slate-400">مؤشرات الحماية والانعكاسات والتسويات.</p>
      </header>
      <TableShell headers={['المؤشر', 'القيمة']} rows={rows} emptyText="لا توجد لقطة رقابة مالية حالياً." />
    </section>
  );
}

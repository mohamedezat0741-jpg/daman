import { TableShell, formatMoney, formatDateTime } from '../../common/ModuleShell'
import type { CustomerDetailsPayload } from '@shared/types/ipc';
import { getCustomerLedgerDisplayTitle, getCustomerLedgerReferenceDescription } from '@shared/finance/customer-ledger';

export function CustomerActivitySection({ details }: { details?: CustomerDetailsPayload }) {
  return (
    <div className="space-y-5">
      <div>
        <h3 className="mb-3 text-lg font-bold">أستاذ العميل</h3>
        <TableShell
          headers={['الوقت', 'النوع', 'المبلغ', 'بعد العملية', 'المرجع']}
          emptyText="لا توجد حركات"
          rows={(details?.ledger ?? []).map((row) => [
            formatDateTime(row.createdAt),
            getCustomerLedgerDisplayTitle(row.entryType, row.refType),
            formatMoney(Number(row.amount || 0)),
            formatMoney(Number(row.balanceAfter || 0)),
            `${getCustomerLedgerReferenceDescription(row.entryType, row.refType)}${row.refId ? ` / ${row.refId}` : ''}`
          ])}
        />
      </div>
      <div>
        <h3 className="mb-3 text-lg font-bold">سجل نقاط الولاء</h3>
        <TableShell
          headers={['الوقت', 'النوع', 'فرق النقاط', 'بعد العملية', 'السبب']}
          emptyText="لا توجد قيود نقاط"
          rows={(details?.loyaltyLedger ?? []).map((row) => [
            formatDateTime(row.createdAt),
            getCustomerLedgerDisplayTitle(row.entryType, row.refType),
            row.pointsDelta,
            row.pointsAfter,
            row.reason || row.refType || '-'
          ])}
        />
      </div>
      <div>
        <h3 className="mb-3 text-lg font-bold">ملف مشتريات العميل</h3>
        <TableShell
          headers={['الفاتورة', 'القيمة', 'التاريخ']}
          emptyText="لا توجد مبيعات مرتبطة"
          rows={(details?.sales ?? []).map((row) => [row.invoiceNo, formatMoney(Number(row.total || 0)), formatDateTime(row.createdAt)])}
        />
      </div>
      <div>
        <h3 className="mb-3 text-lg font-bold">الخط الزمني</h3>
        <TableShell
          headers={['الوقت', 'النوع', 'العنوان', 'التفاصيل', 'القيمة']}
          emptyText="لا توجد أحداث حديثة"
          rows={(details?.timeline ?? []).slice(0, 20).map((row) => [formatDateTime(row.at), row.kind, row.title, row.subtitle, Number.isFinite(Number(row.amount)) ? String(row.amount) : '-'])}
        />
      </div>
    </div>
  );
}

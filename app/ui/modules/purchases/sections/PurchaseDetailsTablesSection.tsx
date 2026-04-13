import { TableShell, formatMoney } from '../../common/ModuleShell';
import type { PurchaseDetails } from '../shared';

type PurchaseDetailsTablesSectionProps = {
  details: PurchaseDetails;
  supplierReturns: Array<{ returnNo: string; supplierName: string; purchaseNo: string; refundMethod: string; total: number; createdAt: string }>;
};

export function PurchaseDetailsTablesSection({ details, supplierReturns }: PurchaseDetailsTablesSectionProps) {
  return (
    <>
      <div className="space-y-5">
        <div>
          <h3 className="mb-3 text-lg font-bold">أصناف الفاتورة</h3>
          <TableShell
            headers={['SKU', 'الصنف', 'الكمية', 'التكلفة', 'الإجمالي']}
            emptyText="لا توجد أصناف"
            rows={(details.lines ?? []).map((line) => [line.sku, line.name, line.qty, formatMoney(Number(line.cost || 0)), formatMoney(Number(line.lineTotal || 0))])}
          />
        </div>
        <div>
          <h3 className="mb-3 text-lg font-bold">السداد</h3>
          <TableShell
            headers={['الطريقة', 'القيمة', 'المرجع', 'الوقت']}
            emptyText="لا توجد حركات سداد"
            rows={(details.payments ?? []).map((row) => [row.method, formatMoney(Number(row.amount || 0)), row.referenceCode || row.walletId || row.cashboxId || '-', row.createdAt ? new Date(row.createdAt).toLocaleString('ar-EG') : '-'])}
          />
        </div>
        <div>
          <h3 className="mb-3 text-lg font-bold">مرتجعات الموردين على الفاتورة</h3>
          <TableShell
            headers={['الرقم', 'القيمة', 'طريقة الاسترداد', 'التاريخ']}
            emptyText="لا توجد مرتجعات مرتبطة"
            rows={(details.supplierReturns ?? []).map((row) => [row.returnNo, formatMoney(Number(row.total || 0)), row.refundMethod, new Date(row.createdAt).toLocaleString('ar-EG')])}
          />
        </div>
      </div>

      <div className="mt-6">
        <h3 className="mb-3 text-lg font-bold">مرتجعات الموردين</h3>
        <TableShell
          headers={['رقم المرتجع', 'المورد', 'فاتورة الشراء', 'وسيلة الاسترداد', 'القيمة', 'التاريخ']}
          emptyText="لا توجد مرتجعات موردين"
          rows={supplierReturns.map((row) => [row.returnNo, row.supplierName, row.purchaseNo, row.refundMethod, formatMoney(row.total), new Date(row.createdAt).toLocaleString('ar-EG')])}
        />
      </div>
    </>
  );
}

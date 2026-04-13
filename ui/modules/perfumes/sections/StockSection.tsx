import type { PerfumeItemRow, PerfumeSizeRow } from '@shared/types/ipc';
import { TableShell, formatMoney } from '../../common/ModuleShell';

type StockSectionProps = {
  sizes: PerfumeSizeRow[];
  perfumes: PerfumeItemRow[];
};

export function StockSection({ sizes, perfumes }: StockSectionProps) {
  return (
    <TableShell
      headers={['العطر', 'الحجم', 'الباركود', 'السعر', 'تكلفة التغليف', 'تفصيل التغليف', 'المخزون', 'تكلفة العبوة النهائية']}
      emptyText="لا توجد أحجام مخزنية"
      rows={sizes.map((size) => {
        const perfume = perfumes.find((item) => item.id === size.perfumeId);
        return [
          perfume?.name ?? '—',
          `${size.sizeMl}ml`,
          size.barcode,
          formatMoney(Number(size.price ?? 0)),
          formatMoney(Number(size.packagingCostPerUnit ?? ((size.bottleCost ?? 0) + (size.sprayerCost ?? 0) + (size.capCost ?? 0) + (size.boxCost ?? 0) + (size.labelCost ?? 0)))),
          <div key={`${size.id}-packaging-stock`} className="space-y-1 text-xs text-slate-300">
            <div>زجاجة: {formatMoney(Number(size.bottleCost ?? 0))}</div>
            <div>رشاش: {formatMoney(Number(size.sprayerCost ?? 0))}</div>
            <div>غطاء: {formatMoney(Number(size.capCost ?? 0))}</div>
            <div>علبة: {formatMoney(Number(size.boxCost ?? 0))}</div>
            <div>ملصق: {formatMoney(Number(size.labelCost ?? 0))}</div>
          </div>,
          size.stock,
          formatMoney(Number(size.unitCost ?? 0))
        ];
      })}
    />
  );
}

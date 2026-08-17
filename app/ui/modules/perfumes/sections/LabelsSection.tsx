import type { PerfumeProductionRow, PerfumeSizeRow } from '@shared/types/ipc';
import { TableShell } from '../../common/ModuleShell';
import { actionButton } from '../shared';

type LabelsSectionProps = {
  productions: PerfumeProductionRow[];
  sizes: PerfumeSizeRow[];
  printBatchLabel: (batch: PerfumeProductionRow) => void;
  canPrintLabels: boolean;
};

export function LabelsSection({ productions, sizes, printBatchLabel, canPrintLabels }: LabelsSectionProps) {
  return (
    <div className="grid gap-5 xl:grid-cols-[1fr_360px]">
      <TableShell
        headers={['الباتش', 'اسم العطر', 'الحجم', 'الباركود', 'ليبل', 'طباعة']}
        emptyText="لا توجد دفعات للطباعة"
        rows={productions.map((batch) => {
          const size = sizes.find((item) => item.id === batch.sizeId);
          return [
            batch.batchNo,
            batch.perfumeName,
            `${batch.sizeMl}ml`,
            size?.barcode ?? '—',
            `اسم العطر: ${batch.perfumeName} | الحجم: ${batch.sizeMl}ml | الباتش: ${batch.batchNo}`,
            canPrintLabels ? actionButton('طباعة ليبل', () => printBatchLabel(batch), 'primary') : 'عرض فقط'
          ];
        })}
      />
      <div className="rounded-2xl border border-dashed border-slate-700 bg-slate-950 p-4 text-sm text-slate-300">
        <div className="mb-2 text-lg font-bold">perfume labels</div>
        <p className="mb-3">الليبل صار فعليًا قابلًا للطباعة، وليس نصًا ميتًا. كل ضغطة تطبع اسم العطر والحجم والباركود ورقم الدفعة.</p>
        {!canPrintLabels ? <p className="rounded-xl border border-amber-700 bg-amber-950/40 p-3 text-amber-200">الطباعة مقفلة عليك. لديك مشاهدة فقط دون تنفيذ طباعة الملصقات.</p> : null}
        <p>لو تريد لاحقًا قالب حراري حسب مقاس رول معين، نربطه بمقاس الملصق بدل نافذة الطباعة العامة.</p>
      </div>
    </div>
  );
}

import { CopilotImageMappingTable } from './CopilotImageMappingTable';
import { CopilotImageMappingSummary } from './CopilotImageMappingSummary';

// Phase 115H: DAMAN Copilot image-mapping PREVIEW — UI-only, heuristic, derived from the import rows. It
// proposes how images COULD map to rows (by sku/barcode/name). It performs NO media write, NO file save/
// copy, NO upload, NO addProductMedia, NO product mutation. Preview only.
interface CopilotMappingRow {
  sku: string;
  name: string;
  barcode?: string | null;
}

interface CopilotImageMappingPreviewProps {
  rows: CopilotMappingRow[];
}

export function CopilotImageMappingPreview({ rows }: CopilotImageMappingPreviewProps) {
  const suggested = rows.filter((row) => Boolean(row.sku) || Boolean(row.barcode)).length;
  const needsReview = rows.length - suggested;
  const status = rows.length === 0 ? 'لا توجد صفوف' : 'اقتراحات متاحة';

  return (
    <div className="rounded-lg border border-slate-700/70 bg-slate-900/50 p-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12px] font-bold text-slate-200">معاينة ربط صور المنتجات</span>
        <span className="rounded-full border border-cyan-700/40 px-1.5 py-0.5 text-[9px] text-cyan-200/80">معاينة فقط</span>
      </div>
      <div className="mt-1 text-[10px] text-slate-400">الحالة: {status}</div>

      <div className="mt-2 space-y-1.5">
        <CopilotImageMappingSummary totalRows={rows.length} suggested={suggested} needsReview={needsReview} />
        <CopilotImageMappingTable rows={rows} />
      </div>

      <div className="mt-2 flex flex-wrap gap-1.5">
        <button type="button" disabled aria-disabled="true" className="cursor-not-allowed rounded-lg border border-slate-700 px-2 py-1 text-[10px] text-slate-400 opacity-60">ربط الصور لاحقًا بعد الموافقة</button>
      </div>

      <div className="mt-2 text-[10px] text-amber-200/80">هذه معاينة فقط. لا يتم حفظ صور. لا يتم ربطها بالمنتجات في هذه المرحلة.</div>
    </div>
  );
}

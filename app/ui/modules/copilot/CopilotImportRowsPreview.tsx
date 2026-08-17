// Phase 115G: DAMAN Copilot import rows preview — pure presentational, READ-ONLY table. No editable cells,
// no inline mutation, no save. Props only.
interface CopilotImportRow {
  sku: string;
  name: string;
  quantity: number;
  retailPrice: number;
  barcode?: string | null;
}

interface CopilotImportRowsPreviewProps {
  rows: CopilotImportRow[];
}

const MAX_ROWS = 8;

export function CopilotImportRowsPreview({ rows }: CopilotImportRowsPreviewProps) {
  if (rows.length === 0) {
    return (
      <div className="rounded-lg border border-slate-700/70 bg-slate-900/50 p-2 text-[10px] text-slate-500">لا توجد صفوف للعرض</div>
    );
  }
  return (
    <div className="rounded-lg border border-slate-700/70 bg-slate-900/50 p-2">
      <div className="mb-1 text-[11px] font-bold text-slate-200">عينة الصفوف</div>
      <div className="overflow-x-auto">
        <table className="w-full text-right text-[10px] text-slate-300">
          <thead className="text-slate-400">
            <tr>
              <th className="px-1 py-0.5">SKU</th>
              <th className="px-1 py-0.5">الاسم</th>
              <th className="px-1 py-0.5">الكمية</th>
              <th className="px-1 py-0.5">السعر</th>
              <th className="px-1 py-0.5">الباركود</th>
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, MAX_ROWS).map((row, index) => (
              <tr key={`${row.sku}-${index}`} className="border-t border-slate-800">
                <td className="px-1 py-0.5">{row.sku}</td>
                <td className="px-1 py-0.5">{row.name}</td>
                <td className="px-1 py-0.5">{row.quantity}</td>
                <td className="px-1 py-0.5">{row.retailPrice}</td>
                <td className="px-1 py-0.5">{row.barcode ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > MAX_ROWS ? <div className="mt-1 text-[9px] text-slate-500">عرض {MAX_ROWS} من {rows.length} صفًا.</div> : null}
    </div>
  );
}

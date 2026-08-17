// Phase 115H: DAMAN Copilot image-mapping table — pure presentational, HEURISTIC display only. It derives
// a SUGGESTED image name from the row's sku/barcode/name. There is NO file existence check, NO fs access,
// NO thumbnail load, NO object URL, NO media write. Props only.
interface CopilotMappingRow {
  sku: string;
  name: string;
  barcode?: string | null;
}

interface CopilotImageMappingTableProps {
  rows: CopilotMappingRow[];
}

const MAX_ROWS = 8;

export function deriveImageSuggestion(row: CopilotMappingRow): { image: string; confidence: 'high' | 'low'; reason: string } {
  if (row.sku) return { image: `${row.sku}.jpg`, confidence: 'high', reason: 'مطابقة SKU' };
  if (row.barcode) return { image: `${row.barcode}.jpg`, confidence: 'high', reason: 'مطابقة باركود' };
  return { image: 'لا يوجد اقتراح', confidence: 'low', reason: 'يحتاج مراجعة يدوية' };
}

export function CopilotImageMappingTable({ rows }: CopilotImageMappingTableProps) {
  if (rows.length === 0) {
    return <div className="rounded-lg border border-slate-700/70 bg-slate-900/50 p-2 text-[10px] text-slate-500">لا توجد صفوف للربط</div>;
  }
  return (
    <div className="rounded-lg border border-slate-700/70 bg-slate-900/50 p-2">
      <div className="overflow-x-auto">
        <table className="w-full text-right text-[10px] text-slate-300">
          <thead className="text-slate-400">
            <tr>
              <th className="px-1 py-0.5">SKU</th>
              <th className="px-1 py-0.5">الاسم</th>
              <th className="px-1 py-0.5">الصورة المقترحة</th>
              <th className="px-1 py-0.5">الثقة</th>
              <th className="px-1 py-0.5">السبب</th>
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, MAX_ROWS).map((row, index) => {
              const suggestion = deriveImageSuggestion(row);
              return (
                <tr key={`${row.sku}-${index}`} className="border-t border-slate-800">
                  <td className="px-1 py-0.5">{row.sku || '—'}</td>
                  <td className="px-1 py-0.5">{row.name}</td>
                  <td className="px-1 py-0.5">{suggestion.image}</td>
                  <td className={`px-1 py-0.5 ${suggestion.confidence === 'high' ? 'text-emerald-300' : 'text-amber-300'}`}>{suggestion.confidence === 'high' ? 'عالية' : 'منخفضة'}</td>
                  <td className="px-1 py-0.5 text-slate-400">{suggestion.reason}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {rows.length > MAX_ROWS ? <div className="mt-1 text-[9px] text-slate-500">عرض {MAX_ROWS} من {rows.length} صفًا.</div> : null}
    </div>
  );
}

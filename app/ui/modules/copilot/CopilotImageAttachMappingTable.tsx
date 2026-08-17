// Phase 116C: DAMAN Copilot image-attach mapping table — pure presentational, READ-ONLY. No thumbnails,
// no local file preview, no paths. Only `matched` rows are selectable; needs_review/blocked are disabled.
interface CopilotImageAttachMappingView {
  mappingId: string;
  fileName: string;
  sku?: string;
  barcode?: string;
  productName?: string;
  confidence: 'high' | 'medium' | 'low';
  reason: string;
  status: 'matched' | 'needs_review' | 'blocked';
}

interface CopilotImageAttachMappingTableProps {
  mappings: CopilotImageAttachMappingView[];
  isSelected: (mappingId: string) => boolean;
  onToggle: (mappingId: string) => void;
}

const STATUS_LABEL: Record<string, string> = {
  matched: 'مطابق',
  needs_review: 'يحتاج مراجعة',
  blocked: 'محظور',
};

export function CopilotImageAttachMappingTable({ mappings, isSelected, onToggle }: CopilotImageAttachMappingTableProps) {
  if (mappings.length === 0) {
    return <div className="rounded-lg border border-slate-700/70 bg-slate-900/50 p-2 text-[10px] text-slate-500">لا توجد صور للعرض</div>;
  }
  return (
    <div className="rounded-lg border border-slate-700/70 bg-slate-900/50 p-2">
      <div className="overflow-x-auto">
        <table className="w-full text-right text-[10px] text-slate-300">
          <thead className="text-slate-400">
            <tr>
              <th className="px-1 py-0.5">تحديد</th>
              <th className="px-1 py-0.5">الملف</th>
              <th className="px-1 py-0.5">المنتج</th>
              <th className="px-1 py-0.5">الثقة</th>
              <th className="px-1 py-0.5">الحالة</th>
            </tr>
          </thead>
          <tbody>
            {mappings.map((m) => {
              const selectable = m.status === 'matched';
              return (
                <tr key={m.mappingId} className="border-t border-slate-800">
                  <td className="px-1 py-0.5">
                    <input type="checkbox" checked={selectable && isSelected(m.mappingId)} disabled={!selectable} onChange={() => onToggle(m.mappingId)} aria-label={`تحديد ${m.fileName}`} />
                  </td>
                  <td className="px-1 py-0.5">{m.fileName}</td>
                  <td className="px-1 py-0.5">{m.productName ?? m.sku ?? m.barcode ?? '—'}</td>
                  <td className="px-1 py-0.5">{m.confidence}</td>
                  <td className={`px-1 py-0.5 ${m.status === 'matched' ? 'text-emerald-300' : m.status === 'needs_review' ? 'text-amber-300' : 'text-rose-300'}`}>{STATUS_LABEL[m.status] ?? m.status}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

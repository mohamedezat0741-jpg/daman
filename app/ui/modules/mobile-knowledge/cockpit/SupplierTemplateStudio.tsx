import { useMemo, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { formatDateTime } from '../../common/ModuleShell';
import { SupplierTemplateLibraryPanel } from '../components/SupplierTemplateLibraryPanel';
import type { MappingSuggestionResult } from '../components/supplier-acceptance-view-types';
import { extractColumnSamples, type AcceptanceFlowState } from '../workspace/acceptance-flow';
import { CanvasBlock, CockpitEmpty, daman, ensureOk, GhostButton, ListRow, StatePill, type OpsData, type OpsTemplate } from './cockpit-shared';

// MKI-15X «Template Studio»: per-column decision view — original header, REAL value samples (from the local file
// in the current session when available), the read-only suggestion + confidence + classification, the final
// recorded decision, and the decision's row impact. NO raw JSON is ever rendered and NOTHING saves automatically:
// create/update stays in the approved library tools behind an explicit toggle.

const CLASS_AR: Record<string, { label: string; tone: 'emerald' | 'amber' | 'violet' | 'slate' }> = {
  mapped: { label: 'مُطابَق', tone: 'emerald' },
  out_of_scope: { label: 'خارج النطاق', tone: 'amber' },
  needs_review: { label: 'يحتاج مراجعة', tone: 'violet' },
  unmapped: { label: 'غير معروف', tone: 'slate' },
};
const CONF_AR: Record<string, string> = { high: 'عالية', medium: 'متوسطة', low: 'منخفضة' };

function mappingOf(t: OpsTemplate): Record<string, string> {
  try { return JSON.parse(String(t.mappingJson ?? '{}')); } catch { return {}; }
}

export function SupplierTemplateStudio({ ops, flow, focusSupplierId }: {
  ops: OpsData | null;
  flow: AcceptanceFlowState;         // for LOCAL value samples of the current session file
  focusSupplierId: string | null;    // drill-down from Supplier 360
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<MappingSuggestionResult | null>(null);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const selected = ops?.templates.find((t) => t.id === selectedId) ?? null;

  const suggestMutation = useMutation({
    mutationFn: async (t: OpsTemplate): Promise<MappingSuggestionResult> => {
      const mapping = mappingOf(t);
      return ensureOk<MappingSuggestionResult>(await daman().mobileKnowledgeSuggestHeaderMappings({ headers: Object.keys(mapping), existingMapping: mapping }));
    },
    onSuccess: setSuggestions,
  });

  const samples = useMemo(() => extractColumnSamples(flow.intake, 3), [flow.intake]);
  const rowCount = flow.preview?.preview?.rowCount ?? null;
  const templates = useMemo(() => {
    const list = ops?.templates ?? [];
    return focusSupplierId ? [...list].sort((a, b) => Number(String(b.supplierId) === focusSupplierId) - Number(String(a.supplierId) === focusSupplierId)) : list;
  }, [ops, focusSupplierId]);

  if (!ops) return <CockpitEmpty title="بيانات القوالب غير محمّلة" hint="اضغط «تحديث البيانات» في الشريط العلوي أولًا." />;

  if (!selected) {
    return (
      <CanvasBlock title="استوديو القوالب" hint="اختر قالبًا لفتح جدول قرارات الأعمدة."
        actions={<GhostButton label={libraryOpen ? 'إخفاء أدوات التعديل' : 'إنشاء / تعديل (تأكيد صريح)'} onClick={() => setLibraryOpen((v) => !v)} />}>
        {libraryOpen ? <div className="mb-4"><SupplierTemplateLibraryPanel /></div> : null}
        {templates.length === 0 ? (
          <CockpitEmpty title="لا قوالب" hint="أنشئ قالبًا من أدوات التعديل أعلاه." />
        ) : (
          <div className="space-y-1.5">
            {templates.map((t) => {
              const supplierName = ops.suppliers.find((s) => s.supplierId === String(t.supplierId ?? ''))?.supplierName ?? 'عام';
              const cols = Object.keys(mappingOf(t)).length;
              return (
                <ListRow key={t.id} onClick={() => { setSelectedId(t.id); setSuggestions(null); }} active={focusSupplierId != null && String(t.supplierId) === focusSupplierId}>
                  <StatePill label={t.sourceType.toUpperCase()} tone="cyan" />
                  <div className="min-w-0 flex-1">
                    <div className="text-base font-black text-slate-100">{t.templateName}</div>
                    <div className="mt-0.5 text-sm text-slate-400">المورد: {supplierName} · {cols} عمود · آخر تحديث: {formatDateTime(t.updatedAt)}</div>
                  </div>
                  <StatePill label={Number(t.isActive) === 1 ? 'نشط' : 'موقوف'} tone={Number(t.isActive) === 1 ? 'emerald' : 'slate'} />
                  <span className="text-sm font-bold text-cyan-300">فتح الاستوديو ←</span>
                </ListRow>
              );
            })}
          </div>
        )}
      </CanvasBlock>
    );
  }

  const mapping = mappingOf(selected);
  const sugByHeader = new Map((suggestions?.suggestions ?? []).map((s) => [s.sourceHeader, s]));

  return (
    <CanvasBlock
      title={`استوديو القالب: ${selected.templateName}`}
      hint="قرار لكل عمود — الاقتراحات قراءة فقط، وأي حفظ يتم من أدوات التعديل بتأكيد صريح."
      tone="violet"
      actions={
        <>
          <GhostButton label="→ كل القوالب" onClick={() => { setSelectedId(null); setSuggestions(null); }} />
          <GhostButton label={suggestMutation.isPending ? '…' : 'تحليل الاقتراحات (قراءة فقط)'} tone="cyan" onClick={() => suggestMutation.mutate(selected)} disabled={suggestMutation.isPending} />
          <GhostButton label={libraryOpen ? 'إخفاء أدوات التعديل' : 'تعديل (تأكيد صريح)'} onClick={() => setLibraryOpen((v) => !v)} />
        </>
      }
    >
      {libraryOpen ? <div className="mb-4"><SupplierTemplateLibraryPanel /></div> : null}
      {!flow.intake ? (
        <p className="mb-3 rounded-2xl bg-slate-950/60 px-4 py-3 text-sm leading-6 text-slate-400 ring-1 ring-slate-800/60">
          لا يوجد ملف حي في الجلسة — «عينات القيم» و«أثر القرار» يظهران عند وجود ملف قيد المعالجة بنفس الأعمدة.
        </p>
      ) : null}
      <div data-section="template-studio-table" className="overflow-x-auto">
        <table className="min-w-full text-sm">
          <thead className="text-xs text-slate-500">
            <tr>
              <th className="px-3 py-2.5 text-right font-bold">العمود الأصلي</th>
              <th className="px-3 py-2.5 text-right font-bold">عينات فعلية</th>
              <th className="px-3 py-2.5 text-right font-bold">الاقتراح</th>
              <th className="px-3 py-2.5 text-right font-bold">الثقة</th>
              <th className="px-3 py-2.5 text-right font-bold">التصنيف</th>
              <th className="px-3 py-2.5 text-right font-bold">القرار النهائي</th>
              <th className="px-3 py-2.5 text-right font-bold">أثر القرار</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {Object.entries(mapping).map(([header, target]) => {
              const sug = sugByHeader.get(header);
              const cls = sug ? (CLASS_AR[sug.classification] ?? CLASS_AR.unmapped) : null;
              const sample = samples.get(header);
              return (
                <tr key={header} className="align-top">
                  <td className="px-3 py-3 font-mono text-xs font-bold text-slate-100" dir="auto">{header}</td>
                  <td className="px-3 py-3 font-mono text-xs text-slate-300" dir="ltr">{sample?.samples.length ? sample.samples.join(' · ') : '—'}</td>
                  <td className="px-3 py-3">
                    {sug ? <div><span className="font-mono text-xs text-slate-200" dir="ltr">{sug.suggestedTarget ?? '—'}</span><div className="mt-0.5 text-[11px] leading-4 text-slate-500">{sug.reasonAr}</div></div> : <span className="text-[11px] text-slate-600">اضغط «تحليل الاقتراحات»</span>}
                  </td>
                  <td className="px-3 py-3 text-xs">{sug ? <span className={sug.confidence === 'low' ? 'text-rose-300' : sug.confidence === 'medium' ? 'text-amber-300' : 'text-emerald-300'}>{CONF_AR[sug.confidence]}</span> : '—'}</td>
                  <td className="px-3 py-3">{cls ? <StatePill label={cls.label} tone={cls.tone} /> : '—'}</td>
                  <td className="px-3 py-3"><span className="font-mono text-xs font-black text-emerald-300" dir="ltr">{target}</span></td>
                  <td className="px-3 py-3 text-xs text-slate-400">
                    {target === 'out_of_scope' || target === 'ignored'
                      ? (sample ? `يستبعد ${sample.nonEmptyCount} قيمة` : 'يستبعد قيم هذا العمود')
                      : sample ? `يشمل ${sample.nonEmptyCount} قيمة من ${rowCount ?? '؟'} صف` : rowCount != null ? `يطبق على ${rowCount} صف` : '—'}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </CanvasBlock>
  );
}

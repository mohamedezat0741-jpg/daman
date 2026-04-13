import type { PerfumeItemRow, PerfumeOverview, PerfumeRecommendationRow } from '@shared/types/ipc';
import { AlertPanel, TableShell, formatMoney } from '../../common/ModuleShell';
import { actionButton } from '../shared';

type ReportsSectionProps = {
  reports: PerfumeOverview['reports'] | undefined;
  perfumes: PerfumeItemRow[];
  autoRecommendations: { mutate: () => void };
  recSourceId: string;
  setRecSourceId: (value: string) => void;
  recTargetId: string;
  setRecTargetId: (value: string) => void;
  recReason: string;
  setRecReason: (value: string) => void;
  recScore: string;
  setRecScore: (value: string) => void;
  createRecommendation: { mutate: () => void };
  recommendations: PerfumeRecommendationRow[];
  deleteRecommendation: { mutate: (recommendationId: string) => void };
  canManageRecommendations: boolean;
  canExportReports: boolean;
  exportCsv: { mutate: () => void };
  exportPdf: { mutate: () => void };
};

export function ReportsSection(props: ReportsSectionProps) {
  const {
    reports,
    perfumes,
    autoRecommendations,
    recSourceId,
    setRecSourceId,
    recTargetId,
    setRecTargetId,
    recReason,
    setRecReason,
    recScore,
    setRecScore,
    createRecommendation,
    recommendations,
    deleteRecommendation,
    canManageRecommendations,
    canExportReports,
    exportCsv,
    exportPdf
  } = props;

  return (
    <div className="space-y-5">
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        <AlertPanel>أفضل العطور مبيعًا: {(reports?.topSelling?.[0]?.perfumeName ?? 'لا يوجد')}</AlertPanel>
        <AlertPanel>تكلفة الإنتاج: {formatMoney(Number(reports?.productionCost ?? 0))}</AlertPanel>
        <AlertPanel>الأرباح التقديرية: {formatMoney(Number(reports?.totalProfit ?? 0))}</AlertPanel>
        <AlertPanel>تنبيهات الخام: {reports?.rawStockAlerts ?? 0}</AlertPanel>
      </div>
      <div className="flex flex-wrap gap-2">
        {canExportReports ? (<>
          <button className="rounded-xl bg-slate-800 px-3 py-2 text-xs font-bold text-white" onClick={() => exportCsv.mutate()}>تصدير CSV</button>
          <button className="rounded-xl bg-slate-800 px-3 py-2 text-xs font-bold text-white" onClick={() => exportPdf.mutate()}>تصدير PDF</button>
        </>) : <AlertPanel tone="warning">التقارير للعرض فقط. التصدير مقفول عليك.</AlertPanel>}
      </div>
      <div className="grid gap-5 xl:grid-cols-2">
        <TableShell
          headers={['العطر', 'الحجم', 'المباع', 'الإيراد', 'التكلفة', 'الربح']}
          emptyText="لا توجد مبيعات عطور بعد"
          rows={(reports?.topSelling ?? []).map((row) => [row.perfumeName, `${row.sizeMl}ml`, row.qtySold, formatMoney(Number(row.revenue ?? 0)), formatMoney(Number(row.estimatedCost ?? 0)), formatMoney(Number(row.profit ?? 0))])}
        />
        <div className="space-y-4 rounded-2xl border border-slate-800 bg-slate-950 p-4">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-lg font-bold">اقتراحات عطور للعملاء</h3>
            {canManageRecommendations ? <button className="rounded-xl bg-sky-700 px-3 py-2 text-xs font-bold text-white" onClick={() => autoRecommendations.mutate()}>توليد اقتراحات تلقائيًا</button> : null}
          </div>
          {!canManageRecommendations ? <AlertPanel tone="warning">هذه الشاشة للقراءة فقط. إدارة الاقتراحات مقفلة عليك.</AlertPanel> : null}
          {canManageRecommendations ? (
            <>
              <select className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={recSourceId} onChange={(e) => setRecSourceId(e.target.value)}>
                <option value="">العطر الأساسي</option>
                {perfumes.map((perfume) => <option key={perfume.id} value={perfume.id}>{perfume.name}</option>)}
              </select>
              <select className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={recTargetId} onChange={(e) => setRecTargetId(e.target.value)}>
                <option value="">العطر المقترح</option>
                {perfumes.map((perfume) => <option key={perfume.id} value={perfume.id}>{perfume.name}</option>)}
              </select>
              <input className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="السبب" value={recReason} onChange={(e) => setRecReason(e.target.value)} />
              <input className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="السكور" value={recScore} onChange={(e) => setRecScore(e.target.value)} />
              <button className="rounded-xl bg-emerald-600 px-4 py-2 font-bold text-white" onClick={() => createRecommendation.mutate()}>حفظ الاقتراح</button>
            </>
          ) : null}
          <TableShell
            headers={['من', 'إلى', 'السبب', 'السكور', 'إجراءات']}
            emptyText="لا توجد اقتراحات"
            rows={recommendations.map((item) => [
              item.perfumeName,
              item.recommendedPerfumeName,
              item.reason ?? '—',
              item.score,
              canManageRecommendations ? actionButton('حذف', () => deleteRecommendation.mutate(item.id), 'danger') : 'عرض فقط'
            ])}
          />
        </div>
      </div>
    </div>
  );
}

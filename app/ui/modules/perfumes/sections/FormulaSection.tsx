import type { PerfumeFormulaLineRow, PerfumeFormulaRow, PerfumeItemRow, PerfumeRawMaterialRow } from '@shared/types/ipc';
import { AlertPanel, TableShell, formatMoney } from '../../common/ModuleShell';

type FormulaSectionProps = {
  formulaPerfumeId: string;
  setFormulaPerfumeId: (value: string) => void;
  perfumes: PerfumeItemRow[];
  formulaOilId: string;
  setFormulaOilId: (value: string) => void;
  oils: PerfumeRawMaterialRow[];
  formulaOilPct: string;
  setFormulaOilPct: (value: string) => void;
  formulaAlcoholId: string;
  setFormulaAlcoholId: (value: string) => void;
  alcohols: PerfumeRawMaterialRow[];
  formulaAlcoholPct: string;
  setFormulaAlcoholPct: (value: string) => void;
  formulaFixativeId: string;
  setFormulaFixativeId: (value: string) => void;
  fixatives: PerfumeRawMaterialRow[];
  formulaFixativePct: string;
  setFormulaFixativePct: (value: string) => void;
  formulaPreview: number;
  saveFormula: { mutate: () => void };
  formulas: PerfumeFormulaRow[];
  formulaLines: PerfumeFormulaLineRow[];
};

export function FormulaSection(props: FormulaSectionProps) {
  const {
    formulaPerfumeId,
    setFormulaPerfumeId,
    perfumes,
    formulaOilId,
    setFormulaOilId,
    oils,
    formulaOilPct,
    setFormulaOilPct,
    formulaAlcoholId,
    setFormulaAlcoholId,
    alcohols,
    formulaAlcoholPct,
    setFormulaAlcoholPct,
    formulaFixativeId,
    setFormulaFixativeId,
    fixatives,
    formulaFixativePct,
    setFormulaFixativePct,
    formulaPreview,
    saveFormula,
    formulas,
    formulaLines
  } = props;

  return (
    <div className="grid gap-5 xl:grid-cols-[420px_1fr]">
      <div className="space-y-3 rounded-2xl border border-slate-800 bg-slate-950 p-4">
        <h3 className="text-lg font-bold">Perfume Formula</h3>
        <select className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={formulaPerfumeId} onChange={(e) => setFormulaPerfumeId(e.target.value)}>
          <option value="">اختر العطر</option>
          {perfumes.map((perfume) => <option key={perfume.id} value={perfume.id}>{perfume.name}</option>)}
        </select>
        <select className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={formulaOilId} onChange={(e) => setFormulaOilId(e.target.value)}>
          <option value="">اختر الزيت</option>
          {oils.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
        <input className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={formulaOilPct} onChange={(e) => setFormulaOilPct(e.target.value)} placeholder="% الزيت" />
        <select className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={formulaAlcoholId} onChange={(e) => setFormulaAlcoholId(e.target.value)}>
          <option value="">اختر الكحول</option>
          {alcohols.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
        <input className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={formulaAlcoholPct} onChange={(e) => setFormulaAlcoholPct(e.target.value)} placeholder="% الكحول" />
        <select className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={formulaFixativeId} onChange={(e) => setFormulaFixativeId(e.target.value)}>
          <option value="">اختر المثبت</option>
          {fixatives.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
        <input className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={formulaFixativePct} onChange={(e) => setFormulaFixativePct(e.target.value)} placeholder="% المثبت" />
        <AlertPanel tone={formulaPreview === 100 ? 'success' : 'warning'}>مجموع التركيبة الحالي: {formulaPreview}%</AlertPanel>
        <button className="rounded-xl bg-emerald-600 px-4 py-2 font-bold text-white" onClick={() => saveFormula.mutate()}>حفظ التركيبة</button>
      </div>
      <TableShell
        headers={['العطر', 'الخامة', 'النوع', 'النسبة', 'تكلفة المللي']}
        emptyText="لا توجد تركيبات"
        rows={formulas.flatMap((formula) => {
          const perfume = perfumes.find((item) => item.id === formula.perfumeId);
          return formulaLines.filter((line) => line.formulaId === formula.id).map((line) => [
            perfume?.name ?? '—',
            line.materialName,
            line.materialType,
            `${line.percentage}%`,
            formatMoney(Number(formula.costPerMl ?? 0))
          ]);
        })}
      />
    </div>
  );
}
